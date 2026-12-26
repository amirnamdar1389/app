import asyncio
import json

from fastapi import APIRouter, Depends, Query, Request, WebSocket, WebSocketDisconnect
from fastapi.responses import StreamingResponse
from sqlalchemy.orm import Session

from ..database import SessionLocal, get_db
from ..models import ChatMember, User, UserSession, utcnow
from ..realtime_hub import hub
from ..security import decode_token, get_current_user

router = APIRouter(tags=["realtime"])


@router.websocket("/ws/v1")
async def websocket_endpoint(ws: WebSocket, token: str = Query("")):
    if not token:
        await ws.close(code=4401)
        return
    try:
        payload = decode_token(token)
        user_id = int(payload["sub"])
        jti = payload["jti"]
    except Exception:
        await ws.close(code=4401)
        return

    db = SessionLocal()
    try:
        session = db.query(UserSession).filter(UserSession.jti == jti, UserSession.is_active.is_(True)).first()
        user = db.query(User).filter(User.id == user_id).first()
        if not session or not user or user.is_banned:
            await ws.close(code=4403)
            return
        user.is_online = True
        user.last_seen = utcnow()
        db.commit()
    finally:
        db.close()

    await hub.connect_ws(user_id, ws)
    await hub.broadcast("presence.update", {"user_id": user_id, "is_online": True})

    try:
        while True:
            raw = await ws.receive_text()
            try:
                msg = json.loads(raw)
            except Exception:
                continue
            event = msg.get("event")
            data = msg.get("data") or {}

            if event == "ping":
                await ws.send_text(json.dumps({"event": "pong", "data": {}}))
            elif event == "typing":
                chat_id = data.get("chat_id")
                if chat_id:
                    db = SessionLocal()
                    try:
                        mids = [
                            m.user_id
                            for m in db.query(ChatMember).filter(ChatMember.chat_id == int(chat_id)).all()
                            if m.user_id != user_id
                        ]
                    finally:
                        db.close()
                    await hub.send_to_users(
                        mids,
                        "typing.update",
                        {"chat_id": int(chat_id), "user_id": user_id, "is_typing": bool(data.get("is_typing", True))},
                    )
            elif event in ("rtc.offer", "rtc.answer", "rtc.ice", "rtc.hangup"):
                target_id = data.get("target_user_id")
                if target_id:
                    await hub.send_to_user(int(target_id), event, {**data, "from_user_id": user_id})
    except WebSocketDisconnect:
        pass
    finally:
        await hub.disconnect_ws(user_id, ws)
        if user_id not in hub.online_user_ids():
            db = SessionLocal()
            try:
                u = db.query(User).filter(User.id == user_id).first()
                if u:
                    u.is_online = False
                    u.last_seen = utcnow()
                    db.commit()
            finally:
                db.close()
            await hub.broadcast("presence.update", {"user_id": user_id, "is_online": False})


@router.get("/api/v1/events/stream")
async def sse_event_stream(request: Request, user: User = Depends(get_current_user)):
    """
    ZirraSSE v1 fallback stream — guarantees real-time updates through
    Next.js rewrites, strict corporate firewalls, and Cloudflare proxies.
    """
    q = await hub.subscribe_sse(user.id)

    async def gen():
        try:
            yield f"data: {json.dumps({'event': 'connected', 'data': {'protocol': 'ZirraSSE-v1'}})}\n\n"
            while True:
                if await request.is_disconnected():
                    break
                try:
                    item = await asyncio.wait_for(q.get(), timeout=20.0)
                    yield f"data: {item}\n\n"
                except asyncio.TimeoutError:
                    yield ": keepalive\n\n"
        finally:
            await hub.unsubscribe_sse(user.id, q)

    return StreamingResponse(
        gen(),
        media_type="text/event-stream",
        headers={
            "Cache-Control": "no-cache",
            "Connection": "keep-alive",
            "X-Accel-Buffering": "no",
        },
    )
