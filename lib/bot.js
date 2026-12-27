'use strict';
/**
 * Sales bot (v4.0) — a complete Telegram storefront with an admin panel inside
 * the bot. No external libraries: updates arrive through the panel webhook
 * (`POST /tg/<secret>`) and replies go out with lib/telegram.js.
 *
 * Customer side: plans, card-to-card checkout, receipt upload, my services,
 * config download, QR, renewal, trial, support, coupon, invoices.
 * Admin side: pending receipts, approve/reject, revenue, plans, customers,
 * broadcast, settings (card number, admins, trial), bot status.
 */
const fs = require('fs');
const sales = require('./sales');
const svc = require('./peers');
const paths = require('./paths');
const qr = require('./qr');
const tgDefault = require('./telegram');
const { nowSec, bytesHuman, toInt } = require('./util');

const CONF = {
  main: '🏠 منوی اصلی',
  plans: '🛒 خرید سرویس',
  mine: '📦 سرویس‌های من',
  account: '👤 حساب من',
  support: '☎️ پشتیبانی',
  admin: '🛠 مدیریت',
  help: '❓ راهنما',
};

/* -------------------------------------------------------------------------- */
/*                                  utilities                                 */
/* -------------------------------------------------------------------------- */
function botContext(store, tg) {
  const cfg = sales.settings(store);
  const token = cfg.botToken;
  if (!token) throw new Error('bot token is not configured');
  const api = tg || tgDefault;
  return {
    store,
    cfg,
    api,
    token,
    send: (chatId, text, extra) => api.sendMessage(token, chatId, text, extra),
    edit: (chatId, messageId, text, extra) => api.editMessage(token, chatId, messageId, text, extra),
    answer: (id, text, alert) => api.answerCallback(token, id, text, alert).catch(() => {}),
  };
}

const isAdmin = (ctx, userId) => {
  const cfg = ctx.cfg;
  if (!cfg.admins.length) return false;
  return cfg.admins.map(String).includes(String(userId));
};

function adminChatIds(ctx) {
  return [...new Set(ctx.cfg.admins.map(String).filter(Boolean))];
}

function money(ctx, value) {
  return sales.formatPrice(value, ctx.cfg.currency);
}

function quotaLabel(bytes) {
  return bytes ? bytesHuman(bytes) : 'نامحدود';
}

function dateLabel(sec) {
  if (!sec) return '—';
  const date = new Date(sec * 1000);
  const pad = (n) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

function statusLabel(status) {
  return {
    awaiting_payment: '⏳ در انتظار پرداخت',
    awaiting_receipt: '🧾 در انتظار رسید',
    pending: '🔍 در حال بررسی',
    approved: '✅ تأیید شده',
    rejected: '❌ رد شده',
    cancelled: '⚪️ لغو شده',
    expired: '⌛️ منقضی',
  }[status] || status;
}

function publicUrl(store) {
  const base = String(store.doc.settings.publicUrl || '').replace(/\/+$/, '');
  if (base) return base;
  const cfg = sales.settings(store);
  return String(cfg.webhookUrl || '').replace(/\/tg\/.*$/, '');
}

function peerLinks(store, peer) {
  const base = publicUrl(store);
  const subToken = peer.subToken || '';
  return {
    subscription: base && subToken ? `${base}/sub/${subToken}` : '',
    qr: `${base}/qr/${(peer.subToken || peer.id)}.png`,
    panel: `${base}/#/peers/${peer.id}`,
  };
}

function mainKeyboard(ctx) {
  const rows = [
    [tgDefault.button(CONF.plans, 'menu:plans'), tgDefault.button(CONF.mine, 'menu:mine')],
    [tgDefault.button(CONF.account, 'menu:account'), tgDefault.button(CONF.support, 'menu:support')],
    [tgDefault.button(CONF.help, 'menu:help')],
  ];
  if (isAdmin(ctx, ctx.senderId)) rows.push([tgDefault.button(CONF.admin, 'adm:home')]);
  return tgDefault.keyboard(rows);
}

function backRow(data = 'menu:main') {
  return [tgDefault.button('◀️ بازگشت', data)];
}

/* -------------------------------------------------------------------------- */
/*                                 text views                                 */
/* -------------------------------------------------------------------------- */
function mainText(ctx) {
  const cfg = ctx.cfg;
  const lines = [
    `👋 سلام${ctx.customer && ctx.customer.firstName ? ` <b>${tgDefault.escapeHtml(ctx.customer.firstName)}</b>` : ''}!`,
    '',
    cfg.botName ? `<b>${tgDefault.escapeHtml(cfg.botName)}</b>` : '🤖 فروشگاه سرویس WireGuard',
    'از منوی زیر سرویس خود را انتخاب کنید.',
    '',
  ];
  if (cfg.trialEnabled) lines.push('🎁 یک سرویس آزمایشی رایگان هم داریم — از «راهنما» فعالش کنید.');
  return lines.join('\n');
}

function plansText(store) {
  const plans = sales.listPlans(store);
  if (!plans.length) return '⚠️ هنوز پلنی تعریف نشده است. کمی بعد دوباره سر بزنید.';
  return [
    '🛒 <b>پلن‌های فعال</b>',
    '',
    ...plans.map((plan) => `• <b>${tgDefault.escapeHtml(plan.name)}</b>\n  ${quotaLabel(plan.quotaBytes)} · ${plan.days} روز · ${plan.devices} دستگاه\n  💰 ${sales.formatPrice(plan.price, plan.currency)}`),
    '',
    'برای خرید یکی از پلن‌ها را انتخاب کنید.',
  ].join('\n');
}

function plansKeyboard(store) {
  const plans = sales.listPlans(store);
  const rows = plans.map((plan) => [tgDefault.button(`${plan.name} — ${sales.formatPrice(plan.price, plan.currency)}`, `plan:${plan.id}`)]);
  rows.push(backRow());
  return tgDefault.keyboard(rows);
}

function accountText(ctx, store) {
  const row = ctx.customer || {};
  const mine = (row.peerIds || []).map((id) => store.peer(id)).filter(Boolean);
  return [
    '👤 <b>حساب من</b>',
    '',
    `شناسه: <code>${row.id}</code>`,
    `موجودی: ${money(ctx, row.balance || 0)}`,
    `سرویس‌ها: ${mine.length}`,
    `مجموع خرید: ${money(ctx, row.spent || 0)}`,
    `عضویت: ${dateLabel(row.createdAt)}`,
  ].join('\n');
}

function myServicesText(ctx, store) {
  const row = ctx.customer || {};
  const mine = (row.peerIds || []).map((id) => store.peer(id)).filter(Boolean);
  if (!mine.length) return '📦 هنوز سرویسی ندارید. با «خرید سرویس» شروع کنید.';
  const lines = ['📦 <b>سرویس‌های من</b>', ''];
  for (const peer of mine) {
    lines.push(`• <b>${tgDefault.escapeHtml(peer.name)}</b>`);
    lines.push(`  وضعیت: ${peer.enabled && !peer.suspended ? '🟢 فعال' : '🔴 غیرفعال'} |
  انقضا: ${peer.expiresAt ? dateLabel(peer.expiresAt) : 'نامحدود'} | مصرف: ${bytesHuman(peer.usedBytes || 0)} از ${quotaLabel(peer.quotaBytes)}`);
  }
  return lines.join('\n');
}

function myServicesKeyboard(store, row) {
  const mine = (row.peerIds || []).map((id) => store.peer(id)).filter(Boolean);
  const rows = mine.map((peer) => ([
    tgDefault.button(`⬇️ کانفیگ ${peer.name}`, `svc:conf:${peer.id}`),
    tgDefault.button('🔄 تمدید', `svc:renew:${peer.id}`),
  ]));
  rows.push([tgDefault.button(CONF.plans, 'menu:plans')]);
  rows.push(backRow());
  return tgDefault.keyboard(rows);
}

const helpText = [
  '❓ <b>راهنما</b>',
  '',
  '/start شروع دوباره',
  '/plans لیست پلن‌ها',
  '/orders سفارش‌های من',
  '/account حساب و موجودی',
  '/trial سرویس آزمایشی',
  '/support پشتیبانی',
  '',
  'پرداخت به‌صورت <b>کارت به کارت</b> است: پس از واریز، تصویر رسید را بفرستید تا ادمین تأیید کند.',
].join('\n');

/* ------------------------------- admin views ------------------------------- */
function adminHomeText(ctx, store) {
  const st = sales.stats(store);
  return [
    '🛠 <b>پنل مدیریت فروش</b>',
    '',
    `🧾 سفارش‌های در انتظار: <b>${st.pending}</b>`,
    `💰 فروش امروز: <b>${money(ctx, st.revenueToday)}</b>`,
    `📈 فروش کل: <b>${money(ctx, st.revenueTotal)}</b>`,
    `👥 مشتریان: <b>${st.customers}</b> (${st.activeCustomers} فعال)`,
    `🧩 پلن‌ها: <b>${st.plans}</b>`,
    '',
    'یکی از بخش‌ها را انتخاب کنید.',
  ].join('\n');
}

function adminHomeKeyboard(store) {
  return tgDefault.keyboard([
    [tgDefault.button(`🧾 سفارش‌های در انتظار (${sales.pendingOrders(store).length})`, 'adm:orders')],
    [tgDefault.button('📊 آمار فروش', 'adm:stats'), tgDefault.button('👥 مشتریان', 'adm:users')],
    [tgDefault.button('🧩 پلن‌ها', 'adm:plans'), tgDefault.button('⚙️ تنظیمات', 'adm:settings')],
    [tgDefault.button('📣 پیام همگانی', 'adm:broadcast')],
    backRow(),
  ]);
}

function orderAdminText(ctx, order) {
  const plan = order.planSnapshot || {};
  return [
    `🧾 <b>سفارش ${order.id}</b>`,
    '',
    `مشتری: <code>${order.userId}</code>`,
    `نوع: ${order.kind}${plan.name ? ` · ${tgDefault.escapeHtml(plan.name)}` : ''}`,
    `مبلغ: <b>${money(ctx, order.amount)}</b>`,
    `وضعیت: ${statusLabel(order.status)}`,
    `تاریخ: ${dateLabel(order.createdAt)}`,
    order.receipt && order.receipt.fileId ? '📎 رسید پیوست شده است.' : '📎 رسیدی پیوست نشده است.',
    order.adminNote ? `یادداشت: ${tgDefault.escapeHtml(order.adminNote)}` : '',
  ].filter(Boolean).join('\n');
}

function adminOrdersKeyboard(store) {
  const rows = sales.pendingOrders(store).slice(0, 10).map((order) => [
    tgDefault.button(`${order.id.slice(-6)} · ${order.amount}`, `adm:order:${order.id}`),
  ]);
  if (!rows.length) rows.push([tgDefault.button('هیچ سفارش در انتظاری نیست', 'adm:home')]);
  rows.push(backRow('adm:home'));
  return tgDefault.keyboard(rows);
}

function adminOrderKeyboard(order) {
  return tgDefault.keyboard([
    [tgDefault.button('✅ تأیید و ساخت سرویس', `adm:approve:${order.id}`)],
    [tgDefault.button('❌ رد سفارش', `adm:reject:${order.id}`)],
    [tgDefault.button('👤 پروفایل مشتری', `adm:user:${order.userId}`)],
    backRow('adm:orders'),
  ]);
}

function adminStatsText(ctx, store) {
  const st = sales.stats(store);
  const top = st.topPlans.map((plan) => `• ${tgDefault.escapeHtml(plan.name)}: ${plan.count} فروش / ${money(ctx, plan.revenue)}`).join('\n');
  return [
    '📊 <b>آمار فروش</b>',
    '',
    `امروز: <b>${money(ctx, st.revenueToday)}</b>`,
    `این ماه: <b>${money(ctx, st.revenueMonth)}</b>`,
    `کل: <b>${money(ctx, st.revenueTotal)}</b>`,
    `میانگین سفارش: ${money(ctx, st.avgOrder)}`,
    `در انتظار تأیید: ${money(ctx, st.pendingTotal)}`,
    '',
    `سفارش‌ها: ${st.orders} · تأیید ${st.approved} · رد ${st.rejected} · در انتظار ${st.pending}`,
    top ? `\n🏆 پرفروش‌ها\n${top}` : '',
  ].filter(Boolean).join('\n');
}

function adminSettingsText(ctx, store) {
  const cfg = ctx.cfg;
  return [
    '⚙️ <b>تنظیمات فروش</b>',
    '',
    `ربات: ${cfg.enabled ? '🟢 روشن' : '🔴 خاموش'}`,
    `توکن: ${cfg.botToken ? '✅ تنظیم شده' : '❌ خالی'}`,
    `شماره کارت: ${cfg.cardNumber ? `<code>${cfg.cardNumber}</code>` : '❌ تنظیم نشده'}`,
    `به نام: ${cfg.cardHolder || '—'}`,
    `آزمایشی: ${cfg.trialEnabled ? `روشن (${cfg.trialDays} روز / ${bytesHuman(cfg.trialQuotaBytes)})` : 'خاموش'}`,
    `ادمین‌ها: ${cfg.admins.length ? cfg.admins.join(', ') : '—'}`,
    `آدرس پنل: ${publicUrl(store) || '—'}`,
  ].join('\n');
}

function adminSettingsKeyboard() {
  return tgDefault.keyboard([
    [tgDefault.button('💳 تغییر شماره کارت', 'adm:set:card'), tgDefault.button('✍️ تغییر نام صاحب کارت', 'adm:set:holder')],
    [tgDefault.button('🎁 آزمایشی روشن/خاموش', 'adm:toggle:trial'), tgDefault.button('🔌 ربات روشن/خاموش', 'adm:toggle:bot')],
    [tgDefault.button('➕ افزودن ادمین', 'adm:set:admin'), tgDefault.button('🧩 پلن جدید', 'adm:plan:new')],
    [tgDefault.button('🔗 ثبت وبهوک', 'adm:webhook')],
    backRow('adm:home'),
  ]);
}

function adminPlansText(store) {
  const plans = sales.listPlans(store, { includeInactive: true });
  if (!plans.length) return '🧩 هنوز پلنی نیست. با «پلن جدید» بسازید.';
  return ['🧩 <b>پلن‌ها</b>', '', ...plans.map((plan) => `• ${plan.active === false ? '⚪️' : '🟢'} <b>${tgDefault.escapeHtml(plan.name)}</b> — ${quotaLabel(plan.quotaBytes)} / ${plan.days} روز — ${sales.formatPrice(plan.price, plan.currency)}`)].join('\n');
}

function adminPlansKeyboard(store) {
  const rows = sales.listPlans(store, { includeInactive: true }).map((plan) => [
    tgDefault.button(`${plan.active === false ? '▶️ فعال‌سازی' : '⏸ غیرفعال'} ${plan.name}`, `adm:plan:toggle:${plan.id}`),
  ]);
  rows.push([tgDefault.button('➕ پلن جدید', 'adm:plan:new')]);
  rows.push(backRow('adm:home'));
  return tgDefault.keyboard(rows);
}

/* -------------------------------------------------------------------------- */
/*                              provisioning flow                             */
/* -------------------------------------------------------------------------- */
async function deliverPeer(ctx, store, peer, note = '') {
  const conf = svc.clientConfig(store, peer);
  const links = peerLinks(store, peer);
  const lines = [
    `✅ <b>سرویس شما آماده است</b>`,
    '',
    `نام: <b>${tgDefault.escapeHtml(peer.name)}</b>`,
    `انقضا: ${peer.expiresAt ? dateLabel(peer.expiresAt) : 'نامحدود'}`,
    `حجم: ${quotaLabel(peer.quotaBytes)}`,
    note ? `\n${note}` : '',
    links.subscription ? `\n🔗 لینک اشتراک:\n<code>${links.subscription}</code>` : '',
    '',
    'فایل کانفیگ و تصویر QR در پیام‌های بعدی ارسال شد.',
  ].filter(Boolean).join('\n');
  await ctx.send(ctx.chatId, lines);
  await ctx.api.sendDocument(ctx.token, ctx.chatId, `${safeFile(peer.name)}.conf`, conf, 'این فایل را در برنامهٔ WireGuard ایمپورت کنید.');
  try {
    const png = qr.png(conf, { scale: 6, border: 4 });
    await ctx.api.sendDocument(ctx.token, ctx.chatId, 'qr.png', png, 'QR کانفیگ — در برنامه اسکن کنید.');
  } catch { /* QR is a convenience, never fatal */ }
}

function safeFile(name) {
  return String(name || 'peer').replace(/[^\w.@-]+/g, '-').slice(0, 40) || 'peer';
}

async function notifyAdmins(ctx, store, text, replyMarkup) {
  for (const chatId of adminChatIds(ctx)) {
    await ctx.send(chatId, text, replyMarkup ? { reply_markup: replyMarkup } : {}).catch(() => {});
  }
}

/* -------------------------------------------------------------------------- */
/*                                  update                                    */
/* -------------------------------------------------------------------------- */
async function handleUpdate(store, update, deps = {}) {
  const tg = deps.tg || tgDefault;
  let ctx;
  try {
    ctx = botContext(store, tg);
  } catch (err) {
    return { ok: false, error: err.message };
  }
  sales.ensure(store);
  ctx.cfg = sales.settings(store);
  ctx.store = store;

  try {
    if (update.callback_query) return await onCallback(ctx, update.callback_query);
    if (update.message) return await onMessage(ctx, update.message);
    return { ok: true, ignored: true };
  } catch (err) {
    ctx.cfg.lastError = `${err.message} @ ${new Date().toISOString()}`;
    store.save();
    return { ok: false, error: err.message };
  }
}

async function onMessage(ctx, message) {
  const from = message.from || {};
  const store = ctx.store;
  if (message.chat && message.chat.type && message.chat.type !== 'private') return { ok: true, ignored: 'group' };
  const row = sales.upsertCustomer(store, { id: from.id, username: from.username, firstName: from.first_name });
  ctx.customer = row;
  ctx.senderId = row.id;
  ctx.chatId = message.chat.id;
  const text = String(message.text || '').trim();

  if (!isAdmin(ctx, row.id) && row.blocked) {
    await ctx.send(ctx.chatId, '⛔️ دسترسی شما به ربات بسته شده است.');
    return { ok: true };
  }

  // receipt upload (photo or document) while an order is waiting for it
  if (message.photo || message.document) {
    const state = String(row.state || '');
    if (state.startsWith('receipt:')) {
      const orderId = state.slice('receipt:'.length);
      const fileId = message.photo
        ? message.photo[message.photo.length - 1].file_id
        : message.document.file_id;
      const order = sales.attachReceipt(store, orderId, {
        fileId,
        kind: message.photo ? 'photo' : 'document',
        messageId: message.message_id,
        note: message.caption || '',
      });
      sales.setCustomerState(store, row.id, '', {});
      await ctx.send(ctx.chatId, `🧾 رسید دریافت شد.\nشناسهٔ سفارش: <code>${order.id}</code>\nپس از تأیید ادمین، سرویس شما ساخته و همین‌جا ارسال می‌شود.`);
      await notifyAdmins(ctx, store, [
        '🔔 <b>رسید جدید</b>',
        '',
        `سفارش: <code>${order.id}</code>`,
        `مشتری: ${row.username ? `@${row.username}` : row.firstName || row.id}`,
        `مبلغ: ${money(ctx, order.amount)}`,
        `پلن: ${order.planSnapshot ? tgDefault.escapeHtml(order.planSnapshot.name) : order.kind}`,
      ].join('\n'), tgDefault.keyboard([[tgDefault.button('✅ تأیید', `adm:approve:${order.id}`), tgDefault.button('❌ رد', `adm:reject:${order.id}`)]]));
      // forward the receipt itself so the admin can inspect the image
      for (const chatId of adminChatIds(ctx)) {
        if (message.photo) {
          await ctx.api.call(ctx.token, 'forwardMessage', { chat_id: chatId, from_chat_id: ctx.chatId, message_id: message.message_id }).catch(() => {});
        }
      }
      return { ok: true, action: 'receipt' };
    }
    await ctx.send(ctx.chatId, 'برای ارسال رسید ابتدا سفارش را از «خرید سرویس» شروع کنید.');
    return { ok: true };
  }

  // multi-step admin inputs
  const state = String(row.state || '');
  if (state && text && !text.startsWith('/')) {
    if (state === 'topup') {
      const amount = toInt(text.replace(/[^\d]/g, ''), 0);
      if (amount < 1000) {
        await ctx.send(ctx.chatId, '⚠️ مبلغ معتبر نیست. مثلاً 100000 بفرستید.');
        return { ok: true };
      }
      const order = sales.createOrder(store, { userId: row.id, kind: 'topup', note: { amount, text: 'topup' } });
      sales.setCustomerState(store, row.id, `receipt:${order.id}`, { order: order.id });
      await ctx.send(ctx.chatId, sales.paymentInstructions(store, order), {
        reply_markup: tgDefault.keyboard([[tgDefault.button('✅ پرداخت کردم', `order:${order.id}:paid`)], backRow()]),
      });
      return { ok: true };
    }
    if (state === 'set:card') {
      sales.settings(store).cardNumber = text.replace(/\s+/g, '');
      sales.setCustomerState(store, row.id, '', {});
      store.save(true);
      await ctx.send(ctx.chatId, `✅ شماره کارت ثبت شد: <code>${sales.settings(store).cardNumber}</code>`);
      return { ok: true };
    }
    if (state === 'set:holder') {
      sales.settings(store).cardHolder = text.slice(0, 60);
      sales.setCustomerState(store, row.id, '', {});
      store.save(true);
      await ctx.send(ctx.chatId, '✅ نام صاحب کارت ثبت شد.');
      return { ok: true };
    }
    if (state === 'set:admin') {
      const id = text.replace(/[^\d]/g, '');
      if (id) sales.settings(store).admins = [...new Set([...sales.settings(store).admins, id])];
      sales.setCustomerState(store, row.id, '', {});
      store.save(true);
      await ctx.send(ctx.chatId, `✅ ادمین اضافه شد: <code>${id}</code>`);
      return { ok: true };
    }
    if (state === 'plan:new') {
      const plan = sales.createPlan(store, parsePlanInput(text));
      sales.setCustomerState(store, row.id, '', {});
      await ctx.send(ctx.chatId, `✅ پلن ساخته شد: <b>${tgDefault.escapeHtml(plan.name)}</b> — ${sales.formatPrice(plan.price, plan.currency)}`);
      return { ok: true };
    }
    if (state === 'broadcast') {
      sales.setCustomerState(store, row.id, '', {});
      const sent = await broadcast(ctx, text);
      await ctx.send(ctx.chatId, `📣 پیام برای ${sent.ok} نفر ارسال شد${sent.failed ? ` (${sent.failed} خطا)` : ''}.`);
      return { ok: true };
    }
    if (state.startsWith('reject:')) {
      const orderId = state.slice('reject:'.length);
      const order = sales.rejectOrder(store, orderId, { adminId: row.id, reason: text });
      sales.setCustomerState(store, row.id, '', {});
      await ctx.send(ctx.chatId, '❌ سفارش رد شد.');
      await ctx.send(order.userId, `❌ سفارش <code>${order.id}</code> رد شد.\nدلیل: ${tgDefault.escapeHtml(text)}`).catch(() => {});
      return { ok: true };
    }
    if (state.startsWith('coupon:')) {
      const [code, percent, maxUses] = text.split(/\s+/);
      try {
        const coupon = sales.createCoupon(store, { code, percent, maxUses });
        sales.setCustomerState(store, row.id, '', {});
        await ctx.send(ctx.chatId, `✅ کد تخفیف ${coupon.code} با ${coupon.percent}٪ ساخته شد.`);
      } catch (err) {
        await ctx.send(ctx.chatId, `⚠️ ${err.message}`);
      }
      return { ok: true };
    }
  }

  switch (text.split(/\s+/)[0].toLowerCase()) {
    case '/start': {
      if (row.state) sales.setCustomerState(store, row.id, '', {});
      await ctx.send(ctx.chatId, mainText(ctx), { reply_markup: mainKeyboard(ctx) });
      return { ok: true };
    }
    case '/plans':
      await ctx.send(ctx.chatId, plansText(store), { reply_markup: plansKeyboard(store) });
      return { ok: true };
    case '/account':
      await ctx.send(ctx.chatId, accountText(ctx, store), { reply_markup: tgDefault.keyboard([[tgDefault.button('➕ افزایش موجودی', 'menu:topup')], backRow()]) });
      return { ok: true };
    case '/orders': {
      const mine = sales.ordersOf(store, row.id).slice(0, 10);
      const body = mine.length
        ? mine.map((order) => `• <code>${order.id}</code> — ${statusLabel(order.status)} — ${money(ctx, order.amount)}`).join('\n')
        : 'سفارشی ندارید.';
      await ctx.send(ctx.chatId, `🧾 <b>سفارش‌های من</b>\n\n${body}`, { reply_markup: tgDefault.keyboard([backRow()]) });
      return { ok: true };
    }
    case '/trial':
      return await startTrial(ctx, store, row);
    case '/support': {
      const support = sales.settings(store).supportUsername;
      await ctx.send(ctx.chatId, support ? `☎️ پشتیبانی: @${support}` : '☎️ برای پشتیبانی به ادمین پیام بدهید.', { reply_markup: tgDefault.keyboard([backRow()]) });
      return { ok: true };
    }
    case '/admin': {
      if (!isAdmin(ctx, row.id)) { await ctx.send(ctx.chatId, '⛔️ این بخش فقط برای ادمین است.'); return { ok: true }; }
      await ctx.send(ctx.chatId, adminHomeText(ctx, store), { reply_markup: adminHomeKeyboard(store) });
      return { ok: true };
    }
    case '/cancel':
      sales.setCustomerState(store, row.id, '', {});
      await ctx.send(ctx.chatId, 'لغو شد.', { reply_markup: mainKeyboard(ctx) });
      return { ok: true };
      default:
        await ctx.send(ctx.chatId, 'متوجه نشدم 🤔 از منو انتخاب کنید.', { reply_markup: mainKeyboard(ctx) });
        return { ok: true };
  }
}

function parsePlanInput(text) {
  // name | days | quota | price   e.g.  "ماهانه | 30 | 50GB | 120000"
  const parts = String(text).split('|').map((part) => part.trim());
  return { name: parts[0], days: parts[1], quota: parts[2], price: parts[3], active: true };
}

async function startTrial(ctx, store, row) {
  const cfg = sales.settings(store);
  if (!cfg.trialEnabled) {
    await ctx.send(ctx.chatId, '🎁 سرویس آزمایشی در حال حاضر غیرفعال است.');
    return { ok: true };
  }
  if ((row.peerIds || []).length && (store.doc.orders || []).some((order) => String(order.userId) === row.id)) {
    await ctx.send(ctx.chatId, '🎁 سرویس آزمایشی فقط یک‌بار برای هر کاربر فعال می‌شود.');
    return { ok: true };
  }
  const server = store.doc.servers.find((s) => s.enabled !== false);
  if (!server) {
    await ctx.send(ctx.chatId, '⚠️ هنوز سرور WireGuard پیکربندی نشده است.');
    return { ok: true };
  }
  const { peer } = await svc.createPeer(store, {
    name: `trial-${row.username || row.id.slice(-4)}`,
    serverId: server.id,
    expiresAt: nowSec() + Math.max(1, cfg.trialDays) * 86400,
    quota: cfg.trialQuotaBytes ? `${cfg.trialQuotaBytes}B` : 0,
    tags: ['trial', 'sales'],
  });
  row.peerIds = [...new Set([...(row.peerIds || []), peer.id])];
  store.save(true);
  await deliverPeer(ctx, store, peer, `🎁 سرویس آزمایشی ${cfg.trialDays} روزه فعال شد.`);
  return { ok: true, action: 'trial' };
}

async function onCallback(ctx, query) {
  const store = ctx.store;
  const from = query.from || {};
  const row = sales.upsertCustomer(store, { id: from.id, username: from.username, firstName: from.first_name });
  ctx.customer = row;
  ctx.senderId = row.id;
  ctx.chatId = query.message ? query.message.chat.id : from.id;
  ctx.messageId = query.message ? query.message.message_id : 0;
  const data = String(query.data || '');
  const parts = data.split(':');
  const scope = parts[0];
  const action = parts[1];
  const arg = parts[2];
  const rest = parts.slice(3);

  if (scope === 'menu') return await menuAction(ctx, store, row, action);
  if (scope === 'plan') return await startCheckout(ctx, store, row, action);
  if (scope === 'order') return await orderAction(ctx, store, row, action, arg);
  if (scope === 'svc') return await serviceAction(ctx, store, row, action, arg);
  if (scope === 'user') return await userAction(ctx, store, row, action, arg);
  if (scope === 'adm') return await adminAction(ctx, store, row, action, arg, query, rest);
  await ctx.answer(query.id, '');
  return { ok: true, ignored: data };
}

async function menuAction(ctx, store, row, action) {
  if (action === 'main') {
    await ctx.send(ctx.chatId, mainText(ctx), { reply_markup: mainKeyboard(ctx) });
    return { ok: true };
  }
  if (action === 'plans') {
    await ctx.send(ctx.chatId, plansText(store), { reply_markup: plansKeyboard(store) });
    return { ok: true };
  }
  if (action === 'mine') {
    await ctx.send(ctx.chatId, myServicesText(ctx, store), { reply_markup: myServicesKeyboard(store, row) });
    return { ok: true };
  }
  if (action === 'account') {
    await ctx.send(ctx.chatId, accountText(ctx, store), { reply_markup: tgDefault.keyboard([[tgDefault.button('➕ افزایش موجودی', 'menu:topup')], backRow()]) });
    return { ok: true };
  }
  if (action === 'support') {
    const support = sales.settings(store).supportUsername;
    await ctx.send(ctx.chatId, support ? `☎️ پشتیبانی: @${support}` : '☎️ برای پشتیبانی به ادمین پیام بدهید.', { reply_markup: tgDefault.keyboard([backRow()]) });
    return { ok: true };
  }
  if (action === 'help') {
    await ctx.send(ctx.chatId, helpText, { reply_markup: tgDefault.keyboard([[tgDefault.button('🎁 سرویس آزمایشی', 'menu:trial')], backRow()]) });
    return { ok: true };
  }
  if (action === 'trial') return await startTrial(ctx, store, row);
  if (action === 'topup') {
    await ctx.send(ctx.chatId, '➕ برای افزایش موجودی، مبلغ را به‌صورت پیام بفرستید (مثلاً 100000).', { reply_markup: tgDefault.keyboard([backRow()]) });
    sales.setCustomerState(store, row.id, 'topup', {});
    return { ok: true };
  }
  return { ok: true };
}

async function startCheckout(ctx, store, row, planId) {
  const plan = sales.planById(store, planId);
  if (!plan || plan.active === false) {
    await ctx.send(ctx.chatId, '⚠️ این پلن در دسترس نیست.');
    return { ok: true };
  }
  const order = sales.createOrder(store, { userId: row.id, planId: plan.id, kind: 'plan' });
  sales.setCustomerState(store, row.id, `receipt:${order.id}`, { order: order.id });
  await ctx.send(ctx.chatId, sales.paymentInstructions(store, order), {
    reply_markup: tgDefault.keyboard([
      [tgDefault.button('✅ پرداخت کردم', `order:${order.id}:paid`)],
      [tgDefault.button('⚪️ لغو سفارش', `order:${order.id}:cancel`)],
      backRow(),
    ]),
  });
  return { ok: true, order: order.id };
}

async function orderAction(ctx, store, row, orderId, action) {
  const order = sales.orderById(store, orderId);
  if (!order || String(order.userId) !== String(row.id)) {
    await ctx.send(ctx.chatId, '⚠️ سفارش پیدا نشد.');
    return { ok: true };
  }
  if (action === 'cancel') {
    sales.cancelOrder(store, order.id, row.id);
    sales.setCustomerState(store, row.id, '', {});
    await ctx.send(ctx.chatId, 'سفارش لغو شد.', { reply_markup: mainKeyboard(ctx) });
    return { ok: true };
  }
  if (action === 'paid') {
    sales.setCustomerState(store, row.id, `receipt:${order.id}`, { order: order.id });
    await ctx.send(ctx.chatId, '🧾 تصویر رسید پرداخت را همین‌جا ارسال کنید (عکس یا فایل).');
    return { ok: true, action: 'awaiting_receipt' };
  }
  return { ok: true };
}

async function serviceAction(ctx, store, row, action, peerId) {
  const peer = store.peer(peerId);
  if (!peer || !(row.peerIds || []).includes(peer.id)) {
    await ctx.send(ctx.chatId, '⚠️ سرویس پیدا نشد.');
    return { ok: true };
  }
  if (action === 'conf') {
    await deliverPeer(ctx, store, peer);
    return { ok: true };
  }
  if (action === 'renew') {
    const plans = sales.listPlans(store);
    if (!plans.length) { await ctx.send(ctx.chatId, '⚠️ پلنی برای تمدید موجود نیست.'); return { ok: true }; }
    const plan = plans[0];
    const order = sales.createOrder(store, { userId: row.id, planId: plan.id, kind: 'renew' });
    order.peerId = peer.id;
    store.save(true);
    sales.setCustomerState(store, row.id, `receipt:${order.id}`, { order: order.id });
    await ctx.send(ctx.chatId, `🔄 تمدید <b>${tgDefault.escapeHtml(peer.name)}</b>\n\n${sales.paymentInstructions(store, order)}`, {
      reply_markup: tgDefault.keyboard([[tgDefault.button('✅ پرداخت کردم', `order:${order.id}:paid`)], backRow('menu:mine')]),
    });
    return { ok: true };
  }
  return { ok: true };
}

async function userAction(ctx, store, row, action, userId) {
  if (action === 'block') {
    const target = sales.customer(store, userId);
    if (target) { target.blocked = true; store.save(true); }
    await ctx.send(ctx.chatId, `⛔️ کاربر <code>${userId}</code> بلاک شد.`);
  }
  return { ok: true };
}

async function adminAction(ctx, store, row, action, arg, query, rest = []) {
  if (!isAdmin(ctx, row.id)) {
    await ctx.answer(query.id, '⛔️ دسترسی ندارید', true);
    await ctx.send(ctx.chatId, '⛔️ این بخش فقط برای ادمین است.');
    return { ok: true, denied: true };
  }
  await ctx.answer(query.id, '');

  if (action === 'home') { await ctx.send(ctx.chatId, adminHomeText(ctx, store), { reply_markup: adminHomeKeyboard(store) }); return { ok: true }; }
  if (action === 'orders') {
    const pending = sales.pendingOrders(store);
    const body = pending.length
      ? pending.slice(0, 10).map((order) => `• <code>${order.id}</code> — ${money(ctx, order.amount)} — ${order.planSnapshot ? tgDefault.escapeHtml(order.planSnapshot.name) : order.kind}`).join('\n')
      : 'هیچ سفارشی در انتظار تأیید نیست ✅';
    await ctx.send(ctx.chatId, `🧾 <b>در انتظار تأیید (${pending.length})</b>\n\n${body}`, { reply_markup: adminOrdersKeyboard(store) });
    return { ok: true };
  }
  if (action === 'order') {
    const order = sales.orderById(store, arg);
    if (!order) { await ctx.send(ctx.chatId, '⚠️ سفارش پیدا نشد.'); return { ok: true }; }
    await ctx.send(ctx.chatId, orderAdminText(ctx, order), { reply_markup: adminOrderKeyboard(order) });
    if (order.receipt && order.receipt.fileId) {
      await ctx.api.call(ctx.token, 'sendPhoto', { chat_id: ctx.chatId, photo: order.receipt.fileId, caption: `رسید سفارش ${order.id}` }).catch(() => {});
    }
    return { ok: true };
  }
  if (action === 'approve') {
    try {
      const { order, peer } = await sales.approveOrder(store, arg, { adminId: row.id });
      await ctx.send(ctx.chatId, `✅ سفارش <code>${order.id}</code> تأیید شد${peer ? ` و سرویس <b>${tgDefault.escapeHtml(peer.name)}</b> ساخته شد` : ''}.`);
      const customerCtx = { ...ctx, chatId: order.userId };
      if (peer) await deliverPeer(customerCtx, store, peer, `سفارش <code>${order.id}</code> تأیید شد.`);
      else await ctx.send(order.userId, `✅ سفارش <code>${order.id}</code> تأیید شد. موجودی: ${money(ctx, (sales.customer(store, order.userId) || {}).balance || 0)}`).catch(() => {});
    } catch (err) {
      await ctx.send(ctx.chatId, `⚠️ ${tgDefault.escapeHtml(err.message)}`);
    }
    return { ok: true };
  }
  if (action === 'reject') {
    sales.setCustomerState(store, row.id, `reject:${arg}`, { order: arg });
    await ctx.send(ctx.chatId, '❌ دلیل رد سفارش را بنویسید (یا /cancel).');
    return { ok: true };
  }
  if (action === 'stats') { await ctx.send(ctx.chatId, adminStatsText(ctx, store), { reply_markup: tgDefault.keyboard([backRow('adm:home')]) }); return { ok: true }; }
  if (action === 'settings') { await ctx.send(ctx.chatId, adminSettingsText(ctx, store), { reply_markup: adminSettingsKeyboard() }); return { ok: true }; }
  if (action === 'plans') { await ctx.send(ctx.chatId, adminPlansText(store), { reply_markup: adminPlansKeyboard(store) }); return { ok: true }; }
  if (action === 'plan') {
    if (arg === 'new') {
      sales.setCustomerState(store, row.id, 'plan:new', {});
      await ctx.send(ctx.chatId, '➕ پلن جدید را در یک پیام بفرستید:\n<code>نام | روز | حجم | قیمت</code>\nمثال: <code>ماهانه | 30 | 50GB | 120000</code>');
      return { ok: true };
    }
    if (arg === 'toggle' && rest[0]) {
      const plan = sales.planById(store, rest[0]);
      if (!plan) { await ctx.send(ctx.chatId, '⚠️ پلن پیدا نشد.'); return { ok: true }; }
      plan.active = plan.active === false;
      store.save(true);
      await ctx.send(ctx.chatId, adminPlansText(store), { reply_markup: adminPlansKeyboard(store) });
      return { ok: true };
    }
  }
  if (action === 'users') {
    const rows = (store.doc.customers || []).slice(-10).reverse();
    const body = rows.length ? rows.map((c) => `• ${c.username ? `@${c.username}` : c.firstName || c.id} — ${money(ctx, c.balance)} — ${(c.peerIds || []).length} سرویس`).join('\n') : 'مشتری‌ای نیست.';
    await ctx.send(ctx.chatId, `👥 <b>آخرین مشتریان</b>\n\n${body}`, { reply_markup: tgDefault.keyboard([backRow('adm:home')]) });
    return { ok: true };
  }
  if (action === 'broadcast') {
    sales.setCustomerState(store, row.id, 'broadcast', {});
    await ctx.send(ctx.chatId, '📣 متن پیام همگانی را بفرستید (یا /cancel).');
    return { ok: true };
  }
  if (action === 'set') {
    sales.setCustomerState(store, row.id, `set:${arg}`, {});
    const prompt = { card: '💳 شماره کارت را بفرستید (۱۶ رقم).', holder: '✍️ نام صاحب کارت را بفرستید.', admin: '🆔 آیدی عددی ادمین جدید را بفرستید.' }[arg] || 'مقدار را بفرستید.';
    await ctx.send(ctx.chatId, prompt);
    return { ok: true };
  }
  if (action === 'toggle') {
    const cfg = sales.settings(store);
    if (arg === 'trial') cfg.trialEnabled = !cfg.trialEnabled;
    if (arg === 'bot') cfg.enabled = !cfg.enabled;
    store.save(true);
    await ctx.send(ctx.chatId, adminSettingsText(ctx, store), { reply_markup: adminSettingsKeyboard() });
    return { ok: true };
  }
  if (action === 'webhook') {
    const cfg = sales.settings(store);
    const base = publicUrl(store);
    if (!base) { await ctx.send(ctx.chatId, '⚠️ اول آدرس عمومی پنل را در تنظیمات ثبت کنید.'); return { ok: true }; }
    try {
      const url = `${base}/tg/${cfg.botSecret}`;
      await ctx.api.setWebhook(ctx.token, url, cfg.botSecret);
      cfg.webhookUrl = url;
      store.save(true);
      await ctx.send(ctx.chatId, `🔗 وبهوک ثبت شد:\n<code>${url}</code>`);
    } catch (err) {
      await ctx.send(ctx.chatId, `⚠️ ${tgDefault.escapeHtml(err.message)}`);
    }
    return { ok: true };
  }
  return { ok: true };
}

async function broadcast(ctx, text) {
  let ok = 0;
  let failed = 0;
  for (const row of ctx.store.doc.customers || []) {
    if (row.blocked) continue;
    try {
      await ctx.send(row.id, `📣 ${tgDefault.escapeHtml(text)}`);
      ok += 1;
    } catch {
      failed += 1;
    }
  }
  return { ok, failed };
}

/* ------------------------------ panel helpers ------------------------------- */
/** Text shown in the panel's «فروش» tab. */
function dashboard(store) {
  sales.ensure(store);
  return {
    settings: (() => {
      const cfg = sales.settings(store);
      return {
        enabled: cfg.enabled, botName: cfg.botName, hasToken: Boolean(cfg.botToken), botSecret: cfg.botSecret,
        cardNumber: cfg.cardNumber, cardHolder: cfg.cardHolder, instructions: cfg.instructions,
        trialEnabled: cfg.trialEnabled, trialDays: cfg.trialDays, trialQuotaBytes: cfg.trialQuotaBytes,
        admins: cfg.admins, supportUsername: cfg.supportUsername, currency: cfg.currency,
        webhookUrl: cfg.webhookUrl, lastError: cfg.lastError,
      };
    })(),
    stats: sales.stats(store),
    plans: sales.listPlans(store, { includeInactive: true }),
    orders: (store.doc.orders || []).slice(0, 50),
    customers: (store.doc.customers || []).slice(-50).reverse(),
    coupons: store.doc.coupons || [],
  };
}

module.exports = { handleUpdate, dashboard, broadcast, parsePlanInput, mainText, helpText };
