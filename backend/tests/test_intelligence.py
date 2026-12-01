from __future__ import annotations

from types import SimpleNamespace

from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker

from app.ai.gemini_client import compute_backoff_seconds
from app.clinical.intelligence import (
    compute_calculated_biomarkers,
    run_report_quality_checks,
    score_reading_confidence,
)
from app.services.intelligence_service import (
    answer_health_question,
    build_consultation_summary,
    clear_all_local_data,
    compare_reports,
    correct_reading_and_recompute,
    export_all_data_json,
    export_report_csv,
    get_biomarker_passport_detail,
    get_biomarker_passport_list,
    get_biomarker_relationships,
    get_dashboard_overview,
    get_data_quality_summary,
    get_missing_biomarkers,
    get_organ_explorer,
    get_privacy_status,
    list_favorite_biomarkers,
    restore_backup_json,
    search_health_data,
    toggle_favorite_biomarker,
    update_report_tags,
)
from clinical_engine import evaluate_reading, explain_status_reason, get_biomarker_metadata
from database import Base
from models import BiomarkerReading, FollowUpReminder, Report, TimelineEvent


def _make_memory_db():
    engine = create_engine("sqlite:///:memory:", connect_args={"check_same_thread": False})
    Base.metadata.create_all(bind=engine)
    SessionLocal = sessionmaker(autocommit=False, autoflush=False, bind=engine)
    return SessionLocal(), engine


def test_backoff_respects_retry_after_and_bounds() -> None:
    assert compute_backoff_seconds(0, retry_after=4.5) == 4.5
    assert compute_backoff_seconds(0, retry_after=999.0) == 12.0
    d0 = compute_backoff_seconds(0)
    d2 = compute_backoff_seconds(2)
    assert 1.0 <= d0 <= 12.0
    assert 4.0 <= d2 <= 12.0


def test_calculated_biomarkers_and_quality_checks() -> None:
    r_tc = evaluate_reading("Total Cholesterol", 210.0, "mg/dL", 0.0, 200.0)
    r_hdl = evaluate_reading("HDL", 50.0, "mg/dL", 40.0, 80.0)
    r_ast = evaluate_reading("SGOT", 48.0, "U/L", 10.0, 40.0)
    r_alt = evaluate_reading("SGPT", 24.0, "U/L", 7.0, 40.0)
    r_missing = evaluate_reading("Custom Marker", 12.0, "", None, None)

    calc = compute_calculated_biomarkers([r_tc, r_hdl, r_ast, r_alt])
    by_name = {c.canonical_name: c for c in calc}
    assert by_name["non_hdl_cholesterol"].value == 160.0
    assert by_name["non_hdl_cholesterol"].formula == "Total Cholesterol - HDL Cholesterol"
    assert by_name["ast_alt_ratio"].value == 2.0

    quality, confs = run_report_quality_checks([r_tc, r_hdl, r_missing], source_type="digital_pdf")
    assert quality.needs_review is True
    assert any(i.code == "MISSING_UNIT" for i in quality.issues)
    assert confs[2] < confs[0]
    assert score_reading_confidence(r_tc) > 0.85

    meta = get_biomarker_metadata("hemoglobin")
    assert meta["loinc_code"] == "718-7"
    assert "hb" in meta["aliases"]


def test_longitudinal_intelligence_services_end_to_end() -> None:
    db, engine = _make_memory_db()
    try:
        rep1 = Report(
            stored_filename="r1.pdf",
            report_date="2025-11-15",
            date_inferred=False,
            lab_name="Alpha Labs",
            disclaimer="Educational only",
            critical_alerts="[]",
            clinical_summary="[]",
            provider_used="mock",
        )
        rep1.readings.extend([
            BiomarkerReading(
                canonical_name="hemoglobin", display_name="Hemoglobin", raw_name="Hb",
                value=11.5, unit="g/dL", ref_min=13.0, ref_max=17.0, status="LOW",
                explanation="Below range", doctor_questions='["Q1?", "Q2?"]',
            ),
            BiomarkerReading(
                canonical_name="ldl", display_name="LDL Cholesterol", raw_name="LDL",
                value=145.0, unit="mg/dL", ref_min=0.0, ref_max=100.0, status="HIGH",
                explanation="Above range", doctor_questions='["Q3?", "Q4?"]',
            ),
            BiomarkerReading(
                canonical_name="vitamin_d", display_name="Vitamin D (25-OH)", raw_name="Vit D",
                value=22.0, unit="ng/mL", ref_min=30.0, ref_max=100.0, status="LOW",
            ),
        ])

        rep2 = Report(
            stored_filename="r2.pdf",
            report_date="2026-05-15",
            date_inferred=False,
            lab_name="Beta Diagnostics",
            disclaimer="Educational only",
            critical_alerts="[]",
            clinical_summary="[]",
            provider_used="mock",
        )
        rep2.readings.extend([
            BiomarkerReading(
                canonical_name="hemoglobin", display_name="Hemoglobin", raw_name="Haemoglobin",
                value=13.8, unit="g/dL", ref_min=12.5, ref_max=16.5, status="NORMAL",
            ),
            BiomarkerReading(
                canonical_name="ldl", display_name="LDL Cholesterol", raw_name="LDL-C",
                value=120.0, unit="mg/dL", ref_min=0.0, ref_max=100.0, status="HIGH",
            ),
            BiomarkerReading(
                canonical_name="hba1c", display_name="HbA1c", raw_name="HbA1c",
                value=5.8, unit="%", ref_min=4.0, ref_max=5.6, status="HIGH",
            ),
        ])

        db.add_all([rep1, rep2])
        db.flush()
        db.add(FollowUpReminder(
            canonical_name="ldl", display_name="LDL Cholesterol",
            due_date="2026-12-15", reason="Repeat lipid panel", suggested_by="Dr. Rao",
        ))
        db.add(TimelineEvent(
            event_date="2026-05-20", event_type="consultation",
            title="Follow-up visit", notes="Discussed LDL and HbA1c",
        ))
        db.commit()

        # Overview
        overview = get_dashboard_overview(db)
        assert overview["total_reports"] == 2
        assert overview["total_biomarkers_tracked"] == 4
        assert overview["latest_report"]["report_id"] == rep2.id

        # Comparison
        comp = compare_reports(db, rep1.id, rep2.id)
        assert comp is not None
        assert comp["lab_changed"] is True
        assert any(m["canonical_name"] == "hemoglobin" for m in comp["resolved_to_normal"])
        assert any(m["canonical_name"] == "hba1c" for m in comp["newly_introduced"])
        assert any(m["canonical_name"] == "vitamin_d" for m in comp["removed_markers"])

        # Missing biomarkers
        missing = get_missing_biomarkers(db, rep2.id)
        assert missing is not None
        assert missing["missing_count"] == 1
        assert missing["missing_biomarkers"][0]["canonical_name"] == "vitamin_d"

        # Biomarker passport
        passport_list = get_biomarker_passport_list(db)
        assert len(passport_list) == 4
        hb_detail = get_biomarker_passport_detail(db, "hemoglobin")
        assert hb_detail["statistics"]["observation_count"] == 2
        assert hb_detail["statistics"]["abs_change_since_first"] == 2.3

        # Human-in-the-loop correction
        hb_r2 = next(r for r in rep2.readings if r.canonical_name == "hemoglobin")
        updated = correct_reading_and_recompute(
            db, rep2.id, hb_r2.id, value=6.5, unit="g/dL", ref_min=12.5, ref_max=16.5
        )
        assert updated is not None
        corrected_hb = next(r for r in updated.readings if r.id == hb_r2.id)
        assert corrected_hb.status == "CRITICAL"
        assert corrected_hb.is_user_corrected is True
        assert corrected_hb.original_value == 13.8

        # Consultation summary, search, assistant, relationships, exports & privacy
        consult = build_consultation_summary(db, rep2.id)
        assert consult is not None
        assert len(consult["flagged_findings"]) >= 2

        search = search_health_data(db, "Beta")
        assert len(search["reports"]) == 1

        ans = answer_health_question(db, "What does my latest report contain?", consent=False)
        assert ans["used_cloud_ai"] is False
        assert "Beta Diagnostics" in ans["answer"]

        rels = get_biomarker_relationships(db)
        assert "does not establish causation" in rels["note"]

        csv_out = export_report_csv(db, rep2.id)
        assert csv_out is not None and "Beta Diagnostics" in csv_out

        backup = export_all_data_json(db)
        assert len(backup["reports"]) == 2

        priv = get_privacy_status(db)
        assert priv["local_storage"]["reports"] == 2

        cleared = clear_all_local_data(db)
        assert cleared["reports_deleted"] == 2
        assert get_dashboard_overview(db)["total_reports"] == 0

        # Backup restore
        restored = restore_backup_json(db, backup)
        assert restored["restored_reports"] == 2
        assert restored["restored_readings"] == 6
        assert get_dashboard_overview(db)["total_reports"] == 2

        # Quality summary, organ explorer, favorites, tags, and status_reason
        qual = get_data_quality_summary(db)
        assert qual["total_reports"] == 2
        organs = get_organ_explorer(db)
        assert len(organs["systems"]) == 8

        fav1 = toggle_favorite_biomarker(db, "hemoglobin")
        assert fav1["is_favorite"] is True
        assert list_favorite_biomarkers(db) == ["hemoglobin"]
        fav2 = toggle_favorite_biomarker(db, "hemoglobin")
        assert fav2["is_favorite"] is False

        restored_rep = db.query(Report).first()
        assert restored_rep is not None
        tagged = update_report_tags(db, restored_rep.id, ["Annual Checkup", "Fasting"])
        assert tagged is not None and "Annual Checkup" in tagged.tags

        reason = explain_status_reason("hemoglobin", 6.5, "g/dL", 13.0, 17.0, "CRITICAL")
        assert "critical panic threshold" in reason.lower()

        ans_specific = answer_health_question(db, "Show all my previous Hemoglobin measurements", consent=False)
        assert "Hemoglobin" in ans_specific["answer"]
    finally:
        db.close()
        engine.dispose()
