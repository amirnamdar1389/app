import json
from typing import Dict, List, Optional
from sqlalchemy.orm import Session

from .models import (
    Bot,
    Chat,
    ChatMember,
    Message,
    MessageReaction,
    Poll,
    PollOption,
    PollVote,
    Story,
    StoryView,
    User,
)


def serialize_user(
    u: User,
    viewer: Optional[User] = None,
    include_private: bool = False,
) -> Dict:
    is_self = viewer is not None and viewer.id == u.id
    is_admin_viewer = viewer is not None and (viewer.is_admin or viewer.role in ("admin", "super_admin"))
    show_phone = is_self or include_private or is_admin_viewer or u.privacy_phone == "everybody"
    show_last_seen = is_self or is_admin_viewer or u.privacy_last_seen != "nobody"

    return {
        "id": u.id,
        "numeric_id": str(u.id),
        "phone": u.phone if show_phone else None,
        "username": u.username,
        "first_name": u.first_name,
        "last_name": u.last_name,
        "full_name": f"{u.first_name} {u.last_name}".strip() or u.username or f"User {u.id}",
        "bio": u.bio,
        "avatar_url": u.avatar_url,
        "avatar_color": u.avatar_color,
        "is_verified": u.is_verified,
        "is_bot": u.is_bot,
        "is_online": u.is_online if show_last_seen else False,
        "last_seen": u.last_seen.isoformat() if (show_last_seen and u.last_seen) else None,
        "role": u.role if (is_self or is_admin_viewer) else "user",
        "is_admin": (u.is_admin or u.role in ("admin", "super_admin")) if (is_self or is_admin_viewer) else False,
        "is_banned": u.is_banned if is_admin_viewer else False,
        "two_fa_enabled": u.two_fa_enabled if is_self else None,
        "two_fa_hint": u.two_fa_hint if is_self else None,
        "privacy": {
            "phone": u.privacy_phone,
            "last_seen": u.privacy_last_seen,
            "calls": u.privacy_calls,
            "forwards": u.privacy_forwards,
            "stories": u.privacy_stories,
        }
        if is_self
        else None,
        "language": u.language if is_self else None,
        "theme": u.theme if is_self else None,
        "accent_color": u.accent_color if is_self else None,
        "notifications_enabled": u.notifications_enabled if is_self else None,
        "auto_download_media": u.auto_download_media if is_self else None,
        "email": getattr(u, "email", None) if (is_self or is_admin_viewer) else None,
        "is_premium": bool(getattr(u, "is_premium", False)),
        "dnd_start": getattr(u, "dnd_start", "") if is_self else None,
        "dnd_end": getattr(u, "dnd_end", "") if is_self else None,
        "created_at": u.created_at.isoformat() if u.created_at else None,
    }


def serialize_message(db: Session, msg: Message, viewer_id: Optional[int] = None) -> Dict:
    sender = db.query(User).filter(User.id == msg.sender_id).first() if msg.sender_id else None
    reactions_rows = db.query(MessageReaction).filter(MessageReaction.message_id == msg.id).all()
    rx_map: Dict[str, Dict] = {}
    for r in reactions_rows:
        entry = rx_map.setdefault(r.emoji, {"emoji": r.emoji, "count": 0, "reacted": False})
        entry["count"] += 1
        if viewer_id and r.user_id == viewer_id:
            entry["reacted"] = True

    reply_preview = None
    if msg.reply_to_id:
        rep = db.query(Message).filter(Message.id == msg.reply_to_id).first()
        if rep:
            rep_sender = db.query(User).filter(User.id == rep.sender_id).first() if rep.sender_id else None
            reply_preview = {
                "id": rep.id,
                "sender_name": (f"{rep_sender.first_name} {rep_sender.last_name}".strip() if rep_sender else "پیام"),
                "text": "پیام حذف شده" if rep.is_deleted else (rep.text[:90] or rep.media_name or rep.type),
                "type": rep.type,
            }

    poll_data = None
    if msg.type == "poll":
        poll = db.query(Poll).filter(Poll.message_id == msg.id).first()
        if poll:
            opts = db.query(PollOption).filter(PollOption.poll_id == poll.id).order_by(PollOption.id.asc()).all()
            my_votes = set()
            if viewer_id:
                my_votes = {
                    v.option_id
                    for v in db.query(PollVote)
                    .filter(PollVote.poll_id == poll.id, PollVote.user_id == viewer_id)
                    .all()
                }
            poll_data = {
                "id": poll.id,
                "question": poll.question,
                "is_anonymous": poll.is_anonymous,
                "is_multiple": poll.is_multiple,
                "total_votes": poll.total_votes,
                "options": [
                    {
                        "id": o.id,
                        "text": o.text,
                        "votes_count": o.votes_count,
                        "percent": round((o.votes_count / poll.total_votes) * 100) if poll.total_votes > 0 else 0,
                        "voted": o.id in my_votes,
                    }
                    for o in opts
                ],
                "has_voted": len(my_votes) > 0,
            }

    waveform = []
    if msg.waveform_json:
        try:
            waveform = json.loads(msg.waveform_json)
        except Exception:
            waveform = []

    enc_meta = None
    if msg.encryption_meta:
        try:
            enc_meta = json.loads(msg.encryption_meta)
        except Exception:
            enc_meta = None

    return {
        "id": msg.id,
        "chat_id": msg.chat_id,
        "sender_id": msg.sender_id,
        "sender": {
            "id": sender.id,
            "full_name": f"{sender.first_name} {sender.last_name}".strip() or sender.username,
            "username": sender.username,
            "avatar_url": sender.avatar_url,
            "avatar_color": sender.avatar_color,
            "is_verified": sender.is_verified,
            "is_bot": sender.is_bot,
        }
        if sender
        else None,
        "type": msg.type,
        "text": "" if msg.is_deleted else msg.text,
        "media_url": None if msg.is_deleted else msg.media_url,
        "media_name": msg.media_name,
        "media_size": msg.media_size,
        "media_mime": msg.media_mime,
        "duration_sec": msg.duration_sec,
        "waveform": waveform,
        "sticker_id": msg.sticker_id,
        "verification_code": msg.verification_code,
        "verification_brand": msg.verification_brand,
        "reply_to_id": msg.reply_to_id,
        "reply_preview": reply_preview,
        "forwarded_from_id": msg.forwarded_from_id,
        "forwarded_from_name": msg.forwarded_from_name,
        "poll": poll_data,
        "reactions": list(rx_map.values()),
        "is_edited": msg.is_edited,
        "is_deleted": msg.is_deleted,
        "is_pinned": msg.is_pinned,
        "is_silent": msg.is_silent,
        "views_count": msg.views_count,
        "encryption_meta": enc_meta,
        "expires_at": msg.expires_at.isoformat() if msg.expires_at else None,
        "scheduled_for": msg.scheduled_for.isoformat() if msg.scheduled_for else None,
        "created_at": msg.created_at.isoformat() if msg.created_at else None,
        "edited_at": msg.edited_at.isoformat() if msg.edited_at else None,
    }


def serialize_chat(db: Session, chat: Chat, viewer: User, member: Optional[ChatMember] = None) -> Dict:
    if member is None:
        member = (
            db.query(ChatMember)
            .filter(ChatMember.chat_id == chat.id, ChatMember.user_id == viewer.id)
            .first()
        )
    peer_user = None
    display_title = chat.title
    display_avatar = chat.avatar_url
    display_color = chat.avatar_color
    display_verified = chat.is_verified
    peer_online = False
    peer_id = None

    if chat.type in ("private", "secret", "bot"):
        other_member = (
            db.query(ChatMember)
            .filter(ChatMember.chat_id == chat.id, ChatMember.user_id != viewer.id)
            .first()
        )
        if other_member:
            u = db.query(User).filter(User.id == other_member.user_id).first()
            if u:
                peer_user = serialize_user(u, viewer)
                peer_id = u.id
                display_title = f"{u.first_name} {u.last_name}".strip() or u.username or chat.title
                display_avatar = u.avatar_url or chat.avatar_url
                display_color = u.avatar_color or chat.avatar_color
                display_verified = u.is_verified or chat.is_verified
                peer_online = peer_user["is_online"]
    elif chat.type == "saved":
        display_title = "پیام‌های ذخیره شده"

    last_msg = (
        db.query(Message)
        .filter(Message.chat_id == chat.id)
        .order_by(Message.id.desc())
        .first()
    )

    pinned_msg = None
    if chat.pinned_message_id:
        pm = db.query(Message).filter(Message.id == chat.pinned_message_id).first()
        if pm and not pm.is_deleted:
            pinned_msg = {"id": pm.id, "text": pm.text[:120] or pm.media_name or pm.type, "type": pm.type}

    return {
        "id": chat.id,
        "type": chat.type,
        "title": display_title,
        "username": chat.username or (peer_user["username"] if peer_user else None),
        "description": chat.description or (peer_user["bio"] if peer_user else ""),
        "avatar_url": display_avatar,
        "avatar_color": display_color,
        "is_verified": display_verified,
        "is_public": chat.is_public,
        "owner_id": chat.owner_id,
        "peer_id": peer_id,
        "peer_online": peer_online,
        "peer": peer_user,
        "members_count": chat.members_count or 1,
        "slow_mode_sec": chat.slow_mode_sec,
        "auto_delete_sec": chat.auto_delete_sec or 0,
        "invite_link": chat.invite_link,
        "is_pinned": member.is_pinned if member else False,
        "is_muted": member.is_muted if member else False,
        "is_archived": member.is_archived if member else False,
        "folder": member.folder if member else "all",
        "member_role": member.role if member else "member",
        "unread_count": member.unread_count if member else 0,
        "last_read_message_id": member.last_read_message_id if member else 0,
        "pinned_message": pinned_msg,
        "active_call": {
            "title": chat.active_call_title,
            "started_at": chat.active_call_started.isoformat() if chat.active_call_started else None,
        }
        if chat.active_call_title
        else None,
        "last_message": {
            "id": last_msg.id,
            "text": "پیام حذف شده" if last_msg.is_deleted else (last_msg.text or last_msg.media_name or last_msg.type),
            "type": last_msg.type,
            "sender_id": last_msg.sender_id,
            "is_mine": last_msg.sender_id == viewer.id,
            "created_at": last_msg.created_at.isoformat() if last_msg.created_at else None,
            "is_read": bool(
                member and last_msg.sender_id == viewer.id and chat.type == "private"
            ),
        }
        if last_msg
        else None,
        "updated_at": chat.updated_at.isoformat() if chat.updated_at else None,
    }


def serialize_story(db: Session, s: Story, viewer_id: int) -> Dict:
    u = db.query(User).filter(User.id == s.user_id).first()
    view = db.query(StoryView).filter(StoryView.story_id == s.id, StoryView.user_id == viewer_id).first()
    return {
        "id": s.id,
        "user_id": s.user_id,
        "user": {
            "id": u.id,
            "full_name": f"{u.first_name} {u.last_name}".strip() if u else "کاربر",
            "username": u.username if u else None,
            "avatar_url": u.avatar_url if u else None,
            "avatar_color": u.avatar_color if u else "#0284c7",
            "is_verified": u.is_verified if u else False,
        },
        "media_type": s.media_type,
        "media_url": s.media_url,
        "bg_gradient": s.bg_gradient,
        "caption": s.caption,
        "views_count": s.views_count,
        "viewed": view is not None,
        "my_reaction": view.reaction if view else None,
        "expires_at": s.expires_at.isoformat(),
        "created_at": s.created_at.isoformat(),
    }


def serialize_bot(b: Bot, include_token: bool = False) -> Dict:
    try:
        cmds = json.loads(b.commands_json or "[]")
    except Exception:
        cmds = []
    return {
        "id": b.id,
        "owner_id": b.owner_id,
        "bot_user_id": b.bot_user_id,
        "name": b.name,
        "username": b.username,
        "description": b.description,
        "token": b.token if include_token else f"{b.id}:••••••{b.token[-4:]}" if len(b.token) > 6 else "***",
        "webhook_url": b.webhook_url,
        "is_inline": b.is_inline,
        "is_active": b.is_active,
        "commands": cmds,
        "updates_count": b.updates_count,
        "created_at": b.created_at.isoformat() if b.created_at else None,
    }
