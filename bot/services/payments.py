"""Payment Service: Card-to-Card Manual Verification, Multi-Card Rotation, Duplicate Hash Anti-Fraud & Wallet."""

from __future__ import annotations

import json
import random
import time
from datetime import datetime
from typing import Any

from bot.database import Database
from bot.utils.jalali import IRAN_TZ
from bot.utils.security import generate_invoice_code


class PaymentService:
    def __init__(self, db: Database) -> None:
        self.db = db
        self._rr_counter: int = 0

    def _today_str(self) -> str:
        return datetime.now(tz=IRAN_TZ).strftime("%Y-%m-%d")

    async def is_card_gateway_open(self) -> tuple[bool, str]:
        if not await self.db.get_bool_setting("card_to_card_enabled", True):
            return False, "درگاه کارت به کارت موقتاً غیرفعال است."
        hours = (await self.db.get_setting("card_work_hours", "")).strip()
        if hours and "-" in hours:
            try:
                start_s, end_s = hours.split("-", 1)
                sh, sm = [int(x) for x in start_s.strip().split(":")]
                eh, em = [int(x) for x in end_s.strip().split(":")]
                now_dt = datetime.now(tz=IRAN_TZ)
                cur_m = now_dt.hour * 60 + now_dt.minute
                st_m = sh * 60 + sm
                en_m = eh * 60 + em
                if en_m == 24 * 60:
                    en_m = 23 * 60 + 59
                if st_m <= en_m and not (st_m <= cur_m <= en_m):
                    return False, f"درگاه کارت‌به‌کارت فقط در ساعات {hours} فعال است."
            except Exception:
                pass
        return True, ""

    async def select_bank_card(self, amount: int, bot_id: int = 0) -> dict[str, Any] | None:
        """Round-robin multi-card rotation respecting daily card limits."""
        cards = await self.db.fetchall(
            "SELECT * FROM bank_cards WHERE bot_id = ? AND is_active = 1 ORDER BY priority DESC, id ASC",
            (bot_id,),
        )
        if not cards:
            return None
        today = self._today_str()
        eligible: list[dict[str, Any]] = []
        for c in cards:
            today_total = int(c["today_total"]) if c.get("today_date") == today else 0
            limit = int(c["daily_limit"] or 0)
            if limit <= 0 or (today_total + amount) <= limit:
                eligible.append(c)

        pool = eligible or cards
        self._rr_counter = (self._rr_counter + 1) % len(pool)
        return pool[self._rr_counter]

    async def create_invoice(
        self,
        *,
        user_id: int,
        order_type: str,
        base_amount: int,
        payable_amount: int,
        bot_id: int = 0,
        plan_id: int = 0,
        product_id: int = 0,
        service_id: int = 0,
        discount_amount: int = 0,
        meta: dict[str, Any] | None = None,
    ) -> dict[str, Any]:
        now = int(time.time())
        exp_mins = await self.db.get_int_setting("invoice_expire_minutes", 60)
        payable = max(0, int(payable_amount))

        # Optional randomized last digits (1..499 Toman) for exact receipt matching
        if payable >= 5000 and await self.db.get_bool_setting("randomize_payment_amount", False):
            payable = (payable // 1000) * 1000 + random.randint(11, 499)

        code = generate_invoice_code()
        inv_id = await self.db.execute(
            """INSERT INTO invoices(
                   invoice_code, bot_id, user_id, order_type, plan_id, product_id, service_id,
                   base_amount, discount_amount, payable_amount, status, meta_json, expires_at, created_at
               ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending_payment', ?, ?, ?)""",
            (
                code,
                bot_id,
                user_id,
                order_type,
                plan_id,
                product_id,
                service_id,
                int(base_amount),
                int(discount_amount),
                payable,
                json.dumps(meta or {}, ensure_ascii=False),
                now + exp_mins * 60,
                now,
            ),
        )
        inv = await self.db.fetchone("SELECT * FROM invoices WHERE id = ?", (inv_id,))
        return inv or {}

    async def apply_coupon_to_invoice(
        self, invoice_id: int, user_id: int, code: str, bot_id: int = 0
    ) -> tuple[bool, str, dict[str, Any] | None]:
        clean = code.strip().upper()
        inv = await self.db.fetchone("SELECT * FROM invoices WHERE id = ? AND user_id = ?", (invoice_id, user_id))
        if not inv or inv["status"] != "pending_payment":
            return False, "فاکتور معتبر نیست یا منقضی شده است.", None
        if inv.get("coupon_code"):
            return False, "روی این فاکتور قبلاً کد تخفیف ثبت شده است.", None

        coupon = await self.db.fetchone(
            "SELECT * FROM coupons WHERE bot_id = ? AND UPPER(code) = ? AND is_active = 1",
            (bot_id, clean),
        )
        if not coupon:
            return False, "❌ کد تخفیف واردشده نامعتبر یا غیرفعال است.", None

        now = int(time.time())
        if int(coupon["expires_at"] or 0) > 0 and now > int(coupon["expires_at"]):
            return False, "⏰ مهلت استفاده از این کد تخفیف به پایان رسیده است.", None
        if int(coupon["max_uses"] or 0) > 0 and int(coupon["used_count"]) >= int(coupon["max_uses"]):
            return False, "❌ ظرفیت استفاده از این کد تخفیف تکمیل شده است.", None

        used_by_me = await self.db.fetchone(
            "SELECT COUNT(*) AS c FROM coupon_usages WHERE coupon_id = ? AND user_id = ?",
            (int(coupon["id"]), user_id),
        )
        if int(coupon["per_user_limit"] or 0) > 0 and int((used_by_me or {}).get("c", 0)) >= int(coupon["per_user_limit"]):
            return False, "⚠️ شما قبلاً از این کد تخفیف استفاده کرده‌اید.", None

        cur_payable = int(inv["payable_amount"])
        if int(coupon["min_order"] or 0) > cur_payable:
            return False, f"حداقل مبلغ سفارش برای این کد {int(coupon['min_order']):,} تومان است.", None

        if int(coupon["plan_id"] or 0) > 0 and int(coupon["plan_id"]) != int(inv["plan_id"]):
            return False, "این کد تخفیف مخصوص پلن دیگری است.", None

        if coupon["discount_type"] == "percent":
            disc = int(round(cur_payable * int(coupon["discount_value"]) / 100.0))
            if int(coupon["max_discount"] or 0) > 0:
                disc = min(disc, int(coupon["max_discount"]))
        else:
            disc = int(coupon["discount_value"])

        disc = min(cur_payable, max(0, disc))
        new_payable = cur_payable - disc
        total_disc = int(inv["discount_amount"]) + disc

        await self.db.execute(
            "UPDATE invoices SET discount_amount = ?, payable_amount = ?, coupon_code = ? WHERE id = ?",
            (total_disc, new_payable, clean, invoice_id),
        )
        await self.db.execute("UPDATE coupons SET used_count = used_count + 1 WHERE id = ?", (int(coupon["id"]),))
        await self.db.execute(
            "INSERT INTO coupon_usages(coupon_id, user_id, invoice_id, used_at) VALUES (?, ?, ?, ?)",
            (int(coupon["id"]), user_id, invoice_id, now),
        )
        updated = await self.db.fetchone("SELECT * FROM invoices WHERE id = ?", (invoice_id,))
        return True, f"✅ کد تخفیف اعمال شد! مبلغ {disc:,} تومان کسر گردید.", updated

    async def submit_card_receipt(
        self,
        *,
        invoice_id: int,
        user_id: int,
        card_id: int,
        file_id: str = "",
        file_unique_id: str = "",
        receipt_hash: str = "",
        receipt_text: str = "",
        wallet_reserved: int = 0,
    ) -> tuple[bool, str, dict[str, Any] | None]:
        inv = await self.db.fetchone("SELECT * FROM invoices WHERE id = ? AND user_id = ?", (invoice_id, user_id))
        if not inv or inv["status"] != "pending_payment":
            return False, "این فاکتور دیگر در وضعیت انتظار پرداخت نیست.", None

        max_pending = await self.db.get_int_setting("max_pending_receipts_per_user", 3)
        cnt_row = await self.db.fetchone(
            "SELECT COUNT(*) AS c FROM invoices WHERE bot_id = ? AND user_id = ? AND status = 'pending_review'",
            (int(inv["bot_id"]), user_id),
        )
        if int((cnt_row or {}).get("c", 0)) >= max_pending:
            return False, f"⚠️ شما هم‌اکنون {max_pending} فیش در انتظار بررسی دارید. لطفاً تا تعیین وضعیت صبر کنید.", None

        # Check duplicate receipt hash or file_unique_id across all historical invoices!
        is_dup = 0
        if receipt_hash:
            dup = await self.db.fetchone(
                "SELECT id FROM invoices WHERE receipt_hash = ? AND id != ? LIMIT 1",
                (receipt_hash, invoice_id),
            )
            if dup:
                is_dup = 1
        if not is_dup and file_unique_id:
            dup2 = await self.db.fetchone(
                "SELECT id FROM invoices WHERE receipt_unique_id = ? AND id != ? LIMIT 1",
                (file_unique_id, invoice_id),
            )
            if dup2:
                is_dup = 1

        await self.db.execute(
            """UPDATE invoices
               SET card_id = ?, receipt_file_id = ?, receipt_unique_id = ?, receipt_hash = ?,
                   receipt_text = ?, is_duplicate_hash = ?, wallet_used = ?, status = 'pending_review'
               WHERE id = ?""",
            (
                card_id,
                file_id,
                file_unique_id,
                receipt_hash,
                receipt_text[:600],
                is_dup,
                wallet_reserved,
                invoice_id,
            ),
        )
        updated = await self.db.fetchone("SELECT * FROM invoices WHERE id = ?", (invoice_id,))
        return True, "✅ رسید پرداخت شما با موفقیت ثبت شد و برای بررسی به واحد مالی ارسال گردید.", updated

    async def approve_invoice_atomic(
        self,
        invoice_id: int,
        reviewer_id: int,
        override_amount: int | None = None,
    ) -> tuple[bool, str, dict[str, Any] | None]:
        """Atomically lock & approve a pending_review / pending_payment invoice (prevents double-click race)."""
        now = int(time.time())
        await self.db.conn.execute("BEGIN IMMEDIATE")
        try:
            cur = await self.db.conn.execute("SELECT * FROM invoices WHERE id = ?", (invoice_id,))
            row = await cur.fetchone()
            if not row:
                await self.db.conn.execute("ROLLBACK")
                return False, "فاکتور یافت نشد.", None
            inv = dict(row)
            if inv["status"] == "approved":
                await self.db.conn.execute("ROLLBACK")
                return False, "⚠️ این فاکتور قبلاً تأیید و پردازش شده است.", None
            if inv["status"] not in ("pending_review", "pending_payment"):
                await self.db.conn.execute("ROLLBACK")
                return False, f"وضعیت فعلی فاکتور قابل تأیید نیست ({inv['status']}).", None

            final_amt = int(override_amount) if override_amount is not None else int(inv["payable_amount"])
            await self.db.conn.execute(
                "UPDATE invoices SET status = 'approved', payable_amount = ?, reviewed_by = ?, reviewed_at = ? WHERE id = ?",
                (final_amt, reviewer_id, now, invoice_id),
            )

            # Update bank card daily counter if paid via card
            card_id = int(inv.get("card_id") or 0)
            if card_id > 0:
                today = self._today_str()
                c_cur = await self.db.conn.execute("SELECT today_total, today_date FROM bank_cards WHERE id = ?", (card_id,))
                c_row = await c_cur.fetchone()
                if c_row:
                    prev_tot = int(c_row["today_total"]) if c_row["today_date"] == today else 0
                    await self.db.conn.execute(
                        "UPDATE bank_cards SET today_total = ?, today_date = ? WHERE id = ?",
                        (prev_tot + final_amt, today, card_id),
                    )

            # Reset user's consecutive failed_receipts counter on valid payment
            await self.db.conn.execute(
                "UPDATE users SET failed_receipts = 0 WHERE bot_id = ? AND user_id = ?",
                (int(inv["bot_id"]), int(inv["user_id"])),
            )
            await self.db.conn.commit()
            updated = await self.db.fetchone("SELECT * FROM invoices WHERE id = ?", (invoice_id,))
            return True, "✅ فاکتور با موفقیت تأیید شد.", updated
        except Exception as exc:
            await self.db.conn.execute("ROLLBACK")
            return False, f"خطای دیتابیس: {exc}", None

    async def reject_invoice(
        self, invoice_id: int, reviewer_id: int, reason: str = "عدم تطابق اطلاعات واریز"
    ) -> tuple[bool, dict[str, Any] | None, bool]:
        """Reject a receipt, refund any reserved hybrid wallet balance, and auto-ban after 3 fake receipts."""
        inv = await self.db.fetchone("SELECT * FROM invoices WHERE id = ?", (invoice_id,))
        if not inv or inv["status"] not in ("pending_review", "pending_payment"):
            return False, None, False

        await self.db.execute(
            "UPDATE invoices SET status = 'rejected', reject_reason = ?, reviewed_by = ?, reviewed_at = ? WHERE id = ?",
            (reason[:300], reviewer_id, int(time.time()), invoice_id),
        )

        # Refund any hybrid wallet reservation
        reserved = int(inv.get("wallet_used") or 0)
        if reserved > 0:
            await self.db.adjust_wallet(
                user_id=int(inv["user_id"]),
                amount=reserved,
                tx_type="refund_hybrid",
                description=f"بازگشت کسر کیف پول فاکتور ردشده {inv['invoice_code']}",
                reference_id=inv["invoice_code"],
                bot_id=int(inv["bot_id"]),
            )

        # Increment consecutive failed receipts; auto-ban on >= 3
        bot_id = int(inv["bot_id"])
        uid = int(inv["user_id"])
        await self.db.execute(
            "UPDATE users SET failed_receipts = failed_receipts + 1 WHERE bot_id = ? AND user_id = ?",
            (bot_id, uid),
        )
        u = await self.db.fetchone("SELECT failed_receipts FROM users WHERE bot_id = ? AND user_id = ?", (bot_id, uid))
        auto_banned = False
        if u and int(u["failed_receipts"]) >= 3 and bot_id == 0:
            await self.db.execute(
                "UPDATE users SET is_banned = 1, ban_reason = 'ارسال ۳ رسید جعلی متوالی' WHERE bot_id = 0 AND user_id = ?",
                (uid,),
            )
            auto_banned = True

        updated = await self.db.fetchone("SELECT * FROM invoices WHERE id = ?", (invoice_id,))
        return True, updated, auto_banned

    async def process_rewards_after_purchase(self, user_id: int, paid_amount: int, invoice_code: str, bot_id: int = 0) -> list[tuple[int, str]]:
        """Process Cashback + Lifetime Referral Commission on Mother Bot purchases. Returns notifications [(uid, msg)]."""
        notifications: list[tuple[int, str]] = []
        if paid_amount <= 0 or bot_id != 0:
            return notifications

        await self.db.record_purchase_spend(user_id=user_id, spent_toman=paid_amount, bot_id=0)

        # 1) Cashback
        cb_pct = await self.db.get_int_setting("cashback_percent", 0)
        if cb_pct > 0:
            cb_amt = int(round(paid_amount * cb_pct / 100.0))
            if cb_amt >= 100:
                await self.db.adjust_wallet(
                    user_id=user_id,
                    amount=cb_amt,
                    tx_type="cashback",
                    description=f"کش‌بک {cb_pct}% خرید فاکتور {invoice_code}",
                    reference_id=invoice_code,
                    bot_id=0,
                )
                notifications.append((user_id, f"🎁 مبلغ <b>{cb_amt:,} تومان</b> هدیه کش‌بک به کیف پول شما اضافه شد!"))

        # 2) Referral Commission
        if await self.db.get_bool_setting("referral_enabled", True):
            u = await self.db.fetchone("SELECT referred_by FROM users WHERE bot_id = 0 AND user_id = ?", (user_id,))
            ref_id = int((u or {}).get("referred_by") or 0)
            ref_pct = await self.db.get_int_setting("referral_purchase_percent", 10)
            if ref_id > 0 and ref_pct > 0:
                comm = int(round(paid_amount * ref_pct / 100.0))
                if comm >= 100:
                    await self.db.adjust_wallet(
                        user_id=ref_id,
                        amount=comm,
                        tx_type="referral_commission",
                        description=f"پورسانت {ref_pct}% خرید زیرمجموعه ({invoice_code})",
                        reference_id=invoice_code,
                        bot_id=0,
                    )
                    await self.db.execute(
                        "UPDATE users SET referral_earnings = referral_earnings + ? WHERE bot_id = 0 AND user_id = ?",
                        (comm, ref_id),
                    )
                    notifications.append(
                        (ref_id, f"🎉 تبریک! یکی از زیرمجموعه‌های شما خرید انجام داد و <b>{comm:,} تومان</b> پورسانت به کیف پول شما واریز شد!")
                    )

        return notifications
