# 🤖 مستندات Bot API زیرا چت (ZiraChat Bot API)

هر کاربر زیرا چت می‌تواند بات اختصاصی خودش را بسازد و با یک **توکن** به Bot API متصل شود.
بات یک کاربر واقعی در پیام‌رسان است: نام کاربری‌اش با `bot` تمام می‌شود، آیدی عددی دارد،
در دایرکت و گروه‌ها پیام می‌گیرد و می‌فرستد.

## ۱) ساخت بات

در برنامه: **تنظیمات ← بات‌های من ← ساخت بات**
(نام بات، نام کاربری پایان‌یافته به `bot`، توضیحات)

پس از ساخت، **توکن بات** نمایش داده می‌شود؛ آن را امن نگه دارید (مثل رمز عبور).

## ۲) آدرس پایه API

```
POST https://zirra.ir/api/botapi/<TOKEN>/<METHOD>
Content-Type: application/json
```

همه متدها با `POST` و بدنه JSON صدا زده می‌شوند و توکن داخل مسیر URL است.

## ۳) متدها

### `getMe`
اطلاعات بات:
```bash
curl -X POST https://zirra.ir/api/botapi/<TOKEN>/getMe -H 'Content-Type: application/json' -d '{}'
```
پاسخ: `{ "ok": true, "result": { "id": 123, "numericId": 87654321, "is_bot": true, "first_name": "MyBot", "username": "mybot_bot", "description": "..." } }`

### `sendMessage`
```json
{ "chat_id": 42, "text": "سلام 👋" }
```
- بات باید عضو آن گفتگو باشد (در گروه اضافه شده باشد یا کاربر به بات دایرکت داده باشد).

### `sendPhoto` / `sendDocument`
ابتدا فایل را با آپلود داخلی برنامه (با ورود کاربر) بارگذاری کنید و `file_name` برگشتی را بفرستید:
```json
{ "chat_id": 42, "photo_file_name": "abc-xyz.jpg", "caption": "عکس من" }
```
```json
{ "chat_id": 42, "document_file_name": "report.pdf" }
```

### `getUpdates` (Long Polling ساده)
پیام‌های **دریافتیِ** بات (از کاربران در گفتگوهای مشترک) را برمی‌گرداند:
```json
{ "offset": 0 }
```
مقدار `offset` را برابر آخرین `id` پیام دریافتی بگذارید تا فقط پیام‌های جدید بیایند.

### `setWebhook`
```json
{ "url": "https://your-server.example/webhook", "secret": "اختیاری" }
```
- آدرس وب‌هوک **باید https** باشد.
- اگر `secret` بدهید، هر رویداد با هدر `X-ZiraChat-Signature` (امضای HMAC-SHA256 از بدنه خام) ارسال می‌شود.

### `getWebhookInfo`
وضعیت وب‌هوک فعلی بات را برمی‌گرداند.

## ۴) رویداد وب‌هوک

وقتی کاربری در گفتگوی مشترکی پیام بفرستد (بات عضو باشد)، این JSON به وب‌هوک شما POST می‌شود:

```json
{
  "update_id": 1024,
  "type": "message",
  "bot": { "id": 3, "username": "mybot_bot", "name": "MyBot" },
  "message": {
    "id": 1024, "chatId": 42, "type": "text", "body": "سلام",
    "sender": { "id": 7, "name": "Eva", "username": "eva" },
    "createdAt": 1735228800000
  },
  "chat": { "id": 42, "type": "dm", "title": "Eva" }
}
```

### بررسی امضا (Python)
```python
import hmac, hashlib
expected = hmac.new(SECRET.encode(), raw_body, hashlib.sha256).hexdigest()
ok = hmac.compare_digest(expected, request.headers['X-ZiraChat-Signature'])
```

## ۵) مثال کامل — پاسخ‌گوی خودکار (Python)

```python
import time, requests

TOKEN = "توکن_بات_شما"
API = f"https://zirra.ir/api/botapi/{TOKEN}"

# معرفی بات
print(requests.post(f"{API}/getMe", json={}).json())

offset = 0
while True:
    r = requests.post(f"{API}/getUpdates", json={"offset": offset}, timeout=30).json()
    for m in r.get("result", []):
        offset = max(offset, m["id"])
        sender = m.get("sender") or {}
        requests.post(f"{API}/sendMessage", json={
            "chat_id": m["chatId"],
            "text": f"سلام {sender.get('name','')} 👋 پیامت رسید: {m.get('body','')}",
        })
    time.sleep(2)
```

## ۶) مثال کامل — پاسخ‌گوی خودکار (Node.js)

```js
const TOKEN = 'your_bot_token';
const API = `https://zirra.ir/api/botapi/${TOKEN}`;
let offset = 0;

async function loop() {
  const res = await fetch(`${API}/getUpdates`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ offset }),
  }).then(r => r.json());
  for (const m of res.result || []) {
    offset = Math.max(offset, m.id);
    await fetch(`${API}/sendMessage`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ chat_id: m.chatId, text: `👋 ${m.body || ''}` }),
    });
  }
  setTimeout(loop, 2000);
}
loop();
```

## ۷) مثال curl

```bash
# ارسال پیام به گفتگوی 42
curl -X POST https://zirra.ir/api/botapi/<TOKEN>/sendMessage \
  -H 'Content-Type: application/json' \
  -d '{"chat_id": 42, "text": "سلام از بات 🤖"}'

# دریافت پیام‌های جدید
curl -X POST https://zirra.ir/api/botapi/<TOKEN>/getUpdates \
  -H 'Content-Type: application/json' -d '{"offset": 0}'
```

## ۸) محدودیت‌ها و امنیت

- توکن بات را در کد عمومی نگذارید؛ مثل رمز عبور است. از پنل بات‌ها می‌توانید توکن را ریست کنید.
- نرخ درخواست: حداکثر **۳۰ درخواست در ثانیه** برای هر بات.
- هر کاربر حداکثر **۱۰ بات** می‌تواند بسازد.
- وب‌هوک فقط روی `https://` پذیرفته می‌شود و با مهلت ۵ ثانیه صدا زده می‌شود.
- حذف بات، کاربر بات و توکن آن را کاملاً پاک می‌کند.

## ۹) خطاهای رایج

| کد | معنی |
|---|---|
| `unauthorized_bot` | توکن نامعتبر است |
| `bot_not_member` | بات عضو آن گفتگو نیست |
| `chat_not_found` | گفتگو پیدا نشد |
| `file_not_found` | فایل آپلودشده پیدا نشد |
| `webhook_must_be_https` | وب‌هوک باید https باشد |
| `rate_limited` | بیش از ۳۰ درخواست در ثانیه |

## ۱۰) مدیریت بات‌ها

- ساخت/حذف/ریست توکن/تنظیم وب‌هوک/تست وب‌هوک: **تنظیمات ← بات‌های من**
- مشاهده همه بات‌های سرور و وب‌هوک آن‌ها: **پنل مدیر ← بات‌ها**
