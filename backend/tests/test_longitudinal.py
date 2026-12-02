"""Comprehensive tests for multi-report batch ingestion, structured date parsing, duplicate detection, and longitudinal analytics."""

from __future__ import annotations

import pymupdf as fitz
from fastapi.testclient import TestClient

from app.clinical.date_parser import parse_single_date_token, resolve_structured_report_dates


def _pdf(lines: list[str]) -> bytes:
    doc = fitz.open()
    page = doc.new_page()
    y = 60
    for line in lines:
        page.insert_text((50, y), line, fontsize=11)
        y += 18
    data = doc.tobytes()
    doc.close()
    return data


def test_date_formats_and_collection_priority() -> None:
    assert parse_single_date_token("15-11-2025") == "2025-11-15"
    assert parse_single_date_token("15/11/2025") == "2025-11-15"
    assert parse_single_date_token("15.11.2025") == "2025-11-15"
    assert parse_single_date_token("2025-11-15") == "2025-11-15"
    assert parse_single_date_token("15 Nov 2025") == "2025-11-15"
    assert parse_single_date_token("15 November 2025") == "2025-11-15"
    assert parse_single_date_token("May 15, 2026") == "2026-05-15"
    assert parse_single_date_token("99-99-2025") is None

    text = "\n".join([
        "Print Date: 20-11-2025",
        "Report Date: 18-11-2025",
        "Sample Collection Date: 15-11-2025",
        "Verified On: 19-11-2025",
    ])
    res = resolve_structured_report_dates(None, text, "scan.pdf")
    assert res.selected_observation_date == "2025-11-15"
    assert res.collection_date == "2025-11-15"
    assert res.report_date == "2025-11-18"
    assert res.verification_date == "2025-11-19"
    assert res.date_source == "collection_date"
    assert res.requires_date_confirmation is False


def test_ambiguous_and_missing_dates_require_confirmation() -> None:
    ambiguous = "Report Date: 18-11-2025\nVerified On: 20-11-2025"
    res_amb = resolve_structured_report_dates(None, ambiguous, "lab.pdf")
    assert res_amb.requires_date_confirmation is True

    res_missing = resolve_structured_report_dates(None, "Haemoglobin: 13.5 g/dL", "unknown.pdf")
    assert res_missing.date_inferred is True
    assert res_missing.requires_date_confirmation is True
    assert res_missing.date_source == "upload_fallback"


def test_batch_upload_partial_success_duplicates_and_multi_compare(client: TestClient) -> None:
    r1 = _pdf([
        "Lab Name: Kaveri Diagnostics",
        "Collection Date: 15-01-2022",
        "Haemoglobin: 11.5 g/dL (13.0 - 17.0)",
        "LDL Cholesterol: 145 mg/dL (< 100)",
    ])
    r2 = _pdf([
        "Lab Name: Narmada PathLabs",
        "Sample Date: May 15, 2023",
        "Haemoglobin: 13.2 g/dL (13.0 - 17.0)",
        "LDL Cholesterol: 118 mg/dL (< 110)",
    ])
    r3 = _pdf([
        "Lab Name: Deccan Clinical Lab",
        "Date: 15 Jul 2024",
        "Haemoglobin: 14.1 g/dL (13.0 - 17.0)",
        "LDL Cholesterol: 92 mg/dL (< 100)",
    ])

    # Batch with 3 valid PDFs + 1 invalid .txt file -> partial success (3 succeeded, 1 failed)
    batch_resp = client.post(
        "/api/reports/batch-upload",
        files=[
            ("files", ("r1.pdf", r1, "application/pdf")),
            ("files", ("bad.txt", b"not a lab", "text/plain")),
            ("files", ("r2.pdf", r2, "application/pdf")),
            ("files", ("r3.pdf", r3, "application/pdf")),
        ],
        data={"consent": "true", "duplicate_action": "allow"},
    )
    assert batch_resp.status_code == 200
    payload = batch_resp.json()
    assert payload["total"] == 4
    assert payload["succeeded"] == 3
    assert payload["failed"] == 1

    # Chronological endpoint arranges 2022 -> 2023 -> 2024
    chrono = client.get("/api/reports/chronological?sort=asc").json()
    assert chrono["summary"]["total_reports"] == 3
    assert chrono["summary"]["earliest_date"] == "2022-01-15"
    assert chrono["summary"]["latest_date"] == "2024-07-15"
    ids = [r["report_id"] for r in chrono["reports"]]

    # Duplicate check detects identical file hash
    dup_check = client.post(
        "/api/reports/check-duplicate",
        files={"file": ("r1.pdf", r1, "application/pdf")},
    ).json()
    assert dup_check["is_duplicate"] is True
    assert dup_check["match"]["match_reason"] == "identical_file_hash"

    # Multi-report comparison across all 3 preserves each report's historical bounds
    comp = client.get(f"/api/comparisons/multi?report_ids={','.join(map(str, ids))}").json()
    assert len(comp["reports"]) == 3
    ldl_row = next(row for row in comp["rows"] if row["canonical_name"] == "ldl")
    assert ldl_row["ref_range_changed"] is True
    assert ldl_row["abs_delta"] == -53.0

    # Multi-biomarker analytics series & CSV export
    series = client.get("/api/analytics/series?biomarkers=hemoglobin,ldl").json()
    assert len(series["series"]) == 2
    csv_resp = client.get("/api/reports/export/csv")
    assert csv_resp.status_code == 200
    assert "Observation Date" in csv_resp.text

    # Confirm/correct date metadata preserves collection_date
    patched = client.patch(
        f"/api/reports/{ids[0]}/metadata",
        json={"selected_observation_date": "2022-01-16", "report_name": "Baseline Checkup"},
    )
    assert patched.status_code == 200
    assert patched.json()["report_date"] == "2022-01-16"
    assert patched.json()["collection_date"] == "2022-01-15"
    assert patched.json()["date_source"] == "user_confirmed"
    assert patched.json()["requires_date_confirmation"] is False
