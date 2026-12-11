import hashlib
import hmac
import secrets
from datetime import timedelta
from typing import Optional

from fastapi import Depends, Query, Request
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.db.database import get_db
from app.db.models import AuthSession, OtpCode, UserAccount, utcnow
from app.services.order_agent import send_whatsapp_gateway_message


def normalize_phone_and_jid(raw_phone: str) -> tuple[str, str]:
    digits = "".join(ch for ch in (raw_phone or "").split("@")[0] if ch.isdigit())
    if len(digits) == 10:
        digits = f"91{digits}"
    if len(digits) < 10:
        raise ValueError("Please enter a valid 10-digit WhatsApp mobile number (with or without 91).")
    return digits, f"{digits}@s.whatsapp.net"


def hash_password(password: str) -> str:
    salt = secrets.token_hex(16)
    dk = hashlib.pbkdf2_hmac("sha256", password.encode("utf-8"), salt.encode("utf-8"), 120_000)
    return f"pbkdf2_sha256${salt}${dk.hex()}"


def verify_password(password: str, stored: str) -> bool:
    try:
        alg, salt, hex_dk = stored.split("$", 2)
        if alg != "pbkdf2_sha256":
            return False
        dk = hashlib.pbkdf2_hmac("sha256", password.encode("utf-8"), salt.encode("utf-8"), 120_000)
        return hmac.compare_digest(dk.hex(), hex_dk)
    except Exception:
        return False


def owner_filter(model_col, user_id: Optional[str]):
    return model_col.is_(None) if user_id is None else (model_col == user_id)


async def create_and_send_otp(
    db: AsyncSession,
    *,
    phone_jid: str,
    purpose: str = "signup",
) -> tuple[OtpCode, dict]:
    code = f"{secrets.randbelow(900000) + 100000}"
    otp = OtpCode(
        phone_jid=phone_jid,
        code=code,
        purpose=purpose,
        expires_at=utcnow() + timedelta(minutes=10),
        used=False,
    )
    db.add(otp)
    await db.commit()
    await db.refresh(otp)

    msg = (
        f"*Kiro OrderDesk Verification*\n"
        f"Your 6-digit OTP is: *{code}*\n"
        f"Valid for 10 minutes. Do not share this code with anyone."
    )
    delivery = await send_whatsapp_gateway_message(phone_jid, msg)
    return otp, delivery


async def verify_otp_code(db: AsyncSession, *, phone_jid: str, code: str) -> bool:
    clean_code = (code or "").strip()
    if not clean_code:
        return False
    res = await db.execute(
        select(OtpCode)
        .where(
            OtpCode.phone_jid == phone_jid,
            OtpCode.code == clean_code,
            OtpCode.used.is_(False),
        )
        .order_by(OtpCode.created_at.desc())
        .limit(1)
    )
    otp = res.scalar_one_or_none()
    if not otp:
        return False
    exp = otp.expires_at
    if exp.tzinfo is None:
        from datetime import timezone
        exp = exp.replace(tzinfo=timezone.utc)
    if exp < utcnow():
        return False
    otp.used = True
    await db.commit()
    return True


async def create_auth_session(db: AsyncSession, user_id: str) -> str:
    token = secrets.token_urlsafe(36)
    sess = AuthSession(
        token=token,
        user_id=user_id,
        expires_at=utcnow() + timedelta(days=30),
    )
    db.add(sess)
    await db.commit()
    return token


async def get_current_user_optional(
    request: Request,
    token: Optional[str] = Query(default=None),
    db: AsyncSession = Depends(get_db),
) -> Optional[UserAccount]:
    raw_token = ""
    auth_header = request.headers.get("authorization") or ""
    if auth_header.lower().startswith("bearer "):
        raw_token = auth_header[7:].strip()
    elif token:
        raw_token = token.strip()
    if not raw_token:
        return None

    sess = await db.get(AuthSession, raw_token)
    if not sess:
        return None
    exp = sess.expires_at
    if exp.tzinfo is None:
        from datetime import timezone
        exp = exp.replace(tzinfo=timezone.utc)
    if exp < utcnow():
        return None
    user = await db.get(UserAccount, sess.user_id)
    if not user or not user.is_verified:
        return None
    return user
