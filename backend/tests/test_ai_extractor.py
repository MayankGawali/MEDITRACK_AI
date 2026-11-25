from __future__ import annotations

import json
from datetime import date
from types import SimpleNamespace

import pymupdf as fitz
import pytest

import ai_extractor


def test_pii_redaction_line_and_regex() -> None:
    raw_report = (
        "Lab Name: Kaveri Reference Diagnostics\n"
        "Report Date: 15-11-2025\n"
        "Patient Name: Aarav Testuser\n"
        "Name: Aarav Testuser\n"
        "Address: 42 MG Road, Bengaluru 560001\n"
        "UHID: SYN-992014\n"
        "Lab ID: L-44219\n"
        "Ref By: Dr. Kavita Rao\n"
        "Referred By: Dr. Kavita Rao\n"
        "Contact note: reach aarav@example.test or +91 98765 43210 or 9876543210\n"
        "Gov Ref: 1234 5678 9012 / ABCDE1234F\n"
        "Test Name | Value | Unit | Reference Range\n"
        "Haemoglobin | 13.2 | g/dL | 13.0 - 17.0\n"
        "Platelet Count | 1.65 | lakh/cumm | 1.5 - 4.5\n"
    )
    redacted = ai_extractor.redact_pii(raw_report)

    for leaked in (
        "Aarav Testuser",
        "42 MG Road",
        "SYN-992014",
        "L-44219",
        "Dr. Kavita Rao",
        "aarav@example.test",
        "98765 43210",
        "9876543210",
        "1234 5678 9012",
        "ABCDE1234F",
    ):
        assert leaked not in redacted

    assert "Lab Name: Kaveri Reference Diagnostics" in redacted
    assert "Report Date: 15-11-2025" in redacted
    assert "Test Name | Value | Unit | Reference Range" in redacted
    assert "Haemoglobin | 13.2 | g/dL | 13.0 - 17.0" in redacted
    assert "1.65 | lakh/cumm" in redacted


def test_indian_date_parsing_and_fallbacks() -> None:
    assert ai_extractor.resolve_report_date("2025-11-15", "", None) == ("2025-11-15", False)
    assert ai_extractor.resolve_report_date("15-11-2025", "", None) == ("2025-11-15", False)
    assert ai_extractor.resolve_report_date("05/11/2025", "", None) == ("2025-11-05", False)
    assert ai_extractor.resolve_report_date("15 Nov 2026", "", None) == ("2026-11-15", False)

    # Fallback to YYYY-MM-DD in filename
    assert ai_extractor.resolve_report_date(None, "No date here", "report_2026-05-15_scan.jpg") == (
        "2026-05-15",
        False,
    )

    # Fallback to today's upload date -> date_inferred = True
    fixed_today = date(2026, 11, 25)
    assert ai_extractor.resolve_report_date(None, "No date", "scan.jpg", today=fixed_today) == (
        "2026-11-25",
        True,
    )


def test_crop_image_header_removes_top_15_percent() -> None:
    # Build a synthetic 200x400 JPEG with red top header band and white body.
    doc = fitz.open()
    page = doc.new_page(width=200, height=400)
    page.draw_rect(fitz.Rect(0, 0, 200, 60), color=(1, 0, 0), fill=(1, 0, 0))
    page.insert_text((20, 35), "Patient Name: Secret", color=(1, 1, 1), fontsize=12)
    page.insert_text((20, 200), "Haemoglobin 14.0 g/dL", color=(0, 0, 0), fontsize=12)
    pix = page.get_pixmap(dpi=72)
    jpg_bytes = pix.tobytes("jpeg")
    doc.close()

    cropped_bytes = ai_extractor.crop_image_header(jpg_bytes, ".jpg")
    cropped_pix = fitz.Pixmap(cropped_bytes)
    assert cropped_pix.width == 200
    assert cropped_pix.height == int(round(400 * 0.85))
    # Top pixel of cropped image should be white body, not the red top 15% header.
    r, g, b = cropped_pix.pixel(10, 2)[:3]
    assert (r, g, b) == (255, 255, 255)


def test_sequential_fallback_groq_to_gemini_to_openrouter(
    isolated_env, monkeypatch: pytest.MonkeyPatch, caplog: pytest.LogCaptureFixture
) -> None:
    monkeypatch.setenv("MOCK_AI", "false")
    monkeypatch.setenv("GROQ_API_KEY", "gsk_test_fake_1")
    monkeypatch.setenv("GEMINI_API_KEY", "AQ.test_fake_2")
    monkeypatch.setenv("OPENROUTER_API_KEY", "sk-or-v1-test_fake_3")

    calls_log: list[tuple[str, str, float]] = []

    class FakeHttpError(Exception):
        def __init__(self, status_code: int, message: str):
            super().__init__(message)
            self.status_code = status_code

    def fake_factory_1(spec: ai_extractor.ProviderSpec, api_key: str):
        calls_log.append((spec.name, spec.model, ai_extractor.PROVIDER_TIMEOUT_SECONDS))

        class _Client:
            class chat:
                class completions:
                    @staticmethod
                    def create(**_kwargs):
                        if spec.name == "groq":
                            raise FakeHttpError(429, "Rate limit exceeded gsk_secret_token")
                        if spec.name == "gemini":
                            content = json.dumps({
                                "lab_name": "Kaveri Diagnostics",
                                "report_date": "15-11-2025",
                                "readings": [
                                    {"raw_name": "Haemoglobin", "value": 15.0, "unit": "g/dL", "ref_min": 13.0, "ref_max": 17.0}
                                ],
                            })
                            return SimpleNamespace(choices=[SimpleNamespace(message=SimpleNamespace(content=content))])
                        raise AssertionError("OpenRouter must NOT be called after Gemini succeeds")

        return _Client()

    monkeypatch.setattr(ai_extractor, "_build_openai_client", fake_factory_1)

    doc = fitz.open()
    page = doc.new_page()
    page.insert_text(
        (50, 72),
        (
            "Kaveri Diagnostics\n"
            "Report Date: 15-11-2025\n"
            "Patient Name: Secret Patient\n"
            "UHID: 888999\n"
            "Phone: +91 98765 43210\n"
            "Haemoglobin   15.0   g/dL   13.0 - 17.0\n"
        ),
    )
    pdf_bytes = doc.tobytes()
    doc.close()

    with caplog.at_level("WARNING", logger="meditrack.extractor"):
        res = ai_extractor.process_uploaded_report("normal_report.pdf", pdf_bytes, consent=True)

    # Called sequentially (Groq once -> Gemini once), never OpenRouter, no sleeps
    assert [c[0] for c in calls_log] == ["groq", "gemini"]
    assert res.provider_used == "gemini"
    assert res.readings[0].evaluated.status == "NORMAL"
    assert res.readings[0].explanation is None
    assert any("[groq] failed:" in rec.message for rec in caplog.records)
    assert all("gsk_secret_token" not in rec.message for rec in caplog.records)


def test_sequential_fallback_to_openrouter_and_pii_redaction(
    isolated_env, monkeypatch: pytest.MonkeyPatch, caplog: pytest.LogCaptureFixture
) -> None:
    monkeypatch.setenv("MOCK_AI", "false")
    monkeypatch.setenv("GROQ_API_KEY", "gsk_test_fake_1")
    monkeypatch.setenv("GEMINI_API_KEY", "AQ.test_fake_2")
    monkeypatch.setenv("OPENROUTER_API_KEY", "sk-or-v1-test_fake_3")

    prompts_sent: list[tuple[str, str]] = []

    class FakeServerError(Exception):
        def __init__(self, status_code: int, message: str):
            super().__init__(message)
            self.status_code = status_code

    def fake_factory(spec: ai_extractor.ProviderSpec, api_key: str):
        class _Client:
            class chat:
                class completions:
                    @staticmethod
                    def create(*, model: str, messages, **_kwargs):
                        prompts_sent.append((spec.name, str(messages)))
                        if spec.name == "groq":
                            raise TimeoutError("Request timed out after 30s")
                        if spec.name == "gemini":
                            # Empty JSON triggers immediate failover to OpenRouter
                            return SimpleNamespace(choices=[SimpleNamespace(message=SimpleNamespace(content="{}"))])
                        if "Do NOT diagnose, prescribe" in str(messages):
                            content = json.dumps({
                                "items": [{
                                    "index": 1,
                                    "explanation": "ALT (SGPT) is above the listed reference range.",
                                    "doctor_questions": ["What could cause elevated ALT?", "Should we repeat liver enzymes?"],
                                }]
                            })
                            return SimpleNamespace(choices=[SimpleNamespace(message=SimpleNamespace(content=content))])
                        content = "```json\n" + json.dumps({
                            "lab_name": "Narmada Diagnostics",
                            "report_date": "15/05/2026",
                            "readings": [
                                {"raw_name": "Haemoglobin", "value": 15.0, "unit": "g/dL", "ref_min": 13.0, "ref_max": 17.0},
                                {"raw_name": "SGPT", "value": 62.0, "unit": "U/L", "ref_min": 7.0, "ref_max": 40.0},
                            ],
                        }) + "\n```"
                        return SimpleNamespace(choices=[SimpleNamespace(message=SimpleNamespace(content=content))])

        return _Client()

    monkeypatch.setattr(ai_extractor, "_build_openai_client", fake_factory)

    doc = fitz.open()
    page = doc.new_page()
    page.insert_text(
        (50, 72),
        "Narmada Diagnostics\nPatient Name: Secret Patient\nReport Date: 15/05/2026\nHaemoglobin 15.0 g/dL\nSGPT 62 U/L\n",
    )
    pdf_bytes = doc.tobytes()
    doc.close()

    with caplog.at_level("WARNING", logger="meditrack.extractor"):
        result = ai_extractor.process_uploaded_report("mixed.pdf", pdf_bytes, consent=True)

    # First 3 calls are extraction (groq -> gemini -> openrouter), 4th call is explanation (openrouter first!)
    assert [p[0] for p in prompts_sent] == ["groq", "gemini", "openrouter", "openrouter"]
    for _prov, body in prompts_sent:
        assert "Secret Patient" not in body
    assert result.provider_used == "openrouter"
    assert result.readings[0].evaluated.status == "NORMAL"
    assert result.readings[0].explanation is None
    assert result.readings[1].evaluated.status == "HIGH"
    assert result.readings[1].explanation == "ALT (SGPT) is above the listed reference range."
    assert len(result.readings[1].doctor_questions) == 2
    assert any("[groq] failed:" in rec.message for rec in caplog.records)
    assert any("[gemini] failed:" in rec.message for rec in caplog.records)


def test_all_three_providers_fail_raises_clean_error(
    isolated_env, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setenv("MOCK_AI", "false")
    monkeypatch.setenv("GROQ_API_KEY", "gsk_test_fake_1")
    monkeypatch.setenv("GEMINI_API_KEY", "AQ.test_fake_2")
    monkeypatch.setenv("OPENROUTER_API_KEY", "sk-or-v1-test_fake_3")

    tried: list[str] = []

    def fake_factory(spec: ai_extractor.ProviderSpec, api_key: str):
        tried.append(spec.name)

        class _Client:
            class chat:
                class completions:
                    @staticmethod
                    def create(**_kwargs):
                        err = Exception(f"{spec.name} HTTP 503 unavailable")
                        err.status_code = 503
                        raise err

        return _Client()

    monkeypatch.setattr(ai_extractor, "_build_openai_client", fake_factory)

    doc = fitz.open()
    page = doc.new_page()
    page.insert_text((50, 72), "Lab\nDate: 15-05-2026\nHaemoglobin: 14.0 g/dL (13.0 - 17.0)")
    pdf_bytes = doc.tobytes()
    doc.close()

    with pytest.raises(ai_extractor.AllProvidersFailedError) as exc_info:
        ai_extractor.process_uploaded_report("fail.pdf", pdf_bytes, consent=True)

    assert tried == ["groq", "gemini", "openrouter"]
    assert exc_info.value.status_code == 503
    assert exc_info.value.error == "All 3 LLMs busy, try again in 1 min"
    assert exc_info.value.providers_tried == ["groq", "gemini", "openrouter"]
    assert list(isolated_env["upload_dir"].iterdir()) == []


def test_scanned_pdf_low_text_triggers_vision_crop_path(isolated_env) -> None:
    # Build a rasterized PDF with 0 selectable text chars (<= 50 chars threshold).
    img_doc = fitz.open()
    img_page = img_doc.new_page(width=300, height=400)
    img_page.draw_rect(fitz.Rect(0, 0, 300, 60), color=(1, 0, 0), fill=(1, 0, 0))
    img_page.insert_text((20, 200), "Image Scan Body", fontsize=12)
    img_bytes = img_page.get_pixmap(dpi=72).tobytes("png")
    img_doc.close()

    pdf_doc = fitz.open()
    pdf_page = pdf_doc.new_page(width=300, height=400)
    pdf_page.insert_image(pdf_page.rect, stream=img_bytes)
    scanned_pdf_bytes = pdf_doc.tobytes()
    pdf_doc.close()

    assert len(ai_extractor.extract_pdf_selectable_text(scanned_pdf_bytes).strip()) <= 50
    cropped = ai_extractor.render_pdf_pages_cropped(scanned_pdf_bytes)
    assert len(cropped) == 1
    cropped_pix = fitz.Pixmap(cropped[0])
    assert cropped_pix.pixel(10, 2)[:3] == (255, 255, 255)

    result = ai_extractor.process_uploaded_report("2026-05-15_scan.pdf", scanned_pdf_bytes, consent=True)
    assert result.report_date == "2026-05-15"
    assert result.date_inferred is False
    assert result.lab_name == "Synthetic Scan Diagnostics"
    assert len(result.readings) == 4


def test_indian_lab_quirks_parsing_flags_ranges_and_multipage(isolated_env) -> None:
    # Test _parse_range_bounds across Indian lab formats
    assert ai_extractor._parse_range_bounds("< 200") == (None, 200.0)
    assert ai_extractor._parse_range_bounds("> 40") == (40.0, None)
    assert ai_extractor._parse_range_bounds("Desirable: < 200") == (None, 200.0)
    assert ai_extractor._parse_range_bounds("4,000 - 11,000") == (4000.0, 11000.0)
    assert ai_extractor._parse_range_bounds("Nil") == (None, None)

    # Test Pydantic coercion for values with *, H, L, commas, and qualitative text
    item_flagged = ai_extractor.ExtractedReadingItem(
        raw_name="Haemoglobin",
        value="10.6 L",
        unit="g/dL",
        ref_min="13.0",
        ref_max="17.0",
    )
    assert item_flagged.value == 10.6

    item_comma = ai_extractor.ExtractedReadingItem(
        raw_name="WBC",
        value="11,400 *",
        unit="/uL",
        ref_min="4,000",
        ref_max="11,000",
    )
    assert item_comma.value == 11400.0
    assert item_comma.ref_min == 4000.0
    assert item_comma.ref_max == 11000.0

    item_qualitative = ai_extractor.ExtractedReadingItem(raw_name="Urine Sugar", value="Nil", unit="")
    assert item_qualitative.value is None

    # Build a multi-page PDF with flags, single-sided < 200, commas, and qualitative Nil/Borderline rows
    doc = fitz.open()
    p1 = doc.new_page()
    p1.insert_text(
        (50, 72),
        (
            "Lab Name: Metropolis Synthetic Diagnostics\n"
            "Report Date: 15-11-2025 | Patient Name: Rahul Sharma | UHID: 998877\n"
            "Pt. Name: Rahul Sharma\n"
            "Barcode: BC-44321\n"
            "Haemoglobin: 10.6 L g/dL (13.0 - 17.0)\n"
            "Total Cholesterol: 185 mg/dL (< 200)\n"
        ),
    )
    p2 = doc.new_page()
    p2.insert_text(
        (50, 72),
        (
            "Page 2 Continuation\n"
            "Total Leucocyte Count | 12,400 H | /cumm | 4,000 - 11,000\n"
            "Serum Creatinine: 1.5* mg/dL (0.7 - 1.3)\n"
            "Urine Sugar: Nil\n"
            "CRP Qualitative: Borderline\n"
        ),
    )
    pdf_bytes = doc.tobytes()
    doc.close()

    redacted = ai_extractor.redact_pii(ai_extractor.extract_pdf_selectable_text(pdf_bytes))
    assert "Report Date: 15-11-2025" in redacted
    assert "Rahul Sharma" not in redacted
    assert "998877" not in redacted
    assert "BC-44321" not in redacted

    result = ai_extractor.process_uploaded_report("multipage_quirks.pdf", pdf_bytes, consent=True)
    assert result.report_date == "2025-11-15"
    by_key = {r.evaluated.canonical_name: r.evaluated for r in result.readings}
    assert by_key["hemoglobin"].value == 10.6
    assert by_key["hemoglobin"].status == "LOW"
    assert by_key["total_cholesterol"].status == "NORMAL"
    assert by_key["wbc"].value == 12400.0
    assert by_key["wbc"].status == "HIGH"
    assert by_key["creatinine"].value == 1.5
    assert by_key["creatinine"].status == "HIGH"
    assert "urine_sugar" not in by_key
    assert list(isolated_env["upload_dir"].iterdir()) == []


def test_explanation_fallback_when_explanations_fail_and_key_sanitization(
    isolated_env, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setenv("MOCK_AI", "false")
    monkeypatch.setenv("GROQ_API_KEY", "gsk_test_fake_1")
    monkeypatch.setenv("GEMINI_API_KEY", "AQ.test_fake_2")
    monkeypatch.setenv("OPENROUTER_API_KEY", "sk-or-v1-test_fake_3")

    def partial_fail_factory(spec: ai_extractor.ProviderSpec, api_key: str):
        class _Client:
            class chat:
                class completions:
                    @staticmethod
                    def create(*, model: str, messages, **_kwargs):
                        # Extraction succeeds on Groq; explanation fails across all 3 -> falls back cleanly
                        if "Do NOT diagnose, prescribe" in str(messages):
                            err = Exception("HTTP 503 unavailable")
                            err.status_code = 503
                            raise err
                        content = (
                            '{"lab_name": "Sahyadri Clinical Lab", "report_date": "2026-05-15", "readings": '
                            '[{"raw_name": "Serum Creatinine", "value": "1.8 H", "unit": "mg/dL", "ref_min": 0.7, "ref_max": 1.3}]}'
                        )
                        return SimpleNamespace(choices=[SimpleNamespace(message=SimpleNamespace(content=content))])

        return _Client()

    monkeypatch.setattr(ai_extractor, "_build_openai_client", partial_fail_factory)
    doc = fitz.open()
    page = doc.new_page()
    page.insert_text((50, 72), "Sahyadri Clinical Lab\nDate: 15-05-2026\nSerum Creatinine: 1.8 mg/dL (0.7 - 1.3)")
    pdf_bytes = doc.tobytes()
    doc.close()

    res = ai_extractor.process_uploaded_report("creatinine.pdf", pdf_bytes, consent=True)
    assert res.provider_used == "groq"
    assert res.readings[0].evaluated.status == "HIGH"
    assert res.readings[0].explanation is not None
    assert len(res.readings[0].doctor_questions) == 2
    assert list(isolated_env["upload_dir"].iterdir()) == []

    # Verify secret tokens are stripped from logged error summaries
    leaked = Exception("Invalid key gsk_ABC123xyz and AQ.Abc123 and sk-or-v1-999 Bearer supersecret")
    leaked.status_code = 401
    sanitized = ai_extractor._sanitize_error_for_log(leaked)
    for token in ("gsk_ABC123xyz", "AQ.Abc123", "sk-or-v1-999", "supersecret"):
        assert token not in sanitized
    assert "HTTP 401" in sanitized


def test_spoofed_magic_bytes_rejected(isolated_env) -> None:
    with pytest.raises(ai_extractor.ExtractionInputError) as exc_info:
        ai_extractor.validate_and_save_upload("fake.pdf", b"not actually a pdf payload")
    assert exc_info.value.status_code == 400
