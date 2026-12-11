from collections import Counter, defaultdict
from datetime import date as date_type, datetime, timedelta, timezone
from typing import Any, Optional

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.db.models import AgentTrace, ConversationThread, Customer, Message, Order, PurchaseBill, SkuCatalog
from app.services.gemini_client import gemini_service
from app.services.purchase_bills import serialize_purchase_bill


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


async def compute_demand_stock_alerts(
    db: AsyncSession,
    *,
    lookback_days: int = 7,
    owner_user_id: Optional[str] = None,
) -> list[dict[str, Any]]:
    """
    Combines recent buyer demand velocity (e.g. '3 buyers took this in the last few days')
    with current SkuCatalog stock & cost_price so the owner gets actionable reorder alerts
    without ever telling buyers that an item is out of stock.
    """
    cutoff = datetime.now(timezone.utc) - timedelta(days=lookback_days)
    sku_cond = SkuCatalog.owner_user_id.is_(None) if owner_user_id is None else (SkuCatalog.owner_user_id == owner_user_id)
    ord_cond = Order.owner_user_id.is_(None) if owner_user_id is None else (Order.owner_user_id == owner_user_id)
    all_skus = (await db.execute(select(SkuCatalog).where(sku_cond).order_by(SkuCatalog.stock_qty.asc()))).scalars().all()
    all_orders = (await db.execute(select(Order).where(ord_cond))).scalars().all()

    sku_buyers: dict[str, set[str]] = defaultdict(set)
    sku_orders: Counter[str] = Counter()
    sku_units: Counter[str] = Counter()
    sku_shortages: Counter[str] = Counter()

    for o in all_orders:
        if o.status in {"rejected", "superseded"}:
            continue
        created = _ensure_utc(o.created_at)
        if created is None or created < cutoff:
            continue
        for line in o.structured_json.get("items", []):
            if line.get("status") != "matched" or not line.get("sku_code"):
                continue
            code = str(line["sku_code"])
            req_qty = int(line.get("requested_qty", line.get("qty", 0)) or 0)
            sku_buyers[code].add(o.customer_id)
            sku_orders[code] += 1
            sku_units[code] += req_qty
            if line.get("fill_status") in {"partial_fill", "out_of_stock"}:
                sku_shortages[code] += 1

    alerts: list[dict[str, Any]] = []
    for sku in all_skus:
        buyers_cnt = len(sku_buyers.get(sku.sku_code, set()))
        orders_cnt = sku_orders.get(sku.sku_code, 0)
        units_req = sku_units.get(sku.sku_code, 0)
        shortage_hits = sku_shortages.get(sku.sku_code, 0)

        is_low = sku.stock_qty <= 15
        is_high_demand_tight = buyers_cnt >= 2 and (
            sku.stock_qty <= max(25, int(units_req * 1.5)) or shortage_hits > 0
        )
        if not (is_low or shortage_hits > 0 or is_high_demand_tight):
            continue

        if sku.stock_qty <= 5 or shortage_hits > 0 or (units_req > 0 and sku.stock_qty < units_req):
            severity = "critical"
        elif buyers_cnt >= 2:
            severity = "high_demand"
        else:
            severity = "low_stock"

        raw_reorder = max(20, units_req * 2 - sku.stock_qty, 30 - sku.stock_qty)
        suggested_reorder_qty = ((raw_reorder + 4) // 5) * 5
        unit_cost = round(float(sku.cost_price or sku.unit_price * 0.84), 2)
        est_reorder_cost = round(suggested_reorder_qty * unit_cost, 2)

        if buyers_cnt > 0:
            demand_phrase = (
                f"{buyers_cnt} buyer{'s' if buyers_cnt != 1 else ''} requested "
                f"{units_req} {sku.unit}{'s' if units_req != 1 else ''} in the last {lookback_days} days"
            )
        else:
            demand_phrase = "stock is below safety threshold"

        owner_msg = (
            f"{sku.sku_code} ({sku.name}) is low ({sku.stock_qty} {sku.unit} left) — "
            f"{demand_phrase}. Suggest reordering {suggested_reorder_qty} {sku.unit} "
            f"(est. cost Rs. {est_reorder_cost:,.0f})."
        )

        alerts.append(
            {
                "sku_code": sku.sku_code,
                "name": sku.name,
                "category": sku.category,
                "unit": sku.unit,
                "stock_qty": sku.stock_qty,
                "unit_cost": unit_cost,
                "unit_price": sku.unit_price,
                "recent_buyers_count": buyers_cnt,
                "recent_orders_count": orders_cnt,
                "recent_units_requested": units_req,
                "shortage_hits": shortage_hits,
                "lookback_days": lookback_days,
                "severity": severity,
                "suggested_reorder_qty": suggested_reorder_qty,
                "estimated_reorder_cost": est_reorder_cost,
                "owner_alert_message": owner_msg,
            }
        )

    sev_rank = {"critical": 0, "high_demand": 1, "low_stock": 2}
    alerts.sort(
        key=lambda a: (
            sev_rank.get(a["severity"], 9),
            -a["recent_buyers_count"],
            -a["recent_units_requested"],
            a["stock_qty"],
        )
    )
    return alerts


async def build_daily_summary(
    db: AsyncSession,
    *,
    target_date: Optional[str] = None,
    tz_offset_minutes: int = 330,
    scope: str = "day",
    owner_user_id: Optional[str] = None,
) -> dict[str, Any]:
    """
    Aggregates everything that arrived on the OrderDesk (messages, formats, languages,
    orders, revenue, gatekeeper/guard telemetry, top SKUs, stock/credit alerts, and EOD digest).
    """
    day_date, start_utc, end_utc = _resolve_date_window(target_date, tz_offset_minutes)
    use_day_filter = scope != "all"

    cust_cond = Customer.owner_user_id.is_(None) if owner_user_id is None else (Customer.owner_user_id == owner_user_id)
    thr_cond = ConversationThread.owner_user_id.is_(None) if owner_user_id is None else (ConversationThread.owner_user_id == owner_user_id)
    ord_cond = Order.owner_user_id.is_(None) if owner_user_id is None else (Order.owner_user_id == owner_user_id)
    sku_cond = SkuCatalog.owner_user_id.is_(None) if owner_user_id is None else (SkuCatalog.owner_user_id == owner_user_id)

    customers = (await db.execute(select(Customer).where(cust_cond))).scalars().all()
    customer_map = {c.id: c for c in customers}

    threads = (await db.execute(select(ConversationThread).where(thr_cond))).scalars().all()
    thread_map = {t.id: t for t in threads}
    allowed_thread_ids = set(thread_map.keys())

    all_messages = [
        m for m in (await db.execute(select(Message).order_by(Message.created_at.desc()))).scalars().all()
        if m.thread_id in allowed_thread_ids
    ]
    all_orders = (
        await db.execute(select(Order).where(ord_cond).order_by(Order.created_at.desc()))
    ).scalars().all()
    all_traces = [
        tr for tr in (await db.execute(select(AgentTrace))).scalars().all()
        if tr.thread_id in allowed_thread_ids
    ]
    all_skus = (await db.execute(select(SkuCatalog).where(sku_cond).order_by(SkuCatalog.stock_qty.asc()))).scalars().all()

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

    approved_orders = [o for o in active_orders if o.status in {"approved", "dispatched", "delivered"}]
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

    # Operational alerts ("other things"): demand-driven owner alerts + purchase bills
    demand_stock_alerts = await compute_demand_stock_alerts(db, lookback_days=7, owner_user_id=owner_user_id)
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

    bill_cond = PurchaseBill.owner_user_id.is_(None) if owner_user_id is None else (PurchaseBill.owner_user_id == owner_user_id)
    all_bills = (
        await db.execute(select(PurchaseBill).where(bill_cond).order_by(PurchaseBill.created_at.desc()))
    ).scalars().all()
    window_bills = [serialize_purchase_bill(bill) for bill in all_bills if in_window(bill.created_at)]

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
            "demand_stock_alerts": demand_stock_alerts,
            "high_credit_buyers": high_credit_buyers,
        },
        "purchase_bills": {
            "count": len(window_bills),
            "committed_count": sum(1 for wb in window_bills if wb["status"] == "committed"),
            "total_estimated_cost": round(sum(wb["estimated_cost"] for wb in window_bills), 2),
            "recent": window_bills[:5],
        },
    }

    digest_text, digest_provider = gemini_service.summarize_daily_desk(summary_payload)
    if demand_stock_alerts and digest_provider == "local_digest_fallback":
        top_alert = demand_stock_alerts[0]["owner_alert_message"]
        digest_text = f"{digest_text}\n• Owner Priority Restock: {top_alert}"
    summary_payload["eod_digest"] = digest_text
    summary_payload["digest_provider"] = digest_provider
    return summary_payload
