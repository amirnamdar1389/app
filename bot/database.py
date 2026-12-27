"""Async SQLite (WAL) database engine, 22-table schema, auto-migrations, and pre-seeded defaults."""

from __future__ import annotations

import json
import shutil
import time
from pathlib import Path
from typing import Any

import aiosqlite

from bot.config import DEFAULT_SETTINGS

SCHEMA_SQL = """
PRAGMA journal_mode = WAL;
PRAGMA foreign_keys = ON;
PRAGMA synchronous = NORMAL;

CREATE TABLE IF NOT EXISTS schema_migrations (
    version INTEGER PRIMARY KEY,
    applied_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS settings (
    bot_id INTEGER NOT NULL DEFAULT 0,
    key TEXT NOT NULL,
    value TEXT NOT NULL,
    updated_at INTEGER NOT NULL,
    PRIMARY KEY (bot_id, key)
);

CREATE TABLE IF NOT EXISTS users (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    bot_id INTEGER NOT NULL DEFAULT 0,
    user_id INTEGER NOT NULL,
    username TEXT DEFAULT '',
    full_name TEXT DEFAULT '',
    phone TEXT DEFAULT '',
    wallet_balance INTEGER NOT NULL DEFAULT 0,
    total_spent INTEGER NOT NULL DEFAULT 0,
    total_deposited INTEGER NOT NULL DEFAULT 0,
    loyalty_points INTEGER NOT NULL DEFAULT 0,
    vip_tier TEXT NOT NULL DEFAULT 'bronze',
    referred_by INTEGER DEFAULT 0,
    referral_earnings INTEGER NOT NULL DEFAULT 0,
    trial_used INTEGER NOT NULL DEFAULT 0,
    is_banned INTEGER NOT NULL DEFAULT 0,
    ban_reason TEXT DEFAULT '',
    failed_receipts INTEGER NOT NULL DEFAULT 0,
    daily_streak INTEGER NOT NULL DEFAULT 0,
    last_checkin_ts INTEGER NOT NULL DEFAULT 0,
    last_wheel_ts INTEGER NOT NULL DEFAULT 0,
    terms_accepted INTEGER NOT NULL DEFAULT 0,
    notify_enabled INTEGER NOT NULL DEFAULT 1,
    captcha_verified INTEGER NOT NULL DEFAULT 0,
    lang TEXT NOT NULL DEFAULT 'fa',
    admin_note TEXT DEFAULT '',
    campaign_tag TEXT DEFAULT '',
    created_at INTEGER NOT NULL,
    last_seen_at INTEGER NOT NULL,
    UNIQUE (bot_id, user_id)
);

CREATE TABLE IF NOT EXISTS admins (
    user_id INTEGER PRIMARY KEY,
    role TEXT NOT NULL DEFAULT 'support',
    title TEXT DEFAULT 'ادمین',
    can_panels INTEGER NOT NULL DEFAULT 0,
    can_catalog INTEGER NOT NULL DEFAULT 0,
    can_payments INTEGER NOT NULL DEFAULT 1,
    can_users INTEGER NOT NULL DEFAULT 1,
    can_tickets INTEGER NOT NULL DEFAULT 1,
    can_broadcast INTEGER NOT NULL DEFAULT 0,
    can_resellers INTEGER NOT NULL DEFAULT 0,
    can_settings INTEGER NOT NULL DEFAULT 0,
    created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS panels (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    panel_type TEXT NOT NULL, -- pasargad | 3xui | alireza | mirza
    url TEXT NOT NULL,
    sub_url TEXT DEFAULT '',
    username TEXT DEFAULT '',
    password TEXT DEFAULT '',
    api_token TEXT DEFAULT '',
    default_inbound_id TEXT DEFAULT '1',
    default_group_ids TEXT DEFAULT '[]',
    max_configs INTEGER NOT NULL DEFAULT 0,
    active_configs INTEGER NOT NULL DEFAULT 0,
    weight INTEGER NOT NULL DEFAULT 1,
    backup_panel_id INTEGER NOT NULL DEFAULT 0,
    on_hold_enabled INTEGER NOT NULL DEFAULT 0,
    is_active INTEGER NOT NULL DEFAULT 1,
    last_health_ok INTEGER NOT NULL DEFAULT 1,
    last_ping_ms INTEGER NOT NULL DEFAULT 0,
    last_checked_at INTEGER NOT NULL DEFAULT 0,
    extra_json TEXT DEFAULT '{}',
    created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS categories (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    title TEXT NOT NULL,
    emoji TEXT DEFAULT '🌐',
    description TEXT DEFAULT '',
    button_style TEXT DEFAULT 'primary', -- primary | success | danger | ''
    vip_only INTEGER NOT NULL DEFAULT 0,
    sort_order INTEGER NOT NULL DEFAULT 0,
    is_active INTEGER NOT NULL DEFAULT 1,
    created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS products (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    category_id INTEGER NOT NULL,
    panel_id INTEGER NOT NULL,
    backup_panel_id INTEGER NOT NULL DEFAULT 0,
    name TEXT NOT NULL,
    description TEXT DEFAULT '',
    inbound_id TEXT DEFAULT '1',
    protocol TEXT DEFAULT 'vless',
    delivery_mode TEXT DEFAULT 'both', -- both | sub | links
    username_mode TEXT DEFAULT 'prefix_rand',
    username_prefix TEXT DEFAULT 'vpn',
    ip_limit INTEGER NOT NULL DEFAULT 2,
    on_hold INTEGER NOT NULL DEFAULT 0,
    allow_renew INTEGER NOT NULL DEFAULT 1,
    allow_extra_gb INTEGER NOT NULL DEFAULT 1,
    allow_location_change INTEGER NOT NULL DEFAULT 1,
    extra_gb_price INTEGER NOT NULL DEFAULT 2500,
    extra_day_price INTEGER NOT NULL DEFAULT 1000,
    sort_order INTEGER NOT NULL DEFAULT 0,
    is_active INTEGER NOT NULL DEFAULT 1,
    created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS plans (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    product_id INTEGER NOT NULL,
    name TEXT NOT NULL,
    traffic_gb REAL NOT NULL DEFAULT 30, -- 0 = unlimited
    duration_days INTEGER NOT NULL DEFAULT 30, -- 0 = unlimited
    price_toman INTEGER NOT NULL DEFAULT 100000,
    price_usd REAL NOT NULL DEFAULT 0,
    reseller_price_toman INTEGER NOT NULL DEFAULT 0, -- 0 = auto % discount
    ip_limit INTEGER NOT NULL DEFAULT 2,
    badge TEXT DEFAULT '',
    button_style TEXT DEFAULT 'primary', -- primary | success | danger | ''
    stock_limit INTEGER NOT NULL DEFAULT -1, -- -1 = unlimited
    sold_count INTEGER NOT NULL DEFAULT 0,
    per_user_limit INTEGER NOT NULL DEFAULT 0, -- 0 = unlimited
    sort_order INTEGER NOT NULL DEFAULT 0,
    is_active INTEGER NOT NULL DEFAULT 1,
    created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS bank_cards (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    bot_id INTEGER NOT NULL DEFAULT 0,
    card_number TEXT NOT NULL,
    holder_name TEXT NOT NULL,
    bank_name TEXT DEFAULT 'بانک',
    daily_limit INTEGER NOT NULL DEFAULT 0, -- 0 = unlimited
    today_total INTEGER NOT NULL DEFAULT 0,
    today_date TEXT DEFAULT '',
    priority INTEGER NOT NULL DEFAULT 1,
    is_active INTEGER NOT NULL DEFAULT 1,
    created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS invoices (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    invoice_code TEXT NOT NULL UNIQUE,
    bot_id INTEGER NOT NULL DEFAULT 0,
    user_id INTEGER NOT NULL,
    order_type TEXT NOT NULL,
    plan_id INTEGER NOT NULL DEFAULT 0,
    product_id INTEGER NOT NULL DEFAULT 0,
    service_id INTEGER NOT NULL DEFAULT 0,
    base_amount INTEGER NOT NULL DEFAULT 0,
    discount_amount INTEGER NOT NULL DEFAULT 0,
    payable_amount INTEGER NOT NULL DEFAULT 0,
    wallet_used INTEGER NOT NULL DEFAULT 0,
    card_id INTEGER NOT NULL DEFAULT 0,
    coupon_code TEXT DEFAULT '',
    receipt_file_id TEXT DEFAULT '',
    receipt_unique_id TEXT DEFAULT '',
    receipt_hash TEXT DEFAULT '',
    receipt_text TEXT DEFAULT '',
    is_duplicate_hash INTEGER NOT NULL DEFAULT 0,
    status TEXT NOT NULL DEFAULT 'pending_payment',
    reject_reason TEXT DEFAULT '',
    reviewed_by INTEGER NOT NULL DEFAULT 0,
    reviewed_at INTEGER NOT NULL DEFAULT 0,
    meta_json TEXT DEFAULT '{}',
    expires_at INTEGER NOT NULL DEFAULT 0,
    created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS services (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    bot_id INTEGER NOT NULL DEFAULT 0,
    user_id INTEGER NOT NULL,
    panel_id INTEGER NOT NULL,
    product_id INTEGER NOT NULL DEFAULT 0,
    plan_id INTEGER NOT NULL DEFAULT 0,
    invoice_id INTEGER NOT NULL DEFAULT 0,
    client_username TEXT NOT NULL,
    client_uuid TEXT DEFAULT '',
    sub_id TEXT DEFAULT '',
    inbound_id TEXT DEFAULT '1',
    alias_name TEXT DEFAULT '',
    protocol TEXT DEFAULT 'vless',
    traffic_gb REAL NOT NULL DEFAULT 0,
    used_bytes INTEGER NOT NULL DEFAULT 0,
    duration_days INTEGER NOT NULL DEFAULT 30,
    expire_ts INTEGER NOT NULL DEFAULT 0,
    ip_limit INTEGER NOT NULL DEFAULT 2,
    subscription_url TEXT DEFAULT '',
    configs_json TEXT DEFAULT '[]',
    status TEXT NOT NULL DEFAULT 'active',
    auto_renew INTEGER NOT NULL DEFAULT 0,
    revoke_count INTEGER NOT NULL DEFAULT 0,
    warned_80 INTEGER NOT NULL DEFAULT 0,
    warned_95 INTEGER NOT NULL DEFAULT 0,
    warned_3d INTEGER NOT NULL DEFAULT 0,
    warned_1d INTEGER NOT NULL DEFAULT 0,
    is_trial INTEGER NOT NULL DEFAULT 0,
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS wallet_transactions (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    bot_id INTEGER NOT NULL DEFAULT 0,
    user_id INTEGER NOT NULL,
    amount INTEGER NOT NULL,
    balance_after INTEGER NOT NULL,
    tx_type TEXT NOT NULL,
    reference_id TEXT DEFAULT '',
    description TEXT DEFAULT '',
    created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS reseller_bots (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    owner_user_id INTEGER NOT NULL,
    bot_token TEXT NOT NULL UNIQUE,
    bot_username TEXT DEFAULT '',
    bot_name TEXT DEFAULT '',
    brand_name TEXT DEFAULT 'فروشگاه نمایندگی VPN',
    billing_mode TEXT NOT NULL DEFAULT 'own_card', -- own_card | mother_card
    markup_percent INTEGER NOT NULL DEFAULT 25,
    discount_percent INTEGER NOT NULL DEFAULT 20,
    support_username TEXT DEFAULT '',
    welcome_text TEXT DEFAULT '',
    force_join_channel TEXT DEFAULT '',
    total_sales_count INTEGER NOT NULL DEFAULT 0,
    total_revenue INTEGER NOT NULL DEFAULT 0,
    total_profit INTEGER NOT NULL DEFAULT 0,
    status TEXT NOT NULL DEFAULT 'active', -- active | suspended | expired
    expires_at INTEGER NOT NULL DEFAULT 0,
    created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS coupons (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    bot_id INTEGER NOT NULL DEFAULT 0,
    code TEXT NOT NULL,
    discount_type TEXT NOT NULL DEFAULT 'percent', -- percent | fixed
    discount_value INTEGER NOT NULL DEFAULT 10,
    max_discount INTEGER NOT NULL DEFAULT 0,
    min_order INTEGER NOT NULL DEFAULT 0,
    category_id INTEGER NOT NULL DEFAULT 0,
    plan_id INTEGER NOT NULL DEFAULT 0,
    max_uses INTEGER NOT NULL DEFAULT 100,
    used_count INTEGER NOT NULL DEFAULT 0,
    per_user_limit INTEGER NOT NULL DEFAULT 1,
    expires_at INTEGER NOT NULL DEFAULT 0,
    is_active INTEGER NOT NULL DEFAULT 1,
    created_at INTEGER NOT NULL,
    UNIQUE (bot_id, code)
);

CREATE TABLE IF NOT EXISTS coupon_usages (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    coupon_id INTEGER NOT NULL,
    user_id INTEGER NOT NULL,
    invoice_id INTEGER NOT NULL DEFAULT 0,
    used_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS gift_cards (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    code TEXT NOT NULL UNIQUE,
    amount INTEGER NOT NULL,
    created_by INTEGER NOT NULL DEFAULT 0,
    redeemed_by INTEGER NOT NULL DEFAULT 0,
    redeemed_at INTEGER NOT NULL DEFAULT 0,
    is_active INTEGER NOT NULL DEFAULT 1,
    created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS force_channels (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    bot_id INTEGER NOT NULL DEFAULT 0,
    chat_id TEXT NOT NULL,
    title TEXT NOT NULL,
    invite_link TEXT NOT NULL,
    is_active INTEGER NOT NULL DEFAULT 1,
    created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS tickets (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    bot_id INTEGER NOT NULL DEFAULT 0,
    user_id INTEGER NOT NULL,
    department TEXT NOT NULL DEFAULT 'فنی',
    subject TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'open', -- open | answered | closed
    rating INTEGER NOT NULL DEFAULT 0,
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS ticket_messages (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    ticket_id INTEGER NOT NULL,
    sender_id INTEGER NOT NULL,
    is_admin INTEGER NOT NULL DEFAULT 0,
    message_text TEXT DEFAULT '',
    file_id TEXT DEFAULT '',
    file_type TEXT DEFAULT '',
    created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS tutorials (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    os_key TEXT NOT NULL, -- android | ios | windows | macos | linux | tv
    title TEXT NOT NULL,
    app_name TEXT NOT NULL,
    download_url TEXT NOT NULL,
    guide_text TEXT NOT NULL,
    sort_order INTEGER NOT NULL DEFAULT 0,
    is_active INTEGER NOT NULL DEFAULT 1
);

CREATE TABLE IF NOT EXISTS faqs (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    question TEXT NOT NULL,
    answer TEXT NOT NULL,
    sort_order INTEGER NOT NULL DEFAULT 0,
    is_active INTEGER NOT NULL DEFAULT 1
);

CREATE TABLE IF NOT EXISTS provisioning_queue (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    invoice_id INTEGER NOT NULL,
    attempts INTEGER NOT NULL DEFAULT 0,
    last_error TEXT DEFAULT '',
    next_retry_at INTEGER NOT NULL,
    status TEXT NOT NULL DEFAULT 'pending',
    created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS reviews (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    bot_id INTEGER NOT NULL DEFAULT 0,
    user_id INTEGER NOT NULL,
    service_id INTEGER NOT NULL DEFAULT 0,
    stars INTEGER NOT NULL DEFAULT 5,
    comment TEXT DEFAULT '',
    created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS audit_logs (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    actor_id INTEGER NOT NULL,
    action TEXT NOT NULL,
    details TEXT DEFAULT '',
    created_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_users_bot_user ON users(bot_id, user_id);
CREATE INDEX IF NOT EXISTS idx_services_user ON services(bot_id, user_id, status);
CREATE INDEX IF NOT EXISTS idx_invoices_status ON invoices(bot_id, status);
CREATE INDEX IF NOT EXISTS idx_invoices_hash ON invoices(receipt_hash);
CREATE INDEX IF NOT EXISTS idx_products_cat ON products(category_id, is_active);
CREATE INDEX IF NOT EXISTS idx_plans_prod ON plans(product_id, is_active);
"""


DEFAULT_TUTORIALS = [
    (
        "android",
        "📱 آموزش اتصال اندروید (v2rayNG / Hiddify)",
        "v2rayNG & Hiddify",
        "https://github.com/2dust/v2rayNG/releases/latest",
        "۱. نرم‌افزار <b>v2rayNG</b> یا <b>Hiddify</b> را از دکمه زیر دانلود و نصب کنید.\n"
        "۲. لینک سابسکریپشن (اشتراک) خود را از بخش «سرویس‌های من» کپی کنید.\n"
        "۳. در برنامه روی علامت <code>+</code> زده و گزینه <b>Import config from Clipboard</b> را انتخاب کنید.\n"
        "۴. از منوی سه‌نقطه گزینه <b>Update Subscription</b> را بزنید و متصل شوید!",
        1,
    ),
    (
        "ios",
        "🍏 آموزش اتصال آیفون و آیپد (Streisand / V2Box / Happ)",
        "Streisand / Happ",
        "https://apps.apple.com/us/app/streisand/id6450534064",
        "۱. از اپ‌استور برنامه <b>Streisand</b> یا <b>Happ</b> یا <b>V2Box</b> را نصب کنید.\n"
        "۲. لینک اشتراک سرویس خود را کپی نمایید.\n"
        "۳. وارد برنامه شده، روی علامت <code>+</code> بزنید و <b>Add from Clipboard</b> را انتخاب کنید.",
        2,
    ),
    (
        "windows",
        "💻 آموزش اتصال ویندوز (v2rayN / Hiddify Next)",
        "v2rayN / Hiddify",
        "https://github.com/2dust/v2rayN/releases/latest",
        "۱. آخرین نسخه <b>v2rayN</b> یا <b>Hiddify</b> را دانلود و از حالت فشرده خارج کنید.\n"
        "۲. برنامه را با Run as Administrator اجرا نمایید.\n"
        "۳. با کلید <code>Ctrl+V</code> لینک اشتراک را وارد کرده و حالت System Proxy را روی <b>Set system proxy</b> قرار دهید.",
        3,
    ),
    (
        "macos",
        "🍎 آموزش اتصال مک‌بوک (Hiddify / FoXray / V2Box)",
        "Hiddify MacOS",
        "https://github.com/hiddify/hiddify-app/releases/latest",
        "۱. نسخه مک برنامه <b>Hiddify</b> یا <b>V2Box</b> را نصب کنید.\n"
        "۲. لینک سابسکریپشن را در بخش <b>New Profile</b> جای‌گذاری کرده و دکمه Connect را بزنید.",
        4,
    ),
    (
        "linux",
        "🐧 آموزش اتصال لینوکس (Nekoray / Hiddify)",
        "Hiddify Linux AppImage",
        "https://github.com/hiddify/hiddify-app/releases/latest",
        "۱. فایل AppImage برنامه Hiddify یا Nekoray را دانلود و دسترسی اجرا بدهید.\n"
        "۲. لینک اشتراک را اضافه کرده و حالت <b>TUN Mode</b> را فعال کنید.",
        5,
    ),
    (
        "tv",
        "📺 آموزش اتصال تلویزیون هوشمند (Android TV)",
        "v2rayNG TV / Hiddify TV",
        "https://github.com/hiddify/hiddify-app/releases/latest",
        "۱. برنامه <b>Hiddify</b> را روی اندروید تی‌وی نصب کنید.\n"
        "۲. از داخل گوشی خود QR Code سرویس را در بخش «سرویس‌های من» باز کرده و اسکن نمایید.",
        6,
    ),
]

DEFAULT_FAQS = [
    (
        "❓ چطور سرویس خریداری کنم؟",
        "از منوی اصلی روی «🛒 خرید سرویس VPN» بزنید، دسته‌بندی، سرور و پلن دلخواه خود را انتخاب کنید و از طریق کیف پول یا کارت‌به‌کارت پرداخت نمایید. سرویس بلافاصله تحویل داده می‌شود.",
        1,
    ),
    (
        "❓ تأیید رسید کارت به کارت چقدر زمان می‌برد؟",
        "رسیدهای ارسالی بلافاصله برای تیم مالی ارسال شده و در کوتاه‌ترین زمان بررسی می‌شوند. به‌محض تأیید، کانفیگ و لینک اشتراک به‌صورت خودکار برای شما ارسال خواهد شد.",
        2,
    ),
    (
        "❓ چطور می‌توانم ربات نمایندگی خودم را بسازم؟",
        "از منوی اصلی وارد بخش «🤖 ساخت ربات نمایندگی» شوید. با پرداخت هزینه فعال‌سازی (۳۵۰,۰۰۰ تومان) و ثبت توکن BotFather، ربات اختصاصی شما بدون نیاز به سرور در همان لحظه روشن می‌شود!",
        3,
    ),
    (
        "❓ آیا امکان تمدید همان کانفیگ قبلی وجود دارد؟",
        "بله! از بخش «📦 سرویس‌های من» روی سرویس خود کلیک کرده و دکمه «🔄 تمدید سرویس» یا «➕ خرید حجم اضافه» را بزنید تا بدون تغییر لینک، سرویس شما شارژ شود.",
        4,
    ),
]


class Database:
    """Async SQLite manager with WAL mode, atomic wallet transactions, and auto-migrations."""

    def __init__(self, db_path: Path) -> None:
        self.db_path = Path(db_path)
        self.db_path.parent.mkdir(parents=True, exist_ok=True)
        self._conn: aiosqlite.Connection | None = None

    async def connect(self) -> None:
        self._conn = await aiosqlite.connect(str(self.db_path), timeout=15.0)
        self._conn.row_factory = aiosqlite.Row
        await self._conn.execute("PRAGMA journal_mode = WAL;")
        await self._conn.execute("PRAGMA foreign_keys = ON;")
        await self._conn.execute("PRAGMA busy_timeout = 10000;")
        await self._conn.executescript(SCHEMA_SQL)
        await self._run_migrations()
        await self._seed_defaults()
        await self._conn.commit()

    @property
    def conn(self) -> aiosqlite.Connection:
        if self._conn is None:
            raise RuntimeError("Database is not connected yet.")
        return self._conn

    async def close(self) -> None:
        if self._conn is not None:
            await self._conn.close()
            self._conn = None

    async def _run_migrations(self) -> None:
        """Idempotent schema migration runner for smooth future `vpnbot update` upgrades."""
        now = int(time.time())
        cur = await self.conn.execute("SELECT COALESCE(MAX(version), 0) AS v FROM schema_migrations")
        row = await cur.fetchone()
        current_v = int(row["v"]) if row else 0

        migrations: list[tuple[int, list[str]]] = [
            (
                1,
                [
                    # Baseline v2.0 schema registered
                    "SELECT 1;"
                ],
            ),
            (
                2,
                [
                    # Ensure smooth future column checks
                    "SELECT 1;"
                ],
            ),
        ]

        for version, statements in migrations:
            if version > current_v:
                for sql in statements:
                    await self.conn.execute(sql)
                await self.conn.execute(
                    "INSERT OR IGNORE INTO schema_migrations(version, applied_at) VALUES (?, ?)",
                    (version, now),
                )

    async def _seed_defaults(self) -> None:
        now = int(time.time())
        for key, val in DEFAULT_SETTINGS.items():
            await self.conn.execute(
                "INSERT OR IGNORE INTO settings(bot_id, key, value, updated_at) VALUES (0, ?, ?, ?)",
                (key, str(val), now),
            )

        cur = await self.conn.execute("SELECT COUNT(*) AS c FROM tutorials")
        row = await cur.fetchone()
        if row and int(row["c"]) == 0:
            for os_key, title, app_name, url, guide, order in DEFAULT_TUTORIALS:
                await self.conn.execute(
                    """INSERT INTO tutorials(os_key, title, app_name, download_url, guide_text, sort_order, is_active)
                       VALUES (?, ?, ?, ?, ?, ?, 1)""",
                    (os_key, title, app_name, url, guide, order),
                )

        cur = await self.conn.execute("SELECT COUNT(*) AS c FROM faqs")
        row = await cur.fetchone()
        if row and int(row["c"]) == 0:
            for q, a, order in DEFAULT_FAQS:
                await self.conn.execute(
                    "INSERT INTO faqs(question, answer, sort_order, is_active) VALUES (?, ?, ?, 1)",
                    (q, a, order),
                )

    # ── Generic Query Helpers ──
    async def fetchone(self, sql: str, params: tuple[Any, ...] = ()) -> dict[str, Any] | None:
        cur = await self.conn.execute(sql, params)
        row = await cur.fetchone()
        return dict(row) if row else None

    async def fetchall(self, sql: str, params: tuple[Any, ...] = ()) -> list[dict[str, Any]]:
        cur = await self.conn.execute(sql, params)
        rows = await cur.fetchall()
        return [dict(r) for r in rows]

    async def execute(self, sql: str, params: tuple[Any, ...] = ()) -> int:
        cur = await self.conn.execute(sql, params)
        await self.conn.commit()
        return cur.lastrowid or 0

    # ── Settings Helpers ──
    async def get_setting(self, key: str, default: str = "", bot_id: int = 0) -> str:
        row = await self.fetchone(
            "SELECT value FROM settings WHERE bot_id = ? AND key = ?",
            (bot_id, key),
        )
        if row is not None:
            return row["value"]
        if bot_id != 0:
            mother = await self.fetchone(
                "SELECT value FROM settings WHERE bot_id = 0 AND key = ?",
                (key,),
            )
            if mother is not None:
                return mother["value"]
        return str(DEFAULT_SETTINGS.get(key, default))

    async def get_int_setting(self, key: str, default: int = 0, bot_id: int = 0) -> int:
        raw = await self.get_setting(key, str(default), bot_id=bot_id)
        try:
            return int(float(raw))
        except (ValueError, TypeError):
            return default

    async def get_bool_setting(self, key: str, default: bool = True, bot_id: int = 0) -> bool:
        raw = await self.get_setting(key, "1" if default else "0", bot_id=bot_id)
        return str(raw).strip().lower() in ("1", "true", "yes", "on")

    async def set_setting(self, key: str, value: Any, bot_id: int = 0) -> None:
        now = int(time.time())
        await self.conn.execute(
            """INSERT INTO settings(bot_id, key, value, updated_at)
               VALUES (?, ?, ?, ?)
               ON CONFLICT(bot_id, key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at""",
            (bot_id, key, str(value), now),
        )
        await self.conn.commit()

    # ── User & Atomic Wallet Ledger ──
    async def upsert_user(
        self,
        user_id: int,
        username: str = "",
        full_name: str = "",
        bot_id: int = 0,
        referred_by: int = 0,
        campaign_tag: str = "",
    ) -> tuple[dict[str, Any], bool]:
        """Insert or update user; returns (user_dict, is_new_user)."""
        now = int(time.time())
        existing = await self.fetchone(
            "SELECT * FROM users WHERE bot_id = ? AND user_id = ?",
            (bot_id, user_id),
        )
        if existing:
            await self.conn.execute(
                """UPDATE users
                   SET username = ?, full_name = ?, last_seen_at = ?
                   WHERE bot_id = ? AND user_id = ?""",
                (username or existing["username"], full_name or existing["full_name"], now, bot_id, user_id),
            )
            await self.conn.commit()
            updated = await self.fetchone("SELECT * FROM users WHERE bot_id = ? AND user_id = ?", (bot_id, user_id))
            return updated or existing, False

        ref = referred_by if (referred_by and referred_by != user_id) else 0
        await self.conn.execute(
            """INSERT INTO users(bot_id, user_id, username, full_name, referred_by, campaign_tag, created_at, last_seen_at)
               VALUES (?, ?, ?, ?, ?, ?, ?, ?)""",
            (bot_id, user_id, username or "", full_name or "", ref, campaign_tag or "", now, now),
        )
        await self.conn.commit()
        created = await self.fetchone("SELECT * FROM users WHERE bot_id = ? AND user_id = ?", (bot_id, user_id))
        return created or {}, True

    async def adjust_wallet(
        self,
        user_id: int,
        amount: int,
        tx_type: str,
        description: str = "",
        reference_id: str = "",
        bot_id: int = 0,
        allow_negative: bool = False,
    ) -> tuple[bool, int]:
        """Atomically credit/debit a user's wallet and record an immutable ledger entry."""
        now = int(time.time())
        await self.conn.execute("BEGIN IMMEDIATE")
        try:
            cur = await self.conn.execute(
                "SELECT wallet_balance, total_deposited FROM users WHERE bot_id = ? AND user_id = ?",
                (bot_id, user_id),
            )
            row = await cur.fetchone()
            if not row:
                await self.conn.execute(
                    """INSERT INTO users(bot_id, user_id, wallet_balance, created_at, last_seen_at)
                       VALUES (?, ?, 0, ?, ?)""",
                    (bot_id, user_id, now, now),
                )
                current_bal = 0
                total_dep = 0
            else:
                current_bal = int(row["wallet_balance"])
                total_dep = int(row["total_deposited"])

            new_bal = current_bal + int(amount)
            if new_bal < 0 and not allow_negative:
                await self.conn.execute("ROLLBACK")
                return False, current_bal

            new_dep = total_dep + (int(amount) if amount > 0 and tx_type in ("deposit", "card_topup") else 0)
            await self.conn.execute(
                "UPDATE users SET wallet_balance = ?, total_deposited = ? WHERE bot_id = ? AND user_id = ?",
                (new_bal, new_dep, bot_id, user_id),
            )
            await self.conn.execute(
                """INSERT INTO wallet_transactions(bot_id, user_id, amount, balance_after, tx_type, reference_id, description, created_at)
                   VALUES (?, ?, ?, ?, ?, ?, ?, ?)""",
                (bot_id, user_id, int(amount), new_bal, tx_type, str(reference_id), description, now),
            )
            await self.conn.commit()
            return True, new_bal
        except Exception:
            await self.conn.execute("ROLLBACK")
            raise

    async def record_purchase_spend(self, user_id: int, spent_toman: int, bot_id: int = 0) -> str:
        """Update user total_spent, loyalty_points, and recalculate VIP tier."""
        user = await self.fetchone("SELECT * FROM users WHERE bot_id = ? AND user_id = ?", (bot_id, user_id))
        if not user:
            return "bronze"
        new_spent = int(user["total_spent"]) + max(0, int(spent_toman))
        pts_rate = await self.get_int_setting("loyalty_points_per_10k", 1, bot_id=0)
        added_pts = (max(0, int(spent_toman)) // 10_000) * pts_rate
        new_pts = int(user["loyalty_points"]) + added_pts

        silver_min = await self.get_int_setting("vip_silver_min_spent", 500_000)
        gold_min = await self.get_int_setting("vip_gold_min_spent", 1_500_000)
        diamond_min = await self.get_int_setting("vip_diamond_min_spent", 4_000_000)

        tier = "bronze"
        if new_spent >= diamond_min:
            tier = "diamond"
        elif new_spent >= gold_min:
            tier = "gold"
        elif new_spent >= silver_min:
            tier = "silver"

        await self.execute(
            "UPDATE users SET total_spent = ?, loyalty_points = ?, vip_tier = ? WHERE bot_id = ? AND user_id = ?",
            (new_spent, new_pts, tier, bot_id, user_id),
        )
        return tier

    async def log_audit(self, actor_id: int, action: str, details: str = "") -> None:
        await self.execute(
            "INSERT INTO audit_logs(actor_id, action, details, created_at) VALUES (?, ?, ?, ?)",
            (actor_id, action, details[:1000], int(time.time())),
        )

    async def create_backup_file(self, dest_dir: Path) -> Path:
        """Create a consistent online backup of the SQLite database."""
        dest_dir.mkdir(parents=True, exist_ok=True)
        ts = time.strftime("%Y%m%d_%H%M%S")
        backup_path = dest_dir / f"vpnbot_backup_{ts}.db"
        await self.conn.execute("PRAGMA wal_checkpoint(FULL);")
        async with aiosqlite.connect(str(backup_path)) as bkp_conn:
            await self.conn.backup(bkp_conn)
        return backup_path

    async def restore_from_file(self, uploaded_path: Path) -> None:
        """Safely replace current SQLite file with a validated SQLite backup and reconnect."""
        # Verify SQLite header first
        header = uploaded_path.read_bytes()[:16]
        if not header.startswith(b"SQLite format 3"):
            raise ValueError("فایل ارسالی یک دیتابیس معتبر SQLite نیست.")
        await self.close()
        for suffix in ("-wal", "-shm"):
            wal = Path(str(self.db_path) + suffix)
            if wal.exists():
                wal.unlink()
        shutil.copy2(uploaded_path, self.db_path)
        await self.connect()
