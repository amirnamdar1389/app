"""Native Async Telegram Bot API 9.4+ Engine with Colored Glassy Buttons & Live Multi-Bot Orchestrator."""

from __future__ import annotations

import asyncio
import copy
import json
import logging
from typing import Any, Callable, Coroutine

import httpx

logger = logging.getLogger("vpnbot.telegram")

ALLOWED_BUTTON_STYLES = {"primary", "success", "danger"}


def glassy_btn(
    text: str,
    callback_data: str | None = None,
    *,
    url: str | None = None,
    copy_text: str | None = None,
    switch_inline_query: str | None = None,
    switch_inline_query_current_chat: str | None = None,
    style: str | None = None,
    icon_custom_emoji_id: str | None = None,
) -> dict[str, Any]:
    """
    Build a Telegram Bot API 9.4+ InlineKeyboardButton with colored glassy style support.
    - style: "primary" (blue glass), "success" (green glass), "danger" (red glass), or None (default glass).
    - copy_text: one-tap clipboard copy button.
    - icon_custom_emoji_id: optional custom emoji icon before text.
    """
    btn: dict[str, Any] = {"text": text}
    if url is not None:
        btn["url"] = url
    elif copy_text is not None:
        btn["copy_text"] = {"text": str(copy_text)[:256]}
    elif switch_inline_query is not None:
        btn["switch_inline_query"] = switch_inline_query
    elif switch_inline_query_current_chat is not None:
        btn["switch_inline_query_current_chat"] = switch_inline_query_current_chat
    else:
        btn["callback_data"] = (callback_data or "noop")[:64]

    if style and style in ALLOWED_BUTTON_STYLES:
        btn["style"] = style
    if icon_custom_emoji_id:
        btn["icon_custom_emoji_id"] = str(icon_custom_emoji_id)
    return btn


def inline_kb(rows: list[list[dict[str, Any]]]) -> dict[str, Any]:
    return {"inline_keyboard": [r for r in rows if r]}


def contact_request_kb() -> dict[str, Any]:
    return {
        "keyboard": [
            [{"text": "📱 اشتراک‌گذاری شماره موبایل من (تأیید هویت)", "request_contact": True, "style": "success"}],
            [{"text": "🔙 انصراف و بازگشت"}],
        ],
        "resize_keyboard": True,
        "one_time_keyboard": True,
    }


def remove_reply_kb() -> dict[str, Any]:
    return {"remove_keyboard": True}


def _strip_modern_button_fields(markup: dict[str, Any], strip_style: bool = True, strip_copy: bool = False) -> dict[str, Any]:
    cloned = copy.deepcopy(markup)
    for key in ("inline_keyboard", "keyboard"):
        if key in cloned and isinstance(cloned[key], list):
            for row in cloned[key]:
                for btn in row:
                    if not isinstance(btn, dict):
                        continue
                    btn.pop("icon_custom_emoji_id", None)
                    if strip_style:
                        btn.pop("style", None)
                    if strip_copy and "copy_text" in btn:
                        btn.pop("copy_text", None)
                        btn["callback_data"] = "copied_fallback"
    return cloned


class TelegramBotClient:
    """Async Telegram Bot API 9.4+ client for a single bot instance (Mother or Child Reseller)."""

    def __init__(
        self,
        token: str,
        bot_id: int = 0,
        proxy: str = "",
        transport: httpx.AsyncBaseTransport | None = None,
    ) -> None:
        self.token = token.strip()
        self.bot_id = bot_id  # 0 = Mother Bot, >0 = reseller_bots.id
        self.base_url = f"https://api.telegram.org/bot{self.token}"
        self.file_base_url = f"https://api.telegram.org/file/bot{self.token}"
        self._proxy = proxy.strip() or None
        self._transport = transport
        self._http: httpx.AsyncClient | None = None
        self.me: dict[str, Any] = {}

    @property
    def username(self) -> str:
        return str(self.me.get("username") or "")

    async def _ensure_client(self) -> httpx.AsyncClient:
        if self._http is None or self._http.is_closed:
            kwargs: dict[str, Any] = {
                "timeout": httpx.Timeout(40.0, connect=15.0),
                "limits": httpx.Limits(max_keepalive_connections=20, max_connections=50),
            }
            if self._transport is not None:
                kwargs["transport"] = self._transport
            elif self._proxy:
                kwargs["proxy"] = self._proxy
            self._http = httpx.AsyncClient(**kwargs)
        return self._http

    async def close(self) -> None:
        if self._http and not self._http.is_closed:
            await self._http.aclose()

    async def call(self, method: str, payload: dict[str, Any] | None = None, files: dict[str, Any] | None = None) -> dict[str, Any]:
        client = await self._ensure_client()
        url = f"{self.base_url}/{method}"
        data = dict(payload or {})

        for attempt in range(3):
            try:
                if files:
                    form_data = {}
                    for k, v in data.items():
                        if v is None:
                            continue
                        form_data[k] = json.dumps(v) if isinstance(v, (dict, list)) else str(v)
                    resp = await client.post(url, data=form_data, files=files)
                else:
                    clean_json = {k: v for k, v in data.items() if v is not None}
                    resp = await client.post(url, json=clean_json)

                body = resp.json() if "json" in resp.headers.get("content-type", "") else {"ok": False, "description": resp.text}
                if body.get("ok"):
                    return body

                err_code = int(body.get("error_code") or resp.status_code)
                desc = str(body.get("description") or "")

                # Rate limit handling (429 Too Many Requests)
                if err_code == 429:
                    retry_after = int((body.get("parameters") or {}).get("retry_after") or 2)
                    await asyncio.sleep(min(retry_after + 0.5, 15))
                    continue

                # Automatic fallback if button style/emoji/copy_text is rejected
                if err_code == 400 and "reply_markup" in data and isinstance(data["reply_markup"], dict):
                    lower_d = desc.lower()
                    if any(w in lower_d for w in ("style", "button", "emoji", "copy_text")):
                        data["reply_markup"] = _strip_modern_button_fields(
                            data["reply_markup"],
                            strip_style="style" in lower_d or "button" in lower_d,
                            strip_copy="copy_text" in lower_d,
                        )
                        continue

                # Ignore benign "message is not modified"
                if err_code == 400 and "message is not modified" in desc.lower():
                    return {"ok": True, "result": {}}

                logger.debug("Telegram API warning on %s: %s", method, desc)
                return body
            except httpx.HTTPError as exc:
                if attempt == 2:
                    logger.warning("HTTP error calling Telegram %s: %s", method, exc)
                    return {"ok": False, "description": str(exc)}
                await asyncio.sleep(1.0)
        return {"ok": False, "description": "max retries exceeded"}

    async def get_me(self) -> dict[str, Any]:
        res = await self.call("getMe")
        if res.get("ok") and isinstance(res.get("result"), dict):
            self.me = res["result"]
            return self.me
        raise ValueError(res.get("description") or "توکن ربات تلگرام نامعتبر است.")

    async def set_my_commands(self, is_mother: bool = True) -> None:
        cmds = [
            {"command": "start", "description": "🏠 منوی اصلی فروشگاه"},
            {"command": "services", "description": "📦 سرویس‌های فعال من"},
            {"command": "wallet", "description": "💳 کیف پول و افزایش موجودی"},
            {"command": "support", "description": "🎧 پشتیبانی و ارسال تیکت"},
        ]
        if is_mother:
            cmds.append({"command": "reseller", "description": "🤖 ساخت ربات نمایندگی اختصاصی"})
            cmds.append({"command": "admin", "description": "👑 پنل مدیریت (ویژه ادمین)"})
        else:
            cmds.append({"command": "panel", "description": "👑 پنل مدیریت نماینده"})
        await self.call("setMyCommands", {"commands": cmds})

    async def send_message(
        self,
        chat_id: int | str,
        text: str,
        reply_markup: dict[str, Any] | None = None,
        parse_mode: str = "HTML",
        disable_web_page_preview: bool = True,
        message_thread_id: int | None = None,
    ) -> dict[str, Any]:
        payload: dict[str, Any] = {
            "chat_id": chat_id,
            "text": text,
            "parse_mode": parse_mode,
            "disable_web_page_preview": disable_web_page_preview,
            "reply_markup": reply_markup,
        }
        if message_thread_id and int(message_thread_id) > 0:
            payload["message_thread_id"] = int(message_thread_id)
        return await self.call("sendMessage", payload)

    async def edit_or_send(
        self,
        chat_id: int | str,
        message_id: int | None,
        text: str,
        reply_markup: dict[str, Any] | None = None,
        parse_mode: str = "HTML",
    ) -> dict[str, Any]:
        if message_id:
            res = await self.call(
                "editMessageText",
                {
                    "chat_id": chat_id,
                    "message_id": message_id,
                    "text": text,
                    "parse_mode": parse_mode,
                    "disable_web_page_preview": True,
                    "reply_markup": reply_markup,
                },
            )
            if res.get("ok"):
                return res
        return await self.send_message(chat_id=chat_id, text=text, reply_markup=reply_markup, parse_mode=parse_mode)

    async def answer_callback(self, callback_query_id: str, text: str = "", show_alert: bool = False) -> None:
        payload: dict[str, Any] = {"callback_query_id": callback_query_id, "show_alert": show_alert}
        if text:
            payload["text"] = text[:195]
        await self.call("answerCallbackQuery", payload)

    async def send_photo_bytes(
        self,
        chat_id: int | str,
        png_bytes: bytes,
        caption: str = "",
        reply_markup: dict[str, Any] | None = None,
        filename: str = "qrcode.png",
    ) -> dict[str, Any]:
        return await self.call(
            "sendPhoto",
            {"chat_id": chat_id, "caption": caption, "parse_mode": "HTML", "reply_markup": reply_markup},
            files={"photo": (filename, png_bytes, "image/png")},
        )

    async def send_photo_id(
        self,
        chat_id: int | str,
        file_id: str,
        caption: str = "",
        reply_markup: dict[str, Any] | None = None,
        message_thread_id: int | None = None,
    ) -> dict[str, Any]:
        payload: dict[str, Any] = {
            "chat_id": chat_id,
            "photo": file_id,
            "caption": caption,
            "parse_mode": "HTML",
            "reply_markup": reply_markup,
        }
        if message_thread_id and int(message_thread_id) > 0:
            payload["message_thread_id"] = int(message_thread_id)
        return await self.call("sendPhoto", payload)

    async def send_document_bytes(
        self,
        chat_id: int | str,
        file_bytes: bytes,
        filename: str,
        caption: str = "",
        message_thread_id: int | None = None,
    ) -> dict[str, Any]:
        payload: dict[str, Any] = {"chat_id": chat_id, "caption": caption, "parse_mode": "HTML"}
        if message_thread_id and int(message_thread_id) > 0:
            payload["message_thread_id"] = int(message_thread_id)
        return await self.call(
            "sendDocument",
            payload,
            files={"document": (filename, file_bytes, "application/octet-stream")},
        )

    async def download_file_bytes(self, file_id: str) -> bytes | None:
        info = await self.call("getFile", {"file_id": file_id})
        if not info.get("ok"):
            return None
        file_path = (info.get("result") or {}).get("file_path")
        if not file_path:
            return None
        client = await self._ensure_client()
        try:
            r = await client.get(f"{self.file_base_url}/{file_path}")
            if r.status_code == 200:
                return r.content
        except Exception:
            return None
        return None

    async def check_chat_member(self, chat_id: str | int, user_id: int) -> bool:
        res = await self.call("getChatMember", {"chat_id": chat_id, "user_id": user_id})
        if not res.get("ok"):
            # If bot isn't admin in channel yet, don't lock out users
            return True
        status = str((res.get("result") or {}).get("status") or "")
        return status in ("creator", "administrator", "member", "restricted")


UpdateHandler = Callable[[TelegramBotClient, dict[str, Any]], Coroutine[Any, Any, None]]


class MultiBotOrchestrator:
    """Runs Mother Bot + Unlimited Dynamic Reseller Child Bots concurrently in a single event loop."""

    def __init__(self, handler: UpdateHandler, proxy: str = "") -> None:
        self.handler = handler
        self.proxy = proxy
        self.bots: dict[int, TelegramBotClient] = {}
        self._tasks: dict[int, asyncio.Task[None]] = {}
        self._running = True

    async def start_bot(self, bot_id: int, token: str, is_mother: bool = False) -> TelegramBotClient:
        await self.stop_bot(bot_id)
        bot = TelegramBotClient(token=token, bot_id=bot_id, proxy=self.proxy)
        await bot.get_me()
        await bot.call("deleteWebhook", {"drop_pending_updates": False})
        await bot.set_my_commands(is_mother=is_mother)
        self.bots[bot_id] = bot
        self._tasks[bot_id] = asyncio.create_task(self._poll_loop(bot), name=f"poll_bot_{bot_id}")
        logger.info("Started polling for bot_id=%s (@%s)", bot_id, bot.username)
        return bot

    async def stop_bot(self, bot_id: int) -> None:
        task = self._tasks.pop(bot_id, None)
        if task and not task.done():
            task.cancel()
            try:
                await task
            except asyncio.CancelledError:
                pass
        bot = self.bots.pop(bot_id, None)
        if bot:
            await bot.close()

    async def stop_all(self) -> None:
        self._running = False
        for bid in list(self._tasks.keys()):
            await self.stop_bot(bid)

    async def _poll_loop(self, bot: TelegramBotClient) -> None:
        offset = 0
        while self._running:
            try:
                res = await bot.call(
                    "getUpdates",
                    {
                        "offset": offset,
                        "timeout": 25,
                        "allowed_updates": ["message", "callback_query", "inline_query"],
                    },
                )
                if not res.get("ok"):
                    desc = str(res.get("description") or "")
                    if "Unauthorized" in desc or "401" in desc:
                        logger.error("Bot token unauthorized for bot_id=%s; stopping polling.", bot.bot_id)
                        break
                    await asyncio.sleep(3.0)
                    continue

                updates = res.get("result") or []
                for upd in updates:
                    offset = int(upd["update_id"]) + 1
                    asyncio.create_task(self._safe_dispatch(bot, upd))
            except asyncio.CancelledError:
                break
            except Exception as exc:
                logger.warning("Polling error on bot_id=%s: %s", bot.bot_id, exc)
                await asyncio.sleep(2.5)

    async def _safe_dispatch(self, bot: TelegramBotClient, upd: dict[str, Any]) -> None:
        try:
            await self.handler(bot, upd)
        except Exception as exc:
            logger.exception("Unhandled error processing update on bot_id=%s: %s", bot.bot_id, exc)
