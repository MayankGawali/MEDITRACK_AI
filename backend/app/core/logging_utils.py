from __future__ import annotations

import logging
import re

logger = logging.getLogger("meditrack")


def extract_http_status_code(exc: Exception) -> int | None:
    """Inspect common SDK/HTTP exception attributes for a numeric HTTP status code."""
    code = getattr(exc, "status_code", None) or getattr(exc, "code", None)
    if isinstance(code, int):
        return code
    response = getattr(exc, "response", None)
    resp_code = getattr(response, "status_code", None) if response is not None else None
    return resp_code if isinstance(resp_code, int) else None


def extract_retry_after_seconds(exc: Exception) -> float | None:
    """Extract Retry-After header seconds from an HTTP error if present and valid."""
    response = getattr(exc, "response", None)
    headers = getattr(response, "headers", None) if response is not None else None
    if headers is None:
        headers = getattr(exc, "headers", None)
    if not headers or not hasattr(headers, "get"):
        return None
    raw = headers.get("Retry-After") or headers.get("retry-after")
    if not raw:
        return None
    try:
        val = float(str(raw).strip())
        return val if val >= 0 else None
    except ValueError:
        return None


def sanitize_error_for_log(exc: Exception) -> str:
    """Format a concise failure summary while scrubbing potential API keys and tokens."""
    status = extract_http_status_code(exc)
    raw = f"{type(exc).__name__}"
    if status is not None:
        raw += f" (HTTP {status})"
    msg = re.sub(r"\s+", " ", str(exc)).strip()
    if msg:
        msg = re.sub(r"(?:gsk_|sk-or-v1-|sk-|AIza|AQ\.)[A-Za-z0-9._-]+", "[REDACTED_KEY]", msg)
        msg = re.sub(r"Bearer\s+\S+", "Bearer [REDACTED]", msg, flags=re.IGNORECASE)
        raw += f": {msg[:140]}"
    return raw
