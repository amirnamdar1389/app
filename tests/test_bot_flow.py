"""End-to-End tests for Colored Glassy Buttons, Category/Product/Plan, Card-to-Card Manual Approval & 350k Reseller Bot."""

from __future__ import annotations

import json
from pathlib import Path
from typing import Any

import httpx
import pytest

from bot.database import Database
from bot.handlers.admin_handlers import AdminHandlers
from bot.handlers.reseller_handlers import ResellerHandlers
from bot.handlers.router import BotRouter
from bot.handlers.user_handlers import UserHandlers
from bot.panels.manager import PanelManager
from bot.services.catalog import CatalogService
from bot.services.extras import ExtrasService
from bot.services.orders import OrderService
from bot.services.payments import PaymentService
from bot.services.reseller import ResellerService
from bot.states import StateStore
from bot.telegram_api import MultiBotOrchestrator, TelegramBotClient, glassy_btn, inline_kb
from bot.utils.qr import generate_qr_png


@pytest.mark.asyncio
async def test_colored_glassy_buttons_and_fallback() -> None:
    btn_blue = glassy_btn("خرید سرویس", "buy", style="primary")
    btn_green = glassy_btn("تأیید فیش", "ok", style="success")
    btn_red = glassy_btn("رد رسید", "no", style="danger")
    btn_copy = glassy_btn("کپی کارت", copy_text="6037997100001111", style="primary")

    assert btn_blue["style"] == "primary"
    assert btn_green["style"] == "success"
    assert btn_red["style"] == "danger"
    assert btn_copy["copy_text"] == {"text": "6037997100001111"}

    # Test automatic fallback if an outdated Bot API endpoint rejects `style`
    calls: list[dict[str, Any]] = []

    def tg_handler(req: httpx.Request) -> httpx.Response:
        payload = json.loads(req.content.decode())
        calls.append(payload)
        if len(calls) == 1:
            return httpx.Response(400, json={"ok": False, "error_code": 400, "description": "Bad Request: invalid button style"})
        return httpx.Response(200, json={"ok": True, "result": {"message_id": 10}})

    client = TelegramBotClient("123456:ABCDEF_TEST_TOKEN_123456789012345", transport=httpx.MockTransport(tg_handler))
    res = await client.send_message(111, "سلام", reply_markup=inline_kb([[btn_blue, btn_green]]))
    await client.close()

    assert res["ok"] is True
    assert len(calls) == 2
    assert "style" in calls[0]["reply_markup"]["inline_keyboard"][0][0]
    assert "style" not in calls[1]["reply_markup"]["inline_keyboard"][0][0]


@pytest.mark.asyncio
async def test_full_e2e_catalog_card_to_card_and_reseller_350k(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    db = Database(tmp_path / "test_bot.db")
    await db.connect()

    # Verify default reseller bot fee is 350,000 Toman!
    resellers = ResellerService(db)
    assert await resellers.get_creation_fee() == 350_000

    # Add a mock Mirza panel into DB and monkeypatch driver creation
    panel_id = await db.execute(
        """INSERT INTO panels(name, panel_type, url, api_token, default_inbound_id, is_active, created_at)
           VALUES ('آلمان VIP', 'mirza', 'https://mirza.local/api/service.php', 'tok123', '1', 1, 1700000000)"""
    )

    from bot.panels.mirza import MirzaPanelDriver
    orig_init = MirzaPanelDriver.__init__

    def patched_mirza_init(self, panel_row, transport=None):
        def mock_mirza(req: httpx.Request) -> httpx.Response:
            if req.method == "POST":
                b = json.loads(req.content.decode())
                return httpx.Response(
                    200,
                    json={
                        "status": True,
                        "obj": {
                            "username": b["username"],
                            "subscription_url": f"https://mirza.local/sub/{b['username']}",
                            "links": [f"vless://uuid@de.local:443#{b['username']}"],
                        },
                    },
                )
            return httpx.Response(200, json={"status": True, "obj": []})

        orig_init(self, panel_row, transport=httpx.MockTransport(mock_mirza))

    monkeypatch.setattr(MirzaPanelDriver, "__init__", patched_mirza_init)

    panel_mgr = PanelManager(db)
    catalog = CatalogService(db)
    payments = PaymentService(db)
    orders = OrderService(db, panel_mgr)
    extras = ExtrasService(db)
    states = StateStore()

    # 1) Create Category -> Product -> Plan
    cat_id = await catalog.create_category("سرورهای آلمان", emoji="🇩🇪", button_style="primary")
    prod_id = await catalog.create_product(cat_id, panel_id, "آلمان اختصاصی", inbound_id="1", ip_limit=2)
    plan_id = await catalog.create_plan(prod_id, "یک‌ماهه ۵۰ گیگ", traffic_gb=50, duration_days=30, price_toman=150_000, button_style="success")

    # 2) Add Bank Card for Manual Card-to-Card Gateway
    card_id = await db.execute(
        "INSERT INTO bank_cards(bot_id, card_number, holder_name, bank_name, is_active, created_at) VALUES (0, '6037997123456789', 'امیر نامدار', 'بانک ملی', 1, 1700000000)"
    )

    # 3) Register Referrer + Buyer
    await db.upsert_user(user_id=5001, username="referrer", full_name="معرف")
    buyer, _ = await db.upsert_user(user_id=5002, username="buyer", full_name="خریدار", referred_by=5001)

    plan = await catalog.get_plan(plan_id)
    assert plan is not None
    orig_p, final_p, _ = await catalog.compute_user_price(plan, buyer)
    assert orig_p == 150_000 and final_p == 150_000

    inv = await payments.create_invoice(
        user_id=5002,
        order_type="buy_plan",
        base_amount=orig_p,
        payable_amount=final_p,
        plan_id=plan_id,
        product_id=prod_id,
    )

    # 4) Buyer submits Card-to-Card receipt; test duplicate hash detection too!
    ok_sub, _, sub_inv = await payments.submit_card_receipt(
        invoice_id=int(inv["id"]),
        user_id=5002,
        card_id=card_id,
        file_id="photo_1",
        receipt_hash="hash_unique_abc",
        receipt_text="کد پیگیری 998877",
    )
    assert ok_sub is True and sub_inv["status"] == "pending_review" and sub_inv["is_duplicate_hash"] == 0

    # Second invoice with SAME receipt hash must trigger anti-fraud duplicate warning!
    inv2 = await payments.create_invoice(user_id=5002, order_type="wallet_topup", base_amount=50_000, payable_amount=50_000)
    _, _, dup_inv = await payments.submit_card_receipt(
        invoice_id=int(inv2["id"]),
        user_id=5002,
        card_id=card_id,
        receipt_hash="hash_unique_abc",
    )
    assert dup_inv is not None and int(dup_inv["is_duplicate_hash"]) == 1

    # 5) Owner manually approves first receipt -> Instant VPN config creation & delivery!
    sent_messages: list[tuple[int, str]] = []

    def mock_tg(req: httpx.Request) -> httpx.Response:
        if req.url.path.endswith("/sendMessage") or req.url.path.endswith("/editMessageText"):
            b = json.loads(req.content.decode())
            sent_messages.append((int(b["chat_id"]), b["text"]))
        return httpx.Response(200, json={"ok": True, "result": {"message_id": 1, "username": "mother_vpn_bot"}})

    mother_bot = TelegramBotClient("111111:MOTHER_BOT_TOKEN_123456789012345", bot_id=0, transport=httpx.MockTransport(mock_tg))
    orchestrator = MultiBotOrchestrator(handler=lambda b, u: None)
    orchestrator.bots[0] = mother_bot

    user_h = UserHandlers(
        db=db,
        states=states,
        panel_mgr=panel_mgr,
        catalog=catalog,
        payments=payments,
        orders=orders,
        resellers=resellers,
        extras=extras,
        owner_id=9999,
        orchestrator_bots=orchestrator.bots,
    )
    reseller_h = ResellerHandlers(
        db=db,
        states=states,
        payments=payments,
        resellers=resellers,
        extras=extras,
        user_handlers=user_h,
        orchestrator=orchestrator,
    )
    admin_h = AdminHandlers(
        db=db,
        states=states,
        panel_mgr=panel_mgr,
        catalog=catalog,
        payments=payments,
        orders=orders,
        resellers=resellers,
        extras=extras,
        user_handlers=user_h,
        orchestrator=orchestrator,
        owner_id=9999,
    )
    router = BotRouter(
        db=db,
        states=states,
        user_handlers=user_h,
        reseller_handlers=reseller_h,
        admin_handlers=admin_h,
        owner_id=9999,
    )
    assert router is not None

    ok_app, _, app_inv = await payments.approve_invoice_atomic(int(inv["id"]), reviewer_id=9999)
    assert ok_app is True and app_inv is not None

    # Double-approve must be blocked atomically!
    ok_double, _, _ = await payments.approve_invoice_atomic(int(inv["id"]), reviewer_id=9999)
    assert ok_double is False

    ok_deliv, deliv_text = await user_h.complete_approved_invoice_delivery(mother_bot, app_inv)
    assert ok_deliv is True
    assert "سرویس شما با موفقیت ساخته و فعال شد" in deliv_text

    # Referrer 5001 should have received 10% commission (15,000 Toman) and Buyer 5002 2% cashback (3,000 Toman)!
    ref_row = await db.fetchone("SELECT wallet_balance FROM users WHERE bot_id = 0 AND user_id = 5001")
    buy_row = await db.fetchone("SELECT wallet_balance FROM users WHERE bot_id = 0 AND user_id = 5002")
    assert int(ref_row["wallet_balance"]) == 15_000
    assert int(buy_row["wallet_balance"]) == 3_000

    # 6) Test 350,000 Toman Reseller Bot Invoice Fulfillment -> Prompts for @BotFather Token!
    res_inv = await payments.create_invoice(
        user_id=5002,
        order_type="create_reseller_bot",
        base_amount=350_000,
        payable_amount=350_000,
    )
    _, _, app_res_inv = await payments.approve_invoice_atomic(int(res_inv["id"]), reviewer_id=9999)
    ok_rf, rf_msg = await user_h.complete_approved_invoice_delivery(mother_bot, app_res_inv)
    assert ok_rf is True
    assert "BotFather" in rf_msg
    assert states.get(0, 5002).name == "reseller_enter_bot_token"

    # 7) Test QR Code, Gift Card, Spin Wheel & Backup
    png = generate_qr_png("https://mirza.local/sub/test")
    assert png[:8] == b"\x89PNG\r\n\x1a\n"

    gc_code = await extras.create_gift_card(50_000, creator_id=9999)
    ok_gc, _ = await extras.redeem_gift_card(5002, gc_code, bot_id=0)
    assert ok_gc is True

    ok_sp, _ = await extras.spin_wheel(5002, bot_id=0)
    assert ok_sp is True

    bkp_file = await db.create_backup_file(tmp_path / "bkp")
    assert bkp_file.exists() and bkp_file.stat().st_size > 0

    # 8) Test Router Dispatching Callback & Commands End-to-End (Admin, Storefront, Trial, Service Lookup)
    await router.dispatch(
        mother_bot,
        {"message": {"chat": {"id": 9999, "type": "private"}, "from": {"id": 9999, "first_name": "Owner"}, "text": "/admin"}},
    )
    assert any("پنل مدیریت جامع" in txt for _, txt in sent_messages)

    await router.dispatch(
        mother_bot,
        {
            "callback_query": {
                "id": "cb_1",
                "from": {"id": 5002, "first_name": "Buyer"},
                "message": {"message_id": 55, "chat": {"id": 5002, "type": "private"}},
                "data": "shop:cats",
            }
        },
    )
    assert any("انتخاب دسته‌بندی" in txt for _, txt in sent_messages)

    await router.dispatch(
        mother_bot,
        {
            "callback_query": {
                "id": "cb_2",
                "from": {"id": 5002, "first_name": "Buyer"},
                "message": {"message_id": 55, "chat": {"id": 5002, "type": "private"}},
                "data": "reseller:hub",
            }
        },
    )
    assert any("350,000 تومان" in txt for _, txt in sent_messages)

    await mother_bot.close()
    await db.close()
