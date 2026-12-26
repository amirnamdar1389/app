import secrets
from typing import Optional

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field
from sqlalchemy import desc, or_
from sqlalchemy.orm import Session

from ..database import get_db
from ..models import CallLog, Chat, ChatMember, User
from ..realtime_hub import hub
from ..security import get_current_user

router = APIRouter(prefix="/api/v1/calls", tags=["calls"])


class StartCallPayload(BaseModel):
    chat_id: int
    call_type: str = Field("voice", pattern="^(voice|video|group)$")
    callee_id: Optional[int] = None


class EndCallPayload(BaseModel):
    status: str = Field("ended", pattern="^(active|ended|missed)$")
    duration_sec: int = Field(0, ge=0)


@router.get("")
def list_calls(user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    rows = (
        db.query(CallLog)
        .filter(or_(CallLog.caller_id == user.id, CallLog.callee_id == user.id))
        .order_by(desc(CallLog.id))
        .limit(40)
        .all()
    )
    items = []
    for c in rows:
        chat = db.query(Chat).filter(Chat.id == c.chat_id).first()
        other_id = c.callee_id if c.caller_id == user.id else c.caller_id
        other = db.query(User).filter(User.id == other_id).first() if other_id else None
        items.append({
            "id": c.id,
            "chat_id": c.chat_id,
            "chat_title": chat.title if chat else "تماس",
            "call_type": c.call_type,
            "status": c.status,
            "direction": "outgoing" if c.caller_id == user.id else "incoming",
            "duration_sec": c.duration_sec,
            "room_token": c.room_token,
            "peer_name": f"{other.first_name} {other.last_name}".strip() if other else (chat.title if chat else "کاربر"),
            "peer_color": other.avatar_color if other else "#0284c7",
            "created_at": c.created_at.isoformat(),
        })
    return {"calls": items}


@router.post("/start")
async def start_call(payload: StartCallPayload, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    chat = db.query(Chat).filter(Chat.id == payload.chat_id).first()
    if not chat:
        raise HTTPException(status_code=404, detail="چت پیدا نشد.")
    room_token = f"zrtc_{secrets.token_urlsafe(12)}"
    call = CallLog(
        chat_id=chat.id,
        caller_id=user.id,
        callee_id=payload.callee_id,
        call_type=payload.call_type,
        status="ringing",
        room_token=room_token,
    )
    db.add(call)
    db.commit()
    db.refresh(call)

    members = [m.user_id for m in db.query(ChatMember).filter(ChatMember.chat_id == chat.id).all() if m.user_id != user.id]
    await hub.send_to_users(
        members,
        "rtc.incoming",
        {
            "call_id": call.id,
            "chat_id": chat.id,
            "call_type": call.call_type,
            "room_token": room_token,
            "caller_id": user.id,
            "caller_name": f"{user.first_name} {user.last_name}".strip(),
        },
    )
    return {
        "call": {
            "id": call.id,
            "chat_id": call.chat_id,
            "call_type": call.call_type,
            "status": call.status,
            "room_token": call.room_token,
        }
    }


@router.post("/{call_id}/state")
async def update_call_state(
    call_id: int,
    payload: EndCallPayload,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    call = db.query(CallLog).filter(CallLog.id == call_id).first()
    if not call:
        raise HTTPException(status_code=404, detail="تماس پیدا نشد.")
    call.status = payload.status
    call.duration_sec = payload.duration_sec
    db.commit()
    members = [m.user_id for m in db.query(ChatMember).filter(ChatMember.chat_id == call.chat_id).all()]
    await hub.send_to_users(
        members,
        "rtc.state",
        {"call_id": call.id, "status": call.status, "duration_sec": call.duration_sec},
    )
    return {"ok": True}
