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
