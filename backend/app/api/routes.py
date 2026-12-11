import base64
import binascii
import csv
from datetime import date, datetime, timedelta, timezone
import io
import json
from pathlib import Path
from typing import Any, Optional
import httpx
from fastapi import APIRouter, Depends, File, Form, HTTPException, Response, UploadFile
from pydantic import BaseModel
from sqlalchemy import delete, func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import get_settings
from app.db.database import get_db
from app.db.models import (
    AgentTrace,
    AuthSession,
    ConversationThread,
    Customer,
    Message,
    Order,
    PaymentRecord,
    PurchaseBill,
    SkuCatalog,
    UserAccount,
    WhatsAppAuthSession,
    gen_id,
)
from app.services.auth import (
    create_and_send_otp,
    create_auth_session,
    get_current_user_optional,
    hash_password,
    normalize_phone_and_jid,
    owner_filter,
    verify_otp_code,
    verify_password,
)
from app.services.daily_summary import build_daily_summary, compute_demand_stock_alerts
from app.services.excel_export import build_xlsx_workbook
from app.services.gemini_client import gemini_service
from app.services.order_agent import (
    COMMITTED_ORDER_STATUSES,
    approve_and_commit_order,
    auto_dispatch_whatsapp_reply,
    dispatch_committed_order,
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
    session_id: Optional[str] = None
    input_format: str = "text"
    text: str = ""
    media_base64: Optional[str] = None
    media_filename: Optional[str] = None
    media_mime: Optional[str] = None


class ApprovePayload(BaseModel):
    approved_by: str = "Distributor Ops"
    override_reply: Optional[str] = None


class DispatchPayload(BaseModel):
    stage: str = "dispatched"
    dispatched_by: str = "Distributor Ops"
    dispatch_note: str = ""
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
    auto_reply_whatsapp: Optional[bool] = None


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


async def _finalize_inbound_result(
    db: AsyncSession,
    *,
    phone_jid: str,
    result: dict[str, Any],
) -> dict[str, Any]:
    delivery = await auto_dispatch_whatsapp_reply(db, phone_jid=phone_jid, result=result)
    result["whatsapp_auto_reply"] = delivery
    return result


@router.post("/ingest/whatsapp")
async def ingest_whatsapp(payload: WhatsAppIngestPayload, db: AsyncSession = Depends(get_db)):
    try:
        media_bytes = base64.b64decode(payload.media_base64, validate=True) if payload.media_base64 else None
    except (binascii.Error, ValueError) as exc:
        raise HTTPException(status_code=400, detail=f"Invalid media_base64 payload: {exc}")

    owner_user_id: Optional[str] = None
    if payload.session_id and payload.session_id != "default_distributor_session":
        u_res = await db.execute(
            select(UserAccount).where(UserAccount.wa_session_id == payload.session_id)
        )
        acct = u_res.scalar_one_or_none()
        if acct:
            owner_user_id = acct.id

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
        owner_user_id=owner_user_id,
    )
    return await _finalize_inbound_result(db, phone_jid=payload.phone_jid, result=result)


async def _resolve_buyer_from_db(
    db: AsyncSession,
    *,
    preferred_name: str,
    fallback_jid: str,
) -> tuple[str, str]:
    """Looks up a buyer's phone_jid from the database so live numbers stay out of source code."""
    res = await db.execute(
        select(Customer).where(func.lower(Customer.name) == preferred_name.lower())
    )
    cust = res.scalars().first()
    if not cust:
        res = await db.execute(
            select(Customer).where(Customer.name.ilike(f"%{preferred_name}%"))
        )
        cust = res.scalars().first()
    if cust and cust.phone_jid:
        return cust.phone_jid, cust.name
    return fallback_jid, preferred_name


@router.post("/simulate")
async def simulate_order(
    phone_jid: str = Form(""),
    sender_name: str = Form("Somil"),
    input_format: str = Form("text"),
    text: str = Form(""),
    transcript_hint: str = Form(""),
    file: Optional[UploadFile] = File(None),
    user: Optional[UserAccount] = Depends(get_current_user_optional),
    db: AsyncSession = Depends(get_db),
):
    uid = user.id if user else None
    resolved_jid = phone_jid.strip()
    resolved_name = sender_name.strip() or "Somil"
    if not resolved_jid or resolved_jid.startswith("9100000000"):
        if uid is None:
            resolved_jid, resolved_name = await _resolve_buyer_from_db(
                db,
                preferred_name=resolved_name,
                fallback_jid=resolved_jid or "910000000006@s.whatsapp.net",
            )
        else:
            resolved_jid = resolved_jid or "910000000006@s.whatsapp.net"
    media_bytes = await file.read() if file else None
    media_filename = file.filename if file else None
    media_mime = file.content_type if file else None
    result = await process_inbound_message(
        db,
        phone_jid=resolved_jid,
        sender_name=resolved_name,
        input_format=input_format,
        text=text,
        media_bytes=media_bytes,
        media_filename=media_filename,
        media_mime=media_mime,
        transcript_hint=transcript_hint or None,
        owner_user_id=uid,
    )
    return await _finalize_inbound_result(db, phone_jid=resolved_jid, result=result)


@router.post("/demo-cases/{case_id}")
async def run_single_demo_case(case_id: str, db: AsyncSession = Depends(get_db)):
    """Runs one of the built-in rubric demo cases, resolving buyer numbers from the DB."""
    cases = {
        "case1_hinglish_text": {
            "fallback_jid": "910000000001@s.whatsapp.net",
            "sender_name": "Tanush",
            "input_format": "text",
            "text": "Bhaiya 5 peti Maggi 12 wala box aur 3 packet Tata Salt bhej dena kal subah",
        },
        "case2_marathi_voice": {
            "fallback_jid": "910000000002@s.whatsapp.net",
            "sender_name": "Nirvik",
            "input_format": "voice",
            "text": "",
            "transcript_hint": "Namaskar dada, kal sakali 10 Parle-G family pack ani 4 Fortune telache pouch pathva",
            "fixture_file": "case2_marathi_voice.wav",
            "media_mime": "audio/wav",
        },
        "case3_chit_photo": {
            "fallback_jid": "910000000003@s.whatsapp.net",
            "sender_name": "Rishabh",
            "input_format": "image",
            "text": "Photo of handwritten kirana chit",
            "transcript_hint": "4 Amul butter 500g, 6 Surf Excel 1kg, 5 Red Label chai patti 250g",
            "fixture_file": "case3_handwritten_chit.png",
            "media_mime": "image/png",
        },
        "case4_unclear_ask": {
            "fallback_jid": "910000000004@s.whatsapp.net",
            "sender_name": "Ayushi T",
            "input_format": "text",
            "text": "Naya order: 20 atta aur 5 cold drink bhej do",
        },
        "case5_pdf_credit_hold": {
            "fallback_jid": "910000000005@s.whatsapp.net",
            "sender_name": "Ayushi S",
            "input_format": "pdf",
            "text": "Attached formal Purchase Order PDF",
            "transcript_hint": "100 Maggi 48 peti, 50 Fortune 5L jar",
            "fixture_file": "case5_purchase_order.pdf",
            "media_mime": "application/pdf",
        },
        "case6_context_followup": {
            "fallback_jid": "910000000001@s.whatsapp.net",
            "sender_name": "Tanush",
            "input_format": "text",
            "text": "Ok make it 2 boxes only",
        },
    }
    if case_id not in cases:
        raise HTTPException(status_code=404, detail=f"Unknown demo case '{case_id}'")

    cfg = cases[case_id]
    buyer_jid, buyer_name = await _resolve_buyer_from_db(
        db,
        preferred_name=cfg["sender_name"],
        fallback_jid=cfg["fallback_jid"],
    )
    if case_id == "case5_pdf_credit_hold":
        # Ensure the demo buyer starts with realistic Rs.25k remaining credit so PDF PO triggers credit hold
        res_cust = await db.execute(select(Customer).where(Customer.phone_jid == buyer_jid))
        demo_cust = res_cust.scalar_one_or_none()
        if not demo_cust:
            demo_cust = Customer(
                id="cust_gupta",
                name=buyer_name,
                business_name=f"{buyer_name} Traders",
                phone_jid=buyer_jid,
                city="Indore",
                preferred_language="hindi",
                credit_limit=80000.0,
                outstanding_balance=55000.0,
            )
            db.add(demo_cust)
            await db.commit()
        elif demo_cust.outstanding_balance == 0.0 and demo_cust.credit_limit >= 100000.0:
            demo_cust.credit_limit = 80000.0
            demo_cust.outstanding_balance = 55000.0
            await db.commit()

    media_bytes = None
    media_filename = cfg.get("fixture_file")
    if media_filename:
        fpath = FIXTURES_DIR / media_filename
        if fpath.exists():
            media_bytes = fpath.read_bytes()

    result = await process_inbound_message(
        db,
        phone_jid=buyer_jid,
        sender_name=buyer_name,
        input_format=cfg["input_format"],
        text=cfg["text"],
        media_bytes=media_bytes,
        media_filename=media_filename,
        media_mime=cfg.get("media_mime"),
        transcript_hint=cfg.get("transcript_hint"),
    )
    return await _finalize_inbound_result(db, phone_jid=buyer_jid, result=result)


@router.get("/threads")
async def list_threads(
    user: Optional[UserAccount] = Depends(get_current_user_optional),
    db: AsyncSession = Depends(get_db),
):
    uid = user.id if user else None
    stmt = (
        select(ConversationThread)
        .where(owner_filter(ConversationThread.owner_user_id, uid))
        .order_by(ConversationThread.last_activity_at.desc())
    )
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
async def get_thread_detail(
    thread_id: str,
    user: Optional[UserAccount] = Depends(get_current_user_optional),
    db: AsyncSession = Depends(get_db),
):
    uid = user.id if user else None
    thread = await db.get(ConversationThread, thread_id)
    if not thread or thread.owner_user_id != uid:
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

    # Forward approved reply to NestJS WhatsApp Gateway
    wa_send_result = await send_whatsapp_gateway_message(jid, order.draft_reply)

    return {
        "order_id": order.id,
        "status": order.status,
        "approved_by": order.approved_by,
        "reply_sent": order.draft_reply,
        "whatsapp_delivery": wa_send_result,
    }


@router.post("/orders/{order_id}/dispatch")
async def dispatch_order(
    order_id: str,
    payload: DispatchPayload,
    db: AsyncSession = Depends(get_db),
):
    try:
        order, jid = await dispatch_committed_order(
            db,
            order_id=order_id,
            stage=payload.stage,
            dispatched_by=payload.dispatched_by,
            dispatch_note=payload.dispatch_note,
            override_reply=payload.override_reply,
        )
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))

    wa_send_result = await send_whatsapp_gateway_message(jid, order.draft_reply)
    return {
        "order_id": order.id,
        "status": order.status,
        "fulfillment": (order.structured_json or {}).get("fulfillment", {}),
        "reply_sent": order.draft_reply,
        "whatsapp_delivery": wa_send_result,
    }


@router.post("/orders/{order_id}/reject")
async def reject_order(order_id: str, db: AsyncSession = Depends(get_db)):
    order = await db.get(Order, order_id)
    if not order:
        raise HTTPException(status_code=404, detail="Order not found")
    if order.status in COMMITTED_ORDER_STATUSES:
        raise HTTPException(status_code=400, detail=f"Cannot reject an already {order.status} order")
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
    user: Optional[UserAccount] = Depends(get_current_user_optional),
    db: AsyncSession = Depends(get_db),
):
    try:
        return await build_daily_summary(
            db,
            target_date=date,
            tz_offset_minutes=tz_offset_minutes,
            scope=scope,
            owner_user_id=user.id if user else None,
        )
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=f"Invalid date format (expected YYYY-MM-DD): {exc}")


@router.get("/catalog")
async def get_catalog(
    user: Optional[UserAccount] = Depends(get_current_user_optional),
    db: AsyncSession = Depends(get_db),
):
    uid = user.id if user else None
    res = await db.execute(
        select(SkuCatalog)
        .where(owner_filter(SkuCatalog.owner_user_id, uid))
        .order_by(SkuCatalog.sku_code)
    )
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


class CatalogPriceUpdatePayload(BaseModel):
    unit_price: float


class CatalogCreatePayload(BaseModel):
    sku_code: Optional[str] = None
    name: str
    category: str = "General"
    pack_size: str = "1 unit"
    unit: str = "unit"
    unit_price: float
    cost_price: Optional[float] = None
    stock_qty: int = 50
    aliases: list[str] = []


def _serialize_sku(sku: SkuCatalog) -> dict[str, Any]:
    cost_p = round(float(sku.cost_price or sku.unit_price * 0.84), 2)
    margin_pct = round(((sku.unit_price - cost_p) / sku.unit_price) * 100, 1) if sku.unit_price > 0 else 0.0
    return {
        "sku_code": sku.sku_code,
        "name": sku.name,
        "category": sku.category,
        "pack_size": sku.pack_size,
        "unit": sku.unit,
        "unit_price": sku.unit_price,
        "cost_price": cost_p,
        "margin_pct": margin_pct,
        "stock_qty": sku.stock_qty,
        "aliases": sku.aliases,
    }


@router.post("/catalog")
async def create_catalog_item(
    payload: CatalogCreatePayload,
    user: Optional[UserAccount] = Depends(get_current_user_optional),
    db: AsyncSession = Depends(get_db),
):
    uid = user.id if user else None
    if payload.unit_price <= 0:
        raise HTTPException(status_code=400, detail="Sell price must be greater than 0")
    if not payload.name.strip():
        raise HTTPException(status_code=400, detail="Product name is required")

    raw_code = (payload.sku_code or "").strip().upper()
    if not raw_code:
        slug = "".join(ch if ch.isalnum() else "-" for ch in payload.name.upper()).strip("-")[:12]
        raw_code = f"{slug or 'ITEM'}-{gen_id('S')[-4:].upper()}"
    if uid:
        existing_any = (await db.execute(select(SkuCatalog.id).where(SkuCatalog.sku_code == raw_code))).scalar_one_or_none()
        if existing_any:
            raw_code = f"{uid[-4:].upper()}-{raw_code}"

    cost_p = round(float(payload.cost_price), 2) if payload.cost_price is not None else round(float(payload.unit_price) * 0.84, 2)
    aliases = [a.strip() for a in (payload.aliases or []) if a.strip()] or [payload.name.strip().lower()]
    embed_txt = f"{payload.name} | {payload.category} | {payload.pack_size} | {', '.join(aliases)}"
    vec, _, _ = sie_service.encode_text(embed_txt, is_query=False)

    sku = SkuCatalog(
        owner_user_id=uid,
        sku_code=raw_code,
        name=payload.name.strip(),
        category=payload.category.strip() or "General",
        pack_size=payload.pack_size.strip() or "1 unit",
        unit=payload.unit.strip() or "unit",
        unit_price=round(float(payload.unit_price), 2),
        cost_price=cost_p,
        stock_qty=max(0, int(payload.stock_qty)),
        aliases=aliases,
        embedding=vec,
    )
    db.add(sku)
    await db.commit()
    await db.refresh(sku)
    return _serialize_sku(sku)


@router.post("/catalog/seed-starter")
async def seed_starter_catalog_for_user(
    user: Optional[UserAccount] = Depends(get_current_user_optional),
    db: AsyncSession = Depends(get_db),
):
    if user is None:
        raise HTTPException(status_code=400, detail="Starter catalog import is for registered accounts.")
    existing = (
        await db.execute(select(SkuCatalog).where(SkuCatalog.owner_user_id == user.id))
    ).scalars().all()
    if existing:
        return {"added": 0, "total": len(existing)}

    guest_skus = (
        await db.execute(select(SkuCatalog).where(SkuCatalog.owner_user_id.is_(None)).limit(25))
    ).scalars().all()
    prefix = user.id[-4:].upper()
    added = 0
    for g in guest_skus:
        code = f"{prefix}-{g.sku_code}"
        if (await db.execute(select(SkuCatalog.id).where(SkuCatalog.sku_code == code))).scalar_one_or_none():
            continue
        db.add(
            SkuCatalog(
                owner_user_id=user.id,
                sku_code=code,
                name=g.name,
                category=g.category,
                pack_size=g.pack_size,
                unit=g.unit,
                unit_price=g.unit_price,
                cost_price=g.cost_price,
                stock_qty=g.stock_qty,
                aliases=list(g.aliases or []),
                embedding=list(g.embedding) if g.embedding else None,
            )
        )
        added += 1
    await db.commit()
    return {"added": added, "total": added}


@router.patch("/catalog/{sku_code}")
async def update_catalog_sell_price(
    sku_code: str,
    payload: CatalogPriceUpdatePayload,
    user: Optional[UserAccount] = Depends(get_current_user_optional),
    db: AsyncSession = Depends(get_db),
):
    uid = user.id if user else None
    if payload.unit_price <= 0:
        raise HTTPException(status_code=400, detail="Sell price must be greater than 0")
    res = await db.execute(
        select(SkuCatalog).where(
            SkuCatalog.sku_code == sku_code,
            owner_filter(SkuCatalog.owner_user_id, uid),
        )
    )
    sku = res.scalar_one_or_none()
    if not sku:
        raise HTTPException(status_code=404, detail=f"SKU '{sku_code}' not found")

    sku.unit_price = round(float(payload.unit_price), 2)
    await db.commit()
    await db.refresh(sku)
    return _serialize_sku(sku)


@router.delete("/catalog/{sku_code}")
async def delete_catalog_item(
    sku_code: str,
    user: Optional[UserAccount] = Depends(get_current_user_optional),
    db: AsyncSession = Depends(get_db),
):
    uid = user.id if user else None
    res = await db.execute(
        select(SkuCatalog).where(
            SkuCatalog.sku_code == sku_code,
            owner_filter(SkuCatalog.owner_user_id, uid),
        )
    )
    sku = res.scalar_one_or_none()
    if not sku:
        raise HTTPException(status_code=404, detail=f"SKU '{sku_code}' not found")
    await db.delete(sku)
    await db.commit()
    return {"deleted": True, "sku_code": sku_code}


@router.get("/inventory/alerts")
async def get_inventory_alerts(
    lookback_days: int = 7,
    user: Optional[UserAccount] = Depends(get_current_user_optional),
    db: AsyncSession = Depends(get_db),
):
    alerts = await compute_demand_stock_alerts(
        db,
        lookback_days=max(1, min(30, lookback_days)),
        owner_user_id=user.id if user else None,
    )
    return {
        "lookback_days": lookback_days,
        "alert_count": len(alerts),
        "total_estimated_reorder_cost": round(sum(a["estimated_reorder_cost"] for a in alerts), 2),
        "alerts": alerts,
    }


@router.get("/purchase-bills")
async def list_purchase_bills(
    user: Optional[UserAccount] = Depends(get_current_user_optional),
    db: AsyncSession = Depends(get_db),
):
    uid = user.id if user else None
    res = await db.execute(
        select(PurchaseBill)
        .where(owner_filter(PurchaseBill.owner_user_id, uid))
        .order_by(PurchaseBill.created_at.desc())
        .limit(30)
    )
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
async def get_owner_settings_endpoint(
    user: Optional[UserAccount] = Depends(get_current_user_optional),
    db: AsyncSession = Depends(get_db),
):
    return await get_owner_settings(db, owner_user_id=user.id if user else None)


@router.put("/owner-settings")
async def update_owner_settings_endpoint(
    payload: OwnerSettingsPayload,
    user: Optional[UserAccount] = Depends(get_current_user_optional),
    db: AsyncSession = Depends(get_db),
):
    return await update_owner_settings(
        db,
        owner_whatsapp_jid=payload.owner_whatsapp_jid,
        auto_notify_owner_alerts=payload.auto_notify_owner_alerts,
        auto_reply_whatsapp=payload.auto_reply_whatsapp,
        owner_user_id=user.id if user else None,
    )


@router.post("/daily-summary/send-whatsapp")
async def send_daily_summary_whatsapp(
    date: Optional[str] = None,
    tz_offset_minutes: int = 330,
    scope: str = "day",
    user: Optional[UserAccount] = Depends(get_current_user_optional),
    db: AsyncSession = Depends(get_db),
):
    uid = user.id if user else None
    cfg = await get_owner_settings(db, owner_user_id=uid)
    if not cfg["owner_whatsapp_jid"]:
        raise HTTPException(
            status_code=400,
            detail="Owner WhatsApp JID is not configured. Set it in Settings → Owner WhatsApp Alerts first.",
        )
    summary = await build_daily_summary(
        db, target_date=date, tz_offset_minutes=tz_offset_minutes, scope=scope, owner_user_id=uid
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
    user: Optional[UserAccount] = Depends(get_current_user_optional),
    db: AsyncSession = Depends(get_db),
):
    uid = user.id if user else None
    cfg = await get_owner_settings(db, owner_user_id=uid)
    if not cfg["owner_whatsapp_jid"]:
        raise HTTPException(
            status_code=400,
            detail="Owner WhatsApp JID is not configured. Set it in Settings → Owner WhatsApp Alerts first.",
        )
    alerts = await compute_demand_stock_alerts(
        db, lookback_days=max(1, min(30, lookback_days)), owner_user_id=uid
    )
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


def _parse_iso_date_or_400(raw: Optional[str], field: str) -> Optional[date]:
    if not raw or not raw.strip():
        return None
    try:
        return date.fromisoformat(raw.strip())
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=f"Invalid {field} (expected YYYY-MM-DD): {exc}")


def _to_local_dt(dt: Optional[datetime], tz_offset_minutes: int) -> Optional[datetime]:
    if dt is None:
        return None
    aware = dt.replace(tzinfo=timezone.utc) if dt.tzinfo is None else dt.astimezone(timezone.utc)
    return aware + timedelta(minutes=tz_offset_minutes)


def _filter_orders_for_export(
    orders: list[Order],
    *,
    date_from: Optional[str],
    date_to: Optional[str],
    tz_offset_minutes: int,
) -> tuple[list[tuple[Order, Optional[datetime]]], Optional[date], Optional[date]]:
    start_d = _parse_iso_date_or_400(date_from, "date_from")
    end_d = _parse_iso_date_or_400(date_to, "date_to")
    if start_d and end_d and start_d > end_d:
        raise HTTPException(status_code=400, detail="date_from cannot be after date_to")

    out: list[tuple[Order, Optional[datetime]]] = []
    for o in orders:
        if o.status == "superseded":
            continue
        local_dt = _to_local_dt(o.created_at, tz_offset_minutes)
        if start_d or end_d:
            if local_dt is None:
                continue
            ld = local_dt.date()
            if start_d and ld < start_d:
                continue
            if end_d and ld > end_d:
                continue
        out.append((o, local_dt))
    return out, start_d, end_d


@router.get("/export/orders.csv")
async def export_orders_csv(
    status: Optional[str] = None,
    date_from: Optional[str] = None,
    date_to: Optional[str] = None,
    tz_offset_minutes: int = 330,
    user: Optional[UserAccount] = Depends(get_current_user_optional),
    db: AsyncSession = Depends(get_db),
):
    uid = user.id if user else None
    customers = {
        c.id: c
        for c in (await db.execute(select(Customer).where(owner_filter(Customer.owner_user_id, uid)))).scalars().all()
    }
    stmt = (
        select(Order)
        .where(owner_filter(Order.owner_user_id, uid))
        .order_by(Order.created_at.desc())
    )
    if status:
        stmt = stmt.where(Order.status == status)
    orders = (await db.execute(stmt)).scalars().all()
    filtered_orders, _, _ = _filter_orders_for_export(
        list(orders),
        date_from=date_from,
        date_to=date_to,
        tz_offset_minutes=tz_offset_minutes,
    )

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
    for o, _ in filtered_orders:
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


async def _build_orders_xlsx_report(
    db: AsyncSession,
    *,
    status: Optional[str] = None,
    date_from: Optional[str] = None,
    date_to: Optional[str] = None,
    period: str = "all",
    tz_offset_minutes: int = 330,
    owner_user_id: Optional[str] = None,
) -> tuple[bytes, str, str]:
    period_norm = (period or "all").strip().lower()
    if period_norm not in {"all", "daily", "weekly", "monthly"}:
        raise HTTPException(status_code=400, detail="period must be one of: all, daily, weekly, monthly")

    customers = {
        c.id: c
        for c in (
            await db.execute(select(Customer).where(owner_filter(Customer.owner_user_id, owner_user_id)))
        ).scalars().all()
    }
    sku_map = {
        s.sku_code: s
        for s in (
            await db.execute(select(SkuCatalog).where(owner_filter(SkuCatalog.owner_user_id, owner_user_id)))
        ).scalars().all()
    }
    stmt = (
        select(Order)
        .where(owner_filter(Order.owner_user_id, owner_user_id))
        .order_by(Order.created_at.desc())
    )
    if status:
        stmt = stmt.where(Order.status == status)
    orders = (await db.execute(stmt)).scalars().all()
    filtered_orders, start_d, end_d = _filter_orders_for_export(
        list(orders),
        date_from=date_from,
        date_to=date_to,
        tz_offset_minutes=tz_offset_minutes,
    )

    order_rows: list[list[Any]] = [
        [
            "Order ID",
            "Date",
            "Status",
            "Buyer Business",
            "Buyer Name",
            "City",
            "SKU Code",
            "Product Name",
            "Requested Qty",
            "Filled Qty",
            "Unit",
            "Sell Price (Rs)",
            "Cost Price (Rs)",
            "Line Total (Rs)",
            "Total Cost (Rs)",
            "Net Profit (Rs)",
            "Margin %",
            "Order Total (Rs)",
            "Approved By",
        ]
    ]

    daily_agg: dict[str, dict[str, Any]] = {}
    weekly_agg: dict[str, dict[str, Any]] = {}
    monthly_agg: dict[str, dict[str, Any]] = {}
    product_agg: dict[str, dict[str, Any]] = {}

    def _bump(
        bucket_map: dict[str, dict[str, Any]],
        key: str,
        order_obj: Order,
        order_cost: float,
        label: str = "",
    ) -> None:
        entry = bucket_map.setdefault(
            key,
            {
                "label": label or key,
                "orders": 0,
                "confirmed": 0,
                "pending_or_hold": 0,
                "rejected": 0,
                "total_value": 0.0,
                "confirmed_value": 0.0,
                "total_cost": 0.0,
                "net_profit": 0.0,
            },
        )
        entry["orders"] += 1
        amt = float(order_obj.total_amount or 0.0)
        entry["total_value"] += amt
        if order_obj.status in {"approved", "dispatched", "delivered"}:
            entry["confirmed"] += 1
            entry["confirmed_value"] += amt
            entry["total_cost"] += order_cost
            entry["net_profit"] += (amt - order_cost)
        elif order_obj.status == "rejected":
            entry["rejected"] += 1
        else:
            entry["pending_or_hold"] += 1

    total_orders_count = 0
    total_orders_value = 0.0
    total_confirmed_revenue = 0.0
    total_confirmed_cost = 0.0

    for o, local_dt in filtered_orders:
        total_orders_count += 1
        total_orders_value += float(o.total_amount or 0.0)
        cust = customers.get(o.customer_id)
        dt_str = local_dt.strftime("%Y-%m-%d %H:%M") if local_dt else ""
        items = o.structured_json.get("items") or []

        order_cost_sum = 0.0
        is_confirmed = o.status in {"approved", "dispatched", "delivered"}

        if not items:
            order_rows.append(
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
                    0.0,
                    0.0,
                    0.0,
                    0.0,
                    0.0,
                    0.0,
                    round(float(o.total_amount or 0.0), 2),
                    o.approved_by or "",
                ]
            )
        else:
            for line in items:
                sku_code = line.get("sku_code", "")
                sku_obj = sku_map.get(sku_code)
                filled_q = float(line.get("filled_qty", line.get("qty", 0)) or 0)
                sell_p = float(line.get("unit_price", 0) or 0)
                cost_p = round(
                    float(sku_obj.cost_price) if (sku_obj and sku_obj.cost_price) else sell_p * 0.84,
                    2,
                )
                line_rev = round(float(line.get("line_total", filled_q * sell_p) or 0), 2)
                line_cost = round(filled_q * cost_p, 2)
                line_profit = round(line_rev - line_cost, 2)
                line_margin = round((line_profit / line_rev) * 100, 1) if line_rev > 0 else 0.0
                order_cost_sum += line_cost

                order_rows.append(
                    [
                        o.id,
                        dt_str,
                        o.status,
                        cust.business_name if cust else "",
                        cust.name if cust else "",
                        cust.city if cust else "",
                        sku_code,
                        line.get("name", line.get("raw_name", "")),
                        line.get("requested_qty", line.get("qty", 0)),
                        filled_q,
                        line.get("unit", ""),
                        round(sell_p, 2),
                        cost_p,
                        line_rev,
                        line_cost,
                        line_profit,
                        line_margin,
                        round(float(o.total_amount or 0.0), 2),
                        o.approved_by or "",
                    ]
                )

                if line.get("status", "matched") == "matched" and filled_q > 0 and o.status != "rejected":
                    p_key = sku_code or line.get("name", line.get("raw_name", "Unknown"))
                    p_entry = product_agg.setdefault(
                        p_key,
                        {
                            "sku_code": sku_code,
                            "name": line.get("name", line.get("raw_name", "")),
                            "category": sku_obj.category if sku_obj else "",
                            "unit": line.get("unit", ""),
                            "qty_sold": 0.0,
                            "unit_cost": cost_p,
                            "revenue": 0.0,
                            "cost": 0.0,
                            "profit": 0.0,
                            "order_ids": set(),
                        },
                    )
                    p_entry["qty_sold"] += filled_q
                    p_entry["revenue"] += line_rev
                    p_entry["cost"] += line_cost
                    p_entry["profit"] += line_profit
                    p_entry["order_ids"].add(o.id)

        if is_confirmed:
            total_confirmed_revenue += float(o.total_amount or 0.0)
            total_confirmed_cost += order_cost_sum

        if local_dt:
            ld = local_dt.date()
            day_key = ld.isoformat()
            iso_y, iso_w, _ = ld.isocalendar()
            week_start = ld - timedelta(days=ld.weekday())
            week_end = week_start + timedelta(days=6)
            week_key = f"{iso_y}-W{iso_w:02d}"
            week_range = f"{week_start.isoformat()} to {week_end.isoformat()}"
            month_key = ld.strftime("%Y-%m")
            _bump(daily_agg, day_key, o, order_cost_sum)
            _bump(weekly_agg, week_key, o, order_cost_sum, label=week_range)
            _bump(monthly_agg, month_key, o, order_cost_sum, label=ld.strftime("%b %Y"))

    product_rows: list[list[Any]] = [
        [
            "SKU Code",
            "Product Name",
            "Category",
            "Unit",
            "Qty Sold",
            "Avg Sell Price (Rs)",
            "Unit Cost (Rs)",
            "Total Revenue (Rs)",
            "Total Cost (Rs)",
            "Net Profit (Rs)",
            "Margin %",
            "Orders",
        ]
    ]
    prod_qty_tot = 0.0
    prod_rev_tot = 0.0
    prod_cost_tot = 0.0
    prod_prof_tot = 0.0
    for p in sorted(product_agg.values(), key=lambda x: x["revenue"], reverse=True):
        q = p["qty_sold"]
        rev = round(p["revenue"], 2)
        cst = round(p["cost"], 2)
        prof = round(p["profit"], 2)
        avg_sp = round(rev / q, 2) if q > 0 else 0.0
        marg = round((prof / rev) * 100, 1) if rev > 0 else 0.0
        prod_qty_tot += q
        prod_rev_tot += rev
        prod_cost_tot += cst
        prod_prof_tot += prof
        product_rows.append(
            [
                p["sku_code"],
                p["name"],
                p["category"],
                p["unit"],
                round(q, 2),
                avg_sp,
                p["unit_cost"],
                rev,
                cst,
                prof,
                marg,
                len(p["order_ids"]),
            ]
        )
    tot_marg = round((prod_prof_tot / prod_rev_tot) * 100, 1) if prod_rev_tot > 0 else 0.0
    product_rows.append(
        [
            "TOTAL",
            "",
            "",
            "",
            round(prod_qty_tot, 2),
            "",
            "",
            round(prod_rev_tot, 2),
            round(prod_cost_tot, 2),
            round(prod_prof_tot, 2),
            tot_marg,
            total_orders_count,
        ]
    )

    daily_rows: list[list[Any]] = [
        ["Date", "Total Orders", "Approved / Dispatched", "Pending / Hold", "Rejected", "Total Value (Rs)", "Confirmed Revenue (Rs)", "Total Cost (Rs)", "Net Profit (Rs)", "Margin %"]
    ]
    for k in sorted(daily_agg.keys(), reverse=True):
        v = daily_agg[k]
        cv = round(v["confirmed_value"], 2)
        np = round(v["net_profit"], 2)
        mg = round((np / cv) * 100, 1) if cv > 0 else 0.0
        daily_rows.append([k, v["orders"], v["confirmed"], v["pending_or_hold"], v["rejected"], round(v["total_value"], 2), cv, round(v["total_cost"], 2), np, mg])

    weekly_rows: list[list[Any]] = [
        ["Week", "Date Range", "Total Orders", "Approved / Dispatched", "Pending / Hold", "Rejected", "Total Value (Rs)", "Confirmed Revenue (Rs)", "Total Cost (Rs)", "Net Profit (Rs)", "Margin %"]
    ]
    for k in sorted(weekly_agg.keys(), reverse=True):
        v = weekly_agg[k]
        cv = round(v["confirmed_value"], 2)
        np = round(v["net_profit"], 2)
        mg = round((np / cv) * 100, 1) if cv > 0 else 0.0
        weekly_rows.append([k, v["label"], v["orders"], v["confirmed"], v["pending_or_hold"], v["rejected"], round(v["total_value"], 2), cv, round(v["total_cost"], 2), np, mg])

    monthly_rows: list[list[Any]] = [
        ["Month", "Label", "Total Orders", "Approved / Dispatched", "Pending / Hold", "Rejected", "Total Value (Rs)", "Confirmed Revenue (Rs)", "Total Cost (Rs)", "Net Profit (Rs)", "Margin %"]
    ]
    for k in sorted(monthly_agg.keys(), reverse=True):
        v = monthly_agg[k]
        cv = round(v["confirmed_value"], 2)
        np = round(v["net_profit"], 2)
        mg = round((np / cv) * 100, 1) if cv > 0 else 0.0
        monthly_rows.append([k, v["label"], v["orders"], v["confirmed"], v["pending_or_hold"], v["rejected"], round(v["total_value"], 2), cv, round(v["total_cost"], 2), np, mg])

    sheet_map = {
        "products": ("Products Sold", product_rows),
        "orders": ("Orders", order_rows),
        "daily": ("Daily Summary", daily_rows),
        "weekly": ("Weekly Summary", weekly_rows),
        "monthly": ("Monthly Summary", monthly_rows),
    }
    if period_norm == "daily":
        ordered_sheets = [sheet_map["daily"], sheet_map["products"], sheet_map["orders"], sheet_map["weekly"], sheet_map["monthly"]]
    elif period_norm == "weekly":
        ordered_sheets = [sheet_map["weekly"], sheet_map["products"], sheet_map["orders"], sheet_map["daily"], sheet_map["monthly"]]
    elif period_norm == "monthly":
        ordered_sheets = [sheet_map["monthly"], sheet_map["products"], sheet_map["orders"], sheet_map["daily"], sheet_map["weekly"]]
    else:
        ordered_sheets = [sheet_map["products"], sheet_map["orders"], sheet_map["daily"], sheet_map["weekly"], sheet_map["monthly"]]

    xlsx_bytes = build_xlsx_workbook(ordered_sheets)
    range_tag = ""
    range_human = "All Dates"
    if start_d and end_d:
        range_tag = f"-{start_d.isoformat()}-to-{end_d.isoformat()}"
        range_human = f"{start_d.isoformat()} to {end_d.isoformat()}"
    elif start_d:
        range_tag = f"-from-{start_d.isoformat()}"
        range_human = f"From {start_d.isoformat()}"
    elif end_d:
        range_tag = f"-until-{end_d.isoformat()}"
        range_human = f"Until {end_d.isoformat()}"
    filename = f"kiro-orderdesk-{period_norm}{range_tag}.xlsx"
    confirmed_profit = round(total_confirmed_revenue - total_confirmed_cost, 2)
    caption = (
        f"Kiro OrderDesk Excel Report ({period_norm.capitalize()} · {range_human})\n"
        f"Orders: {total_orders_count} | Products Sold: {len(product_agg)} SKUs\n"
        f"Order Value: Rs. {total_orders_value:,.2f} | Confirmed Net Profit: Rs. {confirmed_profit:,.2f}"
    )
    return xlsx_bytes, filename, caption


@router.get("/export/orders.xlsx")
async def export_orders_xlsx(
    status: Optional[str] = None,
    date_from: Optional[str] = None,
    date_to: Optional[str] = None,
    period: str = "all",
    tz_offset_minutes: int = 330,
    user: Optional[UserAccount] = Depends(get_current_user_optional),
    db: AsyncSession = Depends(get_db),
):
    xlsx_bytes, filename, _ = await _build_orders_xlsx_report(
        db,
        status=status,
        date_from=date_from,
        date_to=date_to,
        period=period,
        tz_offset_minutes=tz_offset_minutes,
        owner_user_id=user.id if user else None,
    )
    return Response(
        content=xlsx_bytes,
        media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        headers={"Content-Disposition": f'attachment; filename="{filename}"'},
    )


class SendExcelReportPayload(BaseModel):
    status: Optional[str] = None
    date_from: Optional[str] = None
    date_to: Optional[str] = None
    period: str = "daily"
    tz_offset_minutes: int = 330
    owner_jid: Optional[str] = None


@router.post("/export/orders/send")
async def send_orders_xlsx_to_owner(
    payload: SendExcelReportPayload,
    user: Optional[UserAccount] = Depends(get_current_user_optional),
    db: AsyncSession = Depends(get_db),
):
    uid = user.id if user else None
    cfg = await get_owner_settings(db, owner_user_id=uid)
    target_jid = (payload.owner_jid or cfg.get("owner_whatsapp_jid") or "").strip()
    if not target_jid:
        raise HTTPException(
            status_code=400,
            detail="Owner WhatsApp number is not configured. Set it in Settings first.",
        )

    xlsx_bytes, filename, caption = await _build_orders_xlsx_report(
        db,
        status=payload.status,
        date_from=payload.date_from,
        date_to=payload.date_to,
        period=payload.period,
        tz_offset_minutes=payload.tz_offset_minutes,
        owner_user_id=uid,
    )
    delivery = await send_whatsapp_gateway_message(
        target_jid,
        caption,
        document_bytes=xlsx_bytes,
        filename=filename,
        mimetype="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    )
    return {
        "sent": bool(delivery.get("sent")),
        "target_jid": target_jid,
        "filename": filename,
        "caption": caption,
        "delivery": delivery,
    }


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
async def get_customers(
    user: Optional[UserAccount] = Depends(get_current_user_optional),
    db: AsyncSession = Depends(get_db),
):
    uid = user.id if user else None
    res = await db.execute(
        select(Customer)
        .where(owner_filter(Customer.owner_user_id, uid))
        .order_by(Customer.name)
    )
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
    creds_preview: str | None = None
    if creds_row:
        try:
            parsed = json.loads(creds_row.auth_value)
            if isinstance(parsed, dict):
                secret_keys = {
                    "noiseKey",
                    "pairingEphemeralKeyPair",
                    "signedIdentityKey",
                    "signedPreKey",
                    "advSecretKey",
                }
                safe = {
                    k: (
                        "[REDACTED]"
                        if k in secret_keys or (isinstance(v, dict) and "private" in v)
                        else v
                    )
                    for k, v in parsed.items()
                }
                creds_preview = json.dumps(safe)[:140] + "..."
            else:
                creds_preview = "[REDACTED]"
        except Exception:
            creds_preview = "[REDACTED]"
    return {
        "session_id": session_id,
        "key_count": len(rows),
        "has_creds": creds_row is not None,
        "creds_preview": creds_preview,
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


# --- Distributor Account Auth & WhatsApp OTP Verification ---

class RegisterPayload(BaseModel):
    name: str
    business_name: str
    phone_number: str
    password: str


class RequestOtpPayload(BaseModel):
    phone_number: str


class VerifyOtpPayload(BaseModel):
    phone_number: str
    code: str


class LoginPayload(BaseModel):
    phone_number: str
    password: str


def _serialize_user(u: UserAccount) -> dict[str, Any]:
    return {
        "id": u.id,
        "name": u.name,
        "business_name": u.business_name,
        "phone_number": u.phone_number,
        "phone_jid": u.phone_jid,
        "is_verified": u.is_verified,
        "wa_session_id": u.wa_session_id,
    }


@router.post("/auth/register")
async def register_account(payload: RegisterPayload, db: AsyncSession = Depends(get_db)):
    if not payload.name.strip() or not payload.business_name.strip():
        raise HTTPException(status_code=400, detail="Name and business name are required.")
    if len(payload.password or "") < 4:
        raise HTTPException(status_code=400, detail="Password must be at least 4 characters.")
    try:
        digits, jid = normalize_phone_and_jid(payload.phone_number)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))

    existing = (
        await db.execute(select(UserAccount).where(UserAccount.phone_number == digits))
    ).scalar_one_or_none()
    if existing and existing.is_verified:
        raise HTTPException(status_code=400, detail="An account with this WhatsApp number already exists. Please sign in.")

    if existing:
        existing.name = payload.name.strip()
        existing.business_name = payload.business_name.strip()
        existing.password_hash = hash_password(payload.password)
        user = existing
    else:
        uid = gen_id("usr")
        user = UserAccount(
            id=uid,
            name=payload.name.strip(),
            business_name=payload.business_name.strip(),
            phone_number=digits,
            phone_jid=jid,
            password_hash=hash_password(payload.password),
            is_verified=False,
            wa_session_id=f"wa_{uid}",
        )
        db.add(user)
    await db.commit()
    await db.refresh(user)

    _, delivery = await create_and_send_otp(db, phone_jid=jid, purpose="signup")
    return {
        "ok": True,
        "phone_number": digits,
        "phone_jid": jid,
        "otp_sent": bool(delivery.get("sent")),
        "delivery": delivery,
    }


@router.post("/auth/request-otp")
async def request_otp(payload: RequestOtpPayload, db: AsyncSession = Depends(get_db)):
    try:
        digits, jid = normalize_phone_and_jid(payload.phone_number)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))
    user = (
        await db.execute(select(UserAccount).where(UserAccount.phone_number == digits))
    ).scalar_one_or_none()
    if not user:
        raise HTTPException(status_code=404, detail="No account found for this number. Please create an account first.")

    _, delivery = await create_and_send_otp(db, phone_jid=jid, purpose="verify")
    return {
        "ok": True,
        "phone_number": digits,
        "phone_jid": jid,
        "otp_sent": bool(delivery.get("sent")),
        "delivery": delivery,
    }


@router.post("/auth/verify-otp")
async def verify_otp(payload: VerifyOtpPayload, db: AsyncSession = Depends(get_db)):
    try:
        digits, jid = normalize_phone_and_jid(payload.phone_number)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))

    user = (
        await db.execute(select(UserAccount).where(UserAccount.phone_number == digits))
    ).scalar_one_or_none()
    if not user:
        raise HTTPException(status_code=404, detail="Account not found.")

    ok = await verify_otp_code(db, phone_jid=jid, code=payload.code)
    if not ok:
        raise HTTPException(status_code=400, detail="Invalid or expired OTP code.")

    user.is_verified = True
    await db.commit()
    await db.refresh(user)

    # Set default owner alert JID for this user to their verified WhatsApp number
    await update_owner_settings(
        db,
        owner_whatsapp_jid=jid,
        auto_reply_whatsapp=True,
        owner_user_id=user.id,
    )

    token = await create_auth_session(db, user.id)
    return {"token": token, "user": _serialize_user(user)}


@router.post("/auth/login")
async def login_account(payload: LoginPayload, db: AsyncSession = Depends(get_db)):
    try:
        digits, jid = normalize_phone_and_jid(payload.phone_number)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))

    user = (
        await db.execute(select(UserAccount).where(UserAccount.phone_number == digits))
    ).scalar_one_or_none()
    if not user or not verify_password(payload.password, user.password_hash):
        raise HTTPException(status_code=401, detail="Invalid WhatsApp number or password.")

    if not user.is_verified:
        _, delivery = await create_and_send_otp(db, phone_jid=jid, purpose="verify")
        return {
            "requires_otp": True,
            "phone_number": digits,
            "phone_jid": jid,
            "otp_sent": bool(delivery.get("sent")),
            "delivery": delivery,
        }

    token = await create_auth_session(db, user.id)
    return {"requires_otp": False, "token": token, "user": _serialize_user(user)}


@router.get("/auth/me")
async def get_auth_me(user: Optional[UserAccount] = Depends(get_current_user_optional)):
    if user is None:
        return {"authenticated": False, "mode": "guest", "user": None}
    return {"authenticated": True, "mode": "user", "user": _serialize_user(user)}


@router.post("/auth/logout")
async def logout_account(
    user: Optional[UserAccount] = Depends(get_current_user_optional),
    db: AsyncSession = Depends(get_db),
):
    if user is not None:
        await db.execute(delete(AuthSession).where(AuthSession.user_id == user.id))
        await db.commit()
    return {"logged_out": True}
