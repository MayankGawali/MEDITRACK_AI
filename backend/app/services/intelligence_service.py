from __future__ import annotations

import csv
import io
import json
import math
import os
from datetime import date, datetime, timezone
from typing import Any

from pydantic import BaseModel, Field
from sqlalchemy.orm import Session, joinedload

from ai_extractor import EDUCATIONAL_DISCLAIMER, llm_health_status
from app.ai.apinex_client import call_apinex_structured_with_fallback
from app.ai.gemini_client import call_gemini_structured, get_explanation_model_name
from app.clinical.intelligence import compute_calculated_biomarkers
from app.core.config import is_apinex_key_configured, is_mock_ai_enabled
from clinical_engine import (
    ALIAS_TO_CANONICAL,
    DISPLAY_NAMES,
    FLAGGED_STATUSES,
    ORGAN_PANELS,
    RULE_VERSION,
    evaluate_reading,
    get_biomarker_metadata,
    get_biomarker_panel,
    get_canonical_unit,
    get_display_name,
    get_loinc_code,
)
from models import (
    AuditEvent,
    BiomarkerReading,
    FavoriteBiomarker,
    FollowUpReminder,
    Report,
    TimelineEvent,
)


def record_audit_event(db: Session, event_type: str, detail: str = "") -> None:
    """Persist a privacy-safe audit event (no PHI, no raw report text, no keys)."""
    db.add(AuditEvent(event_type=event_type, detail=detail[:256]))


def correct_reading_and_recompute(
    db: Session,
    report_id: int,
    reading_id: int,
    *,
    value: float,
    unit: str,
    ref_min: float | None,
    ref_max: float | None,
) -> Report | None:
    """
    Apply a human-in-the-loop correction to an extracted reading, preserve original
    extracted values, recompute deterministic clinical status, and record audit trail.
    """
    report = (
        db.query(Report)
        .options(joinedload(Report.readings))
        .filter(Report.id == report_id)
        .first()
    )
    if report is None:
        return None

    target = next((r for r in report.readings if r.id == reading_id), None)
    if target is None:
        return None

    if not target.is_user_corrected:
        target.original_value = target.value
        target.original_unit = target.unit

    evaluated = evaluate_reading(
        raw_name=target.raw_name,
        value=value,
        unit=unit,
        ref_min=ref_min,
        ref_max=ref_max,
    )
    target.canonical_name = evaluated.canonical_name
    target.display_name = evaluated.display_name
    target.value = evaluated.value
    target.unit = evaluated.unit
    target.ref_min = evaluated.ref_min
    target.ref_max = evaluated.ref_max
    target.status = evaluated.status
    target.is_user_corrected = True
    target.rule_version = RULE_VERSION

    critical_alerts = [
        f"CRITICAL {r.display_name}: {r.value:g} {r.unit}".strip()
        for r in report.readings
        if r.status == "CRITICAL"
    ]
    report.critical_alerts = json.dumps(critical_alerts)
    report.verification_status = "verified"

    db.add(
        TimelineEvent(
            event_date=report.report_date,
            event_type="correction",
            title=f"Verified & updated {target.display_name}",
            notes=f"Corrected to {target.value:g} {target.unit} ({target.status}).",
            report_id=report.id,
            canonical_name=target.canonical_name,
        )
    )
    record_audit_event(
        db,
        "reading_corrected",
        f"report_id={report.id} canonical_name={target.canonical_name} status={target.status}",
    )
    db.commit()
    db.refresh(report)
    return report


def _compute_delta(prev_val: float, curr_val: float) -> tuple[float, float | None]:
    abs_delta = round(curr_val - prev_val, 4)
    pct_delta = round(((curr_val - prev_val) / prev_val) * 100.0, 2) if prev_val != 0 else None
    return abs_delta, pct_delta


def _trend_direction(abs_delta: float, ref_val: float) -> str:
    if ref_val == 0:
        return "stable" if abs_delta == 0 else ("increasing" if abs_delta > 0 else "decreasing")
    pct = abs(abs_delta / ref_val) * 100.0
    if pct < 2.0:
        return "stable"
    return "increasing" if abs_delta > 0 else "decreasing"


def get_dashboard_overview(db: Session) -> dict[str, Any]:
    """Build the Personal Health Intelligence Overview from real SQLite records."""
    reports = (
        db.query(Report)
        .options(joinedload(Report.readings))
        .order_by(Report.report_date.desc(), Report.id.desc())
        .all()
    )
    reminders = (
        db.query(FollowUpReminder)
        .filter(FollowUpReminder.completed.is_(False))
        .order_by(FollowUpReminder.due_date.asc())
        .limit(5)
        .all()
    )
    timeline_rows = (
        db.query(TimelineEvent)
        .order_by(TimelineEvent.event_date.desc(), TimelineEvent.id.desc())
        .limit(6)
        .all()
    )

    total_reports = len(reports)
    unique_biomarkers = {
        r.canonical_name for rep in reports for r in rep.readings
    }

    latest_report_summary = None
    recent_changes: list[dict[str, Any]] = []
    current_critical = 0
    current_flagged = 0
    days_since_last: int | None = None

    if reports:
        latest = reports[0]
        current_critical = sum(1 for r in latest.readings if r.status == "CRITICAL")
        current_flagged = sum(1 for r in latest.readings if r.status in FLAGGED_STATUSES)
        try:
            last_dt = date.fromisoformat(latest.report_date)
            days_since_last = max(0, (date.today() - last_dt).days)
        except ValueError:
            days_since_last = None

        latest_report_summary = {
            "report_id": latest.id,
            "report_date": latest.report_date,
            "lab_name": latest.lab_name,
            "total_readings": len(latest.readings),
            "flagged_count": current_flagged,
            "critical_count": current_critical,
            "quality_score": getattr(latest, "quality_score", 100),
            "verification_status": getattr(latest, "verification_status", "verified"),
            "critical_alerts": json.loads(latest.critical_alerts or "[]"),
        }

        if len(reports) >= 2:
            comp = compare_reports(db, reports[1].id, reports[0].id)
            if comp:
                recent_changes = comp["changed_markers"][:6]

    today_iso = date.today().isoformat()
    upcoming_reminders = [
        {
            "id": rem.id,
            "canonical_name": rem.canonical_name,
            "display_name": rem.display_name,
            "due_date": rem.due_date,
            "reason": rem.reason,
            "suggested_by": rem.suggested_by,
            "overdue": rem.due_date < today_iso,
        }
        for rem in reminders
    ]

    recent_timeline = [
        {
            "id": ev.id,
            "event_date": ev.event_date,
            "event_type": ev.event_type,
            "title": ev.title,
            "notes": ev.notes,
            "report_id": ev.report_id,
            "canonical_name": ev.canonical_name,
        }
        for ev in timeline_rows
    ]

    return {
        "total_reports": total_reports,
        "total_biomarkers_tracked": len(unique_biomarkers),
        "current_critical_count": current_critical,
        "current_flagged_count": current_flagged,
        "days_since_last_report": days_since_last,
        "latest_report": latest_report_summary,
        "recent_changes": recent_changes,
        "upcoming_reminders": upcoming_reminders,
        "recent_timeline": recent_timeline,
        "disclaimer": EDUCATIONAL_DISCLAIMER,
    }


def compare_reports(db: Session, base_report_id: int, target_report_id: int) -> dict[str, Any] | None:
    """Deterministically compare two reports in canonical units without altering historical bounds."""
    base = (
        db.query(Report)
        .options(joinedload(Report.readings))
        .filter(Report.id == base_report_id)
        .first()
    )
    target = (
        db.query(Report)
        .options(joinedload(Report.readings))
        .filter(Report.id == target_report_id)
        .first()
    )
    if base is None or target is None:
        return None

    base_map = {r.canonical_name: r for r in base.readings}
    target_map = {r.canonical_name: r for r in target.readings}

    newly_abnormal: list[dict[str, Any]] = []
    resolved_to_normal: list[dict[str, Any]] = []
    changed_markers: list[dict[str, Any]] = []
    stable_markers: list[dict[str, Any]] = []
    newly_introduced: list[dict[str, Any]] = []
    removed_markers: list[dict[str, Any]] = []
    reference_differences: list[dict[str, Any]] = []

    for cname, t_r in target_map.items():
        if cname not in base_map:
            newly_introduced.append(
                {
                    "canonical_name": cname,
                    "display_name": t_r.display_name,
                    "value": t_r.value,
                    "unit": t_r.unit,
                    "status": t_r.status,
                }
            )
            continue

        b_r = base_map[cname]
        unit_comparable = b_r.unit == t_r.unit
        abs_delta, pct_delta = _compute_delta(b_r.value, t_r.value) if unit_comparable else (None, None)
        direction = (
            _trend_direction(abs_delta, b_r.value)
            if abs_delta is not None
            else "unit_mismatch"
        )

        entry = {
            "canonical_name": cname,
            "display_name": t_r.display_name,
            "panel": get_biomarker_panel(cname),
            "base_value": b_r.value,
            "base_unit": b_r.unit,
            "base_status": b_r.status,
            "base_ref_min": b_r.ref_min,
            "base_ref_max": b_r.ref_max,
            "target_value": t_r.value,
            "target_unit": t_r.unit,
            "target_status": t_r.status,
            "target_ref_min": t_r.ref_min,
            "target_ref_max": t_r.ref_max,
            "abs_delta": abs_delta,
            "pct_delta": pct_delta,
            "direction": direction,
            "unit_comparable": unit_comparable,
        }

        if b_r.status == "NORMAL" and t_r.status in FLAGGED_STATUSES:
            newly_abnormal.append(entry)
        elif b_r.status in FLAGGED_STATUSES and t_r.status == "NORMAL":
            resolved_to_normal.append(entry)

        if direction == "stable":
            stable_markers.append(entry)
        else:
            changed_markers.append(entry)

        if (b_r.ref_min != t_r.ref_min or b_r.ref_max != t_r.ref_max) and unit_comparable:
            reference_differences.append(
                {
                    "canonical_name": cname,
                    "display_name": t_r.display_name,
                    "unit": t_r.unit,
                    "base_range": [b_r.ref_min, b_r.ref_max],
                    "target_range": [t_r.ref_min, t_r.ref_max],
                }
            )

    for cname, b_r in base_map.items():
        if cname not in target_map:
            removed_markers.append(
                {
                    "canonical_name": cname,
                    "display_name": b_r.display_name,
                    "last_value": b_r.value,
                    "unit": b_r.unit,
                    "last_status": b_r.status,
                }
            )

    changed_markers.sort(key=lambda x: abs(x["pct_delta"] or 0.0), reverse=True)

    return {
        "base_report": {
            "report_id": base.id,
            "report_date": base.report_date,
            "lab_name": base.lab_name,
        },
        "target_report": {
            "report_id": target.id,
            "report_date": target.report_date,
            "lab_name": target.lab_name,
        },
        "lab_changed": base.lab_name.strip().lower() != target.lab_name.strip().lower(),
        "newly_abnormal": newly_abnormal,
        "resolved_to_normal": resolved_to_normal,
        "changed_markers": changed_markers,
        "stable_markers": stable_markers,
        "newly_introduced": newly_introduced,
        "removed_markers": removed_markers,
        "reference_differences": reference_differences,
        "disclaimer": EDUCATIONAL_DISCLAIMER,
    }


def get_missing_biomarkers(db: Session, report_id: int) -> dict[str, Any] | None:
    """Identify biomarkers present in earlier reports that are absent from the given report."""
    target = (
        db.query(Report)
        .options(joinedload(Report.readings))
        .filter(Report.id == report_id)
        .first()
    )
    if target is None:
        return None

    present = {r.canonical_name for r in target.readings}
    prior_rows = (
        db.query(BiomarkerReading, Report)
        .join(Report, BiomarkerReading.report_id == Report.id)
        .filter(Report.id != report_id)
        .order_by(Report.report_date.desc(), Report.id.desc())
        .all()
    )

    missing_map: dict[str, dict[str, Any]] = {}
    for reading, rep in prior_rows:
        if reading.canonical_name in present or reading.canonical_name in missing_map:
            continue
        missing_map[reading.canonical_name] = {
            "canonical_name": reading.canonical_name,
            "display_name": reading.display_name,
            "panel": get_biomarker_panel(reading.canonical_name),
            "last_report_id": rep.id,
            "last_report_date": rep.report_date,
            "last_lab_name": rep.lab_name,
            "last_value": reading.value,
            "unit": reading.unit,
            "last_status": reading.status,
            "note": "Absent from current report (not tested or not reported; do not assume normal).",
        }

    return {
        "report_id": report_id,
        "missing_count": len(missing_map),
        "missing_biomarkers": list(missing_map.values()),
    }


def get_biomarker_passport_list(db: Session) -> list[dict[str, Any]]:
    """Return a searchable summary list of all biomarkers ever recorded for the user."""
    rows = (
        db.query(BiomarkerReading, Report)
        .join(Report, BiomarkerReading.report_id == Report.id)
        .order_by(Report.report_date.asc(), Report.id.asc(), BiomarkerReading.id.asc())
        .all()
    )
    grouped: dict[str, list[tuple[BiomarkerReading, Report]]] = {}
    for reading, rep in rows:
        grouped.setdefault(reading.canonical_name, []).append((reading, rep))

    items: list[dict[str, Any]] = []
    for cname, series in grouped.items():
        latest_r, latest_rep = series[-1]
        prev_r = series[-2][0] if len(series) >= 2 else None
        abs_delta = None
        pct_delta = None
        direction = "single"
        if prev_r is not None and prev_r.unit == latest_r.unit:
            abs_delta, pct_delta = _compute_delta(prev_r.value, latest_r.value)
            direction = _trend_direction(abs_delta, prev_r.value)

        items.append(
            {
                "canonical_name": cname,
                "display_name": latest_r.display_name,
                "panel": get_biomarker_panel(cname),
                "loinc_code": get_loinc_code(cname),
                "latest_value": latest_r.value,
                "unit": latest_r.unit,
                "latest_status": latest_r.status,
                "latest_date": latest_rep.report_date,
                "latest_lab": latest_rep.lab_name,
                "previous_value": prev_r.value if prev_r else None,
                "abs_delta": abs_delta,
                "pct_delta": pct_delta,
                "direction": direction,
                "observation_count": len(series),
            }
        )

    items.sort(key=lambda x: (x["panel"], x["display_name"]))
    return items


def get_biomarker_passport_detail(db: Session, canonical_name: str) -> dict[str, Any]:
    """Return full Biomarker Passport profile, metadata, statistics, and history."""
    meta = get_biomarker_metadata(canonical_name)
    rows = (
        db.query(BiomarkerReading, Report)
        .join(Report, BiomarkerReading.report_id == Report.id)
        .filter(BiomarkerReading.canonical_name == canonical_name)
        .order_by(Report.report_date.asc(), Report.id.asc(), BiomarkerReading.id.asc())
        .all()
    )

    history = [
        {
            "reading_id": r.id,
            "report_id": rep.id,
            "report_date": rep.report_date,
            "lab_name": rep.lab_name,
            "raw_name": r.raw_name,
            "value": r.value,
            "unit": r.unit,
            "ref_min": r.ref_min,
            "ref_max": r.ref_max,
            "status": r.status,
            "explanation": r.explanation,
            "is_user_corrected": bool(getattr(r, "is_user_corrected", False)),
            "extraction_confidence": float(getattr(r, "extraction_confidence", 0.95)),
        }
        for r, rep in rows
    ]

    canonical_unit = get_canonical_unit(canonical_name)
    comparable_vals = [
        h["value"] for h in history if not canonical_unit or h["unit"] == canonical_unit
    ]
    stats: dict[str, Any] = {
        "observation_count": len(history),
        "historical_min": min(comparable_vals) if comparable_vals else None,
        "historical_max": max(comparable_vals) if comparable_vals else None,
        "first_value": comparable_vals[0] if comparable_vals else None,
        "latest_value": comparable_vals[-1] if comparable_vals else None,
        "abs_change_since_first": None,
        "pct_change_since_first": None,
        "direction_since_previous": "none",
    }
    if len(comparable_vals) >= 2:
        abs_first, pct_first = _compute_delta(comparable_vals[0], comparable_vals[-1])
        stats["abs_change_since_first"] = abs_first
        stats["pct_change_since_first"] = pct_first
        abs_prev, _ = _compute_delta(comparable_vals[-2], comparable_vals[-1])
        stats["direction_since_previous"] = _trend_direction(abs_prev, comparable_vals[-2])

    return {
        "metadata": meta,
        "statistics": stats,
        "history": history,
        "disclaimer": EDUCATIONAL_DISCLAIMER,
    }


def _pearson_r(xs: list[float], ys: list[float]) -> float | None:
    n = len(xs)
    if n < 3 or n != len(ys):
        return None
    mx = sum(xs) / n
    my = sum(ys) / n
    num = sum((x - mx) * (y - my) for x, y in zip(xs, ys))
    den_x = math.sqrt(sum((x - mx) ** 2 for x in xs))
    den_y = math.sqrt(sum((y - my) ** 2 for y in ys))
    if den_x == 0 or den_y == 0:
        return None
    return round(num / (den_x * den_y), 3)


def get_biomarker_relationships(db: Session) -> dict[str, Any]:
    """Explore paired clinical biomarker relationships across uploaded reports."""
    pairs = [
        ("hba1c", "fasting_glucose", "Glycemic Control Pair"),
        ("ldl", "hdl", "Lipid Balance Pair"),
        ("ast", "alt", "Liver Transaminase Pair"),
        ("hemoglobin", "mcv", "Erythrocyte Morphology Pair"),
        ("creatinine", "bun", "Renal Filtration Pair"),
        ("vitamin_d", "calcium", "Bone & Mineral Pair"),
    ]
    reports = (
        db.query(Report)
        .options(joinedload(Report.readings))
        .order_by(Report.report_date.asc(), Report.id.asc())
        .all()
    )

    relationships: list[dict[str, Any]] = []
    for key_a, key_b, title in pairs:
        points: list[dict[str, Any]] = []
        xs: list[float] = []
        ys: list[float] = []
        for rep in reports:
            by_name = {r.canonical_name: r for r in rep.readings}
            if key_a in by_name and key_b in by_name:
                ra, rb = by_name[key_a], by_name[key_b]
                points.append(
                    {
                        "report_id": rep.id,
                        "report_date": rep.report_date,
                        "lab_name": rep.lab_name,
                        "a_value": ra.value,
                        "a_unit": ra.unit,
                        "a_status": ra.status,
                        "b_value": rb.value,
                        "b_unit": rb.unit,
                        "b_status": rb.status,
                    }
                )
                xs.append(ra.value)
                ys.append(rb.value)
        if points:
            relationships.append(
                {
                    "title": title,
                    "biomarker_a": key_a,
                    "display_a": get_display_name(key_a),
                    "biomarker_b": key_b,
                    "display_b": get_display_name(key_b),
                    "paired_observations": len(points),
                    "pearson_r": _pearson_r(xs, ys),
                    "points": points,
                }
            )

    return {
        "note": "Statistical correlation across paired observations does not establish causation or diagnose disease.",
        "relationships": relationships,
    }


def build_consultation_summary(db: Session, report_id: int) -> dict[str, Any] | None:
    """Organize flagged findings, prior-report deltas, uncertainties, and doctor questions."""
    report = (
        db.query(Report)
        .options(joinedload(Report.readings))
        .filter(Report.id == report_id)
        .first()
    )
    if report is None:
        return None

    prior = (
        db.query(Report)
        .options(joinedload(Report.readings))
        .filter(Report.report_date <= report.report_date, Report.id != report.id)
        .order_by(Report.report_date.desc(), Report.id.desc())
        .first()
    )
    prior_map = {r.canonical_name: r for r in prior.readings} if prior else {}

    flagged_items: list[dict[str, Any]] = []
    questions: list[str] = []
    for r in report.readings:
        if r.status not in FLAGGED_STATUSES:
            continue
        prev = prior_map.get(r.canonical_name)
        delta = None
        if prev is not None and prev.unit == r.unit:
            delta, _ = _compute_delta(prev.value, r.value)
        q_list = json.loads(r.doctor_questions or "[]")
        questions.extend(q_list)
        flagged_items.append(
            {
                "canonical_name": r.canonical_name,
                "display_name": r.display_name,
                "panel": get_biomarker_panel(r.canonical_name),
                "value": r.value,
                "unit": r.unit,
                "ref_min": r.ref_min,
                "ref_max": r.ref_max,
                "status": r.status,
                "previous_value": prev.value if prev else None,
                "delta": delta,
                "explanation": r.explanation,
                "doctor_questions": q_list,
            }
        )

    quality_issues = json.loads(getattr(report, "quality_issues", None) or "[]")
    calculated = compute_calculated_biomarkers(report.readings)

    return {
        "report_id": report.id,
        "report_date": report.report_date,
        "lab_name": report.lab_name,
        "prior_report_date": prior.report_date if prior else None,
        "critical_alerts": json.loads(report.critical_alerts or "[]"),
        "clinical_summary": json.loads(report.clinical_summary or "[]"),
        "flagged_findings": flagged_items,
        "calculated_indices": [
            {
                "canonical_name": c.canonical_name,
                "display_name": c.display_name,
                "value": c.value,
                "unit": c.unit,
                "formula": c.formula,
                "inputs": c.inputs,
            }
            for c in calculated
        ],
        "uncertainties": quality_issues,
        "suggested_questions": list(dict.fromkeys(questions)),
        "disclaimer": EDUCATIONAL_DISCLAIMER,
    }


def search_health_data(db: Session, query: str) -> dict[str, Any]:
    """Deterministic global search across reports, biomarkers, timeline notes, and reminders."""
    q = query.strip().lower()
    if not q:
        return {"query": query, "reports": [], "readings": [], "timeline": [], "reminders": []}

    reports = (
        db.query(Report)
        .options(joinedload(Report.readings))
        .order_by(Report.report_date.desc())
        .all()
    )
    matched_reports = [
        {
            "report_id": rep.id,
            "report_date": rep.report_date,
            "lab_name": rep.lab_name,
            "reading_count": len(rep.readings),
        }
        for rep in reports
        if q in rep.lab_name.lower() or q in rep.report_date.lower()
    ]

    matched_readings: list[dict[str, Any]] = []
    for rep in reports:
        for r in rep.readings:
            panel = get_biomarker_panel(r.canonical_name)
            if (
                q in r.display_name.lower()
                or q in r.canonical_name.lower()
                or q in r.raw_name.lower()
                or q in r.status.lower()
                or q in panel.lower()
            ):
                matched_readings.append(
                    {
                        "report_id": rep.id,
                        "report_date": rep.report_date,
                        "lab_name": rep.lab_name,
                        "canonical_name": r.canonical_name,
                        "display_name": r.display_name,
                        "value": r.value,
                        "unit": r.unit,
                        "status": r.status,
                        "panel": panel,
                    }
                )

    timeline = [
        {
            "id": ev.id,
            "event_date": ev.event_date,
            "event_type": ev.event_type,
            "title": ev.title,
            "notes": ev.notes,
        }
        for ev in db.query(TimelineEvent).order_by(TimelineEvent.event_date.desc()).all()
        if q in ev.title.lower() or q in ev.notes.lower()
    ]

    reminders = [
        {
            "id": rem.id,
            "display_name": rem.display_name,
            "due_date": rem.due_date,
            "reason": rem.reason,
            "completed": rem.completed,
        }
        for rem in db.query(FollowUpReminder).order_by(FollowUpReminder.due_date.asc()).all()
        if q in rem.display_name.lower() or q in rem.reason.lower()
    ]

    return {
        "query": query,
        "reports": matched_reports[:20],
        "readings": matched_readings[:40],
        "timeline": timeline[:20],
        "reminders": reminders[:20],
    }


class AssistantResponseSchema(BaseModel):
    answer: str
    cited_report_ids: list[int] = Field(default_factory=list)


def answer_health_question(
    db: Session,
    question: str,
    consent: bool = False,
    selected_model: str | None = None,
) -> dict[str, Any]:
    """
    Retrieve relevant local records deterministically and answer user questions.
    Uses Gemini (gemini-3.5-flash-lite) ONLY when consent=True and MOCK_AI=false;
    otherwise returns a deterministic local database answer.
    """
    reports = (
        db.query(Report)
        .options(joinedload(Report.readings))
        .order_by(Report.report_date.desc(), Report.id.desc())
        .limit(5)
        .all()
    )
    if not reports:
        return {
            "answer": "No laboratory reports are stored locally yet. Upload a report to analyze biomarkers and ask questions about your records.",
            "sources": [],
            "used_cloud_ai": False,
            "disclaimer": EDUCATIONAL_DISCLAIMER,
        }

    latest = reports[0]
    flagged = [r for r in latest.readings if r.status in FLAGGED_STATUSES]
    sources = [
        {
            "report_id": rep.id,
            "report_date": rep.report_date,
            "lab_name": rep.lab_name,
        }
        for rep in reports
    ]

    # Minimized context (never includes PII or raw filenames)
    minimized_context = [
        {
            "report_id": rep.id,
            "report_date": rep.report_date,
            "lab_name": rep.lab_name,
            "readings": [
                {
                    "biomarker": r.display_name,
                    "value": r.value,
                    "unit": r.unit,
                    "ref_min": r.ref_min,
                    "ref_max": r.ref_max,
                    "status": r.status,
                }
                for r in rep.readings
            ],
        }
        for rep in reports[:3]
    ]

    if consent and not is_mock_ai_enabled():
        try:
            sys_prompt = (
                "You are MediTrack's educational health data assistant. Answer ONLY using the "
                "verified laboratory records provided in JSON. Never diagnose, prescribe, alter "
                "clinical status, or invent values. Cite report_ids used."
            )
            payload_json = json.dumps({"question": question, "records": minimized_context})
            prefer_gemini = bool(
                selected_model and selected_model.strip().lower().startswith("gemini-")
            )
            if not prefer_gemini and is_apinex_key_configured():
                parsed, used_model = call_apinex_structured_with_fallback(
                    prompt_text=payload_json,
                    system_instruction=sys_prompt,
                    schema_cls=AssistantResponseSchema,
                    preferred_model=selected_model,
                    temperature=0.2,
                )
            else:
                parsed, used_model = call_gemini_structured(
                    contents=payload_json,
                    system_instruction=sys_prompt,
                    schema_cls=AssistantResponseSchema,
                    model=get_explanation_model_name(),
                    temperature=0.2,
                )
            record_audit_event(db, "assistant_cloud_query", f"reports={len(minimized_context)}")
            db.commit()
            return {
                "answer": parsed.answer,
                "sources": [s for s in sources if not parsed.cited_report_ids or s["report_id"] in parsed.cited_report_ids],
                "used_cloud_ai": True,
                "model_used": used_model,
                "disclaimer": EDUCATIONAL_DISCLAIMER,
            }
        except Exception:
            pass

    # Deterministic offline / no-consent fallback
    q_lower = question.lower()
    matched_canonicals: list[str] = []
    for alias, cname in ALIAS_TO_CANONICAL.items():
        if len(alias) >= 3 and alias in q_lower and cname not in matched_canonicals:
            matched_canonicals.append(cname)
    for cname, dname in DISPLAY_NAMES.items():
        if (cname.replace("_", " ") in q_lower or dname.lower() in q_lower) and cname not in matched_canonicals:
            matched_canonicals.append(cname)

    if "compare" in q_lower and len(reports) >= 2:
        comp = compare_reports(db, reports[1].id, reports[0].id)
        changed = comp["changed_markers"][:4] if comp else []
        summary_bits = [
            f"{c['display_name']}: {c['base_value']} -> {c['target_value']} {c['target_unit']} ({c['target_status']})"
            for c in changed
        ]
        answer = (
            f"Comparing Report #{reports[1].id} ({reports[1].report_date}) with Report #{latest.id} ({latest.report_date}): "
            + ("; ".join(summary_bits) if summary_bits else "no comparable changes detected.")
        )
    elif matched_canonicals:
        all_rows = (
            db.query(BiomarkerReading, Report)
            .join(Report, BiomarkerReading.report_id == Report.id)
            .filter(BiomarkerReading.canonical_name.in_(matched_canonicals))
            .order_by(Report.report_date.asc(), Report.id.asc())
            .all()
        )
        if all_rows:
            snippets = [
                f"{r.display_name} on {rep.report_date} ({rep.lab_name}): {r.value:g} {r.unit} [{r.status}]"
                for r, rep in all_rows[-8:]
            ]
            answer = "Retrieved local measurements: " + "; ".join(snippets) + "."
            sources = [
                {"report_id": rep.id, "report_date": rep.report_date, "lab_name": rep.lab_name}
                for _r, rep in all_rows[-8:]
            ]
        else:
            names = ", ".join(get_display_name(c) for c in matched_canonicals)
            answer = f"No local measurements found for {names} in your uploaded reports."
    elif flagged:
        flagged_str = ", ".join(
            f"{r.display_name} ({r.value:g} {r.unit}, {r.status})" for r in flagged[:6]
        )
        answer = (
            f"Your latest report (#{latest.id}, {latest.report_date}, {latest.lab_name}) contains "
            f"{len(latest.readings)} biomarkers with {len(flagged)} flagged: {flagged_str}."
        )
    else:
        answer = (
            f"Your latest report (#{latest.id}, {latest.report_date}, {latest.lab_name}) contains "
            f"{len(latest.readings)} biomarkers, and none are currently flagged."
        )

    return {
        "answer": answer,
        "sources": sources[:2],
        "used_cloud_ai": False,
        "disclaimer": EDUCATIONAL_DISCLAIMER,
    }


def export_report_csv(db: Session, report_id: int) -> str | None:
    """Export a report's evaluated readings as CSV string."""
    report = (
        db.query(Report)
        .options(joinedload(Report.readings))
        .filter(Report.id == report_id)
        .first()
    )
    if report is None:
        return None

    buf = io.StringIO()
    writer = csv.writer(buf)
    writer.writerow(
        [
            "report_id",
            "report_date",
            "lab_name",
            "canonical_name",
            "display_name",
            "raw_name",
            "panel",
            "loinc_code",
            "value",
            "unit",
            "ref_min",
            "ref_max",
            "status",
            "is_user_corrected",
            "extraction_confidence",
        ]
    )
    for r in report.readings:
        writer.writerow(
            [
                report.id,
                report.report_date,
                report.lab_name,
                r.canonical_name,
                r.display_name,
                r.raw_name,
                get_biomarker_panel(r.canonical_name),
                get_loinc_code(r.canonical_name) or "",
                r.value,
                r.unit,
                r.ref_min if r.ref_min is not None else "",
                r.ref_max if r.ref_max is not None else "",
                r.status,
                bool(getattr(r, "is_user_corrected", False)),
                float(getattr(r, "extraction_confidence", 0.95)),
            ]
        )
    record_audit_event(db, "export_csv", f"report_id={report_id}")
    db.commit()
    return buf.getvalue()


def export_all_data_json(db: Session) -> dict[str, Any]:
    """Export all local reports, timeline events, and reminders as a portable JSON backup."""
    reports = (
        db.query(Report)
        .options(joinedload(Report.readings))
        .order_by(Report.report_date.asc(), Report.id.asc())
        .all()
    )
    timeline = db.query(TimelineEvent).order_by(TimelineEvent.event_date.asc()).all()
    reminders = db.query(FollowUpReminder).order_by(FollowUpReminder.due_date.asc()).all()

    record_audit_event(db, "export_full_backup", f"reports={len(reports)}")
    db.commit()

    return {
        "exported_at": datetime.now(timezone.utc).isoformat(),
        "rule_version": RULE_VERSION,
        "disclaimer": EDUCATIONAL_DISCLAIMER,
        "reports": [
            {
                "report_id": rep.id,
                "report_date": rep.report_date,
                "date_inferred": rep.date_inferred,
                "lab_name": rep.lab_name,
                "provider_used": rep.provider_used,
                "quality_score": getattr(rep, "quality_score", 100),
                "readings": [
                    {
                        "canonical_name": r.canonical_name,
                        "display_name": r.display_name,
                        "raw_name": r.raw_name,
                        "value": r.value,
                        "unit": r.unit,
                        "ref_min": r.ref_min,
                        "ref_max": r.ref_max,
                        "status": r.status,
                        "is_user_corrected": bool(getattr(r, "is_user_corrected", False)),
                    }
                    for r in rep.readings
                ],
            }
            for rep in reports
        ],
        "timeline_events": [
            {
                "event_date": ev.event_date,
                "event_type": ev.event_type,
                "title": ev.title,
                "notes": ev.notes,
                "canonical_name": ev.canonical_name,
            }
            for ev in timeline
        ],
        "reminders": [
            {
                "canonical_name": rem.canonical_name,
                "display_name": rem.display_name,
                "due_date": rem.due_date,
                "reason": rem.reason,
                "suggested_by": rem.suggested_by,
                "completed": rem.completed,
            }
            for rem in reminders
        ],
    }


def get_privacy_status(db: Session) -> dict[str, Any]:
    """Return privacy, storage, AI provider, and audit log status without exposing secrets."""
    report_count = db.query(Report).count()
    reading_count = db.query(BiomarkerReading).count()
    timeline_count = db.query(TimelineEvent).count()
    reminder_count = db.query(FollowUpReminder).count()
    audits = (
        db.query(AuditEvent)
        .order_by(AuditEvent.id.desc())
        .limit(15)
        .all()
    )
    return {
        "llm_health": llm_health_status(),
        "local_storage": {
            "reports": report_count,
            "readings": reading_count,
            "timeline_events": timeline_count,
            "reminders": reminder_count,
        },
        "pii_protections": [
            "Explicit cloud-processing consent required before any upload or AI query",
            "Line-level and regex PII scrubbing (names, phones, emails, Aadhaar, PAN, IDs)",
            "Top 15% header cropping & EXIF stripping on scanned PDFs and images",
            "Zero retention of raw uploaded files (deleted immediately after extraction)",
            "CORS restricted to http://localhost:3000",
        ],
        "recent_audit_events": [
            {
                "id": a.id,
                "event_type": a.event_type,
                "detail": a.detail,
                "created_at": a.created_at.isoformat() if a.created_at else "",
            }
            for a in audits
        ],
    }


def clear_all_local_data(db: Session) -> dict[str, int]:
    """Delete all locally stored reports, timeline events, reminders, favorites, and audit logs."""
    reports_deleted = db.query(Report).delete()
    readings_deleted = db.query(BiomarkerReading).delete()
    timeline_deleted = db.query(TimelineEvent).delete()
    reminders_deleted = db.query(FollowUpReminder).delete()
    db.query(FavoriteBiomarker).delete()
    db.query(AuditEvent).delete()
    db.commit()
    return {
        "reports_deleted": reports_deleted,
        "readings_deleted": readings_deleted,
        "timeline_deleted": timeline_deleted,
        "reminders_deleted": reminders_deleted,
    }


def get_data_quality_summary(db: Session) -> dict[str, Any]:
    """Summarize data completeness, extraction confidence, and verification issues across all reports."""
    reports = (
        db.query(Report)
        .options(joinedload(Report.readings))
        .order_by(Report.report_date.desc(), Report.id.desc())
        .all()
    )
    if not reports:
        return {
            "total_reports": 0,
            "average_quality_score": 100,
            "unverified_reports": 0,
            "total_readings": 0,
            "missing_unit_count": 0,
            "missing_bounds_count": 0,
            "unrecognized_count": 0,
            "user_corrected_count": 0,
            "low_confidence_readings": [],
            "report_quality_list": [],
        }

    all_readings = [r for rep in reports for r in rep.readings]
    missing_unit = sum(1 for r in all_readings if not (r.unit or "").strip())
    missing_bounds = sum(1 for r in all_readings if r.ref_min is None and r.ref_max is None)
    unrecognized = sum(1 for r in all_readings if r.canonical_name not in DISPLAY_NAMES)
    corrected = sum(1 for r in all_readings if bool(getattr(r, "is_user_corrected", False)))
    avg_q = round(sum(int(getattr(rep, "quality_score", 100) or 100) for rep in reports) / len(reports))
    unverified = sum(1 for rep in reports if getattr(rep, "verification_status", "verified") == "needs_review")

    low_conf = [
        {
            "report_id": rep.id,
            "report_date": rep.report_date,
            "lab_name": rep.lab_name,
            "reading_id": r.id,
            "display_name": r.display_name,
            "value": r.value,
            "unit": r.unit,
            "extraction_confidence": float(getattr(r, "extraction_confidence", 0.95)),
            "status": r.status,
        }
        for rep in reports
        for r in rep.readings
        if float(getattr(r, "extraction_confidence", 0.95)) < 0.85
    ]

    report_list = [
        {
            "report_id": rep.id,
            "report_date": rep.report_date,
            "lab_name": rep.lab_name,
            "source_type": getattr(rep, "source_type", "digital_pdf"),
            "quality_score": int(getattr(rep, "quality_score", 100) or 100),
            "verification_status": getattr(rep, "verification_status", "verified"),
            "issues": json.loads(getattr(rep, "quality_issues", None) or "[]"),
            "reading_count": len(rep.readings),
        }
        for rep in reports
    ]

    return {
        "total_reports": len(reports),
        "average_quality_score": avg_q,
        "unverified_reports": unverified,
        "total_readings": len(all_readings),
        "missing_unit_count": missing_unit,
        "missing_bounds_count": missing_bounds,
        "unrecognized_count": unrecognized,
        "user_corrected_count": corrected,
        "low_confidence_readings": low_conf[:30],
        "report_quality_list": report_list,
    }


def get_organ_explorer(db: Session) -> dict[str, Any]:
    """Group all recorded biomarkers into the 8 clinical organ systems with latest readings."""
    rows = (
        db.query(BiomarkerReading, Report)
        .join(Report, BiomarkerReading.report_id == Report.id)
        .order_by(Report.report_date.asc(), Report.id.asc())
        .all()
    )
    latest_by_marker: dict[str, dict[str, Any]] = {}
    counts_by_marker: dict[str, int] = {}
    for reading, rep in rows:
        counts_by_marker[reading.canonical_name] = counts_by_marker.get(reading.canonical_name, 0) + 1
        latest_by_marker[reading.canonical_name] = {
            "canonical_name": reading.canonical_name,
            "display_name": reading.display_name,
            "latest_value": reading.value,
            "unit": reading.unit,
            "ref_min": reading.ref_min,
            "ref_max": reading.ref_max,
            "status": reading.status,
            "latest_date": rep.report_date,
            "lab_name": rep.lab_name,
            "loinc_code": get_loinc_code(reading.canonical_name),
            "observations": counts_by_marker[reading.canonical_name],
        }

    systems: list[dict[str, Any]] = []
    for panel_name in ORGAN_PANELS:
        markers = [
            m for cname, m in latest_by_marker.items() if get_biomarker_panel(cname) == panel_name
        ]
        flagged = sum(1 for m in markers if m["status"] in FLAGGED_STATUSES)
        systems.append(
            {
                "panel": panel_name,
                "tracked_count": len(markers),
                "flagged_count": flagged,
                "biomarkers": sorted(markers, key=lambda x: x["display_name"]),
            }
        )

    return {
        "note": "Educational organ-system grouping — laboratory measurements do not directly visualize organ tissue or establish a diagnosis.",
        "systems": systems,
    }


def list_favorite_biomarkers(db: Session) -> list[str]:
    """Return bookmarked canonical biomarker names."""
    rows = db.query(FavoriteBiomarker).order_by(FavoriteBiomarker.id.asc()).all()
    return [r.canonical_name for r in rows]


def toggle_favorite_biomarker(db: Session, canonical_name: str) -> dict[str, Any]:
    """Bookmark or unbookmark a biomarker."""
    existing = (
        db.query(FavoriteBiomarker)
        .filter(FavoriteBiomarker.canonical_name == canonical_name)
        .first()
    )
    if existing:
        db.delete(existing)
        db.commit()
        return {"canonical_name": canonical_name, "is_favorite": False}
    db.add(FavoriteBiomarker(canonical_name=canonical_name))
    db.commit()
    return {"canonical_name": canonical_name, "is_favorite": True}


def update_report_tags(db: Session, report_id: int, tags: list[str]) -> Report | None:
    """Update user-defined tags on a stored report."""
    report = (
        db.query(Report)
        .options(joinedload(Report.readings))
        .filter(Report.id == report_id)
        .first()
    )
    if report is None:
        return None
    cleaned = [t.strip()[:40] for t in tags if t and t.strip()][:10]
    report.tags = json.dumps(list(dict.fromkeys(cleaned)))
    db.commit()
    db.refresh(report)
    return report


def restore_backup_json(db: Session, payload: dict[str, Any]) -> dict[str, int]:
    """Restore reports, readings, timeline events, and reminders from a MediTrack JSON backup."""
    reports_in = payload.get("reports", [])
    timeline_in = payload.get("timeline_events", [])
    reminders_in = payload.get("reminders", [])

    restored_reports = 0
    restored_readings = 0
    for rep_data in reports_in:
        if not isinstance(rep_data, dict):
            continue
        readings_in = rep_data.get("readings", [])
        rep = Report(
            stored_filename="restored_backup.json",
            report_date=str(rep_data.get("report_date", date.today().isoformat()))[:10],
            date_inferred=bool(rep_data.get("date_inferred", False)),
            lab_name=str(rep_data.get("lab_name", "Restored Lab"))[:120],
            disclaimer=EDUCATIONAL_DISCLAIMER,
            critical_alerts="[]",
            clinical_summary="[]",
            provider_used=rep_data.get("provider_used", "backup"),
            quality_score=int(rep_data.get("quality_score", 100)),
        )
        crit_alerts: list[str] = []
        for r_data in readings_in:
            if not isinstance(r_data, dict):
                continue
            ev = evaluate_reading(
                raw_name=str(r_data.get("raw_name") or r_data.get("canonical_name") or "Unknown"),
                value=float(r_data.get("value", 0.0)),
                unit=str(r_data.get("unit", "")),
                ref_min=r_data.get("ref_min"),
                ref_max=r_data.get("ref_max"),
            )
            if ev.status == "CRITICAL":
                crit_alerts.append(f"CRITICAL {ev.display_name}: {ev.value:g} {ev.unit}".strip())
            rep.readings.append(
                BiomarkerReading(
                    canonical_name=ev.canonical_name,
                    display_name=ev.display_name,
                    raw_name=ev.raw_name,
                    value=ev.value,
                    unit=ev.unit,
                    ref_min=ev.ref_min,
                    ref_max=ev.ref_max,
                    status=ev.status,
                    is_user_corrected=bool(r_data.get("is_user_corrected", False)),
                    rule_version=RULE_VERSION,
                )
            )
            restored_readings += 1
        rep.critical_alerts = json.dumps(crit_alerts)
        db.add(rep)
        restored_reports += 1

    restored_events = 0
    for ev_data in timeline_in:
        if not isinstance(ev_data, dict) or not ev_data.get("title"):
            continue
        db.add(
            TimelineEvent(
                event_date=str(ev_data.get("event_date", date.today().isoformat()))[:10],
                event_type=str(ev_data.get("event_type", "note"))[:32],
                title=str(ev_data["title"])[:200],
                notes=str(ev_data.get("notes", "")),
                canonical_name=ev_data.get("canonical_name"),
            )
        )
        restored_events += 1

    restored_reminders = 0
    for rem_data in reminders_in:
        if not isinstance(rem_data, dict) or not rem_data.get("canonical_name"):
            continue
        cname = str(rem_data["canonical_name"])
        db.add(
            FollowUpReminder(
                canonical_name=cname,
                display_name=get_display_name(cname),
                due_date=str(rem_data.get("due_date", date.today().isoformat()))[:10],
                reason=str(rem_data.get("reason", "")),
                suggested_by=str(rem_data.get("suggested_by", "Backup"))[:64],
                completed=bool(rem_data.get("completed", False)),
            )
        )
        restored_reminders += 1

    record_audit_event(db, "backup_restored", f"reports={restored_reports}")
    db.commit()
    return {
        "restored_reports": restored_reports,
        "restored_readings": restored_readings,
        "restored_timeline_events": restored_events,
        "restored_reminders": restored_reminders,
    }
