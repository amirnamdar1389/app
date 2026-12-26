import { q, q1, run, now, createUser, getUserByPhone, ensureSavedChat, getSetting, setSetting } from './db.js';

const MIN = 60_000;
let seqTs = now() - 1000 * 60 * 60 * 24 * 3;

function msg(chatId, senderId, body, opts = {}) {
  seqTs += 37_000;
  const ts = opts.at ? opts.at : seqTs;
  const info = run(
    `INSERT INTO messages(chat_id,sender_id,type,body,file_url,file_name,file_mime,file_size,duration_sec,reply_to,meta_json,views,created_at)
     VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)`,
    chatId, senderId, opts.type || 'text', body || '', opts.fileUrl || null, opts.fileName || null,
    opts.mime || null, opts.size || 0, opts.duration || 0, opts.replyTo || null,
    JSON.stringify(opts.meta || {}), opts.views || 0, ts,
  );
  return Number(info.lastInsertRowid);
}
function member(chatId, userId, role = 'member') {
  run('INSERT OR IGNORE INTO chat_members(chat_id,user_id,role,joined_at) VALUES(?,?,?,?)', chatId, userId, role, now() - 864e5);
}
function dm(a, b, opts = {}) {
  const info = run("INSERT INTO chats(type,created_by,created_at) VALUES('dm',?,?)", a, now() - 864e5 * 2);
  const cid = Number(info.lastInsertRowid);
  member(cid, a, 'owner'); member(cid, b);
  return cid;
}
function setRead(chatId, userId, msgId) {
  run('UPDATE chat_members SET last_read_msg_id=? WHERE chat_id=? AND user_id=?', msgId || 0, chatId, userId);
}

export function seedDemo() {
  if (process.env.SEED_DEMO !== '1') return;
  if (getSetting('seeded') === '1') return;
  const admin = q1('SELECT * FROM users WHERE is_admin=1 ORDER BY id LIMIT 1');
  const people = [
    ['09120000001', 'Eva Summer', 'eva_summer'],
    ['09120000002', 'Alicia Torreaux', 'alicia'],
    ['09120000003', 'Roberto', 'roberto'],
    ['09120000004', 'Karen Stanford', 'karen'],
    ['09120000005', 'Monika Parker', 'monika'],
    ['09120000006', 'سارا محمدی', 'sarahm'],
    ['09120000007', 'علی رضایی', 'alireza'],
    ['09120000008', 'مریم کریمی', 'maryamk'],
  ];
  const U = {};
  for (const [phone, name, un] of people) {
    U[un] = getUserByPhone(phone) || createUser({ phone, displayName: name, username: un });
    run('UPDATE users SET bio=?, last_seen=? WHERE id=?', bioFor(un), now() - Math.floor(Math.random() * 3600e3), U[un].id);
  }
  const me = admin || U.eva_summer; // demo chats are anchored to Eva when no admin exists yet
  const anchor = admin ? admin.id : U.eva_summer.id;

  // ── DM: Eva Summer (mirrors the classic Telegram screenshot) ──
  const eva = dm(anchor, U.eva_summer.id);
  msg(eva, U.eva_summer.id, '', { type: 'photo', meta: { grad: 1, caption: '🌍 زمین از نزدیک قشنگ‌تره!' }, at: now() - 125 * MIN });
  msg(eva, U.eva_summer.id, 'I finally visited Earth... The nature here is fantastic!', { at: now() - 124 * MIN });
  const voice = msg(eva, anchor, '', { type: 'voice', duration: 29, at: now() - 123 * MIN });
  const pdf = msg(eva, U.eva_summer.id, '', { type: 'file', fileName: 'First impression.pdf', size: 1120000, mime: 'application/pdf', at: now() - 122 * MIN });
  msg(eva, anchor, 'Twenty years from now you will be more disappointed by the things that you didn’t do than by the ones you did do, so throw off the bowlines, sail away from safe harbor, catch the trade winds in your sails.', { at: now() - 120 * MIN });
  msg(eva, U.eva_summer.id, 'Mark Twain said that 😌', { replyTo: null, at: now() - 119 * MIN });
  msg(eva, U.eva_summer.id, 'یادته گفتی بهترین زمان برای کاشت درخت ۲۰ سال پیش بود؟ بهترین زمان دوم هم همینه 🌳', { at: now() - 40 * MIN });

  // ── DM: Alicia ──
  const ali = dm(anchor, U.alicia.id);
  msg(ali, U.alicia.id, 'Bob says hi. 👋', { at: now() - 90 * MIN });
  const a2 = msg(ali, U.alicia.id, 'امشب برای جشن فارغ‌التحصیلی آماده‌ای؟ 🎓', { at: now() - 88 * MIN });
  msg(ali, anchor, 'حتماً! دارم کیک سفارش میدم 🎂', { at: now() - 85 * MIN });
  msg(ali, U.alicia.id, '', { type: 'photo', meta: { grad: 4 }, at: now() - 5 * MIN });
  setRead(ali, anchor, 0);

  // ── DM: Roberto ──
  const rob = dm(anchor, U.roberto.id);
  msg(rob, U.roberto.id, 'Say hello to Alice 👋', { at: now() - 60 * MIN });
  msg(rob, U.roberto.id, 'آلیسیا رو دیدی؟ عکساش فوق‌العاده‌ست 📸', { at: now() - 59 * MIN });
  setRead(rob, anchor, 0);

  // ── DM: سارا ──
  const sar = dm(anchor, U.sarahm.id);
  const s1 = msg(sar, U.sarahm.id, 'سلام! مقاله جدید وان‌گرام رو خوندی؟', { at: now() - 300 * MIN });
  msg(sar, anchor, 'آره، خیلی خوب بود. مخصوصاً بخش تماس تصویری 📱', { replyTo: s1, at: now() - 299 * MIN });
  msg(sar, U.sarahm.id, '', { type: 'poll', meta: { question: 'بهترین روز هفته برای دورهمی؟', options: ['پنجشنبه', 'جمعه', 'شنبه'], multiple: false }, at: now() - 200 * MIN });

  // ── DM: علی (saved-like long chat) ──
  const alr = dm(anchor, U.alireza.id);
  msg(alr, U.alireza.id, 'فایل ارائه رو فرستادم', { at: now() - 26 * 60 * MIN });
  msg(alr, U.alireza.id, '', { type: 'file', fileName: 'presentation-final-v2.pptx', size: 8400000, mime: 'application/vnd.ms-powerpoint', at: now() - 26 * 60 * MIN + 1000 });
  const alMsg = msg(alr, anchor, 'رسید، مرسی 🙏 جلسه فردا ساعت ۱۰', { at: now() - 25 * 60 * MIN });
  setRead(alr, anchor, alMsg);

  // ── DM: مریم ──
  const mar = dm(anchor, U.maryamk.id);
  msg(mar, U.maryamk.id, 'عکس‌های سفر رو دیدی؟ 🏖️', { at: now() - 2 * 24 * 60 * MIN });
  const marMsg = msg(mar, U.maryamk.id, '', { type: 'photo', meta: { grad: 3 }, at: now() - 2 * 24 * 60 * MIN + 2000 });

  // ── Group: Wave Hunters ──
  const gInfo = run("INSERT INTO chats(type,title,username,description,owner_id,created_by,created_at) VALUES('group','Wave Hunters','wavehunters','عاشقان موج‌سواری 🌊',?,?,?)", anchor, anchor, now() - 864e5 * 5);
  const gid = Number(gInfo.lastInsertRowid);
  for (const u of [anchor, U.eva_summer.id, U.alicia.id, U.roberto.id, U.monika.id, U.sarahm.id]) member(gid, u, u === anchor ? 'owner' : 'member');
  msg(gid, U.roberto.id, 'Best morning in Tokyo! ☀️', { at: now() - 180 * MIN });
  msg(gid, U.alicia.id, '', { type: 'photo', meta: { grad: 1, caption: 'امروز بهترین موج سال!' }, at: now() - 179 * MIN });
  const poll = msg(gid, U.monika.id, '', { type: 'poll', meta: { question: 'Best waves so far?', options: ['North Coast', 'Miami Sands'], multiple: false }, at: now() - 178 * MIN });
  msg(gid, U.sarahm.id, 'کسی برای فردا برنامه داره؟ 🏄', { at: now() - 30 * MIN });
  setRead(gid, anchor, poll);

  // ── Group: Graduation Party ──
  const gp = run("INSERT INTO chats(type,title,description,owner_id,created_by,created_at) VALUES('group','Graduation Party','جشن فارغ‌التحصیلی 🎓',?,?,?)", anchor, anchor, now() - 864e5 * 4);
  const gpid = Number(gp.lastInsertRowid);
  for (const u of [anchor, U.alicia.id, U.karen.id, U.maryamk.id]) member(gid2(gp), u, u === anchor ? 'owner' : 'member');
  function gid2(r) { return Number(r.lastInsertRowid); }
  msg(gpid, U.karen.id, 'Almost 3000 members!', { at: now() - 150 * MIN });
  msg(gpid, anchor, 'به‌زودی جشن می‌گیریم 🎉', { at: now() - 149 * MIN });

  // ── Channel: Cat Videos 🐱 ──
  const ch = run("INSERT INTO chats(type,title,username,description,owner_id,created_by,is_public,created_at) VALUES('channel','Cat Videos','catvideos','بهترین ویدیوهای گربه‌ها 🐱',?,?,1,?)", anchor, anchor, now() - 864e5 * 6);
  const chid = Number(ch.lastInsertRowid);
  for (const u of [anchor, U.eva_summer.id, U.alicia.id, U.monika.id, U.maryamk.id, U.sarahm.id]) member(chid, u, u === anchor ? 'owner' : 'subscriber');
  const v1 = msg(chid, anchor, 'بامزه‌ترین گربه امروز 😻', { type: 'video', duration: 42, views: 128400, meta: { grad: 5 }, at: now() - 26 * 60 * MIN });
  msg(chid, anchor, 'عضویت در کانال رایگان است؛ هر روز یک ویدیوی تازه! 🎬', { views: 96400, at: now() - 20 * 60 * MIN });
  run('UPDATE chats SET pinned_message_id=? WHERE id=?', v1, chid);

  // ── Stories ──
  const story = (uid, type, body, bg, minsAgo, audience = 'all') =>
    run('INSERT INTO stories(user_id,type,body,bg,audience,created_at) VALUES(?,?,?,?,?,?)', uid, type, body, bg, audience, now() - minsAgo * MIN);
  story(U.eva_summer.id, 'text', 'زمین واقعاً قشنگه 🌍✨', 'grad1', 40);
  story(U.alicia.id, 'text', 'جشن فارغ‌التحصیلی 🎓', 'grad4', 130);
  story(U.sarahm.id, 'text', 'قهوه و کد ☕💻', 'grad2', 300);
  story(U.roberto.id, 'text', 'Tokyo vibes 🌸', 'grad5', 500);

  // ── Welcome ad ──
  run("INSERT INTO ads(title,body,link_url,active,created_by,created_at) VALUES(?,?,?,?,?,?)",
    'وان‌گرام پلاس به‌زودی ✨', 'تماس تصویری گروهی و استیکرهای ویژه در راه است.', 'https://t.me/onegram', 1, anchor, now() - 3600e3);

  // saved welcome note for anchor
  const saved = ensureSavedChat(anchor);
  msg(saved.id, anchor, 'به وان‌گرام خوش آمدید 🎉\nاینجا پیام‌های ذخیره‌شده شماست.', { at: now() - 864e5 });
  setSetting('seeded', '1');
  console.log('[OneGram] Demo seed created ✔');
}
function bioFor(un) {
  return {
    eva_summer: 'سفر به زمین 🌍', alicia: 'عکاس و مسافر ✈️', roberto: 'Wave Hunter 🏄',
    karen: 'Table for four, 2 PM. Be there.', monika: '☕ قهوه، کتاب، کد',
    sarahm: 'برنامه‌نویس فرانت‌اند 💻', alireza: 'مدیر محصول 🚀', maryamk: 'عکاسی که سفر می‌کند 📷',
  }[un] || '';
}
