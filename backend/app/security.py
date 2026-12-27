import base64
import hashlib
import hmac
import re
import secrets
from datetime import datetime, timedelta, timezone
from typing import Optional

from cryptography.fernet import Fernet, InvalidToken
from fastapi import Depends, HTTPException, Request, status
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from jose import JWTError, jwt
from sqlalchemy import desc
from sqlalchemy.orm import Session

from .config import settings
from .database import get_db
from .models import AuditLog, User, UserSession, utcnow

ALGORITHM = "HS256"
bearer_scheme = HTTPBearer(auto_error=False)


def normalize_phone(phone: str) -> str:
    trans = str.maketrans("۰۱۲۳۴۵۶۷۸۹٠١٢٣٤٥٦٧٨٩", "01234567890123456789")
    digits = (phone or "").translate(trans)
    digits = re.sub(r"[^\d+]", "", digits)
    if digits.startswith("0098"):
        digits = "+98" + digits[4:]
    elif digits.startswith("98") and not digits.startswith("+"):
        digits = "+" + digits
    elif digits.startswith("09") and len(digits) == 11:
        digits = "+98" + digits[1:]
    elif digits.startswith("9") and len(digits) == 10:
        digits = "+98" + digits
    elif not digits.startswith("+") and len(digits) >= 8:
        digits = "+" + digits
    return digits


def hash_secret(plain: str) -> str:
    salt = secrets.token_bytes(16)
    dk = hashlib.pbkdf2_hmac("sha256", plain.encode("utf-8"), salt, 150_000)
    return f"pbkdf2_sha256${base64.b64encode(salt).decode()}${base64.b64encode(dk).decode()}"


def verify_secret(plain: str, stored_hash: str) -> bool:
    try:
        algo, salt_b64, dk_b64 = stored_hash.split("$")
        if algo != "pbkdf2_sha256":
            return False
        salt = base64.b64decode(salt_b64.encode())
        expected = base64.b64decode(dk_b64.encode())
        dk = hashlib.pbkdf2_hmac("sha256", plain.encode("utf-8"), salt, 150_000)
        return hmac.compare_digest(dk, expected)
    except Exception:
        return False


def _get_fernet() -> Fernet:
    key_bytes = hashlib.sha256(settings.SECRET_KEY.encode("utf-8")).digest()
    return Fernet(base64.urlsafe_b64encode(key_bytes))


def encrypt_value(plain: str) -> str:
    if not plain:
        return ""
    return _get_fernet().encrypt(plain.encode("utf-8")).decode("utf-8")


def decrypt_value(token: str) -> str:
    if not token:
        return ""
    try:
        return _get_fernet().decrypt(token.encode("utf-8")).decode("utf-8")
    except InvalidToken:
        return ""


def generate_otp_code(length: int = 5) -> str:
    return "".join(str(secrets.randbelow(10)) for _ in range(length))


def generate_bot_token(bot_id: int) -> str:
    return f"{bot_id}:{secrets.token_urlsafe(32)}"


def create_access_token(user_id: int, jti: str, expires_minutes: Optional[int] = None) -> str:
    expire = datetime.now(timezone.utc) + timedelta(
        minutes=expires_minutes or settings.ACCESS_TOKEN_EXPIRE_MINUTES
    )
    payload = {
        "sub": str(user_id),
        "jti": jti,
        "iat": int(datetime.now(timezone.utc).timestamp()),
        "exp": int(expire.timestamp()),
        "iss": "zirra-chat",
    }
    return jwt.encode(payload, settings.SECRET_KEY, algorithm=ALGORITHM)


def decode_token(token: str) -> dict:
    try:
        return jwt.decode(token, settings.SECRET_KEY, algorithms=[ALGORITHM], issuer="zirra-chat")
    except JWTError:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid or expired session",
        )


def get_client_ip(request: Request) -> str:
    cf_ip = request.headers.get("CF-Connecting-IP")
    if cf_ip:
        return cf_ip.strip()
    xff = request.headers.get("X-Forwarded-For")
    if xff:
        return xff.split(",")[0].strip()
    return request.client.host if request.client else "unknown"


def verify_upload_magic_bytes(ext: str, content: bytes) -> bool:
    """Validate real binary file headers to reject spoofed executables."""
    if not content:
        return False
    head = content[:16]
    if ext == ".png":
        return head.startswith(b"\x89PNG\r\n\x1a\n")
    if ext in (".jpg", ".jpeg"):
        return head.startswith(b"\xff\xd8\xff")
    if ext == ".gif":
        return head.startswith((b"GIF87a", b"GIF89a"))
    if ext == ".webp":
        return head.startswith(b"RIFF") and b"WEBP" in head[:12]
    if ext == ".pdf":
        return head.startswith(b"%PDF-")
    if ext == ".zip" or ext == ".docx":
        return head.startswith(b"PK\x03\x04") or head.startswith(b"PK\x05\x06")
    if ext == ".webm":
        return head.startswith(b"\x1a\x45\xdf\xa3")
    if ext in (".mp4", ".m4a"):
        return len(head) >= 8 and head[4:8] == b"ftyp"
    if ext == ".ogg":
        return head.startswith(b"OggS")
    if ext == ".wav":
        return head.startswith(b"RIFF") and head[8:12] == b"WAVE"
    if ext == ".mp3":
        return head.startswith(b"ID3") or (len(head) >= 2 and head[0] == 0xFF and (head[1] & 0xE0) == 0xE0)
    if ext in (".txt", ".csv"):
        # Reject null bytes (binary disguised as text)
        return b"\x00" not in content[:1024]
    if ext == ".doc":
        return head.startswith(b"\xd0\xcf\x11\xe0\xa1\xb1\x1a\xe1")
    return False


def log_audit(db: Session, actor_id: Optional[int], action: str, target: str = "", ip: str = "", meta: str = "{}"):
    """
    Append-only tamper-evident audit entry using SHA-256 hash chaining.
    """
    try:
        prev = db.query(AuditLog).order_by(desc(AuditLog.id)).first()
        prev_hash = prev.entry_hash if (prev and prev.entry_hash) else "0" * 64
        body = f"{prev_hash}|{actor_id}|{action}|{target}|{ip}|{meta}"
        entry_hash = hashlib.sha256(f"{settings.SECRET_KEY[:12]}:{body}".encode("utf-8")).hexdigest()
        db.add(
            AuditLog(
                actor_id=actor_id,
                action=action,
                target=target,
                ip_address=ip,
                meta_json=meta,
                prev_hash=prev_hash,
                entry_hash=entry_hash,
            )
        )
        db.commit()
    except Exception:
        db.rollback()


def sanitize_text(val: str, max_len: int = 4000) -> str:
    if not val:
        return ""
    cleaned = val.replace("\x00", "")
    # Strip invisible bidi-override control chars that spoof filenames/links
    cleaned = re.sub(r"[\u202a-\u202e\u2066-\u2069]", "", cleaned)
    return cleaned[:max_len].strip()


def get_current_user(
    request: Request,
    creds: Optional[HTTPAuthorizationCredentials] = Depends(bearer_scheme),
    db: Session = Depends(get_db),
) -> User:
    token = None
    if creds and creds.credentials:
        token = creds.credentials
    elif request.query_params.get("token"):
        token = request.query_params.get("token")
    elif request.cookies.get("zirra_token"):
        token = request.cookies.get("zirra_token")

    if not token:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Authentication required")

    payload = decode_token(token)
    user_id_str = payload.get("sub")
    jti = payload.get("jti")
    if not user_id_str or not jti:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Malformed session")

    session = (
        db.query(UserSession)
        .filter(UserSession.jti == jti, UserSession.is_active.is_(True))
        .first()
    )
    if not session:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Session revoked")

    user = db.query(User).filter(User.id == int(user_id_str)).first()
    if not user:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="User not found")
    if user.is_banned:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Account unavailable")

    session.last_active = utcnow()
    user.last_seen = utcnow()
    user.is_online = True
    db.commit()
    request.state.session_jti = jti
    return user


def require_admin(user: User = Depends(get_current_user)) -> User:
    # Return generic 404 to prevent endpoint discovery by non-privileged callers
    if not (user.is_admin or user.role in ("admin", "super_admin")):
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Not found")
    return user


def is_admin_phone(phone: str) -> bool:
    return hmac.compare_digest(
        normalize_phone(phone).encode("utf-8"),
        normalize_phone(settings.ADMIN_PHONE).encode("utf-8"),
    )
