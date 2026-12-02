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


def _ensure_columns(conn, table_name: str, column_defs: dict[str, str]) -> None:
    """Idempotently add missing columns to an existing SQLite table."""
    existing = {row[1] for row in conn.execute(text(f"PRAGMA table_info({table_name})")).fetchall()}
    if not existing:
        return
    for col_name, col_sql in column_defs.items():
        if col_name not in existing:
            conn.execute(text(f"ALTER TABLE {table_name} ADD COLUMN {col_name} {col_sql}"))


def init_db(target_engine=None) -> None:
    """Create all database tables and apply idempotent SQLite column migrations."""
    import models  # noqa: F401

    resolved_engine = target_engine or engine
    if resolved_engine.url.drivername.startswith("sqlite"):
        db_file = resolved_engine.url.database
        if db_file and db_file != ":memory:":
            Path(db_file).resolve().parent.mkdir(parents=True, exist_ok=True)
    Base.metadata.create_all(bind=resolved_engine)

    if str(resolved_engine.url).startswith("sqlite"):
        with resolved_engine.begin() as conn:
            _ensure_columns(
                conn,
                "reports",
                {
                    "report_name": "VARCHAR NOT NULL DEFAULT 'Laboratory Report'",
                    "report_type": "VARCHAR(120) NOT NULL DEFAULT 'General Lab Panel'",
                    "collection_date": "VARCHAR(10)",
                    "test_date": "VARCHAR(10)",
                    "verification_date": "VARCHAR(10)",
                    "date_source": "VARCHAR(32) NOT NULL DEFAULT 'report_date'",
                    "date_confidence": "FLOAT NOT NULL DEFAULT 0.95",
                    "requires_date_confirmation": "BOOLEAN NOT NULL DEFAULT 0",
                    "detected_dates_json": "TEXT NOT NULL DEFAULT '[]'",
                    "file_hash": "VARCHAR(64)",
                    "report_fingerprint": "VARCHAR(64)",
                    "provider_used": "VARCHAR(32)",
                    "clinical_summary": "TEXT NOT NULL DEFAULT '[]'",
                    "source_type": "VARCHAR(32) NOT NULL DEFAULT 'digital_pdf'",
                    "quality_score": "INTEGER NOT NULL DEFAULT 100",
                    "quality_issues": "TEXT NOT NULL DEFAULT '[]'",
                    "verification_status": "VARCHAR(32) NOT NULL DEFAULT 'verified'",
                    "tags": "TEXT NOT NULL DEFAULT '[]'",
                },
            )
            _ensure_columns(
                conn,
                "biomarker_readings",
                {
                    "extraction_confidence": "FLOAT NOT NULL DEFAULT 0.95",
                    "original_value": "FLOAT",
                    "original_unit": "VARCHAR",
                    "is_user_corrected": "BOOLEAN NOT NULL DEFAULT 0",
                    "rule_version": "VARCHAR(32) NOT NULL DEFAULT '2026.12.0'",
                },
            )


def get_db() -> Generator[Session, None, None]:
    """Yield a scoped SQLAlchemy session for FastAPI dependencies."""
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()
