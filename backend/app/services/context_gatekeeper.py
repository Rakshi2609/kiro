from datetime import datetime, timezone
from typing import Optional
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.db.models import ConversationThread, Message, Order
from app.db.vectors import cosine_similarity
from app.services.gemini_client import gemini_service
from app.services.sie_client import sie_service


class ContextGatekeeperResult:
    def __init__(
        self,
        decision: str,
        confidence: float,
        reason: str,
        provider: str,
        latency_ms: int,
        thread: Optional[ConversationThread],
        injected_context: str,
        vector_similarity: float,
    ) -> None:
        self.decision = decision
        self.confidence = confidence
        self.reason = reason
        self.provider = provider
        self.latency_ms = latency_ms
        self.thread = thread
        self.injected_context = injected_context
        self.vector_similarity = vector_similarity


async def evaluate_context_gate(
    db: AsyncSession,
    customer_id: str,
    incoming_text: str,
    owner_user_id: Optional[str] = None,
) -> ContextGatekeeperResult:
    """
    Context Gatekeeper Agent:
    Checks whether an incoming WhatsApp message continues an existing open thread
    or starts a completely new conversation, preventing stale context leakage.
    """
    owner_cond = (
        ConversationThread.owner_user_id.is_(None)
        if owner_user_id is None
        else (ConversationThread.owner_user_id == owner_user_id)
    )
    stmt = (
        select(ConversationThread)
        .where(
            ConversationThread.customer_id == customer_id,
            owner_cond,
            ConversationThread.status.in_(["open", "awaiting_clarification", "awaiting_approval", "held_credit"]),
        )
        .order_by(ConversationThread.last_activity_at.desc())
        .limit(1)
    )
    res = await db.execute(stmt)
    latest_thread = res.scalar_one_or_none()

    if not latest_thread:
        return ContextGatekeeperResult(
            decision="NEW_CHAT",
            confidence=0.99,
            reason="No active open thread found for this buyer; opening new conversation.",
            provider="rule:no_open_thread",
            latency_ms=1,
            thread=None,
            injected_context="",
            vector_similarity=0.0,
        )

    # Fetch last 5 messages from the candidate open thread
    msg_stmt = (
        select(Message)
        .where(Message.thread_id == latest_thread.id)
        .order_by(Message.created_at.desc())
        .limit(5)
    )
    msg_res = await db.execute(msg_stmt)
    recent_msgs = list(reversed(msg_res.scalars().all()))
    recent_text = "\n".join(f"[{m.direction}] {m.normalized_text or m.raw_text}" for m in recent_msgs)

    # Also check latest draft/held order in this thread
    ord_stmt = (
        select(Order)
        .where(Order.thread_id == latest_thread.id)
        .order_by(Order.created_at.desc())
        .limit(1)
    )
    ord_res = await db.execute(ord_stmt)
    latest_order = ord_res.scalar_one_or_none()

    # Compute semantic similarity between new message and open thread topic using SIE/local embedding
    msg_vec, _, _ = sie_service.encode_text(incoming_text)
    vec_sim = cosine_similarity(msg_vec, latest_thread.topic_embedding or [])

    order_ctx = ""
    if latest_order:
        order_ctx = f"\nActive Order ({latest_order.status}): Rs. {latest_order.total_amount:,.0f}, items={latest_order.structured_json.get('items', [])}"

    summary_with_order = f"{latest_thread.summary}{order_ctx}"
    decision, confidence, reason, provider, latency_ms = gemini_service.decide_context_gate(
        new_message=incoming_text,
        open_thread_summary=summary_with_order,
        recent_messages_text=recent_text,
    )

    if decision == "CONTINUE_THREAD":
        injected = f"Thread '{latest_thread.title}' ({latest_thread.status}): {summary_with_order}\nRecent:\n{recent_text}"
        return ContextGatekeeperResult(
            decision="CONTINUE_THREAD",
            confidence=confidence,
            reason=f"{reason} [topic_sim={vec_sim:.2f}]",
            provider=provider,
            latency_ms=latency_ms,
            thread=latest_thread,
            injected_context=injected,
            vector_similarity=round(vec_sim, 4),
        )

    return ContextGatekeeperResult(
        decision="NEW_CHAT",
        confidence=confidence,
        reason=f"{reason} [topic_sim={vec_sim:.2f}]",
        provider=provider,
        latency_ms=latency_ms,
        thread=None,
        injected_context="",
        vector_similarity=round(vec_sim, 4),
    )
