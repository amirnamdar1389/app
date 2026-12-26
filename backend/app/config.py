import os
import secrets
from pathlib import Path
from pydantic_settings import BaseSettings, SettingsConfigDict


BASE_DIR = Path(__file__).resolve().parent.parent
DATA_DIR = BASE_DIR / "data"
UPLOAD_DIR = BASE_DIR / "uploads"
DATA_DIR.mkdir(parents=True, exist_ok=True)
UPLOAD_DIR.mkdir(parents=True, exist_ok=True)


def _load_or_create_dev_secret() -> str:
    env_key = os.getenv("SECRET_KEY", "").strip()
    if env_key:
        return env_key
    secret_file = DATA_DIR / ".dev_secret"
    if secret_file.exists():
        val = secret_file.read_text(encoding="utf-8").strip()
        if len(val) >= 32:
            return val
    generated = secrets.token_urlsafe(48)
    try:
        secret_file.write_text(generated, encoding="utf-8")
        os.chmod(secret_file, 0o600)
    except OSError:
        pass
    return generated


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=".env", extra="ignore")

    APP_NAME: str = "Zirra Chat"
    APP_NAME_FA: str = "زیرا چت"
    DOMAIN: str = "zirra.ir"
    ENV: str = "development"
    SECRET_KEY: str = _load_or_create_dev_secret()
    ACCESS_TOKEN_EXPIRE_MINUTES: int = 60 * 24 * 14  # 14 days
    DATABASE_URL: str = f"sqlite:///{DATA_DIR / 'zirra.db'}"

    # Primary Admin phone number (normalized +98...)
    ADMIN_PHONE: str = "+989120000000"

    # sms.ir Verify API v2 credentials
    SMS_IR_API_KEY: str = ""
    SMS_IR_TEMPLATE_ID: int = 100000
    SMS_IR_VERIFY_URL: str = "https://api.sms.ir/v1/send/verify"
    DEMO_OTP_MODE: bool = True

    # CORS / Security
    ALLOWED_ORIGINS: str = "*"
    MAX_UPLOAD_MB: int = 25
    RATE_LIMIT_PER_MINUTE: int = 240

    # Real-time Node Gateway (optional sidecar)
    REALTIME_URL: str = ""


settings = Settings()
