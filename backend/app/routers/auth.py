import secrets
from datetime import datetime, timedelta, timezone
from typing import Optional

from fastapi import APIRouter, Depends, HTTPException, Request, Response
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from ..config import settings
from ..database import get_db
from ..models import OtpCode, SystemSetting, User, UserSession, utcnow
from ..security import (
    create_access_token,
    generate_otp_code,
    get_client_ip,
    get_current_user,
    hash_secret,
    is_admin_phone,
    log_audit,
    normalize_phone,
    verify_secret,
)
from ..seed import ensure_default_chats_for_user
from ..serializers import serialize_user
from ..sms import send_otp_sms_ir

router = APIRouter(prefix="/api/v1/auth", tags=["auth"])

AVATAR_COLORS = ["#0284c7", "#2563eb", "#06b6d4", "#10b981", "#8b5cf6", "#ec4899", "#f97316"]


class OtpRequestPayload(BaseModel):
    phone: str = Field(..., min_length=8, max_length=24)


class OtpVerifyPayload(BaseModel):
    phone: str = Field(..., min_length=8, max_length=24)
    code: str = Field(..., min_length=4, max_length=8)
    first_name: Optional[str] = None
    last_name: Optional[str] = None
    two_fa_password: Optional[str] = None
    device_name: Optional[str] = "Zirra Web App"


class TwoFaSetupPayload(BaseModel):
    enabled: bool
    current_password: Optional[str] = None
    new_password: Optional[str] = None
    hint: Optional[str] = ""


@router.get("/config")
def get_public_auth_config(db: Session = Depends(get_db)):
    demo_setting = db.query(SystemSetting).filter(SystemSetting.key == "demo_otp_mode").first()
    demo_mode = (demo_setting.value == "true") if demo_setting else settings.DEMO_OTP_MODE
    return {
        "app_name": settings.APP_NAME,
        "demo_mode": demo_mode,
        "languages": ["fa", "en", "ar", "tr", "ru"],
    }


@router.post("/request-otp")
async def request_otp(payload: OtpRequestPayload, request: Request, db: Session = Depends(get_db)):
    phone = normalize_phone(payload.phone)
    if len(phone) < 10:
        raise HTTPException(status_code=400, detail="شماره موبایل معتبر نیست.")

    demo_setting = db.query(SystemSetting).filter(SystemSetting.key == "demo_otp_mode").first()
    demo_mode = (demo_setting.value == "true") if demo_setting else settings.DEMO_OTP_MODE
    cooldown = 5 if demo_mode else max(15, settings.OTP_COOLDOWN_SEC)

    # Cooldown throttle (prevents SMS bombing)
    last_otp = (
        db.query(OtpCode)
        .filter(OtpCode.phone == phone)
        .order_by(OtpCode.id.desc())
        .first()
    )
    if last_otp and last_otp.created_at:
        last_ts = last_otp.created_at
        if last_ts.tzinfo is None:
            last_ts = last_ts.replace(tzinfo=timezone.utc)
        elapsed = (utcnow() - last_ts).total_seconds()
        if elapsed < cooldown:
            retry_after = max(1, int(cooldown - elapsed))
            raise HTTPException(
                status_code=429,
                detail=f"لطفاً {retry_after} ثانیه صبر کنید و دوباره تلاش کنید.",
                headers={"Retry-After": str(retry_after)},
            )

    window = utcnow() - timedelta(hours=1)
    recent_count = (
        db.query(OtpCode)
        .filter(OtpCode.phone == phone, OtpCode.created_at >= window)
        .count()
    )
    if recent_count >= settings.OTP_MAX_PER_HOUR:
        raise HTTPException(
            status_code=429,
            detail="تعداد درخواست کد بیش از حد مجاز است. کمی بعد تلاش کنید.",
            headers={"Retry-After": "300"},
        )

    code = generate_otp_code(5)
    otp = OtpCode(
        phone=phone,
        code_hash=hash_secret(code),
        expires_at=utcnow() + timedelta(minutes=5),
    )
    db.add(otp)
    db.commit()

    sms_res = await send_otp_sms_ir(db, phone, code)
    if not sms_res.get("sent"):
        # Return HTTP 503 (never raw 502) with safe actionable detail
        raise HTTPException(
            status_code=503,
            detail=sms_res.get("error") or "سرویس ارسال کد موقتاً در دسترس نیست.",
        )

    # Anti-enumeration: never reveal whether the account exists or has 2FA enabled before OTP verification
    resp = {
        "ok": True,
        "expires_in_sec": 300,
        "retry_after_sec": cooldown,
    }
    if sms_res.get("demo") and sms_res.get("demo_code"):
        resp["dev_code"] = sms_res["demo_code"]
    try:
        log_audit(db, None, "otp_requested", "", get_client_ip(request))
    except Exception:
        db.rollback()
    return resp


@router.post("/verify-otp")
def verify_otp(payload: OtpVerifyPayload, request: Request, response: Response, db: Session = Depends(get_db)):
    phone = normalize_phone(payload.phone)
    code = payload.code.strip()

    otp = (
        db.query(OtpCode)
        .filter(OtpCode.phone == phone, OtpCode.is_used.is_(False))
        .order_by(OtpCode.id.desc())
        .first()
    )
    if not otp:
        raise HTTPException(status_code=400, detail="کد تایید پیدا نشد. دوباره درخواست دهید.")

    exp = otp.expires_at
    if exp.tzinfo is None:
        exp = exp.replace(tzinfo=timezone.utc)
    if exp < utcnow():
        raise HTTPException(status_code=400, detail="کد تایید منقضی شده است.")

    if otp.attempts >= 5:
        raise HTTPException(status_code=429, detail="تعداد تلاش‌های اشتباه زیاد است. کد جدید بگیرید.")

    if not verify_secret(code, otp.code_hash):
        otp.attempts += 1
        db.commit()
        raise HTTPException(status_code=400, detail="کد تایید اشتباه است.")

    user = db.query(User).filter(User.phone == phone).first()

    if user and user.is_banned:
        raise HTTPException(status_code=403, detail="این حساب توسط مدیریت مسدود شده است.")

    # Check 2FA password if enabled
    if user and user.two_fa_enabled and user.two_fa_hash:
        if not payload.two_fa_password:
            return {
                "ok": False,
                "requires_2fa": True,
                "two_fa_hint": user.two_fa_hint or "",
                "message": "رمز تایید دومرحله‌ای مورد نیاز است.",
            }
        if not verify_secret(payload.two_fa_password, user.two_fa_hash):
            raise HTTPException(status_code=401, detail="رمز تایید دومرحله‌ای نادرست است.")

    otp.is_used = True
    is_new = False

    if not user:
        reg_setting = db.query(SystemSetting).filter(SystemSetting.key == "registration_open").first()
        if reg_setting and reg_setting.value == "false" and not is_admin_phone(phone):
            raise HTTPException(status_code=403, detail="ثبت‌نام جدید موقتاً بسته است.")
        is_new = True
        admin_flag = is_admin_phone(phone)
        user = User(
            phone=phone,
            first_name=(payload.first_name or "کاربر").strip()[:60],
            last_name=(payload.last_name or ("مدیر" if admin_flag else "زیرا")).strip()[:60],
            avatar_color=secrets.choice(AVATAR_COLORS),
            is_admin=admin_flag,
            role="super_admin" if admin_flag else "user",
            is_verified=admin_flag,
            is_online=True,
            last_seen=utcnow(),
        )
        db.add(user)
        db.flush()
        ensure_default_chats_for_user(db, user)
    else:
        if is_admin_phone(phone) and (not user.is_admin or user.role != "super_admin"):
            user.is_admin = True
            user.role = "super_admin"
            user.is_verified = True
        user.is_online = True
        user.last_seen = utcnow()

    jti = secrets.token_hex(24)
    session = UserSession(
        jti=jti,
        user_id=user.id,
        device_name=(payload.device_name or "Zirra Web App")[:100],
        ip_address=get_client_ip(request),
        user_agent=request.headers.get("User-Agent", "")[:280],
        is_active=True,
    )
    db.add(session)
    db.commit()
    db.refresh(user)

    token = create_access_token(user.id, jti)
    response.set_cookie(
        key="zirra_token",
        value=token,
        httponly=True,
        samesite="lax",
        secure=settings.ENV == "production",
        max_age=settings.ACCESS_TOKEN_EXPIRE_MINUTES * 60,
    )
    log_audit(db, user.id, "login_success", f"new={is_new}", get_client_ip(request))
    return {
        "ok": True,
        "access_token": token,
        "token_type": "bearer",
        "is_new_user": is_new,
        "user": serialize_user(user, viewer=user, include_private=True),
    }


@router.get("/me")
def get_me(user: User = Depends(get_current_user)):
    return {"user": serialize_user(user, viewer=user, include_private=True)}


@router.post("/logout")
def logout(request: Request, response: Response, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    jti = getattr(request.state, "session_jti", None)
    if jti:
        s = db.query(UserSession).filter(UserSession.jti == jti).first()
        if s:
            s.is_active = False
    user.is_online = False
    user.last_seen = utcnow()
    db.commit()
    response.delete_cookie("zirra_token")
    return {"ok": True}


@router.get("/sessions")
def list_sessions(request: Request, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    current_jti = getattr(request.state, "session_jti", None)
    rows = (
        db.query(UserSession)
        .filter(UserSession.user_id == user.id, UserSession.is_active.is_(True))
        .order_by(UserSession.last_active.desc())
        .all()
    )
    return {
        "sessions": [
            {
                "id": r.id,
                "device_name": r.device_name,
                "ip_address": r.ip_address,
                "user_agent": r.user_agent,
                "is_current": r.jti == current_jti,
                "created_at": r.created_at.isoformat(),
                "last_active": r.last_active.isoformat(),
            }
            for r in rows
        ]
    }


@router.delete("/sessions/{session_id}")
def revoke_session(session_id: int, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    s = db.query(UserSession).filter(UserSession.id == session_id, UserSession.user_id == user.id).first()
    if not s:
        raise HTTPException(status_code=404, detail="نشست پیدا نشد.")
    s.is_active = False
    db.commit()
    return {"ok": True}


@router.post("/2fa")
def configure_2fa(payload: TwoFaSetupPayload, request: Request, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    if user.two_fa_enabled and user.two_fa_hash:
        if not payload.current_password or not verify_secret(payload.current_password, user.two_fa_hash):
            raise HTTPException(status_code=400, detail="رمز فعلی تایید دومرحله‌ای اشتباه است.")

    if payload.enabled:
        if not payload.new_password or len(payload.new_password) < 4:
            raise HTTPException(status_code=400, detail="رمز دومرحله‌ای باید حداقل ۴ کاراکتر باشد.")
        user.two_fa_enabled = True
        user.two_fa_hash = hash_secret(payload.new_password)
        user.two_fa_hint = (payload.hint or "")[:100]
        log_audit(db, user.id, "2fa_enabled", "", get_client_ip(request))
    else:
        user.two_fa_enabled = False
        user.two_fa_hash = None
        user.two_fa_hint = None
        log_audit(db, user.id, "2fa_disabled", "", get_client_ip(request))

    db.commit()
    return {"ok": True, "two_fa_enabled": user.two_fa_enabled, "two_fa_hint": user.two_fa_hint}
