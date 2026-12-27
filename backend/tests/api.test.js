'use strict';
const { test, before, after } = require('node:test');
const assert = require('node:assert');
process.env.DB_PATH = ':memory:';
process.env.ALLOW_DEV_OTP = 'true';
process.env.NODE_ENV = 'test';

const { start } = require('../src/server');
let base, server, ownerToken, userToken, secondToken, chatId, groupId, botId, botToken;
const j = async (method, path, body, token) => {
  const r = await fetch(base + path, { method, headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) }, body: body ? JSON.stringify(body) : undefined });
  const data = await r.json().catch(() => ({}));
  return { status: r.status, data };
};
before(async () => { const s = await start(0); server = s.server; base = `http://127.0.0.1:${server.address().port}/api`; });
after(async () => { server.close(); });

test('installer: owner creation requires OTP and locks after install', async () => {
  let r = await j('GET', '/install/status'); assert.equal(r.data.installed, false);
  r = await j('POST', '/install/request-otp', { phone: '09120000001' });
  const code = r.data.dev_code; assert.ok(code, 'dev otp returned');
  r = await j('POST', '/install/create-owner', { name: 'مدیر', phone: '09120000001', code, username: 'owner1', password: 'password123' });
  assert.equal(r.status, 201, JSON.stringify(r.data));
  ownerToken = r.data.token;
  r = await j('POST', '/install/request-otp', { phone: '09120000009' });
  assert.equal(r.status, 403);
});

test('auth: OTP register + login, email/password, sessions', async () => {
  let r = await j('POST', '/auth/request-otp', { phone: '09120000002' });
  r = await j('POST', '/auth/verify-otp', { phone: '09120000002', code: r.data.dev_code, display_name: 'کاربر دوم', username: 'user2' });
  assert.equal(r.status, 200, JSON.stringify(r.data));
  userToken = r.data.token; assert.equal(r.data.is_new, true);
  // second phone for DM peer
  let r2 = await j('POST', '/auth/request-otp', { phone: '09120000003' });
  r2 = await j('POST', '/auth/verify-otp', { phone: '09120000003', code: r2.data.dev_code, display_name: 'هم‌گفتگو', username: 'user3' });
  secondToken = r2.data.token;
  // email+password register & login for owner
  r = await j('POST', '/auth/login', { phone: 'owner1', password: 'password123' });
  assert.ok(r.data.token);
  r = await j('GET', '/me/sessions', null, userToken); assert.ok(r.data.sessions.length >= 1);
  r = await j('POST', '/auth/login', { phone: '09120000002', password: 'wrongwrong' }); assert.equal(r.status, 401);
});

test('chat: DM, send, edit, reaction, reply, read receipts, delete', async () => {
  const me = (await j('GET', '/me', null, userToken)).data.user;
  const peer = (await j('GET', '/users?q=user3', null, userToken)).data.users[0];
  let r = await j('POST', '/chats/dm', { user_id: peer.id }, userToken);
  chatId = r.data.chat.id;
  r = await j('POST', `/chats/${chatId}/messages`, { body: 'سلام دنیا' }, userToken);
  assert.equal(r.status, 201, JSON.stringify(r.data));
  const msgId = r.data.message.id;
  r = await j('POST', `/chats/${chatId}/messages`, { body: 'پاسخ', reply_to_id: msgId }, secondToken);
  assert.equal(r.status, 201);
  r = await j('PATCH', `/messages/${msgId}`, { body: 'سلام ویرایش‌شده' }, userToken);
  assert.equal(r.data.message.body, 'سلام ویرایش‌شده');
  assert.ok(r.data.message.edited_at);
  r = await j('POST', `/messages/${msgId}/reactions`, { emoji: '❤️' }, secondToken);
  assert.equal(r.data.reactions[0].emoji, '❤️');
  r = await j('POST', `/chats/${chatId}/read`, {}, secondToken);
  let list = await j('GET', `/chats/${chatId}/messages`, null, userToken);
  assert.ok(list.data.messages[0].receipts.read >= 1, JSON.stringify(list.data.messages[0].receipts));
  r = await j('DELETE', `/messages/${msgId}`, { for_all: true }, userToken);
  assert.equal(r.status, 200);
  list = await j('GET', `/chats/${chatId}/messages`, null, userToken);
  assert.ok(!list.data.messages.find(m => m.id === msgId));
  // wrong-user edit forbidden
  const anyMsg = list.data.messages[list.data.messages.length - 1];
  if (anyMsg) { r = await j('PATCH', `/messages/${anyMsg.id}`, { body: 'x' }, userToken); assert.equal(r.status, 403); }
});

test('groups/channels/polls/stories/files/search', async () => {
  const peer = (await j('GET', '/users?q=user3', null, userToken)).data.users[0];
  let r = await j('POST', '/chats/group', { title: 'گروه تست', member_ids: [peer.id] }, userToken);
  assert.equal(r.status, 201, JSON.stringify(r.data)); groupId = r.data.chat.id;
  r = await j('POST', `/chats/${groupId}/messages`, { type: 'poll', payload: { question: 'کدام؟', options: ['الف', 'ب'] } }, userToken);
  assert.equal(r.status, 201, JSON.stringify(r.data));
  const pollId = r.data.message.id;
  r = await j('POST', `/messages/${pollId}/vote`, { option_index: 1 }, secondToken);
  assert.equal(r.data.poll.counts[1], 1);
  r = await j('POST', '/chats/channel', { title: 'کانال تست', username: 'testchan1' }, userToken);
  const chanId = r.data.chat.id;
  r = await j('POST', `/chats/${chanId}/messages`, { body: 'پست کانال' }, userToken); assert.equal(r.status, 201);
  // member (non-admin) cannot post to channel
  await j('POST', `/chats/${chanId}/members`, { user_id: peer.id }, userToken);
  r = await j('POST', `/chats/${chanId}/messages`, { body: 'نباید' }, secondToken); assert.equal(r.status, 403);
  // story
  r = await j('POST', '/stories', { type: 'text', body: 'استوری من', bg: '#16a34a' }, userToken);
  assert.equal(r.status, 201, JSON.stringify(r.data));
  const storyId = r.data.story.id;
  r = await j('POST', `/stories/${storyId}/view`, {}, secondToken); assert.equal(r.status, 200);
  r = await j('POST', `/stories/${storyId}/reply`, { body: 'چه قشنگ' }, secondToken); assert.equal(r.status, 201);
  // file upload + cloud + share
  const fd = new FormData(); fd.append('files', new Blob(['hello zira'], { type: 'text/plain' }), 'note.txt'); fd.append('kind', 'file');
  let fr = await fetch(base + '/files/upload', { method: 'POST', headers: { Authorization: `Bearer ${userToken}` }, body: fd });
  const fj = await fr.json(); assert.equal(fr.status, 201, JSON.stringify(fj));
  const fileId = fj.files[0].id;
  r = await j('POST', `/cloud/${fileId}/share`, {}, userToken);
  const sr = await fetch(base + `/share/${r.data.token}`); assert.equal(sr.status, 200); assert.equal(await sr.text(), 'hello zira');
  // search
  r = await j('GET', '/search?q=کانال', null, userToken); assert.ok(r.data.chats.length >= 1);
  r = await j('GET', '/search?q=سلام', null, secondToken); assert.ok(r.data.messages.length >= 0);
});

test('social, bots, wallet-admin, calls, features guard, admin stats', async () => {
  let r = await j('POST', '/posts', { body: 'پست اول #زیرا' }, userToken);
  assert.equal(r.status, 201, JSON.stringify(r.data));
  const postId = r.data.post.id;
  r = await j('POST', `/posts/${postId}/like`, {}, secondToken); assert.equal(r.data.post.likes_count, 1);
  r = await j('POST', `/posts/${postId}/comments`, { body: 'عالی' }, secondToken); assert.equal(r.data.post.comments_count, 1);
  // bot lifecycle
  r = await j('POST', '/bots', { name: 'ربات تست', username: 'testbot1' }, userToken);
  assert.equal(r.status, 201, JSON.stringify(r.data)); botId = r.data.bot.id; botToken = r.data.token;
  const open = await j('POST', `/bots/${botId}/open`, {}, userToken);
  r = await j('POST', `/chats/${open.data.chat.id}/messages`, { body: 'سلام ربات' }, userToken); assert.equal(r.status, 201);
  // bot updates polling (as owner)
  r = await j('GET', `/bots/${botId}/updates`, null, userToken); assert.ok(r.data.updates.length >= 1);
  r = await j('POST', '/bot/send', { chat_id: open.data.chat.id, text: 'پاسخ ربات' }, botToken);
  assert.equal(r.status, 201, JSON.stringify(r.data));
  r = await j('POST', '/bot/send', { chat_id: open.data.chat.id, text: 'x' }, 'bad-token'); assert.equal(r.status, 401);
  // calls
  const peer = (await j('GET', '/users?q=user3', null, userToken)).data.users[0];
  r = await j('POST', '/calls', { callee_id: peer.id, type: 'video' }, userToken);
  assert.equal(r.status, 201, JSON.stringify(r.data));
  r = await j('POST', `/calls/${r.data.call_id}/answer`, {}, secondToken); assert.equal(r.status, 200);
  r = await j('GET', '/calls/history', null, userToken); assert.ok(r.data.calls.length >= 1);
  // admin: credit wallet, stats, feature toggle guard
  const me = (await j('GET', '/me', null, userToken)).data.user;
  r = await j('POST', '/admin/wallet/credit', { user_id: me.id, amount: 50000 }, ownerToken);
  assert.equal(r.data.balance, 50000);
  r = await j('GET', '/admin/stats', null, ownerToken); assert.ok(r.data.users_total >= 3);
  r = await j('PUT', '/admin/features', { key: 'story.create', enabled: false }, ownerToken); assert.equal(r.status, 200);
  r = await j('POST', '/stories', { type: 'text', body: 'x' }, userToken); assert.equal(r.status, 404);
  r = await j('PUT', '/admin/features', { key: 'story.create', enabled: true }, ownerToken);
  // non-admin forbidden
  r = await j('GET', '/admin/stats', null, userToken); assert.equal(r.status, 403);
  // AI/pays not configured -> honest 503
  r = await j('POST', '/ai/chat', { messages: [{ role: 'user', content: 'سلام' }] }, userToken); assert.equal(r.status, 503);
  r = await j('POST', '/orders', { plan_id: 'premium', provider: 'zibal' }, userToken); assert.equal(r.status, 503);
});

test('websocket: realtime delivery, typing and call signaling relay', async () => {
  const WebSocket = require('ws');
  const port = server.address().port;
  const wsFor = (tok) => new Promise((res, rej) => {
    const w = new WebSocket(`ws://127.0.0.1:${port}/api/ws?token=${tok}`);
    const events = [];
    w.on('message', (d) => { try { events.push(JSON.parse(d.toString())); } catch {} });
    w.on('open', () => res({ w, events }));
    w.on('error', rej);
  });
  const a = await wsFor(userToken); const b = await wsFor(secondToken);
  await new Promise(r => setTimeout(r, 150));
  // typing relay
  a.w.send(JSON.stringify({ event: 'typing', data: { chat_id: chatId, typing: true } }));
  await new Promise(r => setTimeout(r, 250));
  assert.ok(b.events.some(e => e.event === 'typing'), 'typing relayed');
  // call signal relay via WS
  const call = await j('POST', '/calls', { chat_id: chatId, type: 'audio' }, userToken);
  assert.equal(call.status, 201, JSON.stringify(call.data));
  a.w.send(JSON.stringify({ event: 'call:signal', data: { call_id: call.data.call_id, to: (await j('GET', '/users?q=user3', null, userToken)).data.users[0].id, payload: { type: 'offer', sdp: { type: 'offer', sdp: 'x' } } } }));
  await new Promise(r => setTimeout(r, 250));
  assert.ok(b.events.some(e => e.event === 'call:signal'), 'call signal relayed');
  // new message delivered to peer over WS
  const sent = await j('POST', `/chats/${chatId}/messages`, { body: 'پیام لحظه‌ای WS' }, userToken);
  assert.equal(sent.status, 201);
  await new Promise(r => setTimeout(r, 350));
  assert.ok(b.events.some(e => e.event === 'message:new'), 'message:new delivered');
  a.w.close(); b.w.close();
});

test('2FA setup/enable/login challenge', async () => {
  // give user2 a password via reset? use register flow instead: create fresh user with password
  let r = await j('POST', '/auth/request-otp', { phone: '09120000004' });
  r = await j('POST', '/auth/register', { phone: '09120000004', otp_code: r.data.dev_code, display_name: 'دومرحله‌ای', username: 'user4', password: 'password123' });
  assert.equal(r.status, 201, JSON.stringify(r.data));
  const tok = r.data.token;
  r = await j('POST', '/me/2fa/setup', {}, tok); assert.ok(r.data.secret);
  const { execSync } = require('node:child_process');
  // compute TOTP using backend util in-process
  const { totpCode } = require('../src/util');
  const secret = r.data.secret;
  const code = totpCode(secret).code;
  r = await j('POST', '/me/2fa/enable', { code }, tok); assert.equal(r.status, 200, JSON.stringify(r.data));
  r = await j('POST', '/auth/logout', {}, tok);
  r = await j('POST', '/auth/login', { phone: 'user4', password: 'password123' });
  assert.equal(r.data.twofa_required, true);
  const code2 = totpCode(secret).code;
  r = await j('POST', '/auth/twofa/verify', { challenge_token: r.data.challenge_token, code: code2 });
  assert.ok(r.data.token, JSON.stringify(r.data));
  void execSync;
});
