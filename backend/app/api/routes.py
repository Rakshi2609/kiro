import base64
import binascii
import csv
import io
from pathlib import Path
from typing import Any, Optional
import httpx
from fastapi import APIRouter, Depends, File, Form, HTTPException, Response, UploadFile
from pydantic import BaseModel
from sqlalchemy import delete, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import get_settings
from app.db.database import get_db
from app.db.models import (
    AgentTrace,
    ConversationThread,
    Customer,
    Message,
    Order,
    PaymentRecord,
    PurchaseBill,
    SkuCatalog,
    WhatsAppAuthSession,
)
from app.services.daily_summary import build_daily_summary, compute_demand_stock_alerts
from app.services.gemini_client import gemini_service
from app.services.order_agent import (
    approve_and_commit_order,
    get_owner_settings,
    process_inbound_message,
    record_customer_payment,
    resolve_order_items,
    send_whatsapp_gateway_message,
    update_owner_settings,
)
from app.services.purchase_bills import (
    analyze_purchase_bill,
    confirm_purchase_bill,
    delete_draft_purchase_bill,
    serialize_purchase_bill,
)
from app.services.sie_client import sie_service


router = APIRouter(prefix="/api/v1")

FIXTURES_DIR = Path(__file__).resolve().parents[2] / "fixtures"


class WhatsAppIngestPayload(BaseModel):
    phone_jid: str
    sender_name: str = "WhatsApp Buyer"
    wa_message_id: Optional[str] = None
    input_format: str = "text"
    text: str = ""
    media_base64: Optional[str] = None
    media_filename: Optional[str] = None
    media_mime: Optional[str] = None


class ApprovePayload(BaseModel):
    approved_by: str = "Distributor Ops"
    override_reply: Optional[str] = None


class WaAuthPutPayload(BaseModel):
    auth_value: str


class PurchaseBillConfirmPayload(BaseModel):
    items: Optional[list[dict[str, Any]]] = None


class OrderResolveItemsPayload(BaseModel):
    resolutions: list[dict[str, Any]]


class CustomerPaymentPayload(BaseModel):
    amount: float
    method: str = "upi"
    reference: str = ""
    note: str = ""
    recorded_by: str = "Distributor Ops"


class OwnerSettingsPayload(BaseModel):
    owner_whatsapp_jid: Optional[str] = None
    auto_notify_owner_alerts: Optional[bool] = None


@router.get("/health")
async def health_check():
    settings = get_settings()
    wa_status = {"status": "offline"}
    try:
        async with httpx.AsyncClient(timeout=2.0) as client:
            r = await client.get(f"{settings.wa_gateway_url.rstrip('/')}/wa/status")
            if r.status_code == 200:
                wa_status = r.json()
    except Exception:
        pass

    return {
        "status": "ok",
        "sie_configured": sie_service.is_configured,
        "gemini_configured": gemini_service.is_configured,
        "gemini_decision_model": settings.gemini_decision_model,
        "demo_fallback_mode": settings.demo_fallback_mode,
        "database_backend": "postgresql+pgvector" if settings.database_url.startswith("postgresql") else "sqlite+local_vector",
        "whatsapp_gateway": wa_status,
    }


@router.post("/ingest/whatsapp")
async def ingest_whatsapp(payload: WhatsAppIngestPayload, db: AsyncSession = Depends(get_db)):
    try:
        media_bytes = base64.b64decode(payload.media_base64, validate=True) if payload.media_base64 else None
    except (binascii.Error, ValueError) as exc:
        raise HTTPException(status_code=400, detail=f"Invalid media_base64 payload: {exc}")
    result = await process_inbound_message(
        db,
        phone_jid=payload.phone_jid,
        sender_name=payload.sender_name,
        input_format=payload.input_format,
        text=payload.text,
        media_bytes=media_bytes,
        media_filename=payload.media_filename,
        media_mime=payload.media_mime,
        wa_message_id=payload.wa_message_id,
    )
    return result


@router.post("/simulate")
async def simulate_order(
    phone_jid: str = Form("919820112233@s.whatsapp.net"),
    sender_name: str = Form("Rajesh Sharma"),
    input_format: str = Form("text"),
    text: str = Form(""),
    transcript_hint: str = Form(""),
    file: Optional[UploadFile] = File(None),
    db: AsyncSession = Depends(get_db),
):
    media_bytes = await file.read() if file else None
    media_filename = file.filename if file else None
    media_mime = file.content_type if file else None
    return await process_inbound_message(
        db,
        phone_jid=phone_jid,
        sender_name=sender_name,
        input_format=input_format,
        text=text,
        media_bytes=media_bytes,
        media_filename=media_filename,
        media_mime=media_mime,
        transcript_hint=transcript_hint or None,
    )


@router.post("/demo-cases/{case_id}")
async def run_single_demo_case(case_id: str, db: AsyncSession = Depends(get_db)):
    """Runs one of the 5 built-in Infer-a-Thon rubric demo cases on demand."""
    cases = {
        "case1_hinglish_text": {
            "phone_jid": "919820112233@s.whatsapp.net",
            "sender_name": "Rajesh Sharma",
            "input_format": "text",
            "text": "Bhaiya 5 peti Maggi 12 wala box aur 3 packet Tata Salt bhej dena kal subah",
        },
        "case2_marathi_voice": {
            "phone_jid": "919765443322@s.whatsapp.net",
            "sender_name": "Suresh Patil",
            "input_format": "voice",
            "text": "",
            "transcript_hint": "Namaskar dada, kal sakali 10 Parle-G family pack ani 4 Fortune telache pouch pathva",
            "fixture_file": "case2_marathi_voice.wav",
            "media_mime": "audio/wav",
        },
        "case3_chit_photo": {
            "phone_jid": "919898776655@s.whatsapp.net",
            "sender_name": "Kiran Mehta",
            "input_format": "image",
            "text": "Photo of handwritten kirana chit",
            "transcript_hint": "4 Amul butter 500g, 6 Surf Excel 1kg, 5 Red Label chai patti 250g",
            "fixture_file": "case3_handwritten_chit.png",
            "media_mime": "image/png",
        },
        "case4_unclear_ask": {
            "phone_jid": "919820112233@s.whatsapp.net",
            "sender_name": "Rajesh Sharma",
            "input_format": "text",
            "text": "Naya order: 20 atta aur 5 cold drink bhej do",
        },
        "case5_pdf_credit_hold": {
            "phone_jid": "919811998877@s.whatsapp.net",
            "sender_name": "Vikram Gupta",
            "input_format": "pdf",
            "text": "Attached formal Purchase Order PDF",
            "transcript_hint": "100 Maggi 48 peti, 50 Fortune 5L jar",
            "fixture_file": "case5_purchase_order.pdf",
            "media_mime": "application/pdf",
        },
        "case6_context_followup": {
            "phone_jid": "919820112233@s.whatsapp.net",
            "sender_name": "Rajesh Sharma",
            "input_format": "text",
            "text": "Ok make it 2 boxes only",
        },
    }
    if case_id not in cases:
        raise HTTPException(status_code=404, detail=f"Unknown demo case '{case_id}'")

    cfg = cases[case_id]
    media_bytes = None
    media_filename = cfg.get("fixture_file")
    if media_filename:
        fpath = FIXTURES_DIR / media_filename
        if fpath.exists():
            media_bytes = fpath.read_bytes()

    return await process_inbound_message(
        db,
        phone_jid=cfg["phone_jid"],
        sender_name=cfg["sender_name"],
        input_format=cfg["input_format"],
        text=cfg["text"],
        media_bytes=media_bytes,
        media_filename=media_filename,
        media_mime=cfg.get("media_mime"),
        transcript_hint=cfg.get("transcript_hint"),
    )


@router.get("/threads")
async def list_threads(db: AsyncSession = Depends(get_db)):
    stmt = select(ConversationThread).order_by(ConversationThread.last_activity_at.desc())
    res = await db.execute(stmt)
    threads = res.scalars().all()
    out = []
    for t in threads:
        cust = await db.get(Customer, t.customer_id)
        ord_res = await db.execute(
            select(Order).where(Order.thread_id == t.id).order_by(Order.created_at.desc()).limit(1)
        )
        latest_ord = ord_res.scalar_one_or_none()
        msg_res = await db.execute(
            select(Message).where(Message.thread_id == t.id).order_by(Message.created_at.desc()).limit(1)
        )
        latest_msg = msg_res.scalar_one_or_none()
        out.append(
            {
                "id": t.id,
                "title": t.title,
                "status": t.status,
                "summary": t.summary,
                "last_activity_at": t.last_activity_at.isoformat(),
                "customer": {
                    "id": cust.id,
                    "name": cust.name,
                    "business_name": cust.business_name,
                    "phone_jid": cust.phone_jid,
                    "preferred_language": cust.preferred_language,
                    "credit_limit": cust.credit_limit,
                    "outstanding_balance": cust.outstanding_balance,
                }
                if cust
                else None,
                "latest_order": {
                    "id": latest_ord.id,
                    "status": latest_ord.status,
                    "total_amount": latest_ord.total_amount,
                    "guard_status": latest_ord.guard_status,
                }
                if latest_ord
                else None,
                "latest_message": {
                    "input_format": latest_msg.input_format,
                    "gatekeeper_decision": latest_msg.gatekeeper_decision,
                    "detected_language": latest_msg.detected_language,
                    "preview": latest_msg.normalized_text[:100],
                }
                if latest_msg
                else None,
            }
        )
    return out


@router.get("/threads/{thread_id}")
async def get_thread_detail(thread_id: str, db: AsyncSession = Depends(get_db)):
    thread = await db.get(ConversationThread, thread_id)
    if not thread:
        raise HTTPException(status_code=404, detail="Thread not found")
    customer = await db.get(Customer, thread.customer_id)
    msgs_res = await db.execute(
        select(Message).where(Message.thread_id == thread_id).order_by(Message.created_at.asc())
    )
    orders_res = await db.execute(
        select(Order).where(Order.thread_id == thread_id).order_by(Order.created_at.desc())
    )
    traces_res = await db.execute(
        select(AgentTrace).where(AgentTrace.thread_id == thread_id).order_by(AgentTrace.created_at.asc())
    )

    return {
        "thread": {
            "id": thread.id,
            "title": thread.title,
            "status": thread.status,
            "summary": thread.summary,
            "last_activity_at": thread.last_activity_at.isoformat(),
        },
        "customer": {
            "id": customer.id,
            "name": customer.name,
            "business_name": customer.business_name,
            "phone_jid": customer.phone_jid,
            "city": customer.city,
            "preferred_language": customer.preferred_language,
            "credit_limit": customer.credit_limit,
            "outstanding_balance": customer.outstanding_balance,
        }
        if customer
        else None,
        "messages": [
            {
                "id": m.id,
                "direction": m.direction,
                "input_format": m.input_format,
                "detected_language": m.detected_language,
                "raw_text": m.raw_text,
                "normalized_text": m.normalized_text,
                "gatekeeper_decision": m.gatekeeper_decision,
                "gatekeeper_confidence": m.gatekeeper_confidence,
                "gatekeeper_reason": m.gatekeeper_reason,
                "created_at": m.created_at.isoformat(),
            }
            for m in msgs_res.scalars().all()
        ],
        "orders": [
            {
                "id": o.id,
                "status": o.status,
                "total_amount": o.total_amount,
                "structured_json": o.structured_json,
                "rule_explanation": o.rule_explanation,
                "guard_status": o.guard_status,
                "guard_reason": o.guard_reason,
                "draft_reply": o.draft_reply,
                "approved_by": o.approved_by,
                "approved_at": o.approved_at.isoformat() if o.approved_at else None,
                "created_at": o.created_at.isoformat(),
            }
            for o in orders_res.scalars().all()
        ],
        "traces": [
            {
                "id": tr.id,
                "step_name": tr.step_name,
                "provider": tr.provider,
                "latency_ms": tr.latency_ms,
                "payload": tr.payload,
                "created_at": tr.created_at.isoformat(),
            }
            for tr in traces_res.scalars().all()
        ],
    }


@router.post("/orders/{order_id}/approve")
async def approve_order(
    order_id: str,
    payload: ApprovePayload,
    db: AsyncSession = Depends(get_db),
):
    try:
        order, jid = await approve_and_commit_order(
            db,
            order_id=order_id,
            approved_by=payload.approved_by,
            override_reply=payload.override_reply,
        )
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))


@router.delete("/purchase-bills/{bill_id}")
async def delete_bill_endpoint(bill_id: str, db: AsyncSession = Depends(get_db)):
    try:
        await delete_draft_purchase_bill(db, bill_id)
        return {"deleted": True, "bill_id": bill_id}
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))


@router.post("/orders/{order_id}/resolve-items")
async def resolve_order_items_endpoint(
    order_id: str,
    payload: OrderResolveItemsPayload,
    db: AsyncSession = Depends(get_db),
):
    try:
        return await resolve_order_items(db, order_id=order_id, resolutions=payload.resolutions)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))


@router.post("/customers/{customer_id}/payment")
async def record_payment_endpoint(
    customer_id: str,
    payload: CustomerPaymentPayload,
    db: AsyncSession = Depends(get_db),
):
    try:
        return await record_customer_payment(
            db,
            customer_id=customer_id,
            amount=payload.amount,
            method=payload.method,
            reference=payload.reference,
            note=payload.note,
            recorded_by=payload.recorded_by,
        )
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))


@router.get("/customers/{customer_id}/payments")
async def list_customer_payments(customer_id: str, db: AsyncSession = Depends(get_db)):
    res = await db.execute(
        select(PaymentRecord)
        .where(PaymentRecord.customer_id == customer_id)
        .order_by(PaymentRecord.created_at.desc())
        .limit(20)
    )
    return [
        {
            "id": p.id,
            "customer_id": p.customer_id,
            "amount": p.amount,
            "method": p.method,
            "reference": p.reference,
            "note": p.note,
            "recorded_by": p.recorded_by,
            "created_at": p.created_at.isoformat() if p.created_at else None,
        }
        for p in res.scalars().all()
    ]


@router.get("/owner-settings")
async def get_owner_settings_endpoint(db: AsyncSession = Depends(get_db)):
    return await get_owner_settings(db)


@router.put("/owner-settings")
async def update_owner_settings_endpoint(
    payload: OwnerSettingsPayload,
    db: AsyncSession = Depends(get_db),
):
    return await update_owner_settings(
        db,
        owner_whatsapp_jid=payload.owner_whatsapp_jid,
        auto_notify_owner_alerts=payload.auto_notify_owner_alerts,
    )


@router.post("/daily-summary/send-whatsapp")
async def send_daily_summary_whatsapp(
    date: Optional[str] = None,
    tz_offset_minutes: int = 330,
    scope: str = "day",
    db: AsyncSession = Depends(get_db),
):
    cfg = await get_owner_settings(db)
    if not cfg["owner_whatsapp_jid"]:
        raise HTTPException(
            status_code=400,
            detail="Owner WhatsApp JID is not configured. Set it in Settings → Owner WhatsApp Alerts first.",
        )
    summary = await build_daily_summary(
        db, target_date=date, tz_offset_minutes=tz_offset_minutes, scope=scope
    )
    delivery = await send_whatsapp_gateway_message(cfg["owner_whatsapp_jid"], summary["eod_digest"])
    return {
        "owner_whatsapp_jid": cfg["owner_whatsapp_jid"],
        "message": summary["eod_digest"],
        "whatsapp_delivery": delivery,
    }


@router.post("/inventory/alerts/send-whatsapp")
async def send_inventory_alerts_whatsapp(
    lookback_days: int = 7,
    db: AsyncSession = Depends(get_db),
):
    cfg = await get_owner_settings(db)
    if not cfg["owner_whatsapp_jid"]:
        raise HTTPException(
            status_code=400,
            detail="Owner WhatsApp JID is not configured. Set it in Settings → Owner WhatsApp Alerts first.",
        )
    alerts = await compute_demand_stock_alerts(db, lookback_days=max(1, min(30, lookback_days)))
    if not alerts:
        text = "Kiro OrderDesk Inventory Check: All SKUs are currently well stocked."
    else:
        lines = ["Kiro OrderDesk — Urgent Stock & Demand Alerts (Internal Only):"]
        for al in alerts[:6]:
            lines.append(f"• {al['owner_alert_message']}")
        text = "\n".join(lines)
    delivery = await send_whatsapp_gateway_message(cfg["owner_whatsapp_jid"], text)
    return {
        "owner_whatsapp_jid": cfg["owner_whatsapp_jid"],
        "alert_count": len(alerts),
        "message": text,
        "whatsapp_delivery": delivery,
    }


@router.get("/export/orders.csv")
async def export_orders_csv(status: Optional[str] = None, db: AsyncSession = Depends(get_db)):
    customers = {c.id: c for c in (await db.execute(select(Customer))).scalars().all()}
    stmt = select(Order).order_by(Order.created_at.desc())
    if status:
        stmt = stmt.where(Order.status == status)
    orders = (await db.execute(stmt)).scalars().all()

    buf = io.StringIO()
    writer = csv.writer(buf)
    writer.writerow(
        [
            "order_id",
            "date_utc",
            "status",
            "buyer_business",
            "buyer_name",
            "city",
            "sku_code",
            "product_name",
            "requested_qty",
            "filled_qty",
            "unit",
            "unit_price",
            "line_total",
            "order_total",
            "approved_by",
        ]
    )
    for o in orders:
        if o.status == "superseded":
            continue
        cust = customers.get(o.customer_id)
        dt_str = o.created_at.isoformat() if o.created_at else ""
        items = o.structured_json.get("items") or []
        if not items:
            writer.writerow(
                [
                    o.id,
                    dt_str,
                    o.status,
                    cust.business_name if cust else "",
                    cust.name if cust else "",
                    cust.city if cust else "",
                    "",
                    "Unparsed / Clarification",
                    0,
                    0,
                    "",
                    0,
                    0,
                    o.total_amount,
                    o.approved_by or "",
                ]
            )
            continue
        for line in items:
            writer.writerow(
                [
                    o.id,
                    dt_str,
                    o.status,
                    cust.business_name if cust else "",
                    cust.name if cust else "",
                    cust.city if cust else "",
                    line.get("sku_code", ""),
                    line.get("name", line.get("raw_name", "")),
                    line.get("requested_qty", line.get("qty", 0)),
                    line.get("filled_qty", line.get("qty", 0)),
                    line.get("unit", ""),
                    line.get("unit_price", 0),
                    line.get("line_total", 0),
                    o.total_amount,
                    o.approved_by or "",
                ]
            )

    return Response(
        content=buf.getvalue(),
        media_type="text/csv; charset=utf-8",
        headers={"Content-Disposition": 'attachment; filename="kiro-orderdesk-orders.csv"'},
    )


@router.get("/export/purchase-bills.csv")
async def export_purchase_bills_csv(db: AsyncSession = Depends(get_db)):
    bills = (await db.execute(select(PurchaseBill).order_by(PurchaseBill.created_at.desc()))).scalars().all()
    buf = io.StringIO()
    writer = csv.writer(buf)
    writer.writerow(
        [
            "bill_id",
            "bill_number",
            "bill_date",
            "supplier_name",
            "status",
            "sku_code",
            "product_name",
            "qty",
            "unit",
            "unit_cost",
            "line_cost",
            "sell_price",
            "line_margin",
            "bill_estimated_cost",
        ]
    )
    for b in bills:
        for line in b.items_json or []:
            writer.writerow(
                [
                    b.id,
                    b.bill_number,
                    b.bill_date,
                    b.supplier_name,
                    b.status,
                    line.get("sku_code", ""),
                    line.get("name", line.get("raw_name", "")),
                    line.get("qty", 0),
                    line.get("unit", ""),
                    line.get("unit_cost", 0),
                    line.get("line_cost", 0),
                    line.get("sell_price", 0),
                    line.get("line_margin", 0),
                    b.estimated_cost,
                ]
            )
    return Response(
        content=buf.getvalue(),
        media_type="text/csv; charset=utf-8",
        headers={"Content-Disposition": 'attachment; filename="kiro-orderdesk-purchase-bills.csv"'},
    )

    # Forward approved reply to NestJS WhatsApp Gateway
    settings = get_settings()
    wa_send_result: dict[str, Any] = {"sent": False, "reason": "Gateway unreachable"}
    try:
        async with httpx.AsyncClient(timeout=5.0) as client:
            r = await client.post(
                f"{settings.wa_gateway_url.rstrip('/')}/wa/send",
                json={"jid": jid, "text": order.draft_reply},
            )
            wa_send_result = r.json()
    except Exception as exc:
        wa_send_result = {"sent": False, "reason": str(exc)}

    return {
        "order_id": order.id,
        "status": order.status,
        "approved_by": order.approved_by,
        "reply_sent": order.draft_reply,
        "whatsapp_delivery": wa_send_result,
    }


@router.post("/orders/{order_id}/reject")
async def reject_order(order_id: str, db: AsyncSession = Depends(get_db)):
    order = await db.get(Order, order_id)
    if not order:
        raise HTTPException(status_code=404, detail="Order not found")
    if order.status == "approved":
        raise HTTPException(status_code=400, detail="Cannot reject an already approved order")
    order.status = "rejected"
    thread = await db.get(ConversationThread, order.thread_id)
    if thread:
        thread.status = "closed"
    await db.commit()
    return {"order_id": order.id, "status": order.status}


@router.get("/daily-summary")
async def get_daily_summary(
    date: Optional[str] = None,
    tz_offset_minutes: int = 330,
    scope: str = "day",
    db: AsyncSession = Depends(get_db),
):
    try:
        return await build_daily_summary(
            db,
            target_date=date,
            tz_offset_minutes=tz_offset_minutes,
            scope=scope,
        )
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=f"Invalid date format (expected YYYY-MM-DD): {exc}")


@router.get("/catalog")
async def get_catalog(db: AsyncSession = Depends(get_db)):
    res = await db.execute(select(SkuCatalog).order_by(SkuCatalog.sku_code))
    out = []
    for s in res.scalars().all():
        cost_p = round(float(s.cost_price or s.unit_price * 0.84), 2)
        margin_pct = round(((s.unit_price - cost_p) / s.unit_price) * 100, 1) if s.unit_price > 0 else 0.0
        out.append(
            {
                "sku_code": s.sku_code,
                "name": s.name,
                "category": s.category,
                "pack_size": s.pack_size,
                "unit": s.unit,
                "unit_price": s.unit_price,
                "cost_price": cost_p,
                "margin_pct": margin_pct,
                "stock_qty": s.stock_qty,
                "aliases": s.aliases,
            }
        )
    return out


@router.get("/inventory/alerts")
async def get_inventory_alerts(lookback_days: int = 7, db: AsyncSession = Depends(get_db)):
    alerts = await compute_demand_stock_alerts(db, lookback_days=max(1, min(30, lookback_days)))
    return {
        "lookback_days": lookback_days,
        "alert_count": len(alerts),
        "total_estimated_reorder_cost": round(sum(a["estimated_reorder_cost"] for a in alerts), 2),
        "alerts": alerts,
    }


@router.get("/purchase-bills")
async def list_purchase_bills(db: AsyncSession = Depends(get_db)):
    res = await db.execute(select(PurchaseBill).order_by(PurchaseBill.created_at.desc()).limit(30))
    return [serialize_purchase_bill(b) for b in res.scalars().all()]


@router.post("/purchase-bills/analyze")
async def analyze_bill_endpoint(
    input_format: str = Form("text"),
    text: str = Form(""),
    supplier_name: str = Form(""),
    bill_number: str = Form(""),
    bill_date: str = Form(""),
    bill_hint: str = Form(""),
    auto_commit: bool = Form(False),
    file: Optional[UploadFile] = File(None),
    db: AsyncSession = Depends(get_db),
):
    media_bytes = await file.read() if file else None
    media_filename = file.filename if file else None
    media_mime = file.content_type if file else None
    if not text.strip() and not media_bytes and not bill_hint.strip():
        raise HTTPException(status_code=400, detail="Provide bill text or upload a bill PDF/photo.")
    return await analyze_purchase_bill(
        db,
        input_format=input_format,
        text=text,
        media_bytes=media_bytes,
        media_filename=media_filename,
        media_mime=media_mime,
        supplier_name=supplier_name,
        bill_number=bill_number,
        bill_date=bill_date,
        bill_hint=bill_hint or None,
        auto_commit=auto_commit,
    )


@router.post("/purchase-bills/{bill_id}/confirm")
async def confirm_bill_endpoint(
    bill_id: str,
    payload: Optional[PurchaseBillConfirmPayload] = None,
    db: AsyncSession = Depends(get_db),
):
    try:
        return await confirm_purchase_bill(
            db,
            bill_id=bill_id,
            items_override=payload.items if payload else None,
        )
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))


@router.delete("/purchase-bills/{bill_id}")
async def delete_bill_endpoint(bill_id: str, db: AsyncSession = Depends(get_db)):
    try:
        await delete_draft_purchase_bill(db, bill_id)
        return {"deleted": True, "bill_id": bill_id}
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))


@router.post("/orders/{order_id}/resolve-items")
async def resolve_order_items_endpoint(
    order_id: str,
    payload: OrderResolveItemsPayload,
    db: AsyncSession = Depends(get_db),
):
    try:
        return await resolve_order_items(db, order_id=order_id, resolutions=payload.resolutions)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))


@router.post("/customers/{customer_id}/payment")
async def record_payment_endpoint(
    customer_id: str,
    payload: CustomerPaymentPayload,
    db: AsyncSession = Depends(get_db),
):
    try:
        return await record_customer_payment(
            db,
            customer_id=customer_id,
            amount=payload.amount,
            method=payload.method,
            reference=payload.reference,
            note=payload.note,
            recorded_by=payload.recorded_by,
        )
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))


@router.get("/customers/{customer_id}/payments")
async def list_customer_payments(customer_id: str, db: AsyncSession = Depends(get_db)):
    res = await db.execute(
        select(PaymentRecord)
        .where(PaymentRecord.customer_id == customer_id)
        .order_by(PaymentRecord.created_at.desc())
        .limit(20)
    )
    return [
        {
            "id": p.id,
            "customer_id": p.customer_id,
            "amount": p.amount,
            "method": p.method,
            "reference": p.reference,
            "note": p.note,
            "recorded_by": p.recorded_by,
            "created_at": p.created_at.isoformat() if p.created_at else None,
        }
        for p in res.scalars().all()
    ]


@router.get("/owner-settings")
async def get_owner_settings_endpoint(db: AsyncSession = Depends(get_db)):
    return await get_owner_settings(db)


@router.put("/owner-settings")
async def update_owner_settings_endpoint(
    payload: OwnerSettingsPayload,
    db: AsyncSession = Depends(get_db),
):
    return await update_owner_settings(
        db,
        owner_whatsapp_jid=payload.owner_whatsapp_jid,
        auto_notify_owner_alerts=payload.auto_notify_owner_alerts,
    )


@router.post("/daily-summary/send-whatsapp")
async def send_daily_summary_whatsapp(
    date: Optional[str] = None,
    tz_offset_minutes: int = 330,
    scope: str = "day",
    db: AsyncSession = Depends(get_db),
):
    cfg = await get_owner_settings(db)
    if not cfg["owner_whatsapp_jid"]:
        raise HTTPException(
            status_code=400,
            detail="Owner WhatsApp JID is not configured. Set it in Settings → Owner WhatsApp Alerts first.",
        )
    summary = await build_daily_summary(
        db, target_date=date, tz_offset_minutes=tz_offset_minutes, scope=scope
    )
    delivery = await send_whatsapp_gateway_message(cfg["owner_whatsapp_jid"], summary["eod_digest"])
    return {
        "owner_whatsapp_jid": cfg["owner_whatsapp_jid"],
        "message": summary["eod_digest"],
        "whatsapp_delivery": delivery,
    }


@router.post("/inventory/alerts/send-whatsapp")
async def send_inventory_alerts_whatsapp(
    lookback_days: int = 7,
    db: AsyncSession = Depends(get_db),
):
    cfg = await get_owner_settings(db)
    if not cfg["owner_whatsapp_jid"]:
        raise HTTPException(
            status_code=400,
            detail="Owner WhatsApp JID is not configured. Set it in Settings → Owner WhatsApp Alerts first.",
        )
    alerts = await compute_demand_stock_alerts(db, lookback_days=max(1, min(30, lookback_days)))
    if not alerts:
        text = "Kiro OrderDesk Inventory Check: All SKUs are currently well stocked."
    else:
        lines = ["Kiro OrderDesk — Urgent Stock & Demand Alerts (Internal Only):"]
        for al in alerts[:6]:
            lines.append(f"• {al['owner_alert_message']}")
        text = "\n".join(lines)
    delivery = await send_whatsapp_gateway_message(cfg["owner_whatsapp_jid"], text)
    return {
        "owner_whatsapp_jid": cfg["owner_whatsapp_jid"],
        "alert_count": len(alerts),
        "message": text,
        "whatsapp_delivery": delivery,
    }


@router.get("/export/orders.csv")
async def export_orders_csv(status: Optional[str] = None, db: AsyncSession = Depends(get_db)):
    customers = {c.id: c for c in (await db.execute(select(Customer))).scalars().all()}
    stmt = select(Order).order_by(Order.created_at.desc())
    if status:
        stmt = stmt.where(Order.status == status)
    orders = (await db.execute(stmt)).scalars().all()

    buf = io.StringIO()
    writer = csv.writer(buf)
    writer.writerow(
        [
            "order_id",
            "date_utc",
            "status",
            "buyer_business",
            "buyer_name",
            "city",
            "sku_code",
            "product_name",
            "requested_qty",
            "filled_qty",
            "unit",
            "unit_price",
            "line_total",
            "order_total",
            "approved_by",
        ]
    )
    for o in orders:
        if o.status == "superseded":
            continue
        cust = customers.get(o.customer_id)
        dt_str = o.created_at.isoformat() if o.created_at else ""
        items = o.structured_json.get("items") or []
        if not items:
            writer.writerow(
                [
                    o.id,
                    dt_str,
                    o.status,
                    cust.business_name if cust else "",
                    cust.name if cust else "",
                    cust.city if cust else "",
                    "",
                    "Unparsed / Clarification",
                    0,
                    0,
                    "",
                    0,
                    0,
                    o.total_amount,
                    o.approved_by or "",
                ]
            )
            continue
        for line in items:
            writer.writerow(
                [
                    o.id,
                    dt_str,
                    o.status,
                    cust.business_name if cust else "",
                    cust.name if cust else "",
                    cust.city if cust else "",
                    line.get("sku_code", ""),
                    line.get("name", line.get("raw_name", "")),
                    line.get("requested_qty", line.get("qty", 0)),
                    line.get("filled_qty", line.get("qty", 0)),
                    line.get("unit", ""),
                    line.get("unit_price", 0),
                    line.get("line_total", 0),
                    o.total_amount,
                    o.approved_by or "",
                ]
            )

    return Response(
        content=buf.getvalue(),
        media_type="text/csv; charset=utf-8",
        headers={"Content-Disposition": 'attachment; filename="kiro-orderdesk-orders.csv"'},
    )


@router.get("/export/purchase-bills.csv")
async def export_purchase_bills_csv(db: AsyncSession = Depends(get_db)):
    bills = (await db.execute(select(PurchaseBill).order_by(PurchaseBill.created_at.desc()))).scalars().all()
    buf = io.StringIO()
    writer = csv.writer(buf)
    writer.writerow(
        [
            "bill_id",
            "bill_number",
            "bill_date",
            "supplier_name",
            "status",
            "sku_code",
            "product_name",
            "qty",
            "unit",
            "unit_cost",
            "line_cost",
            "sell_price",
            "line_margin",
            "bill_estimated_cost",
        ]
    )
    for b in bills:
        for line in b.items_json or []:
            writer.writerow(
                [
                    b.id,
                    b.bill_number,
                    b.bill_date,
                    b.supplier_name,
                    b.status,
                    line.get("sku_code", ""),
                    line.get("name", line.get("raw_name", "")),
                    line.get("qty", 0),
                    line.get("unit", ""),
                    line.get("unit_cost", 0),
                    line.get("line_cost", 0),
                    line.get("sell_price", 0),
                    line.get("line_margin", 0),
                    b.estimated_cost,
                ]
            )
    return Response(
        content=buf.getvalue(),
        media_type="text/csv; charset=utf-8",
        headers={"Content-Disposition": 'attachment; filename="kiro-orderdesk-purchase-bills.csv"'},
    )


@router.get("/customers")
async def get_customers(db: AsyncSession = Depends(get_db)):
    res = await db.execute(select(Customer).order_by(Customer.name))
    return [
        {
            "id": c.id,
            "name": c.name,
            "business_name": c.business_name,
            "phone_jid": c.phone_jid,
            "city": c.city,
            "preferred_language": c.preferred_language,
            "credit_limit": c.credit_limit,
            "outstanding_balance": c.outstanding_balance,
            "available_credit": round(c.credit_limit - c.outstanding_balance, 2),
        }
        for c in res.scalars().all()
    ]


# --- WhatsApp DB Auth Session Persistence Endpoints (used by NestJS Baileys Gateway) ---

@router.get("/wa-auth/{session_id}")
async def list_wa_auth_keys(session_id: str, db: AsyncSession = Depends(get_db)):
    res = await db.execute(
        select(WhatsAppAuthSession).where(WhatsAppAuthSession.session_id == session_id)
    )
    rows = res.scalars().all()
    creds_row = next((r for r in rows if r.auth_key == "creds"), None)
    return {
        "session_id": session_id,
        "key_count": len(rows),
        "has_creds": creds_row is not None,
        "creds_preview": (creds_row.auth_value[:140] + "...") if creds_row else None,
        "keys": [r.auth_key for r in rows[:30]],
    }


@router.get("/wa-auth/{session_id}/{auth_key}")
async def get_wa_auth_key(session_id: str, auth_key: str, db: AsyncSession = Depends(get_db)):
    res = await db.execute(
        select(WhatsAppAuthSession).where(
            WhatsAppAuthSession.session_id == session_id,
            WhatsAppAuthSession.auth_key == auth_key,
        )
    )
    row = res.scalar_one_or_none()
    if not row:
        return {"found": False}
    return {"found": True, "auth_value": row.auth_value}


@router.put("/wa-auth/{session_id}/{auth_key}")
async def put_wa_auth_key(
    session_id: str,
    auth_key: str,
    payload: WaAuthPutPayload,
    db: AsyncSession = Depends(get_db),
):
    res = await db.execute(
        select(WhatsAppAuthSession).where(
            WhatsAppAuthSession.session_id == session_id,
            WhatsAppAuthSession.auth_key == auth_key,
        )
    )
    row = res.scalar_one_or_none()
    if row:
        row.auth_value = payload.auth_value
    else:
        db.add(
            WhatsAppAuthSession(
                session_id=session_id,
                auth_key=auth_key,
                auth_value=payload.auth_value,
            )
        )
    await db.commit()
    return {"saved": True}


@router.delete("/wa-auth/{session_id}/{auth_key}")
async def delete_wa_auth_key(session_id: str, auth_key: str, db: AsyncSession = Depends(get_db)):
    await db.execute(
        delete(WhatsAppAuthSession).where(
            WhatsAppAuthSession.session_id == session_id,
            WhatsAppAuthSession.auth_key == auth_key,
        )
    )
    await db.commit()
    return {"deleted": True}


@router.delete("/wa-auth/{session_id}")
async def clear_wa_auth_session(session_id: str, db: AsyncSession = Depends(get_db)):
    await db.execute(
        delete(WhatsAppAuthSession).where(WhatsAppAuthSession.session_id == session_id)
    )
    await db.commit()
    return {"cleared": True}
