from __future__ import annotations

from dataclasses import dataclass, field
from decimal import Decimal, InvalidOperation
from typing import Any

from clinical_engine import (
    CANONICAL_UNITS,
    DISPLAY_NAMES,
    RULE_VERSION,
    EvaluatedReading,
    get_biomarker_panel,
    get_loinc_code,
)


@dataclass(frozen=True)
class QualityIssue:
    """Structured data-quality finding for an extracted report or reading."""

    code: str
    severity: str  # "warning" | "info"
    message: str
    canonical_name: str | None = None
    raw_name: str | None = None


@dataclass(frozen=True)
class CalculatedBiomarker:
    """Deterministic derived biomarker with explicit formula and input provenance."""

    canonical_name: str
    display_name: str
    value: float
    unit: str
    panel: str
    loinc_code: str | None
    formula: str
    inputs: dict[str, float]
    status: str = "UNKNOWN"
    is_calculated: bool = True
    rule_version: str = RULE_VERSION


@dataclass
class QualityReport:
    """Overall report extraction quality summary."""

    quality_score: int
    needs_review: bool
    issues: list[QualityIssue] = field(default_factory=list)


def score_reading_confidence(
    reading: EvaluatedReading,
    *,
    source_type: str = "digital_pdf",
) -> float:
    """
    Compute a deterministic heuristic confidence score in [0.0, 1.0] reflecting
    extraction/normalization completeness (NOT clinical correctness).
    """
    score = 0.96 if source_type == "digital_pdf" else 0.84

    if reading.canonical_name not in DISPLAY_NAMES:
        score -= 0.18
    if not reading.unit.strip():
        score -= 0.18
    if reading.status == "UNKNOWN":
        score -= 0.14
    if reading.ref_min is None and reading.ref_max is None:
        score -= 0.08
    if reading.ref_min is not None and reading.ref_max is not None and reading.ref_min > reading.ref_max:
        score -= 0.25

    return round(max(0.1, min(1.0, score)), 2)


def run_report_quality_checks(
    readings: list[EvaluatedReading],
    *,
    source_type: str = "digital_pdf",
    date_inferred: bool = False,
) -> tuple[QualityReport, dict[int, float]]:
    """
    Inspect evaluated readings for missing units, unrecognized names, inverted/missing
    reference bounds, duplicate analytes, and low-confidence extractions.
    """
    issues: list[QualityIssue] = []
    confidences: dict[int, float] = {}
    seen_canonical: dict[str, int] = {}

    if not readings:
        issues.append(
            QualityIssue(
                code="NO_READINGS",
                severity="warning",
                message="No numeric biomarker readings were extracted from this document.",
            )
        )
        return QualityReport(quality_score=20, needs_review=True, issues=issues), {}

    if date_inferred:
        issues.append(
            QualityIssue(
                code="DATE_INFERRED",
                severity="info",
                message="Report date was not found in the document and defaulted to today's upload date.",
            )
        )

    for idx, r in enumerate(readings):
        conf = score_reading_confidence(r, source_type=source_type)
        confidences[idx] = conf

        if not r.unit.strip():
            issues.append(
                QualityIssue(
                    code="MISSING_UNIT",
                    severity="warning",
                    message=f"'{r.display_name}' is missing a measurement unit.",
                    canonical_name=r.canonical_name,
                    raw_name=r.raw_name,
                )
            )
        if r.canonical_name not in DISPLAY_NAMES:
            issues.append(
                QualityIssue(
                    code="UNRECOGNIZED_BIOMARKER",
                    severity="info",
                    message=f"'{r.raw_name}' is not in the standard MediTrack registry.",
                    canonical_name=r.canonical_name,
                    raw_name=r.raw_name,
                )
            )
        if r.ref_min is not None and r.ref_max is not None and r.ref_min > r.ref_max:
            issues.append(
                QualityIssue(
                    code="INVALID_REFERENCE_RANGE",
                    severity="warning",
                    message=f"'{r.display_name}' has an inverted reference range ({r.ref_min} > {r.ref_max}).",
                    canonical_name=r.canonical_name,
                    raw_name=r.raw_name,
                )
            )
        if r.status == "UNKNOWN" and r.unit.strip():
            issues.append(
                QualityIssue(
                    code="UNCLASSIFIED_STATUS",
                    severity="info",
                    message=f"'{r.display_name}' could not be classified (missing bounds or unsupported unit '{r.unit}').",
                    canonical_name=r.canonical_name,
                    raw_name=r.raw_name,
                )
            )
        if r.canonical_name in seen_canonical:
            issues.append(
                QualityIssue(
                    code="DUPLICATE_BIOMARKER",
                    severity="warning",
                    message=f"'{r.display_name}' appears multiple times in the same report.",
                    canonical_name=r.canonical_name,
                    raw_name=r.raw_name,
                )
            )
        seen_canonical[r.canonical_name] = idx

    avg_conf = sum(confidences.values()) / len(confidences)
    warning_count = sum(1 for i in issues if i.severity == "warning")
    info_count = sum(1 for i in issues if i.severity == "info")
    raw_score = int(round(avg_conf * 100 - warning_count * 7 - info_count * 2))
    quality_score = max(10, min(100, raw_score))
    needs_review = warning_count > 0 or avg_conf < 0.85

    return QualityReport(
        quality_score=quality_score,
        needs_review=needs_review,
        issues=issues,
    ), confidences


def _dec(val: float) -> Decimal:
    return Decimal(str(val))


def compute_calculated_biomarkers(
    readings: list[Any],
) -> list[CalculatedBiomarker]:
    """
    Deterministically compute established clinical ratios/indices when required
    inputs exist in canonical units and the derived marker is not already reported.
    Does NOT assign unsupported reference ranges (status remains 'UNKNOWN').
    """
    by_canonical: dict[str, Any] = {}
    for r in readings:
        cname = getattr(r, "canonical_name", None)
        if cname and cname not in by_canonical:
            expected_unit = CANONICAL_UNITS.get(cname)
            unit = getattr(r, "unit", "")
            if not expected_unit or unit == expected_unit:
                by_canonical[cname] = r

    derived: list[CalculatedBiomarker] = []

    def _val(name: str) -> float | None:
        item = by_canonical.get(name)
        return float(item.value) if item is not None else None

    def _add_ratio(
        target: str,
        num_key: str,
        den_key: str,
        formula: str,
        unit: str = "ratio",
    ) -> None:
        if target in by_canonical:
            return
        num = _val(num_key)
        den = _val(den_key)
        if num is None or den is None or den <= 0:
            return
        try:
            computed = float(round(_dec(num) / _dec(den), 2))
        except (InvalidOperation, ZeroDivisionError):
            return
        derived.append(
            CalculatedBiomarker(
                canonical_name=target,
                display_name=DISPLAY_NAMES.get(target, target),
                value=computed,
                unit=unit,
                panel=get_biomarker_panel(target),
                loinc_code=get_loinc_code(target),
                formula=formula,
                inputs={num_key: num, den_key: den},
            )
        )

    # Non-HDL Cholesterol = Total Cholesterol - HDL
    if "non_hdl_cholesterol" not in by_canonical:
        tc = _val("total_cholesterol")
        hdl = _val("hdl")
        if tc is not None and hdl is not None and tc >= hdl:
            non_hdl = float(round(_dec(tc) - _dec(hdl), 2))
            derived.append(
                CalculatedBiomarker(
                    canonical_name="non_hdl_cholesterol",
                    display_name=DISPLAY_NAMES["non_hdl_cholesterol"],
                    value=non_hdl,
                    unit="mg/dL",
                    panel=get_biomarker_panel("non_hdl_cholesterol"),
                    loinc_code=get_loinc_code("non_hdl_cholesterol"),
                    formula="Total Cholesterol - HDL Cholesterol",
                    inputs={"total_cholesterol": tc, "hdl": hdl},
                )
            )

    _add_ratio("ast_alt_ratio", "ast", "alt", "AST / ALT")
    _add_ratio("ldl_hdl_ratio", "ldl", "hdl", "LDL / HDL")
    _add_ratio("tc_hdl_ratio", "total_cholesterol", "hdl", "Total Cholesterol / HDL")
    _add_ratio("tg_hdl_ratio", "triglycerides", "hdl", "Triglycerides / HDL")
    _add_ratio("bun_creatinine_ratio", "bun", "creatinine", "BUN / Creatinine")
    _add_ratio("mentzer_index", "mcv", "rbc", "MCV / RBC Count", unit="index")

    return derived
