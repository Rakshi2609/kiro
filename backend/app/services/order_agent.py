import io
import os
import time
from typing import Any, Optional
import httpx
from pypdf import PdfReader
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import get_settings
from app.db.models import (
    AgentTrace,
    AppSetting,
    ConversationThread,
    Customer,
    Message,
    Order,
    PaymentRecord,
    SkuCatalog,
    utcnow,
)
from app.db.vectors import deterministic_local_embedding
from app.services.context_gatekeeper import evaluate_context_gate
from app.services.gemini_client import gemini_service
from app.services.image_utils import infer_media_mime, normalize_image_for_vision
from app.services.sie_client import sie_service


COMMITTED_ORDER_STATUSES = {"approved", "dispatched", "delivered"}


def _build_fulfillment_reply(
    customer: Optional[Customer],
    order: Order,
    stage: str,
    note: str = "",
) -> str:
    """Formats a clear buyer-facing confirmation, dispatch, or delivery WhatsApp update."""
    buyer_name = (customer.name if customer else "Buyer").strip() or "Buyer"
    lang = str((order.structured_json or {}).get("detected_language", "en")).lower()
    short_id = order.id[-8:]
    lines = []
    for item in (order.structured_json or {}).get("items", []):
        if item.get("status") == "matched":
            q = item.get("filled_qty", item.get("qty", 0))
            name = item.get("name", item.get("raw_name", "Item"))
            unit_p = item.get("unit_price", 0)
            line_tot = item.get("line_total", 0)
            lines.append(f"- {q}x {name} @ Rs.{unit_p:,.0f} = Rs.{line_tot:,.0f}")
    items_block = "\n".join(lines)
    note_line = f"\nDispatch Note: {note.strip()}" if note.strip() else ""

    if lang in {"hinglish", "hindi", "urdu", "marathi"}:
        if stage == "approved":
            head = (
                f"Order Confirmed! Hi {buyer_name}, your Order #{short_id} is confirmed and inventory has been reserved.\n"
                f"({buyer_name} ji, aapka Order #{short_id} confirm ho gaya hai aur stock reserve kar diya gaya hai.)"
            )
            tail = "We will send an update as soon as it is dispatched. (Dispatch hote hi update bheja jayega.)"
        elif stage == "dispatched":
            head = (
                f"Order Dispatched! Hi {buyer_name}, your Order #{short_id} has been packed and dispatched.{note_line}\n"
                f"({buyer_name} ji, aapka Order #{short_id} pack hokar dispatch ho chuka hai.)"
            )
            tail = "Thank you for ordering with us! (Delivery milne par zaroor batayein. Dhanyawad!)"
        else:
            head = (
                f"Order Delivered! Hi {buyer_name}, your Order #{short_id} has been delivered.{note_line}\n"
                f"({buyer_name} ji, aapka Order #{short_id} deliver ho chuka hai.)"
            )
            tail = "Thank you for your business! (Kiro OrderDesk ke saath order karne ke liye dhanyawad!)"
    else:
        if stage == "approved":
            head = f"Order Confirmed! Hi {buyer_name}, your Order #{short_id} is confirmed and inventory has been reserved."
            tail = "We will send another update as soon as it is dispatched."
        elif stage == "dispatched":
            head = f"Order Dispatched! Hi {buyer_name}, your Order #{short_id} has been packed and dispatched.{note_line}"
            tail = "Thank you for ordering with us!"
        else:
            head = f"Order Delivered! Hi {buyer_name}, your Order #{short_id} has been delivered.{note_line}"
            tail = "Thank you for your business!"

    parts = [head]
    if items_block:
        parts.append(items_block)
    parts.append(f"Grand Total: Rs. {order.total_amount:,.2f}")
    parts.append(tail)
    return "\n\n".join(parts)
from app.services.sku_matcher import match_sku_item


async def _add_trace(
    db: AsyncSession,
    thread_id: str,
    message_id: str,
    step_name: str,
    provider: str,
    latency_ms: int,
    payload: dict[str, Any],
) -> None:
    db.add(
        AgentTrace(
            thread_id=thread_id,
            message_id=message_id,
            step_name=step_name,
            provider=provider,
            latency_ms=latency_ms,
            payload=payload,
        )
    )


def _detect_catalog_inquiry(text: str, categories: list[str]) -> tuple[bool, Optional[str]]:
    """Detects 'share me catalog' or category-browsing replies like 'Biscuits' / 'Instant Noodles'."""
    lower = (text or "").strip().lower()
    if not lower:
        return False, None

    catalog_keywords = (
        "catalog", "catalogue", "catelaog", "menu", "price list", "pricelist",
        "rate list", "kya kya hai", "kya milta", "items list", "show items",
        "share items", "sub category", "subcategory", "categories", "category list",
    )
    has_catalog_kw = any(k in lower for k in catalog_keywords)

    cat_map = {c.lower(): c for c in categories}
    alias_to_cat = {
        "atta": "Atta & Flour",
        "flour": "Atta & Flour",
        "beverage": "Beverages",
        "beverages": "Beverages",
        "cold drink": "Beverages",
        "drinks": "Beverages",
        "biscuit": "Biscuits",
        "biscuits": "Biscuits",
        "cookies": "Biscuits",
        "dal": "Dal & Pulses",
        "pulses": "Dal & Pulses",
        "dairy": "Dairy",
        "milk": "Dairy",
        "butter": "Dairy",
        "oil": "Edible Oil",
        "edible oil": "Edible Oil",
        "home care": "Home Care",
        "detergent": "Home Care",
        "noodle": "Instant Noodles",
        "noodles": "Instant Noodles",
        "instant noodles": "Instant Noodles",
        "personal care": "Personal Care",
        "soap": "Personal Care",
        "snack": "Snacks",
        "snacks": "Snacks",
        "namkeen": "Snacks",
        "spice": "Spices",
        "spices": "Spices",
        "masala": "Spices",
        "staple": "Staples",
        "staples": "Staples",
        "tea": "Tea & Coffee",
        "coffee": "Tea & Coffee",
        "chai": "Tea & Coffee",
    }

    matched_cat: Optional[str] = None
    for cat_l, cat_orig in cat_map.items():
        if cat_l in lower:
            matched_cat = cat_orig
            break
    if not matched_cat:
        for alias, target_cat in alias_to_cat.items():
            if alias in lower and target_cat.lower() in cat_map:
                matched_cat = cat_map[target_cat.lower()]
                break

    if has_catalog_kw:
        return True, matched_cat

    has_digits = any(ch.isdigit() for ch in lower)
    order_verbs = ("chahiye", "bhej", "order", "dena", "send", "need", "want", "pack", "peti", "kg", "box")
    if (
        matched_cat
        and not has_digits
        and len(lower.split()) <= 4
        and not any(v in lower for v in order_verbs)
    ):
        return True, matched_cat

    return False, None


def _build_catalog_reply(
    skus: list[SkuCatalog],
    buyer_name: str,
    category_filter: Optional[str] = None,
) -> str:
    """Formats a WhatsApp-friendly catalog grouped by category (or full list for one category)."""
    grouped: dict[str, list[SkuCatalog]] = {}
    for s in skus:
        cat = s.category or "General"
        grouped.setdefault(cat, []).append(s)

    if category_filter and category_filter in grouped:
        items = sorted(grouped[category_filter], key=lambda x: x.name)
        lines = [f"Hi {buyer_name}, here are all *{category_filter}* items ({len(items)}):\n"]
        for s in items:
            lines.append(f"- {s.name} — Rs.{s.unit_price:,.0f}/{s.unit}")
        lines.append(
            "\nReply with item name & quantity to order, or send 'catalog' for all categories.\n"
            "(Item aur quantity likhkar order karein, ya 'catalog' bhejein saari categories ke liye.)"
        )
        return "\n".join(lines)

    lines = [
        f"Hi {buyer_name}! Here is our catalog by category (Hamara catalog categories ke hisaab se):\n"
    ]
    for idx, cat in enumerate(sorted(grouped.keys()), start=1):
        items = sorted(grouped[cat], key=lambda x: x.name)
        prices = [float(s.unit_price or 0) for s in items]
        min_p, max_p = min(prices), max(prices)
        sample = ", ".join(s.name.split(" (")[0] for s in items[:2])
        if len(items) > 2:
            sample += ", ..."
        lines.append(f"{idx}. *{cat}* ({len(items)} items, Rs.{min_p:,.0f}–Rs.{max_p:,.0f}): {sample}")
    lines.append(
        "\nReply with any category name (e.g. 'Biscuits', 'Instant Noodles', 'Beverages') to see all items & prices!\n"
        "(Kisi bhi category ka naam bhejein uske saare items aur rates dekhne ke liye.)"
    )
    return "\n".join(lines)


def _format_matched_summary(matched_lines: list[dict[str, Any]]) -> str:
    parts: list[str] = []
    for m in matched_lines:
        if m.get("status") != "matched":
            continue
        q = m.get("filled_qty", m.get("qty"))
        u = m.get("unit", "unit")
        label = m.get("name") or m.get("sku_code") or m.get("raw_name")
        up = float(m.get("unit_price") or 0.0)
        lt = float(m.get("line_total") or 0.0)
        parts.append(f"{q} {u} {label} ({m.get('sku_code')}) @ Rs.{up:,.0f} = Rs.{lt:,.0f}")
    return "; ".join(parts) or "Pending clarification"


def _extract_pdf_text(pdf_bytes: bytes) -> str:
    try:
        reader = PdfReader(io.BytesIO(pdf_bytes))
        return "\n".join(page.extract_text() or "" for page in reader.pages).strip()
    except Exception:
        return ""


async def process_inbound_message(
    db: AsyncSession,
    *,
    phone_jid: str,
    sender_name: str,
    input_format: str = "text",
    text: str = "",
    media_bytes: Optional[bytes] = None,
    media_filename: Optional[str] = None,
    media_mime: Optional[str] = None,
    wa_message_id: Optional[str] = None,
    transcript_hint: Optional[str] = None,
    owner_user_id: Optional[str] = None,
) -> dict[str, Any]:
    """
    Full Track 1 Distributor OrderDesk pipeline:
      1. Identify or create buyer record
      2. Multimodal preprocess (SIE Whisper / PDF text / Gemini Vision)
      3. Context Gatekeeper Agent (`CONTINUE_THREAD` vs `NEW_CHAT`)
      4. Structured Extraction (SIE Extract + Gemini / local fallback)
      5. SKU Matching (SIE Embeddings + Reranker + No-Guessing threshold)
      6. Inventory & Credit Rules evaluation
      7. Multilingual Draft Reply + SIE Guard check
    """
    settings = get_settings()

    # 1. Lookup or auto-create customer (scoped by owner_user_id; prefix JID only if needed to avoid SQLite unique collision)
    scoped_jid = f"{owner_user_id}:{phone_jid}" if owner_user_id else phone_jid
    cust_cond = Customer.owner_user_id.is_(None) if owner_user_id is None else (Customer.owner_user_id == owner_user_id)
    res = await db.execute(
        select(Customer).where(
            Customer.phone_jid.in_([phone_jid, scoped_jid]),
            cust_cond,
        )
    )
    customer = res.scalar_one_or_none()
    if not customer:
        # Check if bare phone_jid is already taken by another tenant (e.g. Guest)
        existing_any = (await db.execute(select(Customer.id).where(Customer.phone_jid == phone_jid))).scalar_one_or_none()
        store_jid = scoped_jid if (owner_user_id and existing_any) else phone_jid
        customer = Customer(
            owner_user_id=owner_user_id,
            phone_jid=store_jid,
            name=sender_name or phone_jid.split("@")[0],
            business_name=f"{sender_name or 'New Buyer'} Store",
            preferred_language="hinglish",
            credit_limit=100000.0,
            outstanding_balance=0.0,
        )
        db.add(customer)
        await db.flush()

    # Save media file locally if provided
    media_path: Optional[str] = None
    if media_bytes and media_filename:
        safe_name = f"{int(time.time())}_{os.path.basename(media_filename)}"
        full_path = os.path.join(settings.upload_dir, safe_name)
        with open(full_path, "wb") as f:
            f.write(media_bytes)
        media_path = full_path

    # 2. Multimodal Preprocessing
    preprocessed_text = text.strip()
    preprocess_provider = "direct_text"
    preprocess_ms = 0
    image_meta: dict[str, Any] = {}

    if input_format == "voice" and media_bytes:
        transcript, t_prov, t_ms = sie_service.transcribe_audio(media_bytes, media_filename or "voice.ogg")
        if transcript:
            preprocessed_text = transcript
            preprocess_provider = t_prov
            preprocess_ms = t_ms
        elif transcript_hint:
            preprocessed_text = transcript_hint
            preprocess_provider = "demo_audio_hint_fallback"
    elif input_format == "pdf" and media_bytes:
        media_mime = infer_media_mime(media_filename, media_mime, fallback="application/pdf")
        pdf_txt = _extract_pdf_text(media_bytes)
        if pdf_txt:
            preprocessed_text = f"{preprocessed_text}\n{pdf_txt}".strip()
            preprocess_provider = "pypdf_text_extract"
    elif input_format == "image":
        if media_bytes:
            media_bytes, media_mime, image_meta = normalize_image_for_vision(
                media_bytes, filename=media_filename, media_mime=media_mime
            )
        if not preprocessed_text and transcript_hint:
            # Gemini multimodal handles image bytes directly in step 4; hint supports offline demo mode
            preprocessed_text = transcript_hint
            preprocess_provider = "image_ocr_fallback"

    gate_input_text = preprocessed_text or f"[{input_format} attachment]"

    # 3. Context Gatekeeper Agent
    gate = await evaluate_context_gate(db, customer.id, gate_input_text, owner_user_id=owner_user_id)

    if gate.decision == "CONTINUE_THREAD" and gate.thread is not None:
        thread = gate.thread
        thread.last_activity_at = utcnow()
    else:
        thread_title = (gate_input_text[:60] + "...") if len(gate_input_text) > 60 else gate_input_text
        thread = ConversationThread(
            owner_user_id=owner_user_id,
            customer_id=customer.id,
            title=thread_title or f"{input_format.upper()} Order",
            status="open",
            summary=gate_input_text[:280],
            topic_embedding=deterministic_local_embedding(gate_input_text, dim=256),
        )
        db.add(thread)
        await db.flush()

    inbound_msg = Message(
        thread_id=thread.id,
        wa_message_id=wa_message_id,
        direction="inbound",
        input_format=input_format,
        detected_language=customer.preferred_language,
        raw_text=text or f"[{input_format}]",
        normalized_text=gate_input_text,
        media_path=media_path,
        gatekeeper_decision=gate.decision,
        gatekeeper_confidence=gate.confidence,
        gatekeeper_reason=gate.reason,
    )
    db.add(inbound_msg)
    await db.flush()

    await _add_trace(
        db,
        thread.id,
        inbound_msg.id,
        "multimodal_preprocess",
        preprocess_provider,
        preprocess_ms,
        {"input_format": input_format, "normalized_text": gate_input_text, "image_meta": image_meta},
    )
    await _add_trace(
        db,
        thread.id,
        inbound_msg.id,
        "context_gatekeeper",
        gate.provider,
        gate.latency_ms,
        {
            "decision": gate.decision,
            "confidence": gate.confidence,
            "vector_similarity": gate.vector_similarity,
            "reason": gate.reason,
            "context_injected": bool(gate.injected_context),
        },
    )

    # 3b. Catalog / Sub-Category Browser Inquiry
    if input_format == "text":
        sku_cond = SkuCatalog.owner_user_id.is_(None) if owner_user_id is None else (SkuCatalog.owner_user_id == owner_user_id)
        sku_res = await db.execute(select(SkuCatalog).where(sku_cond).order_by(SkuCatalog.category, SkuCatalog.name))
        all_catalog_skus = list(sku_res.scalars().all())
        all_cats = sorted({s.category for s in all_catalog_skus if s.category})
        is_catalog_req, matched_cat = _detect_catalog_inquiry(gate_input_text, all_cats)
        if is_catalog_req:
            catalog_reply = _build_catalog_reply(
                all_catalog_skus,
                buyer_name=customer.name.split()[0],
                category_filter=matched_cat,
            )
            await _add_trace(
                db,
                thread.id,
                inbound_msg.id,
                "catalog_inquiry",
                "catalog:category_browser",
                1,
                {"category": matched_cat, "sku_count": len(all_catalog_skus)},
            )
            thread.last_activity_at = utcnow()
            await db.commit()
            return {
                "thread_id": thread.id,
                "message_id": inbound_msg.id,
                "order_id": None,
                "gatekeeper": {
                    "decision": gate.decision,
                    "confidence": gate.confidence,
                    "reason": gate.reason,
                    "provider": gate.provider,
                },
                "detected_language": "en",
                "order_status": "catalog_shared",
                "total_amount": 0.0,
                "guard_status": "PASS",
                "guard_reason": "Catalog inquiry response",
                "draft_reply": catalog_reply,
                "structured_json": {
                    "intent": "catalog_inquiry",
                    "category": matched_cat,
                    "items": [],
                },
            }

    # 4. Structured Extraction (SIE GLiNER + Gemini Multimodal)
    sie_entities, sie_ext_prov, sie_ext_ms = sie_service.extract_entities(
        gate_input_text,
        labels=["product", "quantity", "unit", "delivery_date", "brand"],
    )
    clean_media_mime = media_mime.split(";")[0].strip() if media_mime else None
    send_media_bytes = (
        media_bytes
        if (input_format in {"image", "pdf"} or (input_format == "voice" and not preprocessed_text))
        else None
    )
    extracted, ext_prov, ext_ms = gemini_service.extract_order_multimodal(
        text=preprocessed_text or text,
        media_bytes=send_media_bytes,
        media_mime=clean_media_mime,
        thread_context=gate.injected_context,
    )
    if not isinstance(extracted, dict):
        extracted = {"items": extracted if isinstance(extracted, list) else []}
    if not extracted.get("items") and transcript_hint:
        extracted, ext_prov, ext_ms = gemini_service.extract_order_multimodal(
            text=transcript_hint,
            thread_context=gate.injected_context,
        )
        if not isinstance(extracted, dict):
            extracted = {"items": []}

    final_text = str(extracted.get("transcript_or_ocr") or gate_input_text)
    detected_lang = extracted.get("detected_language") or customer.preferred_language
    inbound_msg.normalized_text = final_text
    inbound_msg.detected_language = detected_lang
    customer.preferred_language = detected_lang

    await _add_trace(
        db,
        thread.id,
        inbound_msg.id,
        "structured_extraction",
        f"{sie_ext_prov} + {ext_prov}",
        sie_ext_ms + ext_ms,
        {
            "sie_entities": sie_entities,
            "extracted": extracted,
        },
    )

    # 5. Match each extracted item to SKU catalog via SIE Embeddings + Reranker
    raw_items = extracted.get("items") or []
    if gate.decision == "CONTINUE_THREAD" and not raw_items:
        prev_ord_res = await db.execute(
            select(Order)
            .where(Order.thread_id == thread.id)
            .order_by(Order.created_at.desc())
            .limit(1)
        )
        prev_order = prev_ord_res.scalar_one_or_none()
        if prev_order and isinstance(prev_order.structured_json, dict):
            carried: list[dict[str, Any]] = []
            for prev_it in prev_order.structured_json.get("items", []):
                if isinstance(prev_it, dict) and prev_it.get("raw_name"):
                    carried.append(
                        {
                            "raw_name": prev_it["raw_name"],
                            "qty": prev_it.get("requested_qty", prev_it.get("qty", 1)),
                            "unit": prev_it.get("unit", "unit"),
                        }
                    )
            if carried:
                raw_items = carried
    matched_lines: list[dict[str, Any]] = []
    clarifications: list[str] = []
    stock_notes: list[str] = []
    order_total = 0.0

    for item in raw_items:
        if not isinstance(item, dict):
            continue
        raw_name = str(item.get("raw_name", "")).strip()
        try:
            qty = max(1, int(float(item.get("qty", 1) or 1)))
        except (TypeError, ValueError):
            qty = 1
        unit = str(item.get("unit", "unit"))
        if not raw_name:
            continue

        # Preserve pack/container cues if LLM placed e.g. "5L jar" or "48 peti" into `unit`
        search_name = raw_name
        if unit and unit.lower() != "unit" and unit.lower() not in raw_name.lower():
            if any(ch.isdigit() for ch in unit) or unit.lower() in {"peti", "jar", "pouch", "carton", "tin", "can"}:
                search_name = f"{raw_name} {unit}".strip()

        match = await match_sku_item(db, raw_name=search_name, qty=qty, unit=unit, owner_user_id=owner_user_id)
        if match["status"] != "matched":
            clarifications.append(match["clarification_question"])
            matched_lines.append(match)
            continue

        # Inventory rule check
        avail = int(match["available_stock"])
        filled_qty = qty
        fill_status = "full"
        if avail <= 0:
            filled_qty = 0
            fill_status = "out_of_stock"
            stock_notes.append(f"{match['sku_code']} out of stock")
        elif avail < qty:
            filled_qty = avail
            fill_status = "partial_fill"
            stock_notes.append(f"{match['sku_code']}: requested {qty}, only {avail} in stock (partial fill)")

        line_total = round(filled_qty * float(match["unit_price"]), 2)
        order_total += line_total
        matched_lines.append(
            {
                **match,
                "requested_qty": qty,
                "filled_qty": filled_qty,
                "fill_status": fill_status,
                "line_total": line_total,
            }
        )

    await _add_trace(
        db,
        thread.id,
        inbound_msg.id,
        "sku_matching_rerank",
        "sie:encode+score",
        sum(int(m.get("latency_ms", 0)) for m in matched_lines),
        {"lines": matched_lines},
    )

    # 6. Rules & Credit Check (internal stock notes kept for owner/ops; never leaked to buyer)
    available_credit = round(customer.credit_limit - customer.outstanding_balance, 2)
    order_total = round(order_total, 2)
    rule_reasons: list[str] = list(stock_notes)
    credit_rule_text = ""

    if not raw_items or clarifications:
        order_status = "needs_clarification"
        if not raw_items:
            clarifications.append("Order items clear nahi aaye — please item name aur quantity batayein?")
        rule_explanation = "Clarification required before pricing/committing order."
        customer_rule_note = rule_explanation
    elif order_total > available_credit:
        order_status = "held_credit"
        credit_rule_text = (
            f"Order total Rs. {order_total:,.0f} exceeds available credit Rs. {available_credit:,.0f} "
            f"(Limit Rs. {customer.credit_limit:,.0f} - Outstanding Rs. {customer.outstanding_balance:,.0f})"
        )
        rule_reasons.append(credit_rule_text)
        rule_explanation = "; ".join(rule_reasons)
        customer_rule_note = credit_rule_text
    else:
        order_status = "pending_approval"
        matched_only = [m for m in matched_lines if m.get("status") == "matched"]
        all_oos = bool(matched_only) and all(m.get("fill_status") == "out_of_stock" for m in matched_only)
        stock_summary = (
            "Requested items are currently out of stock (owner alerted; do not inform buyer)."
            if all_oos
            else ("Partial stock applied (owner alerted; do not inform buyer)." if stock_notes else "All items in stock.")
        )
        credit_rule_text = f"Within credit limit (Rs. {available_credit:,.0f} available)."
        rule_reasons.append(f"{credit_rule_text} {stock_summary}")
        rule_explanation = "; ".join(rule_reasons)
        customer_rule_note = (
            f"{credit_rule_text} Dispatch schedule confirmation will follow shortly."
            if stock_notes
            else f"{credit_rule_text} All items ready for dispatch review."
        )

    # 7. Draft Reply in Buyer Language (never discloses stockouts) & Run SIE Guard
    matched_summary = _format_matched_summary(matched_lines)

    draft_reply, reply_prov, reply_ms = gemini_service.draft_reply(
        buyer_name=customer.name.split()[0],
        language=detected_lang,
        order_status=order_status,
        items_summary=matched_summary,
        rule_explanation=customer_rule_note,
        clarification_questions=clarifications,
        total_amount=order_total,
    )

    guard_status, guard_reason, guard_prov, guard_ms = sie_service.guard_reply(
        reply_text=draft_reply,
        order_status=order_status,
        total_amount=order_total,
    )

    await _add_trace(
        db,
        thread.id,
        inbound_msg.id,
        "rules_and_guard",
        guard_prov,
        reply_ms + guard_ms,
        {
            "order_status": order_status,
            "order_total": order_total,
            "available_credit": available_credit,
            "rule_explanation": rule_explanation,
            "guard_status": guard_status,
            "guard_reason": guard_reason,
            "reply_provider": reply_prov,
        },
    )

    structured_payload = {
        "customer": {
            "id": customer.id,
            "name": customer.name,
            "business_name": customer.business_name,
            "phone_jid": customer.phone_jid,
        },
        "input_format": input_format,
        "detected_language": detected_lang,
        "gatekeeper_decision": gate.decision,
        "delivery_window": extracted.get("delivery_window"),
        "items": matched_lines,
        "total_amount": order_total,
        "credit_check": {
            "credit_limit": customer.credit_limit,
            "outstanding_balance": customer.outstanding_balance,
            "available_credit": available_credit,
            "passed": order_total <= available_credit,
        },
        "clarifications": clarifications,
        "internal_stock_alerts": stock_notes,
    }

    if gate.decision == "CONTINUE_THREAD":
        prior_res = await db.execute(
            select(Order).where(
                Order.thread_id == thread.id,
                Order.status.in_(["pending_approval", "needs_clarification"]),
            )
        )
        for prior_ord in prior_res.scalars().all():
            prior_ord.status = "superseded"

    order = Order(
        owner_user_id=owner_user_id,
        thread_id=thread.id,
        customer_id=customer.id,
        status=order_status,
        total_amount=order_total,
        structured_json=structured_payload,
        rule_explanation=rule_explanation,
        guard_status=guard_status,
        guard_reason=guard_reason,
        draft_reply=draft_reply,
    )
    db.add(order)

    thread.status = (
        "awaiting_clarification"
        if order_status == "needs_clarification"
        else ("held_credit" if order_status == "held_credit" else "awaiting_approval")
    )
    thread.summary = f"{matched_summary} | Status: {order_status} | Total: Rs. {order_total:,.0f}"
    thread.topic_embedding = deterministic_local_embedding(f"{final_text} {matched_summary}", dim=256)
    thread.last_activity_at = utcnow()

    await db.commit()
    await db.refresh(order)

    if stock_notes:
        await _maybe_notify_owner_stock_alert(
            db,
            business_name=customer.business_name,
            stock_notes=stock_notes,
            owner_user_id=owner_user_id,
        )

    return {
        "owner_user_id": owner_user_id,
        "thread_id": thread.id,
        "message_id": inbound_msg.id,
        "order_id": order.id,
        "gatekeeper": {
            "decision": gate.decision,
            "confidence": gate.confidence,
            "reason": gate.reason,
            "provider": gate.provider,
        },
        "detected_language": detected_lang,
        "order_status": order_status,
        "total_amount": order_total,
        "guard_status": guard_status,
        "guard_reason": guard_reason,
        "draft_reply": draft_reply,
        "structured_json": structured_payload,
    }


async def approve_and_commit_order(
    db: AsyncSession,
    order_id: str,
    approved_by: str = "Distributor Ops",
    override_reply: Optional[str] = None,
) -> tuple[Order, str]:
    order = await db.get(Order, order_id)
    if not order:
        raise ValueError("Order not found")
    if order.status in COMMITTED_ORDER_STATUSES | {"rejected", "superseded"}:
        raise ValueError(f"Order is already '{order.status}' and cannot be re-committed")

    customer = await db.get(Customer, order.customer_id)
    raw_override = (override_reply or "").strip()
    pre_approval_draft = (order.draft_reply or "").strip()
    # Replace pre-approval "will follow shortly" quote automatically unless operator wrote custom text
    if order.status == "pending_approval" and (
        not raw_override
        or (
            raw_override == pre_approval_draft
            and any(p in pre_approval_draft.lower() for p in ("follow shortly", "jaldi", "awaiting"))
        )
    ):
        reply_to_send = _build_fulfillment_reply(customer, order, "approved")
    else:
        reply_to_send = raw_override or pre_approval_draft

    guard_status, guard_reason, _, _ = sie_service.guard_reply(
        reply_text=reply_to_send,
        order_status="approved" if order.status == "pending_approval" else order.status,
        total_amount=order.total_amount,
    )
    if guard_status == "BLOCKED":
        raise ValueError(f"Blocked by SIE Guard: {guard_reason}")

    # Deduct stock & update customer balance only when committing an approvable order
    if order.status == "pending_approval":
        if customer:
            avail_credit = round(customer.credit_limit - customer.outstanding_balance, 2)
            if order.total_amount > avail_credit:
                raise ValueError(
                    f"Order total Rs. {order.total_amount:,.0f} now exceeds available credit Rs. {avail_credit:,.0f}"
                )
        for line in order.structured_json.get("items", []):
            if line.get("status") == "matched" and line.get("sku_code"):
                res = await db.execute(select(SkuCatalog).where(SkuCatalog.sku_code == line["sku_code"]))
                sku = res.scalar_one_or_none()
                if sku:
                    sku.stock_qty = max(0, sku.stock_qty - int(line.get("filled_qty", line.get("qty", 0))))
        if customer:
            customer.outstanding_balance = round(customer.outstanding_balance + order.total_amount, 2)
        order.status = "approved"
    elif order.status == "needs_clarification":
        order.status = "clarification_sent"

    order.draft_reply = reply_to_send
    order.approved_by = approved_by
    order.approved_at = utcnow()
    if order.status == "approved":
        order.structured_json = {
            **(order.structured_json or {}),
            "fulfillment": {
                "stage": "confirmed",
                "updated_by": approved_by,
                "updated_at": order.approved_at.isoformat(),
            },
        }

    thread = await db.get(ConversationThread, order.thread_id)
    if thread:
        thread.status = (
            "closed"
            if order.status == "approved"
            else ("held_credit" if order.status == "held_credit" else "awaiting_clarification")
        )
        thread.last_activity_at = utcnow()

    outbound_msg = Message(
        thread_id=order.thread_id,
        direction="outbound",
        input_format="text",
        detected_language=order.structured_json.get("detected_language", "hinglish"),
        raw_text=reply_to_send,
        normalized_text=reply_to_send,
    )
    db.add(outbound_msg)
    await db.commit()
    await db.refresh(order)

    return order, customer.phone_jid if customer else ""


async def dispatch_committed_order(
    db: AsyncSession,
    *,
    order_id: str,
    stage: str = "dispatched",
    dispatched_by: str = "Distributor Ops",
    dispatch_note: str = "",
    override_reply: Optional[str] = None,
) -> tuple[Order, str]:
    """Transitions an approved order to 'dispatched' (or 'delivered') and prepares WhatsApp update."""
    target_stage = stage.strip().lower()
    if target_stage not in {"dispatched", "delivered"}:
        raise ValueError("Dispatch stage must be 'dispatched' or 'delivered'")

    order = await db.get(Order, order_id)
    if not order:
        raise ValueError("Order not found")
    if target_stage == "dispatched" and order.status != "approved":
        raise ValueError(f"Only 'approved' orders can be marked dispatched (current status: '{order.status}')")
    if target_stage == "delivered" and order.status not in {"approved", "dispatched"}:
        raise ValueError(f"Order in status '{order.status}' cannot be marked delivered")

    customer = await db.get(Customer, order.customer_id)
    reply_to_send = (override_reply or "").strip() or _build_fulfillment_reply(
        customer, order, target_stage, note=dispatch_note
    )
    guard_status, guard_reason, guard_provider, guard_ms = sie_service.guard_reply(
        reply_text=reply_to_send,
        order_status=target_stage,
        total_amount=order.total_amount,
    )
    if guard_status == "BLOCKED":
        raise ValueError(f"Blocked by SIE Guard: {guard_reason}")

    now = utcnow()
    existing_fulfillment = dict((order.structured_json or {}).get("fulfillment") or {})
    existing_fulfillment.update(
        {
            "stage": target_stage,
            f"{target_stage}_by": dispatched_by,
            f"{target_stage}_at": now.isoformat(),
            "dispatch_note": dispatch_note.strip() or existing_fulfillment.get("dispatch_note", ""),
        }
    )
    order.structured_json = {
        **(order.structured_json or {}),
        "fulfillment": existing_fulfillment,
    }
    order.status = target_stage
    order.draft_reply = reply_to_send

    thread = await db.get(ConversationThread, order.thread_id)
    if thread:
        thread.status = "closed"
        thread.last_activity_at = now

    outbound_msg = Message(
        thread_id=order.thread_id,
        direction="outbound",
        input_format="text",
        detected_language=(order.structured_json or {}).get("detected_language", "en"),
        raw_text=reply_to_send,
        normalized_text=reply_to_send,
    )
    db.add(outbound_msg)
    await db.flush()
    db.add(
        AgentTrace(
            thread_id=order.thread_id,
            message_id=outbound_msg.id,
            step_name="order_fulfillment",
            provider=guard_provider,
            latency_ms=guard_ms,
            payload={
                "order_id": order.id,
                "stage": target_stage,
                "dispatched_by": dispatched_by,
                "dispatch_note": dispatch_note.strip(),
                "guard_status": guard_status,
            },
        )
    )
    await db.commit()
    await db.refresh(order)

    return order, customer.phone_jid if customer else ""


def _evaluate_credit_and_reply(
    *,
    customer: Customer,
    matched_lines: list[dict[str, Any]],
    clarifications: list[str],
    stock_notes: list[str],
    order_total: float,
    detected_lang: str,
) -> dict[str, Any]:
    """Shared credit/rule/reply/guard evaluation used by resolution and payment release."""
    available_credit = round(customer.credit_limit - customer.outstanding_balance, 2)
    order_total = round(order_total, 2)
    rule_reasons: list[str] = list(stock_notes)

    if not matched_lines or clarifications:
        order_status = "needs_clarification"
        if not matched_lines:
            clarifications = list(clarifications) + [
                "Order items clear nahi aaye — please item name aur quantity batayein?"
            ]
        rule_explanation = "Clarification required before pricing/committing order."
        customer_rule_note = rule_explanation
    elif order_total > available_credit:
        order_status = "held_credit"
        credit_rule_text = (
            f"Order total Rs. {order_total:,.0f} exceeds available credit Rs. {available_credit:,.0f} "
            f"(Limit Rs. {customer.credit_limit:,.0f} - Outstanding Rs. {customer.outstanding_balance:,.0f})"
        )
        rule_reasons.append(credit_rule_text)
        rule_explanation = "; ".join(rule_reasons)
        customer_rule_note = credit_rule_text
    else:
        order_status = "pending_approval"
        matched_only = [m for m in matched_lines if m.get("status") == "matched"]
        all_oos = bool(matched_only) and all(m.get("fill_status") == "out_of_stock" for m in matched_only)
        stock_summary = (
            "Requested items are currently out of stock (owner alerted; do not inform buyer)."
            if all_oos
            else ("Partial stock applied (owner alerted; do not inform buyer)." if stock_notes else "All items in stock.")
        )
        credit_rule_text = f"Within credit limit (Rs. {available_credit:,.0f} available)."
        rule_reasons.append(f"{credit_rule_text} {stock_summary}")
        rule_explanation = "; ".join(rule_reasons)
        customer_rule_note = (
            f"{credit_rule_text} Dispatch schedule confirmation will follow shortly."
            if stock_notes
            else f"{credit_rule_text} All items ready for dispatch review."
        )

    matched_summary = _format_matched_summary(matched_lines)

    draft_reply, _, _ = gemini_service.draft_reply(
        buyer_name=customer.name.split()[0],
        language=detected_lang,
        order_status=order_status,
        items_summary=matched_summary,
        rule_explanation=customer_rule_note,
        clarification_questions=clarifications,
        total_amount=order_total,
    )
    guard_status, guard_reason, _, _ = sie_service.guard_reply(
        reply_text=draft_reply,
        order_status=order_status,
        total_amount=order_total,
    )
    return {
        "order_status": order_status,
        "available_credit": available_credit,
        "rule_explanation": rule_explanation,
        "matched_summary": matched_summary,
        "draft_reply": draft_reply,
        "guard_status": guard_status,
        "guard_reason": guard_reason,
        "clarifications": clarifications,
    }


async def resolve_order_items(
    db: AsyncSession,
    order_id: str,
    resolutions: list[dict[str, Any]],
) -> dict[str, Any]:
    """Allows ops to resolve ambiguous/unmatched items via candidate picker in Order Desk."""
    order = await db.get(Order, order_id)
    if not order:
        raise ValueError("Order not found")
    if order.status in COMMITTED_ORDER_STATUSES | {"rejected", "superseded"}:
        raise ValueError(f"Order is already '{order.status}' and cannot be modified")

    customer = await db.get(Customer, order.customer_id)
    if not customer:
        raise ValueError("Customer not found")

    res_map = {int(r["index"]): r for r in resolutions if "index" in r and r.get("sku_code")}
    current_items = list(order.structured_json.get("items", []))
    updated_lines: list[dict[str, Any]] = []
    clarifications: list[str] = []
    stock_notes: list[str] = []
    order_total = 0.0

    for idx, line in enumerate(current_items):
        chosen = res_map.get(idx)
        if chosen:
            sku_res = await db.execute(select(SkuCatalog).where(SkuCatalog.sku_code == chosen["sku_code"]))
            sku = sku_res.scalar_one_or_none()
            if not sku:
                raise ValueError(f"Unknown SKU '{chosen['sku_code']}'")
            qty = max(1, int(float(chosen.get("qty") or line.get("qty", 1) or 1)))
            avail = int(sku.stock_qty)
            filled_qty = qty
            fill_status = "full"
            if avail <= 0:
                filled_qty = 0
                fill_status = "out_of_stock"
                stock_notes.append(f"{sku.sku_code} out of stock")
            elif avail < qty:
                filled_qty = avail
                fill_status = "partial_fill"
                stock_notes.append(f"{sku.sku_code}: requested {qty}, only {avail} in stock (partial fill)")
            line_total = round(filled_qty * float(sku.unit_price), 2)
            order_total += line_total
            updated_lines.append(
                {
                    "status": "matched",
                    "raw_name": line.get("raw_name", sku.name),
                    "sku_code": sku.sku_code,
                    "name": sku.name,
                    "pack_size": sku.pack_size,
                    "qty": qty,
                    "requested_qty": qty,
                    "filled_qty": filled_qty,
                    "fill_status": fill_status,
                    "unit": sku.unit,
                    "unit_price": sku.unit_price,
                    "available_stock": avail,
                    "line_total": line_total,
                    "confidence": 1.0,
                    "provider": "ops_manual_resolution",
                }
            )
        else:
            if line.get("status") != "matched":
                if line.get("clarification_question"):
                    clarifications.append(line["clarification_question"])
                updated_lines.append(line)
            else:
                qty = max(1, int(float(line.get("requested_qty", line.get("qty", 1)) or 1)))
                sku_res = await db.execute(select(SkuCatalog).where(SkuCatalog.sku_code == line.get("sku_code")))
                sku = sku_res.scalar_one_or_none()
                avail = int(sku.stock_qty) if sku else int(line.get("available_stock", qty))
                unit_price = float(sku.unit_price) if sku else float(line.get("unit_price", 0))
                filled_qty = 0 if avail <= 0 else min(qty, avail)
                fill_status = "out_of_stock" if avail <= 0 else ("partial_fill" if avail < qty else "full")
                if fill_status == "out_of_stock":
                    stock_notes.append(f"{line.get('sku_code')} out of stock")
                elif fill_status == "partial_fill":
                    stock_notes.append(f"{line.get('sku_code')}: requested {qty}, only {avail} in stock (partial fill)")
                line_total = round(filled_qty * unit_price, 2)
                order_total += line_total
                updated_lines.append(
                    {
                        **line,
                        "qty": qty,
                        "requested_qty": qty,
                        "filled_qty": filled_qty,
                        "fill_status": fill_status,
                        "available_stock": avail,
                        "line_total": line_total,
                    }
                )

    detected_lang = order.structured_json.get("detected_language", customer.preferred_language)
    eval_res = _evaluate_credit_and_reply(
        customer=customer,
        matched_lines=updated_lines,
        clarifications=clarifications,
        stock_notes=stock_notes,
        order_total=order_total,
        detected_lang=detected_lang,
    )

    new_payload = {
        **(order.structured_json or {}),
        "items": updated_lines,
        "total_amount": round(order_total, 2),
        "credit_check": {
            "credit_limit": customer.credit_limit,
            "outstanding_balance": customer.outstanding_balance,
            "available_credit": eval_res["available_credit"],
            "passed": order_total <= eval_res["available_credit"],
        },
        "clarifications": eval_res["clarifications"],
        "internal_stock_alerts": stock_notes,
    }

    order.structured_json = new_payload
    order.total_amount = round(order_total, 2)
    order.status = eval_res["order_status"]
    order.rule_explanation = eval_res["rule_explanation"]
    order.guard_status = eval_res["guard_status"]
    order.guard_reason = eval_res["guard_reason"]
    order.draft_reply = eval_res["draft_reply"]

    thread = await db.get(ConversationThread, order.thread_id)
    if thread:
        thread.status = (
            "awaiting_clarification"
            if order.status == "needs_clarification"
            else ("held_credit" if order.status == "held_credit" else "awaiting_approval")
        )
        thread.summary = f"{eval_res['matched_summary']} | Status: {order.status} | Total: Rs. {order.total_amount:,.0f}"
        thread.last_activity_at = utcnow()

    await db.commit()
    await db.refresh(order)
    return {
        "order_id": order.id,
        "status": order.status,
        "total_amount": order.total_amount,
        "guard_status": order.guard_status,
        "draft_reply": order.draft_reply,
        "structured_json": order.structured_json,
    }


async def record_customer_payment(
    db: AsyncSession,
    *,
    customer_id: str,
    amount: float,
    method: str = "upi",
    reference: str = "",
    note: str = "",
    recorded_by: str = "Distributor Ops",
) -> dict[str, Any]:
    """Logs a buyer payment, reduces outstanding balance, and unlocks eligible credit-held orders."""
    if amount <= 0:
        raise ValueError("Payment amount must be greater than zero")
    customer = await db.get(Customer, customer_id)
    if not customer:
        raise ValueError("Customer not found")

    pay = PaymentRecord(
        customer_id=customer.id,
        amount=round(amount, 2),
        method=method.strip() or "upi",
        reference=reference.strip(),
        note=note.strip(),
        recorded_by=recorded_by.strip() or "Distributor Ops",
    )
    db.add(pay)

    customer.outstanding_balance = max(0.0, round(customer.outstanding_balance - amount, 2))
    available_credit = round(customer.credit_limit - customer.outstanding_balance, 2)

    # Re-evaluate any held_credit orders for this customer
    held_res = await db.execute(
        select(Order)
        .where(Order.customer_id == customer.id, Order.status == "held_credit")
        .order_by(Order.created_at.asc())
    )
    released_orders: list[dict[str, Any]] = []
    for ord_row in held_res.scalars().all():
        if ord_row.total_amount <= available_credit:
            lines = list(ord_row.structured_json.get("items", []))
            stock_notes = list(ord_row.structured_json.get("internal_stock_alerts", []))
            detected_lang = ord_row.structured_json.get("detected_language", customer.preferred_language)
            eval_res = _evaluate_credit_and_reply(
                customer=customer,
                matched_lines=lines,
                clarifications=[],
                stock_notes=stock_notes,
                order_total=ord_row.total_amount,
                detected_lang=detected_lang,
            )
            ord_row.status = eval_res["order_status"]
            ord_row.rule_explanation = f"Payment Rs. {amount:,.0f} recorded; {eval_res['rule_explanation']}"
            ord_row.guard_status = eval_res["guard_status"]
            ord_row.guard_reason = eval_res["guard_reason"]
            ord_row.draft_reply = eval_res["draft_reply"]
            ord_row.structured_json = {
                **(ord_row.structured_json or {}),
                "credit_check": {
                    "credit_limit": customer.credit_limit,
                    "outstanding_balance": customer.outstanding_balance,
                    "available_credit": available_credit,
                    "passed": True,
                },
            }
            thr = await db.get(ConversationThread, ord_row.thread_id)
            if thr:
                thr.status = "awaiting_approval"
                thr.last_activity_at = utcnow()
            released_orders.append({"order_id": ord_row.id, "thread_id": ord_row.thread_id, "total_amount": ord_row.total_amount})

    await db.commit()
    await db.refresh(customer)
    await db.refresh(pay)
    return {
        "payment_id": pay.id,
        "customer_id": customer.id,
        "business_name": customer.business_name,
        "amount": pay.amount,
        "method": pay.method,
        "outstanding_balance": customer.outstanding_balance,
        "available_credit": available_credit,
        "released_orders": released_orders,
    }


async def get_owner_settings(db: AsyncSession, owner_user_id: Optional[str] = None) -> dict[str, Any]:
    prefix = f"{owner_user_id}:" if owner_user_id else ""
    rows = (await db.execute(select(AppSetting))).scalars().all()
    kv = {r.key: r.value for r in rows}
    return {
        "owner_whatsapp_jid": kv.get(f"{prefix}owner_whatsapp_jid", ""),
        "auto_notify_owner_alerts": kv.get(f"{prefix}auto_notify_owner_alerts", "false").lower() == "true",
        "auto_reply_whatsapp": kv.get(f"{prefix}auto_reply_whatsapp", "true").lower() == "true",
    }


async def update_owner_settings(
    db: AsyncSession,
    *,
    owner_whatsapp_jid: Optional[str] = None,
    auto_notify_owner_alerts: Optional[bool] = None,
    auto_reply_whatsapp: Optional[bool] = None,
    owner_user_id: Optional[str] = None,
) -> dict[str, Any]:
    prefix = f"{owner_user_id}:" if owner_user_id else ""
    updates: dict[str, str] = {}
    if owner_whatsapp_jid is not None:
        raw = owner_whatsapp_jid.strip()
        if raw and "@" not in raw:
            digits = "".join(ch for ch in raw if ch.isdigit())
            raw = f"{digits}@s.whatsapp.net" if digits else ""
        updates[f"{prefix}owner_whatsapp_jid"] = raw
    if auto_notify_owner_alerts is not None:
        updates[f"{prefix}auto_notify_owner_alerts"] = "true" if auto_notify_owner_alerts else "false"
    if auto_reply_whatsapp is not None:
        updates[f"{prefix}auto_reply_whatsapp"] = "true" if auto_reply_whatsapp else "false"

    for k, v in updates.items():
        existing = await db.get(AppSetting, k)
        if existing:
            existing.value = v
        else:
            db.add(AppSetting(key=k, value=v))
    await db.commit()
    return await get_owner_settings(db, owner_user_id=owner_user_id)


async def send_whatsapp_gateway_message(
    jid: str,
    text: str,
    *,
    document_bytes: Optional[bytes] = None,
    filename: Optional[str] = None,
    mimetype: Optional[str] = None,
) -> dict[str, Any]:
    if not jid:
        return {"sent": False, "reason": "No WhatsApp JID configured"}
    clean_jid = jid.strip()
    if clean_jid.startswith("usr_") and ":" in clean_jid:
        clean_jid = clean_jid.split(":", 1)[1]
    if clean_jid.startswith("9100000000"):
        return {
            "sent": False,
            "simulated": True,
            "reason": f"Reserved placeholder JID ({clean_jid}); logged in OrderDesk only.",
        }
    settings = get_settings()
    if not settings.wa_gateway_url.strip():
        return {"sent": False, "simulated": True, "reason": "WhatsApp gateway URL disabled"}
    try:
        payload: dict[str, Any] = {"jid": clean_jid, "text": text}
        if document_bytes is not None:
            import base64
            payload["documentBase64"] = base64.b64encode(document_bytes).decode("ascii")
            payload["fileName"] = filename or "report.xlsx"
            payload["mimetype"] = (
                mimetype or "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
            )
        async with httpx.AsyncClient(timeout=20.0) as client:
            r = await client.post(
                f"{settings.wa_gateway_url.rstrip('/')}/wa/send",
                json=payload,
            )
            return r.json()
    except Exception as exc:
        return {"sent": False, "reason": str(exc)}


async def auto_dispatch_whatsapp_reply(
    db: AsyncSession,
    *,
    phone_jid: str,
    result: dict[str, Any],
) -> dict[str, Any]:
    """
    When auto_reply_whatsapp is enabled and SIE Guard passes, automatically sends
    the price-quoted draft reply (or clarification / hold notice) on WhatsApp without
    auto-committing stock or credit (approval remains human-in-the-loop).
    """
    cfg = await get_owner_settings(db, owner_user_id=result.get("owner_user_id"))
    if not cfg.get("auto_reply_whatsapp", True):
        return {"sent": False, "skipped": "auto_reply_disabled"}
    if result.get("guard_status") != "PASS":
        return {"sent": False, "skipped": "blocked_by_guard"}
    reply_text = (result.get("draft_reply") or "").strip()
    if not reply_text:
        return {"sent": False, "skipped": "empty_reply"}

    delivery = await send_whatsapp_gateway_message(phone_jid, reply_text)
    if delivery.get("sent"):
        db.add(
            Message(
                thread_id=result["thread_id"],
                direction="outbound",
                input_format="text",
                detected_language=result.get("detected_language", "hinglish"),
                raw_text=reply_text,
                normalized_text=reply_text,
            )
        )
        await db.commit()
    return delivery


async def _maybe_notify_owner_stock_alert(
    db: AsyncSession,
    *,
    business_name: str,
    stock_notes: list[str],
    owner_user_id: Optional[str] = None,
) -> None:
    cfg = await get_owner_settings(db, owner_user_id=owner_user_id)
    if not cfg["auto_notify_owner_alerts"] or not cfg["owner_whatsapp_jid"]:
        return
    msg = (
        f"[Kiro OrderDesk Owner Stock Alert]\n"
        f"Buyer: {business_name}\n"
        f"Shortage detected (buyer NOT informed): {'; '.join(stock_notes)}"
    )
    await send_whatsapp_gateway_message(cfg["owner_whatsapp_jid"], msg)
