from __future__ import annotations

import os
from collections.abc import Generator
from pathlib import Path

from sqlalchemy import create_engine, event, text
from sqlalchemy.orm import DeclarativeBase, Session, sessionmaker

BACKEND_DIR = Path(__file__).resolve().parent
DEFAULT_DB_PATH = Path("/tmp/meditrack.db") if os.getenv("VERCEL") else (BACKEND_DIR / "meditrack.db")


def get_database_url() -> str:
    """Return the configured SQLite database URL."""
    return os.getenv("DATABASE_URL", f"sqlite:///{DEFAULT_DB_PATH}")


def configure_sqlite_engine(target_engine) -> None:
    """Enable SQLite foreign-key enforcement, busy timeout, and WAL mode."""
    if not str(target_engine.url).startswith("sqlite"):
        return

    @event.listens_for(target_engine, "connect")
    def _set_sqlite_pragmas(dbapi_connection, _connection_record) -> None:
        cursor = dbapi_connection.cursor()
        try:
            cursor.execute("PRAGMA foreign_keys=ON")
            cursor.execute("PRAGMA busy_timeout=5000")
            if ":memory:" not in str(target_engine.url):
                cursor.execute("PRAGMA journal_mode=WAL")
        finally:
            cursor.close()


DATABASE_URL = get_database_url()

engine = create_engine(
    DATABASE_URL,
    connect_args={"check_same_thread": False} if DATABASE_URL.startswith("sqlite") else {},
)
configure_sqlite_engine(engine)

SessionLocal = sessionmaker(autocommit=False, autoflush=False, bind=engine)


class Base(DeclarativeBase):
    """Base declarative class for MediTrack SQLAlchemy models."""


def init_db(target_engine=None) -> None:
    """Create all database tables and apply idempotent SQLite column migrations."""
    import models  # noqa: F401

    resolved_engine = target_engine or engine
    Base.metadata.create_all(bind=resolved_engine)

    if str(resolved_engine.url).startswith("sqlite"):
        with resolved_engine.begin() as conn:
            cols = {row[1] for row in conn.execute(text("PRAGMA table_info(reports)")).fetchall()}
            if cols:
                if "provider_used" not in cols:
                    conn.execute(text("ALTER TABLE reports ADD COLUMN provider_used VARCHAR(32)"))
                if "clinical_summary" not in cols:
                    conn.execute(
                        text("ALTER TABLE reports ADD COLUMN clinical_summary TEXT NOT NULL DEFAULT '[]'")
                    )


def get_db() -> Generator[Session, None, None]:
    """Yield a scoped SQLAlchemy session for FastAPI dependencies."""
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()
