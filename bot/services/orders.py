"""Order Fulfillment & Service Lifecycle Engine across Pasargad, 3X-UI, Alireza & Mirza."""

from __future__ import annotations

import json
import time
from datetime import datetime
from typing import Any

from bot.database import Database
from bot.panels.manager import PanelManager, build_panel_driver
from bot.utils.jalali import IRAN_TZ, format_bytes, format_jalali, format_remaining_days, progress_bar
from bot.utils.security import generate_service_username


class OrderService:
    def __init__(self, db: Database, panel_mgr: PanelManager) -> None:
        self.db = db
        self.panel_mgr = panel_mgr

    async def fulfill_approved_invoice(self, inv: dict[str, Any]) -> tuple[bool, str, dict[str, Any] | None]:
        """
        Execute business action for an approved invoice:
        - wallet_topup -> credit wallet + bonus
        - buy_plan / custom_plan -> provision VPN account on panel
        - renew_service / extra_gb / extra_days -> extend VPN account on panel
        - create_reseller_bot -> return ready-for-token activation signal
        """
        otype = inv["order_type"]
        uid = int(inv["user_id"])
        bot_id = int(inv["bot_id"])
        meta = json.loads(inv.get("meta_json") or "{}")

        # 1) Wallet Top-up
        if otype == "wallet_topup":
            amt = int(inv["payable_amount"])
            bonus = 0
            if bot_id == 0:
                bonus_pct = await self.db.get_int_setting("deposit_bonus_percent", 0)
                bonus_min = await self.db.get_int_setting("deposit_bonus_min", 500_000)
                if bonus_pct > 0 and amt >= bonus_min:
                    bonus = int(round(amt * bonus_pct / 100.0))
            total_credit = amt + bonus
            _, new_bal = await self.db.adjust_wallet(
                user_id=uid,
                amount=total_credit,
                tx_type="card_topup",
                description=f"شارژ کیف پول ({inv['invoice_code']})" + (f" + هدیه {bonus:,}" if bonus else ""),
                reference_id=inv["invoice_code"],
                bot_id=bot_id,
            )
            msg = (
                f"✅ حساب کیف پول شما به مبلغ <b>{amt:,} تومان</b> شارژ شد!\n"
                + (f"🎁 هدیه شارژ: <b>{bonus:,} تومان</b>\n" if bonus else "")
                + f"💰 موجودی فعلی: <b>{new_bal:,} تومان</b>"
            )
            return True, msg, {"new_balance": new_bal}

        # 2) Reseller Bot Activation Paid (350,000 Toman default)
        if otype == "create_reseller_bot":
            return (
                True,
                "🎉 پرداخت هزینه ساخت ربات نمایندگی با موفقیت تأیید شد!\n\n"
                "🤖 اکنون لطفاً <b>توکن ربات تلگرام</b> خود را (که از @BotFather دریافت کرده‌اید) ارسال نمایید تا ربات نمایندگی شما در همین لحظه روشن شود:",
                {"await_reseller_token": True},
            )

        # 3) Extend Reseller Bot Subscription
        if otype == "extend_reseller_bot":
            rbot_id = int(meta.get("reseller_bot_id") or 0)
            days = int(meta.get("days") or 30)
            rbot = await self.db.fetchone("SELECT * FROM reseller_bots WHERE id = ?", (rbot_id,))
            if rbot:
                now = int(time.time())
                base_exp = max(now, int(rbot["expires_at"] or 0))
                new_exp = base_exp + days * 86400
                await self.db.execute(
                    "UPDATE reseller_bots SET status = 'active', expires_at = ? WHERE id = ?",
                    (new_exp, rbot_id),
                )
                return True, f"✅ اشتراک ربات نمایندگی @{rbot['bot_username']} به مدت {days} روز تمدید شد!", rbot
            return False, "ربات نمایندگی یافت نشد.", None

        # 4) Renew / Extra GB / Extra Days on Existing Service
        if otype in ("renew_service", "extra_gb", "extra_days"):
            svc_id = int(inv["service_id"])
            svc = await self.db.fetchone("SELECT * FROM services WHERE id = ?", (svc_id,))
            if not svc:
                return False, "سرویس موردنظر یافت نشد.", None
            panel_row = await self.panel_mgr.get_panel(int(svc["panel_id"]))
            if not panel_row:
                return False, "پنل متصل به سرویس یافت نشد.", None

            add_gb = float(meta.get("add_gb") or 0)
            add_days = int(meta.get("add_days") or 0)
            if otype == "renew_service" and int(inv["plan_id"]) > 0:
                plan = await self.db.fetchone("SELECT * FROM plans WHERE id = ?", (int(inv["plan_id"]),))
                if plan:
                    add_gb = float(plan["traffic_gb"])
                    add_days = int(plan["duration_days"])

            driver = build_panel_driver(panel_row)
            ok, err = await driver.extend_user(
                username=svc["client_username"],
                add_gb=add_gb,
                add_days=add_days,
                inbound_id=str(svc["inbound_id"]),
                client_uuid=str(svc["client_uuid"]),
            )
            if not ok:
                await self._refund_on_failure(inv, f"خطای پنل هنگام تمدید: {err}")
                return False, f"⚠️ خطا در ارتباط با پنل ({err}). مبلغ به کیف پول شما بازگردانده شد.", None

            now = int(time.time())
            cur_exp = int(svc["expire_ts"] or 0)
            base_exp = max(now, cur_exp) if cur_exp > 0 else now
            new_exp = (base_exp + add_days * 86400) if add_days > 0 else cur_exp
            new_gb = float(svc["traffic_gb"]) + add_gb if add_gb > 0 else float(svc["traffic_gb"])
            await self.db.execute(
                """UPDATE services
                   SET traffic_gb = ?, expire_ts = ?, status = 'active',
                       warned_80 = 0, warned_95 = 0, warned_3d = 0, warned_1d = 0, updated_at = ?
                   WHERE id = ?""",
                (new_gb, new_exp, now, svc_id),
            )
            updated_svc = await self.db.fetchone("SELECT * FROM services WHERE id = ?", (svc_id,))
            return (
                True,
                f"✅ سرویس <code>{svc['client_username']}</code> با موفقیت ارتقا/تمدید یافت!\n"
                f"📊 حجم جدید: <b>{'نامحدود' if new_gb <= 0 else f'{new_gb:g} گیگابایت'}</b>\n"
                f"📅 انقضا: <b>{format_jalali(new_exp)}</b>",
                updated_svc,
            )

        # 5) Buy Standard Plan or Custom Plan -> Provision New VPN Client
        if otype in ("buy_plan", "custom_plan"):
            plan_id = int(inv["plan_id"])
            prod_id = int(inv["product_id"])
            plan = await self.db.fetchone("SELECT * FROM plans WHERE id = ?", (plan_id,)) if plan_id > 0 else None
            prod = await self.db.fetchone("SELECT * FROM products WHERE id = ?", (prod_id,)) if prod_id > 0 else None

            traffic_gb = float(meta.get("traffic_gb") if otype == "custom_plan" else (plan or {}).get("traffic_gb", 30))
            duration_days = int(meta.get("duration_days") if otype == "custom_plan" else (plan or {}).get("duration_days", 30))
            ip_limit = int((plan or {}).get("ip_limit") or (prod or {}).get("ip_limit") or 2)
            on_hold = bool(int((prod or {}).get("on_hold") or 0))
            preferred_panel_id = int((prod or {}).get("panel_id") or 0)
            backup_panel_id = int((prod or {}).get("backup_panel_id") or 0)
            inbound_id = str((prod or {}).get("inbound_id") or "")
            u_mode = str((prod or {}).get("username_mode") or "prefix_rand")
            u_prefix = str((prod or {}).get("username_prefix") or "vpn")

            user_row = await self.db.fetchone("SELECT * FROM users WHERE bot_id = ? AND user_id = ?", (bot_id, uid))
            cnt_row = await self.db.fetchone("SELECT COUNT(*) AS c FROM services WHERE user_id = ?", (uid,))
            seq = int((cnt_row or {}).get("c", 0)) + 1

            client_username = generate_service_username(
                mode=u_mode,
                prefix=u_prefix,
                user_id=uid,
                tg_username=str((user_row or {}).get("username") or ""),
                seq=seq,
                custom_name=str(meta.get("custom_username") or ""),
            )

            res, chosen_panel = await self.panel_mgr.provision_with_failover(
                preferred_panel_id=preferred_panel_id,
                backup_panel_id=backup_panel_id,
                username=client_username,
                traffic_gb=traffic_gb,
                duration_days=duration_days,
                inbound_id=inbound_id,
                ip_limit=ip_limit,
                on_hold=on_hold,
                note=f"tg:{uid}|inv:{inv['invoice_code']}|bot:{bot_id}",
            )

            if not res.success or not chosen_panel:
                await self.enqueue_retry(int(inv["id"]), res.error)
                await self._refund_on_failure(inv, res.error)
                return (
                    False,
                    f"⚠️ خطا در ساخت سرویس روی پنل ({res.error}).\n"
                    "💰 مبلغ پرداختی به‌صورت کامل به کیف پول شما در ربات منتقل شد تا در هر زمان دوباره خرید نمایید.",
                    None,
                )

            now = int(time.time())
            svc_id = await self.db.execute(
                """INSERT INTO services(
                       bot_id, user_id, panel_id, product_id, plan_id, invoice_id,
                       client_username, client_uuid, sub_id, inbound_id, alias_name, protocol,
                       traffic_gb, used_bytes, duration_days, expire_ts, ip_limit,
                       subscription_url, configs_json, status, is_trial, created_at, updated_at
                   ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?, ?, ?, 'active', 0, ?, ?)""",
                (
                    bot_id,
                    uid,
                    int(chosen_panel["id"]),
                    prod_id,
                    plan_id,
                    int(inv["id"]),
                    res.username,
                    res.client_uuid,
                    res.sub_id,
                    inbound_id or str(chosen_panel.get("default_inbound_id") or "1"),
                    str((plan or {}).get("name") or "سرویس اختصاصی"),
                    str((prod or {}).get("protocol") or "vless"),
                    traffic_gb,
                    duration_days,
                    res.expire_ts,
                    ip_limit,
                    res.subscription_url,
                    json.dumps(res.configs, ensure_ascii=False),
                    now,
                    now,
                ),
            )
            if plan_id > 0:
                await self.db.execute("UPDATE plans SET sold_count = sold_count + 1 WHERE id = ?", (plan_id,))

            svc = await self.db.fetchone("SELECT * FROM services WHERE id = ?", (svc_id,))
            footer = await self.db.get_setting("delivery_footer", "", bot_id=bot_id)
            delivery_text = self.format_service_card(svc or {}, chosen_panel["name"], header="🎉 <b>سرویس شما با موفقیت ساخته و فعال شد!</b>")
            if footer:
                delivery_text += f"\n\n{footer}"
            return True, delivery_text, svc

        return False, "نوع سفارش شناخته نشده است.", None

    async def _refund_on_failure(self, inv: dict[str, Any], error: str) -> None:
        total_paid = int(inv.get("payable_amount") or 0) + int(inv.get("wallet_used") or 0)
        if total_paid > 0:
            await self.db.adjust_wallet(
                user_id=int(inv["user_id"]),
                amount=total_paid,
                tx_type="auto_refund",
                description=f"بازگشت خودکار وجه به علت خطای پنل ({inv['invoice_code']})",
                reference_id=inv["invoice_code"],
                bot_id=int(inv["bot_id"]),
            )
            await self.db.execute("UPDATE invoices SET status = 'refunded' WHERE id = ?", (int(inv["id"]),))

    async def enqueue_retry(self, invoice_id: int, error: str) -> None:
        now = int(time.time())
        await self.db.execute(
            """INSERT INTO provisioning_queue(invoice_id, attempts, last_error, next_retry_at, status, created_at)
               VALUES (?, 1, ?, ?, 'logged', ?)""",
            (invoice_id, error[:400], now + 300, now),
        )

    async def create_trial_service(self, user_id: int, bot_id: int = 0) -> tuple[bool, str, dict[str, Any] | None]:
        if not await self.db.get_bool_setting("trial_enabled", True, bot_id=bot_id):
            return False, "دریافت اکانت تست رایگان موقتاً غیرفعال است.", None

        u = await self.db.fetchone("SELECT * FROM users WHERE bot_id = ? AND user_id = ?", (bot_id, user_id))
        if u and int(u.get("trial_used") or 0) >= 1:
            return False, "⚠️ شما قبلاً اکانت تست رایگان خود را دریافت کرده‌اید.", None

        # Daily global trial cap check
        daily_cap = await self.db.get_int_setting("trial_daily_cap", 100)
        today_start = int(datetime.now(tz=IRAN_TZ).replace(hour=0, minute=0, second=0, microsecond=0).timestamp())
        c_row = await self.db.fetchone(
            "SELECT COUNT(*) AS c FROM services WHERE is_trial = 1 AND created_at >= ?",
            (today_start,),
        )
        if daily_cap > 0 and int((c_row or {}).get("c", 0)) >= daily_cap:
            return False, "ظرفیت دریافت اکانت تست رایگان امروز تکمیل شده است. فردا مجدداً تلاش کنید.", None

        trial_gb = float(await self.db.get_setting("trial_gb", "1"))
        trial_days = await self.db.get_int_setting("trial_days", 1)
        trial_panel_id = await self.db.get_int_setting("trial_panel_id", 0)

        uname = generate_service_username(mode="prefix_rand", prefix="test", user_id=user_id)
        res, chosen_panel = await self.panel_mgr.provision_with_failover(
            preferred_panel_id=trial_panel_id,
            backup_panel_id=0,
            username=uname,
            traffic_gb=trial_gb,
            duration_days=trial_days,
            ip_limit=1,
            on_hold=False,
            note=f"trial|tg:{user_id}",
        )
        if not res.success or not chosen_panel:
            return False, f"⚠️ در حال حاضر هیچ سروری برای اکانت تست آماده نیست ({res.error}).", None

        now = int(time.time())
        svc_id = await self.db.execute(
            """INSERT INTO services(
                   bot_id, user_id, panel_id, client_username, client_uuid, sub_id, inbound_id,
                   alias_name, traffic_gb, duration_days, expire_ts, ip_limit,
                   subscription_url, configs_json, status, is_trial, created_at, updated_at
               ) VALUES (?, ?, ?, ?, ?, ?, ?, 'اکانت تست رایگان 🎁', ?, ?, ?, 1, ?, ?, 'active', 1, ?, ?)""",
            (
                bot_id,
                user_id,
                int(chosen_panel["id"]),
                res.username,
                res.client_uuid,
                res.sub_id,
                str(chosen_panel.get("default_inbound_id") or "1"),
                trial_gb,
                trial_days,
                res.expire_ts,
                res.subscription_url,
                json.dumps(res.configs, ensure_ascii=False),
                now,
                now,
            ),
        )
        await self.db.execute("UPDATE users SET trial_used = 1 WHERE bot_id = ? AND user_id = ?", (bot_id, user_id))
        svc = await self.db.fetchone("SELECT * FROM services WHERE id = ?", (svc_id,))
        text = self.format_service_card(svc or {}, chosen_panel["name"], header="🎁 <b>اکانت تست رایگان شما فعال شد!</b>")
        return True, text, svc

    async def sync_service_stats(self, svc_id: int) -> dict[str, Any] | None:
        svc = await self.db.fetchone("SELECT * FROM services WHERE id = ?", (svc_id,))
        if not svc:
            return None
        panel_row = await self.panel_mgr.get_panel(int(svc["panel_id"]))
        if not panel_row:
            return svc
        driver = build_panel_driver(panel_row)
        stats = await driver.get_user(
            username=svc["client_username"],
            inbound_id=str(svc["inbound_id"]),
            client_uuid=str(svc["client_uuid"]),
        )
        if stats.exists:
            now = int(time.time())
            total_gb = (stats.total_bytes / (1024 ** 3)) if stats.total_bytes > 0 else float(svc["traffic_gb"])
            exp_ts = stats.expire_ts if stats.expire_ts > 0 else int(svc["expire_ts"])
            new_status = "active" if stats.enabled else "disabled"
            if exp_ts > 0 and exp_ts < now:
                new_status = "expired"
            sub_url = stats.subscription_url or svc["subscription_url"]
            cfgs = json.dumps(stats.configs, ensure_ascii=False) if stats.configs else svc["configs_json"]
            await self.db.execute(
                """UPDATE services
                   SET used_bytes = ?, traffic_gb = ?, expire_ts = ?, subscription_url = ?,
                       configs_json = ?, status = ?, updated_at = ?
                   WHERE id = ?""",
                (stats.used_bytes, round(total_gb, 2), exp_ts, sub_url, cfgs, new_status, now, svc_id),
            )
            svc = await self.db.fetchone("SELECT * FROM services WHERE id = ?", (svc_id,))
            if svc:
                svc["online_at"] = stats.online_at
        return svc

    async def revoke_service_link(self, svc_id: int, user_id: int) -> tuple[bool, str]:
        svc = await self.db.fetchone("SELECT * FROM services WHERE id = ? AND user_id = ?", (svc_id, user_id))
        if not svc:
            return False, "سرویس یافت نشد."
        max_revokes = await self.db.get_int_setting("service_revoke_limit", 5)
        if max_revokes > 0 and int(svc["revoke_count"]) >= max_revokes:
            return False, f"سقف مجاز تغییر لینک ({max_revokes} بار) برای این سرویس پر شده است."

        panel_row = await self.panel_mgr.get_panel(int(svc["panel_id"]))
        if not panel_row:
            return False, "پنل سرویس در دسترس نیست."
        driver = build_panel_driver(panel_row)
        res = await driver.revoke_sub(
            username=svc["client_username"],
            inbound_id=str(svc["inbound_id"]),
            client_uuid=str(svc["client_uuid"]),
        )
        if not res.success:
            return False, f"خطا در تغییر لینک روی پنل: {res.error}"

        sub_url = res.subscription_url or svc["subscription_url"]
        cfgs = json.dumps(res.configs, ensure_ascii=False) if res.configs else svc["configs_json"]
        await self.db.execute(
            """UPDATE services
               SET client_uuid = ?, sub_id = ?, subscription_url = ?, configs_json = ?,
                   revoke_count = revoke_count + 1, updated_at = ?
               WHERE id = ?""",
            (res.client_uuid or svc["client_uuid"], res.sub_id or svc["sub_id"], sub_url, cfgs, int(time.time()), svc_id),
        )
        return True, "✅ لینک اشتراک و شناسه امنیتی سرویس با موفقیت تغییر کرد! لطفاً لینک جدید را کپی نمایید."

    async def migrate_service_location(self, svc_id: int, user_id: int, target_panel_id: int) -> tuple[bool, str]:
        svc = await self.sync_service_stats(svc_id)
        if not svc or int(svc["user_id"]) != user_id:
            return False, "سرویس یافت نشد."
        if int(svc["panel_id"]) == target_panel_id:
            return False, "سرویس شما هم‌اکنون روی همین سرور قرار دارد."

        target_panel = await self.panel_mgr.get_panel(target_panel_id)
        old_panel = await self.panel_mgr.get_panel(int(svc["panel_id"]))
        if not target_panel or not int(target_panel["is_active"]):
            return False, "سرور مقصد فعال نیست."

        now = int(time.time())
        rem_days = max(1, int((int(svc["expire_ts"]) - now) / 86400)) if int(svc["expire_ts"]) > 0 else 0
        total_b = float(svc["traffic_gb"]) * (1024 ** 3)
        rem_gb = max(0.5, round((total_b - int(svc["used_bytes"])) / (1024 ** 3), 2)) if float(svc["traffic_gb"]) > 0 else 0

        new_driver = build_panel_driver(target_panel)
        new_uname = generate_service_username(prefix="mig", user_id=user_id)
        res = await new_driver.create_user(
            username=new_uname,
            traffic_gb=rem_gb,
            duration_days=rem_days,
            inbound_id=str(target_panel.get("default_inbound_id") or "1"),
            ip_limit=int(svc["ip_limit"] or 2),
            note=f"migrated_from:{svc['id']}",
        )
        if not res.success:
            return False, f"خطا در انتقال به سرور جدید: {res.error}"

        # Remove from old panel best-effort
        if old_panel:
            try:
                old_drv = build_panel_driver(old_panel)
                await old_drv.delete_user(svc["client_username"], str(svc["inbound_id"]), str(svc["client_uuid"]))
                await self.db.execute(
                    "UPDATE panels SET active_configs = MAX(0, active_configs - 1) WHERE id = ?",
                    (int(old_panel["id"]),),
                )
            except Exception:
                pass

        await self.db.execute("UPDATE panels SET active_configs = active_configs + 1 WHERE id = ?", (target_panel_id,))
        await self.db.execute(
            """UPDATE services
               SET panel_id = ?, client_username = ?, client_uuid = ?, sub_id = ?, inbound_id = ?,
                   traffic_gb = ?, used_bytes = 0, subscription_url = ?, configs_json = ?, updated_at = ?
               WHERE id = ?""",
            (
                target_panel_id,
                res.username,
                res.client_uuid,
                res.sub_id,
                str(target_panel.get("default_inbound_id") or "1"),
                rem_gb,
                res.subscription_url,
                json.dumps(res.configs, ensure_ascii=False),
                now,
                svc_id,
            ),
        )
        return True, f"🌍 سرویس شما با موفقیت به سرور <b>{target_panel['name']}</b> منتقل شد!"

    async def refund_service(self, svc_id: int, user_id: int) -> tuple[bool, str]:
        if not await self.db.get_bool_setting("service_refund_enabled", True):
            return False, "قابلیت لغو و عودت وجه غیرفعال است."
        svc = await self.sync_service_stats(svc_id)
        if not svc or int(svc["user_id"]) != user_id or svc["status"] != "active" or int(svc["is_trial"]):
            return False, "این سرویس قابل عودت وجه نیست."

        inv = await self.db.fetchone("SELECT * FROM invoices WHERE id = ?", (int(svc["invoice_id"]),))
        paid = int((inv or {}).get("payable_amount") or 0) + int((inv or {}).get("wallet_used") or 0)
        if paid <= 0:
            return False, "مبلغ قابل بازگشت برای این سرویس ثبت نشده است."

        now = int(time.time())
        time_ratio = 1.0
        if int(svc["duration_days"]) > 0 and int(svc["expire_ts"]) > now:
            rem_sec = max(0, int(svc["expire_ts"]) - now)
            time_ratio = min(1.0, rem_sec / (int(svc["duration_days"]) * 86400))
        elif int(svc["expire_ts"]) > 0 and int(svc["expire_ts"]) <= now:
            return False, "مهلت زمانی سرویس به پایان رسیده است."

        vol_ratio = 1.0
        if float(svc["traffic_gb"]) > 0:
            tot_b = float(svc["traffic_gb"]) * (1024 ** 3)
            rem_b = max(0.0, tot_b - float(svc["used_bytes"]))
            vol_ratio = min(1.0, rem_b / tot_b)

        refund_amt = int(round(paid * min(time_ratio, vol_ratio) * 0.9))  # 10% cancellation fee
        if refund_amt < 1000:
            return False, "مقدار باقی‌مانده سرویس کمتر از حداقل مبلغ قابل عودت است."

        panel_row = await self.panel_mgr.get_panel(int(svc["panel_id"]))
        if panel_row:
            drv = build_panel_driver(panel_row)
            await drv.delete_user(svc["client_username"], str(svc["inbound_id"]), str(svc["client_uuid"]))
            await self.db.execute(
                "UPDATE panels SET active_configs = MAX(0, active_configs - 1) WHERE id = ?",
                (int(panel_row["id"]),),
            )

        await self.db.execute("UPDATE services SET status = 'refunded', updated_at = ? WHERE id = ?", (now, svc_id))
        _, new_bal = await self.db.adjust_wallet(
            user_id=user_id,
            amount=refund_amt,
            tx_type="service_refund",
            description=f"عودت وجه سرویس لغوشده {svc['client_username']}",
            reference_id=str(svc_id),
            bot_id=int(svc["bot_id"]),
        )
        return True, f"✅ سرویس لغو شد و مبلغ <b>{refund_amt:,} تومان</b> به کیف پول شما بازگشت داده شد.\n💰 موجودی جدید: <b>{new_bal:,} تومان</b>"

    def format_service_card(self, svc: dict[str, Any], panel_name: str = "", header: str = "📦 <b>مشخصات سرویس اختصاصی شما</b>") -> str:
        total_b = int(float(svc.get("traffic_gb") or 0) * (1024 ** 3))
        used_b = int(svc.get("used_bytes") or 0)
        rem_b = max(0, total_b - used_b) if total_b > 0 else 0
        bar = progress_bar(used_b, total_b)
        st_map = {
            "active": "🟢 فعال",
            "expired": "🔴 منقضی شده",
            "disabled": "⛔ غیرفعال",
            "refunded": "💸 عودت داده شده",
        }
        status_txt = st_map.get(str(svc.get("status")), "🟢 فعال")
        alias = svc.get("alias_name") or svc.get("client_username")
        lines = [
            header,
            "━━━━━━━━━━━━━━━━━━",
            f"🏷 <b>نام سرویس:</b> {alias}",
            f"👤 <b>شناسه کاربری:</b> <code>{svc.get('client_username')}</code>",
            f"📡 <b>وضعیت:</b> {status_txt}",
        ]
        if panel_name:
            lines.append(f"🌍 <b>سرور:</b> {panel_name}")
        if svc.get("online_at"):
            lines.append(f"🕓 <b>آخرین اتصال:</b> {svc['online_at']}")
        lines.extend(
            [
                f"📊 <b>حجم کل:</b> {format_bytes(total_b)}",
                f"📉 <b>مصرف شده:</b> {format_bytes(used_b)}",
                f"🔋 <b>باقی‌مانده:</b> {format_bytes(rem_b) if total_b > 0 else 'نامحدود ♾️'}",
                f"📈 <b>نمودار مصرف:</b> <code>{bar}</code>",
                f"⏳ <b>زمان باقی‌مانده:</b> {format_remaining_days(svc.get('expire_ts'))}",
                f"📅 <b>تاریخ انقضا:</b> {format_jalali(svc.get('expire_ts'))}",
            ]
        )
        if svc.get("subscription_url"):
            lines.append(f"\n🔗 <b>لینک سابسکریپشن (اشتراک هوشمند):</b>\n<code>{svc['subscription_url']}</code>")

        cfgs = json.loads(svc.get("configs_json") or "[]") if isinstance(svc.get("configs_json"), str) else (svc.get("configs_json") or [])
        if cfgs and not svc.get("subscription_url"):
            lines.append(f"\n🔑 <b>کانفیگ مستقیم:</b>\n<code>{cfgs[0]}</code>")
        return "\n".join(lines)
