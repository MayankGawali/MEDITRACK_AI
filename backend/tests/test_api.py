from __future__ import annotations

import pymupdf as fitz
from fastapi.testclient import TestClient


def _build_pdf_bytes(lines: list[str]) -> bytes:
    """Create an in-memory digital PDF containing the provided text lines."""
    doc = fitz.open()
    page = doc.new_page()
    y = 60
    for line in lines:
        page.insert_text((50, y), line, fontsize=11)
        y += 18
    pdf_bytes = doc.tobytes()
    doc.close()
    return pdf_bytes


def _build_scan_jpg_bytes() -> bytes:
    """Create a synthetic rasterized .jpg scan image with top header band."""
    doc = fitz.open()
    page = doc.new_page(width=400, height=600)
    page.draw_rect(fitz.Rect(0, 0, 400, 90), color=(0.9, 0.9, 0.9), fill=(0.9, 0.9, 0.9))
    page.insert_text((30, 40), "Patient Name: Scan User", fontsize=12)
    page.insert_text((30, 180), "SYNTHETIC SCAN FIXTURE", fontsize=12)
    pix = page.get_pixmap(dpi=72)
    jpg_bytes = pix.tobytes("jpeg")
    doc.close()
    return jpg_bytes


def test_consent_and_file_validation_and_cors(client: TestClient) -> None:
    pdf_bytes = _build_pdf_bytes(["Lab Name: Test Lab", "Report Date: 15-11-2025", "Haemoglobin | 14.0 | g/dL | 13.0 - 17.0"])

    # Reject when consent is false
    no_consent = client.post(
        "/api/reports/upload",
        files={"file": ("report.pdf", pdf_bytes, "application/pdf")},
        data={"consent": "false"},
    )
    assert no_consent.status_code == 400
    assert client.get("/api/reports").json() == []

    # Reject unsupported file extension
    bad_ext = client.post(
        "/api/reports/upload",
        files={"file": ("notes.txt", b"hello", "text/plain")},
        data={"consent": "true"},
    )
    assert bad_ext.status_code == 400

    # Reject oversized file (> 10 MB)
    too_big = client.post(
        "/api/reports/upload",
        files={"file": ("big.pdf", b"0" * (10 * 1024 * 1024 + 1), "application/pdf")},
        data={"consent": "true"},
    )
    assert too_big.status_code == 413

    # CORS allows localhost:3000 only
    ok_cors = client.options(
        "/api/reports",
        headers={"Origin": "http://localhost:3000", "Access-Control-Request-Method": "GET"},
    )
    assert ok_cors.headers.get("access-control-allow-origin") == "http://localhost:3000"

    bad_cors = client.options(
        "/api/reports",
        headers={"Origin": "http://evil.example.com", "Access-Control-Request-Method": "GET"},
    )
    assert bad_cors.headers.get("access-control-allow-origin") is None


def test_mock_ai_digital_pdf_upload_and_detail_contract(client: TestClient, isolated_env) -> None:
    pdf_bytes = _build_pdf_bytes([
        "Lab Name: Kaveri Reference Diagnostics",
        "Report Date: 15-11-2025",
        "Patient Name: Aarav Testuser",
        "UHID: SYN-992014",
        "Haemoglobin | 65 | g/L | 130 - 170",
        "SGPT (ALT) | 39 | U/L | 7 - 40",
        "25-OH Vitamin D | 50 | nmol/L | 75 - 250",
        "Platelet Count | 2.10 | lakh/cumm | 1.5 - 4.5",
        "TSH | 2.1 | mIU/L | 0.4 - 4.0",
    ])

    resp = client.post(
        "/api/reports/upload",
        files={"file": ("../../../traversal_attempt.pdf", pdf_bytes, "application/pdf")},
        data={"consent": "true"},
    )
    assert resp.status_code == 200
    payload = resp.json()

    # Temporary raw file is deleted immediately after extraction so medical files never linger on disk.
    saved_files = list(isolated_env["upload_dir"].iterdir())
    assert saved_files == []

    assert payload["report_date"] == "2025-11-15"
    assert payload["date_inferred"] is False
    assert payload["lab_name"] == "Kaveri Reference Diagnostics"
    assert "not a medical diagnosis" in payload["disclaimer"].lower()
    assert len(payload["critical_alerts"]) == 1
    assert "Hemoglobin" in payload["critical_alerts"][0]

    by_key = {r["canonical_name"]: r for r in payload["readings"]}
    assert by_key["hemoglobin"]["value"] == 6.5
    assert by_key["hemoglobin"]["unit"] == "g/dL"
    assert by_key["hemoglobin"]["status"] == "CRITICAL"
    assert by_key["hemoglobin"]["explanation"]
    assert len(by_key["hemoglobin"]["doctor_questions"]) == 2

    # ALT: 39 in [7, 40] -> span 33, 5% margin = 1.65 -> >= 38.35 -> BORDERLINE
    assert by_key["alt"]["status"] == "BORDERLINE"
    assert by_key["alt"]["explanation"]
    assert len(by_key["alt"]["doctor_questions"]) == 2

    assert by_key["vitamin_d"]["value"] == 20.0
    assert by_key["vitamin_d"]["unit"] == "ng/mL"
    assert by_key["vitamin_d"]["status"] == "LOW"

    assert by_key["platelets"]["value"] == 210000.0
    assert by_key["platelets"]["unit"] == "/uL"
    assert by_key["platelets"]["status"] == "NORMAL"
    assert by_key["platelets"]["explanation"] is None
    assert by_key["platelets"]["doctor_questions"] == []

    assert by_key["tsh"]["status"] == "NORMAL"
    assert by_key["tsh"]["explanation"] is None

    # GET /api/reports summary counts
    list_resp = client.get("/api/reports")
    assert list_resp.status_code == 200
    summaries = list_resp.json()
    assert len(summaries) == 1
    assert summaries[0] == {
        "report_id": payload["report_id"],
        "report_date": "2025-11-15",
        "lab_name": "Kaveri Reference Diagnostics",
        "flagged_count": 3,   # CRITICAL hemoglobin + BORDERLINE alt + LOW vitamin_d
        "critical_count": 1,  # CRITICAL hemoglobin
    }

    # GET /api/reports/{report_id} matches upload schema identically
    detail_resp = client.get(f"/api/reports/{payload['report_id']}")
    assert detail_resp.status_code == 200
    assert detail_resp.json() == payload

    assert client.get("/api/reports/99999").status_code == 404


def test_mock_ai_scan_jpg_upload_and_date_inferred(client: TestClient) -> None:
    jpg_bytes = _build_scan_jpg_bytes()
    resp = client.post(
        "/api/reports/upload",
        files={"file": ("lab_scan.jpg", jpg_bytes, "image/jpeg")},
        data={"consent": "true"},
    )
    assert resp.status_code == 200
    payload = resp.json()
    assert payload["date_inferred"] is True
    assert payload["lab_name"] == "Synthetic Scan Diagnostics"
    assert len(payload["readings"]) == 4


def test_multi_date_longitudinal_trends_preserve_per_reading_ranges(client: TestClient) -> None:
    reports = [
        (
            "report1.pdf",
            [
                "Lab Name: Kaveri Diagnostics",
                "Report Date: 15-11-2025",
                "Haemoglobin | 13.2 | g/dL | 13.0 - 17.0",
                "Platelet Count | 1.65 | lakh/cumm | 1.5 - 4.5",
            ],
        ),
        (
            "report2.pdf",
            [
                "Lab Name: Narmada PathLabs",
                "Report Date: 15/05/2026",
                "Hb | 138 | g/L | 130 - 170",
                "Platelets | 182 | 10^3/uL | 150 - 450",
            ],
        ),
        (
            "report3.pdf",
            [
                "Lab Name: Deccan Clinical Lab",
                "Report Date: 15 Nov 2026",
                "Hemoglobin | 14.1 | g/dL | 13.5 - 17.5",
                "Platelet Count | 2.10 | lakh/cumm | 1.5 - 4.5",
            ],
        ),
    ]

    # Upload out of chronological order to test date sorting in trends.
    for fname, lines in [reports[2], reports[0], reports[1]]:
        res = client.post(
            "/api/reports/upload",
            files={"file": (fname, _build_pdf_bytes(lines), "application/pdf")},
            data={"consent": "true"},
        )
        assert res.status_code == 200

    hb_trend = client.get("/api/trends/hemoglobin").json()
    assert hb_trend["canonical_name"] == "hemoglobin"
    assert hb_trend["display_name"] == "Hemoglobin"
    assert hb_trend["unit"] == "g/dL"
    assert [p["report_date"] for p in hb_trend["points"]] == [
        "2025-11-15",
        "2026-05-15",
        "2026-11-15",
    ]
    assert [p["value"] for p in hb_trend["points"]] == [13.2, 13.8, 14.1]
    assert [(p["ref_min"], p["ref_max"]) for p in hb_trend["points"]] == [
        (13.0, 17.0),
        (13.0, 17.0),
        (13.5, 17.5),
    ]
    assert [p["status"] for p in hb_trend["points"]] == ["BORDERLINE", "NORMAL", "NORMAL"]

    plt_trend = client.get("/api/trends/platelets").json()
    assert plt_trend["unit"] == "/uL"
    assert [p["value"] for p in plt_trend["points"]] == [165000.0, 182000.0, 210000.0]

    # Reading with incompatible unit (UNKNOWN) must not corrupt canonical trend points
    bad_unit_pdf = _build_pdf_bytes([
        "Lab Name: Weird Unit Lab",
        "Report Date: 20-11-2026",
        "Haemoglobin | 140 | xyz/unknown | 100 - 200",
    ])
    bad_resp = client.post(
        "/api/reports/upload",
        files={"file": ("weird.pdf", bad_unit_pdf, "application/pdf")},
        data={"consent": "true"},
    )
    assert bad_resp.status_code == 200
    assert bad_resp.json()["readings"][0]["status"] == "UNKNOWN"

    hb_trend_after = client.get("/api/trends/hemoglobin").json()
    assert len(hb_trend_after["points"]) == 3


def test_delete_report_cascade_and_upload_cleanup(client: TestClient, isolated_env) -> None:
    pdf_bytes = _build_pdf_bytes([
        "Lab Name: Deccan Clinical Lab",
        "Report Date: 15-11-2025",
        "Haemoglobin | 14.0 | g/dL | 13.0 - 17.0",
        "Serum Creatinine | 1.0 | mg/dL | 0.7 - 1.3",
    ])
    upload_resp = client.post(
        "/api/reports/upload",
        files={"file": ("cleanup_test.pdf", pdf_bytes, "application/pdf")},
        data={"consent": "true"},
    )
    assert upload_resp.status_code == 200
    report_id = upload_resp.json()["report_id"]

    # Raw upload deleted immediately after extraction
    assert list(isolated_env["upload_dir"].iterdir()) == []

    assert len(client.get("/api/trends/creatinine").json()["points"]) == 1

    del_resp = client.delete(f"/api/reports/{report_id}")
    assert del_resp.status_code == 200
    assert del_resp.json() == {"deleted": True, "report_id": report_id}

    assert client.get(f"/api/reports/{report_id}").status_code == 404
    assert client.delete(f"/api/reports/{report_id}").status_code == 404
    assert client.get("/api/reports").json() == []
    assert client.get("/api/trends/creatinine").json()["points"] == []


def test_llm_health_and_all_providers_failed_contract(client: TestClient, monkeypatch) -> None:
    import ai_extractor

    monkeypatch.setenv("GEMINI_API_KEY", "AQ.secret_val")

    health_resp = client.get("/api/llm-health")
    assert health_resp.status_code == 200
    body = health_resp.json()
    assert body == {"groq": False, "gemini": True, "openrouter": False, "mock_ai": True}
    assert "AQ.secret_val" not in health_resp.text

    monkeypatch.setenv("MOCK_AI", "false")
    monkeypatch.setenv("GEMINI_API_KEY", "AQ.fake_2")

    from types import SimpleNamespace

    monkeypatch.setattr("app.ai.gemini_client.time.sleep", lambda _secs: None)

    def failing_client(_api_key: str):
        class _Models:
            @staticmethod
            def generate_content(**_kwargs):
                err = Exception("HTTP 500 error")
                err.status_code = 500
                raise err

        return SimpleNamespace(models=_Models())

    monkeypatch.setattr("app.ai.gemini_client.build_genai_client", failing_client)

    pdf_bytes = _build_pdf_bytes([
        "Lab Name: Kaveri Lab",
        "Report Date: 15-11-2025",
        "Haemoglobin | 14.0 | g/dL | 13.0 - 17.0",
    ])
    resp = client.post(
        "/api/reports/upload",
        files={"file": ("report.pdf", pdf_bytes, "application/pdf")},
        data={"consent": "true"},
    )
    assert resp.status_code == 503
    assert resp.json() == {
        "error": "Gemini LLM busy or unavailable, try again in 1 min",
        "providers_tried": ["gemini"],
    }


def test_abdm_fhir_r4_export_and_clinical_summary_persistence(client: TestClient) -> None:
    pdf_bytes = _build_pdf_bytes([
        "Lab Name: Apollo Precision Diagnostics",
        "Patient Name: Arjun Mehta",
        "Phone: +91-9811122233",
        "Report Date: 15-11-2025",
        "Haemoglobin | 10.6 | g/dL | 13.0 - 17.0",
        "25-OH Vitamin D | 14.0 | ng/mL | 30.0 - 100.0",
        "Total Cholesterol | 168 | mg/dL | < 170",
        "SGOT/SGPT Ratio | 1.1 | ratio | 0.8 - 1.5",
    ])
    upload_resp = client.post(
        "/api/reports/upload",
        files={"file": ("fhir_test.pdf", pdf_bytes, "application/pdf")},
        data={"consent": "true"},
    )
    assert upload_resp.status_code == 200
    uploaded = upload_resp.json()
    report_id = uploaded["report_id"]

    # Cross-marker clinical summary populated & persisted on detail endpoint
    assert len(uploaded["clinical_summary"]) == 3
    detail = client.get(f"/api/reports/{report_id}").json()
    assert detail["clinical_summary"] == uploaded["clinical_summary"]

    by_key = {r["canonical_name"]: r for r in detail["readings"]}
    assert "ast_alt_ratio" in by_key
    assert "ast" not in by_key
    assert by_key["ast_alt_ratio"]["panel"] == "Other / Ratios"
    assert by_key["total_cholesterol"]["panel"] == "Lipid Profile"
    assert by_key["total_cholesterol"]["status"] == "NORMAL"
    assert by_key["hemoglobin"]["loinc_code"] is not None

    # Export de-identified ABDM / HL7 FHIR R4 Bundle
    fhir_resp = client.get(f"/api/reports/{report_id}/fhir")
    assert fhir_resp.status_code == 200
    assert "Arjun Mehta" not in fhir_resp.text
    assert "+91-9811122233" not in fhir_resp.text

    bundle = fhir_resp.json()
    assert bundle["resourceType"] == "Bundle"
    assert bundle["type"] == "collection"
    resources = [entry["resource"] for entry in bundle["entry"]]
    diag_reports = [r for r in resources if r["resourceType"] == "DiagnosticReport"]
    observations = [r for r in resources if r["resourceType"] == "Observation"]
    assert len(diag_reports) == 1
    assert diag_reports[0]["subject"]["display"] == "De-identified Patient"
    assert len(observations) == len(detail["readings"])

    chol_obs = next(o for o in observations if o["code"]["text"] == "Total Cholesterol")
    assert any(c.get("system") == "http://loinc.org" and c.get("code") for c in chol_obs["code"]["coding"])
    assert chol_obs["valueQuantity"]["system"] == "http://unitsofmeasure.org"
    # Single-sided < 170 must only set high bound in FHIR referenceRange
    assert chol_obs["referenceRange"] == [
        {"high": {"value": 170.0, "unit": "mg/dL", "system": "http://unitsofmeasure.org", "code": "mg/dL"}}
    ]

    assert client.get("/api/reports/999999/fhir").status_code == 404


def test_cors_allow_origins_env_parsing(monkeypatch) -> None:
    from app.core.config import get_cors_allow_origins

    monkeypatch.delenv("CORS_ALLOW_ORIGINS", raising=False)
    assert get_cors_allow_origins() == ["http://localhost:3000"]

    monkeypatch.setenv("CORS_ALLOW_ORIGINS", "https://meditrack.vercel.app/, *, http://localhost:3000")
    assert get_cors_allow_origins() == ["https://meditrack.vercel.app", "http://localhost:3000"]

    monkeypatch.setenv("CORS_ALLOW_ORIGINS", " * , ")
    assert get_cors_allow_origins() == ["http://localhost:3000"]
