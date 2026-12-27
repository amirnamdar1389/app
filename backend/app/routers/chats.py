import re
import secrets
from typing import List, Optional

from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel, Field
from sqlalchemy import desc, or_
from sqlalchemy.orm import Session

from datetime import timedelta
from ..database import get_db
from ..models import Chat, ChatFolder, ChatMember, JoinRequest, Message, User, utcnow
from ..security import get_current_user, sanitize_text
from ..serializers import serialize_chat, serialize_message, serialize_user

router = APIRouter(prefix="/api/v1/chats", tags=["chats"])

COLORS = ["#0284c7", "#2563eb", "#06b6d4", "#10b981", "#8b5cf6", "#ec4899", "#f97316"]


class CreateChatPayload(BaseModel):
    type: str = Field("private", pattern="^(private|secret|group|channel)$")
    title: Optional[str] = ""
    username: Optional[str] = None
    description: Optional[str] = ""
    peer_user_id: Optional[int] = None
    member_ids: List[int] = []
    is_public: bool = False


class UpdateChatMemberPrefs(BaseModel):
    is_pinned: Optional[bool] = None
    is_muted: Optional[bool] = None
    is_archived: Optional[bool] = None
    folder: Optional[str] = None


class StartVoiceBannerPayload(BaseModel):
    title: Optional[str] = "گفتگوی صوتی زنده"


class AutoDeletePayload(BaseModel):
    seconds: int = Field(0, ge=0, le=2592000)


class CreateFolderPayload(BaseModel):
    name: str = Field(..., min_length=1, max_length=32)


@router.get("/news/feed")
def get_news_feed(
    scope: str = Query("for_you"),
    q: str = Query("", max_length=100),
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """Return latest editorial posts from public & subscribed channels (for News tab)."""
    my_channel_ids = {
        row.chat_id
        for row in db.query(ChatMember.chat_id).filter(ChatMember.user_id == user.id).all()
    }
    ch_query = db.query(Chat).filter(Chat.type == "channel")
    if scope == "subscribed":
        if not my_channel_ids:
            return {"posts": []}
        ch_query = ch_query.filter(Chat.id.in_(list(my_channel_ids)))
    else:
        if my_channel_ids:
            ch_query = ch_query.filter((Chat.is_public.is_(True)) | (Chat.id.in_(list(my_channel_ids))))
        else:
            ch_query = ch_query.filter(Chat.is_public.is_(True))
    channels = ch_query.limit(40).all()
    if not channels:
        return {"posts": []}

    ch_map = {c.id: c for c in channels}
    msg_q = db.query(Message).filter(
        Message.chat_id.in_(list(ch_map.keys())),
        Message.is_deleted.is_(False),
        Message.type != "system",
    )
    if q.strip():
        msg_q = msg_q.filter(Message.text.ilike(f"%{q.strip()}%"))
    rows = msg_q.order_by(desc(Message.id)).limit(40).all()

    posts = []
    for m in rows:
        ch = ch_map.get(m.chat_id)
        if not ch:
            continue
        posts.append(
            {
                "id": m.id,
                "chat_id": ch.id,
                "channel_title": ch.title,
                "channel_username": ch.username,
                "channel_avatar_color": ch.avatar_color,
                "channel_avatar_url": ch.avatar_url,
                "channel_verified": bool(ch.is_verified),
                "is_subscribed": ch.id in my_channel_ids,
                "type": m.type,
                "text": m.text or "",
                "media_url": m.media_url,
                "media_mime": m.media_mime,
                "views_count": m.views_count or 1,
                "created_at": m.created_at.isoformat() if m.created_at else None,
            }
        )
    return {"posts": posts}


@router.get("/folders")
def list_custom_folders(user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    rows = db.query(ChatFolder).filter(ChatFolder.user_id == user.id).order_by(ChatFolder.sort_order.asc()).all()
    return {"folders": [{"id": f.id, "name": f.name, "slug": f.slug} for f in rows]}


@router.post("/folders")
def create_custom_folder(payload: CreateFolderPayload, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    name = sanitize_text(payload.name, 32)
    slug = f"c_{secrets.token_hex(3)}"
    f = ChatFolder(user_id=user.id, name=name, slug=slug)
    db.add(f)
    db.commit()
    db.refresh(f)
    return {"folder": {"id": f.id, "name": f.name, "slug": f.slug}}


@router.delete("/folders/{folder_id}")
def delete_custom_folder(folder_id: int, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    f = db.query(ChatFolder).filter(ChatFolder.id == folder_id, ChatFolder.user_id == user.id).first()
    if not f:
        raise HTTPException(status_code=404, detail="پوشه پیدا نشد.")
    db.delete(f)
    db.commit()
    return {"ok": True}


@router.patch("/{chat_id}/auto-delete")
def set_auto_delete(chat_id: int, payload: AutoDeletePayload, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    chat = db.query(Chat).filter(Chat.id == chat_id).first()
    mem = db.query(ChatMember).filter(ChatMember.chat_id == chat_id, ChatMember.user_id == user.id).first()
    if not chat or not mem:
        raise HTTPException(status_code=404, detail="گفتگو پیدا نشد.")
    chat.auto_delete_sec = payload.seconds
    db.commit()
    return {"ok": True, "auto_delete_sec": chat.auto_delete_sec}


@router.get("")
def list_chats(
    folder: str = Query("all"),
    q: str = Query("", max_length=80),
    include_archived: bool = Query(False),
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    memberships = (
        db.query(ChatMember, Chat)
        .join(Chat, Chat.id == ChatMember.chat_id)
        .filter(ChatMember.user_id == user.id)
        .order_by(desc(ChatMember.is_pinned), desc(Chat.updated_at))
        .all()
    )
    items = []
    term = q.strip().lower()
    for mem, chat in memberships:
        if not include_archived and mem.is_archived and folder != "archived":
            continue
        if folder == "archived" and not mem.is_archived:
            continue
        if folder == "unread" and mem.unread_count <= 0:
            continue
        if folder == "personal" and chat.type not in ("private", "secret", "saved"):
            continue
        if folder == "groups" and chat.type != "group":
            continue
        if folder == "channels" and chat.type != "channel":
            continue
        if folder == "bots" and chat.type != "bot":
            continue
        serialized = serialize_chat(db, chat, user, mem)
        if term:
            hay = f"{serialized['title']} {serialized.get('username') or ''} {(serialized.get('last_message') or {}).get('text') or ''}".lower()
            if term not in hay:
                continue
        items.append(serialized)
    return {"chats": items}


@router.get("/discover")
def discover_public_chats(
    q: str = Query("", max_length=80),
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    query = db.query(Chat).filter(Chat.is_public.is_(True))
    if q.strip():
        like = f"%{q.strip().lstrip('@')}%"
        query = query.filter(or_(Chat.title.ilike(like), Chat.username.ilike(like)))
    rows = query.order_by(desc(Chat.members_count)).limit(20).all()
    return {"chats": [serialize_chat(db, c, user) for c in rows]}


@router.post("")
def create_chat(payload: CreateChatPayload, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    if payload.type in ("private", "secret"):
        if not payload.peer_user_id:
            raise HTTPException(status_code=400, detail="شناسه کاربر مقصد الزامی است.")
        peer = db.query(User).filter(User.id == payload.peer_user_id).first()
        if not peer:
            raise HTTPException(status_code=404, detail="کاربر مقصد پیدا نشد.")
        if peer.id == user.id and payload.type == "private":
            existing_saved = (
                db.query(Chat)
                .join(ChatMember, ChatMember.chat_id == Chat.id)
                .filter(Chat.type == "saved", ChatMember.user_id == user.id)
                .first()
            )
            if existing_saved:
                return {"chat": serialize_chat(db, existing_saved, user)}

        # Deduplicate private/bot chat
        if payload.type == "private":
            my_chats = (
                db.query(Chat.id)
                .join(ChatMember, ChatMember.chat_id == Chat.id)
                .filter(ChatMember.user_id == user.id, Chat.type.in_(["private", "bot"]))
                .all()
            )
            my_chat_ids = [r[0] for r in my_chats]
            if my_chat_ids:
                shared = (
                    db.query(Chat)
                    .join(ChatMember, ChatMember.chat_id == Chat.id)
                    .filter(Chat.id.in_(my_chat_ids), ChatMember.user_id == peer.id)
                    .first()
                )
                if shared:
                    return {"chat": serialize_chat(db, shared, user)}

        chat_type = "bot" if (peer.is_bot and payload.type == "private") else payload.type
        chat = Chat(
            type=chat_type,
            title=f"{peer.first_name} {peer.last_name}".strip() or peer.username or "گفتگو",
            avatar_color=peer.avatar_color,
            owner_id=user.id,
            members_count=2,
            updated_at=utcnow(),
        )
        db.add(chat)
        db.flush()
        db.add(ChatMember(chat_id=chat.id, user_id=user.id, role="owner", folder="bots" if chat_type == "bot" else "personal"))
        if peer.id != user.id:
            db.add(ChatMember(chat_id=chat.id, user_id=peer.id, role="member", folder="personal"))
        if chat_type == "secret":
            db.add(
                Message(
                    chat_id=chat.id,
                    sender_id=user.id,
                    type="system",
                    text="گفتگوی محرمانه با لایه رمزنگاری ZirraShield v1 ایجاد شد 🔒",
                )
            )
        db.commit()
        db.refresh(chat)
        return {"chat": serialize_chat(db, chat, user)}

    # Group or Channel
    title = sanitize_text(payload.title or "", 100)
    if not title:
        raise HTTPException(status_code=400, detail="نام گروه یا کانال الزامی است.")
    uname = None
    if payload.username:
        uname = payload.username.strip().lstrip("@").lower()
        if uname:
            if not re.match(r"^[a-z0-9_]{4,32}$", uname):
                raise HTTPException(status_code=400, detail="نام کاربری باید انگلیسی و بین ۴ تا ۳۲ کاراکتر باشد.")
            if db.query(Chat).filter(Chat.username == uname).first():
                raise HTTPException(status_code=409, detail="این نام کاربری قبلاً استفاده شده است.")

    chat = Chat(
        type=payload.type,
        title=title,
        username=uname or None,
        description=sanitize_text(payload.description or "", 400),
        avatar_color=secrets.choice(COLORS),
        is_public=payload.is_public or bool(uname),
        owner_id=user.id,
        members_count=1,
        invite_link=f"/join/{uname or secrets.token_urlsafe(8)}",
        updated_at=utcnow(),
    )
    db.add(chat)
    db.flush()
    folder = "groups" if payload.type == "group" else "channels"
    db.add(ChatMember(chat_id=chat.id, user_id=user.id, role="owner", folder=folder))
    count = 1
    for mid in set(payload.member_ids):
        if mid == user.id:
            continue
        if db.query(User).filter(User.id == mid).first():
            db.add(ChatMember(chat_id=chat.id, user_id=mid, role="member", folder=folder))
            count += 1
    chat.members_count = count
    db.add(
        Message(
            chat_id=chat.id,
            sender_id=user.id,
            type="system",
            text=f"{'گروه' if payload.type == 'group' else 'کانال'} «{title}» ساخته شد ✨",
        )
    )
    db.commit()
    db.refresh(chat)
    return {"chat": serialize_chat(db, chat, user)}


@router.get("/{chat_id}")
def get_chat_detail(chat_id: int, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    chat = db.query(Chat).filter(Chat.id == chat_id).first()
    if not chat:
        raise HTTPException(status_code=404, detail="چت پیدا نشد.")
    mem = db.query(ChatMember).filter(ChatMember.chat_id == chat_id, ChatMember.user_id == user.id).first()
    if not mem and not chat.is_public and not user.is_admin:
        raise HTTPException(status_code=403, detail="دسترسی به این گفتگو ندارید.")

    members_rows = (
        db.query(ChatMember, User)
        .join(User, User.id == ChatMember.user_id)
        .filter(ChatMember.chat_id == chat_id)
        .limit(50)
        .all()
    )
    media_msgs = (
        db.query(Message)
        .filter(Message.chat_id == chat_id, Message.is_deleted.is_(False), Message.type.in_(["image", "video", "file", "voice"]))
        .order_by(desc(Message.id))
        .limit(40)
        .all()
    )
    return {
        "chat": serialize_chat(db, chat, user, mem),
        "members": [
            {**serialize_user(u, viewer=user), "member_role": m.role}
            for m, u in members_rows
        ],
        "shared_media": [serialize_message(db, m, user.id) for m in media_msgs],
    }


@router.post("/{chat_id}/join")
def join_public_chat(chat_id: int, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    chat = db.query(Chat).filter(Chat.id == chat_id).first()
    if not chat or not chat.is_public:
        raise HTTPException(status_code=404, detail="گفتگوی عمومی پیدا نشد.")
    mem = db.query(ChatMember).filter(ChatMember.chat_id == chat_id, ChatMember.user_id == user.id).first()
    if not mem:
        db.add(ChatMember(chat_id=chat_id, user_id=user.id, role="member", folder="channels" if chat.type == "channel" else "groups"))
        chat.members_count = (chat.members_count or 1) + 1
        db.commit()
    return {"ok": True, "chat": serialize_chat(db, chat, user)}


@router.post("/{chat_id}/leave")
def leave_chat(chat_id: int, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    mem = db.query(ChatMember).filter(ChatMember.chat_id == chat_id, ChatMember.user_id == user.id).first()
    if not mem:
        raise HTTPException(status_code=404, detail="عضو این چت نیستید.")
    chat = db.query(Chat).filter(Chat.id == chat_id).first()
    db.delete(mem)
    if chat and chat.members_count and chat.members_count > 1:
        chat.members_count -= 1
    db.commit()
    return {"ok": True}


@router.patch("/{chat_id}/prefs")
def update_prefs(
    chat_id: int,
    payload: UpdateChatMemberPrefs,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    mem = db.query(ChatMember).filter(ChatMember.chat_id == chat_id, ChatMember.user_id == user.id).first()
    if not mem:
        raise HTTPException(status_code=404, detail="چت پیدا نشد.")
    if payload.is_pinned is not None:
        mem.is_pinned = payload.is_pinned
    if payload.is_muted is not None:
        mem.is_muted = payload.is_muted
    if payload.is_archived is not None:
        mem.is_archived = payload.is_archived
    if payload.folder is not None:
        mem.folder = sanitize_text(payload.folder, 32)
    db.commit()
    return {"ok": True}


@router.post("/{chat_id}/read")
def mark_chat_read(chat_id: int, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    mem = db.query(ChatMember).filter(ChatMember.chat_id == chat_id, ChatMember.user_id == user.id).first()
    if not mem:
        return {"ok": False}
    last_msg = db.query(Message).filter(Message.chat_id == chat_id).order_by(desc(Message.id)).first()
    mem.unread_count = 0
    if last_msg:
        mem.last_read_message_id = last_msg.id
    db.commit()
    return {"ok": True}


@router.post("/mark-all-read")
def mark_all_chats_read(user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    memberships = db.query(ChatMember).filter(ChatMember.user_id == user.id, ChatMember.unread_count > 0).all()
    for mem in memberships:
        last_msg = db.query(Message).filter(Message.chat_id == mem.chat_id).order_by(desc(Message.id)).first()
        mem.unread_count = 0
        if last_msg:
            mem.last_read_message_id = last_msg.id
    db.commit()
    return {"ok": True, "cleared": len(memberships)}


@router.get("/{chat_id}/export")
def export_chat_history(chat_id: int, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    chat = db.query(Chat).filter(Chat.id == chat_id).first()
    if not chat:
        raise HTTPException(status_code=404, detail="چت پیدا نشد.")
    mem = db.query(ChatMember).filter(ChatMember.chat_id == chat_id, ChatMember.user_id == user.id).first()
    if not mem and not chat.is_public and not user.is_admin:
        raise HTTPException(status_code=403, detail="دسترسی ندارید.")
    msgs = (
        db.query(Message)
        .filter(Message.chat_id == chat_id, Message.is_deleted.is_(False))
        .order_by(Message.id.asc())
        .limit(500)
        .all()
    )
    return {
        "chat": {"id": chat.id, "title": chat.title, "type": chat.type, "is_verified": bool(chat.is_verified)},
        "exported_at": utcnow().isoformat(),
        "messages": [
            {
                "id": m.id,
                "sender_id": m.sender_id,
                "type": m.type,
                "text": m.text or "",
                "created_at": m.created_at.isoformat() if m.created_at else None,
            }
            for m in msgs
        ],
    }


@router.post("/{chat_id}/voice-banner")
def toggle_voice_banner(
    chat_id: int,
    payload: StartVoiceBannerPayload,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    chat = db.query(Chat).filter(Chat.id == chat_id).first()
    if not chat:
        raise HTTPException(status_code=404, detail="چت پیدا نشد.")
    if chat.active_call_title:
        chat.active_call_title = None
        chat.active_call_started = None
    else:
        chat.active_call_title = sanitize_text(payload.title or "گفتگوی صوتی زنده", 100)
        chat.active_call_started = utcnow()
    db.commit()
    return {"ok": True, "active_call": chat.active_call_title}


class ChatSettingsPayload(BaseModel):
    title: Optional[str] = None
    description: Optional[str] = None
    rules: Optional[str] = None
    welcome_message: Optional[str] = None
    slow_mode_sec: Optional[int] = None
    max_members: Optional[int] = None
    auto_approve: Optional[bool] = None
    anti_spam_enabled: Optional[bool] = None
    linked_chat_id: Optional[int] = None


class InvitePayload(BaseModel):
    expires_hours: Optional[int] = None


class MemberRolePayload(BaseModel):
    role: str = Field(..., pattern="^(admin|member|restricted|kick)$")


class JoinDecisionPayload(BaseModel):
    action: str = Field(..., pattern="^(approve|reject)$")


def _require_chat_admin(db: Session, chat_id: int, user: User) -> Chat:
    chat = db.query(Chat).filter(Chat.id == chat_id).first()
    if not chat:
        raise HTTPException(status_code=404, detail="چت پیدا نشد.")
    if user.is_admin or chat.owner_id == user.id:
        return chat
    mem = db.query(ChatMember).filter(ChatMember.chat_id == chat_id, ChatMember.user_id == user.id).first()
    if not mem or mem.role not in ("owner", "admin"):
        raise HTTPException(status_code=403, detail="فقط مدیران دسترسی دارند.")
    return chat


@router.patch("/{chat_id}/settings")
def update_chat_settings(
    chat_id: int,
    payload: ChatSettingsPayload,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    chat = _require_chat_admin(db, chat_id, user)
    if payload.title is not None:
        t = sanitize_text(payload.title, 100)
        if t:
            chat.title = t
    if payload.description is not None:
        chat.description = sanitize_text(payload.description, 450)
    if payload.rules is not None:
        chat.rules = sanitize_text(payload.rules, 2000)
    if payload.welcome_message is not None:
        chat.welcome_message = sanitize_text(payload.welcome_message, 500)
    if payload.slow_mode_sec is not None:
        chat.slow_mode_sec = max(0, min(3600, int(payload.slow_mode_sec)))
    if payload.max_members is not None:
        chat.max_members = max(2, min(500000, int(payload.max_members)))
    if payload.auto_approve is not None:
        chat.auto_approve = payload.auto_approve
    if payload.anti_spam_enabled is not None:
        chat.anti_spam_enabled = payload.anti_spam_enabled
    if payload.linked_chat_id is not None:
        chat.linked_chat_id = payload.linked_chat_id or None
    db.commit()
    return {"ok": True, "chat": serialize_chat(db, chat, user)}


@router.post("/{chat_id}/invite")
def generate_chat_invite(
    chat_id: int,
    payload: InvitePayload,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    chat = _require_chat_admin(db, chat_id, user)
    code = f"z-{secrets.token_urlsafe(8)}"
    chat.invite_link = code
    chat.invite_expires_at = (
        utcnow() + timedelta(hours=max(1, min(720, payload.expires_hours)))
        if payload.expires_hours
        else None
    )
    db.commit()
    return {
        "ok": True,
        "invite_code": code,
        "expires_at": chat.invite_expires_at.isoformat() if chat.invite_expires_at else None,
    }


@router.post("/join-by-code/{code}")
def join_by_invite_code(code: str, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    chat = db.query(Chat).filter(Chat.invite_link == code.strip()).first()
    if not chat:
        raise HTTPException(status_code=404, detail="لینک دعوت نامعتبر است.")
    if chat.invite_expires_at:
        exp = chat.invite_expires_at
        if exp.tzinfo is None:
            from datetime import timezone as _tz
            exp = exp.replace(tzinfo=_tz.utc)
        if utcnow() > exp:
            raise HTTPException(status_code=410, detail="لینک دعوت منقضی شده است.")
    existing = db.query(ChatMember).filter(ChatMember.chat_id == chat.id, ChatMember.user_id == user.id).first()
    if existing:
        return {"ok": True, "status": "already_member", "chat_id": chat.id}
    if chat.members_count >= (chat.max_members or 200000):
        raise HTTPException(status_code=400, detail="ظرفیت اعضا تکمیل است.")
    if not chat.auto_approve:
        req = db.query(JoinRequest).filter(JoinRequest.chat_id == chat.id, JoinRequest.user_id == user.id).first()
        if not req:
            db.add(JoinRequest(chat_id=chat.id, user_id=user.id, status="pending"))
            db.commit()
        return {"ok": True, "status": "pending_approval", "chat_id": chat.id}
    db.add(ChatMember(chat_id=chat.id, user_id=user.id, role="member", folder="channels" if chat.type == "channel" else "groups"))
    chat.members_count = (chat.members_count or 0) + 1
    if chat.welcome_message:
        db.add(Message(chat_id=chat.id, sender_id=chat.owner_id, type="system", text=chat.welcome_message))
    db.commit()
    return {"ok": True, "status": "joined", "chat_id": chat.id}


@router.get("/{chat_id}/members")
def list_chat_members(chat_id: int, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    chat = db.query(Chat).filter(Chat.id == chat_id).first()
    if not chat:
        raise HTTPException(status_code=404, detail="چت پیدا نشد.")
    mems = db.query(ChatMember).filter(ChatMember.chat_id == chat_id).order_by(ChatMember.role.asc()).limit(200).all()
    out = []
    for m in mems:
        u = db.query(User).filter(User.id == m.user_id).first()
        if u:
            d = serialize_user(u, viewer=user)
            d["member_role"] = m.role
            out.append(d)
    return {"members": out}


@router.post("/{chat_id}/members/{target_id}/role")
def set_chat_member_role(
    chat_id: int,
    target_id: int,
    payload: MemberRolePayload,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    chat = _require_chat_admin(db, chat_id, user)
    if target_id == chat.owner_id:
        raise HTTPException(status_code=400, detail="نقش سازنده قابل تغییر نیست.")
    mem = db.query(ChatMember).filter(ChatMember.chat_id == chat_id, ChatMember.user_id == target_id).first()
    if not mem:
        raise HTTPException(status_code=404, detail="عضو پیدا نشد.")
    if payload.role == "kick":
        db.delete(mem)
        chat.members_count = max(0, (chat.members_count or 1) - 1)
    else:
        mem.role = payload.role
    db.commit()
    return {"ok": True, "role": payload.role}


@router.get("/{chat_id}/join-requests")
def list_join_requests(chat_id: int, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    _require_chat_admin(db, chat_id, user)
    rows = db.query(JoinRequest).filter(JoinRequest.chat_id == chat_id, JoinRequest.status == "pending").all()
    out = []
    for r in rows:
        u = db.query(User).filter(User.id == r.user_id).first()
        if u:
            out.append({"id": r.id, "user": serialize_user(u, viewer=user), "created_at": r.created_at.isoformat()})
    return {"requests": out}


@router.post("/{chat_id}/join-requests/{req_id}")
def decide_join_request(
    chat_id: int,
    req_id: int,
    payload: JoinDecisionPayload,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    chat = _require_chat_admin(db, chat_id, user)
    req = db.query(JoinRequest).filter(JoinRequest.id == req_id, JoinRequest.chat_id == chat_id).first()
    if not req:
        raise HTTPException(status_code=404, detail="درخواست پیدا نشد.")
    if payload.action == "approve":
        req.status = "approved"
        exists = db.query(ChatMember).filter(ChatMember.chat_id == chat_id, ChatMember.user_id == req.user_id).first()
        if not exists:
            db.add(ChatMember(chat_id=chat_id, user_id=req.user_id, role="member", folder="groups" if chat.type == "group" else "channels"))
            chat.members_count = (chat.members_count or 0) + 1
    else:
        req.status = "rejected"
    db.commit()
    return {"ok": True, "status": req.status}


@router.get("/{chat_id}/stats")
def get_chat_stats(chat_id: int, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    chat = db.query(Chat).filter(Chat.id == chat_id).first()
    if not chat:
        raise HTTPException(status_code=404, detail="چت پیدا نشد.")
    msgs = db.query(Message).filter(Message.chat_id == chat_id, Message.is_deleted.is_(False)).all()
    total_views = sum((m.views_count or 0) for m in msgs)
    media_count = sum(1 for m in msgs if m.type in ("image", "video", "voice", "file"))
    pinned_count = sum(1 for m in msgs if m.is_pinned)
    return {
        "chat_id": chat_id,
        "members_count": chat.members_count or db.query(ChatMember).filter(ChatMember.chat_id == chat_id).count(),
        "messages_count": len(msgs),
        "total_views": total_views,
        "media_count": media_count,
        "pinned_count": pinned_count,
        "rules": getattr(chat, "rules", "") or "",
        "welcome_message": getattr(chat, "welcome_message", "") or "",
        "slow_mode_sec": chat.slow_mode_sec or 0,
        "auto_approve": bool(getattr(chat, "auto_approve", True)),
        "anti_spam_enabled": bool(getattr(chat, "anti_spam_enabled", False)),
        "max_members": getattr(chat, "max_members", 200000) or 200000,
        "invite_code": chat.invite_link,
    }
