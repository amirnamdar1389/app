"""Base abstractions and data structures for all VPN Panel Drivers."""

from __future__ import annotations

from abc import ABC, abstractmethod
from dataclasses import dataclass, field
from typing import Any


@dataclass
class PanelHealth:
    ok: bool
    ping_ms: int = 0
    message: str = ""
    mode: str = ""
    online_count: int = 0
    details: dict[str, Any] = field(default_factory=dict)


@dataclass
class ProvisionResult:
    success: bool
    username: str = ""
    client_uuid: str = ""
    sub_id: str = ""
    subscription_url: str = ""
    configs: list[str] = field(default_factory=list)
    expire_ts: int = 0
    traffic_bytes: int = 0
    error: str = ""


@dataclass
class PanelUserStats:
    exists: bool
    username: str = ""
    enabled: bool = True
    used_bytes: int = 0
    total_bytes: int = 0
    expire_ts: int = 0
    online_at: str = ""
    subscription_url: str = ""
    configs: list[str] = field(default_factory=list)
    error: str = ""


class BasePanelDriver(ABC):
    """Unified async interface implemented by Pasargad, 3X-UI, Alireza, and Mirza drivers."""

    def __init__(self, panel_row: dict[str, Any]) -> None:
        self.panel = panel_row
        self.base_url = str(panel_row.get("url", "")).rstrip("/")
        self.sub_base_url = str(panel_row.get("sub_url", "")).rstrip("/")
        self.username = str(panel_row.get("username", "")).strip()
        self.password = str(panel_row.get("password", "")).strip()
        self.api_token = str(panel_row.get("api_token", "")).strip()
        self.default_inbound_id = str(panel_row.get("default_inbound_id", "1")).strip() or "1"

    @abstractmethod
    async def test_connection(self) -> PanelHealth:
        ...

    @abstractmethod
    async def list_inbounds_or_groups(self) -> list[dict[str, Any]]:
        ...

    @abstractmethod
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
        ...

    @abstractmethod
    async def get_user(self, username: str, inbound_id: str = "", client_uuid: str = "") -> PanelUserStats:
        ...

    @abstractmethod
    async def extend_user(
        self,
        username: str,
        add_gb: float = 0.0,
        add_days: int = 0,
        inbound_id: str = "",
        client_uuid: str = "",
    ) -> tuple[bool, str]:
        ...

    @abstractmethod
    async def reset_traffic(self, username: str, inbound_id: str = "") -> bool:
        ...

    @abstractmethod
    async def revoke_sub(self, username: str, inbound_id: str = "", client_uuid: str = "") -> ProvisionResult:
        ...

    @abstractmethod
    async def toggle_user(self, username: str, enable: bool, inbound_id: str = "", client_uuid: str = "") -> bool:
        ...

    @abstractmethod
    async def clear_ips(self, username: str) -> bool:
        ...

    @abstractmethod
    async def delete_user(self, username: str, inbound_id: str = "", client_uuid: str = "") -> bool:
        ...

    async def get_online_users(self) -> list[str]:
        return []
