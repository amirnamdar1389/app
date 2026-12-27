import logging
import time
from sqlalchemy import create_engine, event, inspect, text
from sqlalchemy.orm import declarative_base, sessionmaker
from .config import settings

logger = logging.getLogger("zirra.db")

db_url = settings.DATABASE_URL
if db_url.startswith("postgres://"):
    db_url = "postgresql://" + db_url[len("postgres://"):]

is_sqlite = db_url.startswith("sqlite")

engine = create_engine(
    db_url,
    connect_args={"check_same_thread": False} if is_sqlite else {"connect_timeout": 10},
    pool_pre_ping=not is_sqlite,
    pool_size=10 if not is_sqlite else 5,
    max_overflow=20 if not is_sqlite else 10,
    future=True,
)

if is_sqlite:
    @event.listens_for(engine, "connect")
    def _set_sqlite_pragma(dbapi_connection, _connection_record):
        cursor = dbapi_connection.cursor()
        cursor.execute("PRAGMA journal_mode=WAL;")
        cursor.execute("PRAGMA foreign_keys=ON;")
        cursor.close()

SessionLocal = sessionmaker(autocommit=False, autoflush=False, bind=engine, future=True)
Base = declarative_base()


# Idempotent column additions so upgrading an older PostgreSQL/SQLite server
# NEVER crashes with UndefinedColumn / OperationalError (HTTP 500/502).
_MIGRATIONS = [
    ("chats", "auto_delete_sec", "INTEGER DEFAULT 0 NOT NULL"),
    ("messages", "expires_at", "TIMESTAMP NULL"),
    ("messages", "scheduled_for", "TIMESTAMP NULL"),
    ("messages", "is_silent", "BOOLEAN DEFAULT FALSE NOT NULL"),
    ("messages", "encryption_meta", "TEXT DEFAULT ''"),
    ("audit_logs", "prev_hash", "VARCHAR(64) DEFAULT ''"),
    ("audit_logs", "entry_hash", "VARCHAR(64) DEFAULT ''"),
    ("users", "privacy_stories", "VARCHAR(16) DEFAULT 'everyone'"),
    # v12 additions
    ("users", "email", "VARCHAR(160) NULL"),
    ("users", "is_premium", "BOOLEAN DEFAULT FALSE NOT NULL"),
    ("users", "premium_until", "TIMESTAMP NULL"),
    ("users", "dnd_start", "VARCHAR(8) DEFAULT '' NOT NULL"),
    ("users", "dnd_end", "VARCHAR(8) DEFAULT '' NOT NULL"),
    ("chats", "invite_expires_at", "TIMESTAMP NULL"),
    ("chats", "rules", "TEXT DEFAULT '' NOT NULL"),
    ("chats", "welcome_message", "TEXT DEFAULT '' NOT NULL"),
    ("chats", "auto_approve", "BOOLEAN DEFAULT TRUE NOT NULL"),
    ("chats", "anti_spam_enabled", "BOOLEAN DEFAULT FALSE NOT NULL"),
    ("chats", "max_members", "INTEGER DEFAULT 200000 NOT NULL"),
    ("chats", "linked_chat_id", "INTEGER NULL"),
    ("stories", "is_highlight", "BOOLEAN DEFAULT FALSE NOT NULL"),
    ("stories", "audience", "VARCHAR(24) DEFAULT 'everybody' NOT NULL"),
]


def ensure_schema_migrations() -> None:
    """
    Deadlock-free, idempotent schema upgrades for existing PostgreSQL/SQLite databases.
    Inspects schema on the SAME connection and uses short lock_timeout per ALTER TABLE
    so startup NEVER hangs or crashes waiting for a second pooled connection.
    """
    try:
        with engine.connect() as conn:
            insp = inspect(conn)
            existing_tables = set(insp.get_table_names())
            table_cols = {
                t: {c["name"] for c in insp.get_columns(t)}
                for t in {m[0] for m in _MIGRATIONS}
                if t in existing_tables
            }
    except Exception as exc:
        logger.warning("Schema inspection skipped: %s", type(exc).__name__)
        return

    for table, col, ddl in _MIGRATIONS:
        if table not in table_cols or col in table_cols[table]:
            continue
        try:
            with engine.begin() as conn:
                if is_sqlite:
                    sql_ddl = ddl.replace("TIMESTAMP NULL", "DATETIME NULL")
                    conn.execute(text(f"ALTER TABLE {table} ADD COLUMN {col} {sql_ddl}"))
                else:
                    conn.execute(text("SET LOCAL lock_timeout = '3s'"))
                    conn.execute(text(f"ALTER TABLE {table} ADD COLUMN IF NOT EXISTS {col} {ddl}"))
            logger.info("Applied schema migration: %s.%s", table, col)
        except Exception as exc:
            logger.warning("Migration %s.%s warning: %s", table, col, type(exc).__name__)


def sync_postgres_sequences() -> None:
    """Keep PostgreSQL SERIAL sequences aligned across all tables after seeding/migrations."""
    if is_sqlite:
        return
    tables = (
        "users",
        "user_sessions",
        "otp_codes",
        "contacts",
        "chats",
        "chat_members",
        "messages",
        "chat_folders",
        "message_reactions",
        "polls",
        "poll_options",
        "poll_votes",
        "stories",
        "story_views",
        "bots",
        "bot_updates",
        "ads",
        "reports",
        "call_logs",
        "audit_logs",
    )
    for table in tables:
        try:
            with engine.begin() as conn:
                conn.execute(
                    text(
                        f"SELECT setval(pg_get_serial_sequence('{table}', 'id'), "
                        f"COALESCE((SELECT MAX(id) FROM {table}), 1), true)"
                    )
                )
        except Exception:
            pass


def wait_for_db(max_attempts: int = 10, delay_sec: float = 2.0) -> bool:
    for attempt in range(1, max_attempts + 1):
        try:
            with engine.connect() as conn:
                conn.execute(text("SELECT 1"))
            return True
        except Exception as exc:
            logger.warning("DB not ready (%s/%s): %s", attempt, max_attempts, type(exc).__name__)
            time.sleep(delay_sec)
    return False


def get_db():
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()
