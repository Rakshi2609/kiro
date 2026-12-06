from collections import Counter, defaultdict
from datetime import date as date_type, datetime, timedelta, timezone
from typing import Any, Optional

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.db.models import AgentTrace, ConversationThread, Customer, Message, Order, SkuCatalog
from app.services.gemini_client import gemini_service


def _ensure_utc(dt: Optional[datetime]) -> Optional[datetime]:
    if dt is None:
        return None
    if dt.tzinfo is None:
        return dt.replace(tzinfo=timezone.utc)
    return dt.astimezone(timezone.utc)


def _resolve_date_window(
    target_date: Optional[str], tz_offset_minutes: int
) -> tuple[date_type, datetime, datetime]:
    tz = timezone(timedelta(minutes=tz_offset_minutes))
    if target_date:
        parsed = date_type.fromisoformat(target_date)
    else:
        parsed = datetime.now(tz).date()
    start_local = datetime(parsed.year, parsed.month, parsed.day, 0, 0, 0, tzinfo=tz)
    end_local = start_local + timedelta(days=1)
    return parsed, start_local.astimezone(timezone.utc), end_local.astimezone(timezone.utc)


async def build_daily_summary(
    db: AsyncSession,
    *,
    target_date: Optional[str] = None,
    tz_offset_minutes: int = 330,
    scope: str = "day",
) -> dict[str, Any]:
    """
    Aggregates everything that arrived on the OrderDesk (messages, formats, languages,
    orders, revenue, gatekeeper/guard telemetry, top SKUs, stock/credit alerts, and EOD digest).
    """
    day_date, start_utc, end_utc = _resolve_date_window(target_date, tz_offset_minutes)
    use_day_filter = scope != "all"

    customers = (await db.execute(select(Customer))).scalars().all()
    customer_map = {c.id: c for c in customers}

    threads = (await db.execute(select(ConversationThread))).scalars().all()
    thread_map = {t.id: t for t in threads}

    all_messages = (
        await db.execute(select(Message).order_by(Message.created_at.desc()))
    ).scalars().all()
    all_orders = (
        await db.execute(select(Order).order_by(Order.created_at.desc()))
    ).scalars().all()
    all_traces = (await db.execute(select(AgentTrace))).scalars().all()
    all_skus = (await db.execute(select(SkuCatalog).order_by(SkuCatalog.stock_qty.asc()))).scalars().all()

    def in_window(dt: Optional[datetime]) -> bool:
        if not use_day_filter:
            return True
        u = _ensure_utc(dt)
        return u is not None and start_utc <= u < end_utc

    messages = [m for m in all_messages if in_window(m.created_at)]
    orders = [o for o in all_orders if in_window(o.created_at)]
    traces = [tr for tr in all_traces if in_window(tr.created_at)]

    inbound_msgs = [m for m in messages if m.direction == "inbound"]
    outbound_msgs = [m for m in messages if m.direction == "outbound"]

    format_counts = Counter(m.input_format for m in inbound_msgs)
    language_counts = Counter(m.detected_language for m in inbound_msgs)
    gatekeeper_counts = Counter(
        m.gatekeeper_decision for m in inbound_msgs if m.gatekeeper_decision
    )
    gate_confs = [
        float(m.gatekeeper_confidence)
        for m in inbound_msgs
        if m.gatekeeper_confidence is not None
    ]

    unique_buyer_ids = {
        thread_map[m.thread_id].customer_id
        for m in inbound_msgs
        if m.thread_id in thread_map
    }

    # Index latest order per thread within the window for feed enrichment
    orders_by_thread: dict[str, list[Order]] = defaultdict(list)
    for o in orders:
        orders_by_thread[o.thread_id].append(o)

    active_orders = [o for o in orders if o.status != "superseded"]
    status_counts = Counter(o.status for o in orders)
    guard_counts = Counter(o.guard_status for o in active_orders)

    approved_orders = [o for o in active_orders if o.status == "approved"]
    pending_orders = [o for o in active_orders if o.status == "pending_approval"]
    held_orders = [o for o in active_orders if o.status == "held_credit"]
    clarification_orders = [
        o for o in active_orders if o.status in {"needs_clarification", "clarification_sent"}
    ]

    total_order_value = round(
        sum(o.total_amount for o in active_orders if o.status != "rejected"), 2
    )
    approved_value = round(sum(o.total_amount for o in approved_orders), 2)
    pending_value = round(sum(o.total_amount for o in pending_orders), 2)
    held_value = round(sum(o.total_amount for o in held_orders), 2)

    # Pipeline latency & provider stats
    latency_by_msg: dict[str, int] = defaultdict(int)
    provider_counts: Counter[str] = Counter()
    for tr in traces:
        if tr.message_id:
            latency_by_msg[tr.message_id] += int(tr.latency_ms or 0)
        provider_counts[tr.provider] += 1
    avg_latency_ms = (
        round(sum(latency_by_msg.values()) / len(latency_by_msg))
        if latency_by_msg
        else 0
    )

    # Top requested SKUs
    sku_agg: dict[str, dict[str, Any]] = {}
    for o in active_orders:
        if o.status == "rejected":
            continue
        for line in o.structured_json.get("items", []):
            if line.get("status") != "matched" or not line.get("sku_code"):
                continue
            code = str(line["sku_code"])
            entry = sku_agg.setdefault(
                code,
                {
                    "sku_code": code,
                    "name": line.get("name", code),
                    "unit": line.get("unit", "unit"),
                    "requested_qty": 0,
                    "filled_qty": 0,
                    "total_amount": 0.0,
                    "order_count": 0,
                },
            )
            entry["requested_qty"] += int(line.get("requested_qty", line.get("qty", 0)) or 0)
            entry["filled_qty"] += int(line.get("filled_qty", line.get("qty", 0)) or 0)
            entry["total_amount"] = round(
                entry["total_amount"] + float(line.get("line_total", 0.0) or 0.0), 2
            )
            entry["order_count"] += 1

    top_skus = sorted(
        sku_agg.values(),
        key=lambda x: (x["total_amount"], x["requested_qty"]),
        reverse=True,
    )

    # Incoming feed: chronological (newest first) view of what came in
    incoming_feed: list[dict[str, Any]] = []
    for m in inbound_msgs:
        thr = thread_map.get(m.thread_id)
        cust = customer_map.get(thr.customer_id) if thr else None
        thr_orders = orders_by_thread.get(m.thread_id, [])
        # Match closest order created at or just after message, or latest order on thread
        m_ts = _ensure_utc(m.created_at)
        matched_ord = None
        if thr_orders:
            after = [
                o
                for o in thr_orders
                if m_ts is not None and (_ensure_utc(o.created_at) or m_ts) >= m_ts
            ]
            matched_ord = after[-1] if after else thr_orders[0]

        items_preview = []
        if matched_ord:
            for it in matched_ord.structured_json.get("items", []):
                label = it.get("sku_code") or it.get("raw_name") or "item"
                items_preview.append(f"{it.get('qty', 1)}x {label}")

        incoming_feed.append(
            {
                "message_id": m.id,
                "thread_id": m.thread_id,
                "buyer_name": cust.name if cust else "Unknown Buyer",
                "business_name": cust.business_name if cust else "Unknown Store",
                "city": cust.city if cust else "",
                "input_format": m.input_format,
                "detected_language": m.detected_language,
                "gatekeeper_decision": m.gatekeeper_decision,
                "preview": m.normalized_text[:180],
                "order_id": matched_ord.id if matched_ord else None,
                "order_status": matched_ord.status if matched_ord else None,
                "total_amount": matched_ord.total_amount if matched_ord else 0.0,
                "guard_status": matched_ord.guard_status if matched_ord else None,
                "items_summary": ", ".join(items_preview) if items_preview else "Pending extraction",
                "created_at": (_ensure_utc(m.created_at) or datetime.now(timezone.utc)).isoformat(),
            }
        )

    # Operational alerts ("other things")
    low_stock_skus = [
        {
            "sku_code": s.sku_code,
            "name": s.name,
            "stock_qty": s.stock_qty,
            "unit": s.unit,
            "category": s.category,
        }
        for s in all_skus
        if s.stock_qty <= 15
    ]

    high_credit_buyers = []
    for c in customers:
        avail = round(c.credit_limit - c.outstanding_balance, 2)
        util_pct = round((c.outstanding_balance / (c.credit_limit or 1.0)) * 100, 1)
        if avail < 30000 or util_pct >= 75:
            high_credit_buyers.append(
                {
                    "id": c.id,
                    "name": c.name,
                    "business_name": c.business_name,
                    "city": c.city,
                    "credit_limit": c.credit_limit,
                    "outstanding_balance": c.outstanding_balance,
                    "available_credit": avail,
                    "utilization_pct": util_pct,
                }
            )

    summary_payload: dict[str, Any] = {
        "date": day_date.isoformat(),
        "scope": "all" if not use_day_filter else "day",
        "timezone_offset_minutes": tz_offset_minutes,
        "generated_at": datetime.now(timezone.utc).isoformat(),
        "metrics": {
            "inbound_messages": len(inbound_msgs),
            "outbound_messages": len(outbound_msgs),
            "unique_buyers": len(unique_buyer_ids),
            "total_buyers": len(customers),
            "total_orders": len(active_orders),
            "superseded_orders": status_counts.get("superseded", 0),
            "total_order_value": total_order_value,
            "approved_count": len(approved_orders),
            "approved_value": approved_value,
            "pending_approval_count": len(pending_orders),
            "pending_approval_value": pending_value,
            "held_credit_count": len(held_orders),
            "held_credit_value": held_value,
            "clarification_count": len(clarification_orders),
            "rejected_count": status_counts.get("rejected", 0),
            "avg_pipeline_latency_ms": avg_latency_ms,
        },
        "breakdowns": {
            "by_format": dict(format_counts),
            "by_language": dict(language_counts),
            "by_status": dict(status_counts),
            "gatekeeper": {
                "CONTINUE_THREAD": gatekeeper_counts.get("CONTINUE_THREAD", 0),
                "NEW_CHAT": gatekeeper_counts.get("NEW_CHAT", 0),
                "avg_confidence": round(sum(gate_confs) / len(gate_confs), 3) if gate_confs else 0.0,
            },
            "guard": {
                "PASS": guard_counts.get("PASS", 0),
                "BLOCKED": guard_counts.get("BLOCKED", 0),
            },
            "providers": dict(provider_counts.most_common(8)),
        },
        "incoming_feed": incoming_feed,
        "top_skus": top_skus,
        "alerts": {
            "pending_approvals": [
                {
                    "order_id": o.id,
                    "thread_id": o.thread_id,
                    "business_name": customer_map[o.customer_id].business_name
                    if o.customer_id in customer_map
                    else "Buyer",
                    "total_amount": o.total_amount,
                    "created_at": (_ensure_utc(o.created_at) or datetime.now(timezone.utc)).isoformat(),
                }
                for o in pending_orders
            ],
            "credit_holds": [
                {
                    "order_id": o.id,
                    "thread_id": o.thread_id,
                    "business_name": customer_map[o.customer_id].business_name
                    if o.customer_id in customer_map
                    else "Buyer",
                    "total_amount": o.total_amount,
                    "rule_explanation": o.rule_explanation,
                }
                for o in held_orders
            ],
            "clarifications_open": [
                {
                    "order_id": o.id,
                    "thread_id": o.thread_id,
                    "business_name": customer_map[o.customer_id].business_name
                    if o.customer_id in customer_map
                    else "Buyer",
                    "clarifications": o.structured_json.get("clarifications", []),
                }
                for o in clarification_orders
            ],
            "low_stock_skus": low_stock_skus,
            "high_credit_buyers": high_credit_buyers,
        },
    }

    digest_text, digest_provider = gemini_service.summarize_daily_desk(summary_payload)
    summary_payload["eod_digest"] = digest_text
    summary_payload["digest_provider"] = digest_provider
    return summary_payload
