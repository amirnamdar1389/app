import logging
import re
import secrets
from datetime import datetime, timedelta, timezone
from typing import Optional

from fastapi import APIRouter, Depends, HTTPException, Request, Response
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from ..config import settings
from ..database import get_db, sync_postgres_sequences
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

logger = logging.getLogger("zirra.auth")
router = APIRouter(prefix="/api/v1/auth", tags=["auth"])

AVATAR_COLORS = ["#0284c7", "#2563eb", "#06b6d4", "#10b981", "#8b5cf6", "#ec4899", "#f97316"]
IRAN_PHONE_RE = re.compile(r"^\+989\d{9}$")


def _as_utc(dt: Optional[datetime]) -> Optional[datetime]:
    if dt is None:
        return None
    if dt.tzinfo is None:
        return dt.replace(tzinfo=timezone.utc)
    return dt.astimezone(timezone.utc)


def _validate_iran_phone(raw_phone: str) -> str:
    phone = normalize_phone(raw_phone)
    if not IRAN_PHONE_RE.match(phone):
        raise HTTPException(
            status_code=400,
            detail="فقط شماره‌های معتبر ایران (+98 9XX XXX XXXX) مجاز هستند.",
        )
    return phone


class OtpRequestPayload(BaseModel):
    phone: str = Field(..., min_length=8, max_length=24)
    sync_contacts: Optional[bool] = True


class OtpVerifyPayload(BaseModel):
    phone: str = Field(..., min_length=8, max_length=24)
    code: str = Field(..., min_length=4, max_length=8)
    first_name: Optional[str] = None
    last_name: Optional[str] = None
    two_fa_password: Optional[str] = None
    device_name: Optional[str] = "Zirra Web App"
    sync_contacts: Optional[bool] = True


class TwoFaSetupPayload(BaseModel):
    enabled: bool
    current_password: Optional[str] = None
    new_password: Optional[str] = None
    hint: Optional[str] = ""


@router.get("/config")
def get_public_auth_config(db: Session = Depends(get_db)):
    demo_mode = settings.DEMO_OTP_MODE
    try:
        demo_setting = db.query(SystemSetting).filter(SystemSetting.key == "demo_otp_mode").first()
        if demo_setting:
            demo_mode = demo_setting.value == "true"
    except Exception:
        db.rollback()
    return {
        "app_name": settings.APP_NAME,
        "demo_mode": demo_mode,
        "country_lock": "IR",
        "country_code": "+98",
        "languages": ["fa", "en", "ar", "tr", "ru"],
    }


@router.post("/request-otp")
async def request_otp(payload: OtpRequestPayload, request: Request, db: Session = Depends(get_db)):
    # Strict Iran-only validation (+989xxxxxxxxx)
    phone = _validate_iran_phone(payload.phone)

    demo_mode = settings.DEMO_OTP_MODE
    try:
        demo_setting = db.query(SystemSetting).filter(SystemSetting.key == "demo_otp_mode").first()
        if demo_setting:
            demo_mode = demo_setting.value == "true"
    except Exception:
        db.rollback()

    cooldown = 5 if demo_mode else max(15, settings.OTP_COOLDOWN_SEC)

    # Timezone-safe cooldown & hourly rate-limit check in Python
    try:
        recent_rows = (
            db.query(OtpCode)
            .filter(OtpCode.phone == phone)
            .order_by(OtpCode.id.desc())
            .limit(20)
            .all()
        )
    except Exception as exc:
        logger.error("OTP lookup failed: %s", type(exc).__name__)
        db.rollback()
        recent_rows = []

    now = utcnow()
    if recent_rows:
        last_ts = _as_utc(recent_rows[0].created_at)
        if last_ts is not None:
            elapsed = (now - last_ts).total_seconds()
            if elapsed < cooldown:
                retry_after = max(1, int(cooldown - elapsed))
                raise HTTPException(
                    status_code=429,
                    detail=f"لطفاً {retry_after} ثانیه صبر کنید و دوباره تلاش کنید.",
                    headers={"Retry-After": str(retry_after)},
                )
        one_hour_ago = now - timedelta(hours=1)
        hourly_count = sum(
            1 for r in recent_rows if (_as_utc(r.created_at) or now) >= one_hour_ago
        )
        if hourly_count >= max(10, settings.OTP_MAX_PER_HOUR):
            raise HTTPException(
                status_code=429,
                detail="تعداد درخواست کد بیش از حد مجاز است. کمی بعد تلاش کنید.",
                headers={"Retry-After": "300"},
            )

    code = generate_otp_code(5)

    # Persist OTP safely (auto-heals missing tables, migrations & stale PG sequences!)
    try:
        otp = OtpCode(
            phone=phone,
            code_hash=hash_secret(code),
            expires_at=now + timedelta(minutes=5),
        )
        db.add(otp)
        db.commit()
    except Exception as exc:
        logger.warning("OTP insert retry after DB self-heal: %s", type(exc).__name__)
        db.rollback()
        try:
            Base.metadata.create_all(bind=engine)
            ensure_schema_migrations()
            sync_postgres_sequences()
            otp = OtpCode(
                phone=phone,
                code_hash=hash_secret(code),
                expires_at=now + timedelta(minutes=5),
            )
            db.add(otp)
            db.commit()
        except Exception as exc2:
            db.rollback()
            err_kind = type(exc2).__name__
            logger.exception("OTP insert failed: %s", err_kind)
            raise HTTPException(
                status_code=503,
                detail=f"خطای موقت در ذخیره‌سازی کد تایید ({err_kind}). لطفاً دوباره تلاش کنید یا update.sh را اجرا کنید.",
            )

    # Attempt sms.ir v1 delivery; if unconfigured/failing, provide safe demo fallback
    # so the owner can log in and finish configuring sms.ir inside management settings.
    sms_res = {"sent": False, "demo": False, "error": ""}
    try:
        sms_res = await send_otp_sms_ir(db, phone, code)
    except Exception as exc:
        logger.warning("sms.ir invocation error: %s", type(exc).__name__)
        sms_res = {"sent": False, "demo": False, "error": "خطا در ارتباط با سرویس پیامک."}

    fallback_demo = False
    notice = ""
    if not sms_res.get("sent"):
        fallback_demo = True
        notice = (
            sms_res.get("error")
            or "سرویس پیامک هنوز تنظیم نشده یا پاسخ نداد."
        ) + " کد نمایشی موقت برای ورود و تنظیم sms.ir فعال شد."
        logger.warning("OTP fell back to demo code delivery due to SMS error.")

    resp = {
        "ok": True,
        "expires_in_sec": 300,
        "retry_after_sec": 5 if fallback_demo else cooldown,
        "fallback_demo": fallback_demo,
    }
    if notice:
        resp["notice"] = notice
    if fallback_demo or (sms_res.get("demo") and sms_res.get("demo_code")):
        resp["dev_code"] = sms_res.get("demo_code") or code

    try:
        log_audit(db, None, "otp_requested", "", get_client_ip(request))
    except Exception:
        db.rollback()
    return resp


@router.post("/verify-otp")
def verify_otp(payload: OtpVerifyPayload, request: Request, response: Response, db: Session = Depends(get_db)):
    phone = _validate_iran_phone(payload.phone)
    code = payload.code.strip()

    otp = (
        db.query(OtpCode)
        .filter(OtpCode.phone == phone, OtpCode.is_used.is_(False))
        .order_by(OtpCode.id.desc())
        .first()
    )
    if not otp:
        raise HTTPException(status_code=400, detail="کد تایید پیدا نشد. دوباره درخواست دهید.")

    exp = _as_utc(otp.expires_at)
    if exp is not None and exp < utcnow():
        raise HTTPException(status_code=400, detail="کد تایید منقضی شده است.")

    if (otp.attempts or 0) >= 5:
        raise HTTPException(status_code=429, detail="تعداد تلاش‌های اشتباه زیاد است. کد جدید بگیرید.")

    if not verify_secret(code, otp.code_hash):
        otp.attempts = (otp.attempts or 0) + 1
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

    try:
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
            try:
                ensure_default_chats_for_user(db, user)
            except Exception:
                db.rollback()
                user = db.query(User).filter(User.phone == phone).first()
                if not user:
                    raise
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
            user_agent=(request.headers.get("User-Agent") or "")[:280],
        )
        db.add(session)
        db.commit()
        db.refresh(user)
    except HTTPException:
        raise
    except Exception as exc:
        db.rollback()
        logger.error("verify_otp DB error: %s", exc)
        raise HTTPException(
            status_code=503,
            detail="خطا در ایجاد نشست کاربری. لطفاً دوباره تلاش کنید.",
        )

    token = create_access_token(user.id, jti)
    response.set_cookie(
        key="zirra_token",
        value=token,
        httponly=True,
        samesite="lax",
        secure=(settings.ENV == "production"),
        max_age=settings.ACCESS_TOKEN_EXPIRE_MINUTES * 60,
    )
    try:
        log_audit(db, user.id, "login_success", "", get_client_ip(request))
    except Exception:
        db.rollback()

    return {
        "ok": True,
        "is_new_user": is_new,
        "access_token": token,
        "token_type": "bearer",
        "user": serialize_user(user, viewer=user, include_private=True),
    }


@router.get("/me")
def get_me(user: User = Depends(get_current_user)):
    return {"user": serialize_user(user, viewer=user, include_private=True)}


@router.post("/logout")
def logout(request: Request, response: Response, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    jti = getattr(request.state, "session_jti", None)
    if jti:
        db.query(UserSession).filter(UserSession.jti == jti, UserSession.user_id == user.id).update({"is_active": False})
    user.is_online = False
    user.last_seen = utcnow()
    db.commit()
    response.delete_cookie("zirra_token")
    return {"ok": True}


@router.get("/sessions")
def list_sessions(request: Request, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    current_jti = getattr(request.state, "session_jti", "")
    rows = (
        db.query(UserSession)
        .filter(UserSession.user_id == user.id, UserSession.is_active.is_(True))
        .order_by(UserSession.last_active.desc())
        .all()
    )
    return {
        "sessions": [
            {
                "id": s.id,
                "device_name": s.device_name,
                "ip_address": s.ip_address,
                "last_active": s.last_active.isoformat() if s.last_active else None,
                "created_at": s.created_at.isoformat() if s.created_at else None,
                "is_current": s.jti == current_jti,
            }
            for s in rows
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
def configure_2fa(payload: TwoFaSetupPayload, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    if payload.enabled:
        if user.two_fa_enabled and user.two_fa_hash:
            if not payload.current_password or not verify_secret(payload.current_password, user.two_fa_hash):
                raise HTTPException(status_code=401, detail="رمز فعلی نادرست است.")
        if not payload.new_password or len(payload.new_password) < 4:
            raise HTTPException(status_code=400, detail="رمز دومرحله‌ای باید حداقل ۴ کاراکتر باشد.")
        user.two_fa_enabled = True
        user.two_fa_hash = hash_secret(payload.new_password)
        user.two_fa_hint = (payload.hint or "")[:100]
    else:
        if user.two_fa_enabled and user.two_fa_hash:
            if not payload.current_password or not verify_secret(payload.current_password, user.two_fa_hash):
                raise HTTPException(status_code=401, detail="رمز فعلی برای غیرفعال‌سازی لازم است.")
        user.two_fa_enabled = False
        user.two_fa_hash = None
        user.two_fa_hint = ""
    db.commit()
    return {"ok": True, "two_fa_enabled": user.two_fa_enabled}
