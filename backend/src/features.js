'use strict';
/**
 * Feature Registry — every user-facing capability is registered here with a
 * stable key, module and rollout version, and can be enabled/disabled from
 * the admin panel without a redeploy. Disabled features are rejected by the
 * API (see `feat()` guard in app.js). Keys referenced by routes MUST exist
 * here; /api/features/health reports drift.
 */
const F = [
  // auth & account
  ['auth.otp_phone','ورود با OTP موبایل','account','1.0'], ['auth.email_password','ورود ایمیلی','account','1.0'],
  ['auth.register','ثبت‌نام','account','1.0'], ['auth.twofa','احراز دومرحله‌ای TOTP','account','1.0'],
  ['auth.password_reset','بازیابی رمز','account','1.0'], ['account.sessions','مدیریت نشست‌ها','account','1.0'],
  ['account.username','نام کاربری اختصاصی','account','1.0'], ['account.qr_profile','QR پروفایل','account','1.0'],
  ['account.privacy','تنظیمات حریم خصوصی','account','1.0'], ['account.export_data','خروجی داده‌ها','account','1.0'],
  ['account.delete_self','حذف حساب توسط کاربر','account','1.0'], ['account.avatar','تصویر پروفایل','account','1.0'],
  // messaging core
  ['chat.private','چت خصوصی','messaging','1.0'], ['chat.saved','چت با خود / ذخیره‌شده‌ها','messaging','1.0'],
  ['chat.group','گروه','messaging','1.0'], ['chat.channel','کانال','messaging','1.0'],
  ['msg.text','ارسال متن','messaging','1.0'], ['msg.media','ارسال عکس/ویدئو/فایل','messaging','1.0'],
  ['msg.voice','پیام صوتی','messaging','1.0'], ['msg.location','ارسال موقعیت','messaging','1.0'],
  ['msg.contact','ارسال مخاطب','messaging','1.0'], ['msg.poll','نظرسنجی در چت','messaging','1.5'],
  ['msg.edit','ویرایش پیام','messaging','1.0'], ['msg.delete','حذف پیام','messaging','1.0'],
  ['msg.delete_for_all','حذف دوطرفه','messaging','1.0'], ['msg.reply','پاسخ به پیام','messaging','1.0'],
  ['msg.forward','فوروارد','messaging','1.0'], ['msg.reaction','واکنش','messaging','1.0'],
  ['msg.pin','سنجاق پیام','messaging','1.0'], ['msg.schedule','زمان‌بندی ارسال','messaging','1.0'],
  ['msg.silent','ارسال بی‌صدا','messaging','1.0'], ['msg.draft','پیش‌نویس','messaging','1.0'],
  ['msg.read_receipts','رسید خواندن','messaging','1.0'], ['msg.typing','نشانگر تایپ','messaging','1.0'],
  ['msg.search','جستجوی پیام','messaging','1.0'], ['msg.bulk_send','ارسال چند فایل/آلبوم','messaging','1.0'],
  ['chat.archive','آرشیو گفتگو','messaging','1.0'], ['chat.mute','بی‌صدا کردن','messaging','1.0'],
  ['chat.mark_unread','خوانده‌نشده علامت‌زدن','messaging','1.0'], ['chat.lock','قفل گفتگو (PIN محلی/سروری)','messaging','1.5'],
  // groups/channels advanced
  ['group.invite_links','لینک دعوت گروه','groups','1.0'], ['group.roles','نقش‌های مدیر گروه','groups','1.0'],
  ['group.restrict','محدودیت ارسال عضو','groups','1.0'], ['group.topics','موضوعات گروه','groups','1.5'],
  ['group.stats','آمار گروه','groups','1.5'], ['group.welcome','خوشامد خودکار','groups','1.5'],
  ['channel.invite_links','لینک دعوت کانال','channels','1.0'], ['channel.join','عضویت کانال','channels','1.0'],
  ['channel.stats','آمار کانال/بازدید','channels','1.5'], ['channel.comments_link','گروه گفتگوی کانال','channels','1.5'],
  // stories, calls
  ['story.create','ساخت استوری','stories','1.5'], ['story.view','مشاهده استوری','stories','1.5'],
  ['story.reply','پاسخ به استوری','stories','1.5'], ['story.highlights','هایلایت/آرشیو','stories','1.5'],
  ['call.voice','تماس صوتی WebRTC','calls','2.0'], ['call.video','تماس تصویری WebRTC','calls','2.0'],
  ['call.group','تماس گروهی','calls','2.0'], ['call.history','تاریخچه تماس','calls','2.0'],
  ['call.screen','اشتراک صفحه','calls','2.0'],
  // bots & AI
  ['bot.create','ربات‌ساز','bots','2.5'], ['bot.api','Bot API','bots','2.5'], ['bot.webhook','Webhook ربات','bots','2.5'],
  ['ai.chat','چت AI','ai','3.0'], ['ai.summarize','خلاصه‌سازی گفتگو','ai','3.0'], ['ai.translate','ترجمه پیام','ai','3.0'],
  // cloud / social / market / org
  ['cloud.files','فضای ابری شخصی','cloud','1.0'], ['cloud.share','اشتراک لینک فایل','cloud','1.0'],
  ['social.feed','فید اجتماعی','social','1.5'], ['social.follow','دنبال‌کردن','social','1.5'],
  ['social.posts','پست عمومی','social','1.5'], ['social.like_comment','لایک/کامنت پست','social','1.5'],
  ['market.plans','اشتراک‌ها','market','3.5'], ['market.wallet','کیف پول','market','3.5'],
  ['market.purchase','خرید آنلاین','market','3.5'], ['org.workspace','فضای کاری سازمانی','org','3.5'],
  ['org.tasks','وظایف تیمی','org','3.5'],
  // platform
  ['search.global','جستجوی سراسری','platform','1.0'], ['notify.push_inapp','اعلان درون‌برنامه‌ای','platform','1.0'],
  ['admin.panel','پنل مدیریت','platform','1.0'], ['installer.wizard','نصب‌کننده One-Click','platform','1.0'],
  ['reports.moderation','گزارش و نظارت','platform','1.0'], ['backup.export','بکاپ ادمین','platform','1.0'],
  ['pwa.installable','قابلیت نصب PWA','platform','1.0'],
];
const FEATURES = F.map(([key, title, module, since]) => ({ key, title, module, since }));
const KEYS = new Set(FEATURES.map(f => f.key));
module.exports = { FEATURES, KEYS };
