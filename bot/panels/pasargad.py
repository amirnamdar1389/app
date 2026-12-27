"""Pasargad (PasarGuard) Panel Driver - Full Async REST Integration."""

from __future__ import annotations

import json
import time
from typing import Any
from urllib.parse import quote

import httpx

from bot.panels.base import BasePanelDriver, PanelHealth, PanelUserStats, ProvisionResult


class PasargadPanelDriver(BasePanelDriver):
    """Connects to PasarGuard / Pasargad Panel (/api/admin/token, /api/user, /api/groups, /api/system)."""

    def __init__(self, panel_row: dict[str, Any], transport: httpx.AsyncBaseTransport | None = None) -> None:
        super().__init__(panel_row)
        self._transport = transport
        self._cached_token: str = self.api_token

    def _client(self) -> httpx.AsyncClient:
        return httpx.AsyncClient(
            base_url=self.base_url,
            verify=False,
            timeout=20.0,
            follow_redirects=True,
            transport=self._transport,
        )

    async def _get_bearer_token(self, client: httpx.AsyncClient) -> str:
        if self._cached_token:
            return self._cached_token
        resp = await client.post(
            "/api/admin/token",
            data={
                "grant_type": "password",
                "username": self.username,
                "password": self.password,
                "scope": "",
                "client_id": "",
                "client_secret": "",
            },
        )
        resp.raise_for_status()
        data = resp.json()
        token = data.get("access_token") or data.get("token") or ""
        if not token:
            raise ValueError("توکن احراز هویت از پنل پاسارگاد دریافت نشد.")
        self._cached_token = token
        return token

    async def _auth_headers(self, client: httpx.AsyncClient) -> dict[str, str]:
        token = await self._get_bearer_token(client)
        return {"Authorization": f"Bearer {token}", "Accept": "application/json"}

    def _resolve_sub_url(self, raw_sub: str) -> str:
        if not raw_sub:
            return ""
        if raw_sub.startswith("http://") or raw_sub.startswith("https://"):
            return raw_sub
        base = self.sub_base_url or self.base_url
        return f"{base.rstrip('/')}/{raw_sub.lstrip('/')}"

    async def test_connection(self) -> PanelHealth:
        t0 = time.perf_counter()
        try:
            async with self._client() as client:
                headers = await self._auth_headers(client)
                resp = await client.get("/api/admin", headers=headers)
                if resp.status_code == 401 and not self.api_token:
                    self._cached_token = ""
                    headers = await self._auth_headers(client)
                    resp = await client.get("/api/admin", headers=headers)
                resp.raise_for_status()
                ping_ms = int((time.perf_counter() - t0) * 1000)

                online_users = 0
                sys_resp = await client.get("/api/system", headers=headers)
                details = {}
                if sys_resp.status_code == 200:
                    details = sys_resp.json() if isinstance(sys_resp.json(), dict) else {}
                    online_users = int(details.get("online_users") or details.get("users_active") or 0)

                return PanelHealth(
                    ok=True,
                    ping_ms=ping_ms,
                    message="اتصال به پنل پاسارگاد برقرار است ✅",
                    mode="PasarGuard REST API",
                    online_count=online_users,
                    details=details,
                )
        except Exception as exc:
            return PanelHealth(ok=False, message=f"خطا در اتصال به پاسارگاد: {exc}")

    async def list_inbounds_or_groups(self) -> list[dict[str, Any]]:
        try:
            async with self._client() as client:
                headers = await self._auth_headers(client)
                for path in ("/api/groups/simple?all=true", "/api/groups", "/api/inbounds"):
                    resp = await client.get(path, headers=headers)
                    if resp.status_code == 200:
                        body = resp.json()
                        items = body.get("groups") if isinstance(body, dict) else body
                        if isinstance(items, list):
                            return [
                                {
                                    "id": str(g.get("id", idx + 1)),
                                    "name": str(g.get("name") or g.get("tag") or f"Group {idx + 1}"),
                                    "protocol": "multi",
                                }
                                for idx, g in enumerate(items)
                                if isinstance(g, dict)
                            ]
        except Exception:
            pass
        return []

    async def _resolve_group_ids(self, client: httpx.AsyncClient, headers: dict[str, str], inbound_id: str) -> list[int]:
        if inbound_id and inbound_id.strip() not in ("", "0", "all"):
            parsed = []
            for part in inbound_id.replace("[", "").replace("]", "").split(","):
                part = part.strip()
                if part.isdigit():
                    parsed.append(int(part))
            if parsed:
                return parsed

        raw_default = self.panel.get("default_group_ids", "[]")
        try:
            arr = json.loads(raw_default) if isinstance(raw_default, str) else raw_default
            if isinstance(arr, list) and arr:
                return [int(x) for x in arr if str(x).isdigit()]
        except Exception:
            pass

        # Auto-fetch all groups from PasarGuard
        for path in ("/api/groups/simple?all=true", "/api/groups"):
            resp = await client.get(path, headers=headers)
            if resp.status_code == 200:
                data = resp.json()
                groups = data.get("groups") if isinstance(data, dict) else data
                if isinstance(groups, list):
                    ids = [int(g["id"]) for g in groups if isinstance(g, dict) and str(g.get("id", "")).isdigit()]
                    if ids:
                        return ids
        return []

    async def create_user(
        self,
        username: str,
        traffic_gb: float,
        duration_days: int,
        inbound_id: str = "",
        ip_limit: int = 0,
        on_hold: bool = False,
        note: str = "",
    ) -> ProvisionResult:
        try:
            async with self._client() as client:
                headers = await self._auth_headers(client)
                group_ids = await self._resolve_group_ids(client, headers, inbound_id)

                data_limit = int(round(traffic_gb * (1024 ** 3))) if traffic_gb > 0 else 0
                now = int(time.time())
                expire_ts = (now + int(duration_days) * 86400) if duration_days > 0 else 0

                payload: dict[str, Any] = {
                    "username": username,
                    "data_limit": data_limit,
                    "data_limit_reset_strategy": "no_reset",
                    "note": note or "Created by VPN Bot",
                }
                if group_ids:
                    payload["group_ids"] = group_ids
                if ip_limit > 0:
                    payload["hwid_limit"] = int(ip_limit)

                if on_hold and duration_days > 0:
                    payload["status"] = "on_hold"
                    payload["on_hold_expire_duration"] = int(duration_days) * 86400
                else:
                    payload["status"] = "active"
                    payload["expire"] = expire_ts if expire_ts > 0 else None

                resp = await client.post("/api/user", json=payload, headers=headers)
                if resp.status_code >= 400:
                    return ProvisionResult(
                        success=False,
                        error=f"Pasargad HTTP {resp.status_code}: {resp.text[:250]}",
                    )

                body = resp.json()
                sub_url = self._resolve_sub_url(str(body.get("subscription_url") or ""))
                links = body.get("links") if isinstance(body.get("links"), list) else []
                return ProvisionResult(
                    success=True,
                    username=str(body.get("username") or username),
                    client_uuid=str(body.get("id") or ""),
                    sub_id=sub_url.rstrip("/").split("/")[-1] if sub_url else "",
                    subscription_url=sub_url,
                    configs=[str(x) for x in links if x],
                    expire_ts=expire_ts,
                    traffic_bytes=data_limit,
                )
        except Exception as exc:
            return ProvisionResult(success=False, error=str(exc))

    async def get_user(self, username: str, inbound_id: str = "", client_uuid: str = "") -> PanelUserStats:
        try:
            async with self._client() as client:
                headers = await self._auth_headers(client)
                resp = await client.get(f"/api/user/{quote(username)}", headers=headers)
                if resp.status_code == 404:
                    resp = await client.get(f"/api/user/by-username/{quote(username)}", headers=headers)
                if resp.status_code != 200:
                    return PanelUserStats(exists=False, username=username, error=f"HTTP {resp.status_code}")

                b = resp.json()
                exp_raw = b.get("expire")
                exp_ts = 0
                if isinstance(exp_raw, (int, float)):
                    exp_ts = int(exp_raw)
                elif isinstance(exp_raw, str) and exp_raw:
                    try:
                        from datetime import datetime
                        exp_ts = int(datetime.fromisoformat(exp_raw.replace("Z", "+00:00")).timestamp())
                    except Exception:
                        exp_ts = 0

                status_str = str(b.get("status", "active")).lower()
                sub_url = self._resolve_sub_url(str(b.get("subscription_url") or ""))
                links = b.get("links") if isinstance(b.get("links"), list) else []
                return PanelUserStats(
                    exists=True,
                    username=str(b.get("username") or username),
                    enabled=status_str in ("active", "on_hold"),
                    used_bytes=int(b.get("used_traffic") or 0),
                    total_bytes=int(b.get("data_limit") or 0),
                    expire_ts=exp_ts,
                    online_at=str(b.get("online_at") or ""),
                    subscription_url=sub_url,
                    configs=[str(x) for x in links if x],
                )
        except Exception as exc:
            return PanelUserStats(exists=False, username=username, error=str(exc))

    async def extend_user(
        self,
        username: str,
        add_gb: float = 0.0,
        add_days: int = 0,
        inbound_id: str = "",
        client_uuid: str = "",
    ) -> tuple[bool, str]:
        stats = await self.get_user(username)
        if not stats.exists:
            return False, "کاربر در پنل پاسارگاد یافت نشد."
        try:
            async with self._client() as client:
                headers = await self._auth_headers(client)
                now = int(time.time())
                base_exp = max(now, stats.expire_ts) if stats.expire_ts > 0 else now
                new_exp = (base_exp + int(add_days) * 86400) if add_days > 0 else stats.expire_ts
                new_limit = stats.total_bytes + int(round(add_gb * (1024 ** 3))) if add_gb > 0 else stats.total_bytes

                payload: dict[str, Any] = {"status": "active"}
                if add_days > 0:
                    payload["expire"] = new_exp
                if add_gb > 0:
                    payload["data_limit"] = new_limit

                resp = await client.put(f"/api/user/{quote(username)}", json=payload, headers=headers)
                if resp.status_code >= 400:
                    return False, f"HTTP {resp.status_code}: {resp.text[:180]}"
                return True, ""
        except Exception as exc:
            return False, str(exc)

    async def reset_traffic(self, username: str, inbound_id: str = "") -> bool:
        try:
            async with self._client() as client:
                headers = await self._auth_headers(client)
                resp = await client.post(f"/api/user/{quote(username)}/reset", headers=headers)
                return resp.status_code < 400
        except Exception:
            return False

    async def revoke_sub(self, username: str, inbound_id: str = "", client_uuid: str = "") -> ProvisionResult:
        try:
            async with self._client() as client:
                headers = await self._auth_headers(client)
                resp = await client.post(f"/api/user/{quote(username)}/revoke_sub", headers=headers)
                if resp.status_code >= 400:
                    return ProvisionResult(success=False, error=f"HTTP {resp.status_code}")
                body = resp.json()
                sub_url = self._resolve_sub_url(str(body.get("subscription_url") or ""))
                links = body.get("links") if isinstance(body.get("links"), list) else []
                return ProvisionResult(
                    success=True,
                    username=username,
                    subscription_url=sub_url,
                    configs=[str(x) for x in links if x],
                )
        except Exception as exc:
            return ProvisionResult(success=False, error=str(exc))

    async def toggle_user(self, username: str, enable: bool, inbound_id: str = "", client_uuid: str = "") -> bool:
        try:
            async with self._client() as client:
                headers = await self._auth_headers(client)
                payload = {"status": "active" if enable else "disabled"}
                resp = await client.put(f"/api/user/{quote(username)}", json=payload, headers=headers)
                return resp.status_code < 400
        except Exception:
            return False

    async def clear_ips(self, username: str) -> bool:
        try:
            async with self._client() as client:
                headers = await self._auth_headers(client)
                resp = await client.delete(f"/api/user/{quote(username)}/hwid", headers=headers)
                return resp.status_code < 400
        except Exception:
            return False

    async def delete_user(self, username: str, inbound_id: str = "", client_uuid: str = "") -> bool:
        try:
            async with self._client() as client:
                headers = await self._auth_headers(client)
                resp = await client.delete(f"/api/user/{quote(username)}", headers=headers)
                return resp.status_code < 400
        except Exception:
            return False

    async def create_reseller_admin(self, admin_username: str, admin_password: str, traffic_gb: int = 0) -> tuple[bool, str]:
        """Bonus PasarGuard feature: create a sub-admin directly on PasarGuard."""
        try:
            async with self._client() as client:
                headers = await self._auth_headers(client)
                payload: dict[str, Any] = {
                    "username": admin_username,
                    "password": admin_password,
                    "is_sudo": False,
                }
                if traffic_gb > 0:
                    payload["usage_limit"] = traffic_gb * (1024 ** 3)
                resp = await client.post("/api/admin", json=payload, headers=headers)
                if resp.status_code < 400:
                    return True, f"{self.base_url}/dashboard/"
                return False, resp.text[:200]
        except Exception as exc:
            return False, str(exc)
