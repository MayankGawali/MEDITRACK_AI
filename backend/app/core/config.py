from __future__ import annotations

import os
from pathlib import Path

from dotenv import load_dotenv

BACKEND_DIR = Path(__file__).resolve().parents[2]
load_dotenv(BACKEND_DIR / ".env", override=False)

def get_cors_allow_origins() -> list[str]:
    """Return allowed CORS origins, defaulting strictly to http://localhost:3000."""
    raw = os.getenv("CORS_ALLOW_ORIGINS", "").strip()
    if not raw:
        return ["http://localhost:3000"]
    origins: list[str] = []
    for item in raw.split(","):
        cleaned = item.strip().rstrip("/")
        if not cleaned or cleaned == "*":
            continue
        if cleaned not in origins:
            origins.append(cleaned)
    return origins or ["http://localhost:3000"]


CORS_ALLOW_ORIGINS: list[str] = get_cors_allow_origins()

GEMINI_EXTRACTION_MODEL: str = (
    os.getenv("GEMINI_EXTRACTION_MODEL", "gemini-3.8-flash").strip() or "gemini-3.8-flash"
)
GEMINI_EXPLANATION_MODEL: str = (
    os.getenv("GEMINI_EXPLANATION_MODEL", "gemini-3.5-flash-lite").strip() or "gemini-3.5-flash-lite"
)

APINEX_BASE_URL: str = (
    os.getenv("APINEX_BASE_URL", "https://api.apinex.bond/v1").strip().rstrip("/")
    or "https://api.apinex.bond/v1"
)

APINEX_MODELS: tuple[str, ...] = (
    "free/gemini-4-hydrogen",
    "free/glm-5.3",
    "free/glm-5.3-flashx",
    "free/gpt-6-luna",
    "free/deepseek-v4-flash-0731",
    "free/deepseek-v4-pro-0813",
    "free/deepseek-v4.1-flash",
)

ALLOWED_EXTENSIONS = frozenset({".pdf", ".jpg", ".jpeg", ".png"})
MAX_FILE_SIZE_BYTES = 10 * 1024 * 1024  # 10 MB
MAX_SCAN_PAGES = 5
MAX_VISION_IMAGE_WIDTH = 1500
VISION_JPEG_QUALITY = 82
SELECTABLE_TEXT_THRESHOLD = 50
PROVIDER_TIMEOUT_SECONDS = 30.0
MAX_RETRIES_429 = 3
HEADER_CROP_FRACTION = 0.15

KEY_PLACEHOLDERS = frozenset({
    "",
    "your_key_here",
    "your_groq_key_here",
    "your_gemini_key_here",
    "your_apinex_key_here",
    "your_openrouter_key_here",
})


def is_mock_ai_enabled() -> bool:
    """Return True when offline deterministic MOCK_AI mode is enabled."""
    return os.getenv("MOCK_AI", "false").strip().lower() in {"1", "true", "yes"}


def is_gemini_key_configured() -> bool:
    """Return True when GEMINI_API_KEY holds a non-placeholder value."""
    val = os.getenv("GEMINI_API_KEY", "").strip()
    return bool(val) and val.lower() not in KEY_PLACEHOLDERS


def get_gemini_api_key() -> str:
    """Return the configured GEMINI_API_KEY from environment."""
    return os.getenv("GEMINI_API_KEY", "").strip()


def is_apinex_key_configured() -> bool:
    """Return True when APINEX_API_KEY holds a non-placeholder value."""
    val = os.getenv("APINEX_API_KEY", "").strip()
    return bool(val) and val.lower() not in KEY_PLACEHOLDERS


def get_apinex_api_key() -> str:
    """Return the configured APINEX_API_KEY from environment."""
    return os.getenv("APINEX_API_KEY", "").strip()


def get_upload_dir() -> Path:
    """Return and ensure the resolved local uploads directory."""
    default_dir = Path("/tmp/uploads") if os.getenv("VERCEL") else (BACKEND_DIR / "uploads")
    upload_dir = Path(os.getenv("UPLOAD_DIR", str(default_dir))).resolve()
    upload_dir.mkdir(parents=True, exist_ok=True)
    return upload_dir
