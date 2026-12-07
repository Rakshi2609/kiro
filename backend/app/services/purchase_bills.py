import io
import os
import re
import time
from typing import Any, Optional

from pypdf import PdfReader
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import get_settings
from app.db.models import PurchaseBill, SkuCatalog, utcnow
from app.db.vectors import deterministic_local_embedding
from app.services.gemini_client import gemini_service
from app.services.image_utils import infer_media_mime, normalize_image_for_vision
from app.services.sie_client import sie_service
from app.services.sku_matcher import match_sku_item


def _slug_sku_code(raw_name: str) -> str:
    cleaned = re.sub(r"[^A-Za-z0-9]+", "-", raw_name.upper()).strip("-")
    return (cleaned[:28] or "NEW-SKU").strip("-")


def _extract_pdf_text(pdf_bytes: bytes) -> str:
    try:
        reader = PdfReader(io.BytesIO(pdf_bytes))
        return "\n".join(page.extract_text() or "" for page in reader.pages).strip()
    except Exception:
        return ""


async def _find_best_sku_for_bill(db: AsyncSession, raw_name: str, qty: int, unit: str) -> dict[str, Any]:
    """
    Matches a bill line item to SkuCatalog. If ambiguous (e.g. 'Britannia' -> Good Day),
    falls back to the highest-ranked candidate so the distributor can review/confirm.
    """
    match = await match_sku_item(db, raw_name=raw_name, qty=qty, unit=unit)
    if match["status"] == "matched":
        return match
    candidates = match.get("candidates") or []
    if candidates:
        top = candidates[0]
        res = await db.execute(select(SkuCatalog).where(SkuCatalog.sku_code == top["sku_code"]))
        sku = res.scalar_one_or_none()
        if sku:
            return {
                "status": "matched",
                "raw_name": raw_name,
                "sku_code": sku.sku_code,
                "name": sku.name,
                "pack_size": sku.pack_size,
                "qty": qty,
                "unit": sku.unit,
                "unit_price": sku.unit_price,
                "cost_price": sku.cost_price or round(sku.unit_price * 0.84, 2),
                "available_stock": sku.stock_qty,
                "confidence": top.get("confidence", match.get("confidence", 0.5)),
            }
    return match


async def analyze_purchase_bill(
    db: AsyncSession,
    *,
    input_format: str = "text",
    text: str = "",
    media_bytes: Optional[bytes] = None,
    media_filename: Optional[str] = None,
    media_mime: Optional[str] = None,
    supplier_name: str = "",
    bill_number: str = "",
    bill_date: str = "",
    bill_hint: Optional[str] = None,
    auto_commit: bool = False,
) -> dict[str, Any]:
    """
    Analyzes an uploaded supplier purchase bill (text, photo, or PDF), matches items
    against SkuCatalog, estimates procurement cost vs selling value & margin, and optionally
    commits the stock increment immediately.
    """
    settings = get_settings()
    media_path: Optional[str] = None
    if media_bytes and media_filename:
        safe_name = f"bill_{int(time.time())}_{os.path.basename(media_filename)}"
        full_path = os.path.join(settings.upload_dir, safe_name)
        with open(full_path, "wb") as f:
            f.write(media_bytes)
        media_path = full_path

    extracted_text = text.strip()
    if input_format == "pdf" and media_bytes:
        media_mime = infer_media_mime(media_filename, media_mime, fallback="application/pdf")
        pdf_txt = _extract_pdf_text(media_bytes)
        if pdf_txt:
            extracted_text = f"{extracted_text}\n{pdf_txt}".strip()
    elif input_format == "image" and media_bytes:
        media_bytes, media_mime, _ = normalize_image_for_vision(
            media_bytes, filename=media_filename, media_mime=media_mime
        )

    parsed, provider, _ = gemini_service.extract_purchase_bill_multimodal(
        text=extracted_text or (bill_hint or ""),
        media_bytes=media_bytes if input_format in {"image", "pdf"} else None,
        media_mime=media_mime,
    )
    if not parsed.get("items") and bill_hint:
        parsed, provider, _ = gemini_service.extract_purchase_bill_multimodal(text=bill_hint)

    raw_items = parsed.get("items") or []
    resolved_lines: list[dict[str, Any]] = []
    est_cost_total = 0.0
    est_retail_total = 0.0

    # Pre-load SKUs for cost lookup
    sku_rows = (await db.execute(select(SkuCatalog))).scalars().all()
    sku_by_code = {s.sku_code: s for s in sku_rows}

    for item in raw_items:
        if not isinstance(item, dict):
            continue
        raw_name = str(item.get("raw_name", "")).strip()
        if not raw_name:
            continue
        try:
            qty = max(1, int(float(item.get("qty", 1) or 1)))
        except (TypeError, ValueError):
            qty = 1
        unit = str(item.get("unit", "unit"))

        match = await _find_best_sku_for_bill(db, raw_name=raw_name, qty=qty, unit=unit)
        sku = sku_by_code.get(match.get("sku_code", "")) if match.get("status") == "matched" else None

        bill_unit_cost = item.get("unit_cost")
        bill_line_cost = item.get("line_cost")
        if bill_unit_cost is not None:
            unit_cost = round(float(bill_unit_cost), 2)
            cost_source = "extracted_from_bill"
        elif bill_line_cost is not None and qty > 0:
            unit_cost = round(float(bill_line_cost) / qty, 2)
            cost_source = "extracted_from_bill"
        elif sku is not None:
            unit_cost = round(float(sku.cost_price or sku.unit_price * 0.84), 2)
            cost_source = "estimated_from_catalog"
        else:
            unit_cost = 0.0
            cost_source = "unknown"

        line_cost = round(unit_cost * qty, 2)
        extracted_sell = item.get("sell_price")
        if extracted_sell is not None and float(extracted_sell) > 0:
            sell_price = round(float(extracted_sell), 2)
        elif sku is not None:
            sell_price = round(float(sku.unit_price), 2)
        elif unit_cost > 0:
            sell_price = round(unit_cost * 1.18, 2)
        else:
            sell_price = 0.0
        line_retail = round(sell_price * qty, 2)
        line_margin = round(line_retail - line_cost, 2)

        est_cost_total += line_cost
        est_retail_total += line_retail

        resolved_lines.append(
            {
                "status": "matched" if sku else "new_product",
                "raw_name": raw_name,
                "sku_code": sku.sku_code if sku else _slug_sku_code(raw_name),
                "name": sku.name if sku else raw_name,
                "qty": qty,
                "unit": sku.unit if sku else unit,
                "current_stock": sku.stock_qty if sku else 0,
                "projected_stock": (sku.stock_qty + qty) if sku else qty,
                "unit_cost": unit_cost,
                "line_cost": line_cost,
                "sell_price": sell_price,
                "line_retail_value": line_retail,
                "line_margin": line_margin,
                "cost_source": cost_source,
                "confidence": round(float(match.get("confidence", 0.0)), 4),
            }
        )

    est_cost_total = round(est_cost_total, 2)
    est_retail_total = round(est_retail_total, 2)
    est_margin = round(est_retail_total - est_cost_total, 2)

    bill = PurchaseBill(
        supplier_name=(supplier_name or parsed.get("supplier_name") or "Wholesale Supplier").strip(),
        bill_number=(bill_number or parsed.get("bill_number") or f"BILL-{int(time.time()) % 100000}").strip(),
        bill_date=(bill_date or parsed.get("bill_date") or utcnow().date().isoformat()).strip(),
        input_format=input_format,
        raw_text=str(parsed.get("raw_text") or extracted_text or f"[{input_format} bill]"),
        media_path=media_path,
        status="draft",
        items_json=resolved_lines,
        estimated_cost=est_cost_total,
        estimated_retail_value=est_retail_total,
        estimated_margin=est_margin,
        provider=provider,
    )
    db.add(bill)
    await db.commit()
    await db.refresh(bill)

    if auto_commit and resolved_lines:
        return await confirm_purchase_bill(db, bill.id)

    return serialize_purchase_bill(bill)


async def confirm_purchase_bill(
    db: AsyncSession,
    bill_id: str,
    items_override: Optional[list[dict[str, Any]]] = None,
) -> dict[str, Any]:
    bill = await db.get(PurchaseBill, bill_id)
    if not bill:
        raise ValueError("Purchase bill not found")
    if bill.status == "committed":
        raise ValueError("Purchase bill is already committed to inventory")

    items = items_override if items_override is not None else list(bill.items_json or [])
    if not items:
        raise ValueError("No items found in purchase bill to restock")

    est_cost = 0.0
    est_retail = 0.0
    updated_lines: list[dict[str, Any]] = []

    for line in items:
        raw_name = str(line.get("raw_name") or line.get("name") or "").strip()
        sku_code = (line.get("sku_code") or "").strip() or (_slug_sku_code(raw_name) if raw_name else "")
        qty = max(0, int(float(line.get("qty", 0) or 0)))
        unit_cost = round(float(line.get("unit_cost", 0.0) or 0.0), 2)
        requested_sell = round(float(line.get("sell_price", 0.0) or 0.0), 2)
        sku = None
        if sku_code:
            res = await db.execute(select(SkuCatalog).where(SkuCatalog.sku_code == sku_code))
            sku = res.scalar_one_or_none()
        if sku and qty > 0:
            sku.stock_qty += qty
            if unit_cost > 0:
                sku.cost_price = unit_cost
            else:
                unit_cost = round(float(sku.cost_price or sku.unit_price * 0.84), 2)
            if requested_sell > 0:
                sku.unit_price = requested_sell
            sell_price = round(float(sku.unit_price), 2)
        elif not sku and raw_name and qty > 0:
            sell_price = requested_sell if requested_sell > 0 else round((unit_cost * 1.18) if unit_cost > 0 else 100.0, 2)
            unit_label = str(line.get("unit") or "unit")
            embed_text = f"{sku_code} {raw_name} {unit_label}"
            emb, _, _ = sie_service.encode_text(embed_text, is_query=False)
            if not emb:
                emb = deterministic_local_embedding(embed_text, dim=256)
            sku = SkuCatalog(
                sku_code=sku_code,
                name=str(line.get("name") or raw_name),
                category="Supplier Restock",
                pack_size=unit_label,
                unit=unit_label,
                unit_price=sell_price,
                cost_price=unit_cost or round(sell_price * 0.84, 2),
                stock_qty=qty,
                aliases=[raw_name.lower()],
                embedding=emb,
            )
            db.add(sku)
            await db.flush()
        else:
            sell_price = requested_sell

        line_cost = round(unit_cost * qty, 2)
        line_retail = round(sell_price * qty, 2)
        est_cost += line_cost
        est_retail += line_retail

        updated_lines.append(
            {
                **line,
                "status": "matched" if sku else line.get("status", "unmatched"),
                "sku_code": sku.sku_code if sku else sku_code,
                "name": sku.name if sku else line.get("name", ""),
                "unit": sku.unit if sku else line.get("unit", "unit"),
                "qty": qty,
                "unit_cost": unit_cost,
                "line_cost": line_cost,
                "sell_price": sell_price,
                "line_retail_value": line_retail,
                "line_margin": round(line_retail - line_cost, 2),
                "projected_stock": sku.stock_qty if sku else line.get("projected_stock", 0),
            }
        )

    bill.items_json = updated_lines
    bill.estimated_cost = round(est_cost, 2)
    bill.estimated_retail_value = round(est_retail, 2)
    bill.estimated_margin = round(est_retail - est_cost, 2)
    bill.status = "committed"
    bill.committed_at = utcnow()
    await db.commit()
    await db.refresh(bill)
    return serialize_purchase_bill(bill)


async def delete_draft_purchase_bill(db: AsyncSession, bill_id: str) -> None:
    bill = await db.get(PurchaseBill, bill_id)
    if not bill:
        raise ValueError("Purchase bill not found")
    if bill.status == "committed":
        raise ValueError("Committed purchase bills cannot be deleted")
    await db.delete(bill)
    await db.commit()


def serialize_purchase_bill(bill: PurchaseBill) -> dict[str, Any]:
    margin_pct = (
        round((bill.estimated_margin / bill.estimated_retail_value) * 100, 1)
        if bill.estimated_retail_value > 0
        else 0.0
    )
    return {
        "id": bill.id,
        "supplier_name": bill.supplier_name,
        "bill_number": bill.bill_number,
        "bill_date": bill.bill_date,
        "input_format": bill.input_format,
        "raw_text": bill.raw_text,
        "status": bill.status,
        "items": bill.items_json or [],
        "estimated_cost": bill.estimated_cost,
        "estimated_retail_value": bill.estimated_retail_value,
        "estimated_margin": bill.estimated_margin,
        "margin_pct": margin_pct,
        "provider": bill.provider,
        "created_at": bill.created_at.isoformat() if bill.created_at else None,
        "committed_at": bill.committed_at.isoformat() if bill.committed_at else None,
    }
