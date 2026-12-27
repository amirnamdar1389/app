"""Security utilities: duplicate receipt hashing, rate-limiting, username & code generators."""

from __future__ import annotations

import hashlib
import random
import re
import secrets
import string
import time
import uuid
from collections import defaultdict, deque


class SlidingRateLimiter:
    """In-memory sliding window anti-flood limiter per user."""

    def __init__(self, max_events: int = 18, window_seconds: float = 10.0, cooldown_seconds: float = 15.0) -> None:
        self.max_events = max_events
        self.window_seconds = window_seconds
        self.cooldown_seconds = cooldown_seconds
        self._events: dict[int, deque[float]] = defaultdict(deque)
        self._blocked_until: dict[int, float] = {}

    def check(self, user_id: int) -> tuple[bool, int]:
        """Return (allowed, retry_after_seconds)."""
        now = time.monotonic()
        if user_id in self._blocked_until:
            rem = self._blocked_until[user_id] - now
            if rem > 0:
                return False, max(1, int(rem))
            del self._blocked_until[user_id]

        dq = self._events[user_id]
        cutoff = now - self.window_seconds
        while dq and dq[0] < cutoff:
            dq.popleft()
        dq.append(now)
        if len(dq) > self.max_events:
            self._blocked_until[user_id] = now + self.cooldown_seconds
            dq.clear()
            return False, int(self.cooldown_seconds)
        return True, 0


def sha256_bytes(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


def sha256_text(text: str) -> str:
    return hashlib.sha256(text.encode("utf-8")).hexdigest()


def mask_secret(secret: str, visible: int = 5) -> str:
    if not secret:
        return "—"
    if len(secret) <= visible * 2:
        return "*" * len(secret)
    return f"{secret[:visible]}••••••{secret[-visible:]}"


def sanitize_username(raw: str) -> str:
    cleaned = re.sub(r"[^a-zA-Z0-9_-]", "", raw or "")
    return cleaned[:28] or f"vpn_{secrets.token_hex(3)}"


def generate_service_username(
    mode: str = "prefix_rand",
    prefix: str = "vpn",
    user_id: int = 0,
    tg_username: str = "",
    seq: int = 1,
    custom_name: str = "",
) -> str:
    """8 strategies for generating clean, panel-safe VPN usernames."""
    pfx = sanitize_username(prefix or "vpn")[:10]
    rand4 = "".join(random.choices(string.digits, k=4))
    rand6 = "".join(random.choices(string.ascii_lowercase + string.digits, k=6))

    if mode == "custom" and custom_name:
        base = sanitize_username(custom_name)[:18]
        return f"{base}_{rand4}"
    if mode == "tgid_seq":
        return f"{pfx}_{user_id}_{seq}"
    if mode == "alpha_rand":
        return f"{''.join(random.choices(string.ascii_lowercase, k=4))}{rand4}"
    if mode == "order_code":
        return f"ord_{int(time.time()) % 1000000}_{rand4[:2]}"
    if mode == "tg_username" and tg_username:
        u = sanitize_username(tg_username)[:14]
        return f"{u}_{rand4}"
    if mode == "brand_hex":
        return f"{pfx}_{secrets.token_hex(3)}"
    if mode == "short_uuid":
        return f"u_{uuid.uuid4().hex[:8]}"
    # Default: prefix_rand
    return f"{pfx}_{rand6}"


def generate_invoice_code() -> str:
    return f"INV-{random.randint(100000, 999999)}"


def generate_gift_code(prefix: str = "GIFT") -> str:
    part1 = "".join(secrets.choice(string.ascii_uppercase + string.digits) for _ in range(4))
    part2 = "".join(secrets.choice(string.ascii_uppercase + string.digits) for _ in range(4))
    return f"{prefix}-{part1}-{part2}"


def generate_sub_id(length: int = 16) -> str:
    alphabet = string.ascii_lowercase + string.digits
    return "".join(secrets.choice(alphabet) for _ in range(length))
