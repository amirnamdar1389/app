"""Xray share-link generator (VLESS, VMess, Trojan, Shadowsocks, Reality/TLS/WS/gRPC/XHTTP)."""

from __future__ import annotations

import base64
import json
from typing import Any
from urllib.parse import quote, urlencode, urlparse


def extract_host_from_url(panel_url: str) -> str:
    parsed = urlparse(panel_url if "://" in panel_url else f"http://{panel_url}")
    return parsed.hostname or "127.0.0.1"


def _safe_json(val: Any) -> dict[str, Any]:
    if isinstance(val, dict):
        return val
    if isinstance(val, str) and val.strip():
        try:
            out = json.loads(val)
            return out if isinstance(out, dict) else {}
        except Exception:
            return {}
    return {}


def build_config_link_from_inbound(
    inbound: dict[str, Any],
    client: dict[str, Any],
    server_host: str,
    remark_label: str = "",
) -> str | None:
    """Build standard VLESS / VMess / Trojan / Shadowsocks share URI from 3X-UI or Alireza inbound."""
    protocol = str(inbound.get("protocol", "")).lower()
    port = inbound.get("port", 443)
    remark = remark_label or f"{inbound.get('remark', 'VPN')}-{client.get('email', 'user')}"
    stream = _safe_json(inbound.get("streamSettings"))
    settings = _safe_json(inbound.get("settings"))

    network = stream.get("network", "tcp")
    security = stream.get("security", "none")

    params: dict[str, str] = {"type": network}
    host_override = server_host

    # Transport parameters
    if network == "ws":
        ws = stream.get("wsSettings", {}) or {}
        if ws.get("path"):
            params["path"] = ws["path"]
        ws_host = ws.get("host") or (ws.get("headers") or {}).get("Host")
        if ws_host:
            params["host"] = ws_host
    elif network == "grpc":
        grpc = stream.get("grpcSettings", {}) or {}
        if grpc.get("serviceName"):
            params["serviceName"] = grpc["serviceName"]
        params["mode"] = "multi" if grpc.get("multiMode") else "gun"
    elif network in ("httpupgrade", "xhttp", "splithttp"):
        sub_key = f"{network}Settings"
        net_cfg = stream.get(sub_key, {}) or {}
        if net_cfg.get("path"):
            params["path"] = net_cfg["path"]
        if net_cfg.get("host"):
            params["host"] = net_cfg["host"]
    elif network == "tcp":
        tcp = stream.get("tcpSettings", {}) or {}
        header = tcp.get("header", {}) or {}
        if header.get("type") == "http":
            params["headerType"] = "http"
            req = header.get("request", {}) or {}
            paths = req.get("path") or ["/"]
            params["path"] = paths[0] if isinstance(paths, list) and paths else "/"
            hosts = (req.get("headers") or {}).get("Host") or []
            if isinstance(hosts, list) and hosts:
                params["host"] = hosts[0]

    # Security layer parameters (TLS / REALITY)
    params["security"] = security
    if security == "tls":
        tls = stream.get("tlsSettings", {}) or {}
        sni = tls.get("serverName")
        if sni:
            params["sni"] = sni
        tls_sub = tls.get("settings", {}) or {}
        if tls_sub.get("fingerprint"):
            params["fp"] = tls_sub["fingerprint"]
        alpn = tls.get("alpn")
        if isinstance(alpn, list) and alpn:
            params["alpn"] = ",".join(alpn)
    elif security == "reality":
        reality = stream.get("realitySettings", {}) or {}
        r_set = reality.get("settings", {}) or {}
        sni_list = reality.get("serverNames") or []
        short_ids = reality.get("shortIds") or [""]
        if sni_list:
            params["sni"] = sni_list[0]
        if r_set.get("publicKey"):
            params["pbk"] = r_set["publicKey"]
        if short_ids:
            params["sid"] = short_ids[0]
        params["fp"] = r_set.get("fingerprint") or "chrome"
        if r_set.get("spiderX"):
            params["spx"] = r_set["spiderX"]

    # Check external proxy settings in 3x-ui if configured
    ext_proxies = stream.get("externalProxy") or []
    if isinstance(ext_proxies, list) and ext_proxies:
        ep = ext_proxies[0]
        if ep.get("dest"):
            host_override = ep["dest"]
        if ep.get("port"):
            port = ep["port"]

    if protocol == "vless":
        client_id = client.get("id") or ""
        if not client_id:
            return None
        params["encryption"] = settings.get("encryption", "none")
        if client.get("flow"):
            params["flow"] = client["flow"]
        query = urlencode(params, safe="/,")
        return f"vless://{client_id}@{host_override}:{port}?{query}#{quote(remark)}"

    if protocol == "trojan":
        password = client.get("password") or client.get("id") or ""
        if not password:
            return None
        query = urlencode(params, safe="/,")
        return f"trojan://{quote(password)}@{host_override}:{port}?{query}#{quote(remark)}"

    if protocol == "vmess":
        client_id = client.get("id") or ""
        if not client_id:
            return None
        vmess_obj = {
            "v": "2",
            "ps": remark,
            "add": host_override,
            "port": str(port),
            "id": client_id,
            "aid": str(client.get("alterId", 0)),
            "scy": client.get("security", "auto"),
            "net": network,
            "type": params.get("headerType", "none"),
            "host": params.get("host", ""),
            "path": params.get("path", ""),
            "tls": "tls" if security == "tls" else "",
            "sni": params.get("sni", ""),
            "fp": params.get("fp", ""),
        }
        encoded = base64.b64encode(json.dumps(vmess_obj, separators=(",", ":")).encode("utf-8")).decode("ascii")
        return f"vmess://{encoded}"

    if protocol == "shadowsocks":
        method = settings.get("method", "chacha20-ietf-poly1305")
        server_pass = settings.get("password", "")
        client_pass = client.get("password") or ""
        full_pass = f"{server_pass}:{client_pass}" if (server_pass and "2022" in method) else (client_pass or server_pass)
        creds = base64.urlsafe_b64encode(f"{method}:{full_pass}".encode("utf-8")).decode("ascii").rstrip("=")
        return f"ss://{creds}@{host_override}:{port}#{quote(remark)}"

    return None


def encode_subscription_base64(links: list[str]) -> str:
    raw = "\n".join(link for link in links if link).encode("utf-8")
    return base64.b64encode(raw).decode("ascii")
