from __future__ import annotations

import logging
import random
import time
from typing import Any, TypeVar

from pydantic import BaseModel

from app.core.config import (
    GEMINI_EXPLANATION_MODEL,
    GEMINI_EXTRACTION_MODEL,
    MAX_RETRIES_429,
    get_gemini_api_key,
    is_gemini_key_configured,
)
from app.core.logging_utils import (
    extract_http_status_code,
    extract_retry_after_seconds,
    sanitize_error_for_log,
)

try:
    from google import genai
    from google.genai import types as genai_types
except ImportError:  # pragma: no cover - surfaced clearly at runtime if dependency is absent
    genai = None  # type: ignore[assignment]
    genai_types = None  # type: ignore[assignment]

logger = logging.getLogger("meditrack.ai")

SchemaT = TypeVar("SchemaT", bound=BaseModel)

MAX_BACKOFF_SECONDS = 12.0
BASE_BACKOFF_SECONDS = 1.0


class GeminiUnavailableError(RuntimeError):
    """Raised when Gemini fails after bounded retries or is not configured."""

    def __init__(self, providers_tried: list[str] | None = None) -> None:
        self.error = "Gemini LLM busy or unavailable, try again in 1 min"
        self.providers_tried = list(providers_tried or ["gemini"])
        super().__init__(self.error)


def compute_backoff_seconds(attempt: int, retry_after: float | None = None) -> float:
    """
    Compute bounded exponential backoff with full jitter for HTTP 429 retries.
    Respects Retry-After header when present and capped to MAX_BACKOFF_SECONDS.
    """
    if retry_after is not None and retry_after >= 0:
        return min(retry_after, MAX_BACKOFF_SECONDS)
    exp = min(BASE_BACKOFF_SECONDS * (2 ** attempt), MAX_BACKOFF_SECONDS)
    jitter = random.uniform(0.0, min(0.5 * exp, 2.0))
    return min(exp + jitter, MAX_BACKOFF_SECONDS)


def _is_retryable_error(exc: Exception) -> tuple[bool, bool]:
    """Return (should_retry, is_rate_limit_429)."""
    status = extract_http_status_code(exc)
    if status == 429:
        return True, True
    if status in {500, 502, 503, 504}:
        return True, False
    name = type(exc).__name__.lower()
    if "connection" in name or "timeout" in name or "unavailable" in name:
        return True, False
    return False, False


def build_genai_client(api_key: str) -> Any:
    """Construct a Google GenAI SDK client."""
    if genai is None:
        raise RuntimeError(
            "google-genai SDK is not installed. Install backend/requirements.txt."
        )
    return genai.Client(api_key=api_key)


def call_gemini_structured(
    *,
    contents: Any,
    system_instruction: str,
    schema_cls: type[SchemaT],
    model: str | None = None,
    temperature: float = 0.0,
    max_retries_429: int = MAX_RETRIES_429,
) -> tuple[SchemaT, str]:
    """
    Execute a structured Gemini generation call using the google-genai SDK
    with Pydantic response_schema and bounded exponential backoff + jitter on 429.
    """
    if not is_gemini_key_configured():
        logger.warning("[gemini] failed: GEMINI_API_KEY not configured")
        raise GeminiUnavailableError(["gemini"])

    resolved_model = model or GEMINI_EXTRACTION_MODEL
    api_key = get_gemini_api_key()
    client = build_genai_client(api_key)

    config_kwargs: dict[str, Any] = {
        "system_instruction": system_instruction,
        "temperature": temperature,
        "response_mime_type": "application/json",
        "response_schema": schema_cls,
    }
    config = (
        genai_types.GenerateContentConfig(**config_kwargs)
        if genai_types is not None
        else config_kwargs
    )

    last_exc: Exception | None = None
    max_429 = max(0, min(max_retries_429, MAX_RETRIES_429))

    for attempt in range(max_429 + 1):
        try:
            response = client.models.generate_content(
                model=resolved_model,
                contents=contents,
                config=config,
            )
            parsed = getattr(response, "parsed", None)
            if isinstance(parsed, schema_cls):
                return parsed, "gemini"
            if isinstance(parsed, dict):
                return schema_cls.model_validate(parsed), "gemini"

            raw_text = getattr(response, "text", None)
            if not isinstance(raw_text, str) or not raw_text.strip():
                raise ValueError("Empty structured response from Gemini.")
            return schema_cls.model_validate_json(raw_text), "gemini"
        except Exception as exc:
            last_exc = exc
            should_retry, is_429 = _is_retryable_error(exc)
            max_allowed = max_429 if is_429 else 1
            if should_retry and attempt < max_allowed:
                delay = compute_backoff_seconds(
                    attempt,
                    retry_after=extract_retry_after_seconds(exc) if is_429 else None,
                )
                time.sleep(delay)
                continue
            break

    logger.warning(
        "[gemini] failed (%s): %s",
        resolved_model,
        sanitize_error_for_log(last_exc or RuntimeError("Unknown error")),
    )
    raise GeminiUnavailableError(["gemini"])


def build_image_part(image_bytes: bytes, mime_type: str = "image/jpeg") -> Any:
    """Create a google-genai Part from raw image bytes."""
    if genai_types is not None and hasattr(genai_types, "Part"):
        return genai_types.Part.from_bytes(data=image_bytes, mime_type=mime_type)
    return {"mime_type": mime_type, "data": image_bytes}


def get_extraction_model_name() -> str:
    return GEMINI_EXTRACTION_MODEL


def get_explanation_model_name() -> str:
    return GEMINI_EXPLANATION_MODEL
