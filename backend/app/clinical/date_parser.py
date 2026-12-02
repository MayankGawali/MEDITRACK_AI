"""Deterministic multi-format clinical date extraction and role disambiguation."""

from __future__ import annotations

import re
from dataclasses import dataclass
from datetime import date, datetime


@dataclass(frozen=True)
class DetectedDateCandidate:
    role: str
    date: str
    raw_text: str


@dataclass(frozen=True)
class StructuredDateResult:
    collection_date: str | None
    test_date: str | None
    report_date: str | None
    verification_date: str | None
    selected_observation_date: str
    date_source: str
    date_confidence: float
    requires_date_confirmation: bool
    date_inferred: bool
    detected_dates: list[DetectedDateCandidate]


_DATE_TOKEN_PATTERN = (
    r"(?:"
    r"\d{4}[-/]\d{1,2}[-/]\d{1,2}"
    r"|\d{1,2}[-/.]\d{1,2}[-/.]\d{4}"
    r"|\d{1,2}[-\s,]+[A-Za-z]{3,9}[-\s,]+\d{4}"
    r"|[A-Za-z]{3,9}\s+\d{1,2},?\s+\d{4}"
    r")"
)

_ROLE_PATTERNS: tuple[tuple[str, re.Pattern[str]], ...] = (
    (
        "collection_date",
        re.compile(
            rf"(?:sample\s*collection(?:\s*date)?|collection\s*date|collected\s*(?:on|date)?|specimen\s*(?:collected|collection|date)|sample\s*date|drawn\s*(?:on|date))\s*[:\-]?\s*({_DATE_TOKEN_PATTERN})",
            re.IGNORECASE,
        ),
    ),
    (
        "test_date",
        re.compile(
            rf"(?:test\s*(?:performed\s*)?date|tested\s*(?:on|date)|observation\s*date|analysis\s*date|assay\s*date|sample\s*receipt(?:\s*date)?|received\s*(?:on|date))\s*[:\-]?\s*({_DATE_TOKEN_PATTERN})",
            re.IGNORECASE,
        ),
    ),
    (
        "report_date",
        re.compile(
            rf"(?:report\s*(?:generation\s*)?date|reported\s*(?:on|date)|date\s*of\s*report)\s*[:\-]?\s*({_DATE_TOKEN_PATTERN})",
            re.IGNORECASE,
        ),
    ),
    (
        "verification_date",
        re.compile(
            rf"(?:verif(?:ied|ication)\s*(?:on|date)|authorized\s*(?:on|date)|approved\s*(?:on|date))\s*[:\-]?\s*({_DATE_TOKEN_PATTERN})",
            re.IGNORECASE,
        ),
    ),
    (
        "print_date",
        re.compile(
            rf"(?:print(?:ed)?\s*(?:on|date))\s*[:\-]?\s*({_DATE_TOKEN_PATTERN})",
            re.IGNORECASE,
        ),
    ),
    (
        "generic_date",
        re.compile(
            rf"(?:^|\b)(?:date)\s*[:\-]\s*({_DATE_TOKEN_PATTERN})",
            re.IGNORECASE | re.MULTILINE,
        ),
    ),
)


def parse_single_date_token(token: str) -> str | None:
    """Parse common Indian and international date tokens into strict ISO YYYY-MM-DD."""
    cleaned = re.sub(r"\s+", " ", token.strip()).rstrip(".,;")
    if not cleaned:
        return None

    # Handle DD.MM.YYYY or YYYY/MM/DD by normalizing dots/slashes selectively
    formats = (
        "%Y-%m-%d",
        "%Y/%m/%d",
        "%d-%m-%Y",
        "%d/%m/%Y",
        "%d.%m.%Y",
        "%d %b %Y",
        "%d %B %Y",
        "%d-%b-%Y",
        "%d-%B-%Y",
        "%b %d, %Y",
        "%B %d, %Y",
        "%b %d %Y",
        "%B %d %Y",
        "%m/%d/%Y",
    )
    for fmt in formats:
        try:
            parsed = datetime.strptime(cleaned, fmt).date()
            if 1990 <= parsed.year <= 2035:
                return parsed.isoformat()
        except ValueError:
            continue
    return None


def resolve_structured_report_dates(
    extracted_date: str | None,
    redacted_text: str,
    original_filename: str | None,
    today: date | None = None,
) -> StructuredDateResult:
    """
    Distinguish collection, test, report, verification, and print dates deterministically.
    Priority: collection_date > test_date > report_date > verification_date > generic > filename > upload_fallback.
    Never treats print_date or upload_fallback as high-confidence without flagging confirmation.
    """
    detected: list[DetectedDateCandidate] = []
    seen_pairs: set[tuple[str, str]] = set()

    def _add(role: str, iso_date: str, raw: str) -> None:
        key = (role, iso_date)
        if key not in seen_pairs:
            seen_pairs.add(key)
            detected.append(DetectedDateCandidate(role=role, date=iso_date, raw_text=raw.strip()))

    if redacted_text:
        for role, pattern in _ROLE_PATTERNS:
            for match in pattern.finditer(redacted_text):
                iso = parse_single_date_token(match.group(1))
                if iso:
                    _add(role, iso, match.group(0))

        # Capture any unlabeled standalone date tokens if no labeled clinical dates were found
        for match in re.finditer(_DATE_TOKEN_PATTERN, redacted_text):
            iso = parse_single_date_token(match.group(0))
            if iso and not any(d.date == iso for d in detected):
                _add("unlabeled_date", iso, match.group(0))

    if extracted_date:
        iso_ext = parse_single_date_token(extracted_date)
        if iso_ext and not any(d.date == iso_ext for d in detected):
            _add("ai_extracted", iso_ext, extracted_date)

    by_role: dict[str, str] = {}
    for item in detected:
        if item.role not in by_role:
            by_role[item.role] = item.date

    collection_date = by_role.get("collection_date")
    test_date = by_role.get("test_date")
    report_date = by_role.get("report_date") or by_role.get("generic_date") or by_role.get("ai_extracted")
    verification_date = by_role.get("verification_date")

    # Select canonical observation date according to clinical priority policy
    selected: str | None = None
    source = "upload_fallback"
    confidence = 0.35
    inferred = True
    requires_confirm = False

    if collection_date:
        selected = collection_date
        source = "collection_date"
        confidence = 0.98
        inferred = False
    elif test_date:
        selected = test_date
        source = "test_date"
        confidence = 0.95
        inferred = False
    elif report_date:
        selected = report_date
        source = "report_date"
        confidence = 0.88
        inferred = False
    elif verification_date:
        selected = verification_date
        source = "verification_date"
        confidence = 0.82
        inferred = False
    elif by_role.get("unlabeled_date"):
        selected = by_role["unlabeled_date"]
        source = "unlabeled_date"
        confidence = 0.65
        inferred = False
        requires_confirm = True
    elif original_filename:
        fname_match = re.search(r"(?<!\d)(\d{4}[-_]\d{2}[-_]\d{2})(?!\d)", original_filename)
        if fname_match:
            iso_fn = parse_single_date_token(fname_match.group(1).replace("_", "-"))
            if iso_fn:
                selected = iso_fn
                source = "filename"
                confidence = 0.60
                inferred = False
                requires_confirm = True

    if not selected:
        selected = (today or date.today()).isoformat()
        source = "upload_fallback"
        confidence = 0.30
        inferred = True
        requires_confirm = True

    # Flag ambiguous multi-date documents when neither collection nor test date was explicitly labeled
    clinical_dates = {
        d.date for d in detected if d.role not in {"print_date", "unlabeled_date"}
    }
    if not collection_date and not test_date and len(clinical_dates) > 1:
        requires_confirm = True
        confidence = min(confidence, 0.72)

    return StructuredDateResult(
        collection_date=collection_date,
        test_date=test_date,
        report_date=report_date,
        verification_date=verification_date,
        selected_observation_date=selected,
        date_source=source,
        date_confidence=round(confidence, 2),
        requires_date_confirmation=requires_confirm,
        date_inferred=inferred,
        detected_dates=detected,
    )
