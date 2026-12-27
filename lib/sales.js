'use strict';
/**
 * Sales engine (v4.0) — plans, card-to-card orders, customers, coupons.
 *
 * The flow is deliberately offline-first, because Iranian gateways are not
 * always available and the operator asked for **card to card**:
 *
 *   customer picks a plan → order (awaiting_payment) with the card details
 *   → customer taps "I paid" and sends the receipt photo
 *   → order becomes pending → operator approves in the bot or the panel
 *   → a peer is provisioned (or the balance is topped up) automatically
 *     and the ready-to-use .conf + QR + subscription link is delivered.
 *
 * Everything here is pure business logic + store mutations; the Telegram side
 * lives in lib/bot.js so it can be tested without a network.
 */
const crypto = require('crypto');
const svc = require('./peers');
const { nowSec, bytesHuman, toInt, parseSize } = require('./util');

const STATUS = {
  AWAITING_PAYMENT: 'awaiting_payment',
  AWAITING_RECEIPT: 'awaiting_receipt',
  PENDING: 'pending',
  APPROVED: 'approved',
  REJECTED: 'rejected',
  CANCELLED: 'cancelled',
  EXPIRED: 'expired',
};

const KINDS = ['plan', 'renew', 'topup', 'trial'];

function ensure(store) {
  const doc = store.doc;
  if (!Array.isArray(doc.plans)) doc.plans = [];
  if (!Array.isArray(doc.orders)) doc.orders = [];
  if (!Array.isArray(doc.customers)) doc.customers = [];
  if (!Array.isArray(doc.coupons)) doc.coupons = [];
  if (!doc.salesSettings || typeof doc.salesSettings !== 'object') doc.salesSettings = {};
  const s = doc.salesSettings;
  if (s.enabled === undefined) s.enabled = false;
  if (!s.botToken) s.botToken = '';
  if (!s.botSecret) s.botSecret = '';
  if (!Array.isArray(s.admins)) s.admins = [];
  if (!s.cardNumber) s.cardNumber = '';
  if (!s.cardHolder) s.cardHolder = '';
  if (!s.instructions) s.instructions = 'پس از واریز، تصویر رسید را همین‌جا ارسال کنید.';
  if (!s.currency) s.currency = 'تومان';
  if (!s.supportUsername) s.supportUsername = '';
  if (s.trialEnabled === undefined) s.trialEnabled = true;
  if (s.trialDays === undefined) s.trialDays = 3;
  if (s.trialQuotaBytes === undefined) s.trialQuotaBytes = 1024 ** 3;
  if (s.botName === undefined) s.botName = '';
  if (s.webhookUrl === undefined) s.webhookUrl = '';
  if (s.lastError === undefined) s.lastError = '';
  if (s.lastSyncAt === undefined) s.lastSyncAt = 0;
  return s;
}

const settings = (store) => ensure(store);
const saleId = (prefix) => `${prefix}_${Date.now().toString(36)}${crypto.randomBytes(3).toString('hex')}`;

/* ---------------------------------- plans ----------------------------------- */
function normalisePlan(input = {}) {
  return {
    name: String(input.name || '').trim().slice(0, 60) || 'Plan',
    description: String(input.description || '').slice(0, 200),
    days: Math.max(0, toInt(input.days, 30)),
    quotaBytes: parseSize(input.quota ?? input.quotaBytes ?? 30),
    price: Math.max(0, toInt(input.price, 0)),
    currency: String(input.currency || 'تومان').slice(0, 12),
    devices: Math.max(1, Math.min(10, toInt(input.devices, 1))),
    active: input.active === undefined ? true : Boolean(input.active),
    order: toInt(input.order, 0),
  };
}

function listPlans(store, { includeInactive = false } = {}) {
  ensure(store);
  return store.doc.plans
    .filter((plan) => includeInactive || plan.active !== false)
    .slice()
    .sort((a, b) => (a.order || 0) - (b.order || 0) || a.price - b.price);
}

function createPlan(store, input) {
  ensure(store);
  const plan = { id: saleId('plan'), ...normalisePlan(input), createdAt: nowSec(), updatedAt: nowSec() };
  store.doc.plans.push(plan);
  store.save(true);
  return plan;
}

function updatePlan(store, id, patch) {
  ensure(store);
  const plan = store.doc.plans.find((row) => row.id === id);
  if (!plan) throw Object.assign(new Error('plan not found'), { statusCode: 404 });
  Object.assign(plan, normalisePlan({ ...plan, ...patch }), { id: plan.id, updatedAt: nowSec() });
  store.save(true);
  return plan;
}

function deletePlan(store, id) {
  ensure(store);
  const before = store.doc.plans.length;
  store.doc.plans = store.doc.plans.filter((row) => row.id !== id);
  store.save(true);
  return { deleted: before !== store.doc.plans.length };
}

/* -------------------------------- customers --------------------------------- */
function upsertCustomer(store, from = {}) {
  ensure(store);
  const userId = String(from.id || from.userId || from.telegramId || '');
  if (!userId) throw new Error('customer id is required');
  let customer = store.doc.customers.find((row) => row.id === userId);
  if (!customer) {
    customer = {
      id: userId,
      username: from.username || '',
      firstName: from.firstName || from.first_name || '',
      language: from.language || 'fa',
      balance: 0,
      peerIds: [],
      createdAt: nowSec(),
      orders: 0,
      spent: 0,
      state: '',
      blocked: false,
    };
    store.doc.customers.push(customer);
  }
  if (from.username !== undefined) customer.username = from.username || '';
  if (from.firstName || from.first_name) customer.firstName = from.firstName || from.first_name;
  customer.lastSeenAt = nowSec();
  store.save();
  return customer;
}

const customer = (store, userId) => (store.doc.customers || []).find((row) => row.id === String(userId)) || null;

function setCustomerState(store, userId, state, payload = {}) {
  const row = customer(store, userId);
  if (!row) return null;
  row.state = state || '';
  row.statePayload = payload;
  row.stateAt = nowSec();
  store.save();
  return row;
}

/* ---------------------------------- orders ---------------------------------- */
function planById(store, id) {
  ensure(store);
  return store.doc.plans.find((row) => row.id === id) || null;
}

function orderById(store, id) {
  ensure(store);
  return store.doc.orders.find((row) => row.id === id) || null;
}

function applyCoupon(store, code, amount) {
  ensure(store);
  const value = String(code || '').trim().toUpperCase();
  if (!value) return { amount, coupon: null };
  const coupon = store.doc.coupons.find((row) => row.code === value && row.active !== false);
  if (!coupon) return { amount, coupon: null, error: 'coupon not found' };
  if (coupon.maxUses && coupon.uses >= coupon.maxUses) return { amount, coupon: null, error: 'coupon is used up' };
  const discount = Math.round((amount * Math.min(90, Math.max(0, Number(coupon.percent) || 0))) / 100);
  return { amount: Math.max(0, amount - discount), discount, coupon };
}

function createOrder(store, { userId, planId, kind = 'plan', devices = 1, couponCode = '', note = '' }) {
  ensure(store);
  const cfg = settings(store);
  const row = customer(store, userId);
  if (!row) throw Object.assign(new Error('start the bot first (/start)'), { statusCode: 400 });
  const plan = planId ? planById(store, planId) : null;
  if (kind === 'plan' && !plan) throw Object.assign(new Error('plan not found'), { statusCode: 404 });
  const baseAmount = kind === 'topup' ? Math.max(0, toInt(note.amount, 0)) : (plan ? plan.price : 0);
  const { amount, discount, coupon, error } = applyCoupon(store, couponCode, baseAmount);
  const order = {
    id: saleId('ord'),
    userId: row.id,
    planId: plan ? plan.id : null,
    kind: KINDS.includes(kind) ? kind : 'plan',
    planSnapshot: plan ? { name: plan.name, days: plan.days, quotaBytes: plan.quotaBytes, price: plan.price, devices: plan.devices } : null,
    amount,
    grossAmount: baseAmount,
    discount: discount || 0,
    coupon: coupon ? coupon.code : '',
    currency: plan ? plan.currency : cfg.currency,
    devices: Math.max(1, Math.min(10, toInt(devices, plan ? plan.devices : 1))),
    status: STATUS.AWAITING_PAYMENT,
    createdAt: nowSec(),
    updatedAt: nowSec(),
    receipt: null,
    adminNote: '',
    peerId: null,
    note: String(note.text || note || '').slice(0, 300),
  };
  if (coupon) {
    coupon.uses = (coupon.uses || 0) + 1;
    store.save();
  }
  store.doc.orders.unshift(order);
  row.orders = (row.orders || 0) + 1;
  store.save(true);
  store.event({ type: 'sale.order.created', order: order.id, amount: order.amount });
  return order;
}

function attachReceipt(store, orderId, { fileId, kind = 'photo', messageId, note = '' } = {}) {
  const order = orderById(store, orderId);
  if (!order) throw Object.assign(new Error('order not found'), { statusCode: 404 });
  order.receipt = { fileId: fileId || '', kind, messageId: messageId || 0, at: nowSec(), note: String(note || '').slice(0, 200) };
  order.status = STATUS.PENDING;
  order.updatedAt = nowSec();
  store.save(true);
  store.event({ type: 'sale.receipt.received', order: order.id });
  return order;
}

/** Provision (or top up) the peer that belongs to an approved order. */
async function fulfilOrder(store, order, actor = 'bot') {
  const row = customer(store, order.userId);
  if (!row) throw Object.assign(new Error('customer not found'), { statusCode: 404 });
  if (order.kind === 'topup') {
    row.balance = (row.balance || 0) + order.amount;
    return { balance: row.balance, peer: null };
  }
  const plan = order.planSnapshot || (order.planId ? planById(store, order.planId) : null) || { days: 30, quotaBytes: 0 };
  const existing = order.peerId ? store.peer(order.peerId) : null;
  const server = store.doc.servers.find((s) => s.enabled !== false);
  if (!server) throw Object.assign(new Error('no WireGuard server is configured'), { statusCode: 409 });

  if (existing) {
    // renew: extend from "now" or from the current expiry, whichever is later
    const base = Math.max(existing.expiresAt || 0, nowSec());
    existing.expiresAt = base + plan.days * 86400;
    if (plan.quotaBytes) existing.quotaBytes = (existing.quotaBytes || 0) + plan.quotaBytes;
    existing.enabled = true;
    existing.suspended = false;
    existing.suspendReason = null;
    existing.configVersion = (existing.configVersion || 0) + 1;
    existing.configUpdatedAt = nowSec();
    store.save(true);
    await svc.applyServer(store, existing.serverId);
    return { peer: existing, renewed: true };
  }

  const { peer } = await svc.createPeer(store, {
    name: row.username ? `@${row.username}` : (row.firstName || `user-${row.id.slice(-4)}`),
    serverId: server.id,
    expiresAt: plan.days ? nowSec() + plan.days * 86400 : null,
    quota: plan.quotaBytes ? `${plan.quotaBytes}B` : 0,
    tags: ['sales'],
    email: '',
  });
  order.peerId = peer.id;
  row.peerIds = [...new Set([...(row.peerIds || []), peer.id])];
  store.save(true);
  store.event({ type: 'sale.peer.provisioned', order: order.id, peer: peer.id, actor });
  return { peer };
}

async function approveOrder(store, orderId, { adminId = '', amount, note = '' } = {}) {
  const order = orderById(store, orderId);
  if (!order) throw Object.assign(new Error('order not found'), { statusCode: 404 });
  if (![STATUS.PENDING, STATUS.AWAITING_PAYMENT, STATUS.AWAITING_RECEIPT].includes(order.status)) {
    throw Object.assign(new Error(`this order is already ${order.status}`), { statusCode: 409 });
  }
  if (amount !== undefined && Number(amount) >= 0) order.amount = Number(amount);
  const fulfilled = await fulfilOrder(store, order, adminId || 'admin');
  order.status = STATUS.APPROVED;
  order.adminId = String(adminId || '');
  order.adminNote = String(note || '').slice(0, 300);
  order.decidedAt = nowSec();
  order.updatedAt = nowSec();
  const row = customer(store, order.userId);
  if (row) row.spent = (row.spent || 0) + order.amount;
  store.save(true);
  store.event({ type: 'sale.order.approved', order: order.id, amount: order.amount });
  store.audit({ action: 'sale.approve', actor: String(adminId || 'admin'), target: order.id, detail: `${order.amount} ${order.currency}` });
  return { order, ...fulfilled };
}

function rejectOrder(store, orderId, { adminId = '', reason = '' } = {}) {
  const order = orderById(store, orderId);
  if (!order) throw Object.assign(new Error('order not found'), { statusCode: 404 });
  order.status = STATUS.REJECTED;
  order.adminId = String(adminId || '');
  order.adminNote = String(reason || '').slice(0, 300);
  order.decidedAt = nowSec();
  order.updatedAt = nowSec();
  store.save(true);
  store.event({ type: 'sale.order.rejected', order: order.id, reason: order.adminNote });
  return order;
}

function cancelOrder(store, orderId, userId) {
  const order = orderById(store, orderId);
  if (!order) return null;
  if (userId && String(order.userId) !== String(userId)) return null;
  if (![STATUS.AWAITING_PAYMENT, STATUS.AWAITING_RECEIPT].includes(order.status)) return order;
  order.status = STATUS.CANCELLED;
  order.updatedAt = nowSec();
  store.save(true);
  return order;
}

const pendingOrders = (store) => (store.doc.orders || []).filter((order) => order.status === STATUS.PENDING);
const ordersOf = (store, userId) => (store.doc.orders || []).filter((order) => String(order.userId) === String(userId));

/* --------------------------------- coupons ---------------------------------- */
function createCoupon(store, { code, percent, maxUses = 0, active = true }) {
  ensure(store);
  const value = String(code || '').trim().toUpperCase();
  if (!value) throw Object.assign(new Error('coupon code is required'), { statusCode: 422 });
  if (store.doc.coupons.some((row) => row.code === value)) {
    throw Object.assign(new Error('this coupon already exists'), { statusCode: 409 });
  }
  const coupon = {
    code: value,
    percent: Math.max(1, Math.min(90, toInt(percent, 10))),
    maxUses: Math.max(0, toInt(maxUses, 0)),
    uses: 0,
    active: active !== false,
    createdAt: nowSec(),
  };
  store.doc.coupons.push(coupon);
  store.save(true);
  return coupon;
}

const listCoupons = (store) => (ensure(store), store.doc.coupons);

/* ---------------------------------- stats ----------------------------------- */
function stats(store) {
  ensure(store);
  const orders = store.doc.orders || [];
  const now = nowSec();
  const startOfDay = new Date(); startOfDay.setHours(0, 0, 0, 0);
  const dayStart = Math.floor(startOfDay.getTime() / 1000);
  const approved = orders.filter((order) => order.status === STATUS.APPROVED);
  const revenueToday = approved.filter((order) => (order.decidedAt || 0) >= dayStart).reduce((sum, order) => sum + order.amount, 0);
  const revenueTotal = approved.reduce((sum, order) => sum + order.amount, 0);
  const monthStart = Math.floor(new Date(new Date().getFullYear(), new Date().getMonth(), 1).getTime() / 1000);
  return {
    customers: (store.doc.customers || []).length,
    activeCustomers: (store.doc.customers || []).filter((row) => (row.lastSeenAt || 0) > now - 30 * 86400).length,
    orders: orders.length,
    pending: pendingOrders(store).length,
    approved: approved.length,
    rejected: orders.filter((order) => order.status === STATUS.REJECTED).length,
    revenueToday,
    revenueMonth: approved.filter((order) => (order.decidedAt || 0) >= monthStart).reduce((sum, order) => sum + order.amount, 0),
    revenueTotal,
    currency: settings(store).currency,
    plans: listPlans(store, { includeInactive: true }).length,
    trialPeers: (store.doc.peers || []).filter((peer) => (peer.tags || []).includes('trial')).length,
    pendingTotal: pendingOrders(store).reduce((sum, order) => sum + order.amount, 0),
    avgOrder: approved.length ? Math.round(revenueTotal / approved.length) : 0,
    topPlans: topPlans(store, approved),
  };
}

function topPlans(store, approved) {
  const counts = new Map();
  for (const order of approved) {
    const name = (order.planSnapshot && order.planSnapshot.name) || 'topup';
    const entry = counts.get(name) || { name, count: 0, revenue: 0 };
    entry.count += 1;
    entry.revenue += order.amount;
    counts.set(name, entry);
  }
  return [...counts.values()].sort((a, b) => b.revenue - a.revenue).slice(0, 5);
}

/* ------------------------------- presentation ------------------------------- */
function formatPrice(amount, currency) {
  return `${Number(amount || 0).toLocaleString('en-US')} ${currency || ''}`.trim();
}

function formatPlan(plan) {
  const quota = plan.quotaBytes ? bytesHuman(plan.quotaBytes) : 'نامحدود';
  return `${plan.name} · ${quota} · ${plan.days} روز`;
}

function paymentInstructions(store, order) {
  const cfg = settings(store);
  const lines = [
    '💳 <b>پرداخت کارت به کارت</b>',
    '',
    `مبلغ: <b>${formatPrice(order.amount, order.currency)}</b>`,
  ];
  if (cfg.cardNumber) lines.push(`شماره کارت: <code>${cfg.cardNumber}</code>`);
  if (cfg.cardHolder) lines.push(`به نام: ${cfg.cardHolder}`);
  lines.push(`شناسهٔ سفارش: <code>${order.id}</code>`);
  lines.push('');
  if (cfg.instructions) lines.push(cfg.instructions);
  lines.push('');
  lines.push('⚠️ مبلغ را دقیقاً واریز کنید؛ پس از پرداخت دکمهٔ «پرداخت کردم» را بزنید.');
  return lines.join('\n');
}

module.exports = {
  STATUS, KINDS,
  ensure, settings, normalisePlan, listPlans, createPlan, updatePlan, deletePlan, planById,
  upsertCustomer, customer, setCustomerState,
  createOrder, orderById, attachReceipt, approveOrder, rejectOrder, cancelOrder,
  pendingOrders, ordersOf,
  createCoupon, listCoupons, applyCoupon,
  stats, formatPrice, formatPlan, paymentInstructions,
};
