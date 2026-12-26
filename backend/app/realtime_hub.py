import asyncio
import json
from collections import defaultdict
from typing import Any, Dict, Set

from fastapi import WebSocket


class RealtimeHub:
    """
    Unified in-memory pub/sub hub bridging:
    - ZirraWS v1 (WebSocket connections)
    - ZirraSSE v1 (Server-Sent Events queues)
    - ZirraRTC v1 (WebRTC signaling)
    """

    def __init__(self):
        self.ws_connections: Dict[int, Set[WebSocket]] = defaultdict(set)
        self.sse_queues: Dict[int, Set[asyncio.Queue]] = defaultdict(set)
        self._lock = asyncio.Lock()

    async def connect_ws(self, user_id: int, ws: WebSocket):
        await ws.accept()
        async with self._lock:
            self.ws_connections[user_id].add(ws)

    async def disconnect_ws(self, user_id: int, ws: WebSocket):
        async with self._lock:
            self.ws_connections[user_id].discard(ws)
            if not self.ws_connections[user_id]:
                self.ws_connections.pop(user_id, None)

    async def subscribe_sse(self, user_id: int) -> asyncio.Queue:
        q: asyncio.Queue = asyncio.Queue(maxsize=100)
        async with self._lock:
            self.sse_queues[user_id].add(q)
        return q

    async def unsubscribe_sse(self, user_id: int, q: asyncio.Queue):
        async with self._lock:
            self.sse_queues[user_id].discard(q)
            if not self.sse_queues[user_id]:
                self.sse_queues.pop(user_id, None)

    def online_user_ids(self) -> Set[int]:
        return set(self.ws_connections.keys()) | set(self.sse_queues.keys())

    async def send_to_user(self, user_id: int, event: str, data: Any):
        payload = {"event": event, "data": data}
        raw = json.dumps(payload, ensure_ascii=False, default=str)

        ws_list = list(self.ws_connections.get(user_id, ()))
        for ws in ws_list:
            try:
                await ws.send_text(raw)
            except Exception:
                await self.disconnect_ws(user_id, ws)

        q_list = list(self.sse_queues.get(user_id, ()))
        for q in q_list:
            try:
                q.put_nowait(raw)
            except asyncio.QueueFull:
                pass

    async def send_to_users(self, user_ids, event: str, data: Any):
        for uid in set(user_ids):
            await self.send_to_user(uid, event, data)

    async def broadcast(self, event: str, data: Any):
        targets = list(self.online_user_ids())
        await self.send_to_users(targets, event, data)


hub = RealtimeHub()
