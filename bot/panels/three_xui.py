"""Sanaei 3X-UI Panel Driver - Supports BOTH v3 Modern (/panel/api/clients/*) and v2 Legacy (/panel/api/inbounds/*)."""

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


class ThreeXUIPanelDriver(BasePanelDriver):
    """Dual-generation Sanaei 3X-UI driver (API Token / Bearer v3 + Cookie Login v2/v3)."""

    def __init__(self, panel_row: dict[str, Any], transport: httpx.AsyncBaseTransport | None = None) -> None:
        super().__init__(panel_row)
        self._transport = transport

    def _client(self) -> httpx.AsyncClient:
        headers = {"Accept": "application/json"}
        if self.api_token:
            headers["Authorization"] = f"Bearer {self.api_token}"
        return httpx.AsyncClient(
            base_url=self.base_url,
            headers=headers,
            verify=False,
            timeout=20.0,
            follow_redirects=True,
            transport=self._transport,
        )

    async def _login_if_needed(self, client: httpx.AsyncClient) -> None:
        if self.api_token:
            return
        # Fetch CSRF cookie/header first if v3 requires it
        try:
            init_r = await client.get("/")
            csrf = init_r.headers.get("X-CSRF-Token") or client.cookies.get("csrf_token") or ""
            if csrf:
                client.headers["X-CSRF-Token"] = csrf
        except Exception:
            pass
        resp = await client.post(
            "/login",
            data={"username": self.username, "password": self.password},
        )
        resp.raise_for_status()
        body = resp.json() if "json" in resp.headers.get("content-type", "") else {}
        if isinstance(body, dict) and body.get("success") is False:
            raise ValueError(body.get("msg") or "نام کاربری یا رمز عبور پنل 3X-UI اشتباه است.")

    def _parse_inbound_ids(self, inbound_id: str) -> list[int]:
        raw = inbound_id.strip() if inbound_id else self.default_inbound_id
        ids = []
        for p in raw.replace("[", "").replace("]", "").split(","):
            p = p.strip()
            if p.isdigit():
                ids.append(int(p))
        return ids or [1]

    def _build_sub_url(self, sub_id: str) -> str:
        if not sub_id:
            return ""
        if self.sub_base_url:
            return f"{self.sub_base_url}/{sub_id}"
        return f"{self.base_url}/sub/{sub_id}"

    async def test_connection(self) -> PanelHealth:
        t0 = time.perf_counter()
        try:
            async with self._client() as client:
                await self._login_if_needed(client)
                resp = await client.get("/panel/api/inbounds/list")
                resp.raise_for_status()
                body = resp.json()
                if not body.get("success"):
                    return PanelHealth(ok=False, message=str(body.get("msg") or "پاسخ نامعتبر از 3X-UI"))
                ping_ms = int((time.perf_counter() - t0) * 1000)

                online_count = 0
                try:
                    on_r = await client.post("/panel/api/inbounds/onlines")
                    if on_r.status_code == 200 and isinstance(on_r.json().get("obj"), list):
                        online_count = len(on_r.json()["obj"])
                except Exception:
                    pass

                mode = "3X-UI v3 Token" if self.api_token else "3X-UI Session"
                return PanelHealth(
                    ok=True,
                    ping_ms=ping_ms,
                    message="اتصال به پنل 3X-UI برقرار است ✅",
                    mode=mode,
                    online_count=online_count,
                )
        except Exception as exc:
            return PanelHealth(ok=False, message=f"خطا در اتصال به 3X-UI: {exc}")

    async def list_inbounds_or_groups(self) -> list[dict[str, Any]]:
        try:
            async with self._client() as client:
                await self._login_if_needed(client)
                resp = await client.get("/panel/api/inbounds/list")
                if resp.status_code == 200:
                    obj = resp.json().get("obj") or []
                    return [
                        {
                            "id": str(ib.get("id")),
                            "name": f"{ib.get('remark', 'Inbound')} ({ib.get('protocol', '')}:{ib.get('port', '')})",
                            "protocol": str(ib.get("protocol", "vless")),
                            "raw": ib,
                        }
                        for ib in obj
                        if isinstance(ib, dict) and ib.get("enable", True)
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
        inbound_ids = self._parse_inbound_ids(inbound_id)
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
                await self._login_if_needed(client)

                # 1) Try Modern 3X-UI v3 /panel/api/clients/add first
                v3_payload = {
                    "client": {
                        "id": client_uuid,
                        "email": username,
                        "totalGB": total_bytes,
                        "expiryTime": expiry_ms,
                        "tgId": 0,
                        "limitIp": max(0, int(ip_limit)),
                        "enable": True,
                        "subId": sub_id,
                        "comment": note,
                    },
                    "inboundIds": inbound_ids,
                }
                r_v3 = await client.post("/panel/api/clients/add", json=v3_payload)
                used_v3 = False
                if r_v3.status_code == 200 and "json" in r_v3.headers.get("content-type", ""):
                    j3 = r_v3.json()
                    if j3.get("success"):
                        used_v3 = True

                # 2) Fallback to 3X-UI v2 /panel/api/inbounds/addClient
                if not used_v3:
                    primary_inbound = inbound_ids[0]
                    ib_resp = await client.get(f"/panel/api/inbounds/get/{primary_inbound}")
                    flow = ""
                    if ib_resp.status_code == 200:
                        ib_obj = ib_resp.json().get("obj") or {}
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
                        "reset": 0,
                    }
                    v2_payload = {
                        "id": primary_inbound,
                        "settings": json.dumps({"clients": [client_entry]}),
                    }
                    r_v2 = await client.post("/panel/api/inbounds/addClient", json=v2_payload)
                    if r_v2.status_code >= 400:
                        return ProvisionResult(success=False, error=f"3X-UI HTTP {r_v2.status_code}")
                    j2 = r_v2.json()
                    if not j2.get("success"):
                        return ProvisionResult(success=False, error=str(j2.get("msg") or "خطا در ساخت کلاینت 3X-UI"))

                # Fetch generated links (try v3 links endpoint first, then build from inbound)
                configs: list[str] = []
                if used_v3:
                    lr = await client.get(f"/panel/api/clients/links/{quote(username)}")
                    if lr.status_code == 200 and isinstance(lr.json().get("obj"), list):
                        for item in lr.json()["obj"]:
                            if isinstance(item, str):
                                configs.append(item)
                            elif isinstance(item, dict) and item.get("link"):
                                configs.append(str(item["link"]))

                if not configs:
                    host = extract_host_from_url(self.base_url)
                    for ib_id in inbound_ids:
                        ibr = await client.get(f"/panel/api/inbounds/get/{ib_id}")
                        if ibr.status_code == 200 and isinstance(ibr.json().get("obj"), dict):
                            ib_data = ibr.json()["obj"]
                            link = build_config_link_from_inbound(
                                ib_data,
                                {"id": client_uuid, "password": client_uuid.replace("-", "")[:16], "email": username},
                                host,
                            )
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
                await self._login_if_needed(client)
                # Try v3 /panel/api/clients/get/{email}
                r3 = await client.get(f"/panel/api/clients/get/{quote(username)}")
                if r3.status_code == 200 and "json" in r3.headers.get("content-type", ""):
                    j3 = r3.json()
                    if j3.get("success") and j3.get("obj"):
                        obj = j3["obj"]
                        up = int(obj.get("up") or 0)
                        down = int(obj.get("down") or 0)
                        exp_ms = int(obj.get("expiryTime") or 0)
                        exp_ts = (exp_ms // 1000) if exp_ms > 0 else 0
                        sub_id = str(obj.get("subId") or "")
                        return PanelUserStats(
                            exists=True,
                            username=username,
                            enabled=bool(obj.get("enable", True)),
                            used_bytes=up + down,
                            total_bytes=int(obj.get("totalGB") or obj.get("total") or 0),
                            expire_ts=exp_ts,
                            subscription_url=self._build_sub_url(sub_id) if sub_id else "",
                        )

                # Fallback to v2 /panel/api/inbounds/getClientTraffics/{email}
                r2 = await client.get(f"/panel/api/inbounds/getClientTraffics/{quote(username)}")
                if r2.status_code == 200:
                    j2 = r2.json()
                    if j2.get("success") and j2.get("obj"):
                        obj = j2["obj"]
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

    async def _find_client_in_inbound(
        self, client: httpx.AsyncClient, username: str, inbound_id: str
    ) -> tuple[int, dict[str, Any] | None]:
        ids = self._parse_inbound_ids(inbound_id)
        for ib_id in ids:
            r = await client.get(f"/panel/api/inbounds/get/{ib_id}")
            if r.status_code == 200 and isinstance(r.json().get("obj"), dict):
                ib = r.json()["obj"]
                settings = json.loads(ib.get("settings") or "{}") if isinstance(ib.get("settings"), str) else (ib.get("settings") or {})
                for c in settings.get("clients") or []:
                    if c.get("email") == username:
                        return ib_id, c
        return ids[0], None

    async def extend_user(
        self,
        username: str,
        add_gb: float = 0.0,
        add_days: int = 0,
        inbound_id: str = "",
        client_uuid: str = "",
    ) -> tuple[bool, str]:
        stats = await self.get_user(username, inbound_id, client_uuid)
        if not stats.exists:
            return False, "کاربر در پنل 3X-UI یافت نشد."

        now_ms = int(time.time() * 1000)
        cur_exp_ms = stats.expire_ts * 1000 if stats.expire_ts > 0 else 0
        base_ms = max(now_ms, cur_exp_ms) if cur_exp_ms > 0 else now_ms
        new_exp_ms = (base_ms + int(add_days) * 86_400_000) if add_days > 0 else cur_exp_ms
        new_total = stats.total_bytes + int(round(add_gb * (1024 ** 3))) if add_gb > 0 else stats.total_bytes

        try:
            async with self._client() as client:
                await self._login_if_needed(client)
                # Try v3 update first
                r3 = await client.post(
                    f"/panel/api/clients/update/{quote(username)}",
                    json={"email": username, "totalGB": new_total, "expiryTime": new_exp_ms, "enable": True},
                )
                if r3.status_code == 200 and "json" in r3.headers.get("content-type", "") and r3.json().get("success"):
                    return True, ""

                # Fallback v2 updateClient/{uuid}
                ib_id, existing_c = await self._find_client_in_inbound(client, username, inbound_id)
                if not existing_c:
                    return False, "اطلاعات کلاینت در Inbound یافت نشد."
                existing_c["totalGB"] = new_total
                existing_c["expiryTime"] = new_exp_ms
                existing_c["enable"] = True
                cid = existing_c.get("id") or existing_c.get("password") or client_uuid
                r2 = await client.post(
                    f"/panel/api/inbounds/updateClient/{cid}",
                    json={"id": ib_id, "settings": json.dumps({"clients": [existing_c]})},
                )
                if r2.status_code == 200 and r2.json().get("success"):
                    return True, ""
                return False, "بروزرسانی کلاینت در 3X-UI ناموفق بود."
        except Exception as exc:
            return False, str(exc)

    async def reset_traffic(self, username: str, inbound_id: str = "") -> bool:
        try:
            async with self._client() as client:
                await self._login_if_needed(client)
                r3 = await client.post(f"/panel/api/clients/resetTraffic/{quote(username)}")
                if r3.status_code == 200 and "json" in r3.headers.get("content-type", "") and r3.json().get("success"):
                    return True
                ib_id = self._parse_inbound_ids(inbound_id)[0]
                r2 = await client.post(f"/panel/api/inbounds/{ib_id}/resetClientTraffic/{quote(username)}")
                return r2.status_code == 200 and bool(r2.json().get("success"))
        except Exception:
            return False

    async def revoke_sub(self, username: str, inbound_id: str = "", client_uuid: str = "") -> ProvisionResult:
        new_uuid = str(uuid.uuid4())
        new_sub_id = generate_sub_id(16)
        try:
            async with self._client() as client:
                await self._login_if_needed(client)
                ib_id, existing_c = await self._find_client_in_inbound(client, username, inbound_id)
                if existing_c:
                    old_cid = existing_c.get("id") or existing_c.get("password") or client_uuid
                    existing_c["id"] = new_uuid
                    existing_c["subId"] = new_sub_id
                    r2 = await client.post(
                        f"/panel/api/inbounds/updateClient/{old_cid}",
                        json={"id": ib_id, "settings": json.dumps({"clients": [existing_c]})},
                    )
                    if r2.status_code == 200 and r2.json().get("success"):
                        host = extract_host_from_url(self.base_url)
                        ibr = await client.get(f"/panel/api/inbounds/get/{ib_id}")
                        configs = []
                        if ibr.status_code == 200 and isinstance(ibr.json().get("obj"), dict):
                            link = build_config_link_from_inbound(ibr.json()["obj"], existing_c, host)
                            if link:
                                configs.append(link)
                        return ProvisionResult(
                            success=True,
                            username=username,
                            client_uuid=new_uuid,
                            sub_id=new_sub_id,
                            subscription_url=self._build_sub_url(new_sub_id),
                            configs=configs,
                        )
                # Try v3 update subId
                r3 = await client.post(
                    f"/panel/api/clients/update/{quote(username)}",
                    json={"email": username, "subId": new_sub_id, "id": new_uuid},
                )
                if r3.status_code == 200 and r3.json().get("success"):
                    return ProvisionResult(
                        success=True,
                        username=username,
                        client_uuid=new_uuid,
                        sub_id=new_sub_id,
                        subscription_url=self._build_sub_url(new_sub_id),
                    )
                return ProvisionResult(success=False, error="امکان تغییر لینک در پنل 3X-UI وجود نداشت.")
        except Exception as exc:
            return ProvisionResult(success=False, error=str(exc))

    async def toggle_user(self, username: str, enable: bool, inbound_id: str = "", client_uuid: str = "") -> bool:
        try:
            async with self._client() as client:
                await self._login_if_needed(client)
                r3 = await client.post(
                    f"/panel/api/clients/update/{quote(username)}",
                    json={"email": username, "enable": enable},
                )
                if r3.status_code == 200 and "json" in r3.headers.get("content-type", "") and r3.json().get("success"):
                    return True
                ib_id, existing_c = await self._find_client_in_inbound(client, username, inbound_id)
                if not existing_c:
                    return False
                existing_c["enable"] = enable
                cid = existing_c.get("id") or existing_c.get("password") or client_uuid
                r2 = await client.post(
                    f"/panel/api/inbounds/updateClient/{cid}",
                    json={"id": ib_id, "settings": json.dumps({"clients": [existing_c]})},
                )
                return r2.status_code == 200 and bool(r2.json().get("success"))
        except Exception:
            return False

    async def clear_ips(self, username: str) -> bool:
        try:
            async with self._client() as client:
                await self._login_if_needed(client)
                for path in (
                    f"/panel/api/clients/clearIps/{quote(username)}",
                    f"/panel/api/inbounds/clearClientIps/{quote(username)}",
                ):
                    r = await client.post(path)
                    if r.status_code == 200:
                        return True
        except Exception:
            pass
        return False

    async def delete_user(self, username: str, inbound_id: str = "", client_uuid: str = "") -> bool:
        try:
            async with self._client() as client:
                await self._login_if_needed(client)
                r3 = await client.post(f"/panel/api/clients/delete/{quote(username)}")
                if r3.status_code == 200 and "json" in r3.headers.get("content-type", "") and r3.json().get("success"):
                    return True
                ib_id, existing_c = await self._find_client_in_inbound(client, username, inbound_id)
                cid = (existing_c or {}).get("id") or (existing_c or {}).get("password") or client_uuid
                if not cid:
                    return False
                r2 = await client.post(f"/panel/api/inbounds/{ib_id}/delClient/{cid}")
                return r2.status_code == 200 and bool(r2.json().get("success"))
        except Exception:
            return False

    async def get_online_users(self) -> list[str]:
        try:
            async with self._client() as client:
                await self._login_if_needed(client)
                r = await client.post("/panel/api/inbounds/onlines")
                if r.status_code == 200 and isinstance(r.json().get("obj"), list):
                    return [str(x) for x in r.json()["obj"]]
        except Exception:
            pass
        return []
