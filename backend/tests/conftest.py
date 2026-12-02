from __future__ import annotations

import sys
from pathlib import Path

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker

BACKEND_DIR = Path(__file__).resolve().parents[1]
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

from database import Base, get_db  # noqa: E402
from main import app  # noqa: E402


@pytest.fixture()
def isolated_env(tmp_path: Path, monkeypatch: pytest.MonkeyPatch):
    """Configure isolated SQLite DB, upload dir, and MOCK_AI=true per test."""
    db_path = tmp_path / "test_meditrack.db"
    upload_dir = tmp_path / "uploads"
    upload_dir.mkdir(parents=True, exist_ok=True)

    monkeypatch.setenv("MOCK_AI", "true")
    monkeypatch.delenv("APINEX_API_KEY", raising=False)
    monkeypatch.setenv("UPLOAD_DIR", str(upload_dir))
    monkeypatch.setenv("DATABASE_URL", f"sqlite:///{db_path}")

    test_engine = create_engine(
        f"sqlite:///{db_path}",
        connect_args={"check_same_thread": False},
    )
    TestingSessionLocal = sessionmaker(autocommit=False, autoflush=False, bind=test_engine)
    Base.metadata.create_all(bind=test_engine)

    def override_get_db():
        db = TestingSessionLocal()
        try:
            yield db
        finally:
            db.close()

    monkeypatch.setattr("main.init_db", lambda: Base.metadata.create_all(bind=test_engine))
    app.dependency_overrides[get_db] = override_get_db
    yield {"db_path": db_path, "upload_dir": upload_dir}
    app.dependency_overrides.clear()
    test_engine.dispose()


@pytest.fixture()
def client(isolated_env) -> TestClient:
    """Return a FastAPI TestClient wired to the isolated test DB."""
    with TestClient(app) as test_client:
        yield test_client
