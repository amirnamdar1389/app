import logging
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
]


def ensure_schema_migrations() -> None:
    """Apply safe, idempotent schema upgrades for existing databases."""
    try:
        inspector = inspect(engine)
        existing_tables = set(inspector.get_table_names())
        with engine.begin() as conn:
            for table, col, ddl in _MIGRATIONS:
                if table not in existing_tables:
                    continue
                cols = {c["name"] for c in inspector.get_columns(table)}
                if col in cols:
                    continue
                if is_sqlite:
                    sql_ddl = ddl.replace("TIMESTAMP NULL", "DATETIME NULL")
                    conn.execute(text(f"ALTER TABLE {table} ADD COLUMN {col} {sql_ddl}"))
                else:
                    conn.execute(text(f"ALTER TABLE {table} ADD COLUMN IF NOT EXISTS {col} {ddl}"))
                logger.info("Applied schema migration: %s.%s", table, col)
    except Exception as exc:
        logger.warning("Schema migration check warning: %s", type(exc).__name__)


def get_db():
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()
