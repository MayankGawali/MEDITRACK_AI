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
    "vldl": "VLDL Cholesterol",
    "tsh": "TSH",
    "free_t3": "Free T3",
    "free_t4": "Free T4",
    "fasting_glucose": "Fasting Glucose",
    "potassium": "Potassium",
    "platelets": "Platelets",
    "wbc": "Total WBC Count (TLC)",
    "rbc": "RBC Count",
    "pcv": "PCV (Hematocrit)",
    "mcv": "MCV",
    "creatinine": "Serum Creatinine",
    "uric_acid": "Uric Acid",
    "bilirubin_total": "Total Bilirubin",
    "alp": "Alkaline Phosphatase (ALP)",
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
    "vldl": "mg/dL",
    "tsh": "mIU/L",
    "free_t3": "pg/mL",
    "free_t4": "ng/dL",
    "fasting_glucose": "mg/dL",
    "potassium": "mmol/L",
    "platelets": "/uL",
    "wbc": "/uL",
    "rbc": "10^6/uL",
    "pcv": "%",
    "mcv": "fL",
    "creatinine": "mg/dL",
    "uric_acid": "mg/dL",
    "bilirubin_total": "mg/dL",
    "alp": "U/L",
}

ALIAS_TO_CANONICAL: dict[str, str] = {
    # Hemoglobin
    "hb": "hemoglobin",
    "hb%": "hemoglobin",
    "haemoglobin": "hemoglobin",
    "haemoglobin%": "hemoglobin",
    "hemoglobin": "hemoglobin",
    "hgb": "hemoglobin",
    "hemoglobin (hb)": "hemoglobin",
    "haemoglobin (hb)": "hemoglobin",
    "hb (haemoglobin)": "hemoglobin",
    "hemoglobin (cyanmethemoglobin)": "hemoglobin",
    # HbA1c
    "glycosylated hemoglobin": "hba1c",
    "glycosylated haemoglobin": "hba1c",
    "glycosylated hb": "hba1c",
    "glycated hemoglobin": "hba1c",
    "glycated haemoglobin": "hba1c",
    "glycated hb": "hba1c",
    "hba1c": "hba1c",
    "hb a1c": "hba1c",
    "a1c": "hba1c",
    "hba1c (glycosylated hemoglobin)": "hba1c",
    "hba1c (glycated haemoglobin)": "hba1c",
    # ALT
    "sgpt": "alt",
    "alt": "alt",
    "sgpt (alt)": "alt",
    "alt (sgpt)": "alt",
    "sgpt / alt": "alt",
    "alt / sgpt": "alt",
    "alanine aminotransferase": "alt",
    "alanine transaminase": "alt",
    # AST
    "sgot": "ast",
    "ast": "ast",
    "sgot (ast)": "ast",
    "ast (sgot)": "ast",
    "sgot / ast": "ast",
    "ast / sgot": "ast",
    "aspartate aminotransferase": "ast",
    "aspartate transaminase": "ast",
    # ALP
    "alkaline phosphatase": "alp",
    "alp": "alp",
    "alk phos": "alp",
    "alk. phosphatase": "alp",
    "alk phosphatase": "alp",
    "alp (alkaline phosphatase)": "alp",
    "alkaline phosphatase (alp)": "alp",
    # Bilirubin Total
    "bilirubin total": "bilirubin_total",
    "total bilirubin": "bilirubin_total",
    "t. bilirubin": "bilirubin_total",
    "t bilirubin": "bilirubin_total",
    "bilirubin - total": "bilirubin_total",
    "bilirubin (total)": "bilirubin_total",
    "t.bil": "bilirubin_total",
    "tbil": "bilirubin_total",
    # Vitamin D
    "25-oh vitamin d": "vitamin_d",
    "25 oh vitamin d": "vitamin_d",
    "25-oh-vitamin d": "vitamin_d",
    "25-oh vitamin d (total)": "vitamin_d",
    "25-hydroxy vitamin d": "vitamin_d",
    "25 hydroxy vitamin d": "vitamin_d",
    "25-hydroxyvitamin d": "vitamin_d",
    "25 oh vit d": "vitamin_d",
    "vitamin d": "vitamin_d",
    "vitamin d3": "vitamin_d",
    "vit d": "vitamin_d",
    "vit. d": "vitamin_d",
    "vit d total": "vitamin_d",
    "vitamin d total": "vitamin_d",
    # Vitamin B12
    "vitamin b12": "vitamin_b12",
    "vitamin b-12": "vitamin_b12",
    "vit b12": "vitamin_b12",
    "vit. b12": "vitamin_b12",
    "vit b-12": "vitamin_b12",
    "vit. b-12": "vitamin_b12",
    "cyanocobalamin": "vitamin_b12",
    "vitamin b12 (cyanocobalamin)": "vitamin_b12",
    "b12": "vitamin_b12",
    # Lipids
    "total cholesterol": "total_cholesterol",
    "cholesterol total": "total_cholesterol",
    "cholesterol - total": "total_cholesterol",
    "total cholesterol (tc)": "total_cholesterol",
    "ldl": "ldl",
    "ldl cholesterol": "ldl",
    "ldl-c": "ldl",
    "cholesterol ldl": "ldl",
    "cholesterol - ldl": "ldl",
    "hdl": "hdl",
    "hdl cholesterol": "hdl",
    "hdl-c": "hdl",
    "cholesterol hdl": "hdl",
    "cholesterol - hdl": "hdl",
    "triglycerides": "triglycerides",
    "triglyceride": "triglycerides",
    "triglycerides (tg)": "triglycerides",
    "tg": "triglycerides",
    "vldl": "vldl",
    "vldl cholesterol": "vldl",
    "vldl-c": "vldl",
    "cholesterol vldl": "vldl",
    "cholesterol - vldl": "vldl",
    # Thyroid
    "tsh": "tsh",
    "thyroid stimulating hormone": "tsh",
    "tsh (thyroid stimulating hormone)": "tsh",
    "tsh 3rd generation": "tsh",
    "ultrasensitive tsh": "tsh",
    "tsh - ultrasensitive": "tsh",
    "free t3": "free_t3",
    "ft3": "free_t3",
    "f-t3": "free_t3",
    "t3 free": "free_t3",
    "free triiodothyronine": "free_t3",
    "free t3 (ft3)": "free_t3",
    "free t4": "free_t4",
    "ft4": "free_t4",
    "f-t4": "free_t4",
    "t4 free": "free_t4",
    "free thyroxine": "free_t4",
    "free t4 (ft4)": "free_t4",
    # Fasting Glucose
    "fasting blood sugar": "fasting_glucose",
    "fbs": "fasting_glucose",
    "fpg": "fasting_glucose",
    "fasting glucose": "fasting_glucose",
    "glucose fasting": "fasting_glucose",
    "glucose (fasting)": "fasting_glucose",
    "fasting blood glucose": "fasting_glucose",
    "blood glucose fasting": "fasting_glucose",
    "blood glucose (f)": "fasting_glucose",
    "blood sugar fasting": "fasting_glucose",
    "plasma glucose fasting": "fasting_glucose",
    # Kidney & Metabolic
    "creatinine": "creatinine",
    "serum creatinine": "creatinine",
    "s. creatinine": "creatinine",
    "s creatinine": "creatinine",
    "creat": "creatinine",
    "uric acid": "uric_acid",
    "serum uric acid": "uric_acid",
    "s. uric acid": "uric_acid",
    "urate": "uric_acid",
    # Potassium
    "potassium": "potassium",
    "k+": "potassium",
    "serum potassium": "potassium",
    "potassium (k+)": "potassium",
    # CBC Counts & Indices
    "platelets": "platelets",
    "platelet count": "platelets",
    "platelet": "platelets",
    "plt": "platelets",
    "wbc": "wbc",
    "wbc count": "wbc",
    "total wbc": "wbc",
    "total wbc count": "wbc",
    "tlc": "wbc",
    "total leucocyte count": "wbc",
    "total leukocyte count": "wbc",
    "total leucocyte count (tlc)": "wbc",
    "total leukocyte count (tlc)": "wbc",
    "leucocyte count": "wbc",
    "leukocyte count": "wbc",
    "white blood cell count": "wbc",
    "white blood cells": "wbc",
    "rbc": "rbc",
    "rbc count": "rbc",
    "total rbc": "rbc",
    "total rbc count": "rbc",
    "red blood cell count": "rbc",
    "red blood cells": "rbc",
    "erythrocyte count": "rbc",
    "pcv": "pcv",
    "packed cell volume": "pcv",
    "hct": "pcv",
    "hematocrit": "pcv",
    "haematocrit": "pcv",
    "pcv (hct)": "pcv",
    "pcv (hematocrit)": "pcv",
    "mcv": "mcv",
    "mean corpuscular volume": "mcv",
}

_CHOLESTEROL_FACTORS: dict[str, float] = {
    "mg/dl": 1.0,
    "mmol/l": 38.67,
}
_ENZYME_FACTORS: dict[str, float] = {
    "u/l": 1.0,
    "iu/l": 1.0,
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
    "total_cholesterol": _CHOLESTEROL_FACTORS,
    "ldl": _CHOLESTEROL_FACTORS,
    "hdl": _CHOLESTEROL_FACTORS,
    "vldl": _CHOLESTEROL_FACTORS,
    "triglycerides": {
        "mg/dl": 1.0,
        "mmol/l": 88.57,
    },
    "hemoglobin": {
        "g/dl": 1.0,
        "gm/dl": 1.0,
        "gms/dl": 1.0,
        "g%": 1.0,
        "gm%": 1.0,
        "g/l": 0.1,
        "gm/l": 0.1,
    },
    "potassium": {
        "mmol/l": 1.0,
        "meq/l": 1.0,
    },
    "alt": _ENZYME_FACTORS,
    "ast": _ENZYME_FACTORS,
    "alp": _ENZYME_FACTORS,
    "hba1c": {
        "%": 1.0,
        "percent": 1.0,
    },
    "pcv": {
        "%": 1.0,
        "percent": 1.0,
        "l/l": 100.0,
        "ratio": 100.0,
    },
    "mcv": {
        "fl": 1.0,
        "um^3": 1.0,
    },
    "rbc": {
        "10^6/ul": 1.0,
        "10^6/cumm": 1.0,
        "10^6/cmm": 1.0,
        "10^6/mm3": 1.0,
        "mill/ul": 1.0,
        "mill/cumm": 1.0,
        "mill/cmm": 1.0,
        "mill/mm3": 1.0,
        "million/ul": 1.0,
        "million/cumm": 1.0,
        "millions/cumm": 1.0,
        "m/ul": 1.0,
        "10^12/l": 1.0,
        "10^3/ul": 0.001,
        "k/ul": 0.001,
    },
    "creatinine": {
        "mg/dl": 1.0,
        "umol/l": 0.011312,
    },
    "uric_acid": {
        "mg/dl": 1.0,
        "umol/l": 0.01681,
        "mmol/l": 16.811,
    },
    "bilirubin_total": {
        "mg/dl": 1.0,
        "umol/l": 0.05848,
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
    "free_t3": {
        "pg/ml": 1.0,
        "pmol/l": 0.651,
    },
    "free_t4": {
        "ng/dl": 1.0,
        "pmol/l": 0.0777,
        "ng/l": 0.1,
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


def _lookup_alias(candidate: str) -> str | None:
    """Resolve a normalized alias token via direct or dot-collapsed lookup."""
    if candidate in ALIAS_TO_CANONICAL:
        return ALIAS_TO_CANONICAL[candidate]
    collapsed = re.sub(r"\.(?=[a-z])|\.(?=\s|$)", "", candidate)
    collapsed = re.sub(r"\s+", " ", collapsed).strip()
    return ALIAS_TO_CANONICAL.get(collapsed)


def normalize_analyte_name(raw_name: str) -> tuple[str, str]:
    """Map an arbitrary lab analyte label to (canonical_name, display_name)."""
    cleaned_raw = re.sub(r"\s+", " ", (raw_name or "").strip())
    if not cleaned_raw:
        return "unknown_biomarker", "Unknown Biomarker"

    lowered = cleaned_raw.replace("\u2013", "-").replace("\u2014", "-")
    lowered = lowered.rstrip(":*#, ").strip().lower()
    if not lowered:
        return "unknown_biomarker", "Unknown Biomarker"

    direct = _lookup_alias(lowered)
    if direct:
        return direct, DISPLAY_NAMES[direct]

    # Strip common specimen prefixes/suffixes without losing multi-word names.
    stripped = re.sub(
        r"^(?:whole\s+blood|serum|plasma|blood|s\.|p\.|s)\s+", "", lowered
    ).strip()
    stripped = re.sub(
        r"(?:\s*[-,]\s*(?:serum|plasma|blood|whole\s+blood)|\s*\((?:serum|plasma|blood|edta|whole\s+blood)\))$",
        "",
        stripped,
    ).strip()
    for candidate in (stripped, re.sub(r"^(\w[^,]+),\s*(.+)$", r"\2 \1", stripped).strip()):
        match = _lookup_alias(candidate)
        if match:
            return match, DISPLAY_NAMES[match]

    # Try matching base before parentheses or token inside parentheses, e.g. "Serum Potassium (K+)".
    paren_match = re.search(r"\(([^)]+)\)", stripped)
    if paren_match:
        inside = paren_match.group(1).strip()
        outside = re.sub(r"\s*\([^)]*\)\s*", " ", stripped).strip()
        for candidate in (outside, inside):
            match = _lookup_alias(candidate)
            if match:
                return match, DISPLAY_NAMES[match]

    # Handle slash-separated dual labels such as "SGPT / ALT".
    if "/" in stripped:
        for part in stripped.split("/"):
            match = _lookup_alias(part.strip())
            if match:
                return match, DISPLAY_NAMES[match]

    fallback_key = re.sub(r"[^a-z0-9]+", "_", lowered).strip("_") or "unknown_biomarker"
    return fallback_key, cleaned_raw


def normalize_unit_str(unit: str | None) -> str:
    """Canonicalize whitespace, micro symbols, cubic mm notation, and superscripts."""
    if not unit:
        return ""
    text = unit.strip().lower()
    text = text.replace("\u00b5", "u").replace("\u03bc", "u")
    text = text.replace("\u00b9\u00b2", "^12").replace("\u00b2", "^2")
    text = (
        text.replace("\u00b3", "^3")
        .replace("\u2075", "^5")
        .replace("\u2076", "^6")
        .replace("\u2079", "^9")
    )
    text = text.replace("\u00d7", "x")
    text = re.sub(r"\bmc(?=(?:u|iu|mol|g)\b)", "u", text)
    text = re.sub(r"\s+", " ", text)
    text = re.sub(r"\s*/\s*", "/", text)
    text = re.sub(r"^x\s*", "", text)
    text = text.replace("cu.mm", "cumm").replace("cu mm", "cumm").replace("c.mm", "cmm")
    text = text.replace("/mm^3", "/mm3")
    return text.strip()


def _scale_value(value: float, factor: float) -> float:
    """Multiply float using Decimal string representation to avoid binary float noise."""
    if factor == 1.0:
        return float(value)
    return float(Decimal(str(value)) * Decimal(str(factor)))


def _resolve_cell_count_factor(norm_unit: str, *, allow_lakh: bool) -> float | None:
    """Resolve conversion factor to /uL for platelet or leukocyte count variants."""
    if not norm_unit:
        return None
    if allow_lakh:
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
        "thou/ul",
        "thous/ul",
        "thou/cumm",
        "thous/cumm",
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

    if canonical_name in {"platelets", "wbc"}:
        factor = _resolve_cell_count_factor(norm_unit, allow_lakh=(canonical_name == "platelets"))
        if factor is None:
            return value, raw_unit, ref_min, ref_max, False
        return (
            _scale_value(value, factor),
            CANONICAL_UNITS[canonical_name],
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
