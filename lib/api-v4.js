'use strict';
/**
 * Portal v4.0 API — «بخش تازه»:
 *
 *   /api/sales/*        فروش، پلن‌ها، سفارش‌ها، کارت‌به‌کارت، کد تخفیف، آمار
 *   /api/certbot/*      وضعیت، پیش‌بررسی، صدور، تمدید (برای app.zirra.ir)
 *   /api/servers/*      wg-easy (تست اتصال، ایمپورت) — در api-admin
 *   /api/tokens/*       توکن‌های تخصصی
 *   /api/v4/*           آینهٔ نسخه‌دار همان‌ها برای اتوماسیون
 *   /tg/<secret>        وبهوک فروش‌بات (عمومی، با سکرت در مسیر + هدر تلگرام)
 */
const crypto = require('crypto');
const sales = require('./sales');
const bot = require('./bot');
const certbot = require('./certbot');
const tokens = require('./service-tokens');
const telegram = require('./telegram');
const peers = require('./peers');
const { ok, fail } = require('./http');
const { nowSec, toInt } = require('./util');

function register(router, store) {
  const simulate = () => Boolean(process.env.PORTAL_SIMULATE);

  /* --------------------------------- sales --------------------------------- */
  router.get('/api/sales/overview', (ctx) => {
    const data = bot.dashboard(store);
    ok(ctx.res, { ...data, revenue: sales.stats(store) });
  });

  router.get('/api/sales/plans', (ctx) => {
    ok(ctx.res, { plans: sales.listPlans(store, { includeInactive: ctx.query.get('all') === '1' }) });
  });

  router.post('/api/sales/plans', async (ctx) => {
    const body = await ctx.body();
    try {
      const plan = sales.createPlan(store, body);
      store.audit({ action: 'sales.plan.create', actor: store.owner.name, target: plan.id, detail: plan.name, ip: ctx.ip });
      ok(ctx.res, { plan }, 201);
    } catch (err) {
      fail(ctx.res, err.statusCode || 422, err.code || 'invalid_plan', err.message);
    }
  });

  router.patch('/api/sales/plans/:id', async (ctx) => {
    const body = await ctx.body();
    try {
      ok(ctx.res, { plan: sales.updatePlan(store, ctx.params.id, body) });
    } catch (err) {
      fail(ctx.res, err.statusCode || 422, err.code || 'invalid_plan', err.message);
    }
  });

  router.delete('/api/sales/plans/:id', (ctx) => {
    ok(ctx.res, sales.deletePlan(store, ctx.params.id));
  });

  router.get('/api/sales/orders', (ctx) => {
    const status = ctx.query.get('status');
    const limit = Math.min(200, Math.max(1, toInt(ctx.query.get('limit'), 50)));
    const list = (store.doc.orders || [])
      .filter((order) => !status || order.status === status)
      .slice(0, limit)
      .map((order) => ({ ...order, customer: (sales.customer(store, order.userId) || {}).username || '' }));
    ok(ctx.res, { orders: list, statuses: sales.STATUS });
  });

  router.post('/api/sales/orders', async (ctx) => {
    const body = await ctx.body();
    try {
      const order = sales.createOrder(store, {
        userId: body.userId,
        planId: body.planId,
        kind: body.kind || 'plan',
        devices: body.devices,
        couponCode: body.coupon,
        note: body.note || { amount: body.amount, text: body.note },
      });
      ok(ctx.res, { order }, 201);
    } catch (err) {
      fail(ctx.res, err.statusCode || 422, err.code || 'order_failed', err.message);
    }
  });

  router.post('/api/sales/orders/:id/approve', async (ctx) => {
    const body = await ctx.body().catch(() => ({}));
    try {
      const result = await sales.approveOrder(store, ctx.params.id, {
        adminId: (ctx.auth && ctx.auth.key && ctx.auth.key.name) || 'panel',
        amount: body && body.amount,
        note: body && body.note,
      });
      // deliver the config through the bot when possible — never block approval
      if (result.peer) {
        await deliverViaBot(store, result.order, result.peer).catch(() => {});
      }
      ok(ctx.res, { order: result.order, peer: result.peer ? { id: result.peer.id, name: result.peer.name } : null });
    } catch (err) {
      fail(ctx.res, err.statusCode || 409, err.code || 'approve_failed', err.message);
    }
  });

  router.post('/api/sales/orders/:id/reject', async (ctx) => {
    const body = await ctx.body().catch(() => ({}));
    try {
      const order = sales.rejectOrder(store, ctx.params.id, {
        adminId: (ctx.auth && ctx.auth.key && ctx.auth.key.name) || 'panel',
        reason: (body && body.reason) || '',
      });
      notifyCustomer(store, order).catch(() => {});
      ok(ctx.res, { order });
    } catch (err) {
      fail(ctx.res, err.statusCode || 409, err.code || 'reject_failed', err.message);
    }
  });

  router.get('/api/sales/customers', (ctx) => {
    const rows = (store.doc.customers || []).slice(-200).reverse().map((row) => ({
      ...row,
      stale: (row.lastSeenAt || 0) < nowSec() - 60 * 86400,
    }));
    ok(ctx.res, { customers: rows });
  });

  router.post('/api/sales/customers/:id/block', async (ctx) => {
    const body = await ctx.body().catch(() => ({}));
    const row = sales.customer(store, ctx.params.id);
    if (!row) return fail(ctx.res, 404, 'not_found', 'customer not found');
    row.blocked = body.blocked === undefined ? true : Boolean(body.blocked);
    store.save(true);
    ok(ctx.res, { customer: row });
  });

  router.get('/api/sales/coupons', (ctx) => ok(ctx.res, { coupons: sales.listCoupons(store) }));

  router.post('/api/sales/coupons', async (ctx) => {
    const body = await ctx.body();
    try {
      ok(ctx.res, { coupon: sales.createCoupon(store, body) }, 201);
    } catch (err) {
      fail(ctx.res, err.statusCode || 422, err.code || 'coupon_failed', err.message);
    }
  });

  router.patch('/api/sales/settings', async (ctx) => {
    const body = await ctx.body();
    const cfg = sales.settings(store);
    for (const key of ['enabled', 'botName', 'cardNumber', 'cardHolder', 'instructions', 'trialEnabled',
      'trialDays', 'trialQuotaBytes', 'supportUsername', 'currency']) {
      if (body[key] !== undefined) cfg[key] = body[key];
    }
    if (body.admins !== undefined) {
      cfg.admins = (Array.isArray(body.admins) ? body.admins : String(body.admins).split(/[,\s]+/))
        .map((value) => String(value).trim().replace(/[^\d]/g, ''))
        .filter(Boolean);
    }
    // a new bot token is validated with getMe before we accept it
    if (body.botToken !== undefined && String(body.botToken).trim() !== cfg.botToken) {
      const token = String(body.botToken).trim();
      if (!token) {
        cfg.botToken = '';
      } else {
        try {
          const me = await telegram.getMe(token);
          cfg.botToken = token;
          cfg.botName = (me.result && me.result.username) || cfg.botName;
          cfg.lastError = '';
          if (!cfg.botSecret) cfg.botSecret = crypto.randomBytes(16).toString('hex');
        } catch (err) {
          return fail(ctx.res, 422, 'invalid_bot_token', `توکن ربات پذیرفته نشد: ${err.message}`);
        }
      }
    }
    if (body.rotateSecret) cfg.botSecret = crypto.randomBytes(16).toString('hex');
    if (!cfg.botSecret) cfg.botSecret = crypto.randomBytes(16).toString('hex');
    store.save(true);
    ok(ctx.res, { settings: bot.dashboard(store).settings });
  });

  router.post('/api/sales/bot/webhook', async (ctx) => {
    const cfg = sales.settings(store);
    if (!cfg.botToken) return fail(ctx.res, 409, 'no_bot_token', 'ابتدا توکن ربات را ثبت کنید');
    const base = String(store.doc.settings.publicUrl || cfg.webhookUrl || '').replace(/\/+$/, '');
    if (!base) return fail(ctx.res, 409, 'no_public_url', 'آدرس عمومی پنل تنظیم نشده است');
    const url = `${base}/tg/${cfg.botSecret}`;
    try {
      await telegram.setWebhook(cfg.botToken, url, cfg.botSecret);
      cfg.webhookUrl = url;
      cfg.lastError = '';
      store.save(true);
      ok(ctx.res, { webhook: url, info: await telegram.getWebhookInfo(cfg.botToken).catch(() => null) });
    } catch (err) {
      cfg.lastError = err.message;
      store.save();
      fail(ctx.res, 502, 'telegram_failed', err.message);
    }
  });

  router.post('/api/sales/bot/test', async (ctx) => {
    const cfg = sales.settings(store);
    if (!cfg.botToken) return fail(ctx.res, 409, 'no_bot_token', 'توکن ربات ثبت نشده است');
    try {
      const me = await telegram.getMe(cfg.botToken);
      ok(ctx.res, { ok: true, bot: me.result });
    } catch (err) {
      fail(ctx.res, 502, 'telegram_failed', err.message);
    }
  });

  // --- public webhook ---------------------------------------------------------
  router.post('/tg/:secret', async (ctx) => {
    const cfg = sales.settings(store);
    const headerSecret = String(ctx.req.headers['x-telegram-bot-api-secret-token'] || '');
    if (!cfg.botSecret || (ctx.params.secret !== cfg.botSecret && headerSecret !== cfg.botSecret)) {
      return fail(ctx.res, 403, 'forbidden', 'bad webhook secret');
    }
    if (!cfg.botToken || !cfg.enabled) return ok(ctx.res, { ignored: true });
    const update = await ctx.body().catch(() => null);
    if (!update || (!update.message && !update.callback_query)) return ok(ctx.res, { ignored: true });
    // answer Telegram immediately, then process
    ok(ctx.res, { ok: true });
    bot.handleUpdate(store, update).catch((err) => {
      const settings = sales.settings(store);
      settings.lastError = `${err.message} @ ${new Date().toISOString()}`;
      store.save();
    });
  }, { auth: 'public' });

  /* -------------------------------- certbot -------------------------------- */
  router.get('/api/certbot', async (ctx) => {
    ok(ctx.res, await certbot.dashboard(store, { simulate: simulate() }));
  });

  router.get('/api/certbot/preflight', async (ctx) => {
    const domain = ctx.query.get('domain') || undefined;
    ok(ctx.res, await certbot.preflight(store, { domain, simulate: simulate() }));
  });

  router.post('/api/certbot/issue', async (ctx) => {
    const body = await ctx.body();
    const result = await certbot.issue(store, { ...body, simulate: simulate() || body.simulate });
    store.audit({ action: 'certbot.issue', actor: store.owner.name, target: body.domain || '', detail: result.ok ? 'ok' : result.code, ip: ctx.ip });
    if (!result.ok) return fail(ctx.res, 502, result.code || 'certbot_failed', result.message, { checks: result.checks });
    ok(ctx.res, result);
  });

  router.post('/api/certbot/renew', async (ctx) => {
    const result = await certbot.renew(store, { simulate: simulate() });
    if (!result.ok) return fail(ctx.res, 502, result.code || 'renew_failed', result.message);
    ok(ctx.res, result);
  });

  router.patch('/api/certbot', async (ctx) => {
    const body = await ctx.body();
    const cfg = certbot.settings(store);
    for (const key of ['enabled', 'domain', 'email', 'method', 'dnsProvider', 'credentialsFile',
      'webroot', 'staging', 'autoRenew', 'port', 'certPath', 'keyPath']) {
      if (body[key] !== undefined) cfg[key] = body[key];
    }
    if (body.altDomains !== undefined) {
      cfg.altDomains = (Array.isArray(body.altDomains) ? body.altDomains : String(body.altDomains).split(/[,\s]+/))
        .map((value) => String(value).trim()).filter(Boolean);
    }
    store.save(true);
    ok(ctx.res, await certbot.dashboard(store, { simulate: simulate() }));
  });

  router.get('/api/certbot/schedule', (ctx) => ok(ctx.res, certbot.renewSchedule()));

  /* -------------------------------- tokens --------------------------------- */
  router.get('/api/tokens', (ctx) => ok(ctx.res, { tokens: tokens.list(store), scopes: tokens.SCOPES }));

  router.post('/api/tokens', async (ctx) => {
    const body = await ctx.body();
    try {
      const created = tokens.createServiceToken(store, { ...body, actor: store.owner.name });
      ok(ctx.res, { ...created, note: 'این توکن فقط یک‌بار نمایش داده می‌شود؛ آن را امن نگه دارید.' }, 201);
    } catch (err) {
      fail(ctx.res, err.statusCode || 422, err.code || 'token_failed', err.message);
    }
  });

  router.post('/api/tokens/:id/rotate', (ctx) => {
    try {
      ok(ctx.res, tokens.rotate(store, ctx.params.id, store.owner.name));
    } catch (err) {
      fail(ctx.res, err.statusCode || 404, 'not_found', err.message);
    }
  });

  router.delete('/api/tokens/:id', (ctx) => ok(ctx.res, tokens.revoke(store, ctx.params.id)));

  /* --------------------------- remote / v4 aliases -------------------------- */
  router.get('/api/v4/status', (ctx) => {
    const servers = store.doc.servers.map((server) => ({
      id: server.id,
      name: server.name,
      backend: server.backend || 'local',
      endpoint: server.backend === 'wgeasy' ? (server.wgeasy || {}).url : `${server.listenPort}`,
      up: Boolean((server.status || {}).up),
      clients: store.peersOf(server.id).length,
    }));
    ok(ctx.res, {
      version: require('./paths').version,
      servers,
      sales: sales.stats(store),
      certbot: { domain: certbot.settings(store).domain, enabled: certbot.settings(store).enabled },
      tokens: tokens.list(store).filter((token) => !token.revoked).length,
    });
  });

  /* ----------------------------- internal helpers --------------------------- */
  async function deliverViaBot(store, order, peer) {
    const cfg = sales.settings(store);
    if (!cfg.botToken || !cfg.enabled) return;
    const ctx = {
      token: cfg.botToken,
      chatId: order.userId,
      api: telegram,
      send: (chatId, text, extra) => telegram.sendMessage(cfg.botToken, chatId, text, extra),
    };
    const conf = peers.clientConfig(store, peer);
    await ctx.send(order.userId, `✅ سفارش <code>${order.id}</code> تأیید شد و سرویس شما فعال است.`);
    await telegram.sendDocument(cfg.botToken, order.userId, `${peer.name}.conf`, conf, 'کانفیگ WireGuard شما');
  }

  async function notifyCustomer(store, order) {
    const cfg = sales.settings(store);
    if (!cfg.botToken || !cfg.enabled) return;
    await telegram.sendMessage(cfg.botToken, order.userId, `❌ سفارش <code>${order.id}</code> رد شد.${order.adminNote ? `\nدلیل: ${order.adminNote}` : ''}`);
  }
}

module.exports = { register };
