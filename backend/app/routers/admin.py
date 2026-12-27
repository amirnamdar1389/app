from typing import Optional

from fastapi import APIRouter, Depends, HTTPException, Request
from pydantic import BaseModel, Field
from sqlalchemy import desc
from sqlalchemy.orm import Session

from ..config import settings
from ..database import get_db
from ..models import (
    Ad,
    AuditLog,
    Bot,
    CallLog,
    Chat,
    ChatMember,
    FeatureFlag,
    Message,
    Report,
    Story,
    SupportTicket,
    SystemSetting,
    User,
    utcnow,
)
from ..protocols import PROTOCOL_REGISTRY
from ..realtime_hub import hub
from ..security import (
    encrypt_value,
    get_client_ip,
    get_current_user,
    log_audit,
    require_admin,
    sanitize_text,
)
from ..serializers import serialize_bot, serialize_user
from ..sms import get_sms_credit, get_sms_delivery_report, get_sms_lines

router = APIRouter(tags=["admin"])


# ---- Public Sponsored Ad Slot (minimal, non-sensitive) ----

@router.get("/api/v1/ads/active")
def get_active_ads(scope: str = "chat_list", db: Session = Depends(get_db)):
    ads_enabled = db.query(SystemSetting).filter(SystemSetting.key == "ads_enabled").first()
    if ads_enabled and ads_enabled.value == "false":
        return {"ads": []}
    rows = (
        db.query(Ad)
        .filter(Ad.is_active.is_(True), Ad.target_scope.in_([scope, "all"]))
        .order_by(desc(Ad.id))
        .limit(3)
        .all()
    )
    for r in rows:
        r.impressions = (r.impressions or 0) + 1
    db.commit()
    return {
        "ads": [
            {
                "id": r.id,
                "title": r.title,
                "body": r.body,
                "cta_text": r.cta_text,
                "cta_url": r.cta_url,
                "badge_text": r.badge_text,
                "bg_color": r.bg_color,
            }
            for r in rows
        ]
    }


@router.post("/api/v1/ads/{ad_id}/click")
def record_ad_click(ad_id: int, db: Session = Depends(get_db)):
    ad = db.query(Ad).filter(Ad.id == ad_id).first()
    if ad:
        ad.clicks = (ad.clicks or 0) + 1
        db.commit()
    return {"ok": True}


# ---- Protected Super Admin Routes (/api/v1/admin/*) ----

class AdminUserPatch(BaseModel):
    is_banned: Optional[bool] = None
    is_verified: Optional[bool] = None
    role: Optional[str] = None  # user, moderator, admin, super_admin


class ReportPatch(BaseModel):
    status: str = Field(..., pattern="^(open|reviewing|resolved|dismissed)$")
    admin_note: Optional[str] = ""


class CreateAdPayload(BaseModel):
    title: str = Field(..., min_length=2, max_length=120)
    body: str = Field(..., min_length=2, max_length=400)
    cta_text: str = "مشاهده"
    cta_url: str = "/"
    badge_text: str = "تبلیغ زیرا"
    bg_color: str = "#eff6ff"
    target_scope: str = "chat_list"


class SettingsUpdatePayload(BaseModel):
    site_name: Optional[str] = None
    site_domain: Optional[str] = None
    sms_ir_api_key: Optional[str] = None
    sms_ir_template_id: Optional[str] = None
    sms_ir_param_name: Optional[str] = None
    sms_ir_line_number: Optional[str] = None
    demo_otp_mode: Optional[bool] = None
    registration_open: Optional[bool] = None
    ads_enabled: Optional[bool] = None
    max_upload_mb: Optional[int] = None


class BroadcastPayload(BaseModel):
    text: str = Field(..., min_length=2, max_length=2000)


class ToggleFlagPayload(BaseModel):
    is_enabled: bool


@router.get("/api/v1/admin/overview")
def admin_overview(admin: User = Depends(require_admin), db: Session = Depends(get_db)):
    return {
        "stats": {
            "total_users": db.query(User).filter(User.is_bot.is_(False)).count(),
            "online_users": len(hub.online_user_ids()),
            "total_messages": db.query(Message).filter(Message.is_deleted.is_(False)).count(),
            "total_groups": db.query(Chat).filter(Chat.type == "group").count(),
            "total_channels": db.query(Chat).filter(Chat.type == "channel").count(),
            "total_bots": db.query(Bot).count(),
            "active_stories": db.query(Story).filter(Story.expires_at > utcnow()).count(),
            "open_reports": db.query(Report).filter(Report.status == "open").count(),
            "active_ads": db.query(Ad).filter(Ad.is_active.is_(True)).count(),
            "total_calls": db.query(CallLog).count(),
            "enabled_features": db.query(FeatureFlag).filter(FeatureFlag.is_enabled.is_(True)).count(),
            "total_features": db.query(FeatureFlag).count(),
        },
        "protocols": PROTOCOL_REGISTRY,
    }


@router.get("/api/v1/admin/system/health")
def admin_system_health(admin: User = Depends(require_admin), db: Session = Depends(get_db)):
    dialect = db.bind.dialect.name if db.bind is not None else "unknown"
    return {
        "ok": True,
        "db_dialect": dialect,
        "users_count": db.query(User).count(),
        "chats_count": db.query(Chat).count(),
        "messages_count": db.query(Message).count(),
        "feature_flags_count": db.query(FeatureFlag).count(),
        "protocols_count": len(PROTOCOL_REGISTRY),
    }


@router.get("/api/v1/admin/sms/status")
async def admin_sms_status(admin: User = Depends(require_admin), db: Session = Depends(get_db)):
    credit = await get_sms_credit(db)
    lines = await get_sms_lines(db)
    return {"credit": credit, "lines": lines}


@router.get("/api/v1/admin/sms/report/{message_id}")
async def admin_sms_report(message_id: str, admin: User = Depends(require_admin), db: Session = Depends(get_db)):
    return await get_sms_delivery_report(db, message_id)


@router.get("/api/v1/admin/users")
def admin_list_users(q: str = "", admin: User = Depends(require_admin), db: Session = Depends(get_db)):
    query = db.query(User)
    if q.strip():
        like = f"%{q.strip()}%"
        query = query.filter(
            (User.first_name.ilike(like))
            | (User.last_name.ilike(like))
            | (User.username.ilike(like))
            | (User.phone.ilike(like))
        )
    rows = query.order_by(desc(User.id)).limit(100).all()
    return {"users": [serialize_user(u, viewer=admin, include_private=True) for u in rows]}


@router.patch("/api/v1/admin/users/{user_id}")
def admin_update_user(
    user_id: int,
    payload: AdminUserPatch,
    request: Request,
    admin: User = Depends(require_admin),
    db: Session = Depends(get_db),
):
    target = db.query(User).filter(User.id == user_id).first()
    if not target:
        raise HTTPException(status_code=404, detail="کاربر پیدا نشد.")
    if payload.is_banned is not None and target.id != admin.id:
        target.is_banned = payload.is_banned
    if payload.is_verified is not None:
        target.is_verified = payload.is_verified
    if payload.role in ("user", "moderator", "admin", "super_admin"):
        target.role = payload.role
        target.is_admin = payload.role in ("admin", "super_admin")
    db.commit()
    log_audit(db, admin.id, "admin_user_updated", str(user_id), get_client_ip(request))
    return {"user": serialize_user(target, viewer=admin, include_private=True)}


@router.patch("/api/v1/admin/chats/{chat_id}/verify")
def admin_toggle_chat_verify(
    chat_id: int,
    request: Request,
    admin: User = Depends(require_admin),
    db: Session = Depends(get_db),
):
    chat = db.query(Chat).filter(Chat.id == chat_id).first()
    if not chat:
        raise HTTPException(status_code=404, detail="چت پیدا نشد.")
    chat.is_verified = not bool(chat.is_verified)
    db.commit()
    log_audit(db, admin.id, "admin_chat_verify", f"{chat_id}:{chat.is_verified}", get_client_ip(request))
    return {"ok": True, "id": chat.id, "is_verified": bool(chat.is_verified)}


@router.get("/api/v1/admin/chats")
def admin_list_chats(admin: User = Depends(require_admin), db: Session = Depends(get_db)):
    rows = db.query(Chat).filter(Chat.type.in_(["group", "channel", "bot"])).order_by(desc(Chat.id)).limit(100).all()
    return {
        "chats": [
            {
                "id": c.id,
                "type": c.type,
                "title": c.title,
                "username": c.username,
                "is_verified": c.is_verified,
                "is_public": c.is_public,
                "members_count": c.members_count,
                "created_at": c.created_at.isoformat() if c.created_at else None,
            }
            for c in rows
        ]
    }


@router.post("/api/v1/admin/chats/{chat_id}/verify")
def admin_toggle_verify_chat(chat_id: int, admin: User = Depends(require_admin), db: Session = Depends(get_db)):
    chat = db.query(Chat).filter(Chat.id == chat_id).first()
    if not chat:
        raise HTTPException(status_code=404, detail="چت پیدا نشد.")
    chat.is_verified = not chat.is_verified
    db.commit()
    return {"ok": True, "is_verified": chat.is_verified}


@router.delete("/api/v1/admin/chats/{chat_id}")
def admin_delete_chat(chat_id: int, request: Request, admin: User = Depends(require_admin), db: Session = Depends(get_db)):
    chat = db.query(Chat).filter(Chat.id == chat_id).first()
    if not chat:
        raise HTTPException(status_code=404, detail="چت پیدا نشد.")
    db.delete(chat)
    db.commit()
    log_audit(db, admin.id, "admin_chat_deleted", str(chat_id), get_client_ip(request))
    return {"ok": True}


@router.get("/api/v1/admin/reports")
def admin_list_reports(admin: User = Depends(require_admin), db: Session = Depends(get_db)):
    rows = db.query(Report).order_by(desc(Report.id)).limit(100).all()
    return {
        "reports": [
            {
                "id": r.id,
                "reporter_id": r.reporter_id,
                "target_type": r.target_type,
                "target_id": r.target_id,
                "reason": r.reason,
                "details": r.details,
                "status": r.status,
                "admin_note": r.admin_note,
                "created_at": r.created_at.isoformat(),
            }
            for r in rows
        ]
    }


@router.patch("/api/v1/admin/reports/{report_id}")
def admin_update_report(
    report_id: int,
    payload: ReportPatch,
    admin: User = Depends(require_admin),
    db: Session = Depends(get_db),
):
    r = db.query(Report).filter(Report.id == report_id).first()
    if not r:
        raise HTTPException(status_code=404, detail="گزارش پیدا نشد.")
    r.status = payload.status
    r.admin_note = sanitize_text(payload.admin_note or "", 450)
    db.commit()
    return {"ok": True}


@router.get("/api/v1/admin/bots")
def admin_list_bots(admin: User = Depends(require_admin), db: Session = Depends(get_db)):
    rows = db.query(Bot).order_by(desc(Bot.id)).all()
    return {"bots": [serialize_bot(b, include_token=False) for b in rows]}


@router.get("/api/v1/admin/ads")
def admin_list_ads(admin: User = Depends(require_admin), db: Session = Depends(get_db)):
    rows = db.query(Ad).order_by(desc(Ad.id)).all()
    return {
        "ads": [
            {
                "id": a.id,
                "title": a.title,
                "body": a.body,
                "cta_text": a.cta_text,
                "cta_url": a.cta_url,
                "badge_text": a.badge_text,
                "bg_color": a.bg_color,
                "target_scope": a.target_scope,
                "impressions": a.impressions,
                "clicks": a.clicks,
                "is_active": a.is_active,
                "created_at": a.created_at.isoformat(),
            }
            for a in rows
        ]
    }


@router.post("/api/v1/admin/ads")
def admin_create_ad(payload: CreateAdPayload, admin: User = Depends(require_admin), db: Session = Depends(get_db)):
    ad = Ad(
        title=sanitize_text(payload.title, 120),
        body=sanitize_text(payload.body, 400),
        cta_text=sanitize_text(payload.cta_text, 60),
        cta_url=sanitize_text(payload.cta_url, 400),
        badge_text=sanitize_text(payload.badge_text, 32),
        bg_color=sanitize_text(payload.bg_color, 32),
        target_scope=payload.target_scope,
        created_by=admin.id,
    )
    db.add(ad)
    db.commit()
    db.refresh(ad)
    return {"ok": True, "id": ad.id}


@router.post("/api/v1/admin/ads/{ad_id}/toggle")
def admin_toggle_ad(ad_id: int, admin: User = Depends(require_admin), db: Session = Depends(get_db)):
    ad = db.query(Ad).filter(Ad.id == ad_id).first()
    if not ad:
        raise HTTPException(status_code=404, detail="تبلیغ پیدا نشد.")
    ad.is_active = not ad.is_active
    db.commit()
    return {"ok": True, "is_active": ad.is_active}


@router.delete("/api/v1/admin/ads/{ad_id}")
def admin_delete_ad(ad_id: int, admin: User = Depends(require_admin), db: Session = Depends(get_db)):
    ad = db.query(Ad).filter(Ad.id == ad_id).first()
    if not ad:
        raise HTTPException(status_code=404, detail="تبلیغ پیدا نشد.")
    db.delete(ad)
    db.commit()
    return {"ok": True}


@router.get("/api/v1/admin/settings")
def admin_get_settings(admin: User = Depends(require_admin), db: Session = Depends(get_db)):
    rows = db.query(SystemSetting).all()
    out = {}
    for r in rows:
        out[r.key] = "••••••••" if (r.is_secret and r.value) else r.value
    return {"settings": out}


@router.put("/api/v1/admin/settings")
def admin_update_settings(
    payload: SettingsUpdatePayload,
    request: Request,
    admin: User = Depends(require_admin),
    db: Session = Depends(get_db),
):
    def _set(key: str, value: str, is_secret: bool = False):
        rec = db.query(SystemSetting).filter(SystemSetting.key == key).first()
        stored = encrypt_value(value) if is_secret else value
        if rec:
            rec.value = stored
            rec.is_secret = is_secret
            rec.updated_at = utcnow()
        else:
            db.add(SystemSetting(key=key, value=stored, is_secret=is_secret))

    if payload.site_name is not None:
        _set("site_name", sanitize_text(payload.site_name, 80))
    if payload.site_domain is not None:
        _set("site_domain", sanitize_text(payload.site_domain, 120))
    if payload.sms_ir_api_key:
        _set("sms_ir_api_key", payload.sms_ir_api_key.strip(), is_secret=True)
    if payload.sms_ir_template_id is not None:
        _set("sms_ir_template_id", payload.sms_ir_template_id.strip())
    if payload.sms_ir_param_name is not None:
        _set("sms_ir_param_name", sanitize_text(payload.sms_ir_param_name, 32) or "CODE")
    if payload.sms_ir_line_number is not None:
        _set("sms_ir_line_number", sanitize_text(payload.sms_ir_line_number, 32))
    if payload.demo_otp_mode is not None:
        _set("demo_otp_mode", "true" if payload.demo_otp_mode else "false")
    if payload.registration_open is not None:
        _set("registration_open", "true" if payload.registration_open else "false")
    if payload.ads_enabled is not None:
        _set("ads_enabled", "true" if payload.ads_enabled else "false")
    if payload.max_upload_mb is not None:
        _set("max_upload_mb", str(max(1, min(payload.max_upload_mb, 200))))

    db.commit()
    log_audit(db, admin.id, "admin_settings_updated", "", get_client_ip(request))
    return {"ok": True}


@router.get("/api/v1/admin/features")
def admin_list_features(admin: User = Depends(require_admin), db: Session = Depends(get_db)):
    rows = db.query(FeatureFlag).order_by(FeatureFlag.sort_order.asc()).all()
    return {
        "total": len(rows),
        "enabled": sum(1 for r in rows if r.is_enabled),
        "features": [
            {
                "key": r.key,
                "category": r.category,
                "title_fa": r.title_fa,
                "title_en": r.title_en,
                "is_enabled": r.is_enabled,
                "is_core": r.is_core,
            }
            for r in rows
        ],
    }


@router.patch("/api/v1/admin/features/{key}")
def admin_toggle_feature(
    key: str,
    payload: ToggleFlagPayload,
    admin: User = Depends(require_admin),
    db: Session = Depends(get_db),
):
    ff = db.query(FeatureFlag).filter(FeatureFlag.key == key).first()
    if not ff:
        raise HTTPException(status_code=404, detail="قابلیت پیدا نشد.")
    ff.is_enabled = payload.is_enabled
    db.commit()
    return {"ok": True, "key": ff.key, "is_enabled": ff.is_enabled}


@router.get("/api/v1/admin/audit-logs")
def admin_audit_logs(admin: User = Depends(require_admin), db: Session = Depends(get_db)):
    rows = db.query(AuditLog).order_by(desc(AuditLog.id)).limit(100).all()
    return {
        "logs": [
            {
                "id": l.id,
                "actor_id": l.actor_id,
                "action": l.action,
                "target": l.target,
                "ip_address": l.ip_address,
                "hash_prefix": (l.entry_hash or "")[:12],
                "created_at": l.created_at.isoformat(),
            }
            for l in rows
        ]
    }


@router.post("/api/v1/admin/broadcast")
async def admin_broadcast(
    payload: BroadcastPayload,
    request: Request,
    admin: User = Depends(require_admin),
    db: Session = Depends(get_db),
):
    chan = db.query(Chat).filter(Chat.username == "zirra").first()
    if chan:
        msg = Message(chat_id=chan.id, sender_id=admin.id, type="text", text=sanitize_text(payload.text, 2000))
        db.add(msg)
        chan.updated_at = utcnow()
        db.commit()
    await hub.broadcast("system.announcement", {"text": sanitize_text(payload.text, 2000)})
    log_audit(db, admin.id, "admin_broadcast", "", get_client_ip(request))
    return {"ok": True}


class TicketCreatePayload(BaseModel):
    subject: str = Field(..., min_length=2, max_length=140)
    message: str = Field(..., min_length=3, max_length=2000)


class TicketReplyPayload(BaseModel):
    admin_reply: str = Field("", max_length=2000)
    status: str = Field("replied", pattern="^(open|replied|closed)$")


@router.post("/api/v1/support/tickets")
def create_support_ticket(
    payload: TicketCreatePayload,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    t = SupportTicket(
        user_id=user.id,
        subject=sanitize_text(payload.subject, 140),
        message=sanitize_text(payload.message, 2000),
        status="open",
    )
    db.add(t)
    db.commit()
    db.refresh(t)
    return {"ok": True, "id": t.id}


@router.get("/api/v1/support/tickets")
def my_support_tickets(user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    rows = db.query(SupportTicket).filter(SupportTicket.user_id == user.id).order_by(desc(SupportTicket.id)).limit(50).all()
    return {
        "tickets": [
            {
                "id": t.id,
                "subject": t.subject,
                "message": t.message,
                "status": t.status,
                "admin_reply": t.admin_reply,
                "created_at": t.created_at.isoformat() if t.created_at else None,
            }
            for t in rows
        ]
    }


@router.get("/api/v1/admin/tickets")
def admin_list_tickets(admin: User = Depends(require_admin), db: Session = Depends(get_db)):
    rows = db.query(SupportTicket).order_by(desc(SupportTicket.id)).limit(100).all()
    return {
        "tickets": [
            {
                "id": t.id,
                "user_id": t.user_id,
                "subject": t.subject,
                "message": t.message,
                "status": t.status,
                "admin_reply": t.admin_reply,
                "created_at": t.created_at.isoformat() if t.created_at else None,
            }
            for t in rows
        ]
    }


@router.patch("/api/v1/admin/tickets/{ticket_id}")
def admin_reply_ticket(
    ticket_id: int,
    payload: TicketReplyPayload,
    admin: User = Depends(require_admin),
    db: Session = Depends(get_db),
):
    t = db.query(SupportTicket).filter(SupportTicket.id == ticket_id).first()
    if not t:
        raise HTTPException(status_code=404, detail="تیکت پیدا نشد.")
    t.admin_reply = sanitize_text(payload.admin_reply, 2000)
    t.status = payload.status
    t.updated_at = utcnow()
    db.commit()
    return {"ok": True}


@router.get("/api/v1/admin/plans")
def admin_list_plans(admin: User = Depends(require_admin), db: Session = Depends(get_db)):
    premium_count = db.query(User).filter(User.is_premium.is_(True)).count()
    total_users = db.query(User).count()
    return {
        "plans": [
            {"id": "free", "title": "رایگان", "max_upload_mb": 50, "max_folders": 10, "max_bots": 5, "users": max(0, total_users - premium_count)},
            {"id": "premium", "title": "پریمیوم", "max_upload_mb": 500, "max_folders": 50, "max_bots": 50, "users": premium_count},
        ]
    }


@router.post("/api/v1/admin/users/{user_id}/premium")
def admin_toggle_premium(user_id: int, admin: User = Depends(require_admin), db: Session = Depends(get_db)):
    u = db.query(User).filter(User.id == user_id).first()
    if not u:
        raise HTTPException(status_code=404, detail="کاربر پیدا نشد.")
    u.is_premium = not bool(getattr(u, "is_premium", False))
    db.commit()
    return {"ok": True, "is_premium": u.is_premium}


@router.get("/api/v1/admin/backup")
def admin_export_backup(admin: User = Depends(require_admin), db: Session = Depends(get_db)):
    """Safe JSON snapshot excluding all secrets and password hashes."""
    return {
        "exported_at": utcnow().isoformat(),
        "version": "12",
        "counts": {
            "users": db.query(User).count(),
            "chats": db.query(Chat).count(),
            "messages": db.query(Message).count(),
            "bots": db.query(Bot).count(),
            "features": db.query(FeatureFlag).count(),
            "reports": db.query(Report).count(),
            "tickets": db.query(SupportTicket).count(),
        },
        "features": [{"key": f.key, "category": f.category, "is_enabled": f.is_enabled} for f in db.query(FeatureFlag).all()],
        "public_settings": {s.key: s.value for s in db.query(SystemSetting).filter(SystemSetting.is_secret.is_(False)).all()},
    }
