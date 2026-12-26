"""
Multi-protocol layer for Zirra Chat:
- ZirraREST v1 (HTTP/JSON over TLS/Cloudflare)
- ZirraWS v1 (Full-duplex WebSocket real-time protocol)
- ZirraSSE v1 (Server-Sent Events resilient fallback through proxies/CDNs)
- ZirraRTC v1 (WebRTC SDP/ICE signaling protocol for voice & video calls)
- ZirraBot v1 (Webhook & long-polling Bot API protocol)
- ZirraShield v1 (Authenticated encryption envelope metadata for secret chats)
"""
import hashlib
import hmac
import json
import secrets
from datetime import datetime, timezone
from typing import Dict, List

import httpx

from .config import settings
from .security import encrypt_value


PROTOCOL_REGISTRY: List[Dict] = [
    {
        "id": "zirra-rest-v1",
        "name": "ZirraREST v1",
        "transport": "HTTPS / JSON",
        "endpoint": "/api/v1",
        "status": "active",
        "encryption": "TLS 1.3 (Cloudflare Edge + Origin)",
        "description_fa": "پروتکل اصلی مدیریت کاربران، پیام‌ها، استوری‌ها، فایل‌ها و پنل مدیریت.",
    },
    {
        "id": "zirra-ws-v1",
        "name": "ZirraWS v1",
        "transport": "WSS (Full-Duplex WebSocket)",
        "endpoint": "/ws/v1",
        "status": "active",
        "encryption": "TLS 1.3 + JWT Session Auth",
        "description_fa": "پروتکل بلادرنگ ارسال/دریافت پیام، تایپینگ، حضور آنلاین و رسید خوانده‌شدن.",
    },
    {
        "id": "zirra-sse-v1",
        "name": "ZirraSSE v1",
        "transport": "HTTP/2 Event Stream",
        "endpoint": "/api/v1/events/stream",
        "status": "active",
        "encryption": "TLS 1.3 + Token Stream",
        "description_fa": "پروتکل جایگزین مقاوم در برابر فایروال و کلودفلر برای تحویل لحظه‌ای رویدادها.",
    },
    {
        "id": "zirra-rtc-v1",
        "name": "ZirraRTC v1",
        "transport": "WebRTC (SRTP / DTLS)",
        "endpoint": "/ws/v1?channel=rtc",
        "status": "active",
        "encryption": "DTLS-SRTP End-to-End Media",
        "description_fa": "پروتکل سیگنالینگ تماس صوتی، تصویری و ویس‌کال گروهی.",
    },
    {
        "id": "zirra-bot-v1",
        "name": "ZirraBot API v1",
        "transport": "HTTPS Webhook + Polling",
        "endpoint": "/bot<token>/<method>",
        "status": "active",
        "encryption": "HMAC-SHA256 Signed Delivery",
        "description_fa": "پروتکل اختصاصی ساخت و اتصال ربات‌ها با پشتیبانی از وبهوک و دستورها.",
    },
    {
        "id": "zirra-shield-v1",
        "name": "ZirraShield v1",
        "transport": "AEAD Envelope (Fernet AES-128-CBC + HMAC-SHA256)",
        "endpoint": "internal",
        "status": "active",
        "encryption": "AES + HMAC Envelope",
        "description_fa": "لایه رمزنگاری پاکتی برای گفتگوهای محرمانه و ذخیره امن کلیدهای حساس.",
    },
]


def build_shield_envelope(chat_id: int, plaintext: str) -> str:
    """Create authenticated ZirraShield metadata envelope for secret chats."""
    nonce = secrets.token_hex(8)
    cipher_preview = encrypt_value(plaintext)
    digest = hmac.new(
        settings.SECRET_KEY.encode("utf-8"),
        f"{chat_id}:{nonce}:{plaintext}".encode("utf-8"),
        hashlib.sha256,
    ).hexdigest()[:24]
    return json.dumps(
        {
            "protocol": "ZirraShield-v1",
            "cipher": "AES-128-CBC+HMAC-SHA256",
            "nonce": nonce,
            "mac": digest,
            "sealed_bytes": len(cipher_preview),
            "ts": datetime.now(timezone.utc).isoformat(),
        }
    )


async def dispatch_bot_webhook(webhook_url: str, bot_token: str, payload: dict) -> bool:
    if not webhook_url or not webhook_url.startswith(("https://", "http://")):
        return False
    body = json.dumps(payload, ensure_ascii=False).encode("utf-8")
    sig = hmac.new(bot_token.encode("utf-8"), body, hashlib.sha256).hexdigest()
    headers = {
        "Content-Type": "application/json",
        "X-Zirra-Bot-Signature": f"sha256={sig}",
        "X-Zirra-Protocol": "ZirraBot-v1",
    }
    try:
        async with httpx.AsyncClient(timeout=5.0) as client:
            resp = await client.post(webhook_url, content=body, headers=headers)
            return resp.status_code < 400
    except Exception:
        return False
