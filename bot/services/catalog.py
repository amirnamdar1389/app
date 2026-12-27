"""Catalog Service: Categories, Products, Plans, VIP/Flash/USD/Reseller Pricing & Bulk Ops."""

from __future__ import annotations

import time
from typing import Any

from bot.database import Database


class CatalogService:
    def __init__(self, db: Database) -> None:
        self.db = db

    # ── Categories ──
    async def list_categories(self, active_only: bool = True, include_vip: bool = True) -> list[dict[str, Any]]:
        conds = []
        if active_only:
            conds.append("is_active = 1")
        if not include_vip:
            conds.append("vip_only = 0")
        where = f"WHERE {' AND '.join(conds)}" if conds else ""
        return await self.db.fetchall(f"SELECT * FROM categories {where} ORDER BY sort_order ASC, id ASC")

    async def get_category(self, cat_id: int) -> dict[str, Any] | None:
        return await self.db.fetchone("SELECT * FROM categories WHERE id = ?", (cat_id,))

    async def create_category(
        self,
        title: str,
        emoji: str = "🌐",
        description: str = "",
        button_style: str = "primary",
        vip_only: int = 0,
    ) -> int:
        style = "" if button_style == "default" else button_style
        return await self.db.execute(
            """INSERT INTO categories(title, emoji, description, button_style, vip_only, sort_order, is_active, created_at)
               VALUES (?, ?, ?, ?, ?, 0, 1, ?)""",
            (title.strip(), emoji.strip() or "🌐", description.strip(), style, int(vip_only), int(time.time())),
        )

    # ── Products ──
    async def list_products(self, category_id: int | None = None, active_only: bool = True) -> list[dict[str, Any]]:
        conds = []
        params: list[Any] = []
        if category_id is not None:
            conds.append("category_id = ?")
            params.append(category_id)
        if active_only:
            conds.append("is_active = 1")
        where = f"WHERE {' AND '.join(conds)}" if conds else ""
        return await self.db.fetchall(
            f"SELECT * FROM products {where} ORDER BY sort_order ASC, id ASC",
            tuple(params),
        )

    async def get_product(self, prod_id: int) -> dict[str, Any] | None:
        return await self.db.fetchone("SELECT * FROM products WHERE id = ?", (prod_id,))

    async def create_product(
        self,
        category_id: int,
        panel_id: int,
        name: str,
        inbound_id: str = "1",
        protocol: str = "vless",
        ip_limit: int = 2,
        on_hold: int = 0,
        username_prefix: str = "vpn",
        username_mode: str = "prefix_rand",
        description: str = "",
    ) -> int:
        return await self.db.execute(
            """INSERT INTO products(
                   category_id, panel_id, name, description, inbound_id, protocol,
                   username_mode, username_prefix, ip_limit, on_hold, is_active, created_at
               ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?)""",
            (
                category_id,
                panel_id,
                name.strip(),
                description.strip(),
                str(inbound_id).strip() or "1",
                protocol.strip() or "vless",
                username_mode,
                username_prefix.strip() or "vpn",
                int(ip_limit),
                int(on_hold),
                int(time.time()),
            ),
        )

    # ── Plans ──
    async def list_plans(self, product_id: int | None = None, active_only: bool = True) -> list[dict[str, Any]]:
        conds = []
        params: list[Any] = []
        if product_id is not None:
            conds.append("product_id = ?")
            params.append(product_id)
        if active_only:
            conds.append("is_active = 1")
            conds.append("(stock_limit = -1 OR sold_count < stock_limit)")
        where = f"WHERE {' AND '.join(conds)}" if conds else ""
        return await self.db.fetchall(
            f"SELECT * FROM plans {where} ORDER BY sort_order ASC, price_toman ASC, id ASC",
            tuple(params),
        )

    async def get_plan(self, plan_id: int) -> dict[str, Any] | None:
        return await self.db.fetchone("SELECT * FROM plans WHERE id = ?", (plan_id,))

    async def create_plan(
        self,
        product_id: int,
        name: str,
        traffic_gb: float,
        duration_days: int,
        price_toman: int,
        reseller_price_toman: int = 0,
        ip_limit: int = 2,
        badge: str = "",
        button_style: str = "success",
        stock_limit: int = -1,
        per_user_limit: int = 0,
        price_usd: float = 0.0,
    ) -> int:
        style = "" if button_style == "default" else button_style
        return await self.db.execute(
            """INSERT INTO plans(
                   product_id, name, traffic_gb, duration_days, price_toman, price_usd,
                   reseller_price_toman, ip_limit, badge, button_style, stock_limit,
                   per_user_limit, is_active, created_at
               ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?)""",
            (
                product_id,
                name.strip(),
                float(traffic_gb),
                int(duration_days),
                int(price_toman),
                float(price_usd),
                int(reseller_price_toman),
                int(ip_limit),
                badge.strip(),
                style,
                int(stock_limit),
                int(per_user_limit),
                int(time.time()),
            ),
        )

    async def clone_plan(self, plan_id: int) -> int | None:
        p = await self.get_plan(plan_id)
        if not p:
            return None
        return await self.create_plan(
            product_id=int(p["product_id"]),
            name=f"{p['name']} (کپی)",
            traffic_gb=float(p["traffic_gb"]),
            duration_days=int(p["duration_days"]),
            price_toman=int(p["price_toman"]),
            reseller_price_toman=int(p["reseller_price_toman"]),
            ip_limit=int(p["ip_limit"]),
            badge=str(p["badge"]),
            button_style=str(p["button_style"] or "default"),
            stock_limit=int(p["stock_limit"]),
            per_user_limit=int(p["per_user_limit"]),
            price_usd=float(p["price_usd"]),
        )

    async def bulk_adjust_prices(self, percent_delta: float) -> int:
        """Increase or decrease all plan prices by percentage (e.g., +10 or -15)."""
        factor = max(0.05, 1.0 + (percent_delta / 100.0))
        plans = await self.db.fetchall("SELECT id, price_toman, reseller_price_toman FROM plans")
        for p in plans:
            new_p = max(1000, int(round((int(p["price_toman"]) * factor) / 1000.0)) * 1000)
            new_rp = int(p["reseller_price_toman"])
            if new_rp > 0:
                new_rp = max(1000, int(round((new_rp * factor) / 1000.0)) * 1000)
            await self.db.conn.execute(
                "UPDATE plans SET price_toman = ?, reseller_price_toman = ? WHERE id = ?",
                (new_p, new_rp, int(p["id"])),
            )
        await self.db.conn.commit()
        return len(plans)

    # ── Dynamic Pricing Engine (USD, Flash Sale, VIP Loyalty, First Order, Reseller Markup) ──
    async def compute_base_plan_price(self, plan: dict[str, Any]) -> int:
        usd = float(plan.get("price_usd") or 0)
        if usd > 0:
            usd_rate = await self.db.get_int_setting("usd_rate", 85_000)
            return max(1000, int(round((usd * usd_rate) / 1000.0)) * 1000)
        return int(plan.get("price_toman") or 0)

    async def compute_wholesale_price(self, plan: dict[str, Any], reseller_row: dict[str, Any]) -> int:
        """Wholesale price charged to a reseller when their customer purchases a plan."""
        explicit_rp = int(plan.get("reseller_price_toman") or 0)
        if explicit_rp > 0:
            return explicit_rp
        base = await self.compute_base_plan_price(plan)
        disc_pct = int(reseller_row.get("discount_percent") or 20)
        return max(0, int(round(base * (100 - disc_pct) / 100.0)))

    async def compute_user_price(
        self,
        plan: dict[str, Any],
        user_row: dict[str, Any],
        bot_id: int = 0,
        reseller_row: dict[str, Any] | None = None,
    ) -> tuple[int, int, list[str]]:
        """
        Return (original_price, final_price, applied_discount_notes).
        Handles Reseller markup on child bots, Flash Sale, VIP Tier discount, and First-Order discount.
        """
        notes: list[str] = []
        base = await self.compute_base_plan_price(plan)

        if bot_id > 0 and reseller_row:
            wholesale = await self.compute_wholesale_price(plan, reseller_row)
            markup = int(reseller_row.get("markup_percent") or 25)
            retail = int(round(wholesale * (100 + markup) / 100.0))
            retail = max(wholesale, retail)
            return retail, retail, notes

        final = base
        # 1) Flash Sale
        flash_pct = await self.db.get_int_setting("flash_sale_percent", 0)
        if 0 < flash_pct < 100:
            flash_title = await self.db.get_setting("flash_sale_title", "فروش ویژه")
            final = int(round(final * (100 - flash_pct) / 100.0))
            notes.append(f"🔥 {flash_title} ({flash_pct}%)")

        # 2) VIP Loyalty Tier Discount
        tier = str(user_row.get("vip_tier") or "bronze")
        tier_pct = 0
        if tier == "silver":
            tier_pct = await self.db.get_int_setting("vip_silver_discount", 3)
        elif tier == "gold":
            tier_pct = await self.db.get_int_setting("vip_gold_discount", 6)
        elif tier == "diamond":
            tier_pct = await self.db.get_int_setting("vip_diamond_discount", 10)
        if tier_pct > 0:
            final = int(round(final * (100 - tier_pct) / 100.0))
            notes.append(f"💎 تخفیف سطح {tier.upper()} ({tier_pct}%)")

        # 3) First-Order Automatic Discount
        if int(user_row.get("total_spent") or 0) == 0:
            first_pct = await self.db.get_int_setting("first_order_discount_percent", 0)
            if first_pct > 0:
                final = int(round(final * (100 - first_pct) / 100.0))
                notes.append(f"🎁 تخفیف اولین خرید ({first_pct}%)")

        return base, max(0, final), notes
