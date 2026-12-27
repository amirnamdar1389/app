"""Unified Multi-Panel Orchestrator: Driver Factory, Load-Balancing, Failover & Health Checks."""

from __future__ import annotations

import time
from typing import Any

from bot.database import Database
from bot.panels.alireza import AlirezaPanelDriver
from bot.panels.base import BasePanelDriver, PanelHealth, ProvisionResult
from bot.panels.mirza import MirzaPanelDriver
from bot.panels.pasargad import PasargadPanelDriver
from bot.panels.three_xui import ThreeXUIPanelDriver

PANEL_TYPE_LABELS: dict[str, str] = {
    "pasargad": "🏛 پنل پاسارگاد (PasarGuard)",
    "3xui": "⚡ پنل سنایی (3X-UI)",
    "alireza": "🔥 پنل علیرضا (Alireza X-UI)",
    "mirza": "💎 پنل میرزا (Mirza Panel)",
}


def build_panel_driver(panel_row: dict[str, Any]) -> BasePanelDriver:
    ptype = str(panel_row.get("panel_type", "")).strip().lower()
    if ptype in ("pasargad", "pasarguard"):
        return PasargadPanelDriver(panel_row)
    if ptype in ("3xui", "3x-ui", "sanaei", "xui"):
        return ThreeXUIPanelDriver(panel_row)
    if ptype in ("alireza", "alireza-xui"):
        return AlirezaPanelDriver(panel_row)
    if ptype in ("mirza", "mirzabot", "mirza_agent"):
        return MirzaPanelDriver(panel_row)
    raise ValueError(f"نوع پنل نامعتبر است: {ptype}")


class PanelManager:
    """High-level multi-panel manager with failover, capacity limits, and live health monitoring."""

    def __init__(self, db: Database) -> None:
        self.db = db

    async def get_panel(self, panel_id: int) -> dict[str, Any] | None:
        return await self.db.fetchone("SELECT * FROM panels WHERE id = ?", (panel_id,))

    async def list_panels(self, active_only: bool = False) -> list[dict[str, Any]]:
        if active_only:
            return await self.db.fetchall("SELECT * FROM panels WHERE is_active = 1 ORDER BY weight DESC, id ASC")
        return await self.db.fetchall("SELECT * FROM panels ORDER BY id ASC")

    async def check_panel_health(self, panel_id: int) -> PanelHealth:
        row = await self.get_panel(panel_id)
        if not row:
            return PanelHealth(ok=False, message="پنل یافت نشد.")
        driver = build_panel_driver(row)
        health = await driver.test_connection()
        await self.db.execute(
            "UPDATE panels SET last_health_ok = ?, last_ping_ms = ?, last_checked_at = ? WHERE id = ?",
            (1 if health.ok else 0, health.ping_ms, int(time.time()), panel_id),
        )
        return health

    async def select_best_panel(self, preferred_panel_id: int, backup_panel_id: int = 0) -> list[dict[str, Any]]:
        """Return ordered candidate panels (primary -> product backup -> panel backup -> load-balanced active)."""
        candidates: list[dict[str, Any]] = []
        seen: set[int] = set()

        async def _try_add(pid: int) -> None:
            if pid <= 0 or pid in seen:
                return
            row = await self.get_panel(pid)
            if not row or not int(row.get("is_active", 0)):
                return
            max_cfg = int(row.get("max_configs") or 0)
            act_cfg = int(row.get("active_configs") or 0)
            if max_cfg > 0 and act_cfg >= max_cfg:
                return
            seen.add(pid)
            candidates.append(row)

        if preferred_panel_id > 0:
            await _try_add(preferred_panel_id)
            primary_row = await self.get_panel(preferred_panel_id)
            if backup_panel_id > 0:
                await _try_add(backup_panel_id)
            if primary_row and int(primary_row.get("backup_panel_id") or 0) > 0:
                await _try_add(int(primary_row["backup_panel_id"]))
        else:
            # Load-balance across all healthy active panels sorted by lowest load ratio
            all_active = await self.list_panels(active_only=True)
            all_active.sort(
                key=lambda p: (
                    0 if int(p.get("last_health_ok", 1)) else 1,
                    int(p.get("active_configs", 0)) / max(1, int(p.get("weight", 1))),
                )
            )
            for p in all_active:
                await _try_add(int(p["id"]))

        return candidates

    async def provision_with_failover(
        self,
        preferred_panel_id: int,
        backup_panel_id: int,
        username: str,
        traffic_gb: float,
        duration_days: int,
        inbound_id: str = "",
        ip_limit: int = 0,
        on_hold: bool = False,
        note: str = "",
    ) -> tuple[ProvisionResult, dict[str, Any] | None]:
        """Try creating the VPN client on primary panel; automatically fail over to backup if needed."""
        candidates = await self.select_best_panel(preferred_panel_id, backup_panel_id)
        if not candidates:
            return ProvisionResult(success=False, error="هیچ پنل فعالی با ظرفیت خالی یافت نشد."), None

        last_err = ""
        for idx, panel_row in enumerate(candidates):
            driver = build_panel_driver(panel_row)
            # Only pass product's inbound_id to primary panel; on backup panel use its default_inbound_id
            ib = inbound_id if idx == 0 else str(panel_row.get("default_inbound_id") or "")
            res = await driver.create_user(
                username=username,
                traffic_gb=traffic_gb,
                duration_days=duration_days,
                inbound_id=ib,
                ip_limit=ip_limit,
                on_hold=on_hold,
                note=note,
            )
            if res.success:
                await self.db.execute(
                    "UPDATE panels SET active_configs = active_configs + 1, last_health_ok = 1 WHERE id = ?",
                    (int(panel_row["id"]),),
                )
                return res, panel_row
            last_err = res.error

        return ProvisionResult(success=False, error=last_err or "ساخت سرویس در پنل ناموفق بود."), None
