from __future__ import annotations

import json
import logging
import os
import random
import re
import time
import uuid
from dataclasses import dataclass
from datetime import date, datetime
from pathlib import Path
from typing import Any, Callable

import pymupdf as fitz
from dotenv import load_dotenv
from google import genai
from google.genai import types
from pydantic import BaseModel, Field

from clinical_engine import FLAGGED_STATUSES, EvaluatedReading, evaluate_reading

BACKEND_DIR = Path(__file__).resolve().parent
load_dotenv(BACKEND_DIR / ".env", override=False)

logger = logging.getLogger("meditrack.extractor")

ALLOWED_EXTENSIONS = frozenset({".pdf", ".jpg", ".jpeg", ".png"})
MAX_FILE_SIZE_BYTES = 10 * 1024 * 1024  # 10 MB
SELECTABLE_TEXT_THRESHOLD = 50
EXTRACTION_MODEL = "gemini-3.8-flash"
EXPLANATION_MODEL = "gemini-3.5-flash-lite"
MAX_RETRIES_429 = 3
HEADER_CROP_FRACTION = 0.15

EDUCATIONAL_DISCLAIMER = (
    "Educational use only — not a medical diagnosis. Biomarker interpretations "
    "and questions are informational only; always consult a qualified healthcare "
    "professional regarding laboratory results."
)

# Line-level PII triggers (matched at start of line or as labeled header keys).
_PII_LINE_START_RE = re.compile(
    r"^\s*(?:"
    r"patient(?:'s)?\s*(?:name|age|sex|gender|dob|phone|mobile|email|address|contact|details|info|id)|"
    r"name|address|uhid|lab\s*id|patient\s*id|mrn|"
    r"ref(?:erred)?\.?\s*by|age(?:\s*/\s*sex)?|sex|gender|dob|date\s*of\s*birth|"
    r"phone|mobile|tel|contact|email|aadhaar|pan|passport"
    r")\b(?:\s*[:\-].*|\s+.*)?$",
    re.IGNORECASE,
)
_PII_INLINE_KEY_RE = re.compile(
    r"\b(?:patient\s*name|uhid|lab\s*id|ref(?:erred)?\.?\s*by|address)\s*[:\-]",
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


class ExtractionInputError(ValueError):
    """Raised when uploaded file type, size, or structure is invalid."""

    def __init__(self, message: str, status_code: int = 400) -> None:
        super().__init__(message)
        self.status_code = status_code


class ExtractionProviderError(RuntimeError):
    """Raised when cloud extraction fails after retries or configuration checks."""

    def __init__(self, message: str, status_code: int = 502) -> None:
        super().__init__(message)
        self.status_code = status_code


class ExtractedReadingItem(BaseModel):
    """Raw biomarker reading extracted from a report (zero LLM status math)."""

    raw_name: str
    value: float | None = None
    unit: str = ""
    ref_min: float | None = None
    ref_max: float | None = None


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
    """Structured explanation output returned by gemini-3.5-flash-lite."""

    items: list[ReadingExplanationItem] = Field(default_factory=list)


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


def is_mock_ai_enabled() -> bool:
    """Return True when offline deterministic MOCK_AI mode is enabled."""
    return os.getenv("MOCK_AI", "false").strip().lower() in {"1", "true", "yes"}


def get_upload_dir() -> Path:
    """Return and ensure the resolved local uploads directory."""
    upload_dir = Path(os.getenv("UPLOAD_DIR", str(BACKEND_DIR / "uploads"))).resolve()
    upload_dir.mkdir(parents=True, exist_ok=True)
    return upload_dir


def validate_and_save_upload(filename: str | None, file_bytes: bytes) -> tuple[Path, str]:
    """Validate extension and size, then write bytes under a safe UUID filename."""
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

    Deletes whole lines matching Patient Name, Name, Address, UHID, Lab ID,
    Ref By, Referred By (plus common demographic identifiers), then redacts
    emails, Indian phone numbers, 12-digit gov IDs, and PAN strings.
    """
    if not text:
        return ""

    kept_lines: list[str] = []
    for raw_line in text.splitlines():
        if _PII_LINE_START_RE.match(raw_line) or _PII_INLINE_KEY_RE.search(raw_line):
            continue
        cleaned = _EMAIL_RE.sub("[REDACTED_EMAIL]", raw_line)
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
    """Crop out the top 15% header band from an uploaded image at native pixel resolution."""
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


def render_pdf_pages_cropped(pdf_bytes: bytes, dpi: int = 150) -> list[bytes]:
    """Render scanned PDF pages to PNG bytes with the top 15% header band removed."""
    try:
        doc = fitz.open(stream=pdf_bytes, filetype="pdf")
    except Exception as exc:
        raise ExtractionInputError("Unable to open PDF document.", status_code=400) from exc

    cropped_pages: list[bytes] = []
    try:
        if doc.page_count < 1:
            raise ExtractionInputError("PDF document has no pages.", status_code=400)
        for page in doc:
            rect = page.rect
            clip = fitz.Rect(0, rect.height * HEADER_CROP_FRACTION, rect.width, rect.height)
            pix = page.get_pixmap(clip=clip, dpi=dpi)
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


def _is_rate_limit_error(exc: Exception) -> bool:
    """Detect HTTP 429 / RESOURCE_EXHAUSTED exceptions from google-genai or HTTP clients."""
    status_code = getattr(exc, "status_code", None) or getattr(exc, "code", None)
    if status_code == 429:
        return True
    response = getattr(exc, "response", None)
    if response is not None and getattr(response, "status_code", None) == 429:
        return True
    msg = str(exc).upper()
    return "429" in msg or "RESOURCE_EXHAUSTED" in msg or "RATE_LIMIT" in msg


def _extract_retry_after_seconds(exc: Exception) -> float | None:
    """Extract numeric Retry-After header seconds if exposed on the exception."""
    headers = getattr(exc, "headers", None)
    if headers is None:
        response = getattr(exc, "response", None)
        headers = getattr(response, "headers", None) if response is not None else None
    if not headers:
        return None
    for key, val in headers.items():
        if str(key).lower() == "retry-after":
            try:
                seconds = float(val)
                if seconds >= 0:
                    return min(seconds, 30.0)
            except (TypeError, ValueError):
                return None
    return None


def call_with_429_retry(
    fn: Callable[[], Any],
    *,
    max_retries: int = MAX_RETRIES_429,
    base_delay: float = 1.0,
    max_delay: float = 16.0,
    jitter_max: float = 0.5,
    sleep_fn: Callable[[float], None] = time.sleep,
) -> Any:
    """Execute a Gemini API call with bounded exponential backoff + jitter on HTTP 429."""
    attempt = 0
    while True:
        try:
            return fn()
        except Exception as exc:
            if not _is_rate_limit_error(exc) or attempt >= max_retries:
                raise
            retry_after = _extract_retry_after_seconds(exc)
            if retry_after is not None:
                delay = retry_after
            else:
                exp_delay = base_delay * (2**attempt)
                delay = min(max_delay, exp_delay + random.uniform(0.0, jitter_max))
            attempt += 1
            logger.warning("Gemini rate limit encountered; retrying attempt %s/%s.", attempt, max_retries)
            sleep_fn(delay)


def _get_gemini_client() -> genai.Client:
    """Create an authenticated google-genai client using backend/.env API key."""
    api_key = os.getenv("GEMINI_API_KEY", "").strip()
    if not api_key or api_key == "your_key_here":
        raise ExtractionProviderError(
            "GEMINI_API_KEY is not configured in backend/.env.",
            status_code=503,
        )
    return genai.Client(api_key=api_key)


def _parse_range_bounds(range_str: str) -> tuple[float | None, float | None]:
    """Parse common reference range notations like '13.0 - 17.0', '<= 40', '>= 40'."""
    cleaned = range_str.strip()
    if not cleaned or cleaned in {"-", "N/A", "NA", "None"}:
        return None, None

    between = re.search(
        r"(-?\d+(?:\.\d+)?)\s*(?:-|to|–)\s*(-?\d+(?:\.\d+)?)",
        cleaned,
        re.IGNORECASE,
    )
    if between:
        return float(between.group(1)), float(between.group(2))

    upper = re.search(r"^(?:<=|≤|<|up\s*to)\s*(-?\d+(?:\.\d+)?)", cleaned, re.IGNORECASE)
    if upper:
        return None, float(upper.group(1))

    lower = re.search(r"^(?:>=|≥|>)\s*(-?\d+(?:\.\d+)?)", cleaned, re.IGNORECASE)
    if lower:
        return float(lower.group(1)), None

    return None, None


def _mock_extract_from_redacted_text(redacted_text: str) -> ExtractedReportSchema:
    """
    Deterministically parse lab name, report date, and biomarker rows from
    PII-redacted digital PDF text when MOCK_AI=true.
    """
    lab_name = "Synthetic Diagnostic Lab"
    for line in redacted_text.splitlines():
        stripped = line.strip()
        if not stripped:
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

    row_pipe_re = re.compile(
        r"^(?P<name>[^|]+?)\s*\|\s*(?P<val>-?\d+(?:\.\d+)?)\s*\|\s*(?P<unit>[^|]*?)\s*(?:\|\s*(?P<rng>[^|]*))?$"
    )
    row_space_re = re.compile(
        r"^(?P<name>(?=.*[A-Za-z])[A-Za-z0-9][A-Za-z0-9\s()+\-\./]*?)(?:\t+|\s{2,})(?P<val>-?\d+(?:\.\d+)?)\s+(?P<unit>[A-Za-z0-9%µμ/\^\.\-]+)(?:\s+(?P<rng>.+))?$",
        re.IGNORECASE,
    )
    row_colon_re = re.compile(
        r"^(?P<name>(?=.*[A-Za-z])[A-Za-z0-9][A-Za-z0-9\s()+\-\.]*?)\s*:\s*(?P<val>-?\d+(?:\.\d+)?)\s+(?P<unit>[A-Za-z0-9%µμ/\^\.\-]+)(?:\s*\((?P<rng>[^)]+)\))?$"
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
    )

    for raw_line in redacted_text.splitlines():
        line = raw_line.strip()
        if not line or line.lower().startswith(skip_prefixes):
            continue

        match = row_pipe_re.match(line) or row_space_re.match(line) or row_colon_re.match(line)
        if not match:
            continue

        raw_name = match.group("name").strip()
        val_str = match.group("val")
        unit = (match.group("unit") or "").strip()
        rng = (match.groupdict().get("rng") or "").strip()
        ref_min, ref_max = _parse_range_bounds(rng)
        readings.append(
            ExtractedReadingItem(
                raw_name=raw_name,
                value=float(val_str),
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


def _extract_with_gemini_text(redacted_text: str) -> ExtractedReportSchema:
    """Call gemini-3.8-flash on PII-redacted text with strict Pydantic response_schema."""
    client = _get_gemini_client()
    prompt = (
        "Extract laboratory metadata and numeric biomarker readings from this scrubbed "
        "medical report text. Return ONLY raw measured values, raw biomarker names, "
        "reported units, and reported reference bounds (ref_min, ref_max). "
        "Do NOT calculate or infer clinical status.\n\n"
        f"{redacted_text}"
    )

    def _call() -> Any:
        return client.models.generate_content(
            model=EXTRACTION_MODEL,
            contents=prompt,
            config=types.GenerateContentConfig(
                response_mime_type="application/json",
                response_schema=ExtractedReportSchema,
                temperature=0.0,
            ),
        )

    try:
        response = call_with_429_retry(_call)
    except ExtractionProviderError:
        raise
    except Exception as exc:
        logger.error("Gemini text extraction failed: %s", type(exc).__name__)
        raise ExtractionProviderError("Cloud report extraction failed.", status_code=502) from exc

    parsed = getattr(response, "parsed", None)
    if isinstance(parsed, ExtractedReportSchema):
        return parsed
    return ExtractedReportSchema.model_validate_json(response.text)


def _extract_with_gemini_images(cropped_images: list[bytes]) -> ExtractedReportSchema:
    """Call gemini-3.8-flash multimodal vision on header-cropped image bytes."""
    client = _get_gemini_client()
    contents: list[Any] = [
        "Extract laboratory metadata and numeric biomarker readings from these header-cropped "
        "lab report page images. Return ONLY raw biomarker names, numeric values, units, and "
        "reference bounds (ref_min, ref_max). Do NOT compute or output clinical status."
    ]
    for img_bytes in cropped_images:
        contents.append(types.Part.from_bytes(data=img_bytes, mime_type="image/png"))

    def _call() -> Any:
        return client.models.generate_content(
            model=EXTRACTION_MODEL,
            contents=contents,
            config=types.GenerateContentConfig(
                response_mime_type="application/json",
                response_schema=ExtractedReportSchema,
                temperature=0.0,
            ),
        )

    try:
        response = call_with_429_retry(_call)
    except ExtractionProviderError:
        raise
    except Exception as exc:
        logger.error("Gemini vision extraction failed: %s", type(exc).__name__)
        raise ExtractionProviderError("Cloud scan extraction failed.", status_code=502) from exc

    parsed = getattr(response, "parsed", None)
    if isinstance(parsed, ExtractedReportSchema):
        return parsed
    return ExtractedReportSchema.model_validate_json(response.text)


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


def _generate_explanations_with_gemini(
    flagged: list[tuple[int, EvaluatedReading]],
) -> dict[int, tuple[str, list[str]]]:
    """Call gemini-3.5-flash-lite ONLY for flagged readings to generate plain-language notes."""
    if not flagged:
        return {}

    if is_mock_ai_enabled():
        return _mock_generate_explanations(flagged)

    client = _get_gemini_client()
    payload = [
        {
            "index": idx,
            "biomarker": r.display_name,
            "value": r.value,
            "unit": r.unit,
            "ref_min": r.ref_min,
            "ref_max": r.ref_max,
            "status": r.status,
        }
        for idx, r in flagged
    ]
    prompt = (
        "Provide calm, plain-language educational explanations (2-3 sentences max) and exactly 2 "
        "concise questions for the patient to ask their doctor for each flagged biomarker below. "
        "Do NOT diagnose, prescribe, or alter the provided status.\n\n"
        f"{json.dumps(payload)}"
    )

    def _call() -> Any:
        return client.models.generate_content(
            model=EXPLANATION_MODEL,
            contents=prompt,
            config=types.GenerateContentConfig(
                response_mime_type="application/json",
                response_schema=BatchExplanationSchema,
                temperature=0.2,
            ),
        )

    try:
        response = call_with_429_retry(_call)
        parsed = getattr(response, "parsed", None)
        batch = (
            parsed
            if isinstance(parsed, BatchExplanationSchema)
            else BatchExplanationSchema.model_validate_json(response.text)
        )
    except Exception as exc:
        logger.warning("Explanation generation fallback triggered: %s", type(exc).__name__)
        return _mock_generate_explanations(flagged)

    mapped: dict[int, tuple[str, list[str]]] = {}
    for item in batch.items:
        questions = [q.strip() for q in item.doctor_questions if q and q.strip()][:2]
        while len(questions) < 2:
            questions.append("Could this reading reflect normal variation, or does it warrant follow-up?")
        mapped[item.index] = (item.explanation.strip(), questions)

    # Ensure every flagged index receives an explanation and 2 doctor questions.
    fallback = _mock_generate_explanations(flagged)
    for idx, _ in flagged:
        if idx not in mapped:
            mapped[idx] = fallback[idx]
    return mapped


def process_uploaded_report(
    filename: str | None,
    file_bytes: bytes,
    consent: bool,
) -> ProcessedReportResult:
    """
    Validate, store safely, redact PII, extract biomarkers via PyMuPDF + Gemini
    (or MOCK_AI), evaluate status strictly in Python, and explain flagged rows.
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
                extracted = (
                    _mock_extract_from_redacted_text(redacted_text)
                    if is_mock_ai_enabled()
                    else _extract_with_gemini_text(redacted_text)
                )
            else:
                logger.info("Processing report via scanned PDF vision path.")
                cropped_pages = render_pdf_pages_cropped(file_bytes)
                extracted = (
                    _mock_extract_from_scan()
                    if is_mock_ai_enabled()
                    else _extract_with_gemini_images(cropped_pages)
                )
        else:
            logger.info("Processing report via image vision path.")
            cropped_image = crop_image_header(file_bytes, ext)
            extracted = (
                _mock_extract_from_scan()
                if is_mock_ai_enabled()
                else _extract_with_gemini_images([cropped_image])
            )
    except Exception:
        # Clean up orphaned file if extraction fails before persistence.
        if dest_path.exists():
            dest_path.unlink(missing_ok=True)
        raise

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
    explanations = _generate_explanations_with_gemini(flagged_pairs)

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
    )
