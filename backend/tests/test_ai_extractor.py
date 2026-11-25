from __future__ import annotations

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


def test_429_retry_respects_retry_after_and_max_retries() -> None:
    class FakeRateLimitError(Exception):
        def __init__(self, headers=None):
            super().__init__("429 RESOURCE_EXHAUSTED")
            self.status_code = 429
            self.headers = headers or {}

    sleeps: list[float] = []
    attempts = 0

    def flaky_call():
        nonlocal attempts
        attempts += 1
        if attempts == 1:
            raise FakeRateLimitError({"Retry-After": "2"})
        if attempts == 2:
            raise FakeRateLimitError()
        return "ok"

    result = ai_extractor.call_with_429_retry(
        flaky_call,
        max_retries=3,
        base_delay=1.0,
        jitter_max=0.0,
        sleep_fn=sleeps.append,
    )
    assert result == "ok"
    assert attempts == 3
    assert sleeps == [2.0, 2.0]

    # Exhausting max_retries=3 stops after 4 total attempts.
    fail_sleeps: list[float] = []
    fail_attempts = 0

    def always_429():
        nonlocal fail_attempts
        fail_attempts += 1
        raise FakeRateLimitError()

    with pytest.raises(FakeRateLimitError):
        ai_extractor.call_with_429_retry(
            always_429,
            max_retries=3,
            base_delay=1.0,
            jitter_max=0.1,
            sleep_fn=fail_sleeps.append,
        )
    assert fail_attempts == 4
    assert len(fail_sleeps) == 3

    # Non-429 error is not retried.
    non_429_attempts = 0

    def bad_request():
        nonlocal non_429_attempts
        non_429_attempts += 1
        raise ValueError("400 Bad Request")

    with pytest.raises(ValueError):
        ai_extractor.call_with_429_retry(bad_request, sleep_fn=lambda _d: None)
    assert non_429_attempts == 1


def test_gemini_mocked_client_redacts_pii_and_skips_explanation_for_normal(
    isolated_env, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setenv("MOCK_AI", "false")
    monkeypatch.setenv("GEMINI_API_KEY", "test-fake-key-for-unit-test")

    recorded_calls: list[tuple[str, object]] = []

    class FakeModels:
        def generate_content(self, *, model: str, contents, config):
            recorded_calls.append((model, contents))
            if model == ai_extractor.EXTRACTION_MODEL:
                return SimpleNamespace(
                    parsed=ai_extractor.ExtractedReportSchema(
                        lab_name="Kaveri Diagnostics",
                        report_date="15-11-2025",
                        readings=[
                            ai_extractor.ExtractedReadingItem(
                                raw_name="Haemoglobin",
                                value=15.0,
                                unit="g/dL",
                                ref_min=13.0,
                                ref_max=17.0,
                            )
                        ],
                    )
                )
            raise AssertionError("Explanation model must not be called when all readings are NORMAL")

    monkeypatch.setattr(ai_extractor, "_get_gemini_client", lambda: SimpleNamespace(models=FakeModels()))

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

    result = ai_extractor.process_uploaded_report("normal_report.pdf", pdf_bytes, consent=True)
    assert len(recorded_calls) == 1
    model_used, prompt_sent = recorded_calls[0]
    assert model_used == "gemini-3.8-flash"
    assert "Secret Patient" not in str(prompt_sent)
    assert "888999" not in str(prompt_sent)
    assert "98765 43210" not in str(prompt_sent)
    assert result.readings[0].evaluated.status == "NORMAL"
    assert result.readings[0].explanation is None
    assert result.readings[0].doctor_questions == []


def test_gemini_mocked_client_explains_only_flagged_readings(
    isolated_env, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setenv("MOCK_AI", "false")
    monkeypatch.setenv("GEMINI_API_KEY", "test-fake-key-for-unit-test")

    recorded_calls: list[tuple[str, object]] = []

    class FakeModels:
        def generate_content(self, *, model: str, contents, config):
            recorded_calls.append((model, contents))
            if model == ai_extractor.EXTRACTION_MODEL:
                return SimpleNamespace(
                    parsed=ai_extractor.ExtractedReportSchema(
                        lab_name="Narmada Diagnostics",
                        report_date="15/05/2026",
                        readings=[
                            ai_extractor.ExtractedReadingItem(
                                raw_name="Haemoglobin",
                                value=15.0,
                                unit="g/dL",
                                ref_min=13.0,
                                ref_max=17.0,
                            ),
                            ai_extractor.ExtractedReadingItem(
                                raw_name="SGPT",
                                value=62.0,
                                unit="U/L",
                                ref_min=7.0,
                                ref_max=40.0,
                            ),
                        ],
                    )
                )
            if model == ai_extractor.EXPLANATION_MODEL:
                return SimpleNamespace(
                    parsed=ai_extractor.BatchExplanationSchema(
                        items=[
                            ai_extractor.ReadingExplanationItem(
                                index=1,
                                explanation="ALT (SGPT) is above the listed reference range.",
                                doctor_questions=["What could cause elevated ALT?", "Should we repeat liver enzymes?"],
                            )
                        ]
                    )
                )
            raise AssertionError(f"Unexpected model {model}")

    monkeypatch.setattr(ai_extractor, "_get_gemini_client", lambda: SimpleNamespace(models=FakeModels()))

    doc = fitz.open()
    page = doc.new_page()
    page.insert_text(
        (50, 72),
        "Narmada Diagnostics\nReport Date: 15/05/2026\nHaemoglobin 15.0 g/dL\nSGPT 62 U/L\n",
    )
    pdf_bytes = doc.tobytes()
    doc.close()

    result = ai_extractor.process_uploaded_report("mixed.pdf", pdf_bytes, consent=True)
    assert [m for m, _ in recorded_calls] == ["gemini-3.8-flash", "gemini-3.5-flash-lite"]
    _, explain_prompt = recorded_calls[1]
    assert "ALT (SGPT)" in str(explain_prompt)
    assert "Hemoglobin" not in str(explain_prompt)

    assert result.readings[0].evaluated.status == "NORMAL"
    assert result.readings[0].explanation is None
    assert result.readings[1].evaluated.status == "HIGH"
    assert result.readings[1].explanation == "ALT (SGPT) is above the listed reference range."
    assert len(result.readings[1].doctor_questions) == 2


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


def test_real_gemini_503_retry_fallback_and_error_classification(
    isolated_env, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setenv("MOCK_AI", "false")
    monkeypatch.setenv("GEMINI_API_KEY", "test-fake-key-for-unit-test")

    class FakeServer503Error(Exception):
        def __init__(self):
            super().__init__("503 UNAVAILABLE high demand")
            self.status_code = 503

    calls = 0

    def transient_503():
        nonlocal calls
        calls += 1
        if calls < 2:
            raise FakeServer503Error()
        return "recovered"

    assert ai_extractor.call_with_429_retry(transient_503, jitter_max=0.0, sleep_fn=lambda _d: None) == "recovered"
    assert calls == 2

    # Partial corrupted explanation item falls back cleanly instead of crashing report upload
    class PartialFailModels:
        def generate_content(self, *, model: str, contents, config):
            if model == ai_extractor.EXTRACTION_MODEL:
                return SimpleNamespace(
                    parsed=ai_extractor.ExtractedReportSchema(
                        lab_name="Sahyadri Clinical Lab",
                        report_date="2026-05-15",
                        readings=[
                            ai_extractor.ExtractedReadingItem(
                                raw_name="Serum Creatinine",
                                value="1.8 H",
                                unit="mg/dL",
                                ref_min=0.7,
                                ref_max=1.3,
                            )
                        ],
                    )
                )
            raise FakeServer503Error()

    monkeypatch.setattr(ai_extractor, "_get_gemini_client", lambda: SimpleNamespace(models=PartialFailModels()))
    doc = fitz.open()
    page = doc.new_page()
    page.insert_text((50, 72), "Sahyadri Clinical Lab\nDate: 15-05-2026\nSerum Creatinine: 1.8 mg/dL (0.7 - 1.3)")
    pdf_bytes = doc.tobytes()
    doc.close()

    res = ai_extractor.process_uploaded_report("creatinine.pdf", pdf_bytes, consent=True)
    assert res.readings[0].evaluated.status == "HIGH"
    assert res.readings[0].explanation is not None
    assert len(res.readings[0].doctor_questions) == 2

    # Auth failure produces clear 502 error message
    class AuthFailModels:
        def generate_content(self, **_kwargs):
            err = Exception("403 PERMISSION_DENIED API_KEY_INVALID")
            err.status_code = 403
            raise err

    monkeypatch.setattr(ai_extractor, "_get_gemini_client", lambda: SimpleNamespace(models=AuthFailModels()))
    with pytest.raises(ai_extractor.ExtractionProviderError) as exc_info:
        ai_extractor.process_uploaded_report("creatinine.pdf", pdf_bytes, consent=True)
    assert "authentication failed" in str(exc_info.value).lower()
    assert list(isolated_env["upload_dir"].iterdir()) == []


def test_spoofed_magic_bytes_rejected(isolated_env) -> None:
    with pytest.raises(ai_extractor.ExtractionInputError) as exc_info:
        ai_extractor.validate_and_save_upload("fake.pdf", b"not actually a pdf payload")
    assert exc_info.value.status_code == 400
