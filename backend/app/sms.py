import logging
from typing import Tuple

import httpx
from sqlalchemy.orm import Session

from .config import settings
from .models import SystemSetting
from .security import decrypt_value

logger = logging.getLogger("zirra.sms")


def get_sms_config(db: Session) -> Tuple[str, int, bool]:
    api_key = settings.SMS_IR_API_KEY
    template_id = settings.SMS_IR_TEMPLATE_ID
    demo_mode = settings.DEMO_OTP_MODE

    s_key = db.query(SystemSetting).filter(SystemSetting.key == "sms_ir_api_key").first()
    if s_key and s_key.value:
        decrypted = decrypt_value(s_key.value) if s_key.is_secret else s_key.value
        if decrypted:
            api_key = decrypted

    s_tpl = db.query(SystemSetting).filter(SystemSetting.key == "sms_ir_template_id").first()
    if s_tpl and s_tpl.value:
        try:
            template_id = int(s_tpl.value)
        except ValueError:
            pass

    s_demo = db.query(SystemSetting).filter(SystemSetting.key == "demo_otp_mode").first()
    if s_demo and s_demo.value in ("true", "false"):
        demo_mode = s_demo.value == "true"

    return api_key, template_id, demo_mode


async def send_otp_sms_ir(db: Session, phone: str, code: str) -> dict:
    """
    Send OTP via sms.ir Verify API v1.
    Falls back cleanly to demo mode when SMS_IR_API_KEY is unset and DEMO_OTP_MODE=true.
    """
    api_key, template_id, demo_mode = get_sms_config(db)
    # sms.ir expects local Iranian format 09xxxxxxxxx or 9xxxxxxxxx
    mobile = phone.replace("+98", "0") if phone.startswith("+98") else phone

    if api_key:
        headers = {
            "Content-Type": "application/json",
            "Accept": "text/plain",
            "x-api-key": api_key,
        }
        payload = {
            "mobile": mobile,
            "templateId": template_id,
            "parameters": [{"name": "CODE", "value": code}],
        }
        try:
            async with httpx.AsyncClient(timeout=10.0) as client:
                resp = await client.post(settings.SMS_IR_VERIFY_URL, json=payload, headers=headers)
                if resp.status_code == 200:
                    data = resp.json()
                    if data.get("status") == 1:
                        return {"sent": True, "provider": "sms.ir", "demo": False}
                    logger.warning("sms.ir non-1 status: %s", data)
                else:
                    logger.warning("sms.ir HTTP %s: %s", resp.status_code, resp.text[:200])
        except Exception as exc:
            logger.exception("sms.ir request failed: %s", exc)

        if not demo_mode:
            return {"sent": False, "provider": "sms.ir", "demo": False, "error": "SMS delivery failed"}

    if demo_mode or not api_key:
        logger.info("[ZIRRA OTP DEMO] phone=%s code=%s", phone, code)
        return {"sent": True, "provider": "demo", "demo": True, "demo_code": code}

    return {"sent": False, "provider": "none", "demo": False, "error": "SMS provider not configured"}
