"""Longitudinal multi-report management, duplicate detection, date confirmation, and multi-series analytics."""

from __future__ import annotations

import csv
import io
import json
from datetime import datetime
from typing import Any

from sqlalchemy.orm import Session, joinedload

from ai_extractor import ProcessedReportResult
from app.clinical.date_parser import parse_single_date_token
from app.services.intelligence_service import _compute_delta, _trend_direction, record_audit_event
from clinical_engine import FLAGGED_STATUSES, RULE_VERSION, get_biomarker_panel
from models import BiomarkerReading, Report, TimelineEvent


def find_duplicate_report(
    db: Session,
    *,
    file_hash: str | None = None,
    report_fingerprint: str | None = None,
    lab_name: str | None = None,
    report_date: str | None = None,
) -> dict[str, Any] | None:
    """Detect exact file hash, content fingerprint, or same-lab/same-date duplicates."""
    if file_hash:
        by_hash = db.query(Report).filter(Report.file_hash == file_hash).first()
        if by_hash:
            return {
                "report_id": by_hash.id,
                "report_date": by_hash.report_date,
                "lab_name": by_hash.lab_name,
                "report_name": getattr(by_hash, "report_name", "Laboratory Report"),
                "match_reason": "identical_file_hash",
            }

    if report_fingerprint:
        by_fp = db.query(Report).filter(Report.report_fingerprint == report_fingerprint).first()
        if by_fp:
            return {
                "report_id": by_fp.id,
                "report_date": by_fp.report_date,
                "lab_name": by_fp.lab_name,
                "report_name": getattr(by_fp, "report_name", "Laboratory Report"),
                "match_reason": "identical_biomarker_fingerprint",
            }

    if lab_name and report_date:
        same_day = (
            db.query(Report)
            .filter(Report.report_date == report_date)
            .all()
        )
        for rep in same_day:
            if rep.lab_name.strip().lower() == lab_name.strip().lower():
                return {
                    "report_id": rep.id,
                    "report_date": rep.report_date,
                    "lab_name": rep.lab_name,
                    "report_name": getattr(rep, "report_name", "Laboratory Report"),
                    "match_reason": "same_lab_and_date",
                }
    return None


def persist_processed_report(
    db: Session,
    processed: ProcessedReportResult,
    duplicate_action: str = "allow",
) -> tuple[Report | None, dict[str, Any] | None]:
    """
    Persist a processed report transactionally with optional duplicate handling:
      - allow: persist and return (report, duplicate_match_if_any)
      - skip: if duplicate exists, return (None, duplicate_match)
      - replace: if duplicate exists, delete old report and persist new one
    """
    dup = find_duplicate_report(
        db,
        file_hash=processed.file_hash,
        report_fingerprint=processed.report_fingerprint,
        lab_name=processed.lab_name,
        report_date=processed.report_date,
    )

    if dup and duplicate_action == "skip":
        return None, dup

    if dup and duplicate_action == "replace":
        old = db.query(Report).filter(Report.id == dup["report_id"]).first()
        if old is not None:
            db.delete(old)
            db.flush()

    report = Report(
        stored_filename=processed.stored_filename,
        report_name=processed.report_name,
        report_type=processed.report_type,
        report_date=processed.report_date,
        collection_date=processed.collection_date,
        test_date=processed.test_date,
        verification_date=processed.verification_date,
        date_source=processed.date_source,
        date_confidence=processed.date_confidence,
        requires_date_confirmation=processed.requires_date_confirmation,
        detected_dates_json=json.dumps(processed.detected_dates),
        date_inferred=processed.date_inferred,
        lab_name=processed.lab_name,
        file_hash=processed.file_hash,
        report_fingerprint=processed.report_fingerprint,
        provider_used=processed.provider_used,
        disclaimer=processed.disclaimer,
        critical_alerts=json.dumps(processed.critical_alerts),
        clinical_summary=json.dumps(processed.clinical_summary),
        source_type=processed.source_type,
        quality_score=processed.quality_score,
        quality_issues=json.dumps(processed.quality_issues),
        verification_status=processed.verification_status,
    )
    for item in processed.readings:
        ev = item.evaluated
        report.readings.append(
            BiomarkerReading(
                canonical_name=ev.canonical_name,
                display_name=ev.display_name,
                raw_name=ev.raw_name,
                value=ev.value,
                unit=ev.unit,
                ref_min=ev.ref_min,
                ref_max=ev.ref_max,
                status=ev.status,
                explanation=item.explanation,
                doctor_questions=json.dumps(item.doctor_questions),
                extraction_confidence=item.extraction_confidence,
                rule_version=RULE_VERSION,
            )
        )

    db.add(report)
    db.flush()
    db.add(
        TimelineEvent(
            event_date=report.report_date,
            event_type="report_upload",
            title=f"{report.report_type} — {report.lab_name}",
            notes=f"{len(report.readings)} biomarkers analyzed ({len(processed.critical_alerts)} critical).",
            report_id=report.id,
        )
    )
    record_audit_event(
        db,
        "report_uploaded",
        f"report_id={report.id} provider={processed.provider_used} readings={len(report.readings)}",
    )
    db.commit()
    db.refresh(report)
    return report, dup


def get_chronological_reports(
    db: Session,
    *,
    sort: str = "desc",
    year: str | None = None,
    month: str | None = None,
    start_date: str | None = None,
    end_date: str | None = None,
    lab_name: str | None = None,
    report_type: str | None = None,
    biomarker: str | None = None,
    status: str | None = None,
    needs_date_confirmation: bool | None = None,
) -> dict[str, Any]:
    """Return chronologically arranged reports with rich filtering and overview metrics."""
    all_reports = (
        db.query(Report)
        .options(joinedload(Report.readings))
        .order_by(Report.report_date.asc(), Report.id.asc())
        .all()
    )

    biomarker_counts: dict[str, int] = {}
    available_labs: set[str] = set()
    available_years: set[str] = set()
    available_types: set[str] = set()
    review_count = 0

    for rep in all_reports:
        available_labs.add(rep.lab_name)
        if len(rep.report_date) >= 4:
            available_years.add(rep.report_date[:4])
        available_types.add(getattr(rep, "report_type", "General Lab Panel") or "General Lab Panel")
        if getattr(rep, "requires_date_confirmation", False) or getattr(rep, "verification_status", "") == "needs_review":
            review_count += 1
        seen_in_rep: set[str] = set()
        for r in rep.readings:
            if r.canonical_name not in seen_in_rep:
                biomarker_counts[r.canonical_name] = biomarker_counts.get(r.canonical_name, 0) + 1
                seen_in_rep.add(r.canonical_name)

    q_bio = biomarker.strip().lower() if biomarker else ""
    q_lab = lab_name.strip().lower() if lab_name else ""
    q_type = report_type.strip().lower() if report_type else ""
    q_status = status.strip().upper() if status else ""

    filtered: list[dict[str, Any]] = []
    for rep in all_reports:
        if year and not rep.report_date.startswith(year.strip()):
            continue
        if month:
            m_norm = month.strip().zfill(2)
            if len(rep.report_date) < 7 or rep.report_date[5:7] != m_norm:
                continue
        if start_date and rep.report_date < start_date:
            continue
        if end_date and rep.report_date > end_date:
            continue
        if q_lab and q_lab not in rep.lab_name.lower():
            continue
        rep_type = getattr(rep, "report_type", "General Lab Panel") or "General Lab Panel"
        if q_type and q_type not in rep_type.lower():
            continue
        if needs_date_confirmation is not None and bool(getattr(rep, "requires_date_confirmation", False)) != needs_date_confirmation:
            continue
        if q_bio and not any(
            q_bio in r.canonical_name.lower() or q_bio in r.display_name.lower() or q_bio in r.raw_name.lower()
            for r in rep.readings
        ):
            continue
        if q_status:
            if q_status == "ATTENTION":
                if not any(r.status in FLAGGED_STATUSES for r in rep.readings):
                    continue
            elif q_status == "NEEDS_REVIEW":
                if getattr(rep, "verification_status", "verified") != "needs_review" and not getattr(rep, "requires_date_confirmation", False):
                    continue
            elif not any(r.status == q_status for r in rep.readings):
                continue

        flagged_count = sum(1 for r in rep.readings if r.status in FLAGGED_STATUSES)
        critical_count = sum(1 for r in rep.readings if r.status == "CRITICAL")
        filtered.append(
            {
                "report_id": rep.id,
                "report_name": getattr(rep, "report_name", "Laboratory Report") or "Laboratory Report",
                "report_type": rep_type,
                "report_date": rep.report_date,
                "selected_observation_date": rep.report_date,
                "collection_date": getattr(rep, "collection_date", None),
                "test_date": getattr(rep, "test_date", None),
                "verification_date": getattr(rep, "verification_date", None),
                "date_source": getattr(rep, "date_source", "report_date") or "report_date",
                "date_confidence": float(getattr(rep, "date_confidence", 0.95) or 0.95),
                "requires_date_confirmation": bool(getattr(rep, "requires_date_confirmation", False)),
                "date_inferred": rep.date_inferred,
                "detected_dates": json.loads(getattr(rep, "detected_dates_json", "[]") or "[]"),
                "lab_name": rep.lab_name,
                "reading_count": len(rep.readings),
                "flagged_count": flagged_count,
                "critical_count": critical_count,
                "verification_status": getattr(rep, "verification_status", "verified") or "verified",
                "quality_score": int(getattr(rep, "quality_score", 100) or 100),
                "source_type": getattr(rep, "source_type", "digital_pdf") or "digital_pdf",
            }
        )

    if sort.lower() != "asc":
        filtered.reverse()

    return {
        "summary": {
            "total_reports": len(all_reports),
            "tracked_biomarkers": len(biomarker_counts),
            "multi_point_biomarkers": sum(1 for c in biomarker_counts.values() if c >= 2),
            "earliest_date": all_reports[0].report_date if all_reports else None,
            "latest_date": all_reports[-1].report_date if all_reports else None,
            "reports_needing_review": review_count,
            "available_labs": sorted(available_labs),
            "available_years": sorted(available_years, reverse=True),
            "available_report_types": sorted(available_types),
        },
        "reports": filtered,
    }


def update_report_metadata(
    db: Session,
    report_id: int,
    *,
    selected_observation_date: str | None = None,
    lab_name: str | None = None,
    report_name: str | None = None,
    report_type: str | None = None,
) -> Report | None:
    """Confirm/correct observation date or metadata while preserving original detected dates."""
    report = (
        db.query(Report)
        .options(joinedload(Report.readings))
        .filter(Report.id == report_id)
        .first()
    )
    if report is None:
        return None

    if selected_observation_date is not None:
        parsed = parse_single_date_token(selected_observation_date)
        if not parsed:
            raise ValueError("Date must be a valid calendar date (e.g. YYYY-MM-DD).")
        report.report_date = parsed
        report.date_source = "user_confirmed"
        report.date_confidence = 1.0
        report.requires_date_confirmation = False
        report.date_inferred = False
        if getattr(report, "verification_status", "verified") == "needs_review":
            report.verification_status = "verified"
        db.query(TimelineEvent).filter(
            TimelineEvent.report_id == report.id,
            TimelineEvent.event_type == "report_upload",
        ).update({"event_date": parsed})

    if lab_name is not None and lab_name.strip():
        report.lab_name = lab_name.strip()
    if report_name is not None and report_name.strip():
        report.report_name = report_name.strip()
    if report_type is not None and report_type.strip():
        report.report_type = report_type.strip()

    record_audit_event(db, "report_metadata_updated", f"report_id={report.id}")
    db.commit()
    db.refresh(report)
    return report


def compare_multiple_reports(db: Session, report_ids: list[int]) -> dict[str, Any] | None:
    """Compare 2 or more chronological reports preserving each report's reference range."""
    unique_ids = list(dict.fromkeys(report_ids))
    if len(unique_ids) < 2:
        return None

    reports = (
        db.query(Report)
        .options(joinedload(Report.readings))
        .filter(Report.id.in_(unique_ids))
        .order_by(Report.report_date.asc(), Report.id.asc())
        .all()
    )
    if len(reports) < 2:
        return None

    readings_by_rep = [
        {r.canonical_name: r for r in rep.readings}
        for rep in reports
    ]
    all_canonicals: list[str] = []
    seen_c: set[str] = set()
    for rep_map in readings_by_rep:
        for cname in rep_map:
            if cname not in seen_c:
                seen_c.add(cname)
                all_canonicals.append(cname)

    rows: list[dict[str, Any]] = []
    for cname in all_canonicals:
        cells: list[dict[str, Any] | None] = []
        present_readings: list[BiomarkerReading] = []
        display_name = cname
        for rep, rep_map in zip(reports, readings_by_rep):
            r = rep_map.get(cname)
            if r is None:
                cells.append(None)
            else:
                display_name = r.display_name
                present_readings.append(r)
                cells.append(
                    {
                        "report_id": rep.id,
                        "report_date": rep.report_date,
                        "lab_name": rep.lab_name,
                        "value": r.value,
                        "unit": r.unit,
                        "ref_min": r.ref_min,
                        "ref_max": r.ref_max,
                        "status": r.status,
                    }
                )

        first_r = present_readings[0] if present_readings else None
        last_r = present_readings[-1] if present_readings else None
        unit_comparable = bool(
            len(present_readings) >= 2
            and first_r is not None
            and last_r is not None
            and all(p.unit == first_r.unit for p in present_readings)
        )
        abs_delta, pct_delta = (
            _compute_delta(first_r.value, last_r.value)
            if unit_comparable and first_r is not None and last_r is not None
            else (None, None)
        )
        direction = (
            _trend_direction(abs_delta, first_r.value)
            if abs_delta is not None and first_r is not None
            else ("single_observation" if len(present_readings) == 1 else "unit_mismatch")
        )
        ref_changed = bool(
            unit_comparable
            and any(
                (p.ref_min != first_r.ref_min or p.ref_max != first_r.ref_max)
                for p in present_readings[1:]
                if first_r is not None
            )
        )

        rows.append(
            {
                "canonical_name": cname,
                "display_name": display_name,
                "panel": get_biomarker_panel(cname),
                "observations": cells,
                "abs_delta": abs_delta,
                "pct_delta": pct_delta,
                "direction": direction,
                "unit_comparable": unit_comparable,
                "ref_range_changed": ref_changed,
                "missing_in_count": sum(1 for c in cells if c is None),
            }
        )

    rows.sort(key=lambda r: (r["missing_in_count"], -(abs(r["pct_delta"] or 0.0))))
    return {
        "reports": [
            {
                "report_id": rep.id,
                "report_name": getattr(rep, "report_name", "Laboratory Report"),
                "report_date": rep.report_date,
                "lab_name": rep.lab_name,
            }
            for rep in reports
        ],
        "rows": rows,
        "disclaimer": "Educational comparison only — numerical change does not imply medical diagnosis.",
    }


def get_multi_biomarker_series(
    db: Session,
    canonical_names: list[str],
    *,
    start_date: str | None = None,
    end_date: str | None = None,
) -> dict[str, Any]:
    """Fetch chronological observations across multiple biomarkers preserving historical ranges."""
    clean_names = [c.strip() for c in canonical_names if c.strip()]
    if not clean_names:
        return {"series": []}

    q = (
        db.query(BiomarkerReading, Report)
        .join(Report, BiomarkerReading.report_id == Report.id)
        .filter(BiomarkerReading.canonical_name.in_(clean_names))
    )
    if start_date:
        q = q.filter(Report.report_date >= start_date)
    if end_date:
        q = q.filter(Report.report_date <= end_date)
    rows = q.order_by(Report.report_date.asc(), Report.id.asc()).all()

    grouped: dict[str, dict[str, Any]] = {}
    for reading, rep in rows:
        entry = grouped.setdefault(
            reading.canonical_name,
            {
                "canonical_name": reading.canonical_name,
                "display_name": reading.display_name,
                "unit": reading.unit,
                "panel": get_biomarker_panel(reading.canonical_name),
                "points": [],
            },
        )
        entry["points"].append(
            {
                "report_id": rep.id,
                "report_date": rep.report_date,
                "lab_name": rep.lab_name,
                "value": reading.value,
                "unit": reading.unit,
                "ref_min": reading.ref_min,
                "ref_max": reading.ref_max,
                "status": reading.status,
            }
        )

    return {"series": [grouped[c] for c in clean_names if c in grouped]}


def export_chronological_csv(reports: list[dict[str, Any]]) -> str:
    """Export chronological report directory to CSV."""
    buf = io.StringIO()
    writer = csv.writer(buf)
    writer.writerow([
        "Report ID",
        "Observation Date",
        "Collection Date",
        "Test Date",
        "Date Source",
        "Needs Date Confirmation",
        "Report Name",
        "Report Type",
        "Laboratory",
        "Total Biomarkers",
        "Flagged",
        "Critical",
        "Quality Score",
        "Verification Status",
    ])
    for r in reports:
        writer.writerow([
            r["report_id"],
            r["report_date"],
            r.get("collection_date") or "",
            r.get("test_date") or "",
            r.get("date_source") or "",
            r.get("requires_date_confirmation"),
            r.get("report_name") or "",
            r.get("report_type") or "",
            r["lab_name"],
            r["reading_count"],
            r["flagged_count"],
            r["critical_count"],
            r["quality_score"],
            r["verification_status"],
        ])
    return buf.getvalue()
