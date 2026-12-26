import json
import re
import secrets
from typing import List, Optional

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field
from sqlalchemy import desc
from sqlalchemy.orm import Session

from ..database import get_db
from ..models import Bot, BotUpdate, Chat, ChatMember, Message, Poll, PollOption, User, utcnow
from ..realtime_hub import hub
from ..security import generate_bot_token, get_current_user, sanitize_text
from ..serializers import serialize_bot, serialize_message

router = APIRouter(tags=["bots"])


class CreateBotPayload(BaseModel):
    name: str = Field(..., min_length=2, max_length=60)
    username: str = Field(..., min_length=5, max_length=32)
    description: Optional[str] = ""
    is_inline: bool = False


class BotCommandItem(BaseModel):
    command: str
    description: str


class UpdateBotPayload(BaseModel):
    name: Optional[str] = None
    description: Optional[str] = None
    webhook_url: Optional[str] = None
    is_inline: Optional[bool] = None
    is_active: Optional[bool] = None
    commands: Optional[List[BotCommandItem]] = None


# ---- BotFather In-App Management (/api/v1/bots) ----

@router.get("/api/v1/bots")
def list_my_bots(user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    rows = db.query(Bot).filter(Bot.owner_id == user.id).order_by(desc(Bot.id)).all()
    return {"bots": [serialize_bot(b, include_token=True) for b in rows]}


@router.post("/api/v1/bots")
def create_bot(payload: CreateBotPayload, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    uname = payload.username.strip().lstrip("@")
    if not re.match(r"^[A-Za-z][A-Za-z0-9_]{3,28}bot$", uname, re.IGNORECASE):
        raise HTTPException(
            status_code=400,
            detail="نام کاربری ربات باید با حرف انگلیسی شروع شود و به bot ختم شود (مثال: MyShopBot).",
        )
    if db.query(User).filter(User.username.ilike(uname)).first() or db.query(Bot).filter(Bot.username.ilike(uname)).first():
        raise HTTPException(status_code=409, detail="این نام کاربری ربات قبلاً ثبت شده است.")

    bot_user = User(
        phone=f"+9890{secrets.randbelow(89999999)+10000000}",
        username=uname,
        first_name=sanitize_text(payload.name, 60),
        last_name="",
        bio=sanitize_text(payload.description or "ساخته‌شده با ربات‌ساز زیرا چت", 240),
        avatar_color="#6366f1",
        is_bot=True,
        is_online=True,
    )
    db.add(bot_user)
    db.flush()

    bot = Bot(
        owner_id=user.id,
        bot_user_id=bot_user.id,
        name=sanitize_text(payload.name, 60),
        username=uname,
        description=sanitize_text(payload.description or "", 300),
        token="pending",
        is_inline=payload.is_inline,
        is_active=True,
        commands_json=json.dumps([{"command": "start", "description": "شروع"}], ensure_ascii=False),
    )
    db.add(bot)
    db.flush()
    bot.token = generate_bot_token(bot.id)

    # Create direct chat between owner and their new bot
    chat = Chat(
        type="bot",
        title=bot.name,
        username=bot.username,
        avatar_color="#6366f1",
        owner_id=user.id,
        members_count=2,
        updated_at=utcnow(),
    )
    db.add(chat)
    db.flush()
    db.add(ChatMember(chat_id=chat.id, user_id=user.id, role="owner", folder="bots"))
    db.add(ChatMember(chat_id=chat.id, user_id=bot_user.id, role="admin"))
    db.add(
        Message(
            chat_id=chat.id,
            sender_id=bot_user.id,
            type="text",
            text=f"🤖 ربات «{bot.name}» (@{bot.username}) آماده است!\nاز طریق API استاندارد ZirraBot v1 می‌توانید پیام، نظرسنجی و تصویر ارسال کنید.",
        )
    )
    db.commit()
    db.refresh(bot)
    return {"bot": serialize_bot(bot, include_token=True), "chat_id": chat.id}


@router.patch("/api/v1/bots/{bot_id}")
def update_bot(
    bot_id: int,
    payload: UpdateBotPayload,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    bot = db.query(Bot).filter(Bot.id == bot_id).first()
    if not bot or (bot.owner_id != user.id and not user.is_admin):
        raise HTTPException(status_code=404, detail="ربات پیدا نشد.")
    if payload.name is not None:
        bot.name = sanitize_text(payload.name, 60)
    if payload.description is not None:
        bot.description = sanitize_text(payload.description, 300)
    if payload.webhook_url is not None:
        bot.webhook_url = sanitize_text(payload.webhook_url, 380) or None
    if payload.is_inline is not None:
        bot.is_inline = payload.is_inline
    if payload.is_active is not None:
        bot.is_active = payload.is_active
    if payload.commands is not None:
        bot.commands_json = json.dumps([c.model_dump() for c in payload.commands], ensure_ascii=False)
    db.commit()
    db.refresh(bot)
    return {"bot": serialize_bot(bot, include_token=True)}


@router.post("/api/v1/bots/{bot_id}/revoke-token")
def revoke_bot_token(bot_id: int, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    bot = db.query(Bot).filter(Bot.id == bot_id).first()
    if not bot or (bot.owner_id != user.id and not user.is_admin):
        raise HTTPException(status_code=404, detail="ربات پیدا نشد.")
    bot.token = generate_bot_token(bot.id)
    db.commit()
    return {"bot": serialize_bot(bot, include_token=True)}


@router.delete("/api/v1/bots/{bot_id}")
def delete_bot(bot_id: int, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    bot = db.query(Bot).filter(Bot.id == bot_id).first()
    if not bot or (bot.owner_id != user.id and not user.is_admin):
        raise HTTPException(status_code=404, detail="ربات پیدا نشد.")
    db.delete(bot)
    db.commit()
    return {"ok": True}


# ---- Public Telegram-Style Bot API (/bot<token>/<method>) ----

def _auth_bot(db: Session, token: str) -> Bot:
    bot = db.query(Bot).filter(Bot.token == token, Bot.is_active.is_(True)).first()
    if not bot:
        raise HTTPException(status_code=401, detail={"ok": False, "error_code": 401, "description": "Unauthorized bot token"})
    return bot


@router.api_route("/bot{token}/{method}", methods=["GET", "POST"])
async def bot_api_gateway(token: str, method: str, payload: dict = {}, db: Session = Depends(get_db)):
    bot = _auth_bot(db, token)
    m = method.strip()

    if m == "getMe":
        return {
            "ok": True,
            "protocol": "ZirraBot-v1",
            "result": {
                "id": bot.bot_user_id,
                "is_bot": True,
                "first_name": bot.name,
                "username": bot.username,
                "description": bot.description,
                "supports_inline_queries": bot.is_inline,
                "commands": json.loads(bot.commands_json or "[]"),
            },
        }

    if m == "getUpdates":
        rows = db.query(BotUpdate).filter(BotUpdate.bot_id == bot.id).order_by(BotUpdate.id.asc()).limit(50).all()
        return {
            "ok": True,
            "result": [json.loads(r.payload_json) for r in rows],
        }

    if m == "setWebhook":
        url = (payload or {}).get("url", "")
        if url and not url.startswith(("https://", "http://")):
            return {"ok": False, "error_code": 400, "description": "Invalid webhook URL"}
        bot.webhook_url = url or None
        db.commit()
        return {"ok": True, "result": True, "description": "Webhook was set"}

    if m == "deleteWebhook":
        bot.webhook_url = None
        db.commit()
        return {"ok": True, "result": True}

    if m == "setMyCommands":
        cmds = (payload or {}).get("commands", [])
        if not isinstance(cmds, list):
            return {"ok": False, "error_code": 400, "description": "commands must be an array"}
        bot.commands_json = json.dumps(cmds, ensure_ascii=False)
        db.commit()
        return {"ok": True, "result": True}

    if m == "getChat":
        chat_id = (payload or {}).get("chat_id")
        chat = db.query(Chat).filter(Chat.id == int(chat_id)).first() if chat_id else None
        if not chat:
            return {"ok": False, "error_code": 404, "description": "Chat not found"}
        return {
            "ok": True,
            "result": {
                "id": chat.id,
                "type": chat.type,
                "title": chat.title,
                "username": chat.username,
                "members_count": chat.members_count,
            },
        }

    if m == "sendMessage":
        chat_id = (payload or {}).get("chat_id")
        text = sanitize_text(str((payload or {}).get("text", "")), 4000)
        if not chat_id or not text:
            return {"ok": False, "error_code": 400, "description": "chat_id and text are required"}
        chat = db.query(Chat).filter(Chat.id == int(chat_id)).first()
        if not chat:
            return {"ok": False, "error_code": 404, "description": "Chat not found"}
        msg = Message(chat_id=chat.id, sender_id=bot.bot_user_id, type="text", text=text)
        db.add(msg)
        chat.updated_at = utcnow()
        db.commit()
        db.refresh(msg)
        serialized = serialize_message(db, msg)
        uids = [mem.user_id for mem in db.query(ChatMember).filter(ChatMember.chat_id == chat.id).all()]
        await hub.send_to_users(uids, "message.new", serialized)
        return {"ok": True, "result": serialized}

    if m == "sendPoll":
        chat_id = (payload or {}).get("chat_id")
        question = sanitize_text(str((payload or {}).get("question", "")), 240)
        options = (payload or {}).get("options", [])
        if not chat_id or not question or len(options) < 2:
            return {"ok": False, "error_code": 400, "description": "chat_id, question, and >=2 options required"}
        chat = db.query(Chat).filter(Chat.id == int(chat_id)).first()
        if not chat:
            return {"ok": False, "error_code": 404, "description": "Chat not found"}
        msg = Message(chat_id=chat.id, sender_id=bot.bot_user_id, type="poll", text=question)
        db.add(msg)
        db.flush()
        poll = Poll(message_id=msg.id, question=question, is_anonymous=bool((payload or {}).get("is_anonymous", True)))
        db.add(poll)
        db.flush()
        for o in options[:10]:
            db.add(PollOption(poll_id=poll.id, text=sanitize_text(str(o), 120)))
        chat.updated_at = utcnow()
        db.commit()
        db.refresh(msg)
        serialized = serialize_message(db, msg)
        uids = [mem.user_id for mem in db.query(ChatMember).filter(ChatMember.chat_id == chat.id).all()]
        await hub.send_to_users(uids, "message.new", serialized)
        return {"ok": True, "result": serialized}

    return {"ok": False, "error_code": 404, "description": f"Unsupported method: {m}"}
