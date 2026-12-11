from datetime import datetime, timezone
from typing import Any, Optional
import uuid

from sqlalchemy import (
    Boolean,
    DateTime,
    Float,
    ForeignKey,
    Integer,
    JSON,
    String,
    Text,
    UniqueConstraint,
)
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.db.database import Base, is_postgres

if is_postgres:
    from pgvector.sqlalchemy import Vector
    VectorCol = lambda dim: Vector(dim)  # noqa: E731
else:
    VectorCol = lambda dim: JSON  # noqa: E731


def utcnow() -> datetime:
    return datetime.now(timezone.utc)


def gen_id(prefix: str) -> str:
    return f"{prefix}_{uuid.uuid4().hex[:10]}"


class Customer(Base):
    __tablename__ = "customers"

    id: Mapped[str] = mapped_column(String(64), primary_key=True, default=lambda: gen_id("cust"))
    owner_user_id: Mapped[Optional[str]] = mapped_column(String(64), nullable=True, index=True, default=None)
    phone_jid: Mapped[str] = mapped_column(String(128), unique=True, index=True)
    name: Mapped[str] = mapped_column(String(200))
    business_name: Mapped[str] = mapped_column(String(255))
    city: Mapped[str] = mapped_column(String(120), default="Pune")
    preferred_language: Mapped[str] = mapped_column(String(32), default="hinglish")
    credit_limit: Mapped[float] = mapped_column(Float, default=100000.0)
    outstanding_balance: Mapped[float] = mapped_column(Float, default=0.0)
    status: Mapped[str] = mapped_column(String(32), default="active")
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)

    threads: Mapped[list["ConversationThread"]] = relationship(back_populates="customer")
    orders: Mapped[list["Order"]] = relationship(back_populates="customer")


class SkuCatalog(Base):
    __tablename__ = "sku_catalog"

    id: Mapped[str] = mapped_column(String(64), primary_key=True, default=lambda: gen_id("sku"))
    owner_user_id: Mapped[Optional[str]] = mapped_column(String(64), nullable=True, index=True, default=None)
    sku_code: Mapped[str] = mapped_column(String(64), unique=True, index=True)
    name: Mapped[str] = mapped_column(String(255))
    category: Mapped[str] = mapped_column(String(100))
    pack_size: Mapped[str] = mapped_column(String(64))
    unit: Mapped[str] = mapped_column(String(32), default="box")
    unit_price: Mapped[float] = mapped_column(Float)
    cost_price: Mapped[float] = mapped_column(Float, default=0.0)
    stock_qty: Mapped[int] = mapped_column(Integer, default=100)
    aliases: Mapped[list[str]] = mapped_column(JSON, default=list)
    embedding: Mapped[Optional[list[float]]] = mapped_column(VectorCol(256), nullable=True)


class ConversationThread(Base):
    __tablename__ = "conversation_threads"

    id: Mapped[str] = mapped_column(String(64), primary_key=True, default=lambda: gen_id("thr"))
    owner_user_id: Mapped[Optional[str]] = mapped_column(String(64), nullable=True, index=True, default=None)
    customer_id: Mapped[str] = mapped_column(ForeignKey("customers.id"), index=True)
    title: Mapped[str] = mapped_column(String(255), default="Order Inquiry")
    status: Mapped[str] = mapped_column(String(48), default="open")
    summary: Mapped[str] = mapped_column(Text, default="")
    topic_embedding: Mapped[Optional[list[float]]] = mapped_column(VectorCol(256), nullable=True)
    last_activity_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)

    customer: Mapped["Customer"] = relationship(back_populates="threads")
    messages: Mapped[list["Message"]] = relationship(
        back_populates="thread", order_by="Message.created_at"
    )
    orders: Mapped[list["Order"]] = relationship(
        back_populates="thread", order_by="Order.created_at.desc()"
    )


class Message(Base):
    __tablename__ = "messages"

    id: Mapped[str] = mapped_column(String(64), primary_key=True, default=lambda: gen_id("msg"))
    thread_id: Mapped[str] = mapped_column(ForeignKey("conversation_threads.id"), index=True)
    wa_message_id: Mapped[Optional[str]] = mapped_column(String(128), nullable=True)
    direction: Mapped[str] = mapped_column(String(16))  # inbound | outbound
    input_format: Mapped[str] = mapped_column(String(24), default="text")  # text | voice | image | pdf
    detected_language: Mapped[str] = mapped_column(String(32), default="hinglish")
    raw_text: Mapped[str] = mapped_column(Text, default="")
    normalized_text: Mapped[str] = mapped_column(Text, default="")
    media_path: Mapped[Optional[str]] = mapped_column(String(512), nullable=True)
    gatekeeper_decision: Mapped[Optional[str]] = mapped_column(String(32), nullable=True)
    gatekeeper_confidence: Mapped[Optional[float]] = mapped_column(Float, nullable=True)
    gatekeeper_reason: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)

    thread: Mapped["ConversationThread"] = relationship(back_populates="messages")


class Order(Base):
    __tablename__ = "orders"

    id: Mapped[str] = mapped_column(String(64), primary_key=True, default=lambda: gen_id("ord"))
    owner_user_id: Mapped[Optional[str]] = mapped_column(String(64), nullable=True, index=True, default=None)
    thread_id: Mapped[str] = mapped_column(ForeignKey("conversation_threads.id"), index=True)
    customer_id: Mapped[str] = mapped_column(ForeignKey("customers.id"), index=True)
    status: Mapped[str] = mapped_column(String(48), default="pending_approval")
    total_amount: Mapped[float] = mapped_column(Float, default=0.0)
    structured_json: Mapped[dict[str, Any]] = mapped_column(JSON, default=dict)
    rule_explanation: Mapped[str] = mapped_column(Text, default="")
    guard_status: Mapped[str] = mapped_column(String(32), default="PASS")
    guard_reason: Mapped[str] = mapped_column(Text, default="")
    draft_reply: Mapped[str] = mapped_column(Text, default="")
    approved_by: Mapped[Optional[str]] = mapped_column(String(120), nullable=True)
    approved_at: Mapped[Optional[datetime]] = mapped_column(DateTime(timezone=True), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)

    thread: Mapped["ConversationThread"] = relationship(back_populates="orders")
    customer: Mapped["Customer"] = relationship(back_populates="orders")


class AgentTrace(Base):
    __tablename__ = "agent_traces"

    id: Mapped[str] = mapped_column(String(64), primary_key=True, default=lambda: gen_id("trc"))
    thread_id: Mapped[str] = mapped_column(String(64), index=True)
    message_id: Mapped[Optional[str]] = mapped_column(String(64), nullable=True)
    step_name: Mapped[str] = mapped_column(String(64))
    provider: Mapped[str] = mapped_column(String(64))
    latency_ms: Mapped[int] = mapped_column(Integer, default=0)
    payload: Mapped[dict[str, Any]] = mapped_column(JSON, default=dict)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)


class WhatsAppAuthSession(Base):
    """Stores Baileys WhatsApp Web session creds & Signal keys directly in DB."""
    __tablename__ = "whatsapp_auth_sessions"
    __table_args__ = (
        UniqueConstraint("session_id", "auth_key", name="uq_wa_session_key"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    session_id: Mapped[str] = mapped_column(String(128), index=True)
    auth_key: Mapped[str] = mapped_column(String(255), index=True)
    auth_value: Mapped[str] = mapped_column(Text)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, onupdate=utcnow)


class PurchaseBill(Base):
    """Supplier purchase invoice uploaded to restock inventory & estimate procurement cost."""
    __tablename__ = "purchase_bills"

    id: Mapped[str] = mapped_column(String(64), primary_key=True, default=lambda: gen_id("bill"))
    owner_user_id: Mapped[Optional[str]] = mapped_column(String(64), nullable=True, index=True, default=None)
    supplier_name: Mapped[str] = mapped_column(String(255), default="Wholesale Supplier")
    bill_number: Mapped[str] = mapped_column(String(120), default="")
    bill_date: Mapped[str] = mapped_column(String(32), default="")
    input_format: Mapped[str] = mapped_column(String(24), default="text")
    raw_text: Mapped[str] = mapped_column(Text, default="")
    media_path: Mapped[Optional[str]] = mapped_column(String(512), nullable=True)
    status: Mapped[str] = mapped_column(String(32), default="draft")  # draft | committed
    items_json: Mapped[list[dict[str, Any]]] = mapped_column(JSON, default=list)
    estimated_cost: Mapped[float] = mapped_column(Float, default=0.0)
    estimated_retail_value: Mapped[float] = mapped_column(Float, default=0.0)
    estimated_margin: Mapped[float] = mapped_column(Float, default=0.0)
    provider: Mapped[str] = mapped_column(String(64), default="local_bill_parser")
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)
    committed_at: Mapped[Optional[datetime]] = mapped_column(DateTime(timezone=True), nullable=True)


class PaymentRecord(Base):
    """Buyer payment / credit settlement entries that release held credit."""
    __tablename__ = "payment_records"

    id: Mapped[str] = mapped_column(String(64), primary_key=True, default=lambda: gen_id("pay"))
    customer_id: Mapped[str] = mapped_column(ForeignKey("customers.id"), index=True)
    amount: Mapped[float] = mapped_column(Float)
    method: Mapped[str] = mapped_column(String(32), default="upi")  # upi | neft | cash | cheque
    reference: Mapped[str] = mapped_column(String(120), default="")
    note: Mapped[str] = mapped_column(Text, default="")
    recorded_by: Mapped[str] = mapped_column(String(120), default="Distributor Ops")
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)


class AppSetting(Base):
    """Key-value operational configuration (e.g., owner WhatsApp alert JID)."""
    __tablename__ = "app_settings"

    key: Mapped[str] = mapped_column(String(120), primary_key=True)
    value: Mapped[str] = mapped_column(Text, default="")
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, onupdate=utcnow)


class UserAccount(Base):
    """Registered distributor account verified via WhatsApp OTP."""
    __tablename__ = "user_accounts"

    id: Mapped[str] = mapped_column(String(64), primary_key=True, default=lambda: gen_id("usr"))
    name: Mapped[str] = mapped_column(String(200))
    business_name: Mapped[str] = mapped_column(String(255))
    phone_number: Mapped[str] = mapped_column(String(32), unique=True, index=True)
    phone_jid: Mapped[str] = mapped_column(String(128), unique=True, index=True)
    password_hash: Mapped[str] = mapped_column(String(255))
    is_verified: Mapped[bool] = mapped_column(Boolean, default=False)
    wa_session_id: Mapped[str] = mapped_column(String(128), unique=True, index=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)


class OtpCode(Base):
    """One-time verification codes sent over the connected WhatsApp number."""
    __tablename__ = "otp_codes"

    id: Mapped[str] = mapped_column(String(64), primary_key=True, default=lambda: gen_id("otp"))
    phone_jid: Mapped[str] = mapped_column(String(128), index=True)
    code: Mapped[str] = mapped_column(String(12))
    purpose: Mapped[str] = mapped_column(String(32), default="signup")
    expires_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    used: Mapped[bool] = mapped_column(Boolean, default=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)


class AuthSession(Base):
    """Bearer token session for authenticated distributor accounts."""
    __tablename__ = "auth_sessions"

    token: Mapped[str] = mapped_column(String(128), primary_key=True)
    user_id: Mapped[str] = mapped_column(ForeignKey("user_accounts.id"), index=True)
    expires_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)
