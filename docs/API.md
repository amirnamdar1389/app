# مستندات API

پایه: `/api` — احراز هویت با هدر `Authorization: Bearer <token>` (به‌جز مسیرهای عمومی).
قفل گفتگو: هدر `X-Chat-Pin` هنگام قفل بودن چت لازم است.
پاسخ خطا: `{ "error": { "code": "...", "message": "فارسی" } }`

## عمومی و نصب
| متد | مسیر | توضیح |
|---|---|---|
| GET | `/health` | سلامت سرویس |
| GET | `/features` | وضعیت همه قابلیت‌های Feature Registry |
| GET | `/install/status` | وضعیت نصب + بررسی‌های سرور |
| POST | `/install/config` | تنظیمات سایت و SMS (پیش از نصب یا با نشست مالک) |
| POST | `/install/request-otp` | کد تأیید مالک (فقط پیش از نصب) |
| POST | `/install/create-owner` | ساخت مالک و قفل نصب‌کننده |

## احراز هویت
| POST | `/auth/request-otp` · `/auth/request-email-otp` | درخواست کد (محدودیت نرخ) |
| POST | `/auth/verify-otp` | ورود/ثبت‌نام با کد |
| POST | `/auth/register` | ثبت‌نام با نام کاربری + تأیید موبایل |
| POST | `/auth/login` | ورود با رمز (موبایل/ایمیل/نام کاربری) |
| POST | `/auth/twofa/verify` | تکمیل ورود دومرحله‌ای |
| POST | `/auth/logout` | لغو نشست جاری |
| POST | `/auth/reset-password` | تغییر رمز با کد پیامکی |
| POST | `/me/2fa/setup|enable|disable` | مدیریت TOTP |

## پروفایل و حساب
`GET/PATCH /me` · `POST /me/avatar` · `PATCH /me/privacy` · `PATCH /me/presence` · `GET /me/sessions` · `DELETE /me/sessions/:id` · `POST /me/sessions/revoke-others` · `GET /me/export` · `DELETE /me` · `GET /users` · `GET /users/:id` · `POST/DELETE /users/:id/follow` · `GET /notifications`

## چت و پیام
`GET /chats?folder=` · `POST /chats/dm|saved|group|channel` · `GET/PATCH /chats/:id`
`GET/POST/PATCH/DELETE /chats/:id/members` · `POST /chats/:id/join` · `POST /join/:code` · `GET /chats/:id/invite`
`POST /chats/:id/prefs` (بی‌صدا/سنجاق/آرشیو/پیش‌نویس/خوانده‌نشده) · `POST/DELETE /chats/:id/lock` · `POST /chats/:id/unlock`
`GET /chats/:id/stats` · `GET/POST /chats/:id/topics`
`GET/POST /chats/:id/messages` · `POST /chats/:id/messages/bulk` · `GET /chats/:id/messages/scheduled` · `POST /chats/:id/read`
`PATCH/DELETE /messages/:id` · `POST /messages/:id/reactions|pin|forward|save|vote` · `DELETE /messages/:id/pin`

## فایل، استوری، تماس
`POST /files/upload` · `GET /files/:id` · `DELETE /files/:id` · `GET /cloud` · `POST/DELETE /cloud/:id/share` · `GET /share/:token`
`POST/GET /stories` · `GET /stories/archive` · `POST /stories/:id/view|react|reply` · `DELETE /stories/:id`
`POST /calls` · `POST /calls/:id/answer|end|signal` · `GET /calls/history`

## ربات (Bot API)
- مدیریت کاربر: `GET/POST /bots` · `PATCH/DELETE /bots/:id` · `POST /bots/:id/rotate-token` · `POST /bots/:id/open` · `GET /bots/:id/updates`
- API ربات (هدر `Authorization: Bearer <BOT_TOKEN>`): `GET /bot/me` · `POST /bot/send` · `GET /bot/updates`
- وب‌هوک: رویداد `message` با هدر `X-Zira-Signature: HMAC_SHA256(body, sha256(token))` ارسال می‌شود.

## AI، بازار، اجتماعی، سازمان، جستجو
`POST /ai/chat` · `POST /ai/summarize-chat/:id` · `POST /ai/translate` (ارائه‌دهنده OpenAI-compatible از پنل مدیریت؛ بدون کلید: 503)
`GET /plans` · `GET /wallet` · `POST /orders` (زیبال/زرین‌پال واقعی) · `POST /payments/callback/:provider`
`POST/GET /posts` · `GET /posts/feed|explore` · `POST /posts/:id/like|comments` · `DELETE /posts/:id`
`POST/GET /workspaces` · `POST /workspaces/:id/members` · `GET/POST /workspaces/:id/tasks` · `PATCH /tasks/:id`
`GET /search?q=&type=all|user|chat|message|file|post|bot`

## پنل مدیریت (owner/admin)
`GET /admin/stats` · `GET /admin/users` · `PATCH /admin/users/:id` · `GET /admin/chats?type=` · `GET /admin/reports` · `POST /admin/reports/:id/resolve` · `GET /admin/transactions` · `POST /admin/wallet/credit` · `POST /admin/discount-codes` · `GET /admin/audit` · `GET /admin/bots` · `GET/PUT /admin/settings` · `GET/PUT /admin/features` · `POST /admin/backup`

## WebSocket (`/api/ws?token=...`)
کلاینت ← سرور: `typing`، `presence`، `call:signal|offer|answer|ice|hangup`، `ping`
سرور ← کلاینت: `message:new|sent|edited|deleted|reaction|read`، `typing`، `notification`، `story:new`، `call:incoming|answered|ended|signal`، `connected`، `pong`
