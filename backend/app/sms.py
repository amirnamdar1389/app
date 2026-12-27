import hashlib
import logging
from typing import Dict, List, Optional, Tuple

import httpx
from sqlalchemy.orm import Session

from .config import settings
from .models import SystemSetting
from .security import decrypt_value

logger = logging.getLogger("zirra.sms")

# Latest official sms.ir RESTful API v1 status code mapping (Persian + English safe messages)
SMS_IR_STATUS_MAP: Dict[int, str] = {
    1: "ارسال با موفقیت انجام شد.",
    0: "خطای ناشناخته در سرویس پیامک.",
    10: "کلید API نامعتبر است.",
    11: "کلید API غیرفعال است.",
    12: "کلید API محدود شده یا IP مجاز نیست.",
    13: "حساب کاربری غیرفعال است.",
    14: "اعتبار پیامکی کافی نیست.",
    101: "شماره خط ارسال‌کننده نامعتبر است.",
    102: "اعتبار حساب به اتمام رسیده است.",
    104: "شماره موبایل مقصد نامعتبر است.",
    107: "فهرست شماره‌ها خالی است.",
    108: "فهرست شماره‌ها نامعتبر است.",
    110: "کلید API ارسال نشده است.",
    111: "شناسه بسته یافت نشد.",
    112: "رکوردی یافت نشد.",
    113: "قالب (Template ID) یافت نشد.",
    114: "طول مقدار پارامتر بیش از حد مجاز (۲۵ کاراکتر) است.",
    115: "شماره موبایل در لیست سیاه سامانه قرار دارد.",
    116: "نام پارامتر نمی‌تواند خالی باشد.",
    117: "متن ارسالی مورد تایید سامانه نیست.",
    118: "تعداد پیام‌ها بیش از حد مجاز است.",
    119: "برای استفاده از قالب شخصی‌سازی‌شده نیاز به ارتقای پلن است.",
    123: "خط ارسال‌کننده نیاز به فعال‌سازی دارد.",
}


def _read_setting(db: Session, key: str, is_secret: bool = False) -> str:
    row = db.query(SystemSetting).filter(SystemSetting.key == key).first()
    if not row or not row.value:
        return ""
    if is_secret or row.is_secret:
        return decrypt_value(row.value)
    return row.value


def get_sms_config(db: Session) -> Dict:
    api_key = _read_setting(db, "sms_ir_api_key", is_secret=True) or settings.SMS_IR_API_KEY
    raw_tpl = _read_setting(db, "sms_ir_template_id") or str(settings.SMS_IR_TEMPLATE_ID)
    param_name = (_read_setting(db, "sms_ir_param_name") or settings.SMS_IR_PARAM_NAME or "CODE").strip()
    line_number = (_read_setting(db, "sms_ir_line_number") or settings.SMS_IR_LINE_NUMBER or "").strip()
    demo_raw = _read_setting(db, "demo_otp_mode")
    demo_mode = (demo_raw == "true") if demo_raw in ("true", "false") else settings.DEMO_OTP_MODE

    try:
        template_id = int(raw_tpl)
    except ValueError:
        template_id = 0

    return {
        "api_key": api_key.strip(),
        "template_id": template_id,
        "param_name": param_name,
        "line_number": line_number,
        "demo_mode": demo_mode,
        "base_url": settings.SMS_IR_BASE_URL.rstrip("/"),
    }


def _normalize_mobile_for_sms_ir(phone: str) -> str:
    """sms.ir v1 accepts 9xxxxxxxxx or 09xxxxxxxxx."""
    clean = phone.strip().replace(" ", "").replace("-", "")
    if clean.startswith("+98"):
        return "0" + clean[3:]
    if clean.startswith("0098"):
        return "0" + clean[4:]
    if clean.startswith("98") and len(clean) == 12:
        return "0" + clean[2:]
    return clean


def _build_headers(api_key: str) -> Dict[str, str]:
    return {
        "Content-Type": "application/json",
        "Accept": "text/plain",
        "X-API-KEY": api_key,
    }


def _validate_verify_params(template_id: int, parameters: List[Dict[str, str]]) -> Optional[str]:
    if not template_id or template_id <= 0:
        return "شناسه قالب پیامک نامعتبر است."
    if not parameters:
        return "پارامتر کد تایید خالی است."
    for p in parameters:
        name = str(p.get("name", "")).strip()
        val = str(p.get("value", "")).strip()
        if not name:
            return SMS_IR_STATUS_MAP[116]
        if not val:
            return "مقدار پارامتر پیامک نمی‌تواند خالی باشد."
        if len(val) > 25:
            return SMS_IR_STATUS_MAP[114]
    return None


async def send_otp_sms_ir(
    db: Session,
    phone: str,
    code: str,
    extra_params: Optional[List[Dict[str, str]]] = None,
) -> Dict:
    """
    Send OTP verification message via official sms.ir v1 Verify endpoint:
      POST https://api.sms.ir/v1/send/verify
      Headers: X-API-KEY
      Body: { mobile, templateId, parameters: [{ name, value }] }

    Never logs or exposes the X-API-KEY value in exceptions or return payloads.
    """
    cfg = get_sms_config(db)
    api_key = cfg["api_key"]
    template_id = cfg["template_id"]
    param_name = cfg["param_name"]
    demo_mode = cfg["demo_mode"]
    mobile = _normalize_mobile_for_sms_ir(phone)

    parameters = [{"name": param_name, "value": str(code)}]
    if extra_params:
        parameters.extend(extra_params)

    if api_key:
        validation_err = _validate_verify_params(template_id, parameters)
        if validation_err:
            if not demo_mode:
                return {"sent": False, "provider": "sms.ir", "demo": False, "error": validation_err}
        else:
            payload = {
                "mobile": mobile,
                "templateId": template_id,
                "parameters": parameters,
            }
            url = f"{cfg['base_url']}/send/verify"
            try:
                async with httpx.AsyncClient(timeout=10.0) as client:
                    resp = await client.post(url, json=payload, headers=_build_headers(api_key))
                    if resp.status_code == 200:
                        data = resp.json()
                        st = int(data.get("status", 0))
                        if st == 1:
                            res_data = data.get("data") or {}
                            return {
                                "sent": True,
                                "provider": "sms.ir",
                                "demo": False,
                                "message_id": res_data.get("messageId"),
                                "cost": res_data.get("cost"),
                            }
                        err_msg = SMS_IR_STATUS_MAP.get(st, f"خطای سرویس پیامک (کد {st})")
                        logger.warning("sms.ir verify rejected with status=%s", st)
                        if not demo_mode:
                            return {"sent": False, "provider": "sms.ir", "demo": False, "status_code": st, "error": err_msg}
                    elif resp.status_code == 429:
                        logger.warning("sms.ir rate limited (HTTP 429)")
                        if not demo_mode:
                            return {"sent": False, "provider": "sms.ir", "demo": False, "error": "محدودیت نرخ ارسال پیامک. کمی بعد تلاش کنید."}
                    elif resp.status_code == 401:
                        logger.warning("sms.ir auth failed (HTTP 401)")
                        if not demo_mode:
                            return {"sent": False, "provider": "sms.ir", "demo": False, "error": SMS_IR_STATUS_MAP[10]}
                    else:
                        logger.warning("sms.ir unexpected HTTP %s", resp.status_code)
                        if not demo_mode:
                            return {"sent": False, "provider": "sms.ir", "demo": False, "error": "خطا در ارتباط با سرویس پیامک."}
            except httpx.TimeoutException:
                logger.warning("sms.ir verify request timed out")
                if not demo_mode:
                    return {"sent": False, "provider": "sms.ir", "demo": False, "error": "زمان انتظار برای ارسال پیامک به پایان رسید."}
            except Exception as exc:
                logger.warning("sms.ir transport error: %s", type(exc).__name__)
                if not demo_mode:
                    return {"sent": False, "provider": "sms.ir", "demo": False, "error": "خطای شبکه در ارسال پیامک."}

    if demo_mode or not api_key:
        # Log only a non-reversible phone suffix in dev logs
        phone_fp = hashlib.sha256(phone.encode("utf-8")).hexdigest()[:8]
        logger.info("[OTP-DEV] ref=%s", phone_fp)
        return {"sent": True, "provider": "local", "demo": True, "demo_code": code}

    return {"sent": False, "provider": "none", "demo": False, "error": "سرویس پیامک پیکربندی نشده است."}


async def get_sms_credit(db: Session) -> Dict:
    """GET https://api.sms.ir/v1/credit — returns account balance safely."""
    cfg = get_sms_config(db)
    if not cfg["api_key"]:
        return {"ok": False, "configured": False, "error": "کلید API تنظیم نشده است."}
    try:
        async with httpx.AsyncClient(timeout=8.0) as client:
            resp = await client.get(f"{cfg['base_url']}/credit", headers=_build_headers(cfg["api_key"]))
            if resp.status_code == 200:
                body = resp.json()
                if int(body.get("status", 0)) == 1:
                    return {"ok": True, "configured": True, "credit": body.get("data", 0)}
                st = int(body.get("status", 0))
                return {"ok": False, "configured": True, "error": SMS_IR_STATUS_MAP.get(st, f"status {st}")}
            return {"ok": False, "configured": True, "error": f"HTTP {resp.status_code}"}
    except Exception as exc:
        return {"ok": False, "configured": True, "error": type(exc).__name__}


async def get_sms_lines(db: Session) -> Dict:
    """GET https://api.sms.ir/v1/line — lists active sender lines."""
    cfg = get_sms_config(db)
    if not cfg["api_key"]:
        return {"ok": False, "configured": False, "lines": []}
    try:
        async with httpx.AsyncClient(timeout=8.0) as client:
            resp = await client.get(f"{cfg['base_url']}/line", headers=_build_headers(cfg["api_key"]))
            if resp.status_code == 200:
                body = resp.json()
                if int(body.get("status", 0)) == 1:
                    return {"ok": True, "configured": True, "lines": body.get("data", [])}
            return {"ok": False, "configured": True, "lines": []}
    except Exception:
        return {"ok": False, "configured": True, "lines": []}


async def get_sms_delivery_report(db: Session, message_id: str) -> Dict:
    """GET https://api.sms.ir/v1/send/{messageId} — returns delivery state & cost."""
    cfg = get_sms_config(db)
    if not cfg["api_key"]:
        return {"ok": False, "error": "کلید API تنظیم نشده است."}
    clean_id = "".join(c for c in str(message_id) if c.isdigit())
    if not clean_id:
        return {"ok": False, "error": "شناسه پیامک نامعتبر است."}
    try:
        async with httpx.AsyncClient(timeout=8.0) as client:
            resp = await client.get(f"{cfg['base_url']}/send/{clean_id}", headers=_build_headers(cfg["api_key"]))
            if resp.status_code == 200:
                body = resp.json()
                if int(body.get("status", 0)) == 1:
                    return {"ok": True, "report": body.get("data")}
            return {"ok": False, "error": f"HTTP {resp.status_code}"}
    except Exception as exc:
        return {"ok": False, "error": type(exc).__name__}
