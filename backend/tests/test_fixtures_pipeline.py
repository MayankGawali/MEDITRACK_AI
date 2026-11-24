from __future__ import annotations

from pathlib import Path

import pymupdf as fitz
from fastapi.testclient import TestClient

import ai_extractor

FIXTURES_DIR = Path(__file__).resolve().parent / "fixtures"


def test_synthetic_fixtures_pii_redaction_and_extraction(client: TestClient) -> None:
    expected_pdfs = [
        ("report_1_nov2025.pdf", "2025-11-15", "Fictional Lab A - Kaveri Synthetic Diagnostics"),
        ("report_2_may2026.pdf", "2026-05-15", "Fictional Lab B - Narmada Synthetic PathLabs"),
        ("report_3_nov2026.pdf", "2026-11-15", "Fictional Lab C - Deccan Synthetic Clinical Lab"),
    ]

    for fname, expected_date, expected_lab in expected_pdfs:
        pdf_path = FIXTURES_DIR / fname
        assert pdf_path.exists(), f"Missing fixture {pdf_path}"
        pdf_bytes = pdf_path.read_bytes()

        raw_text = ai_extractor.extract_pdf_selectable_text(pdf_bytes)
        assert "SYNTHETIC TEST REPORT - NOT FOR MEDICAL USE" in raw_text
        redacted = ai_extractor.redact_pii(raw_text)
        assert "Rahul Sharma" not in redacted
        assert "9876543210" not in redacted
        assert "SYN-992014" not in redacted
        assert "42 MG Road" not in redacted

        resp = client.post(
            "/api/reports/upload",
            files={"file": (fname, pdf_bytes, "application/pdf")},
            data={"consent": "true"},
        )
        assert resp.status_code == 200
        data = resp.json()
        assert data["report_date"] == expected_date
        assert data["date_inferred"] is False
        assert data["lab_name"] == expected_lab

        by_key = {r["canonical_name"]: r for r in data["readings"]}
        if fname == "report_1_nov2025.pdf":
            assert by_key["hemoglobin"]["status"] == "LOW"
            assert by_key["vitamin_d"]["status"] == "LOW"
            assert by_key["hba1c"]["status"] == "HIGH"
            assert by_key["alt"]["status"] == "NORMAL"
            assert by_key["total_cholesterol"]["status"] == "NORMAL"
        elif fname == "report_2_may2026.pdf":
            assert by_key["hemoglobin"]["status"] == "LOW"
            assert by_key["vitamin_d"]["status"] == "LOW"
            assert by_key["hba1c"]["status"] == "HIGH"
            assert by_key["alt"]["value"] == 54.0
            assert by_key["alt"]["status"] == "BORDERLINE"
            assert len(by_key["alt"]["doctor_questions"]) == 2
        elif fname == "report_3_nov2026.pdf":
            assert all(r["status"] == "NORMAL" for r in data["readings"])

    # Verify longitudinal trends across all 3 PDF dates
    hb_trend = client.get("/api/trends/hemoglobin").json()
    assert [p["report_date"] for p in hb_trend["points"]] == [
        "2025-11-15",
        "2026-05-15",
        "2026-11-15",
    ]
    assert [p["value"] for p in hb_trend["points"]] == [10.6, 11.9, 13.4]

    vit_d_trend = client.get("/api/trends/vitamin_d").json()
    assert [p["report_date"] for p in vit_d_trend["points"]] == [
        "2025-11-15",
        "2026-05-15",
        "2026-11-15",
    ]
    assert [p["value"] for p in vit_d_trend["points"]] == [14.0, 23.5, 34.0]

    # Verify report_3_scanned.jpg crops top 15% PII header and processes cleanly
    jpg_path = FIXTURES_DIR / "report_3_scanned.jpg"
    assert jpg_path.exists()
    jpg_bytes = jpg_path.read_bytes()
    orig_pix = fitz.Pixmap(jpg_bytes)
    cropped_bytes = ai_extractor.crop_image_header(jpg_bytes, ".jpg")
    cropped_pix = fitz.Pixmap(cropped_bytes)
    assert cropped_pix.height == int(round(orig_pix.height * 0.85))

    scan_resp = client.post(
        "/api/reports/upload",
        files={"file": ("report_3_scanned.jpg", jpg_bytes, "image/jpeg")},
        data={"consent": "true"},
    )
    assert scan_resp.status_code == 200
    assert scan_resp.json()["date_inferred"] is True
