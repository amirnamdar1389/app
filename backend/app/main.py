import logging
import time
import uuid
from collections import defaultdict, deque
from contextlib import asynccontextmanager

from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from fastapi.staticfiles import StaticFiles
from sqlalchemy import text

from .config import UPLOAD_DIR, settings
from .database import (
    Base,
    SessionLocal,
    engine,
    ensure_schema_migrations,
    sync_postgres_sequences,
    wait_for_db,
)
from .protocols import PROTOCOL_REGISTRY
from .routers import admin, auth, bots, calls, chats, messages, stories, users, ws
from .security import get_client_ip
from .seed import run_seed

logger = logging.getLogger("zirra.app")
_BOOT_TIME = time.time()

# Lightweight in-memory sliding window rate limiter
_rate_buckets = defaultdict(deque)


@asynccontextmanager
async def lifespan(_app: FastAPI):
    if wait_for_db(max_attempts=10, delay_sec=1.5):
        try:
            Base.metadata.create_all(bind=engine)
        except Exception as exc:
            logger.warning("create_all warning: %s", type(exc).__name__)
        ensure_schema_migrations()
        db = SessionLocal()
        try:
            run_seed(db)
        except Exception as exc:
            db.rollback()
            logger.warning("Seed warning: %s", exc)
        finally:
            db.close()
        sync_postgres_sequences()
    else:
        logger.error("Database unreachable during startup; continuing in degraded mode.")
    yield


app = FastAPI(
    title="Zirra Chat API",
    version="2.0.0",
    docs_url="/api/docs" if settings.ENV != "production" else None,
    redoc_url=None,
    lifespan=lifespan,
)

origins = [o.strip() for o in settings.ALLOWED_ORIGINS.split(",") if o.strip()] or ["*"]
app.add_middleware(
    CORSMiddleware,
    allow_origins=origins,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.middleware("http")
async def security_and_rate_limit(request: Request, call_next):
    path = request.url.path
    # Skip static & health from rate limiting
    if not path.startswith(("/uploads/", "/health", "/api/v1/events/stream")):
        ip = get_client_ip(request)
        now = time.time()
        bucket = _rate_buckets[ip]
        while bucket and now - bucket[0] > 60:
            bucket.popleft()
        if len(bucket) >= settings.RATE_LIMIT_PER_MINUTE:
            return JSONResponse(status_code=429, content={"detail": "Rate limit exceeded"})
        bucket.append(now)

    req_id = request.headers.get("X-Request-ID") or uuid.uuid4().hex[:12]
    try:
        response = await call_next(request)
    except Exception as exc:
        logger.exception("Unhandled request error ref=%s path=%s type=%s", req_id, path, type(exc).__name__)
        return JSONResponse(
            status_code=500,
            content={"detail": "Internal server error.", "ref": req_id},
            headers={"X-Request-ID": req_id},
        )
    response.headers["X-Request-ID"] = req_id
    response.headers["X-Content-Type-Options"] = "nosniff"
    response.headers["X-Frame-Options"] = "SAMEORIGIN"
    response.headers["Referrer-Policy"] = "strict-origin-when-cross-origin"
    response.headers["X-Permitted-Cross-Domain-Policies"] = "none"
    response.headers["Cross-Origin-Opener-Policy"] = "same-origin"
    response.headers["Permissions-Policy"] = "camera=(self), microphone=(self), geolocation=()"
    response.headers["Content-Security-Policy"] = (
        "default-src 'self'; img-src 'self' data: blob:; media-src 'self' blob:; "
        "style-src 'self' 'unsafe-inline'; script-src 'self' 'unsafe-inline' 'unsafe-eval'; "
        "connect-src 'self' ws: wss:; frame-ancestors 'self';"
    )
    if settings.ENV == "production":
        response.headers["Strict-Transport-Security"] = "max-age=63072000; includeSubDomains; preload"
    return response


# Safe media uploads mount
app.mount("/uploads", StaticFiles(directory=str(UPLOAD_DIR)), name="uploads")

# Routers
app.include_router(auth.router)
app.include_router(users.router)
app.include_router(chats.router)
app.include_router(messages.router)
app.include_router(stories.router)
app.include_router(calls.router)
app.include_router(bots.router)
app.include_router(admin.router)
app.include_router(ws.router)


@app.get("/health")
def health_check():
    try:
        with engine.connect() as conn:
            conn.execute(text("SELECT 1"))
    except Exception:
        return JSONResponse(status_code=503, content={"status": "degraded"})
    return {"status": "ok"}


@app.get("/api/v1/protocols")
def list_protocols():
    return {"protocols": PROTOCOL_REGISTRY}
