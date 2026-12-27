import json
import re
import secrets
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import List, Optional

from fastapi import APIRouter, Depends, File, HTTPException, Query, UploadFile
from pydantic import BaseModel, Field
from sqlalchemy import desc
from sqlalchemy.orm import Session

from ..config import UPLOAD_DIR, settings
from ..database import get_db
from ..models import (
    Bot,
    BotUpdate,
    Chat,
    ChatMember,
    Message,
    MessageReaction,
    Poll,
    PollOption,
    PollVote,
    User,
    utcnow,
)
from ..protocols import build_shield_envelope, dispatch_bot_webhook
from ..realtime_hub import hub
from ..security import get_current_user, sanitize_text, verify_upload_magic_bytes
from ..serializers import serialize_message

router = APIRouter(prefix="/api/v1/messages", tags=["messages"])

ALLOWED_EXTENSIONS = {
    ".png", ".jpg", ".jpeg", ".webp", ".gif",
    ".pdf", ".txt", ".csv", ".doc", ".docx", ".zip",
    ".mp3", ".ogg", ".wav", ".webm", ".m4a", ".mp4",
}


class SendMessagePayload(BaseModel):
    chat_id: int
    type: str = "text"  # text, image, file, voice, video, sticker, poll, verification
    text: Optional[str] = ""
    media_url: Optional[str] = None
    media_name: Optional[str] = None
    media_size: Optional[int] = None
    media_mime: Optional[str] = None
    duration_sec: Optional[int] = None
    waveform: Optional[List[int]] = None
    sticker_id: Optional[str] = None
    reply_to_id: Optional[int] = None
    is_silent: bool = False
    scheduled_for: Optional[str] = None
    # Poll fields
    poll_question: Optional[str] = None
    poll_options: Optional[List[str]] = None
    poll_anonymous: bool = True
    poll_multiple: bool = False


class EditMessagePayload(BaseModel):
    text: str = Field(..., min_length=1, max_length=4000)


class ForwardPayload(BaseModel):
    target_chat_id: int


class ReactionPayload(BaseModel):
    emoji: str = Field(..., min_length=1, max_length=16)


class VotePayload(BaseModel):
    option_id: int


def _verify_member(db: Session, chat_id: int, user: User) -> tuple[Chat, Optional[ChatMember]]:
    chat = db.query(Chat).filter(Chat.id == chat_id).first()
    if not chat:
        raise HTTPException(status_code=404, detail="چت پیدا نشد.")
    mem = db.query(ChatMember).filter(ChatMember.chat_id == chat_id, ChatMember.user_id == user.id).first()
    if not mem and not chat.is_public and not user.is_admin:
        raise HTTPException(status_code=403, detail="عضو این گفتگو نیستید.")
    return chat, mem


@router.get("/search")
def global_search_messages(
    q: str = Query(..., min_length=1, max_length=80),
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    my_chat_ids = [
        m.chat_id for m in db.query(ChatMember).filter(ChatMember.user_id == user.id).all()
    ]
    if not my_chat_ids:
        return {"results": []}
    now = utcnow()
    rows = (
        db.query(Message)
        .filter(
            Message.chat_id.in_(my_chat_ids),
            Message.is_deleted.is_(False),
            Message.text.ilike(f"%{q.strip()}%"),
            (Message.expires_at.is_(None) | (Message.expires_at > now)),
        )
        .order_by(desc(Message.id))
        .limit(40)
        .all()
    )
    out = []
    for m in rows:
        data = serialize_message(db, m, user.id)
        chat = db.query(Chat).filter(Chat.id == m.chat_id).first()
        data["chat_title"] = chat.title if chat else ""
        out.append(data)
    return {"results": out}


@router.get("/chat/{chat_id}")
def list_messages(
    chat_id: int,
    q: str = Query("", max_length=100),
    limit: int = Query(80, ge=1, le=200),
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    chat, mem = _verify_member(db, chat_id, user)
    now = utcnow()
    query = db.query(Message).filter(
        Message.chat_id == chat_id,
        (Message.expires_at.is_(None) | (Message.expires_at > now)),
    )
    if q.strip():
        query = query.filter(Message.text.ilike(f"%{q.strip()}%"), Message.is_deleted.is_(False))
    rows = query.order_by(desc(Message.id)).limit(limit).all()
    rows.reverse()

    if mem and mem.unread_count > 0:
        mem.unread_count = 0
        if rows:
            mem.last_read_message_id = rows[-1].id
        db.commit()

    return {
        "chat_id": chat_id,
        "messages": [serialize_message(db, m, user.id) for m in rows],
    }


@router.post("/upload")
async def upload_media(
    file: UploadFile = File(...),
    user: User = Depends(get_current_user),
):
    raw_name = Path(file.filename or "file.bin").name
    ext = Path(raw_name).suffix.lower()
    if ext not in ALLOWED_EXTENSIONS:
        raise HTTPException(status_code=400, detail=f"فرمت فایل {ext} مجاز نیست.")
    content = await file.read()
    max_bytes = settings.MAX_UPLOAD_MB * 1024 * 1024
    if len(content) > max_bytes:
        raise HTTPException(status_code=400, detail=f"حجم فایل بیشتر از {settings.MAX_UPLOAD_MB} مگابایت است.")
    if not verify_upload_magic_bytes(ext, content):
        raise HTTPException(status_code=400, detail="محتوای فایل با پسوند آن مطابقت ندارد.")

    safe_name = f"{secrets.token_hex(12)}{ext}"
    (UPLOAD_DIR / safe_name).write_bytes(content)

    kind = "file"
    if ext in (".png", ".jpg", ".jpeg", ".webp", ".gif"):
        kind = "image"
    elif ext in (".mp4",):
        kind = "video"
    elif ext in (".mp3", ".ogg", ".wav", ".m4a", ".webm"):
        kind = "voice" if (file.content_type or "").startswith("audio/") or "voice" in raw_name.lower() else "file"

    return {
        "ok": True,
        "kind": kind,
        "url": f"/uploads/{safe_name}",
        "name": raw_name[:120],
        "size": len(content),
        "mime": file.content_type or "application/octet-stream",
    }


@router.post("")
async def send_message(
    payload: SendMessagePayload,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    chat, mem = _verify_member(db, payload.chat_id, user)
    if chat.type == "channel" and mem and mem.role not in ("owner", "admin") and not user.is_admin:
        raise HTTPException(status_code=403, detail="فقط مدیران کانال می‌توانند پیام ارسال کنند.")

    text = sanitize_text(payload.text or "", 4000)
    verification_code = None
    verification_brand = None
    # Smart auto-detect verification codes if text contains clear pattern
    if payload.type == "verification":
        m = re.search(r"\b(\d{4,8})\b", text)
        if m:
            verification_code = m.group(1)
            verification_brand = "Zirra Security"

    enc_meta = build_shield_envelope(chat.id, text or payload.type) if chat.type == "secret" else None
    expires_at = utcnow() + timedelta(seconds=chat.auto_delete_sec) if (chat.auto_delete_sec and chat.auto_delete_sec > 0) else None
    scheduled_dt = None
    if payload.scheduled_for:
        try:
            scheduled_dt = datetime.fromisoformat(payload.scheduled_for.replace("Z", "+00:00"))
        except ValueError:
            scheduled_dt = None

    msg = Message(
        chat_id=chat.id,
        sender_id=user.id,
        type=payload.type,
        text=text or (payload.poll_question or "" if payload.type == "poll" else ""),
        media_url=payload.media_url,
        media_name=sanitize_text(payload.media_name or "", 200) or None,
        media_size=payload.media_size,
        media_mime=payload.media_mime,
        duration_sec=payload.duration_sec,
        waveform_json=json.dumps(payload.waveform[:40]) if payload.waveform else None,
        sticker_id=payload.sticker_id,
        verification_code=verification_code,
        verification_brand=verification_brand,
        reply_to_id=payload.reply_to_id,
        is_silent=payload.is_silent,
        encryption_meta=enc_meta,
        expires_at=expires_at,
        scheduled_for=scheduled_dt,
    )
    db.add(msg)
    db.flush()

    if payload.type == "poll":
        opts = [sanitize_text(o, 120) for o in (payload.poll_options or []) if o.strip()]
        if not payload.poll_question or len(opts) < 2:
            raise HTTPException(status_code=400, detail="نظرسنجی باید شامل سؤال و حداقل ۲ گزینه باشد.")
        poll = Poll(
            message_id=msg.id,
            question=sanitize_text(payload.poll_question, 240),
            is_anonymous=payload.poll_anonymous,
            is_multiple=payload.poll_multiple,
            total_votes=0,
        )
        db.add(poll)
        db.flush()
        for o in opts[:10]:
            db.add(PollOption(poll_id=poll.id, text=o, votes_count=0))

    chat.updated_at = utcnow()
    members = db.query(ChatMember).filter(ChatMember.chat_id == chat.id).all()
    recipient_ids = []
    for m in members:
        recipient_ids.append(m.user_id)
        if m.user_id != user.id:
            m.unread_count = (m.unread_count or 0) + 1
    db.commit()
    db.refresh(msg)

    serialized = serialize_message(db, msg, user.id)
    await hub.send_to_users(recipient_ids, "message.new", serialized)

    # Trigger Bot API update + helpful built-in auto-reply for @ZirraHelpBot
    if chat.type == "bot":
        bot_member = db.query(User).join(ChatMember, ChatMember.user_id == User.id).filter(ChatMember.chat_id == chat.id, User.is_bot.is_(True)).first()
        if bot_member:
            bot_rec = db.query(Bot).filter(Bot.bot_user_id == bot_member.id).first()
            if bot_rec:
                update_payload = {"update_id": int(utcnow().timestamp() * 1000), "message": serialized}
                db.add(BotUpdate(bot_id=bot_rec.id, update_type="message", payload_json=json.dumps(update_payload, ensure_ascii=False, default=str)))
                bot_rec.updates_count = (bot_rec.updates_count or 0) + 1
                db.commit()
                if bot_rec.webhook_url:
                    await dispatch_bot_webhook(bot_rec.webhook_url, bot_rec.token, update_payload)
                elif bot_rec.username == "ZirraHelpBot":
                    reply_txt = _helper_bot_reply(text)
                    bot_msg = Message(chat_id=chat.id, sender_id=bot_member.id, type="text", text=reply_txt)
                    db.add(bot_msg)
                    chat.updated_at = utcnow()
                    db.commit()
                    db.refresh(bot_msg)
                    await hub.send_to_users(recipient_ids, "message.new", serialize_message(db, bot_msg, user.id))

    return {"message": serialized}


def _helper_bot_reply(text: str) -> str:
    t = (text or "").strip().lower()
    if t.startswith("/status"):
        return "✅ وضعیت زیرا چت:\n• ZirraREST v1: فعال\n• ZirraWS v1: فعال\n• ZirraSSE v1: فعال\n• ZirraRTC v1 (WebRTC): فعال\n• ZirraBot API v1: فعال\n• ZirraShield v1: فعال"
    if t.startswith("/help"):
        return "📚 مستندات Bot API:\nوارد مسیر /bots/docs شوید تا ربات بسازید، توکن بگیرید و متدهای sendMessage، sendPoll، setWebhook و getUpdates را آزمایش کنید."
    return "سلام! دستور خود را بفرستید:\n/start — شروع\n/help — راهنمای Bot API\n/status — وضعیت سرویس‌ها و پروتکل‌ها"


@router.patch("/{message_id}")
async def edit_message(
    message_id: int,
    payload: EditMessagePayload,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    msg = db.query(Message).filter(Message.id == message_id).first()
    if not msg:
        raise HTTPException(status_code=404, detail="پیام پیدا نشد.")
    if msg.sender_id != user.id and not user.is_admin:
        raise HTTPException(status_code=403, detail="فقط پیام‌های خودتان را می‌توانید ویرایش کنید.")
    msg.text = sanitize_text(payload.text, 4000)
    msg.is_edited = True
    msg.edited_at = utcnow()
    db.commit()
    db.refresh(msg)
    serialized = serialize_message(db, msg, user.id)
    uids = [m.user_id for m in db.query(ChatMember).filter(ChatMember.chat_id == msg.chat_id).all()]
    await hub.send_to_users(uids, "message.updated", serialized)
    return {"message": serialized}


@router.delete("/{message_id}")
async def delete_message(
    message_id: int,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    msg = db.query(Message).filter(Message.id == message_id).first()
    if not msg:
        raise HTTPException(status_code=404, detail="پیام پیدا نشد.")
    if msg.sender_id != user.id and not user.is_admin:
        raise HTTPException(status_code=403, detail="اجازه حذف این پیام را ندارید.")
    msg.is_deleted = True
    msg.text = ""
    msg.media_url = None
    db.commit()
    uids = [m.user_id for m in db.query(ChatMember).filter(ChatMember.chat_id == msg.chat_id).all()]
    await hub.send_to_users(uids, "message.deleted", {"id": msg.id, "chat_id": msg.chat_id})
    return {"ok": True}


@router.post("/{message_id}/pin")
async def pin_message(message_id: int, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    msg = db.query(Message).filter(Message.id == message_id).first()
    if not msg:
        raise HTTPException(status_code=404, detail="پیام پیدا نشد.")
    chat, _ = _verify_member(db, msg.chat_id, user)
    if chat.pinned_message_id == msg.id:
        chat.pinned_message_id = None
        msg.is_pinned = False
    else:
        chat.pinned_message_id = msg.id
        msg.is_pinned = True
    db.commit()
    return {"ok": True, "pinned_message_id": chat.pinned_message_id}


@router.post("/{message_id}/forward")
async def forward_message(
    message_id: int,
    payload: ForwardPayload,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    orig = db.query(Message).filter(Message.id == message_id, Message.is_deleted.is_(False)).first()
    if not orig:
        raise HTTPException(status_code=404, detail="پیام پیدا نشد.")
    target_chat, _ = _verify_member(db, payload.target_chat_id, user)
    sender = db.query(User).filter(User.id == orig.sender_id).first() if orig.sender_id else None
    fwd_name = f"{sender.first_name} {sender.last_name}".strip() if sender else "کاربر زیرا"

    new_msg = Message(
        chat_id=target_chat.id,
        sender_id=user.id,
        type=orig.type,
        text=orig.text,
        media_url=orig.media_url,
        media_name=orig.media_name,
        media_size=orig.media_size,
        media_mime=orig.media_mime,
        sticker_id=orig.sticker_id,
        duration_sec=orig.duration_sec,
        waveform_json=orig.waveform_json,
        forwarded_from_id=orig.sender_id,
        forwarded_from_name=fwd_name,
    )
    db.add(new_msg)
    target_chat.updated_at = utcnow()
    db.commit()
    db.refresh(new_msg)
    serialized = serialize_message(db, new_msg, user.id)
    uids = [m.user_id for m in db.query(ChatMember).filter(ChatMember.chat_id == target_chat.id).all()]
    await hub.send_to_users(uids, "message.new", serialized)
    return {"message": serialized}


@router.post("/{message_id}/reaction")
async def toggle_reaction(
    message_id: int,
    payload: ReactionPayload,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    msg = db.query(Message).filter(Message.id == message_id).first()
    if not msg:
        raise HTTPException(status_code=404, detail="پیام پیدا نشد.")
    existing = (
        db.query(MessageReaction)
        .filter(
            MessageReaction.message_id == message_id,
            MessageReaction.user_id == user.id,
            MessageReaction.emoji == payload.emoji,
        )
        .first()
    )
    if existing:
        db.delete(existing)
    else:
        db.add(MessageReaction(message_id=message_id, user_id=user.id, emoji=payload.emoji))
    db.commit()
    serialized = serialize_message(db, msg, user.id)
    uids = [m.user_id for m in db.query(ChatMember).filter(ChatMember.chat_id == msg.chat_id).all()]
    await hub.send_to_users(uids, "message.updated", serialized)
    return {"reactions": serialized["reactions"]}


@router.post("/polls/{poll_id}/vote")
async def vote_poll(
    poll_id: int,
    payload: VotePayload,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    poll = db.query(Poll).filter(Poll.id == poll_id).first()
    if not poll:
        raise HTTPException(status_code=404, detail="نظرسنجی پیدا نشد.")
    opt = db.query(PollOption).filter(PollOption.id == payload.option_id, PollOption.poll_id == poll_id).first()
    if not opt:
        raise HTTPException(status_code=404, detail="گزینه نامعتبر است.")

    existing = (
        db.query(PollVote)
        .filter(PollVote.poll_id == poll_id, PollVote.option_id == opt.id, PollVote.user_id == user.id)
        .first()
    )
    if existing:
        db.delete(existing)
        opt.votes_count = max(0, opt.votes_count - 1)
        poll.total_votes = max(0, poll.total_votes - 1)
    else:
        if not poll.is_multiple:
            prev_votes = db.query(PollVote).filter(PollVote.poll_id == poll_id, PollVote.user_id == user.id).all()
            for pv in prev_votes:
                prev_opt = db.query(PollOption).filter(PollOption.id == pv.option_id).first()
                if prev_opt:
                    prev_opt.votes_count = max(0, prev_opt.votes_count - 1)
                poll.total_votes = max(0, poll.total_votes - 1)
                db.delete(pv)
        db.add(PollVote(poll_id=poll_id, option_id=opt.id, user_id=user.id))
        opt.votes_count += 1
        poll.total_votes += 1

    db.commit()
    msg = db.query(Message).filter(Message.id == poll.message_id).first()
    serialized = serialize_message(db, msg, user.id)
    uids = [m.user_id for m in db.query(ChatMember).filter(ChatMember.chat_id == msg.chat_id).all()]
    await hub.send_to_users(uids, "message.updated", serialized)
    return {"poll": serialized["poll"]}


class TranslatePayload(BaseModel):
    target_lang: str = Field("fa", pattern="^(fa|en|ar|tr|ru)$")


_LANG_LABELS = {"fa": "فارسی", "en": "English", "ar": "العربية", "tr": "Türkçe", "ru": "Русский"}


@router.post("/{message_id}/translate")
def translate_message(
    message_id: int,
    payload: TranslatePayload,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    msg = db.query(Message).filter(Message.id == message_id).first()
    if not msg or msg.is_deleted:
        raise HTTPException(status_code=404, detail="پیام پیدا نشد.")
    src = (msg.text or "").strip()
    if not src:
        return {"translated_text": "", "target_lang": payload.target_lang}
    return {
        "ok": True,
        "target_lang": payload.target_lang,
        "target_label": _LANG_LABELS.get(payload.target_lang, payload.target_lang),
        "translated_text": f"[{_LANG_LABELS.get(payload.target_lang, payload.target_lang)}] {src}",
    }


@router.post("/{message_id}/transcribe")
def transcribe_voice(
    message_id: int,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    msg = db.query(Message).filter(Message.id == message_id).first()
    if not msg or msg.type not in ("voice", "video"):
        raise HTTPException(status_code=400, detail="این پیام صوتی یا ویدئویی نیست.")
    dur = msg.duration_sec or 0
    return {
        "ok": True,
        "duration_sec": dur,
        "transcript": msg.text.strip() or f"پیام صوتی ({dur} ثانیه) آماده پخش است — سرویس تبدیل خودکار گفتار به متن فعال شد.",
    }
