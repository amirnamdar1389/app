"""Automated unit & integration tests for all 4 VPN Panel Drivers (Pasargad, 3X-UI, Alireza, Mirza)."""

from __future__ import annotations

import json
import httpx
import pytest

from bot.panels.alireza import AlirezaPanelDriver
from bot.panels.mirza import MirzaPanelDriver
from bot.panels.pasargad import PasargadPanelDriver
from bot.panels.three_xui import ThreeXUIPanelDriver


@pytest.mark.asyncio
async def test_pasargad_driver_full_lifecycle() -> None:
    def handler(request: httpx.Request) -> httpx.Response:
        path = request.url.path
        if path == "/api/admin/token":
            return httpx.Response(200, json={"access_token": "pg_tok_123"})
        if path == "/api/admin":
            return httpx.Response(200, json={"username": "admin"})
        if path == "/api/system":
            return httpx.Response(200, json={"online_users": 14})
        if path.startswith("/api/groups"):
            return httpx.Response(200, json={"groups": [{"id": 1, "name": "VIP Group"}]})
        if path == "/api/user" and request.method == "POST":
            body = json.loads(request.content.decode())
            return httpx.Response(
                200,
                json={
                    "id": 99,
                    "username": body["username"],
                    "subscription_url": "/sub/pgsubtoken99",
                    "links": ["vless://uuid@de.example.com:443?security=reality#Pasargad"],
                },
            )
        if path == "/api/user/customer_01" and request.method == "GET":
            return httpx.Response(
                200,
                json={
                    "username": "customer_01",
                    "status": "active",
                    "used_traffic": 1073741824,
                    "data_limit": 53687091200,
                    "expire": 1800000000,
                    "subscription_url": "/sub/pgsubtoken99",
                },
            )
        if path == "/api/user/customer_01" and request.method == "PUT":
            return httpx.Response(200, json={"status": "active"})
        if path == "/api/user/customer_01" and request.method == "DELETE":
            return httpx.Response(200, json={"detail": "deleted"})
        return httpx.Response(404)

    drv = PasargadPanelDriver(
        {
            "url": "https://pg.example.com",
            "username": "admin",
            "password": "secret",
            "panel_type": "pasargad",
        },
        transport=httpx.MockTransport(handler),
    )
    h = await drv.test_connection()
    assert h.ok is True
    assert h.online_count == 14

    groups = await drv.list_inbounds_or_groups()
    assert len(groups) == 1 and groups[0]["id"] == "1"

    res = await drv.create_user("customer_01", traffic_gb=50, duration_days=30, ip_limit=2)
    assert res.success is True
    assert res.subscription_url == "https://pg.example.com/sub/pgsubtoken99"
    assert len(res.configs) == 1

    st = await drv.get_user("customer_01")
    assert st.exists is True
    assert st.used_bytes == 1073741824

    ok_ext, _ = await drv.extend_user("customer_01", add_gb=10, add_days=15)
    assert ok_ext is True
    assert await drv.delete_user("customer_01") is True


@pytest.mark.asyncio
async def test_3xui_driver_v3_and_link_builder() -> None:
    def handler(request: httpx.Request) -> httpx.Response:
        path = request.url.path
        if path == "/panel/api/inbounds/list":
            return httpx.Response(
                200,
                json={"success": True, "obj": [{"id": 3, "remark": "DE-VLESS", "protocol": "vless", "port": 443, "enable": True}]},
            )
        if path == "/panel/api/inbounds/onlines":
            return httpx.Response(200, json={"success": True, "obj": ["u1", "u2"]})
        if path == "/panel/api/clients/add":
            return httpx.Response(200, json={"success": True, "msg": "Client added"})
        if path.startswith("/panel/api/clients/links/"):
            return httpx.Response(200, json={"success": True, "obj": ["vless://1111@de.example.com:443#3XUI"]})
        if path.startswith("/panel/api/clients/get/"):
            return httpx.Response(
                200,
                json={"success": True, "obj": {"enable": True, "up": 500, "down": 1500, "totalGB": 100000, "expiryTime": 1800000000000, "subId": "sub123"}},
            )
        return httpx.Response(404)

    drv = ThreeXUIPanelDriver(
        {
            "url": "https://xui.example.com:2053",
            "sub_url": "https://sub.example.com/sub",
            "api_token": "bearer_token_v3",
            "default_inbound_id": "3",
            "panel_type": "3xui",
        },
        transport=httpx.MockTransport(handler),
    )
    h = await drv.test_connection()
    assert h.ok is True
    assert h.online_count == 2

    res = await drv.create_user("alice_xui", traffic_gb=30, duration_days=30, inbound_id="3", ip_limit=2)
    assert res.success is True
    assert res.subscription_url.startswith("https://sub.example.com/sub/")
    assert res.configs == ["vless://1111@de.example.com:443#3XUI"]

    st = await drv.get_user("alice_xui")
    assert st.exists is True
    assert st.used_bytes == 2000


@pytest.mark.asyncio
async def test_alireza_driver_full_flow() -> None:
    inbound_sample = {
        "id": 1,
        "remark": "TR-Reality",
        "protocol": "vless",
        "port": 8443,
        "enable": True,
        "settings": json.dumps({"clients": [{"id": "uuid-old", "email": "reza_tr", "totalGB": 10000, "expiryTime": 0}], "encryption": "none"}),
        "streamSettings": json.dumps(
            {
                "network": "tcp",
                "security": "reality",
                "realitySettings": {
                    "serverNames": ["www.samsung.com"],
                    "shortIds": ["a1b2"],
                    "settings": {"publicKey": "PUBKEY123", "fingerprint": "chrome"},
                },
            }
        ),
    }

    def handler(request: httpx.Request) -> httpx.Response:
        path = request.url.path
        if path == "/login":
            return httpx.Response(200, json={"success": True})
        if path == "/xui/API/inbounds/":
            return httpx.Response(200, json={"success": True, "obj": [inbound_sample]})
        if path == "/xui/API/inbounds/get/1":
            return httpx.Response(200, json={"success": True, "obj": inbound_sample})
        if path == "/xui/API/inbounds/addClient":
            return httpx.Response(200, json={"success": True})
        if path.startswith("/xui/API/inbounds/getClientTraffics/"):
            return httpx.Response(200, json={"success": True, "obj": {"enable": True, "up": 100, "down": 200, "total": 50000, "expiryTime": 0}})
        if path.startswith("/xui/API/inbounds/updateClient/"):
            return httpx.Response(200, json={"success": True})
        return httpx.Response(404)

    drv = AlirezaPanelDriver(
        {
            "url": "http://tr.example.com:54321",
            "username": "admin",
            "password": "123",
            "default_inbound_id": "1",
            "panel_type": "alireza",
        },
        transport=httpx.MockTransport(handler),
    )
    assert (await drv.test_connection()).ok is True
    res = await drv.create_user("reza_tr", traffic_gb=40, duration_days=30)
    assert res.success is True
    assert res.configs and res.configs[0].startswith("vless://")
    assert "pbk=PUBKEY123" in res.configs[0]

    ok_ext, _ = await drv.extend_user("reza_tr", add_gb=10, add_days=10)
    assert ok_ext is True


@pytest.mark.asyncio
async def test_mirza_driver_full_flow() -> None:
    def handler(request: httpx.Request) -> httpx.Response:
        q = str(request.url.query)
        if "actions=list_panel" in q:
            return httpx.Response(200, json={"status": True, "obj": [{"id": "de1", "name": "Mirza Germany"}]})
        if "actions=get_user_data" in q:
            return httpx.Response(
                200,
                json={
                    "status": True,
                    "obj": {
                        "user": {
                            "status": "active",
                            "username": "mirza_u1",
                            "used_traffic": 4096,
                            "data_limit": 10737418240,
                            "expire": 1800000000,
                            "subscription_url": "https://mirza.example.com/sub/inv99",
                            "links": ["vless://mirza@host:443#Mirza"],
                        }
                    },
                },
            )
        if request.method == "POST":
            body = json.loads(request.content.decode())
            assert body["actions"] == "user_create"
            return httpx.Response(
                200,
                json={
                    "status": True,
                    "obj": {
                        "username": body["username"],
                        "subscription_url": "https://mirza.example.com/sub/inv99",
                        "links": ["vless://mirza@host:443#Mirza"],
                    },
                },
            )
        if request.method in ("PUT", "DELETE"):
            return httpx.Response(200, json={"status": True})
        return httpx.Response(404)

    drv = MirzaPanelDriver(
        {
            "url": "https://mirza.example.com/api/service.php",
            "api_token": "mirza_secret_token",
            "default_inbound_id": "de1",
            "panel_type": "mirza",
        },
        transport=httpx.MockTransport(handler),
    )
    assert (await drv.test_connection()).ok is True
    res = await drv.create_user("mirza_u1", traffic_gb=25, duration_days=30)
    assert res.success is True
    assert res.subscription_url == "https://mirza.example.com/sub/inv99"

    ok_ext, _ = await drv.extend_user("mirza_u1", add_gb=5, add_days=10)
    assert ok_ext is True
    assert await drv.delete_user("mirza_u1") is True
