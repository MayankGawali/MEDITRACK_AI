from __future__ import annotations

import base64
import json
import logging
import math
import os
import re
import uuid
from dataclasses import dataclass
from datetime import date, datetime
from pathlib import Path
from typing import Any

import pymupdf as fitz
from dotenv import load_dotenv
from openai import OpenAI
from pydantic import BaseModel, Field, field_validator

from clinical_engine import FLAGGED_STATUSES, EvaluatedReading, evaluate_reading

BACKEND_DIR = Path(__file__).resolve().parent
load_dotenv(BACKEND_DIR / ".env", override=False)

logger = logging.getLogger("meditrack.extractor")

ALLOWED_EXTENSIONS = frozenset({".pdf", ".jpg", ".jpeg", ".png"})
MAX_FILE_SIZE_BYTES = 10 * 1024 * 1024  # 10 MB
MAX_SCAN_PAGES = 5
MAX_VISION_IMAGE_WIDTH = 1500
VISION_JPEG_QUALITY = 82
SELECTABLE_TEXT_THRESHOLD = 50
PROVIDER_TIMEOUT_SECONDS = 30.0
MAX_RETRIES_PER_PROVIDER = 1
HEADER_CROP_FRACTION = 0.15

_KEY_PLACEHOLDERS = frozenset({
    "",
    "your_key_here",
    "your_groq_key_here",
    "your_gemini_key_here",
    "your_openrouter_key_here",
})

EDUCATIONAL_DISCLAIMER = (
    "Educational use only — not a medical diagnosis. Biomarker interpretations "
    "and questions are informational only; always consult a qualified healthcare "
    "professional regarding laboratory results."
)

# Line-level PII triggers (matched at start of line or as labeled header keys).
_PII_LINE_START_RE = re.compile(
    r"^\s*(?:"
    r"patient(?:'s)?\s*(?:name|age|sex|gender|dob|phone|mobile|email|address|contact|details|info|id)|"
    r"pt\.?\s*(?:name|id|details)|"
    r"(?:mr|mrs|ms|master)\.\s+[a-z]|"
    r"name|address|uhid|lab\s*id|patient\s*id|mrn|"
    r"reg(?:istration)?\.?\s*(?:no|number|id)|accession\s*(?:no|number|id)|barcode|order\s*id|visit\s*id|sample\s*id|"
    r"bill\s*(?:no|id)|receipt\s*(?:no|id)|invoice\s*(?:no|id)|pin\s*code|"
    r"ref(?:erred)?\.?\s*by|consultant\s*[:\-]|collection\s*(?:cent(?:re|er)|at)|collected\s*at|"
    r"age(?:\s*/\s*(?:sex|gender))?|sex|gender|dob|date\s*of\s*birth|"
    r"phone|mobile|tel|contact|email|aadhaar|pan|passport"
    r")\b(?:\s*[:\-].*|\s+.*)?$",
    re.IGNORECASE,
)
_PII_INLINE_KEY_RE = re.compile(
    r"\b(?:patient\s*name|pt\.?\s*name|uhid|mrn|lab\s*id|reg(?:istration)?\.?\s*(?:no|id)|"
    r"order\s*id|visit\s*id|ref(?:erred)?\.?\s*by|address)\s*[:\-]\s*[^|\n;]+",
    re.IGNORECASE,
)
_PRESERVE_DATE_LINE_RE = re.compile(
    r"^\s*(?:report\s*date|sample\s*date|collected\s*(?:on|date)|tested\s*(?:on|date)|date)\b",
    re.IGNORECASE,
)

# Regex-level PII patterns applied to surviving lines.
_EMAIL_RE = re.compile(r"\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b")
_INDIAN_PHONE_RE = re.compile(
    r"(?:\+91[\s-]?\d(?:[\s-]?\d){9}(?!\d)"
    r"|(?<!\d)0[6-9]\d{9}(?!\d)"
    r"|(?<!\d)[6-9]\d{4}[\s-]?\d{5}(?!\d))"
)
_GOV_ID_12_RE = re.compile(r"(?<!\d)\d{4}[\s-]?\d{4}[\s-]?\d{4}(?!\d)")
_PAN_RE = re.compile(r"\b[A-Z]{5}\d{4}[A-Z]\b")

_NON_NUMERIC_VALUE_TOKENS = frozenset({
    "nil",
    "absent",
    "negative",
    "non-reactive",
    "nonreactive",
    "non reactive",
    "reactive",
    "positive",
    "trace",
    "borderline",
    "normal",
    "na",
    "n/a",
    "none",
    "nd",
    "not detected",
    "not done",
    "pending",
    "-",
    "--",
    "---",
})


def parse_numeric_value(raw: Any) -> float | None:
    """
    Parse a numeric biomarker measurement or bound, stripping thousands commas
    and common lab flags (*, H, L, High, Low, Critical). Returns None for
    qualitative text like 'Nil' or 'Borderline'.
    """
    if raw is None or isinstance(raw, bool):
        return None
    if isinstance(raw, (int, float)):
        val = float(raw)
        return val if math.isfinite(val) else None
    if not isinstance(raw, str):
        return None

    text = raw.strip()
    if not text:
        return None

    lowered = re.sub(r"\s+", " ", text).lower()
    if lowered in _NON_NUMERIC_VALUE_TOKENS:
        return None

    # Censored below/above detection limit strings in measured values cannot be scored numerically.
    if text[0] in {"<", ">", "≤", "≥"}:
        return None

    cleaned = re.sub(r"^[*!^\s]+", "", text)
    cleaned = re.sub(
        r"(?:\s*[\[(]?(?:high|low|critical|borderline|abnormal|flag|[hl*!^]+)[\])]?)+\s*$",
        "",
        cleaned,
        flags=re.IGNORECASE,
    ).strip()
    cleaned = cleaned.replace(",", "")
    if not re.fullmatch(r"[-+]?\d+(?:\.\d+)?", cleaned):
        return None
    val = float(cleaned)
    return val if math.isfinite(val) else None


class ExtractionInputError(ValueError):
    """Raised when uploaded file type, size, or structure is invalid."""

    def __init__(self, message: str, status_code: int = 400) -> None:
        super().__init__(message)
        self.status_code = status_code


class ExtractionProviderError(RuntimeError):
    """Raised when cloud extraction fails after sequential provider fallback."""

    def __init__(self, message: str, status_code: int = 502) -> None:
        super().__init__(message)
        self.status_code = status_code


class AllProvidersFailedError(ExtractionProviderError):
    """Raised when all configured cloud LLM providers fail sequentially."""

    def __init__(self, providers_tried: list[str]) -> None:
        self.error = "All 3 LLMs busy, try again in 1 min"
        self.providers_tried = list(providers_tried)
        super().__init__(self.error, status_code=503)


@dataclass(frozen=True)
class ProviderSpec:
    """Configuration for a single OpenAI-compatible chat completions provider."""

    name: str
    base_url: str
    env_key: str
    model: str


class ExtractedReadingItem(BaseModel):
    """Raw biomarker reading extracted from a report (zero LLM status math)."""

    raw_name: str
    value: float | None = None
    unit: str = ""
    ref_min: float | None = None
    ref_max: float | None = None

    @field_validator("raw_name", "unit", mode="before")
    @classmethod
    def _coerce_text_fields(cls, value: Any) -> str:
        return "" if value is None else str(value).strip()

    @field_validator("value", "ref_min", "ref_max", mode="before")
    @classmethod
    def _coerce_numeric_fields(cls, value: Any) -> float | None:
        return parse_numeric_value(value)


class ExtractedReportSchema(BaseModel):
    """Structured extraction output returned by gemini-3.8-flash."""

    lab_name: str | None = None
    report_date: str | None = None
    readings: list[ExtractedReadingItem] = Field(default_factory=list)


class ReadingExplanationItem(BaseModel):
    """Educational explanation and doctor questions for one flagged biomarker."""

    index: int
    explanation: str
    doctor_questions: list[str] = Field(default_factory=list)


class BatchExplanationSchema(BaseModel):
    """Structured explanation and cross-marker clinical summary output."""

    items: list[ReadingExplanationItem] = Field(default_factory=list)
    clinical_summary: list[str] = Field(default_factory=list)


@dataclass
class ProcessedReading:
    """Evaluated reading enriched with optional explanation for flagged statuses."""

    evaluated: EvaluatedReading
    explanation: str | None
    doctor_questions: list[str]


@dataclass
class ProcessedReportResult:
    """Complete processed report payload ready for DB persistence and API response."""

    stored_filename: str
    report_date: str
    date_inferred: bool
    lab_name: str
    disclaimer: str
    critical_alerts: list[str]
    readings: list[ProcessedReading]
    provider_used: str = "mock"
    clinical_summary: list[str] = None  # type: ignore[assignment]

    def __post_init__(self) -> None:
        if self.clinical_summary is None:
            self.clinical_summary = []


def is_mock_ai_enabled() -> bool:
    """Return True when offline deterministic MOCK_AI mode is enabled."""
    return os.getenv("MOCK_AI", "false").strip().lower() in {"1", "true", "yes"}


def get_upload_dir() -> Path:
    """Return and ensure the resolved local uploads directory."""
    upload_dir = Path(os.getenv("UPLOAD_DIR", str(BACKEND_DIR / "uploads"))).resolve()
    upload_dir.mkdir(parents=True, exist_ok=True)
    return upload_dir


def _has_valid_file_signature(ext: str, file_bytes: bytes) -> bool:
    """Verify magic-byte signatures match the declared file extension."""
    if ext == ".pdf":
        # Allow optional BOM or leading whitespace before PDF header.
        return file_bytes.lstrip(b" \t\r\n\xef\xbb\xbf").startswith(b"%PDF-")
    if ext == ".png":
        return file_bytes.startswith(b"\x89PNG\r\n\x1a\n")
    if ext in {".jpg", ".jpeg"}:
        return file_bytes.startswith(b"\xff\xd8\xff")
    return False


def validate_and_save_upload(filename: str | None, file_bytes: bytes) -> tuple[Path, str]:
    """Validate extension, size, and signature, then write bytes to a temporary UUID file."""
    ext = Path(filename or "").suffix.lower()
    if ext not in ALLOWED_EXTENSIONS:
        raise ExtractionInputError(
            "Unsupported file type. Allowed extensions: .pdf, .jpg, .jpeg, .png.",
            status_code=400,
        )
    if not file_bytes:
        raise ExtractionInputError("Uploaded file is empty.", status_code=400)
    if len(file_bytes) > MAX_FILE_SIZE_BYTES:
        raise ExtractionInputError(
            "Uploaded file exceeds the 10 MB maximum limit.",
            status_code=413,
        )
    if not _has_valid_file_signature(ext, file_bytes):
        raise ExtractionInputError(
            "Uploaded file content does not match the declared PDF or image format.",
            status_code=400,
        )

    upload_dir = get_upload_dir()
    safe_name = f"{uuid.uuid4().hex}{ext}"
    dest_path = (upload_dir / safe_name).resolve()
    if not dest_path.is_relative_to(upload_dir):
        raise ExtractionInputError("Invalid upload destination path.", status_code=400)

    dest_path.write_bytes(file_bytes)
    return dest_path, safe_name


def redact_pii(text: str) -> str:
    """
    Strip PII header lines and inline PII patterns before cloud dispatch.

    Deletes patient demographic lines, preserves clinical date lines (scrubbing any
    co-located inline identifiers), and redacts emails, phone numbers, Aadhaar, and PAN.
    """
    if not text:
        return ""

    kept_lines: list[str] = []
    for raw_line in text.splitlines():
        if _PRESERVE_DATE_LINE_RE.match(raw_line):
            cleaned = _PII_INLINE_KEY_RE.sub("[REDACTED]", raw_line)
        else:
            if _PII_LINE_START_RE.match(raw_line):
                continue
            cleaned = _PII_INLINE_KEY_RE.sub("[REDACTED]", raw_line)
            if cleaned.strip() == "[REDACTED]":
                continue
        cleaned = _EMAIL_RE.sub("[REDACTED_EMAIL]", cleaned)
        cleaned = _INDIAN_PHONE_RE.sub("[REDACTED_PHONE]", cleaned)
        cleaned = _GOV_ID_12_RE.sub("[REDACTED_ID]", cleaned)
        cleaned = _PAN_RE.sub("[REDACTED_ID]", cleaned)
        kept_lines.append(cleaned)
    return "\n".join(kept_lines)


def _parse_single_date_token(candidate: str) -> str | None:
    """Parse supported ISO and Indian date formats into YYYY-MM-DD."""
    if not candidate:
        return None
    text = re.sub(r"\s+", " ", candidate.strip())
    formats = (
        "%Y-%m-%d",
        "%d-%m-%Y",
        "%d/%m/%Y",
        "%d %b %Y",
        "%d-%b-%Y",
        "%d %B %Y",
    )
    for fmt in formats:
        try:
            parsed = datetime.strptime(text, fmt)
            return parsed.date().isoformat()
        except ValueError:
            continue
    return None


def extract_date_from_text(text: str) -> str | None:
    """Find and normalize the first valid report date from report text."""
    if not text:
        return None

    date_pattern = (
        r"(?:\d{4}-\d{2}-\d{2}"
        r"|\d{1,2}[-/]\d{1,2}[-/]\d{4}"
        r"|\d{1,2}[-\s][A-Za-z]{3,9}[-\s]\d{4})"
    )
    # Prioritize explicitly labeled report/sample dates before general date tokens.
    labeled_re = re.compile(
        rf"(?:report\s*date|sample\s*date|collected\s*(?:on|date)|tested\s*(?:on|date)|date)\s*[:\-]?\s*({date_pattern})",
        re.IGNORECASE,
    )
    for match in labeled_re.finditer(text):
        normalized = _parse_single_date_token(match.group(1))
        if normalized:
            return normalized

    for match in re.finditer(date_pattern, text):
        normalized = _parse_single_date_token(match.group(0))
        if normalized:
            return normalized

    return None


def resolve_report_date(
    extracted_date: str | None,
    redacted_text: str,
    original_filename: str | None,
    today: date | None = None,
) -> tuple[str, bool]:
    """
    Resolve ISO YYYY-MM-DD date with fallback chain:
      1. Report header date -> date_inferred = False
      2. YYYY-MM-DD in filename -> date_inferred = False
      3. Today's upload date -> date_inferred = True
    """
    for candidate in (extracted_date, extract_date_from_text(redacted_text)):
        if candidate:
            parsed = _parse_single_date_token(candidate) or extract_date_from_text(candidate)
            if parsed:
                return parsed, False

    if original_filename:
        fname_match = re.search(r"(?<!\d)(\d{4}-\d{2}-\d{2})(?!\d)", original_filename)
        if fname_match:
            parsed = _parse_single_date_token(fname_match.group(1))
            if parsed:
                return parsed, False

    fallback_date = (today or date.today()).isoformat()
    return fallback_date, True


def crop_image_header(image_bytes: bytes, filetype: str) -> bytes:
    """
    Crop out the top 15% header band at native pixel resolution.
    Decoding via fitz.Pixmap and re-encoding as PNG also strips EXIF metadata.
    """
    _ = filetype  # PyMuPDF auto-detects PNG/JPEG bytes; extension is validated upfront.
    try:
        orig = fitz.Pixmap(image_bytes)
    except Exception as exc:
        raise ExtractionInputError("Unable to decode image file.", status_code=400) from exc

    if orig.height <= 0 or orig.width <= 0:
        raise ExtractionInputError("Image has invalid dimensions.", status_code=400)

    # Convert CMYK or exotic colorspaces to RGB so PNG export always succeeds.
    if orig.colorspace is None or orig.colorspace.n > 3:
        orig = fitz.Pixmap(fitz.csRGB, orig)

    crop_top = int(round(orig.height * HEADER_CROP_FRACTION))
    if crop_top >= orig.height:
        raise ExtractionInputError("Image height is too small to crop header.", status_code=400)

    irect = fitz.IRect(0, crop_top, orig.width, orig.height)
    cropped = fitz.Pixmap(orig.colorspace, irect, orig.alpha)
    cropped.copy(orig, irect)
    return cropped.tobytes("png")


def compress_image_for_vision(
    image_bytes: bytes,
    *,
    max_width: int = MAX_VISION_IMAGE_WIDTH,
    quality: int = VISION_JPEG_QUALITY,
) -> bytes:
    """Resize image down to max_width and compress as RGB JPEG to avoid HTTP 413 payload limits."""
    pix = fitz.Pixmap(image_bytes)
    if pix.alpha:
        pix = fitz.Pixmap(pix, 0)
    if pix.colorspace is None or pix.colorspace.n > 3:
        pix = fitz.Pixmap(fitz.csRGB, pix)
    if pix.width > max_width and pix.width > 0:
        new_height = max(1, int(round(pix.height * (max_width / pix.width))))
        pix = fitz.Pixmap(pix, max_width, new_height)
    return pix.tobytes("jpeg", jpg_quality=quality)


def render_pdf_pages_cropped(pdf_bytes: bytes, dpi: int = 150) -> list[bytes]:
    """Render up to MAX_SCAN_PAGES PDF pages (capped at MAX_VISION_IMAGE_WIDTH) with top 15% removed."""
    try:
        doc = fitz.open(stream=pdf_bytes, filetype="pdf")
    except Exception as exc:
        raise ExtractionInputError("Unable to open PDF document.", status_code=400) from exc

    cropped_pages: list[bytes] = []
    try:
        if doc.page_count < 1:
            raise ExtractionInputError("PDF document has no pages.", status_code=400)
        if doc.page_count > MAX_SCAN_PAGES:
            logger.warning("PDF exceeds scan page limit; rendering first %s pages.", MAX_SCAN_PAGES)
        for idx, page in enumerate(doc):
            if idx >= MAX_SCAN_PAGES:
                break
            rect = page.rect
            clip = fitz.Rect(0, rect.height * HEADER_CROP_FRACTION, rect.width, rect.height)
            pix = page.get_pixmap(clip=clip, dpi=dpi)
            if pix.width > MAX_VISION_IMAGE_WIDTH and pix.width > 0:
                new_height = max(1, int(round(pix.height * (MAX_VISION_IMAGE_WIDTH / pix.width))))
                pix = fitz.Pixmap(pix, MAX_VISION_IMAGE_WIDTH, new_height)
            cropped_pages.append(pix.tobytes("png"))
    finally:
        doc.close()
    return cropped_pages


def extract_pdf_selectable_text(pdf_bytes: bytes) -> str:
    """Extract selectable text across all pages of a PDF using PyMuPDF."""
    try:
        doc = fitz.open(stream=pdf_bytes, filetype="pdf")
    except Exception as exc:
        raise ExtractionInputError("Unable to parse PDF file.", status_code=400) from exc

    try:
        return "\n".join(page.get_text("text") for page in doc)
    finally:
        doc.close()


def get_provider_chain() -> list[ProviderSpec]:
    """Return the exact ordered 3-provider sequential fallback chain."""
    return [
        ProviderSpec(
            name="groq",
            base_url="https://api.groq.com/openai/v1",
            env_key="GROQ_API_KEY",
            model=os.getenv("GROQ_MODEL", "qwen/qwen3.8-27b").strip()
            or "qwen/qwen3.8-27b",
        ),
        ProviderSpec(
            name="gemini",
            base_url="https://generativelanguage.googleapis.com/v1beta/openai/",
            env_key="GEMINI_API_KEY",
            model=os.getenv("GEMINI_MODEL", "gemini-flash-lite-latest").strip()
            or "gemini-flash-lite-latest",
        ),
        ProviderSpec(
            name="openrouter",
            base_url="https://openrouter.ai/api/v1",
            env_key="OPENROUTER_API_KEY",
            model=os.getenv("OPENROUTER_MODEL", "nvidia/nemotron-3.5-super-vl:free").strip()
            or "nvidia/nemotron-3.5-super-vl:free",
        ),
    ]


def _is_key_configured(env_key: str) -> bool:
    """Return True when an API key env var holds a real non-placeholder value."""
    val = os.getenv(env_key, "").strip()
    return bool(val) and val.lower() not in _KEY_PLACEHOLDERS


def llm_health_status() -> dict[str, bool]:
    """Return boolean key availability per provider without ever returning key material."""
    return {
        "groq": _is_key_configured("GROQ_API_KEY"),
        "gemini": _is_key_configured("GEMINI_API_KEY"),
        "openrouter": _is_key_configured("OPENROUTER_API_KEY"),
        "mock_ai": is_mock_ai_enabled(),
    }


def _extract_http_status_code(exc: Exception) -> int | None:
    """Inspect common SDK/HTTP exception attributes for a numeric HTTP status code."""
    code = getattr(exc, "status_code", None) or getattr(exc, "code", None)
    if isinstance(code, int):
        return code
    response = getattr(exc, "response", None)
    resp_code = getattr(response, "status_code", None) if response is not None else None
    return resp_code if isinstance(resp_code, int) else None


def _sanitize_error_for_log(exc: Exception) -> str:
    """Format a concise provider failure summary while scrubbing potential API key tokens."""
    status = _extract_http_status_code(exc)
    raw = f"{type(exc).__name__}"
    if status is not None:
        raw += f" (HTTP {status})"
    msg = re.sub(r"\s+", " ", str(exc)).strip()
    if msg:
        msg = re.sub(r"(?:gsk_|sk-or-v1-|sk-|AIza|AQ\.)[A-Za-z0-9._-]+", "[REDACTED_KEY]", msg)
        msg = re.sub(r"Bearer\s+\S+", "Bearer [REDACTED]", msg, flags=re.IGNORECASE)
        raw += f": {msg[:140]}"
    return raw


def _build_openai_client(spec: ProviderSpec, api_key: str) -> OpenAI:
    """Construct an OpenAI-compatible client with 30s timeout and zero hidden SDK retries."""
    return OpenAI(
        base_url=spec.base_url,
        api_key=api_key,
        timeout=PROVIDER_TIMEOUT_SECONDS,
        max_retries=0,
    )


def _strip_json_fences(raw_text: str) -> str:
    """Strip reasoning blocks, markdown code fences, and extract the outermost JSON object."""
    cleaned = re.sub(r"<think>[\s\S]*?</think>", "", raw_text, flags=re.IGNORECASE).strip()
    if cleaned.startswith("```"):
        cleaned = re.sub(r"^```(?:json)?\s*", "", cleaned, flags=re.IGNORECASE)
        cleaned = re.sub(r"\s*```$", "", cleaned)
    cleaned = cleaned.strip()
    if not cleaned:
        raise ValueError("Empty JSON response.")
    if cleaned.startswith("{"):
        try:
            _, end_idx = json.JSONDecoder().raw_decode(cleaned)
            return cleaned[:end_idx]
        except json.JSONDecodeError:
            pass
    start = cleaned.find("{")
    if start != -1:
        _, end_idx = json.JSONDecoder().raw_decode(cleaned[start:])
        return cleaned[start : start + end_idx]
    raise ValueError("No JSON object found in model response.")


def _should_retry_provider_once(exc: Exception) -> bool:
    """Allow at most 1 immediate retry only on transient server/rate errors, never timeouts or auth."""
    status = _extract_http_status_code(exc)
    return status in {429, 500, 503}


def _call_openai_providers_sequentially(
    messages: list[dict[str, Any]],
    schema_cls: type[BaseModel],
    *,
    temperature: float = 0.0,
    required_key: str | None = None,
    provider_order: list[str] | None = None,
    max_retries_per_provider: int = 0,
) -> tuple[Any, str]:
    """
    Sequentially call Groq -> Gemini -> OpenRouter via OpenAI chat completions.
    On 429, 503, 500, timeout, auth/model errors, or empty JSON, logs
    '[provider] failed: [error]' and immediately advances without sleeping.
    """
    chain = get_provider_chain()
    if provider_order:
        rank = {name: idx for idx, name in enumerate(provider_order)}
        chain = sorted(chain, key=lambda s: rank.get(s.name, len(chain)))

    capped_retries = max(0, min(max_retries_per_provider, MAX_RETRIES_PER_PROVIDER))
    providers_tried: list[str] = []

    for spec in chain:
        providers_tried.append(spec.name)
        if not _is_key_configured(spec.env_key):
            logger.warning("[%s] failed: API key not configured", spec.name)
            continue

        api_key = os.getenv(spec.env_key, "").strip()
        client = _build_openai_client(spec, api_key)

        last_exc: Exception | None = None
        for attempt in range(capped_retries + 1):
            try:
                response = client.chat.completions.create(
                    model=spec.model,
                    messages=messages,
                    temperature=temperature,
                )
                choices = getattr(response, "choices", None) or []
                raw_content = getattr(choices[0].message, "content", None) if choices else None
                if not isinstance(raw_content, str) or not raw_content.strip():
                    raise ValueError("Empty completion content.")

                json_blob = _strip_json_fences(raw_content)
                parsed_obj = json.loads(json_blob)
                if not isinstance(parsed_obj, dict) or not parsed_obj:
                    raise ValueError("Empty JSON object.")
                if required_key and required_key not in parsed_obj:
                    raise ValueError(f"Missing required JSON key '{required_key}'.")

                return schema_cls.model_validate(parsed_obj), spec.name
            except Exception as exc:
                last_exc = exc
                if attempt < capped_retries and _should_retry_provider_once(exc):
                    continue
                break

        logger.warning("[%s] failed: %s", spec.name, _sanitize_error_for_log(last_exc or RuntimeError("Unknown error")))

    raise AllProvidersFailedError(providers_tried)


def _parse_range_bounds(range_str: str) -> tuple[float | None, float | None]:
    """
    Parse common reference range notations including '13.0 - 17.0', '4,000 - 11,000',
    '< 200', '< 170 mg/dL', '> 45 mg/dL', '<= 90', 'Desirable: < 200', and 'Nil'/'N/A'.
    """
    cleaned = range_str.strip()
    if cleaned.startswith("(") and cleaned.endswith(")") and cleaned.count("(") == 1 and cleaned.count(")") == 1:
        cleaned = cleaned[1:-1].strip()
    if not cleaned:
        return None, None

    lowered = cleaned.lower()
    if lowered in _NON_NUMERIC_VALUE_TOKENS:
        return None, None

    num_pat = r"([-+]?\d[\d,]*(?:\.\d+)?)"
    between = re.search(
        rf"{num_pat}\s*(?:-|to|–|—)\s*{num_pat}",
        cleaned,
        re.IGNORECASE,
    )
    if between:
        left = parse_numeric_value(between.group(1))
        right = parse_numeric_value(between.group(2))
        if left is not None and right is not None:
            return left, right

    upper_direct = re.search(rf"^(?:<=|≤|<|up\s*to)\s*{num_pat}", cleaned, re.IGNORECASE)
    if upper_direct:
        return None, parse_numeric_value(upper_direct.group(1))

    upper_labeled = re.search(
        rf"(?:desirable|optimal|normal|acceptable|reference|ref\.?)[\s:\(\-]*(?:<=|≤|<|up\s*to)\s*{num_pat}",
        cleaned,
        re.IGNORECASE,
    )
    if upper_labeled:
        return None, parse_numeric_value(upper_labeled.group(1))

    lower_direct = re.search(rf"^(?:>=|≥|>|above)\s*{num_pat}", cleaned, re.IGNORECASE)
    if lower_direct:
        return parse_numeric_value(lower_direct.group(1)), None

    lower_labeled = re.search(
        rf"(?:desirable|optimal|normal|acceptable|reference|ref\.?)[\s:\(\-]*(?:>=|≥|>|above)\s*{num_pat}",
        cleaned,
        re.IGNORECASE,
    )
    if lower_labeled:
        return parse_numeric_value(lower_labeled.group(1)), None

    # Fallback when parenthetical or standalone range has a single bound like "(< 200)".
    single_upper = re.search(rf"^\(?\s*(?:<=|≤|<)\s*{num_pat}\s*\)?$", cleaned)
    if single_upper:
        return None, parse_numeric_value(single_upper.group(1))

    single_lower = re.search(rf"^\(?\s*(?:>=|≥|>)\s*{num_pat}\s*\)?$", cleaned)
    if single_lower:
        return parse_numeric_value(single_lower.group(1)), None

    return None, None


def _mock_extract_from_redacted_text(redacted_text: str) -> ExtractedReportSchema:
    """
    Deterministically parse lab name, report date, and biomarker rows from
    PII-redacted digital PDF text when MOCK_AI=true.
    """
    lab_name = "Synthetic Diagnostic Lab"
    for line in redacted_text.splitlines():
        stripped = line.strip()
        if not stripped or stripped.startswith("[REDACTED"):
            continue
        lab_match = re.match(r"^(?:lab(?:\s*name)?|diagnostic\s*center)\s*[:\-]\s*(.+)$", stripped, re.IGNORECASE)
        if lab_match:
            lab_name = lab_match.group(1).strip()
            break
        if any(tok in stripped.lower() for tok in ("diagnostics", "pathlab", "laboratory", "clinic", "hospital")):
            lab_name = stripped
            break

    report_date = extract_date_from_text(redacted_text)
    readings: list[ExtractedReadingItem] = []

    val_pat = r"(?P<val>[-+]?\d[\d,]*(?:\.\d+)?(?:\s*[\[(]?(?:High|Low|Critical|[HL*!])[\])]?)?)"
    unit_pat = r"(?P<unit>[A-Za-z0-9%µμ/\^\.\-]+(?:\s*/\s*[A-Za-z0-9\.\^]+)?)"
    row_pipe_re = re.compile(
        rf"^(?P<name>[^|]+?)\s*\|\s*(?P<val>[^|]+?)\s*\|\s*(?P<unit>[^|]*?)\s*(?:\|\s*(?P<rng>[^|]*))?$"
    )
    row_space_re = re.compile(
        rf"^(?P<name>(?=.*[A-Za-z])[A-Za-z0-9][A-Za-z0-9\s()+\-\./]*?)(?:\t+|\s{{2,}}){val_pat}\s+{unit_pat}(?:\s+(?P<rng>.+))?$",
        re.IGNORECASE,
    )
    row_colon_re = re.compile(
        rf"^(?P<name>(?=.*[A-Za-z])[A-Za-z0-9][A-Za-z0-9\s()+\-\.,]*?)\s*:\s*{val_pat}(?:\s+{unit_pat})?(?:\s*\((?P<rng>[^)]+)\))?$"
    )

    skip_prefixes = (
        "report date",
        "sample date",
        "collected",
        "tested",
        "date",
        "lab",
        "test name",
        "parameter",
        "biomarker",
        "synthetic test fixture",
        "synthetic test report",
    )

    for raw_line in redacted_text.splitlines():
        line = raw_line.strip()
        if not line or line.lower().startswith(skip_prefixes):
            continue

        match = row_pipe_re.match(line) or row_space_re.match(line) or row_colon_re.match(line)
        if not match:
            continue

        raw_name = match.group("name").strip()
        parsed_val = parse_numeric_value(match.group("val"))
        if parsed_val is None or not raw_name:
            continue

        unit = (match.groupdict().get("unit") or "").strip()
        rng = (match.groupdict().get("rng") or "").strip()
        ref_min, ref_max = _parse_range_bounds(rng)
        readings.append(
            ExtractedReadingItem(
                raw_name=raw_name,
                value=parsed_val,
                unit=unit,
                ref_min=ref_min,
                ref_max=ref_max,
            )
        )

    return ExtractedReportSchema(
        lab_name=lab_name,
        report_date=report_date,
        readings=readings,
    )


def _mock_extract_from_scan() -> ExtractedReportSchema:
    """Deterministic biomarker payload used for image/scan path when MOCK_AI=true."""
    return ExtractedReportSchema(
        lab_name="Synthetic Scan Diagnostics",
        report_date=None,
        readings=[
            ExtractedReadingItem(
                raw_name="Haemoglobin",
                value=13.5,
                unit="g/dL",
                ref_min=13.0,
                ref_max=17.0,
            ),
            ExtractedReadingItem(
                raw_name="SGPT (ALT)",
                value=39.0,
                unit="U/L",
                ref_min=7.0,
                ref_max=40.0,
            ),
            ExtractedReadingItem(
                raw_name="Fasting Blood Sugar",
                value=108.0,
                unit="mg/dL",
                ref_min=70.0,
                ref_max=100.0,
            ),
            ExtractedReadingItem(
                raw_name="25-OH Vitamin D",
                value=45.0,
                unit="nmol/L",
                ref_min=75.0,
                ref_max=250.0,
            ),
        ],
    )


_EXTRACTION_SYSTEM_PROMPT = (
    "You are a precise clinical laboratory report parser. Extract laboratory metadata and raw "
    "numeric biomarker readings from scrubbed medical report data. Return ONLY strict valid JSON "
    "matching this exact schema:\n"
    '{"lab_name": string|null, "report_date": string|null, "readings": ['
    '{"raw_name": string, "value": number|null, "unit": string, "ref_min": number|null, "ref_max": number|null}'
    "]}\n"
    "Rules:\n"
    "- Return ONLY raw values, units, and reported reference bounds (ref_min, ref_max).\n"
    "- For single-sided upper limits like '< 170 mg/dL' or '<= 90', set ref_min=null and ref_max=170 (or 90).\n"
    "- For single-sided lower limits like '> 45 mg/dL', set ref_min=45 and ref_max=null.\n"
    "- Preserve calculated ratios/indices distinctly (e.g. 'SGOT/SGPT Ratio', 'LDL/HDL Ratio', "
    "'Total CHOL/HDL Ratio', 'BUN/Creatinine Ratio', 'Albumin/Globulin Ratio', 'Mentzer Index', 'RDWI').\n"
    "- Do NOT compute, infer, or output clinical status."
)

_EXPLANATION_SYSTEM_PROMPT = (
    "You write calm, plain-language educational summaries (2-3 sentences max) and exactly 2 concise "
    "questions for a patient to ask their doctor for each flagged biomarker provided. Do NOT diagnose, "
    "prescribe, or alter biomarker status. When 2 or more "
    "flagged biomarkers are supplied, also include a 3-bullet cross-marker pattern summary ('clinical_summary') "
    "highlighting how flagged markers group by organ panel or metabolic context without diagnosing disease "
    "or altering status. Return ONLY strict valid JSON matching:\n"
    '{"items": [{"index": integer, "explanation": string, "doctor_questions": [string, string]}], '
    '"clinical_summary": [string, string, string]}'
)


def _extract_with_llm_text(redacted_text: str) -> tuple[ExtractedReportSchema, str]:
    """Run sequential 3-provider extraction on PII-redacted text."""
    messages: list[dict[str, Any]] = [
        {"role": "system", "content": _EXTRACTION_SYSTEM_PROMPT},
        {
            "role": "user",
            "content": (
                "Extract laboratory metadata and biomarker readings from this scrubbed report text:\n\n"
                f"{redacted_text}"
            ),
        },
    ]
    return _call_openai_providers_sequentially(
        messages,
        ExtractedReportSchema,
        temperature=0.0,
        required_key="readings",
    )


def _extract_with_llm_images(cropped_images: list[bytes]) -> tuple[ExtractedReportSchema, str]:
    """Run sequential 3-provider multimodal extraction on width-capped compressed JPEG pages."""
    user_parts: list[dict[str, Any]] = [
        {
            "type": "text",
            "text": "Extract laboratory metadata and biomarker readings from these header-cropped lab report images.",
        }
    ]
    for img_bytes in cropped_images[:MAX_SCAN_PAGES]:
        compressed = compress_image_for_vision(img_bytes)
        b64 = base64.b64encode(compressed).decode("ascii")
        user_parts.append(
            {
                "type": "image_url",
                "image_url": {"url": f"data:image/jpeg;base64,{b64}"},
            }
        )

    messages: list[dict[str, Any]] = [
        {"role": "system", "content": _EXTRACTION_SYSTEM_PROMPT},
        {"role": "user", "content": user_parts},
    ]
    return _call_openai_providers_sequentially(
        messages,
        ExtractedReportSchema,
        temperature=0.0,
        required_key="readings",
    )


def _mock_generate_explanations(flagged: list[tuple[int, EvaluatedReading]]) -> dict[int, tuple[str, list[str]]]:
    """Return deterministic plain-language explanations and 2 doctor questions when MOCK_AI=true."""
    results: dict[int, tuple[str, list[str]]] = {}
    for idx, reading in flagged:
        bounds_note = (
            f"reference range {reading.ref_min}–{reading.ref_max} {reading.unit}"
            if reading.ref_min is not None and reading.ref_max is not None
            else "the reported reference interval"
        )
        explanation = (
            f"{reading.display_name} measured {reading.value:g} {reading.unit}, which falls in the "
            f"{reading.status} category relative to {bounds_note}. This summary is educational and "
            "should be reviewed with your clinician."
        )
        questions = [
            f"What factors could explain my {reading.status.lower()} {reading.display_name} result?",
            f"Should we retest {reading.display_name} or adjust anything before my next checkup?",
        ]
        results[idx] = (explanation, questions)
    return results


def _mock_generate_clinical_summary(flagged: list[tuple[int, EvaluatedReading]]) -> list[str]:
    """Generate a deterministic 3-bullet educational cross-marker synthesis when >= 2 readings are flagged."""
    if len(flagged) < 2:
        return []

    by_panel: dict[str, list[EvaluatedReading]] = {}
    for _idx, reading in flagged:
        by_panel.setdefault(reading.panel, []).append(reading)

    panel_summaries = []
    for panel_name, items in by_panel.items():
        labels = ", ".join(f"{r.display_name} ({r.status})" for r in items)
        panel_summaries.append(f"{panel_name}: {labels}")

    bullets = [
        f"Flagged panel pattern across {len(flagged)} markers: {'; '.join(panel_summaries[:3])}.",
        "Multiple out-of-range or borderline biomarkers are best interpreted together alongside recent hydration, fasting status, medications, and supplements rather than in isolation.",
        "Educational notice: share this cross-marker overview and the listed doctor questions with your physician to decide whether repeat testing or lifestyle review is helpful.",
    ]
    return bullets[:3]


def _generate_explanations_with_llm(
    flagged: list[tuple[int, EvaluatedReading]],
    *,
    preferred_provider: str | None = None,
) -> tuple[dict[int, tuple[str, list[str]]], list[str]]:
    """Generate per-reading explanations and cross-marker summary for flagged readings."""
    if not flagged:
        return {}, []

    if is_mock_ai_enabled():
        return _mock_generate_explanations(flagged), _mock_generate_clinical_summary(flagged)

    payload = [
        {
            "index": idx,
            "biomarker": r.display_name,
            "panel": r.panel,
            "value": r.value,
            "unit": r.unit,
            "ref_min": r.ref_min,
            "ref_max": r.ref_max,
            "status": r.status,
        }
        for idx, r in flagged
    ]
    messages: list[dict[str, Any]] = [
        {"role": "system", "content": _EXPLANATION_SYSTEM_PROMPT},
        {"role": "user", "content": json.dumps(payload)},
    ]

    provider_order = [preferred_provider] if preferred_provider and preferred_provider != "mock" else None
    raw_summary: list[str] = []
    try:
        batch, _used = _call_openai_providers_sequentially(
            messages,
            BatchExplanationSchema,
            temperature=0.2,
            required_key="items",
            provider_order=provider_order,
        )
        items = list(batch.items)
        raw_summary = [str(s).strip() for s in (batch.clinical_summary or []) if str(s).strip()][:3]
    except Exception as exc:
        logger.warning("Explanation generation fallback triggered: %s", type(exc).__name__)
        return _mock_generate_explanations(flagged), _mock_generate_clinical_summary(flagged)

    mapped: dict[int, tuple[str, list[str]]] = {}
    for item in items:
        explanation_text = (item.explanation or "").strip()
        if not explanation_text:
            continue
        questions = [q.strip() for q in item.doctor_questions if q and q.strip()][:2]
        while len(questions) < 2:
            questions.append("Could this reading reflect normal variation, or does it warrant follow-up?")
        mapped[item.index] = (explanation_text, questions)

    # Ensure every flagged index receives an explanation and 2 doctor questions.
    fallback = _mock_generate_explanations(flagged)
    for idx, _ in flagged:
        if idx not in mapped:
            mapped[idx] = fallback[idx]

    clinical_summary = (
        raw_summary
        if len(flagged) >= 2 and len(raw_summary) >= 2
        else _mock_generate_clinical_summary(flagged)
    )
    return mapped, clinical_summary


def process_uploaded_report(
    filename: str | None,
    file_bytes: bytes,
    consent: bool,
) -> ProcessedReportResult:
    """
    Validate, transiently stage, scrub PII, extract biomarkers via PyMuPDF + sequential
    3-provider LLM fallback (or MOCK_AI), evaluate status strictly in Python, explain
    flagged rows, and immediately delete the temporary uploaded file from disk.
    """
    if not consent:
        raise ExtractionInputError(
            "Explicit user consent is required before uploading medical documents to cloud AI.",
            status_code=400,
        )

    dest_path, stored_filename = validate_and_save_upload(filename, file_bytes)
    ext = dest_path.suffix.lower()
    redacted_text = ""

    try:
        if ext == ".pdf":
            selectable_text = extract_pdf_selectable_text(file_bytes)
            if len(selectable_text.strip()) > SELECTABLE_TEXT_THRESHOLD:
                logger.info("Processing report via digital PDF path.")
                redacted_text = redact_pii(selectable_text)
                if is_mock_ai_enabled():
                    extracted = _mock_extract_from_redacted_text(redacted_text)
                    provider_used = "mock"
                else:
                    extracted, provider_used = _extract_with_llm_text(redacted_text)
                    # Hybrid PDF fallback: if selectable header/footer text yielded zero readings, try vision crop.
                    if not extracted.readings:
                        logger.info("Digital PDF yielded zero readings; retrying via cropped PDF vision path.")
                        cropped_pages = render_pdf_pages_cropped(file_bytes)
                        extracted, provider_used = _extract_with_llm_images(cropped_pages)
            else:
                logger.info("Processing report via scanned PDF vision path.")
                cropped_pages = render_pdf_pages_cropped(file_bytes)
                if is_mock_ai_enabled():
                    extracted = _mock_extract_from_scan()
                    provider_used = "mock"
                else:
                    extracted, provider_used = _extract_with_llm_images(cropped_pages)
        else:
            logger.info("Processing report via image vision path.")
            cropped_image = crop_image_header(file_bytes, ext)
            if is_mock_ai_enabled():
                extracted = _mock_extract_from_scan()
                provider_used = "mock"
            else:
                extracted, provider_used = _extract_with_llm_images([cropped_image])

        report_date, date_inferred = resolve_report_date(
            extracted_date=extracted.report_date,
            redacted_text=redacted_text,
            original_filename=filename,
        )
        lab_name = (extracted.lab_name or "").strip() or "Unknown Lab"

        evaluated_list: list[EvaluatedReading] = []
        for item in extracted.readings:
            if item.value is None or not item.raw_name.strip():
                continue
            evaluated_list.append(
                evaluate_reading(
                    raw_name=item.raw_name,
                    value=float(item.value),
                    unit=item.unit,
                    ref_min=item.ref_min,
                    ref_max=item.ref_max,
                )
            )

        flagged_pairs = [
            (idx, reading)
            for idx, reading in enumerate(evaluated_list)
            if reading.status in FLAGGED_STATUSES
        ]
        explanations, clinical_summary = _generate_explanations_with_llm(
            flagged_pairs,
            preferred_provider=provider_used,
        )

        processed_readings: list[ProcessedReading] = []
        critical_alerts: list[str] = []

        for idx, reading in enumerate(evaluated_list):
            if reading.status == "CRITICAL":
                critical_alerts.append(
                    f"CRITICAL {reading.display_name}: {reading.value:g} {reading.unit}".strip()
                )
            if idx in explanations:
                explanation_text, questions = explanations[idx]
            else:
                explanation_text, questions = None, []
            processed_readings.append(
                ProcessedReading(
                    evaluated=reading,
                    explanation=explanation_text,
                    doctor_questions=questions,
                )
            )

        return ProcessedReportResult(
            stored_filename=stored_filename,
            report_date=report_date,
            date_inferred=date_inferred,
            lab_name=lab_name,
            disclaimer=EDUCATIONAL_DISCLAIMER,
            critical_alerts=critical_alerts,
            readings=processed_readings,
            provider_used=provider_used,
            clinical_summary=clinical_summary,
        )
    finally:
        # Never allow uploaded sensitive medical documents to linger on disk.
        if dest_path.exists():
            dest_path.unlink(missing_ok=True)
