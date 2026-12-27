"""Conversational FSM State Machine scoped per (bot_id, user_id)."""

from __future__ import annotations

import time
from dataclasses import dataclass, field
from typing import Any


@dataclass
class UserSessionState:
    name: str
    data: dict[str, Any] = field(default_factory=dict)
    updated_at: float = field(default_factory=time.monotonic)


class StateStore:
    """In-memory conversational state store with automatic TTL cleanup."""

    def __init__(self, ttl_seconds: float = 3600.0) -> None:
        self.ttl_seconds = ttl_seconds
        self._states: dict[tuple[int, int], UserSessionState] = {}

    def get(self, bot_id: int, user_id: int) -> UserSessionState | None:
        st = self._states.get((bot_id, user_id))
        if not st:
            return None
        if (time.monotonic() - st.updated_at) > self.ttl_seconds:
            self._states.pop((bot_id, user_id), None)
            return None
        return st

    def set(self, bot_id: int, user_id: int, name: str, data: dict[str, Any] | None = None) -> None:
        existing = self._states.get((bot_id, user_id))
        merged = dict(existing.data) if existing and data is None else dict(data or {})
        self._states[(bot_id, user_id)] = UserSessionState(name=name, data=merged)

    def update_data(self, bot_id: int, user_id: int, **kwargs: Any) -> dict[str, Any]:
        st = self.get(bot_id, user_id)
        if not st:
            st = UserSessionState(name="")
            self._states[(bot_id, user_id)] = st
        st.data.update(kwargs)
        st.updated_at = time.monotonic()
        return st.data

    def clear(self, bot_id: int, user_id: int) -> None:
        self._states.pop((bot_id, user_id), None)
