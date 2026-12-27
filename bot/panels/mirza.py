"""Mirza Panel Driver - Full integration with Mirza Agent / MirzaBot REST API."""

from __future__ import annotations

import time
from typing import Any
from urllib.parse import urlencode

import httpx

from bot.panels.base import BasePanelDriver, PanelHealth, PanelUserStats, ProvisionResult


class MirzaPanelDriver(BasePanelDriver):
    """Connects to Mirza Panel / Mirza Agent API (?actions=... with Bearer / X-API-Key / token auth)."""

    def __init__(self, panel_row: dict[str, Any], transport: httpx.AsyncBaseTransport | None = None) -> None:
        super().__init__(panel_row)
        self._transport = transport

    def _token(self) -> str:
        return self.api_token or self.password

    def _headers(self) -> dict[str, str]:
        tok = self._token()
        headers = {
            "Accept": "application/json",
            "Content-Type": "application/json",
        }
        if tok:
            headers["Authorization"] = f"Bearer {tok}"
            headers["X-API-Key"] = tok
            headers["token"] = tok
        return headers

    def _client(self) -> httpx.AsyncClient:
        return httpx.AsyncClient(
            headers=self._headers(),
            verify=False,
            timeout=20.0,
            follow_redirects=True,
            transport=self._transport,
        )

    def _endpoint_url(self, query: dict[str, str] | None = None) -> str:
        url = self.base_url
        if query:
            sep = "&" if "?" in url else "?"
            url = f"{url}{sep}{urlencode(query)}"
        return url

    async def test_connection(self) -> PanelHealth:
        t0 = time.perf_counter()
        try:
            async with self._client() as client:
                resp = await client.get(self._endpoint_url({"actions": "list_panel"}))
                # Fallback if user gave base domain without /api/mirzabot/v1 or /api/service.php
                if resp.status_code == 404:
                    for suffix in ("/api/mirzabot/v1", "/api/service.php"):
                        alt = f"{self.base_url}{suffix}?actions=list_panel"
                        r2 = await client.get(alt)
                        if r2.status_code < 400:
                            self.base_url = f"{self.base_url}{suffix}"
                            resp = r2
                            break

                resp.raise_for_status()
                ping_ms = int((time.perf_counter() - t0) * 1000)
                body = resp.json() if "json" in resp.headers.get("content-type", "") else {}
                if isinstance(body, dict) and body.get("status") is False:
                    return PanelHealth(ok=False, message=str(body.get("msg") or "خطا در توکن پنل میرزا"))

                return PanelHealth(
                    ok=True,
                    ping_ms=ping_ms,
                    message="اتصال به پنل میرزا برقرار است ✅",
                    mode="Mirza REST API",
                )
        except Exception as exc:
            return PanelHealth(ok=False, message=f"خطا در اتصال به پنل میرزا: {exc}")

    async def list_inbounds_or_groups(self) -> list[dict[str, Any]]:
        try:
            async with self._client() as client:
                resp = await client.get(self._endpoint_url({"actions": "list_panel"}))
                if resp.status_code == 200:
                    body = resp.json()
                    obj = body.get("obj") if isinstance(body, dict) else body
                    if isinstance(obj, list):
                        return [
                            {
                                "id": str(item.get("id") or item.get("panel_id") or item.get("name_panel") or idx + 1),
                                "name": str(item.get("name") or item.get("name_panel") or f"Mirza Server {idx + 1}"),
                                "protocol": str(item.get("type") or "multi"),
                            }
                            for idx, item in enumerate(obj)
                            if isinstance(item, dict)
                        ]
        except Exception:
            pass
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
        panel_target = inbound_id.strip() or self.default_inbound_id or "1"
        gb_int = int(round(traffic_gb)) if traffic_gb > 0 else 0
        days_int = int(duration_days) if duration_days > 0 else 0
        expire_ts = (int(time.time()) + days_int * 86400) if days_int > 0 else 0

        payload = {
            "actions": "user_create",
            "username": username,
            "data_limit_gb": gb_int,
            "expire_days": days_int,
            "panel_id": panel_target,
        }
        try:
            async with self._client() as client:
                resp = await client.post(self._endpoint_url(), json=payload)
                if resp.status_code >= 400:
                    return ProvisionResult(success=False, error=f"Mirza HTTP {resp.status_code}: {resp.text[:200]}")

                body = resp.json()
                if not body.get("status"):
                    return ProvisionResult(success=False, error=str(body.get("msg") or "ساخت کاربر در پنل میرزا ناموفق بود."))

                obj = body.get("obj") or {}
                sub_url = str(obj.get("subscription_url") or "")
                links = obj.get("links") if isinstance(obj.get("links"), list) else []
                return ProvisionResult(
                    success=True,
                    username=str(obj.get("username") or username),
                    client_uuid=str(obj.get("uuid") or ""),
                    sub_id=sub_url.rstrip("/").split("/")[-1] if sub_url else "",
                    subscription_url=sub_url,
                    configs=[str(x) for x in links if x],
                    expire_ts=expire_ts,
                    traffic_bytes=gb_int * (1024 ** 3),
                )
        except Exception as exc:
            return ProvisionResult(success=False, error=str(exc))

    async def get_user(self, username: str, inbound_id: str = "", client_uuid: str = "") -> PanelUserStats:
        try:
            async with self._client() as client:
                resp = await client.get(self._endpoint_url({"actions": "get_user_data", "username": username}))
                if resp.status_code != 200:
                    return PanelUserStats(exists=False, username=username, error=f"HTTP {resp.status_code}")
                body = resp.json()
                if not body.get("status"):
                    return PanelUserStats(exists=False, username=username, error=str(body.get("msg") or "یافت نشد"))
                raw_obj = body.get("obj") or {}
                u = raw_obj.get("user") if isinstance(raw_obj.get("user"), dict) else raw_obj

                status_str = str(u.get("status") or "active").lower()
                links = u.get("links") if isinstance(u.get("links"), list) else []
                return PanelUserStats(
                    exists=True,
                    username=str(u.get("username") or username),
                    enabled=status_str in ("active", "on_hold", "true", "1"),
                    used_bytes=int(u.get("used_traffic") or 0),
                    total_bytes=int(u.get("data_limit") or 0),
                    expire_ts=int(u.get("expire") or 0),
                    online_at=str(u.get("online_at") or ""),
                    subscription_url=str(u.get("subscription_url") or ""),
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
        try:
            async with self._client() as client:
                if add_gb > 0 and add_days > 0:
                    payload = {
                        "actions": "extend_service",
                        "username": username,
                        "data_limit_gb": int(round(add_gb)),
                        "time_day": int(add_days),
                    }
                elif add_gb > 0:
                    payload = {
                        "actions": "add_volume_service",
                        "username": username,
                        "data_limit_gb": int(round(add_gb)),
                    }
                else:
                    payload = {
                        "actions": "add_time_service",
                        "username": username,
                        "time_day": int(add_days),
                    }
                resp = await client.put(self._endpoint_url(), json=payload)
                if resp.status_code >= 400:
                    return False, f"Mirza HTTP {resp.status_code}"
                body = resp.json()
                if not body.get("status"):
                    return False, str(body.get("msg") or "خطا در تمدید پنل میرزا")
                return True, ""
        except Exception as exc:
            return False, str(exc)

    async def reset_traffic(self, username: str, inbound_id: str = "") -> bool:
        try:
            async with self._client() as client:
                resp = await client.put(
                    self._endpoint_url(),
                    json={"actions": "extend_service", "username": username, "data_limit_gb": 0, "time_day": 0},
                )
                return resp.status_code < 400
        except Exception:
            return False

    async def revoke_sub(self, username: str, inbound_id: str = "", client_uuid: str = "") -> ProvisionResult:
        try:
            async with self._client() as client:
                resp = await client.put(
                    self._endpoint_url(),
                    json={"actions": "change_link", "username": username},
                )
                if resp.status_code >= 400:
                    return ProvisionResult(success=False, error=f"HTTP {resp.status_code}")
                stats = await self.get_user(username)
                return ProvisionResult(
                    success=True,
                    username=username,
                    subscription_url=stats.subscription_url,
                    configs=stats.configs,
                )
        except Exception as exc:
            return ProvisionResult(success=False, error=str(exc))

    async def toggle_user(self, username: str, enable: bool, inbound_id: str = "", client_uuid: str = "") -> bool:
        try:
            async with self._client() as client:
                resp = await client.put(
                    self._endpoint_url(),
                    json={"actions": "user_status", "username": username, "status": "active" if enable else "disabled"},
                )
                return resp.status_code < 400
        except Exception:
            return False

    async def clear_ips(self, username: str) -> bool:
        return True

    async def delete_user(self, username: str, inbound_id: str = "", client_uuid: str = "") -> bool:
        try:
            async with self._client() as client:
                resp = await client.request(
                    "DELETE",
                    self._endpoint_url(),
                    json={"actions": "user_delete", "username": username},
                )
                if resp.status_code == 200:
                    b = resp.json() if "json" in resp.headers.get("content-type", "") else {"status": True}
                    return bool(b.get("status", True))
                return False
        except Exception:
            return False
