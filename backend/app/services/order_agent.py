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

    # 1. Lookup or auto-create customer
    res = await db.execute(select(Customer).where(Customer.phone_jid == phone_jid))
    customer = res.scalar_one_or_none()
    if not customer:
        customer = Customer(
            phone_jid=phone_jid,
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
    gate = await evaluate_context_gate(db, customer.id, gate_input_text)

    if gate.decision == "CONTINUE_THREAD" and gate.thread is not None:
        thread = gate.thread
        thread.last_activity_at = utcnow()
    else:
        thread_title = (gate_input_text[:60] + "...") if len(gate_input_text) > 60 else gate_input_text
        thread = ConversationThread(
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

    # 4. Structured Extraction (SIE GLiNER + Gemini Multimodal)
    sie_entities, sie_ext_prov, sie_ext_ms = sie_service.extract_entities(
        gate_input_text,
        labels=["product", "quantity", "unit", "delivery_date", "brand"],
    )
    extracted, ext_prov, ext_ms = gemini_service.extract_order_multimodal(
        text=preprocessed_text or text,
        media_bytes=media_bytes if input_format in {"image", "voice", "pdf"} else None,
        media_mime=media_mime,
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

        match = await match_sku_item(db, raw_name=raw_name, qty=qty, unit=unit)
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
    matched_summary = ", ".join(
        f"{m.get('filled_qty', m.get('qty'))} {m.get('unit')} {m.get('sku_code', m.get('raw_name'))}"
        for m in matched_lines
        if m.get("status") == "matched"
    ) or "Pending clarification"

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
        )

    return {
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
    if order.status in {"approved", "rejected", "superseded"}:
        raise ValueError(f"Order is already '{order.status}' and cannot be re-committed")

    reply_to_send = (override_reply or order.draft_reply).strip()
    guard_status, guard_reason, _, _ = sie_service.guard_reply(
        reply_text=reply_to_send,
        order_status="approved" if order.status == "pending_approval" else order.status,
        total_amount=order.total_amount,
    )
    if guard_status == "BLOCKED":
        raise ValueError(f"Blocked by SIE Guard: {guard_reason}")

    # Deduct stock & update customer balance only when committing an approvable order
    if order.status == "pending_approval":
        customer = await db.get(Customer, order.customer_id)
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

    customer = await db.get(Customer, order.customer_id)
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

    matched_summary = ", ".join(
        f"{m.get('filled_qty', m.get('qty'))} {m.get('unit')} {m.get('sku_code', m.get('raw_name'))}"
        for m in matched_lines
        if m.get("status") == "matched"
    ) or "Pending clarification"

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
    if order.status in {"approved", "rejected", "superseded"}:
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


async def get_owner_settings(db: AsyncSession) -> dict[str, Any]:
    rows = (await db.execute(select(AppSetting))).scalars().all()
    kv = {r.key: r.value for r in rows}
    return {
        "owner_whatsapp_jid": kv.get("owner_whatsapp_jid", ""),
        "auto_notify_owner_alerts": kv.get("auto_notify_owner_alerts", "false").lower() == "true",
    }


async def update_owner_settings(
    db: AsyncSession,
    *,
    owner_whatsapp_jid: Optional[str] = None,
    auto_notify_owner_alerts: Optional[bool] = None,
) -> dict[str, Any]:
    updates: dict[str, str] = {}
    if owner_whatsapp_jid is not None:
        raw = owner_whatsapp_jid.strip()
        if raw and "@" not in raw:
            digits = "".join(ch for ch in raw if ch.isdigit())
            raw = f"{digits}@s.whatsapp.net" if digits else ""
        updates["owner_whatsapp_jid"] = raw
    if auto_notify_owner_alerts is not None:
        updates["auto_notify_owner_alerts"] = "true" if auto_notify_owner_alerts else "false"

    for k, v in updates.items():
        existing = await db.get(AppSetting, k)
        if existing:
            existing.value = v
        else:
            db.add(AppSetting(key=k, value=v))
    await db.commit()
    return await get_owner_settings(db)


async def send_whatsapp_gateway_message(jid: str, text: str) -> dict[str, Any]:
    if not jid:
        return {"sent": False, "reason": "No WhatsApp JID configured"}
    settings = get_settings()
    try:
        async with httpx.AsyncClient(timeout=5.0) as client:
            r = await client.post(
                f"{settings.wa_gateway_url.rstrip('/')}/wa/send",
                json={"jid": jid, "text": text},
            )
            return r.json()
    except Exception as exc:
        return {"sent": False, "reason": str(exc)}


async def _maybe_notify_owner_stock_alert(
    db: AsyncSession,
    *,
    business_name: str,
    stock_notes: list[str],
) -> None:
    cfg = await get_owner_settings(db)
    if not cfg["auto_notify_owner_alerts"] or not cfg["owner_whatsapp_jid"]:
        return
    msg = (
        f"[Kiro OrderDesk Owner Stock Alert]\n"
        f"Buyer: {business_name}\n"
        f"Shortage detected (buyer NOT informed): {'; '.join(stock_notes)}"
    )
    await send_whatsapp_gateway_message(cfg["owner_whatsapp_jid"], msg)
