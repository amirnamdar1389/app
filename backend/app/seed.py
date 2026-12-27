import json
import secrets
from datetime import datetime, timedelta, timezone

from sqlalchemy.orm import Session

from .config import settings
from .models import (
    Ad,
    Bot,
    Chat,
    ChatMember,
    Contact,
    FeatureFlag,
    Message,
    MessageReaction,
    Poll,
    PollOption,
    PollVote,
    Story,
    SystemSetting,
    User,
    utcnow,
)
from .protocols import build_shield_envelope
from .security import generate_bot_token, normalize_phone

FEATURE_CATEGORIES = [
    ("messaging", "پیام‌رسانی پیشرفته", "Advanced Messaging", [
        ("text_messages", "پیام متنی با فرمت‌بندی", "Rich Text Messaging"),
        ("reply_messages", "پاسخ (Reply) به پیام", "Message Replies"),
        ("edit_messages", "ویرایش پیام‌های ارسالی", "Edit Sent Messages"),
        ("delete_messages", "حذف پیام دوطرفه", "Delete Messages"),
        ("forward_messages", "فوروارد پیام با نام مبدا", "Forward With Attribution"),
        ("forward_anonymous", "فوروارد بدون نام مبدا", "Anonymous Forward"),
        ("pin_messages", "سنجاق کردن پیام در چت", "Pinned Messages"),
        ("multi_pin", "سنجاق چند پیام همزمان", "Multiple Pinned Messages"),
        ("silent_messages", "ارسال پیام بی‌صدا", "Silent Messages"),
        ("scheduled_messages", "ارسال زمان‌بندی‌شده پیام", "Scheduled Messages"),
        ("message_reactions", "واکنش ایموجی به پیام", "Emoji Reactions"),
        ("custom_reactions", "واکنش‌های چندگانه", "Multi Reactions"),
        ("message_search", "جستجوی لحظه‌ای در چت", "In-Chat Search"),
        ("global_search", "جستجوی سراسری پیام و کاربر", "Global Search"),
        ("read_receipts", "تیک خوانده‌شدن دوگانه", "Double Check Read Receipts"),
        ("typing_indicator", "نشانگر در حال تایپ", "Typing Indicator"),
        ("draft_sync", "ذخیره پیش‌نویس پیام", "Message Drafts"),
        ("copy_message", "کپی سریع متن پیام", "Quick Copy Text"),
        ("copy_otp_button", "دکمه کپی کد تایید در پیام", "One-Tap Verification Code Copy"),
        ("message_links", "لینک مستقیم به پیام", "Direct Message Links"),
        ("saved_messages", "چت پیام‌های ذخیره شده", "Saved Messages Cloud"),
        ("message_views", "شمارنده بازدید کانال", "Channel View Counter"),
        ("mention_users", "منشن با @نام‌کاربری", "@Mentions"),
        ("hashtags", "پشتیبانی از هشتگ #", "Hashtag Support"),
        ("spoiler_text", "متن پنهان (Spoiler)", "Spoiler Text Formatting"),
        ("code_blocks", "قالب‌بندی بلوک کد", "Code Block Formatting"),
        ("markdown_lite", "مارک‌داون سبک در پیام", "Markdown Lite"),
        ("auto_linkify", "تشخیص خودکار لینک", "Auto Link Detection"),
        ("date_separators", "جداکننده هوشمند تاریخ", "Smart Date Separators"),
        ("unread_badge", "نشانگر شمارش پیام خوانده‌نشده", "Unread Counter Badges"),
    ]),
    ("media", "رسانه، ویس و فایل", "Media, Voice & Files", [
        ("photo_upload", "ارسال تصویر با کیفیت", "Photo Sharing"),
        ("photo_lightbox", "نمایش تمام‌صفحه عکس", "Fullscreen Photo Lightbox"),
        ("video_upload", "ارسال و پخش ویدیو", "Video Sharing"),
        ("file_upload", "ارسال فایل تا 25 مگابایت", "File Attachments"),
        ("file_download_card", "کارت دانلود فایل با حجم", "File Download Card"),
        ("voice_recording", "ضبط پیام صوتی داخل مرورگر", "In-Browser Voice Recorder"),
        ("voice_waveform", "نمودار موجی ویس", "Voice Waveform Visualizer"),
        ("voice_playback_speed", "سرعت پخش 1x/1.5x/2x", "Voice Playback Speed"),
        ("audio_upload", "ارسال فایل صوتی", "Audio File Sharing"),
        ("sticker_pack", "استیکرهای اختصاصی زیرا", "Custom Zirra Stickers"),
        ("emoji_picker", "انتخابگر سریع ایموجی", "Emoji Picker"),
        ("caption_media", "کپشن برای عکس و فایل", "Media Captions"),
        ("media_gallery_tab", "تب رسانه در پروفایل چت", "Shared Media Gallery Tab"),
        ("files_tab", "تب فایل‌ها در پروفایل چت", "Shared Files Tab"),
        ("links_tab", "تب لینک‌ها در پروفایل چت", "Shared Links Tab"),
        ("avatar_upload", "آپلود عکس پروفایل", "Profile Avatar Upload"),
        ("avatar_initials", "آواتار رنگی با حروف اول", "Color Initials Avatar"),
        ("auto_download_toggle", "کنترل دانلود خودکار رسانه", "Auto-Download Control"),
        ("safe_mime_filter", "فیلتر امنیتی پسوند فایل", "Safe MIME Upload Filter"),
        ("drag_drop_upload", "آپلود با کشیدن و رها کردن", "Drag & Drop Upload"),
        ("paste_image_send", "ارسال عکس با Paste", "Clipboard Image Paste"),
        ("image_thumbnails", "پیش‌نمایش بهینه تصویر", "Optimized Thumbnails"),
        ("webp_icons", "آیکون‌های سبک WebP", "WebP Asset Optimization"),
        ("svg_stickers", "استیکرهای برداری SVG", "Scalable SVG Stickers"),
        ("voice_timer", "تایمر لحظه‌ای ضبط ویس", "Live Recording Timer"),
    ]),
    ("security", "امنیت، حریم خصوصی و احراز هویت", "Security & Privacy", [
        ("sms_ir_otp", "ورود و ثبت‌نام با sms.ir", "sms.ir OTP Auth"),
        ("otp_rate_limit", "محدودیت تلاش کد تایید", "OTP Attempt Throttling"),
        ("otp_hash_storage", "ذخیره هش‌شده کد OTP", "Hashed OTP Storage"),
        ("two_fa_password", "تایید دومرحله‌ای (2FA)", "Two-Step Verification"),
        ("two_fa_hint", "راهنمای رمز دومرحله‌ای", "2FA Password Hint"),
        ("jwt_session_auth", "احراز هویت JWT با شناسه نشست", "Session-Backed JWT"),
        ("active_sessions", "مدیریت نشست‌های فعال", "Active Sessions Manager"),
        ("revoke_session", "خروج از راه دور دستگاه‌ها", "Remote Session Revocation"),
        ("secret_chats", "چت محرمانه با ZirraShield", "Secret Encrypted Chats"),
        ("shield_envelope", "پاکت رمزنگاری AES+HMAC", "AEAD Envelope Sealing"),
        ("privacy_phone", "تنظیم نمایش شماره موبایل", "Phone Visibility Privacy"),
        ("privacy_last_seen", "تنظیم نمایش آخرین بازدید", "Last Seen Privacy"),
        ("privacy_calls", "تنظیم مجوز تماس ورودی", "Incoming Calls Privacy"),
        ("privacy_forwards", "تنظیم مجوز فوروارد پیام", "Forward Attribution Privacy"),
        ("privacy_stories", "تنظیم نمایش استوری", "Stories Visibility Privacy"),
        ("block_users", "مسدودسازی کاربر", "Block / Unblock Users"),
        ("report_content", "گزارش تخلف و اسپم", "Abuse & Spam Reporting"),
        ("rbac_admin", "کنترل دسترسی نقش‌محور (RBAC)", "Role-Based Access Control"),
        ("hidden_admin_routes", "مخفی‌سازی پنل مدیریت از کاربران", "Hidden Admin Entry"),
        ("audit_logging", "ثبت لاگ امنیتی تغییرات", "Security Audit Logs"),
        ("ip_rate_limiting", "محدودیت نرخ درخواست IP", "IP Rate Limiting"),
        ("security_headers", "هدرهای امنیتی HTTP/HSTS", "HTTP Security Headers"),
        ("cloudflare_real_ip", "پشتیبانی کلودفلر و Real-IP", "Cloudflare Real-IP Restore"),
        ("secret_setting_enc", "رمزنگاری کلیدهای API در دیتابیس", "Encrypted Secret Settings"),
        ("xss_sanitization", "پاکسازی ورودی در برابر XSS", "Input Sanitization"),
        ("path_traversal_guard", "محافظت در برابر Path Traversal", "Safe Upload Path Guard"),
        ("pbkdf2_hashing", "هش رمز با PBKDF2-SHA256", "PBKDF2-SHA256 Hashing"),
        ("constant_time_cmp", "مقایسه امن زمان‌ثابت", "Constant-Time Digest Compare"),
        ("no_exposed_ports", "استقرار بدون پورت باز پشت Nginx", "Reverse-Proxy Only Deploy"),
        ("env_secret_isolation", "جداسازی کامل سکرت‌ها در .env", "Environment Secret Isolation"),
    ]),
    ("groups_channels", "گروه‌ها، کانال‌ها و پوشه‌ها", "Groups, Channels & Folders", [
        ("create_group", "ساخت گروه جدید", "Create Groups"),
        ("create_channel", "ساخت کانال جدید", "Create Channels"),
        ("public_usernames", "نام کاربری یکتا برای گروه و کانال", "Public @Usernames"),
        ("invite_links", "لینک دعوت اختصاصی", "Invite Links"),
        ("group_roles", "نقش مالک، مدیر و عضو", "Member Roles"),
        ("slow_mode", "حالت آهسته (Slow Mode)", "Slow Mode Control"),
        ("verified_badge", "تیک تایید رسمی", "Verified Checkmark Badge"),
        ("chat_folders", "دسته‌بندی چت‌ها با پوشه", "Chat Folders Tabs"),
        ("pin_chat", "پین کردن چت در بالای لیست", "Pin Chats to Top"),
        ("mute_chat", "بی‌صدا کردن اعلان چت", "Mute Notifications"),
        ("archive_chat", "بایگانی کردن چت", "Archive Chats"),
        ("member_count", "نمایش تعداد اعضا و آنلاین‌ها", "Member & Online Counters"),
        ("group_polls", "نظرسنجی داخل گروه و کانال", "Group & Channel Polls"),
        ("anonymous_poll", "نظرسنجی ناشناس", "Anonymous Polls"),
        ("multiple_choice_poll", "نظرسنجی چندگزینه‌ای", "Multiple-Choice Polls"),
        ("poll_live_bars", "نوار درصد زنده نظرسنجی", "Live Poll Progress Bars"),
        ("join_public_channel", "عضویت در کانال‌های عمومی", "Join Public Channels"),
        ("leave_chat", "خروج از گروه و کانال", "Leave Group / Channel"),
        ("channel_broadcast", "انتشار اطلاعیه در کانال", "Channel Broadcasts"),
        ("group_description", "توضیحات و قوانین گروه", "Group Description & Rules"),
        ("member_directory", "لیست اعضای گروه", "Group Members Directory"),
        ("numeric_chat_id", "شناسه عددی اختصاصی چت", "Numeric Chat IDs"),
        ("group_voice_banner", "بنر ویس‌کال فعال بالای گروه", "Active Voice Chat Banner"),
        ("admin_chat_moderation", "مدیریت گروه و کانال توسط مدیر کل", "Global Admin Moderation"),
        ("private_groups", "گروه‌های خصوصی", "Private Groups"),
    ]),
    ("bots_api", "ربات‌ساز و Bot API", "BotFather & Bot API", [
        ("bot_creator", "ساخت ربات جدید مثل BotFather", "In-App Bot Creator"),
        ("bot_token_gen", "تولید توکن امن ربات", "Secure Bot Token Generation"),
        ("bot_token_revoke", "لغو و بازتولید توکن ربات", "Token Revocation & Rotate"),
        ("bot_get_me", "متد getMe", "Bot API: getMe"),
        ("bot_send_message", "متد sendMessage", "Bot API: sendMessage"),
        ("bot_send_poll", "متد sendPoll", "Bot API: sendPoll"),
        ("bot_send_photo", "متد sendPhoto", "Bot API: sendPhoto"),
        ("bot_get_updates", "متد getUpdates", "Bot API: getUpdates"),
        ("bot_set_webhook", "متد setWebhook", "Bot API: setWebhook"),
        ("bot_delete_webhook", "متد deleteWebhook", "Bot API: deleteWebhook"),
        ("bot_set_commands", "متد setMyCommands", "Bot API: setMyCommands"),
        ("bot_get_chat", "متد getChat", "Bot API: getChat"),
        ("bot_webhook_hmac", "امضای HMAC-SHA256 روی وبهوک", "Signed Webhook Delivery"),
        ("bot_docs_page", "مستندات تعاملی Bot API", "Interactive Bot API Docs"),
        ("bot_api_tester", "تستر زنده درخواست‌های ربات", "Live Bot API Tester"),
        ("bot_inline_flag", "پشتیبانی از حالت Inline", "Inline Mode Flag"),
        ("bot_command_menu", "منوی دستورهای ربات", "Bot Command Palette"),
        ("bot_auto_chat", "ساخت خودکار چت با ربات", "Auto Bot DM Thread"),
        ("bot_badge", "برچسب ربات روی حساب", "Bot Identity Badge"),
        ("bot_updates_counter", "آمار آپدیت‌های ربات", "Bot Updates Telemetry"),
        ("bot_description", "توضیحات پروفایل ربات", "Bot Bio & Description"),
        ("bot_active_toggle", "فعال/غیرفعال‌سازی ربات", "Enable / Disable Bot"),
        ("bot_owner_only", "دسترسی انحصاری سازنده به توکن", "Owner-Only Token Access"),
        ("bot_admin_oversight", "نظارت مدیر کل روی ربات‌ها", "Admin Bot Oversight"),
        ("bot_protocol_header", "هدر پروتکل ZirraBot-v1", "ZirraBot-v1 Headers"),
    ]),
    ("calls", "تماس صوتی، تصویری و WebRTC", "Voice & Video Calls", [
        ("voice_call_1to1", "تماس صوتی دونفره", "1-to-1 Voice Calls"),
        ("video_call_1to1", "تماس تصویری دونفره", "1-to-1 Video Calls"),
        ("group_voice_call", "ویس‌کال گروهی", "Group Voice Chat"),
        ("webrtc_signaling", "سیگنالینگ WebRTC بلادرنگ", "WebRTC SDP/ICE Signaling"),
        ("call_mute_toggle", "قطع و وصل میکروفون", "Mute / Unmute Mic"),
        ("call_camera_toggle", "روشن و خاموش کردن دوربین", "Camera On / Off"),
        ("call_timer", "تایمر زنده مدت تماس", "Live Call Duration Timer"),
        ("call_history_log", "تاریخچه تماس‌ها", "Call History Logs"),
        ("incoming_call_ui", "پنجره تماس ورودی", "Incoming Call Overlay"),
        ("call_status_track", "ثبت وضعیت تماس (پاسخ/بی‌پاسخ)", "Call Status Tracking"),
        ("call_room_token", "توکن اختصاصی اتاق تماس", "Secure Room Token"),
        ("call_local_preview", "پیش‌نمایش دوربین محلی", "Local Video Preview"),
        ("call_audio_pulse", "انیمیشن موج صوتی حین تماس", "Active Speaker Pulse"),
        ("call_hangup_sync", "قطع همزمان تماس دوطرفه", "Synced Hangup Event"),
        ("dtls_srtp_meta", "نمایش وضعیت رمزنگاری DTLS-SRTP", "Encryption Status Badge"),
    ]),
    ("stories", "استوری و شبکه اجتماعی", "Stories & Social", [
        ("stories_bar", "نوار افقی استوری‌ها", "Horizontal Stories Strip"),
        ("story_rings", "حلقه گرادیانت استوری دیده‌نشده", "Unread Gradient Rings"),
        ("create_text_story", "ساخت استوری متنی با پس‌زمینه", "Text Story Creator"),
        ("create_image_story", "ساخت استوری تصویری", "Image Story Creator"),
        ("story_viewer_modal", "نمایشگر تمام‌صفحه استوری", "Fullscreen Story Viewer"),
        ("story_progress_bar", "نوار پیشرفت خودکار استوری", "Auto-Advance Progress Bar"),
        ("story_view_counter", "شمارنده بازدید استوری", "Story Views Counter"),
        ("story_reactions", "واکنش سریع به استوری", "Story Reactions"),
        ("story_expiry_24h", "انقضای خودکار 24 ساعته", "24h Auto Expiry"),
        ("story_delete", "حذف استوری شخصی", "Delete Own Story"),
        ("profile_navigation", "صفحه اختصاصی پروفایل با دکمه برگشت", "Dedicated Profile + Back"),
        ("numeric_id_copy", "کپی سریع آیدی عددی کاربر", "Copy Numeric ID"),
        ("username_search", "جستجو با نام کاربری", "Username Lookup"),
        ("contact_alias", "افزودن مخاطب با نام دلخواه", "Custom Contact Aliases"),
        ("online_presence", "وضعیت آنلاین/آخرین بازدید", "Online Presence Indicator"),
    ]),
    ("admin_ads", "پنل مدیریت کل و تبلیغات", "Admin & Sponsored Ads", [
        ("admin_phone_install", "تعیین شماره مدیر در نصب‌کننده", "Installer Admin Phone"),
        ("admin_dashboard_kpi", "داشبورد آمار لحظه‌ای", "Real-Time Admin KPIs"),
        ("admin_user_mgmt", "مدیریت کامل کاربران", "User Management Console"),
        ("admin_ban_unban", "مسدود و رفع مسدودیت کاربر", "Ban / Unban Users"),
        ("admin_verify_user", "اعطای تیک تایید به کاربر", "Verify Users"),
        ("admin_role_assign", "تغییر نقش کاربر و مدیر", "Role Assignment"),
        ("admin_reports_queue", "صف بررسی گزارش‌ها", "Reports Moderation Queue"),
        ("admin_groups_mgmt", "مدیریت گروه‌ها و کانال‌ها", "Groups & Channels Control"),
        ("admin_bots_mgmt", "مدیریت ربات‌های سیستم", "Bots Management"),
        ("ads_create", "ساخت تبلیغ اسپانسری", "Create Sponsored Ads"),
        ("ads_edit_toggle", "فعال/غیرفعال کردن تبلیغ", "Toggle Sponsored Ads"),
        ("ads_impressions", "شمارش نمایش تبلیغ", "Ad Impression Tracking"),
        ("ads_clicks", "شمارش کلیک تبلیغ", "Ad Click Tracking"),
        ("ads_chat_slot", "نمایش ظریف تبلیغ در لیست چت", "Native Sponsored Slot"),
        ("admin_sms_config", "تنظیم کلید و قالب sms.ir", "sms.ir Dynamic Config"),
        ("admin_demo_otp_toggle", "کلید حالت OTP نمایشی", "Demo OTP Mode Toggle"),
        ("admin_feature_flags", "کلیدهای کنترل قابلیت‌های زیرا", "Feature Flags Control"),
        ("admin_audit_viewer", "مشاهده‌گر لاگ‌های امنیتی", "Audit Log Viewer"),
        ("admin_broadcast", "ارسال اعلان سیستمی همگانی", "System Broadcast"),
        ("admin_protocol_panel", "نمایش وضعیت پروتکل‌ها", "Protocols Telemetry"),
    ]),
    ("protocols_infra", "پروتکل‌ها، دیتابیس و استقرار", "Protocols & Infrastructure", [
        ("proto_zirra_rest", "پروتکل ZirraREST v1", "ZirraREST v1"),
        ("proto_zirra_ws", "پروتکل ZirraWS v1 (WebSocket)", "ZirraWS v1"),
        ("proto_zirra_sse", "پروتکل ZirraSSE v1 (EventStream)", "ZirraSSE v1"),
        ("proto_zirra_rtc", "پروتکل ZirraRTC v1 (WebRTC)", "ZirraRTC v1"),
        ("proto_zirra_bot", "پروتکل ZirraBot v1", "ZirraBot v1"),
        ("proto_zirra_shield", "پروتکل ZirraShield v1", "ZirraShield v1"),
        ("node_realtime_gateway", "گیت‌وی بلادرنگ Node.js", "Node.js Realtime Gateway"),
        ("python_fastapi_core", "هسته بک‌اند Python FastAPI", "Python FastAPI Core"),
        ("nextjs_app_router", "فرانت‌اند Next.js App Router", "Next.js Frontend"),
        ("postgres_prod", "پشتیبانی PostgreSQL در تولید", "PostgreSQL Ready"),
        ("sqlite_wal_dev", "حالت سریع SQLite WAL برای پیش‌نمایش", "SQLite WAL Fallback"),
        ("nginx_reverse_proxy", "کانفیگ Nginx بدون پورت باز", "Nginx Reverse Proxy"),
        ("cloudflare_ssl_ready", "سازگار با Cloudflare SSL", "Cloudflare SSL Full/Strict"),
        ("one_cmd_install", "نصب‌کننده تک‌دستور install.sh", "One-Command Installer"),
        ("one_cmd_update", "آپدیت‌کننده تک‌دستور update.sh", "One-Command Updater"),
        ("docker_compose_stack", "استقرار کانتینری Docker Compose", "Docker Compose Stack"),
        ("health_endpoints", "مسیر بررسی سلامت /health", "Healthcheck Endpoints"),
        ("ws_auto_reconnect", "اتصال مجدد هوشمند WebSocket", "Auto-Reconnecting WS"),
        ("cors_config", "مدیریت امن CORS", "Configurable CORS"),
        ("systemd_units", "سرویس‌های Systemd اختیاری", "Systemd Service Support"),
    ]),
    ("ui_ux", "رابط کاربری، انیمیشن و بومی‌سازی", "UI/UX & Localization", [
        ("rtl_persian", "پشتیبانی کامل راست‌به‌چپ فارسی", "Full RTL Persian Layout"),
        ("bilingual_fa_en", "دوزبانه فارسی و انگلیسی", "Persian & English Switch"),
        ("vazirmatn_font", "فونت زیبای Vazirmatn", "Vazirmatn Typography"),
        ("light_dark_theme", "تم روشن و تاریک", "Light & Dark Theme"),
        ("accent_themes", "انتخاب رنگ تاکیدی پوسته", "Custom Accent Colors"),
        ("animated_bottom_nav", "منوی باتوم‌بار انیمیشنی", "Animated Bottom Bar"),
        ("doodle_wallpaper", "پس‌زمینه چت اختصاصی زیرا", "Custom Doodle Wallpaper"),
        ("desktop_2pane", "چیدمان دسکتاپ دو/سه‌ستونه", "Responsive Split Layout"),
        ("mobile_app_feel", "تجربه روان اپلیکیشن موبایل", "Mobile-First App Shell"),
        ("custom_zirra_brand", "لوگو و برندینگ اختصاصی زیرا چت", "Original Zirra Branding"),
        ("pwa_manifest", "مانیفست نصب PWA", "PWA Installable Manifest"),
        ("png_svg_webp_icons", "مجموعه آیکون PNG / SVG / WebP", "PNG / SVG / WebP Icons"),
        ("smooth_micro_anim", "میکروانیمیشن‌های نرم", "Smooth Micro-Animations"),
        ("toast_notifications", "اعلان‌های Toast ظریف", "In-App Toast Alerts"),
        ("skeleton_loaders", "اسکلتون لودینگ نرم", "Skeleton Loading States"),
        ("keyboard_shortcuts", "کلید Enter/Shift+Enter ارسال", "Keyboard Send Shortcuts"),
        ("responsive_modals", "مودال‌های واکنش‌گرا", "Responsive Modals"),
        ("accessibility_labels", "برچسب‌های دسترسی‌پذیری", "Accessible Controls"),
        ("avatar_online_dot", "نشانگر سبز آنلاین روی آواتار", "Online Status Dot"),
        ("glass_header_bar", "هدر شیشه‌ای مدرن", "Glassmorphism Header"),
        ("floating_compose_btn", "دکمه شناور گفتگوی جدید", "Floating Compose Button"),
        ("chat_bubble_tails", "حباب پیام با استایل تلگرامی", "Modern Chat Bubble Design"),
        ("profile_back_button", "دکمه برگشت در صفحه پروفایل", "Explicit Profile Back Btn"),
        ("zero_layout_shift", "طراحی پایدار بدون پرش چیدمان", "Stable Fluid Layout"),
        ("persian_numerals_opt", "فرمت تاریخ و ساعت فارسی", "Persian Time Formatting"),
        ("empty_state_cards", "صفحات خالی با راهنما", "Helpful Empty States"),
        ("copy_feedback", "بازخورد فوری کپی متن و کد", "Instant Copy Feedback"),
        ("scroll_to_bottom", "اسکرول سریع به آخرین پیام", "Scroll-to-Bottom Button"),
        ("custom_scrollbars", "اسکرول‌بار باریک و زیبا", "Slim Custom Scrollbars"),
        ("qr_profile_share", "اشتراک‌گذاری لینک پروفایل", "Profile Share Link"),
        ("settings_categories", "تنظیمات دسته‌بندی‌شده", "Organized Settings Drawer"),
        ("bot_studio_ui", "استودیو بصری مدیریت ربات", "Visual Bot Studio UI"),
        ("admin_sidebar_ui", "پنل مدیریت با ناوبری تمیز", "Clean Admin Dashboard UI"),
        ("feature_stats_counter", "شمارنده دقیق قابلیت‌های فعال", "Active Capabilities Counter"),
        ("high_contrast_read", "کنتراست بالای خوانایی پیام", "High Readability Contrast"),
        ("touch_friendly_targets", "دکمه‌های مناسب لمس موبایل", "Touch-Friendly Controls"),
        ("adaptive_bubble_width", "عرض هوشمند حباب پیام", "Adaptive Bubble Width"),
        ("inline_action_buttons", "دکمه‌های اکشن داخل پیام", "Inline Message Actions"),
        ("smooth_tab_indicator", "انیمیشن جابجایی تب‌ها", "Animated Tab Indicator"),
        ("clean_error_states", "پیام خطای واضح و دوستانه", "Friendly Error States"),
        ("media_badge_preview", "پیش‌نمایش نشان نوع فایل در لیست", "Media Type Preview Badges"),
        ("unread_pill_green", "بج سبز تعداد پیام جدید", "Green Unread Count Pill"),
        ("brand_splash_login", "صفحه ورود برندینگ‌شده زیبا", "Branded Login Experience"),
        ("multi_device_sync", "همگام‌سازی لحظه‌ای بین دستگاه‌ها", "Multi-Device Real-Time Sync"),
        ("reply_preview_jump", "نمایش پیش‌نمایش پیام ریپلای شده", "Reply Quote Preview"),
        ("message_info_drawer", "کشوی جزئیات و اطلاعات گفتگو", "Chat Info Side Drawer"),
        ("invite_link_copy", "کپی سریع لینک دعوت گروه و کانال", "One-Tap Invite Link Copy"),
        ("smooth_voice_seek", "کنترل پیشرفت پخش پیام صوتی", "Interactive Voice Progress"),
    ]),
    ("v3_advanced", "قابلیت‌های پیشرفته و تخصصی نسل جدید", "Next-Gen Specialized Features (v3)", [
        ("mono_light_theme", "پوسته مینیمال سفید خالص", "Pure White Monochrome Theme"),
        ("mono_dark_amoled", "پوسته مشکی مطلق AMOLED", "True Black AMOLED Theme"),
        ("segmented_otp_input", "ورودی کد تایید ۵ خانه‌ای هوشمند", "Segmented 5-Digit OTP Input"),
        ("otp_auto_paste", "تشخیص و جایگذاری خودکار کد پیامکی", "OTP Auto-Paste & Submit"),
        ("anti_enumeration", "محافظت ضد شناسایی وجود حساب", "Anti-Enumeration Auth Guard"),
        ("otp_cooldown_guard", "محدودیت فاصله زمانی ارسال مجدد کد", "OTP Resend Cooldown Guard"),
        ("otp_hourly_cap", "سقف ساعتی درخواست کد تایید", "Hourly OTP Rate Cap"),
        ("magic_bytes_upload", "اعتبارسنجی هدر واقعی فایل‌های آپلودی", "Magic-Bytes Upload Validator"),
        ("bidi_char_strip", "حذف کاراکترهای مخرب تغییر جهت متن", "Bidi Control Char Stripping"),
        ("audit_hash_chain", "زنجیره هش SHA-256 روی لاگ امنیتی", "Tamper-Evident Audit Chain"),
        ("stealth_404_guard", "پاسخ ۴۰۴ یکسان برای مسیرهای محافظت‌شده", "Stealth 404 Route Guard"),
        ("strict_csp_header", "سیاست امنیتی محتوا (CSP)", "Strict Content-Security-Policy"),
        ("coop_header", "ایزوله‌سازی مبدأ مرورگر (COOP)", "Cross-Origin-Opener-Policy"),
        ("hsts_preload", "اجبار HTTPS با HSTS Preload", "HSTS Preload Ready"),
        ("perm_policy_lock", "محدودسازی دسترسی‌های حساس مرورگر", "Hardened Permissions-Policy"),
        ("no_domain_leak", "حذف اطلاعات حساس از خروجی عمومی", "Zero Public Metadata Leak"),
        ("pbkdf2_150k", "هش رمز با ۱۵۰ هزار دور PBKDF2", "150k-Round PBKDF2-SHA256"),
        ("timing_safe_admin", "مقایسه زمان‌ثابت شناسه دسترسی ویژه", "Constant-Time Privilege Check"),
        ("smsir_v1_verify", "اتصال استاندارد sms.ir Verify v1", "sms.ir v1 Verify Integration"),
        ("smsir_param_custom", "نام پارامتر قابل تنظیم قالب پیامک", "Configurable Template Param"),
        ("smsir_credit_api", "استعلام زنده اعتبار پیامک sms.ir", "Live sms.ir Credit Check"),
        ("smsir_lines_api", "دریافت لیست خطوط فعال sms.ir", "Active Sender Lines Lookup"),
        ("smsir_delivery_rpt", "گزارش تحویل پیامک (Delivery State)", "SMS Delivery Report Lookup"),
        ("smsir_error_map", "نگاشت ۲۲ کد وضعیت رسمی sms.ir", "22 Official Status Code Map"),
        ("smsir_key_redaction", "حذف کامل کلید API از خطاها و لاگ", "Strict API Key Redaction"),
        ("smsir_25char_guard", "کنترل طول مجاز پارامتر (۲۵ کاراکتر)", "Parameter Length Pre-Check"),
        ("smsir_http429_map", "مدیریت هوشمند محدودیت نرخ sms.ir", "SMS HTTP 429 Handling"),
        ("smsir_timeout_guard", "کنترل تایم‌اوت شبکه پیامک", "SMS Request Timeout Guard"),
        ("i18n_persian_fa", "زبان فارسی کامل (RTL)", "Full Persian Localization"),
        ("i18n_english_en", "زبان انگلیسی کامل (LTR)", "Full English Localization"),
        ("i18n_arabic_ar", "زبان عربی کامل (RTL)", "Full Arabic Localization"),
        ("i18n_turkish_tr", "زبان ترکی استانبولی کامل (LTR)", "Full Turkish Localization"),
        ("i18n_russian_ru", "زبان روسی کامل (LTR)", "Full Russian Localization"),
        ("auto_rtl_ltr", "تغییر خودکار جهت صفحه بر اساس زبان", "Automatic RTL/LTR Switching"),
        ("lang_switch_auth", "انتخاب زبان مستقیم در صفحه ورود", "Login Screen Language Picker"),
        ("lang_persist_db", "ذخیره زبان انتخابی در حساب کاربری", "Cloud-Synced Language Pref"),
        ("theme_switch_auth", "تغییر تم سفید/سیاه در صفحه ورود", "Login B&W Theme Toggle"),
        ("disappearing_1h", "حذف خودکار پیام بعد از ۱ ساعت", "1-Hour Auto-Delete Timer"),
        ("disappearing_24h", "حذف خودکار پیام بعد از ۲۴ ساعت", "24-Hour Auto-Delete Timer"),
        ("disappearing_7d", "حذف خودکار پیام بعد از ۷ روز", "7-Day Auto-Delete Timer"),
        ("disappearing_custom", "تنظیم تایمر پیام محوشونده هر چت", "Per-Chat Auto-Delete Control"),
        ("scheduled_send_api", "زمان‌بندی ارسال پیام در آینده", "Scheduled Message Support"),
        ("global_msg_search", "جستجوی سراسری میان تمام گفتگوها", "Global Cross-Chat Search"),
        ("custom_folders_crud", "ساخت و حذف پوشه‌های دلخواه چت", "Custom Chat Folders CRUD"),
        ("app_passcode_lock", "قفل فوری برنامه با رمز ۴ رقمی", "In-App 4-Digit Passcode Lock"),
        ("passcode_blur_bg", "محو کردن محتوا هنگام قفل برنامه", "Blurred Privacy Lock Screen"),
        ("safe_md_bold", "فرمت بولد ایمن (**متن**) بدون XSS", "Safe Bold Formatting Parser"),
        ("safe_md_italic", "فرمت ایتالیک ایمن (_متن_)", "Safe Italic Formatting"),
        ("safe_md_code", "فرمت کد داخل‌خطی (`کد`)", "Safe Inline Code Parser"),
        ("safe_md_spoiler", "متن مخفی تعاملی (||اسپویلر||)", "Interactive Spoiler Reveal"),
        ("safe_md_link", "تشخیص ایمن لینک‌های وب", "Safe Auto-Link Renderer"),
        ("forward_picker_ui", "پنجره انتخاب چت برای فوروارد پیام", "Forward Target Picker Modal"),
        ("save_to_cloud_1tap", "ذخیره فوری پیام در پیام‌های ذخیره شده", "One-Tap Save to Cloud"),
        ("copy_msg_quick", "کپی سریع متن هر پیام", "Quick Message Text Copy"),
        ("qr_profile_card", "کارت QR برداری اشتراک پروفایل", "Vector SVG QR Profile Card"),
        ("qr_invite_group", "کد QR لینک دعوت گروه و کانال", "Group/Channel QR Share"),
        ("auth_qr_tab", "ورود مدرن با تب QR در صفحه لاگین", "Modern QR Login View Tab"),
        ("mono_border_tokens", "توکن‌های طراحی خاکستری خنثی و کنتراست بالا", "High-Contrast Mono Tokens"),
        ("sharp_glass_cards", "کارت‌های شیشه‌ای ظریف تک‌رنگ", "Minimal Glass Surface System"),
        ("zero_ext_fonts", "فونت محلی سریع بدون درخواست خارجی", "Zero-CDN Local Typography"),
        ("voice_speed_15x", "پخش ویس با سرعت ۱.۵ برابر", "1.5x Voice Playback Speed"),
        ("voice_speed_2x", "پخش ویس با سرعت ۲ برابر", "2x Voice Playback Speed"),
        ("voice_wave_anim", "پخش زنده انیمیشن موج ویس", "Animated Waveform Playback"),
        ("file_size_human", "نمایش خوانای حجم فایل‌ها", "Human-Readable File Sizes"),
        ("image_safe_preview", "پیش‌نمایش امن تصاویر با بررسی هدر", "Validated Image Previews"),
        ("channel_views_fmt", "قالب‌بندی عددی بازدید کانال", "Localized Channel Views"),
        ("unread_tab_counter", "شمارنده مجموع پیام‌های جدید در باتوم‌بار", "Bottom Bar Unread Badge"),
        ("multi_tab_sync", "به‌روزرسانی همزمان بین تب‌های مرورگر", "Cross-Tab Realtime Sync"),
        ("sse_keepalive", "پینگ زنده SSE پشت کلودفلر", "Cloudflare-Safe SSE Heartbeat"),
        ("ws_exponential_retry", "اتصال مجدد هوشمند WebSocket", "Resilient WS Reconnection"),
        ("compact_message_pad", "فاصله‌گذاری بهینه شبیه آخرین نسخه تلگرام", "Refined Bubble Density"),
        ("keyboard_esc_close", "بستن مودال‌ها با کلید Escape", "Keyboard Escape Dismiss"),
        ("keyboard_ctrl_k", "جستجوی سریع سراسری با Ctrl+K", "Ctrl+K Quick Search"),
        ("auto_focus_otp", "فوکوس خودکار روی خانه‌های کد تایید", "Auto-Focus OTP Cells"),
        ("backspace_otp_nav", "برگشت نرم با Backspace در کد تایید", "Smart OTP Backspace Nav"),
        ("shake_on_invalid", "انیمیشن لرزش ملایم هنگام خطای کد", "Subtle Invalid Input Shake"),
        ("copy_id_toast", "بازخورد فوری کپی شناسه عددی", "Instant ID Copy Feedback"),
        ("privacy_hide_phone", "مخفی‌سازی شماره از کاربران غیرمخاطب", "Strict Phone Privacy Mask"),
        ("privacy_hide_seen", "مخفی‌سازی زمان آخرین بازدید", "Strict Last-Seen Mask"),
        ("secret_shield_tag", "برچسب تایید رمزنگاری روی پیام محرمانه", "Encrypted Envelope Indicator"),
        ("msg_edit_timestamp", "نمایش نشان ویرایش روی پیام", "Edited Message Indicator"),
        ("silent_send_flag", "پرچم ارسال پیام بی‌صدا", "Silent Delivery Flag"),
        ("channel_readonly_ui", "نمایش هوشمند نوار فقط‌خواندنی در کانال", "Read-Only Channel Composer"),
        ("group_member_roles", "تمایز نقش مالک و مدیر گروه", "Owner/Admin Role Badges"),
        ("story_grad_picker", "پنج پس‌زمینه گرادیانت برای استوری", "Story Gradient Presets"),
        ("story_react_bar", "نوار واکنش سریع داخل نمایشگر استوری", "In-Story Quick Reactions"),
        ("story_auto_view", "ثبت خودکار بازدید پس از باز کردن استوری", "Auto Story View Tracking"),
        ("bot_token_masking", "ماسک‌کردن توکن ربات در لیست عمومی", "Masked Bot Token Display"),
        ("bot_hmac_header", "هدر امضای HMAC روی درخواست‌های ربات", "HMAC Bot Webhook Header"),
        ("bot_live_sandbox", "محیط تست تعاملی متدهای Bot API", "Interactive Bot API Sandbox"),
        ("bot_curl_export", "خروجی آماده cURL برای توسعه‌دهندگان", "Copyable cURL Generator"),
        ("ad_click_telemetry", "ثبت دقیق آمار کلیک تبلیغات", "Ad Click Telemetry"),
        ("ad_view_telemetry", "ثبت دقیق آمار نمایش تبلیغات", "Ad Impression Telemetry"),
        ("ad_native_card", "طراحی هماهنگ و غیرمزاحم تبلیغ اسپانسری", "Non-Intrusive Sponsored Card"),
        ("call_mute_track", "قطع/وصل واقعی ترک صوتی WebRTC", "Real Audio Track Mute"),
        ("call_video_track", "قطع/وصل واقعی ترک تصویری WebRTC", "Real Video Track Toggle"),
        ("call_dtls_badge", "نشان رمزنگاری DTLS-SRTP روی تماس", "Call Encryption Indicator"),
        ("call_history_dir", "نمایش جهت تماس ورودی/خروجی", "Call Direction Indicators"),
        ("pwa_offline_ready", "پشتیبانی نصب به عنوان اپلیکیشن (PWA)", "Installable PWA Experience"),
        ("touch_tap_highlight", "بهینه‌سازی واکنش لمسی در موبایل", "Mobile Touch Optimization"),
    ]),
    ("v4_pro", "امکانات ویژه نسخه جدید (تیک آبی و ابزارهای حرفه‌ای)", "Pro Enhancements & Verified Badges (v4)", [
        ("verified_blue_tick", "تیک آبی تایید هویت حساب و کانال", "Verified Blue Tick Badge"),
        ("verified_tier_official", "نشان رسمی ویژه حساب‌های تاییدشده", "Official Verification Tier"),
        ("verified_channel_toggle", "تایید تیک آبی مستقیم برای کانال‌ها و گروه‌ها", "Channel/Group Verify Toggle"),
        ("unread_filter_chip", "فیلتر سریع گفتگوهای خوانده‌نشده", "Unread Chats Filter Chip"),
        ("mark_all_read_btn", "دکمه خواندن یکجای تمام پیام‌ها", "Mark All Chats as Read"),
        ("chat_export_json", "خروجی امن تاریخچه گفتگو (JSON)", "Safe Chat History Export"),
        ("auto_draft_persist", "ذخیره خودکار پیش‌نویس هر گفتگو", "Per-Chat Draft Persistence"),
        ("rich_format_toolbar", "نوار ابزار سریع قالب‌بندی متن (B / I / Code)", "Quick Formatting Toolbar"),
        ("scroll_to_bottom_fab", "دکمه شناور پرش به آخرین پیام", "Scroll-to-Bottom FAB"),
        ("char_word_counter", "شمارنده کاراکتر و کلمه پیام‌های طولانی", "Live Character/Word Counter"),
        ("quick_emoji_react_bar", "نوار واکنش سریع اموجی روی پیام", "Quick Emoji Reaction Bar"),
        ("disappear_countdown_pill", "نشان زمان باقی‌مانده پیام خودحذف‌شونده", "Disappearing Timer Pill"),
        ("copy_check_animation", "انیمیشن تایید کپی متن و کد تایید", "Animated Copy Confirmation"),
        ("mute_toggle_header", "بی‌صدا/باصدا کردن سریع گفتگو از هدر", "One-Tap Header Mute Toggle"),
        ("pin_toggle_header", "سنجاق‌کردن سریع گفتگو از هدر", "One-Tap Header Pin Toggle"),
        ("toast_feedback_system", "سیستم اعلان‌های شناور مونوکروم", "Monochrome Toast System"),
        ("request_id_tracing", "کد پیگیری امن X-Request-ID روی درخواست‌ها", "Secure X-Request-ID Tracing"),
        ("retry_after_countdown", "شمارنده دقیق ارسال مجدد OTP", "Synced Retry-After Countdown"),
        ("auto_db_migrations", "مهاجرت خودکار و بدون‌خطای دیتابیس", "Zero-Downtime DB Migrations"),
        ("cloudflare_origin_tls", "پشتیبانی کامل SSL کلودفلر بدون نیاز به Certbot", "Cloudflare Origin TLS Ready"),
    ]),
    ("v5_reliability", "پایداری سرور و امکانات جدید (v5)", "Reliability & UX Polish (v5)", [
        ("scroll_bottom_fab_v2", "دکمه شناور پرش به آخرین پیام در گفتگو", "Floating Scroll-to-Bottom FAB"),
        ("draft_list_badge", "نشان پیش‌نویس ذخیره شده در لیست گفتگوها", "Saved Draft Badge in Chat List"),
        ("pg_deadlock_free_migrate", "مهاجرت امن و بدون قفل PostgreSQL", "Deadlock-Free PG Migrations"),
        ("ipv4_safe_nginx", "سازگاری کامل Nginx روی سرورهای IPv4", "IPv4-Safe Nginx Binding"),
        ("pg_sequence_autosync", "همگام‌سازی خودکار دنباله ID در PostgreSQL", "Auto PG Sequence Sync"),
        ("iran_only_phone_lock", "قفل ورود فقط برای شماره‌های ایران (+98)", "Iran-Only (+98) Auth Lock"),
        ("telegram_tactile_keypad", "صفحه‌کلید عددی لمسی سبک تلگرام", "Tactile Built-In Auth Keypad"),
        ("contacts_sync_toggle", "گزینه همگام‌سازی مخاطبین در صفحه ورود", "Contacts Sync Login Toggle"),
        ("floating_label_input", "ورودی شماره با برچسب شناور مدرن", "Floating-Label Phone Input"),
        ("sms_fallback_demo_mode", "کد نمایشی هوشمند هنگام اختلال موقت پیامک", "Resilient SMS Demo Fallback"),
        ("standalone_fast_docker", "بیلد فوق‌سریع Standalone کم‌مصرف Docker", "Low-RAM Standalone Build"),
        ("auto_swap_guard", "ایجاد خودکار Swap روی سرورهای کم‌حافظه", "Auto Swap Guard in Deploy"),
        ("jump_pinned_highlight", "پرش سریع و هایلایت پیام سنجاق‌شده", "Jump-to-Pinned Highlight"),
        ("liquid_glass_bottom_nav", "منوی باتوم‌بار شناور شیشه‌ای انیمیشنی", "Floating Liquid-Glass BottomNav"),
        ("news_feed_channel_tab", "تب اختصاصی اخبار و پست‌های کانال‌ها", "Editorial Channel News Feed"),
        ("profile_hero_cards_v2", "پروفایل مدرن با کارت‌های اکشن و گرید پست‌ها", "Modern Profile Hero & Grid"),
        ("settings_color_icon_rows", "تنظیمات دسته‌بندی‌شده با آیکون‌های رنگی", "Grouped Color-Icon Settings"),
        ("floating_chat_header_pill", "هدر و نوار پیام شناور شیشه‌ای داخل گفتگو", "Floating Pill Header & Composer"),
        ("quick_avatar_upload_btn", "تغییر سریع عکس پروفایل با یک کلیک", "One-Tap Profile Photo Upload"),
        ("news_scope_switcher", "فیلتر هوشمند اخبار (برای شما / اضافه‌شده)", "Smart News Scope Switcher"),
    ]),
]

from .seed_v11 import V11_CATEGORIES

FEATURE_CATEGORIES = FEATURE_CATEGORIES + V11_CATEGORIES


def seed_feature_flags(db: Session):
    existing = {row.key for row in db.query(FeatureFlag.key).all()}
    order = db.query(FeatureFlag).count() + 1
    added = 0
    for cat_key, _cat_fa, _cat_en, items in FEATURE_CATEGORIES:
        for key, title_fa, title_en in items:
            if key in existing:
                continue
            db.add(
                FeatureFlag(
                    key=key,
                    category=cat_key,
                    title_fa=title_fa,
                    title_en=title_en,
                    description_fa=f"ماژول {title_fa} در زیرا چت",
                    is_enabled=True,
                    is_core=cat_key in ("messaging", "security", "protocols_infra"),
                    sort_order=order,
                )
            )
            order += 1
            added += 1
    if added > 0:
        db.commit()


def ensure_default_chats_for_user(db: Session, user: User):
    """Give any newly registered user a welcoming set of Zirra Chat conversations."""
    # Saved messages
    has_saved = (
        db.query(ChatMember)
        .join(Chat, Chat.id == ChatMember.chat_id)
        .filter(ChatMember.user_id == user.id, Chat.type == "saved")
        .first()
    )
    if not has_saved:
        saved = Chat(
            type="saved",
            title="پیام‌های ذخیره شده",
            avatar_color="#0284c7",
            owner_id=user.id,
            members_count=1,
            updated_at=utcnow(),
        )
        db.add(saved)
        db.flush()
        db.add(ChatMember(chat_id=saved.id, user_id=user.id, role="owner", is_pinned=True, folder="all"))
        db.add(
            Message(
                chat_id=saved.id,
                sender_id=user.id,
                type="text",
                text="به فضای ابری پیام‌های ذخیره شده زیرا چت خوش آمدید ✨\nاینجا می‌توانید یادداشت‌ها، لینک‌ها و فایل‌های مهم خود را نگه دارید.",
            )
        )

    # Verification Codes official thread
    verifier = db.query(User).filter(User.username == "zirra_codes").first()
    if verifier and verifier.id != user.id:
        existing = (
            db.query(Chat)
            .join(ChatMember, ChatMember.chat_id == Chat.id)
            .filter(Chat.type == "private", ChatMember.user_id == user.id, Chat.title == "Verification Codes")
            .first()
        )
        if not existing:
            vc = Chat(
                type="private",
                title="Verification Codes",
                avatar_color="#0ea5e9",
                is_verified=True,
                owner_id=verifier.id,
                members_count=2,
                updated_at=utcnow(),
            )
            db.add(vc)
            db.flush()
            db.add(ChatMember(chat_id=vc.id, user_id=verifier.id, role="admin"))
            db.add(ChatMember(chat_id=vc.id, user_id=user.id, role="member", unread_count=1))
            db.add(
                Message(
                    chat_id=vc.id,
                    sender_id=verifier.id,
                    type="verification",
                    text="کد ورود زیرا چت شما: 93821\nاین کد را در اختیار هیچ‌کس قرار ندهید.",
                    verification_code="93821",
                    verification_brand="Zirra Verification Codes",
                )
            )

    # Join public official channel & group
    for uname in ("zirra", "wave_hunters"):
        pub = db.query(Chat).filter(Chat.username == uname).first()
        if pub:
            m = db.query(ChatMember).filter(ChatMember.chat_id == pub.id, ChatMember.user_id == user.id).first()
            if not m:
                db.add(ChatMember(chat_id=pub.id, user_id=user.id, role="member", folder="channels" if pub.type == "channel" else "groups"))
                pub.members_count = (pub.members_count or 1) + 1
    db.commit()


def run_seed(db: Session):
    seed_feature_flags(db)

    admin_phone = normalize_phone(settings.ADMIN_PHONE)
    admin = db.query(User).filter(User.phone == admin_phone).first()
    if admin:
        # Ensure configured admin phone always has super_admin rights
        if not admin.is_admin or admin.role != "super_admin":
            admin.is_admin = True
            admin.role = "super_admin"
            admin.is_verified = True
            db.commit()
        return

    now = utcnow()

    # 1) Create Primary Admin
    admin = User(
        id=1000001,
        phone=admin_phone,
        username="zirra_admin",
        first_name="مدیر کل",
        last_name="زیرا چت",
        bio="مدیریت رسمی پیام‌رسان زیرا چت",
        avatar_color="#0284c7",
        is_verified=True,
        is_admin=True,
        role="super_admin",
        is_online=True,
        last_seen=now,
        language="fa",
        theme="light",
    )
    db.add(admin)

    # 2) Official system & demo users
    u_codes = User(
        id=1000002,
        phone="+989000000001",
        username="zirra_codes",
        first_name="Verification",
        last_name="Codes",
        bio="سرویس رسمی کدهای تایید و امنیت زیرا چت",
        avatar_color="#0ea5e9",
        is_verified=True,
        is_online=True,
        last_seen=now,
    )
    u_eva = User(
        id=1000003,
        phone="+989121112233",
        username="eva_summer",
        first_name="مریم",
        last_name="راد",
        bio="طراح محصول و علاقه‌مند به تکنولوژی و سفر 🌊",
        avatar_color="#ec4899",
        is_verified=True,
        is_online=True,
        last_seen=now,
    )
    u_roberto = User(
        id=1000004,
        phone="+989123334455",
        username="roberto_k",
        first_name="امیررضا",
        last_name="کریمی",
        bio="توسعه‌دهنده فول‌استک | Zirra Community",
        avatar_color="#f97316",
        is_online=True,
        last_seen=now - timedelta(minutes=2),
    )
    u_monika = User(
        id=1000005,
        phone="+989124445566",
        username="monika_p",
        first_name="سارا",
        last_name="محمدی",
        bio="عکاس و تولیدکننده محتوا ✨",
        avatar_color="#8b5cf6",
        is_online=False,
        last_seen=now - timedelta(minutes=18),
    )
    u_ali = User(
        id=1000006,
        phone="+989125556677",
        username="ali_reza",
        first_name="علی",
        last_name="نوری",
        bio="پشتیبانی فنی و سرور",
        avatar_color="#10b981",
        is_online=True,
        last_seen=now,
    )
    u_bot = User(
        id=1000007,
        phone="+989000000099",
        username="ZirraHelpBot",
        first_name="دستیار",
        last_name="زیرا بات",
        bio="ربات رسمی راهنما و ساخت ربات‌های زیرا چت",
        avatar_color="#6366f1",
        is_verified=True,
        is_bot=True,
        is_online=True,
        last_seen=now,
    )
    db.add_all([u_codes, u_eva, u_roberto, u_monika, u_ali, u_bot])
    db.flush()

    # Contacts
    for target in (u_eva, u_roberto, u_monika, u_ali):
        db.add(Contact(owner_id=admin.id, contact_user_id=target.id))

    # Bot record
    bot_cmds = [
        {"command": "start", "description": "شروع کار با ربات"},
        {"command": "help", "description": "راهنمای Bot API زیرا چت"},
        {"command": "status", "description": "نمایش وضعیت پروتکل‌ها"},
    ]
    bot = Bot(
        owner_id=admin.id,
        bot_user_id=u_bot.id,
        name="دستیار زیرا بات",
        username="ZirraHelpBot",
        description="ربات رسمی برای تست متدهای ZirraBot API v1",
        token=generate_bot_token(1),
        is_inline=True,
        is_active=True,
        commands_json=json.dumps(bot_cmds, ensure_ascii=False),
        updates_count=3,
    )
    db.add(bot)

    # 3) Chat: Verification Codes (just like attached screenshot #2!)
    c_codes = Chat(
        type="private",
        title="Verification Codes",
        username="zirra_codes",
        description="سرویس رسمی کدهای تایید و پیام‌های امنیتی",
        avatar_color="#0ea5e9",
        is_verified=True,
        owner_id=u_codes.id,
        members_count=2,
        updated_at=now - timedelta(minutes=1),
    )
    db.add(c_codes)
    db.flush()
    db.add_all([
        ChatMember(chat_id=c_codes.id, user_id=admin.id, role="member", is_pinned=True, unread_count=2, folder="all"),
        ChatMember(chat_id=c_codes.id, user_id=u_codes.id, role="admin"),
    ])
    db.add_all([
        Message(
            chat_id=c_codes.id,
            sender_id=u_codes.id,
            type="verification",
            text="Verification code: 65234.\nبرای ادامه ورود این کد را وارد کنید.",
            verification_code="65234",
            verification_brand="DigDog",
            created_at=now - timedelta(minutes=32),
        ),
        Message(
            chat_id=c_codes.id,
            sender_id=u_codes.id,
            type="verification",
            text="کد تایید حساب زیرا چت شما: 93821",
            verification_code="93821",
            verification_brand="Verification Codes",
            created_at=now - timedelta(minutes=1),
        ),
    ])

    # 4) Chat: Wave Hunters Group (just like attached screenshots #3 & #4!)
    c_group = Chat(
        type="group",
        title="Wave Hunters",
        username="wave_hunters",
        description="گروه عمومی جامعه زیرا چت — نظرسنجی، استیکر و گفتگوی صوتی زنده",
        avatar_color="#06b6d4",
        is_verified=True,
        is_public=True,
        owner_id=admin.id,
        members_count=2168,
        invite_link="/join/wave_hunters",
        active_call_title="گفتگوی صوتی: برنامه‌ریزی سفر",
        active_call_started=now - timedelta(minutes=14),
        updated_at=now - timedelta(minutes=4),
    )
    db.add(c_group)
    db.flush()
    db.add_all([
        ChatMember(chat_id=c_group.id, user_id=admin.id, role="owner", is_pinned=True, folder="groups"),
        ChatMember(chat_id=c_group.id, user_id=u_roberto.id, role="admin"),
        ChatMember(chat_id=c_group.id, user_id=u_monika.id, role="member"),
        ChatMember(chat_id=c_group.id, user_id=u_eva.id, role="member"),
    ])
    m_g1 = Message(
        chat_id=c_group.id,
        sender_id=admin.id,
        type="text",
        text="صبح همگی بخیر 👋 کسی می‌دونه جلسه صوتی امروز ساعت چنده؟",
        created_at=now - timedelta(minutes=22),
    )
    db.add(m_g1)
    db.flush()
    m_g2 = Message(
        chat_id=c_group.id,
        sender_id=u_roberto.id,
        type="text",
        text="توکیو هنوز صبحه! 😎 الان هم می‌تونیم داخل ویس‌کال بالا صحبت کنیم.",
        reply_to_id=m_g1.id,
        created_at=now - timedelta(minutes=18),
    )
    m_sticker = Message(
        chat_id=c_group.id,
        sender_id=u_roberto.id,
        type="sticker",
        text="استیکر موج",
        sticker_id="zirra-wave",
        created_at=now - timedelta(minutes=12),
    )
    m_poll = Message(
        chat_id=c_group.id,
        sender_id=u_monika.id,
        type="poll",
        text="نظرسنجی: بهترین ویژگی نسخه جدید زیرا چت؟",
        created_at=now - timedelta(minutes=4),
    )
    db.add_all([m_g2, m_sticker, m_poll])
    db.flush()
    c_group.pinned_message_id = m_poll.id

    poll = Poll(
        message_id=m_poll.id,
        question="بهترین بخش نسخه جدید زیرا چت کدام است؟",
        is_anonymous=True,
        is_multiple=False,
        total_votes=185,
    )
    db.add(poll)
    db.flush()
    o1 = PollOption(poll_id=poll.id, text="سرعت و رابط کاربری جدید", votes_count=124)
    o2 = PollOption(poll_id=poll.id, text="تماس صوتی/تصویری و ربات‌ساز", votes_count=61)
    db.add_all([o1, o2])
    db.flush()
    db.add(MessageReaction(message_id=m_g2.id, user_id=admin.id, emoji="🔥"))
    db.add(MessageReaction(message_id=m_g2.id, user_id=u_eva.id, emoji="❤️"))
    db.add(MessageReaction(message_id=m_sticker.id, user_id=u_monika.id, emoji="😂"))

    # 5) Private chat with مریم راد (voice waveform + file card + reply!)
    c_eva = Chat(
        type="private",
        title="مریم راد",
        avatar_color="#ec4899",
        owner_id=admin.id,
        members_count=2,
        updated_at=now - timedelta(minutes=9),
    )
    db.add(c_eva)
    db.flush()
    db.add_all([
        ChatMember(chat_id=c_eva.id, user_id=admin.id, role="member", unread_count=1, folder="personal"),
        ChatMember(chat_id=c_eva.id, user_id=u_eva.id, role="member"),
    ])
    m_e1 = Message(
        chat_id=c_eva.id,
        sender_id=u_eva.id,
        type="file",
        text="فایل طراحی نهایی برندینگ و آیکون‌های زیرا چت",
        media_url="/icons/zirra-logo.png",
        media_name="Zirra-Brand-Pack.png",
        media_size=112640,
        media_mime="image/png",
        created_at=now - timedelta(minutes=28),
    )
    m_e2 = Message(
        chat_id=c_eva.id,
        sender_id=admin.id,
        type="voice",
        text="پیام صوتی",
        duration_sec=14,
        waveform_json=json.dumps([18, 42, 65, 38, 84, 92, 55, 76, 48, 88, 62, 35, 71, 58, 90, 44, 60, 30, 52, 24, 46, 70, 34, 22]),
        created_at=now - timedelta(minutes=19),
    )
    m_e3 = Message(
        chat_id=c_eva.id,
        sender_id=admin.id,
        type="text",
        text="بیست سال دیگر، از کارهایی که نکردید بیشتر پشیمان خواهید شد تا کارهایی که انجام دادید. پس با قدرت ادامه بدهیم 🚀",
        created_at=now - timedelta(minutes=15),
    )
    db.add_all([m_e1, m_e2, m_e3])
    db.flush()
    m_e4 = Message(
        chat_id=c_eva.id,
        sender_id=u_eva.id,
        type="text",
        text="دقیقاً! بهترین زمان برای ساختن همین الان است ✨",
        reply_to_id=m_e3.id,
        created_at=now - timedelta(minutes=9),
    )
    db.add(m_e4)

    # 6) Official Channel: Zirra News
    c_chan = Chat(
        type="channel",
        title="کانال رسمی زیرا چت",
        username="zirra",
        description="اطلاعیه‌ها، آپدیت‌های امنیتی، مستندات Bot API و قابلیت‌های جدید زیرا چت",
        avatar_color="#2563eb",
        is_verified=True,
        is_public=True,
        owner_id=admin.id,
        members_count=14820,
        invite_link="/join/zirra",
        updated_at=now - timedelta(minutes=25),
    )
    db.add(c_chan)
    db.flush()
    db.add_all([
        ChatMember(chat_id=c_chan.id, user_id=admin.id, role="owner", folder="channels"),
        ChatMember(chat_id=c_chan.id, user_id=u_eva.id, role="member"),
        ChatMember(chat_id=c_chan.id, user_id=u_roberto.id, role="member"),
    ])
    m_c1 = Message(
        chat_id=c_chan.id,
        sender_id=admin.id,
        type="text",
        text="🎉 نسخه جدید پیام‌رسان **زیرا چت (Zirra Chat)** منتشر شد!\n\n✅ ورود امن با تایید پیامکی و تایید دومرحله‌ای\n✅ چند پروتکل همزمان و رمزنگاری پاکتی ZirraShield\n✅ تماس صوتی و تصویری، استوری، نظرسنجی و استیکر اختصاصی\n✅ پشتیبانی ۵ زبانه (فارسی، انگلیسی، عربی، ترکی، روسی)\n✅ پوسته سفید و مشکی مطلق (AMOLED)",
        views_count=12480,
        created_at=now - timedelta(minutes=25),
    )
    db.add(m_c1)
    db.flush()
    db.add(MessageReaction(message_id=m_c1.id, user_id=u_eva.id, emoji="🎉"))
    db.add(MessageReaction(message_id=m_c1.id, user_id=u_roberto.id, emoji="🔥"))

    # 7) Secret encrypted chat with سارا محمدی
    c_secret = Chat(
        type="secret",
        title="سارا محمدی",
        avatar_color="#10b981",
        owner_id=admin.id,
        members_count=2,
        updated_at=now - timedelta(hours=1),
    )
    db.add(c_secret)
    db.flush()
    db.add_all([
        ChatMember(chat_id=c_secret.id, user_id=admin.id, role="owner", folder="personal"),
        ChatMember(chat_id=c_secret.id, user_id=u_monika.id, role="member"),
    ])
    sec_text = "این گفتگو با لایه امنیتی ZirraShield v1 (AES + HMAC) محافظت می‌شود 🔒"
    db.add(
        Message(
            chat_id=c_secret.id,
            sender_id=u_monika.id,
            type="text",
            text=sec_text,
            encryption_meta=build_shield_envelope(c_secret.id, sec_text),
            created_at=now - timedelta(hours=1),
        )
    )

    # 8) Bot DM
    c_bot = Chat(
        type="bot",
        title="دستیار زیرا بات",
        username="ZirraHelpBot",
        avatar_color="#6366f1",
        is_verified=True,
        owner_id=admin.id,
        members_count=2,
        updated_at=now - timedelta(hours=2),
    )
    db.add(c_bot)
    db.flush()
    db.add_all([
        ChatMember(chat_id=c_bot.id, user_id=admin.id, role="member", folder="bots"),
        ChatMember(chat_id=c_bot.id, user_id=u_bot.id, role="admin"),
    ])
    db.add(
        Message(
            chat_id=c_bot.id,
            sender_id=u_bot.id,
            type="text",
            text="سلام! من دستیار رسمی زیرا بات هستم 🤖\nدستورها:\n/start - شروع\n/help - راهنمای مستندات Bot API\n/status - وضعیت سرویس و پروتکل‌ها",
            created_at=now - timedelta(hours=2),
        )
    )

    # 9) Saved Messages
    c_saved = Chat(
        type="saved",
        title="پیام‌های ذخیره شده",
        avatar_color="#0284c7",
        owner_id=admin.id,
        members_count=1,
        updated_at=now - timedelta(hours=3),
    )
    db.add(c_saved)
    db.flush()
    db.add(ChatMember(chat_id=c_saved.id, user_id=admin.id, role="owner", folder="all"))
    db.add(
        Message(
            chat_id=c_saved.id,
            sender_id=admin.id,
            type="text",
            text="چک‌لیست شخصی:\n1. فعال‌سازی تایید دومرحله‌ای\n2. بررسی نشست‌های فعال\n3. تنظیم تایمر حذف خودکار پیام‌ها",
            created_at=now - timedelta(hours=3),
        )
    )

    # 10) Active Stories
    db.add_all([
        Story(
            user_id=admin.id,
            media_type="text",
            bg_gradient="linear-gradient(135deg,#0b192c,#0284c7,#4f46e5)",
            caption="به نسل جدید زیرا چت خوش آمدید ⚡",
            views_count=342,
            expires_at=now + timedelta(hours=22),
        ),
        Story(
            user_id=u_eva.id,
            media_type="text",
            bg_gradient="linear-gradient(135deg,#ec4899,#8b5cf6)",
            caption="آیکون‌های اختصاصی PNG، SVG و WebP آماده شد 🎨",
            views_count=128,
            expires_at=now + timedelta(hours=18),
        ),
        Story(
            user_id=u_roberto.id,
            media_type="text",
            bg_gradient="linear-gradient(135deg,#059669,#0284c7)",
            caption="ویس‌کال گروهی Wave Hunters الان فعاله 🎙️",
            views_count=89,
            expires_at=now + timedelta(hours=15),
        ),
        Story(
            user_id=u_monika.id,
            media_type="text",
            bg_gradient="linear-gradient(135deg,#f59e0b,#ef4444)",
            caption="پشتیبانی کامل از استوری، نظرسنجی و ربات‌ساز 🔥",
            views_count=214,
            expires_at=now + timedelta(hours=20),
        ),
    ])

    # 11) Sample Sponsored Ad (Admin managed)
    db.add(
        Ad(
            title="ربات‌ساز اختصاصی زیرا چت",
            body="در چند ثانیه ربات خود را بسازید، توکن بگیرید و از API استاندارد متصل کنید.",
            cta_text="مستندات API",
            cta_url="/bots/docs",
            badge_text="تبلیغ زیرا",
            bg_color="#eff6ff",
            target_scope="chat_list",
            impressions=1420,
            clicks=198,
            is_active=True,
            created_by=admin.id,
        )
    )

    # 12) Default System Settings
    db.add_all([
        SystemSetting(key="site_name", value="زیرا چت", is_secret=False),
        SystemSetting(key="site_domain", value=settings.DOMAIN, is_secret=False),
        SystemSetting(key="sms_ir_template_id", value=str(settings.SMS_IR_TEMPLATE_ID), is_secret=False),
        SystemSetting(key="sms_ir_param_name", value=settings.SMS_IR_PARAM_NAME, is_secret=False),
        SystemSetting(key="sms_ir_line_number", value=settings.SMS_IR_LINE_NUMBER, is_secret=False),
        SystemSetting(key="demo_otp_mode", value="true" if settings.DEMO_OTP_MODE else "false", is_secret=False),
        SystemSetting(key="registration_open", value="true", is_secret=False),
        SystemSetting(key="ads_enabled", value="true", is_secret=False),
        SystemSetting(key="max_upload_mb", value=str(settings.MAX_UPLOAD_MB), is_secret=False),
    ])

    db.commit()
