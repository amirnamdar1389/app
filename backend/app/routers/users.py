import re
import secrets
from pathlib import Path
from typing import Optional

from fastapi import APIRouter, Depends, File, HTTPException, Query, UploadFile
from pydantic import BaseModel
from sqlalchemy import or_
from sqlalchemy.orm import Session

from ..config import UPLOAD_DIR
from ..database import get_db
from ..models import Contact, Report, User
from ..security import get_current_user, sanitize_text, verify_upload_magic_bytes
from ..serializers import serialize_user

router = APIRouter(prefix="/api/v1/users", tags=["users"])


class UpdateProfilePayload(BaseModel):
    first_name: Optional[str] = None
    last_name: Optional[str] = None
    username: Optional[str] = None
    bio: Optional[str] = None
    email: Optional[str] = None
    dnd_start: Optional[str] = None
    dnd_end: Optional[str] = None
    language: Optional[str] = None
    theme: Optional[str] = None
    accent_color: Optional[str] = None
    notifications_enabled: Optional[bool] = None
    auto_download_media: Optional[bool] = None
    privacy_phone: Optional[str] = None
    privacy_last_seen: Optional[str] = None
    privacy_calls: Optional[str] = None
    privacy_forwards: Optional[str] = None
    privacy_stories: Optional[str] = None


class ContactAddPayload(BaseModel):
    user_id: Optional[int] = None
    phone: Optional[str] = None
    username: Optional[str] = None
    alias: Optional[str] = None


class ReportPayload(BaseModel):
    target_type: str  # user, chat, message, story, bot
    target_id: int
    reason: str
    details: Optional[str] = ""


@router.get("/search")
def search_users(
    q: str = Query("", max_length=80),
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    term = q.strip().lstrip("@")
    query = db.query(User).filter(User.is_banned.is_(False))
    if term:
        like = f"%{term}%"
        if term.isdigit():
            query = query.filter(or_(User.id == int(term), User.username.ilike(like), User.first_name.ilike(like)))
        else:
            query = query.filter(
                or_(
                    User.username.ilike(like),
                    User.first_name.ilike(like),
                    User.last_name.ilike(like),
                )
            )
    rows = query.order_by(User.is_verified.desc(), User.is_online.desc()).limit(30).all()
    return {"users": [serialize_user(r, viewer=user) for r in rows]}


@router.get("/contacts")
def list_contacts(user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    rows = db.query(Contact).filter(Contact.owner_id == user.id).all()
    results = []
    for c in rows:
        u = db.query(User).filter(User.id == c.contact_user_id).first()
        if u:
            data = serialize_user(u, viewer=user)
            data["alias"] = c.alias
            data["is_blocked"] = c.is_blocked
            results.append(data)
    return {"contacts": results}


@router.post("/contacts")
def add_contact(payload: ContactAddPayload, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    target = None
    if payload.user_id:
        target = db.query(User).filter(User.id == payload.user_id).first()
    elif payload.username:
        uname = payload.username.strip().lstrip("@").lower()
        target = db.query(User).filter(User.username.ilike(uname)).first()
    elif payload.phone:
        digits = re.sub(r"\D", "", payload.phone)
        if digits.startswith("09"):
            digits = "98" + digits[1:]
        elif digits.startswith("9") and len(digits) == 10:
            digits = "98" + digits
        norm = f"+{digits}" if digits else payload.phone.strip()
        target = db.query(User).filter(or_(User.phone == norm, User.phone == payload.phone.strip())).first()
    if not target:
        raise HTTPException(status_code=404, detail="کاربر با این مشخصات پیدا نشد.")
    if target.id == user.id:
        raise HTTPException(status_code=400, detail="نمی‌توانید خودتان را به مخاطبین اضافه کنید.")
    existing = (
        db.query(Contact)
        .filter(Contact.owner_id == user.id, Contact.contact_user_id == target.id)
        .first()
    )
    if existing:
        existing.alias = sanitize_text(payload.alias or "", 80) or existing.alias
    else:
        db.add(Contact(owner_id=user.id, contact_user_id=target.id, alias=sanitize_text(payload.alias or "", 80) or None))
    db.commit()
    data = serialize_user(target, viewer=user)
    data["alias"] = sanitize_text(payload.alias or "", 80) or (existing.alias if existing else None)
    data["is_blocked"] = bool(existing and existing.is_blocked)
    return {"ok": True, "contact": data}


@router.delete("/contacts/{target_id}")
def remove_contact(target_id: int, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    c = db.query(Contact).filter(Contact.owner_id == user.id, Contact.contact_user_id == target_id).first()
    if c:
        db.delete(c)
        db.commit()
    return {"ok": True}


@router.get("/suggestions")
def suggested_contacts(user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    existing_ids = {r.contact_user_id for r in db.query(Contact.contact_user_id).filter(Contact.owner_id == user.id).all()}
    existing_ids.add(user.id)
    rows = (
        db.query(User)
        .filter(User.is_banned.is_(False), User.is_bot.is_(False), ~User.id.in_(existing_ids))
        .order_by(User.is_verified.desc(), User.is_online.desc())
        .limit(12)
        .all()
    )
    return {"users": [serialize_user(r, viewer=user) for r in rows]}


@router.post("/contacts/{target_id}/block")
def toggle_block_user(target_id: int, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    c = db.query(Contact).filter(Contact.owner_id == user.id, Contact.contact_user_id == target_id).first()
    if not c:
        c = Contact(owner_id=user.id, contact_user_id=target_id, is_blocked=True)
        db.add(c)
    else:
        c.is_blocked = not c.is_blocked
    db.commit()
    return {"ok": True, "is_blocked": c.is_blocked}


@router.put("/me")
def update_my_profile(payload: UpdateProfilePayload, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    if payload.first_name is not None:
        user.first_name = sanitize_text(payload.first_name, 60) or user.first_name
    if payload.last_name is not None:
        user.last_name = sanitize_text(payload.last_name, 60)
    if payload.bio is not None:
        user.bio = sanitize_text(payload.bio, 260)
    if payload.username is not None:
        uname = payload.username.strip().lstrip("@").lower()
        if uname:
            if not re.match(r"^[a-z0-9_]{4,32}$", uname):
                raise HTTPException(
                    status_code=400,
                    detail="نام کاربری باید ۴ تا ۳۲ کاراکتر انگلیسی، عدد یا زیرخط باشد.",
                )
            taken = db.query(User).filter(User.username == uname, User.id != user.id).first()
            if taken:
                raise HTTPException(status_code=409, detail="این نام کاربری قبلاً ثبت شده است.")
            user.username = uname
        else:
            user.username = None

    valid_privacy = {"everybody", "contacts", "nobody"}
    if payload.privacy_phone in valid_privacy:
        user.privacy_phone = payload.privacy_phone
    if payload.privacy_last_seen in valid_privacy:
        user.privacy_last_seen = payload.privacy_last_seen
    if payload.privacy_calls in valid_privacy:
        user.privacy_calls = payload.privacy_calls
    if payload.privacy_forwards in valid_privacy:
        user.privacy_forwards = payload.privacy_forwards
    if payload.privacy_stories in valid_privacy:
        user.privacy_stories = payload.privacy_stories

    if payload.language in ("fa", "en", "ar", "tr", "ru"):
        user.language = payload.language
    if payload.theme in ("light", "dark", "mono-light", "mono-dark"):
        user.theme = payload.theme
    if payload.accent_color in ("mono", "ocean", "emerald", "violet", "rose", "amber"):
        user.accent_color = payload.accent_color
    if payload.notifications_enabled is not None:
        user.notifications_enabled = payload.notifications_enabled
    if payload.auto_download_media is not None:
        user.auto_download_media = payload.auto_download_media
    if payload.dnd_start is not None:
        user.dnd_start = sanitize_text(payload.dnd_start, 8)
    if payload.dnd_end is not None:
        user.dnd_end = sanitize_text(payload.dnd_end, 8)
    if payload.email is not None:
        em = payload.email.strip().lower()
        if em:
            if not re.match(r"^[^@\s]+@[^@\s]+\.[^@\s]+$", em):
                raise HTTPException(status_code=400, detail="فرمت ایمیل معتبر نیست.")
            taken = db.query(User).filter(User.email == em, User.id != user.id).first()
            if taken:
                raise HTTPException(status_code=409, detail="این ایمیل قبلاً ثبت شده است.")
            user.email = em
        else:
            user.email = None

    db.commit()
    db.refresh(user)
    return {"user": serialize_user(user, viewer=user, include_private=True)}


@router.post("/me/avatar")
async def upload_avatar(
    file: UploadFile = File(...),
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    ext = Path(file.filename or "").suffix.lower()
    if ext not in (".png", ".jpg", ".jpeg", ".webp"):
        raise HTTPException(status_code=400, detail="فقط فرمت‌های PNG، JPG و WebP مجاز است.")
    content = await file.read()
    if len(content) > 5 * 1024 * 1024:
        raise HTTPException(status_code=400, detail="حجم عکس پروفایل نباید بیشتر از ۵ مگابایت باشد.")
    if not verify_upload_magic_bytes(ext, content):
        raise HTTPException(status_code=400, detail="محتوای فایل تصویر معتبر نیست.")
    fname = f"avatar_{user.id}_{secrets.token_hex(6)}{ext}"
    (UPLOAD_DIR / fname).write_bytes(content)
    user.avatar_url = f"/uploads/{fname}"
    db.commit()
    return {"ok": True, "avatar_url": user.avatar_url}


@router.post("/report")
def submit_report(payload: ReportPayload, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    if payload.target_type not in ("user", "chat", "message", "story", "bot"):
        raise HTTPException(status_code=400, detail="نوع گزارش نامعتبر است.")
    r = Report(
        reporter_id=user.id,
        target_type=payload.target_type,
        target_id=payload.target_id,
        reason=sanitize_text(payload.reason, 100),
        details=sanitize_text(payload.details or "", 450),
    )
    db.add(r)
    db.commit()
    return {"ok": True, "report_id": r.id}


@router.get("/{identifier}")
def get_user_profile(
    identifier: str,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    if identifier == "me":
        target = user
    elif identifier.isdigit():
        target = db.query(User).filter(User.id == int(identifier)).first()
    else:
        uname = identifier.lstrip("@").lower()
        target = db.query(User).filter(User.username.ilike(uname)).first()
    if not target:
        raise HTTPException(status_code=404, detail="کاربر پیدا نشد.")
    contact = (
        db.query(Contact)
        .filter(Contact.owner_id == user.id, Contact.contact_user_id == target.id)
        .first()
    )
    data = serialize_user(target, viewer=user, include_private=(target.id == user.id))
    data["is_blocked"] = bool(contact and contact.is_blocked)
    data["is_contact"] = contact is not None
    return {"user": data}
