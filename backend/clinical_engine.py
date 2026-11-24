from __future__ import annotations

import math
import re
from dataclasses import dataclass
from decimal import Decimal

FLAGGED_STATUSES = frozenset({"CRITICAL", "HIGH", "LOW", "BORDERLINE"})

CRITICAL_THRESHOLDS: dict[str, tuple[float | None, float | None]] = {
    "hemoglobin": (7.0, 20.0),          # g/dL: < 7.0 or > 20.0
    "potassium": (2.8, 6.0),            # mmol/L: < 2.8 or > 6.0
    "fasting_glucose": (45.0, 400.0),   # mg/dL: < 45.0 or > 400.0
    "platelets": (30000.0, 1000000.0),  # /uL: < 30000 or > 1000000
}

DISPLAY_NAMES: dict[str, str] = {
    "hemoglobin": "Hemoglobin",
    "hba1c": "HbA1c",
    "alt": "ALT (SGPT)",
    "ast": "AST (SGOT)",
    "vitamin_d": "Vitamin D (25-OH)",
    "vitamin_b12": "Vitamin B12",
    "total_cholesterol": "Total Cholesterol",
    "ldl": "LDL Cholesterol",
    "hdl": "HDL Cholesterol",
    "triglycerides": "Triglycerides",
    "tsh": "TSH",
    "fasting_glucose": "Fasting Glucose",
    "potassium": "Potassium",
    "platelets": "Platelets",
}

CANONICAL_UNITS: dict[str, str] = {
    "hemoglobin": "g/dL",
    "hba1c": "%",
    "alt": "U/L",
    "ast": "U/L",
    "vitamin_d": "ng/mL",
    "vitamin_b12": "pg/mL",
    "total_cholesterol": "mg/dL",
    "ldl": "mg/dL",
    "hdl": "mg/dL",
    "triglycerides": "mg/dL",
    "tsh": "mIU/L",
    "fasting_glucose": "mg/dL",
    "potassium": "mmol/L",
    "platelets": "/uL",
}

ALIAS_TO_CANONICAL: dict[str, str] = {
    # Hemoglobin
    "hb": "hemoglobin",
    "haemoglobin": "hemoglobin",
    "hemoglobin": "hemoglobin",
    "hgb": "hemoglobin",
    "hemoglobin (hb)": "hemoglobin",
    "haemoglobin (hb)": "hemoglobin",
    # HbA1c
    "glycosylated hemoglobin": "hba1c",
    "glycosylated haemoglobin": "hba1c",
    "glycated hemoglobin": "hba1c",
    "glycated haemoglobin": "hba1c",
    "hba1c": "hba1c",
    "hb a1c": "hba1c",
    "a1c": "hba1c",
    # ALT
    "sgpt": "alt",
    "alt": "alt",
    "sgpt (alt)": "alt",
    "alt (sgpt)": "alt",
    "alanine aminotransferase": "alt",
    "alanine transaminase": "alt",
    # AST
    "sgot": "ast",
    "ast": "ast",
    "sgot (ast)": "ast",
    "ast (sgot)": "ast",
    "aspartate aminotransferase": "ast",
    "aspartate transaminase": "ast",
    # Vitamin D
    "25-oh vitamin d": "vitamin_d",
    "25 oh vitamin d": "vitamin_d",
    "25-hydroxy vitamin d": "vitamin_d",
    "25 hydroxy vitamin d": "vitamin_d",
    "vitamin d": "vitamin_d",
    "vit d": "vitamin_d",
    "vit d total": "vitamin_d",
    "vitamin d total": "vitamin_d",
    # Vitamin B12
    "vitamin b12": "vitamin_b12",
    "vit b12": "vitamin_b12",
    "vit. b12": "vitamin_b12",
    "cyanocobalamin": "vitamin_b12",
    "b12": "vitamin_b12",
    # Lipids
    "total cholesterol": "total_cholesterol",
    "cholesterol total": "total_cholesterol",
    "cholesterol - total": "total_cholesterol",
    "ldl": "ldl",
    "ldl cholesterol": "ldl",
    "ldl-c": "ldl",
    "cholesterol ldl": "ldl",
    "hdl": "hdl",
    "hdl cholesterol": "hdl",
    "hdl-c": "hdl",
    "cholesterol hdl": "hdl",
    "triglycerides": "triglycerides",
    "triglyceride": "triglycerides",
    "tg": "triglycerides",
    # Thyroid
    "tsh": "tsh",
    "thyroid stimulating hormone": "tsh",
    # Fasting Glucose
    "fasting blood sugar": "fasting_glucose",
    "fbs": "fasting_glucose",
    "fasting glucose": "fasting_glucose",
    "glucose fasting": "fasting_glucose",
    "fasting blood glucose": "fasting_glucose",
    "blood glucose fasting": "fasting_glucose",
    "blood sugar fasting": "fasting_glucose",
    # Potassium
    "potassium": "potassium",
    "k+": "potassium",
    "serum potassium": "potassium",
    "potassium (k+)": "potassium",
    # Platelets
    "platelets": "platelets",
    "platelet count": "platelets",
    "platelet": "platelets",
    "plt": "platelets",
}

# Exact conversion multipliers into each analyte's canonical unit.
UNIT_FACTORS: dict[str, dict[str, float]] = {
    "vitamin_d": {
        "ng/ml": 1.0,
        "ug/l": 1.0,
        "nmol/l": 0.4,
    },
    "fasting_glucose": {
        "mg/dl": 1.0,
        "mmol/l": 18.018,
    },
    "total_cholesterol": {
        "mg/dl": 1.0,
        "mmol/l": 38.67,
    },
    "ldl": {
        "mg/dl": 1.0,
        "mmol/l": 38.67,
    },
    "hdl": {
        "mg/dl": 1.0,
        "mmol/l": 38.67,
    },
    "triglycerides": {
        "mg/dl": 1.0,
        "mmol/l": 88.57,
    },
    "hemoglobin": {
        "g/dl": 1.0,
        "gm/dl": 1.0,
        "g%": 1.0,
        "gm%": 1.0,
        "g/l": 0.1,
        "gm/l": 0.1,
    },
    "potassium": {
        "mmol/l": 1.0,
        "meq/l": 1.0,
    },
    "alt": {
        "u/l": 1.0,
        "iu/l": 1.0,
    },
    "ast": {
        "u/l": 1.0,
        "iu/l": 1.0,
    },
    "hba1c": {
        "%": 1.0,
        "percent": 1.0,
    },
    "vitamin_b12": {
        "pg/ml": 1.0,
        "ng/l": 1.0,
    },
    "tsh": {
        "miu/l": 1.0,
        "uiu/ml": 1.0,
        "mu/l": 1.0,
    },
}

UNMAPPED_VALID_UNITS = frozenset({
    "mg/dl",
    "g/dl",
    "gm/dl",
    "g/l",
    "u/l",
    "iu/l",
    "mmol/l",
    "umol/l",
    "nmol/l",
    "pmol/l",
    "ng/ml",
    "pg/ml",
    "ug/l",
    "ng/dl",
    "pg/dl",
    "miu/l",
    "uiu/ml",
    "meq/l",
    "%",
    "/ul",
    "/cumm",
    "/cmm",
    "/mm3",
    "10^3/ul",
    "10^6/ul",
    "k/ul",
    "fl",
    "pg",
    "mm/hr",
    "sec",
    "seconds",
    "ml/min/1.73m2",
})


@dataclass(frozen=True)
class EvaluatedReading:
    """Deterministic clinical evaluation output for a single biomarker reading."""

    canonical_name: str
    display_name: str
    raw_name: str
    value: float
    unit: str
    ref_min: float | None
    ref_max: float | None
    status: str


def normalize_analyte_name(raw_name: str) -> tuple[str, str]:
    """Map an arbitrary lab analyte label to (canonical_name, display_name)."""
    cleaned_raw = re.sub(r"\s+", " ", (raw_name or "").strip())
    if not cleaned_raw:
        return "unknown_biomarker", "Unknown Biomarker"

    lowered = cleaned_raw.rstrip(":").strip().lower()
    if lowered in ALIAS_TO_CANONICAL:
        canonical = ALIAS_TO_CANONICAL[lowered]
        return canonical, DISPLAY_NAMES[canonical]

    # Strip common specimen prefixes without losing multi-word distinctions like glycosylated hemoglobin.
    prefix_stripped = re.sub(r"^(?:serum|plasma|blood|s\.|s)\s+", "", lowered).strip()
    if prefix_stripped in ALIAS_TO_CANONICAL:
        canonical = ALIAS_TO_CANONICAL[prefix_stripped]
        return canonical, DISPLAY_NAMES[canonical]

    # Try matching base before parentheses or token inside parentheses, e.g. "Serum Potassium (K+)".
    paren_match = re.search(r"\(([^)]+)\)", prefix_stripped)
    if paren_match:
        inside = paren_match.group(1).strip()
        outside = re.sub(r"\s*\([^)]*\)\s*", " ", prefix_stripped).strip()
        for candidate in (outside, inside):
            if candidate in ALIAS_TO_CANONICAL:
                canonical = ALIAS_TO_CANONICAL[candidate]
                return canonical, DISPLAY_NAMES[canonical]

    fallback_key = re.sub(r"[^a-z0-9]+", "_", lowered).strip("_") or "unknown_biomarker"
    return fallback_key, cleaned_raw


def normalize_unit_str(unit: str | None) -> str:
    """Canonicalize whitespace, micro symbols, and superscript glyphs for unit matching."""
    if not unit:
        return ""
    text = unit.strip().lower()
    text = text.replace("\u00b5", "u").replace("\u03bc", "u")
    text = text.replace("\u00b3", "^3").replace("\u2075", "^5").replace("\u2079", "^9")
    text = text.replace("\u00d7", "x")
    text = re.sub(r"\s+", " ", text)
    text = re.sub(r"\s*/\s*", "/", text)
    text = re.sub(r"^x\s*", "", text)
    return text.strip()


def _scale_value(value: float, factor: float) -> float:
    """Multiply float using Decimal string representation to avoid binary float noise."""
    if factor == 1.0:
        return float(value)
    return float(Decimal(str(value)) * Decimal(str(factor)))


def _resolve_platelets_factor(norm_unit: str) -> float | None:
    """Resolve conversion factor to /uL for platelet unit variants."""
    if not norm_unit:
        return None
    if "lakh" in norm_unit or "lac" in norm_unit:
        return 100000.0
    if norm_unit in {"10^5/ul", "10^5/cumm", "10^5/cmm", "10^5/mm3"}:
        return 100000.0
    if norm_unit in {
        "10^3/ul",
        "10^3/cumm",
        "10^3/cmm",
        "10^3/mm3",
        "k/ul",
        "thousands/ul",
        "thousand/ul",
        "thousand/cumm",
        "10^9/l",
    }:
        return 1000.0
    if norm_unit in {"/ul", "/cumm", "/cmm", "/mm3", "cells/ul", "cells/cumm", "cells/cmm", "cells/mm3", "ul"}:
        return 1.0
    return None


def convert_to_canonical_unit(
    canonical_name: str,
    value: float,
    unit: str | None,
    ref_min: float | None = None,
    ref_max: float | None = None,
) -> tuple[float, str, float | None, float | None, bool]:
    """
    Convert reading value and bounds into canonical units.

    Returns (value, unit, ref_min, ref_max, conversion_ok).
    When conversion fails, raw values and unit are preserved and conversion_ok=False.
    """
    raw_unit = (unit or "").strip()
    norm_unit = normalize_unit_str(raw_unit)

    if not math.isfinite(value):
        return value, raw_unit, ref_min, ref_max, False
    if ref_min is not None and not math.isfinite(ref_min):
        return value, raw_unit, ref_min, ref_max, False
    if ref_max is not None and not math.isfinite(ref_max):
        return value, raw_unit, ref_min, ref_max, False

    if canonical_name == "platelets":
        factor = _resolve_platelets_factor(norm_unit)
        if factor is None:
            return value, raw_unit, ref_min, ref_max, False
        return (
            _scale_value(value, factor),
            CANONICAL_UNITS["platelets"],
            _scale_value(ref_min, factor) if ref_min is not None else None,
            _scale_value(ref_max, factor) if ref_max is not None else None,
            True,
        )

    if canonical_name in UNIT_FACTORS:
        factor = UNIT_FACTORS[canonical_name].get(norm_unit)
        if factor is None:
            return value, raw_unit, ref_min, ref_max, False
        return (
            _scale_value(value, factor),
            CANONICAL_UNITS[canonical_name],
            _scale_value(ref_min, factor) if ref_min is not None else None,
            _scale_value(ref_max, factor) if ref_max is not None else None,
            True,
        )

    # Unmapped analyte: only validate against known standard lab unit strings.
    if norm_unit not in UNMAPPED_VALID_UNITS:
        return value, raw_unit, ref_min, ref_max, False

    return float(value), raw_unit, ref_min, ref_max, True


def compute_status(
    canonical_name: str,
    value: float,
    ref_min: float | None,
    ref_max: float | None,
    conversion_ok: bool = True,
) -> str:
    """
    Compute deterministic clinical status strictly in Python after unit conversion.

    Priority:
      1. CRITICAL (panic thresholds in canonical units, only when conversion_ok)
      2. UNKNOWN (conversion failed, non-finite inputs, or both bounds missing)
      3. LOW
      4. HIGH
      5. BORDERLINE (5% inside-interval edges when both ref_min and ref_max exist)
      6. NORMAL
    """
    if not conversion_ok or not math.isfinite(value):
        return "UNKNOWN"
    if ref_min is not None and not math.isfinite(ref_min):
        return "UNKNOWN"
    if ref_max is not None and not math.isfinite(ref_max):
        return "UNKNOWN"

    # 1. Critical panic thresholds (evaluated strictly in canonical units).
    if canonical_name in CRITICAL_THRESHOLDS:
        crit_low, crit_high = CRITICAL_THRESHOLDS[canonical_name]
        if (crit_low is not None and value < crit_low) or (
            crit_high is not None and value > crit_high
        ):
            return "CRITICAL"

    # 2. Missing or inverted bounds -> UNKNOWN.
    if ref_min is None and ref_max is None:
        return "UNKNOWN"
    if ref_min is not None and ref_max is not None and ref_min > ref_max:
        return "UNKNOWN"

    # 3 & 4. Outside reference interval -> LOW / HIGH.
    if ref_min is not None and value < ref_min:
        return "LOW"
    if ref_max is not None and value > ref_max:
        return "HIGH"

    # 5. Inside-interval 5% borderline check (two-sided bounds only).
    if ref_min is not None and ref_max is not None:
        d_val = Decimal(str(value))
        d_min = Decimal(str(ref_min))
        d_max = Decimal(str(ref_max))
        span = d_max - d_min
        if span > 0:
            margin = Decimal("0.05") * span
            if d_val <= d_min + margin or d_val >= d_max - margin:
                return "BORDERLINE"

    # 6. Normal otherwise.
    return "NORMAL"


def evaluate_reading(
    raw_name: str,
    value: float,
    unit: str | None,
    ref_min: float | None = None,
    ref_max: float | None = None,
) -> EvaluatedReading:
    """Normalize analyte name, convert units, and compute deterministic status."""
    canonical_name, display_name = normalize_analyte_name(raw_name)
    conv_value, conv_unit, conv_min, conv_max, conversion_ok = convert_to_canonical_unit(
        canonical_name=canonical_name,
        value=value,
        unit=unit,
        ref_min=ref_min,
        ref_max=ref_max,
    )
    status = compute_status(
        canonical_name=canonical_name,
        value=conv_value,
        ref_min=conv_min,
        ref_max=conv_max,
        conversion_ok=conversion_ok,
    )
    return EvaluatedReading(
        canonical_name=canonical_name,
        display_name=display_name,
        raw_name=raw_name.strip(),
        value=conv_value,
        unit=conv_unit,
        ref_min=conv_min,
        ref_max=conv_max,
        status=status,
    )


def get_display_name(canonical_name: str) -> str:
    """Return display label for a canonical biomarker key."""
    if canonical_name in DISPLAY_NAMES:
        return DISPLAY_NAMES[canonical_name]
    return canonical_name.replace("_", " ").title()


def get_canonical_unit(canonical_name: str) -> str:
    """Return canonical unit string if known, else empty string."""
    return CANONICAL_UNITS.get(canonical_name, "")
