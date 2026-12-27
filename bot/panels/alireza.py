"""Alireza X-UI Panel Driver - Native integration with /xui/API/inbounds/* & /xui/inbound/*."""

from __future__ import annotations

import json
import time
import uuid
from typing import Any
from urllib.parse import quote

import httpx

from bot.panels.base import BasePanelDriver, PanelHealth, PanelUserStats, ProvisionResult
from bot.utils.link_builder import build_config_link_from_inbound, extract_host_from_url
from bot.utils.security import generate_sub_id


class AlirezaPanelDriver(BasePanelDriver):
    """Connects to Alireza X-UI panel (/login + /xui/API/inbounds/* with /xui/inbound/* fallback)."""

    def __init__(self, panel_row: dict[str, Any], transport: httpx.AsyncBaseTransport | None = None) -> None:
        super().__init__(panel_row)
        self._transport = transport

    def _client(self) -> httpx.AsyncClient:
        return httpx.AsyncClient(
            base_url=self.base_url,
            headers={"Accept": "application/json"},
            verify=False,
            timeout=20.0,
            follow_redirects=True,
            transport=self._transport,
        )

    async def _login(self, client: httpx.AsyncClient) -> None:
        resp = await client.post(
            "/login",
            data={"username": self.username, "password": self.password},
        )
        resp.raise_for_status()
        if "json" in resp.headers.get("content-type", ""):
            body = resp.json()
            if isinstance(body, dict) and body.get("success") is False:
                raise ValueError(body.get("msg") or "احراز هویت پنل علیرضا ناموفق بود.")

    def _inbound_id_int(self, inbound_id: str) -> int:
        raw = (inbound_id or self.default_inbound_id or "1").split(",")[0].strip()
        return int(raw) if raw.isdigit() else 1

    def _build_sub_url(self, sub_id: str) -> str:
        if not sub_id:
            return ""
        if self.sub_base_url:
            return f"{self.sub_base_url}/{sub_id}"
        return f"{self.base_url}/sub/{sub_id}"

    async def _fetch_inbounds_raw(self, client: httpx.AsyncClient) -> list[dict[str, Any]]:
        for method, path in (("GET", "/xui/API/inbounds/"), ("POST", "/xui/inbound/list")):
            r = await client.request(method, path)
            if r.status_code == 200 and "json" in r.headers.get("content-type", ""):
                body = r.json()
                if body.get("success") and isinstance(body.get("obj"), list):
                    return body["obj"]
        return []

    async def _fetch_single_inbound(self, client: httpx.AsyncClient, ib_id: int) -> dict[str, Any] | None:
        r = await client.get(f"/xui/API/inbounds/get/{ib_id}")
        if r.status_code == 200 and "json" in r.headers.get("content-type", ""):
            b = r.json()
            if b.get("success") and isinstance(b.get("obj"), dict):
                return b["obj"]
        for ib in await self._fetch_inbounds_raw(client):
            if int(ib.get("id", 0)) == ib_id:
                return ib
        return None

    async def test_connection(self) -> PanelHealth:
        t0 = time.perf_counter()
        try:
            async with self._client() as client:
                await self._login(client)
                inbounds = await self._fetch_inbounds_raw(client)
                ping_ms = int((time.perf_counter() - t0) * 1000)

                online_count = 0
                try:
                    on_r = await client.post("/xui/API/inbounds/onlines")
                    if on_r.status_code == 200 and isinstance(on_r.json().get("obj"), list):
                        online_count = len(on_r.json()["obj"])
                except Exception:
                    pass

                return PanelHealth(
                    ok=True,
                    ping_ms=ping_ms,
                    message=f"اتصال به پنل علیرضا برقرار است ✅ ({len(inbounds)} اینباند)",
                    mode="Alireza X-UI API",
                    online_count=online_count,
                )
        except Exception as exc:
            return PanelHealth(ok=False, message=f"خطا در اتصال به پنل علیرضا: {exc}")

    async def list_inbounds_or_groups(self) -> list[dict[str, Any]]:
        try:
            async with self._client() as client:
                await self._login(client)
                inbounds = await self._fetch_inbounds_raw(client)
                return [
                    {
                        "id": str(ib.get("id")),
                        "name": f"{ib.get('remark', 'Inbound')} ({ib.get('protocol', '')}:{ib.get('port', '')})",
                        "protocol": str(ib.get("protocol", "vless")),
                        "raw": ib,
                    }
                    for ib in inbounds
                    if isinstance(ib, dict) and ib.get("enable", True)
                ]
        except Exception:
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
        ib_id = self._inbound_id_int(inbound_id)
        total_bytes = int(round(traffic_gb * (1024 ** 3))) if traffic_gb > 0 else 0
        now_ms = int(time.time() * 1000)
        if duration_days <= 0:
            expiry_ms = 0
            expire_ts = 0
        elif on_hold:
            expiry_ms = -int(duration_days) * 86_400_000
            expire_ts = int(time.time()) + int(duration_days) * 86400
        else:
            expiry_ms = now_ms + int(duration_days) * 86_400_000
            expire_ts = expiry_ms // 1000

        client_uuid = str(uuid.uuid4())
        sub_id = generate_sub_id(16)

        try:
            async with self._client() as client:
                await self._login(client)
                ib_obj = await self._fetch_single_inbound(client, ib_id)
                flow = ""
                if ib_obj:
                    stream = ib_obj.get("streamSettings")
                    if isinstance(stream, str) and "reality" in stream and "tcp" in stream:
                        flow = "xtls-rprx-vision"

                client_entry = {
                    "id": client_uuid,
                    "password": client_uuid.replace("-", "")[:16],
                    "flow": flow,
                    "email": username,
                    "limitIp": max(0, int(ip_limit)),
                    "totalGB": total_bytes,
                    "expiryTime": expiry_ms,
                    "enable": True,
                    "tgId": "",
                    "subId": sub_id,
                    "comment": note,
                }
                payload = {"id": ib_id, "settings": json.dumps({"clients": [client_entry]})}

                ok = False
                last_err = ""
                for path in ("/xui/API/inbounds/addClient", "/xui/inbound/addClient"):
                    r = await client.post(path, json=payload)
                    if r.status_code == 200 and "json" in r.headers.get("content-type", ""):
                        jb = r.json()
                        if jb.get("success"):
                            ok = True
                            break
                        last_err = str(jb.get("msg") or "")
                    else:
                        last_err = f"HTTP {r.status_code}"

                if not ok:
                    return ProvisionResult(success=False, error=f"خطای پنل علیرضا: {last_err}")

                configs: list[str] = []
                if ib_obj:
                    host = extract_host_from_url(self.base_url)
                    link = build_config_link_from_inbound(ib_obj, client_entry, host)
                    if link:
                        configs.append(link)

                return ProvisionResult(
                    success=True,
                    username=username,
                    client_uuid=client_uuid,
                    sub_id=sub_id,
                    subscription_url=self._build_sub_url(sub_id),
                    configs=configs,
                    expire_ts=expire_ts,
                    traffic_bytes=total_bytes,
                )
        except Exception as exc:
            return ProvisionResult(success=False, error=str(exc))

    async def get_user(self, username: str, inbound_id: str = "", client_uuid: str = "") -> PanelUserStats:
        try:
            async with self._client() as client:
                await self._login(client)
                for path in (
                    f"/xui/API/inbounds/getClientTraffics/{quote(username)}",
                    f"/xui/inbound/getClientTraffics/{quote(username)}",
                ):
                    r = await client.get(path)
                    if r.status_code == 200 and "json" in r.headers.get("content-type", ""):
                        jb = r.json()
                        if jb.get("success") and jb.get("obj"):
                            obj = jb["obj"]
                            up = int(obj.get("up") or 0)
                            down = int(obj.get("down") or 0)
                            exp_ms = int(obj.get("expiryTime") or 0)
                            exp_ts = (exp_ms // 1000) if exp_ms > 0 else 0
                            return PanelUserStats(
                                exists=True,
                                username=username,
                                enabled=bool(obj.get("enable", True)),
                                used_bytes=up + down,
                                total_bytes=int(obj.get("total") or 0),
                                expire_ts=exp_ts,
                            )
                return PanelUserStats(exists=False, username=username, error="کاربر یافت نشد")
        except Exception as exc:
            return PanelUserStats(exists=False, username=username, error=str(exc))

    async def _find_client_entry(
        self, client: httpx.AsyncClient, username: str, inbound_id: str
    ) -> tuple[int, dict[str, Any] | None, dict[str, Any] | None]:
        ib_id = self._inbound_id_int(inbound_id)
        ib = await self._fetch_single_inbound(client, ib_id)
        if ib:
            s = json.loads(ib.get("settings") or "{}") if isinstance(ib.get("settings"), str) else (ib.get("settings") or {})
            for c in s.get("clients") or []:
                if c.get("email") == username:
                    return ib_id, c, ib
        for cand in await self._fetch_inbounds_raw(client):
            s = json.loads(cand.get("settings") or "{}") if isinstance(cand.get("settings"), str) else (cand.get("settings") or {})
            for c in s.get("clients") or []:
                if c.get("email") == username:
                    return int(cand.get("id", ib_id)), c, cand
        return ib_id, None, None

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
                await self._login(client)
                ib_id, entry, _ = await self._find_client_entry(client, username, inbound_id)
                if not entry:
                    return False, "کاربر در پنل علیرضا یافت نشد."

                now_ms = int(time.time() * 1000)
                cur_exp = int(entry.get("expiryTime") or 0)
                base_ms = max(now_ms, cur_exp) if cur_exp > 0 else now_ms
                if add_days > 0:
                    entry["expiryTime"] = base_ms + int(add_days) * 86_400_000
                if add_gb > 0:
                    entry["totalGB"] = int(entry.get("totalGB") or 0) + int(round(add_gb * (1024 ** 3)))
                entry["enable"] = True

                cid = entry.get("id") or entry.get("password") or client_uuid
                payload = {"id": ib_id, "settings": json.dumps({"clients": [entry]})}
                for path in (f"/xui/API/inbounds/updateClient/{cid}", f"/xui/inbound/updateClient/{cid}"):
                    r = await client.post(path, json=payload)
                    if r.status_code == 200 and r.json().get("success"):
                        return True, ""
                return False, "خطا در تمدید کاربر روی پنل علیرضا"
        except Exception as exc:
            return False, str(exc)

    async def reset_traffic(self, username: str, inbound_id: str = "") -> bool:
        ib_id = self._inbound_id_int(inbound_id)
        try:
            async with self._client() as client:
                await self._login(client)
                for path in (
                    f"/xui/API/inbounds/{ib_id}/resetClientTraffic/{quote(username)}",
                    f"/xui/inbound/{ib_id}/resetClientTraffic/{quote(username)}",
                ):
                    r = await client.post(path)
                    if r.status_code == 200 and r.json().get("success"):
                        return True
        except Exception:
            pass
        return False

    async def revoke_sub(self, username: str, inbound_id: str = "", client_uuid: str = "") -> ProvisionResult:
        new_uuid = str(uuid.uuid4())
        new_sub = generate_sub_id(16)
        try:
            async with self._client() as client:
                await self._login(client)
                ib_id, entry, ib_obj = await self._find_client_entry(client, username, inbound_id)
                if not entry:
                    return ProvisionResult(success=False, error="کلاینت در پنل علیرضا یافت نشد.")
                old_cid = entry.get("id") or entry.get("password") or client_uuid
                entry["id"] = new_uuid
                entry["subId"] = new_sub
                payload = {"id": ib_id, "settings": json.dumps({"clients": [entry]})}
                for path in (f"/xui/API/inbounds/updateClient/{old_cid}", f"/xui/inbound/updateClient/{old_cid}"):
                    r = await client.post(path, json=payload)
                    if r.status_code == 200 and r.json().get("success"):
                        configs = []
                        if ib_obj:
                            link = build_config_link_from_inbound(ib_obj, entry, extract_host_from_url(self.base_url))
                            if link:
                                configs.append(link)
                        return ProvisionResult(
                            success=True,
                            username=username,
                            client_uuid=new_uuid,
                            sub_id=new_sub,
                            subscription_url=self._build_sub_url(new_sub),
                            configs=configs,
                        )
                return ProvisionResult(success=False, error="تغییر لینک در پنل علیرضا ناموفق بود.")
        except Exception as exc:
            return ProvisionResult(success=False, error=str(exc))

    async def toggle_user(self, username: str, enable: bool, inbound_id: str = "", client_uuid: str = "") -> bool:
        try:
            async with self._client() as client:
                await self._login(client)
                ib_id, entry, _ = await self._find_client_entry(client, username, inbound_id)
                if not entry:
                    return False
                entry["enable"] = enable
                cid = entry.get("id") or entry.get("password") or client_uuid
                payload = {"id": ib_id, "settings": json.dumps({"clients": [entry]})}
                for path in (f"/xui/API/inbounds/updateClient/{cid}", f"/xui/inbound/updateClient/{cid}"):
                    r = await client.post(path, json=payload)
                    if r.status_code == 200 and r.json().get("success"):
                        return True
        except Exception:
            pass
        return False

    async def clear_ips(self, username: str) -> bool:
        try:
            async with self._client() as client:
                await self._login(client)
                r = await client.post(f"/xui/API/inbounds/clearClientIps/{quote(username)}")
                return r.status_code == 200
        except Exception:
            return False

    async def delete_user(self, username: str, inbound_id: str = "", client_uuid: str = "") -> bool:
        try:
            async with self._client() as client:
                await self._login(client)
                ib_id, entry, _ = await self._find_client_entry(client, username, inbound_id)
                cid = (entry or {}).get("id") or (entry or {}).get("password") or client_uuid
                if not cid:
                    return False
                for path in (
                    f"/xui/API/inbounds/{ib_id}/delClient/{cid}",
                    f"/xui/inbound/{ib_id}/delClient/{cid}",
                ):
                    r = await client.post(path)
                    if r.status_code == 200 and r.json().get("success"):
                        return True
        except Exception:
            pass
        return False

    async def get_online_users(self) -> list[str]:
        try:
            async with self._client() as client:
                await self._login(client)
                r = await client.post("/xui/API/inbounds/onlines")
                if r.status_code == 200 and isinstance(r.json().get("obj"), list):
                    return [str(x) for x in r.json()["obj"]]
        except Exception:
            pass
        return []
