from datetime import timedelta
from typing import Optional

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field
from sqlalchemy import desc
from sqlalchemy.orm import Session

from ..database import get_db
from ..models import Story, StoryView, User, utcnow
from ..security import get_current_user, sanitize_text
from ..serializers import serialize_story

router = APIRouter(prefix="/api/v1/stories", tags=["stories"])


class CreateStoryPayload(BaseModel):
    media_type: str = Field("text", pattern="^(text|image)$")
    media_url: Optional[str] = None
    bg_gradient: Optional[str] = "linear-gradient(135deg,#0284c7,#4f46e5)"
    caption: str = Field("", max_length=350)


class StoryReactPayload(BaseModel):
    emoji: str = Field("❤️", max_length=16)


@router.get("")
def list_active_stories(user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    now = utcnow()
    rows = (
        db.query(Story)
        .filter(Story.expires_at > now)
        .order_by(desc(Story.id))
        .limit(40)
        .all()
    )
    return {"stories": [serialize_story(db, s, user.id) for s in rows]}


@router.post("")
def create_story(payload: CreateStoryPayload, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    s = Story(
        user_id=user.id,
        media_type=payload.media_type,
        media_url=payload.media_url,
        bg_gradient=sanitize_text(payload.bg_gradient or "linear-gradient(135deg,#0284c7,#4f46e5)", 120),
        caption=sanitize_text(payload.caption, 350),
        views_count=0,
        expires_at=utcnow() + timedelta(hours=24),
    )
    db.add(s)
    db.commit()
    db.refresh(s)
    return {"story": serialize_story(db, s, user.id)}


@router.post("/{story_id}/view")
def mark_story_viewed(story_id: int, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    s = db.query(Story).filter(Story.id == story_id).first()
    if not s:
        raise HTTPException(status_code=404, detail="استوری پیدا نشد.")
    existing = db.query(StoryView).filter(StoryView.story_id == story_id, StoryView.user_id == user.id).first()
    if not existing:
        db.add(StoryView(story_id=story_id, user_id=user.id))
        s.views_count = (s.views_count or 0) + 1
        db.commit()
    return {"ok": True, "views_count": s.views_count}


@router.post("/{story_id}/react")
def react_story(
    story_id: int,
    payload: StoryReactPayload,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    s = db.query(Story).filter(Story.id == story_id).first()
    if not s:
        raise HTTPException(status_code=404, detail="استوری پیدا نشد.")
    existing = db.query(StoryView).filter(StoryView.story_id == story_id, StoryView.user_id == user.id).first()
    if existing:
        existing.reaction = payload.emoji
    else:
        db.add(StoryView(story_id=story_id, user_id=user.id, reaction=payload.emoji))
        s.views_count = (s.views_count or 0) + 1
    db.commit()
    return {"ok": True, "reaction": payload.emoji}


@router.delete("/{story_id}")
def delete_story(story_id: int, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    s = db.query(Story).filter(Story.id == story_id).first()
    if not s:
        raise HTTPException(status_code=404, detail="استوری پیدا نشد.")
    if s.user_id != user.id and not user.is_admin:
        raise HTTPException(status_code=403, detail="مجاز نیستید.")
    db.delete(s)
    db.commit()
    return {"ok": True}


class StoryReplyPayload(BaseModel):
    text: str = Field(..., min_length=1, max_length=1000)


@router.get("/{story_id}/viewers")
def story_viewers(story_id: int, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    s = db.query(Story).filter(Story.id == story_id).first()
    if not s:
        raise HTTPException(status_code=404, detail="استوری پیدا نشد.")
    if s.user_id != user.id and not user.is_admin:
        raise HTTPException(status_code=403, detail="فقط صاحب استوری لیست بازدیدکنندگان را می‌بیند.")
    from ..serializers import serialize_user
    views = db.query(StoryView).filter(StoryView.story_id == story_id).order_by(desc(StoryView.viewed_at)).all()
    out = []
    for v in views:
        u = db.query(User).filter(User.id == v.user_id).first()
        if u:
            out.append({
                "user": serialize_user(u, viewer=user),
                "reaction": v.reaction,
                "viewed_at": v.viewed_at.isoformat() if v.viewed_at else None,
            })
    return {"viewers": out, "total": len(out)}


@router.patch("/{story_id}/highlight")
def toggle_story_highlight(story_id: int, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    s = db.query(Story).filter(Story.id == story_id).first()
    if not s:
        raise HTTPException(status_code=404, detail="استوری پیدا نشد.")
    if s.user_id != user.id:
        raise HTTPException(status_code=403, detail="مجاز نیستید.")
    s.is_highlight = not bool(getattr(s, "is_highlight", False))
    db.commit()
    return {"ok": True, "is_highlight": s.is_highlight}


@router.post("/{story_id}/reply")
def reply_to_story(
    story_id: int,
    payload: StoryReplyPayload,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    from ..models import Chat, ChatMember, Message
    s = db.query(Story).filter(Story.id == story_id).first()
    if not s:
        raise HTTPException(status_code=404, detail="استوری پیدا نشد.")
    my_chats = {m.chat_id for m in db.query(ChatMember).filter(ChatMember.user_id == user.id).all()}
    dm = None
    if my_chats:
        for c in db.query(Chat).filter(Chat.id.in_(my_chats), Chat.type == "private").all():
            if db.query(ChatMember).filter(ChatMember.chat_id == c.id, ChatMember.user_id == s.user_id).first():
                dm = c
                break
    if not dm:
        dm = Chat(type="private", owner_id=user.id, members_count=2)
        db.add(dm)
        db.flush()
        db.add(ChatMember(chat_id=dm.id, user_id=user.id, role="owner", folder="personal"))
        if s.user_id != user.id:
            db.add(ChatMember(chat_id=dm.id, user_id=s.user_id, role="member", folder="personal"))
    msg = Message(
        chat_id=dm.id,
        sender_id=user.id,
        type="text",
        text=f"↩️ پاسخ به استوری «{(s.caption or '')[:40]}»:\n{sanitize_text(payload.text, 900)}",
    )
    db.add(msg)
    dm.updated_at = utcnow()
    db.commit()
    return {"ok": True, "chat_id": dm.id, "message_id": msg.id}
