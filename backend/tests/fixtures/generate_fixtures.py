from __future__ import annotations

from dataclasses import dataclass
from pathlib import Path

import pymupdf as fitz

FIXTURES_DIR = Path(__file__).resolve().parent
WATERMARK_TEXT = "SYNTHETIC TEST REPORT - NOT FOR MEDICAL USE"


@dataclass(frozen=True)
class SyntheticReportSpec:
    filename: str
    lab_name: str
    date_line: str
    biomarker_lines: tuple[str, ...]


REPORTS: tuple[SyntheticReportSpec, ...] = (
    SyntheticReportSpec(
        filename="report_1_nov2025.pdf",
        lab_name="Fictional Lab A - Kaveri Synthetic Diagnostics",
        date_line="Date: 15-11-2025",
        biomarker_lines=(
            "Haemoglobin: 10.6 g/dL (13.0 - 17.0)",
            "25-OH Vitamin D: 14.0 ng/mL (30.0 - 100.0)",
            "Glycosylated Hemoglobin: 6.3 % (4.0 - 5.6)",
            "SGPT: 32 U/L (0 - 40)",
            "Total Cholesterol: 185 mg/dL (< 200)",
        ),
    ),
    SyntheticReportSpec(
        filename="report_2_may2026.pdf",
        lab_name="Fictional Lab B - Narmada Synthetic PathLabs",
        date_line="Date: 15 May 2026",
        biomarker_lines=(
            "Hb: 11.9 g/dL (13.0 - 17.0)",
            "Vitamin D: 23.5 ng/mL (30.0 - 100.0)",
            "HbA1c: 5.9 % (4.0 - 5.6)",
            "ALT: 54 U/L (7 - 56)",
            "Total Cholesterol: 192 mg/dL (< 200)",
        ),
    ),
    SyntheticReportSpec(
        filename="report_3_nov2026.pdf",
        lab_name="Fictional Lab C - Deccan Synthetic Clinical Lab",
        date_line="Date: 2026-11-15",
        biomarker_lines=(
            "HGB: 13.4 g/dL (13.0 - 17.0)",
            "Vit D: 34.0 ng/mL (30.0 - 100.0)",
            "HbA1c: 5.5 % (4.0 - 5.6)",
            "SGPT: 29 U/L (0 - 40)",
            "Total Cholesterol: 178 mg/dL (< 200)",
        ),
    ),
)


def _create_report_pdf(spec: SyntheticReportSpec, output_path: Path) -> bytes:
    """Generate a single-page synthetic Indian lab report PDF with prominent watermark."""
    doc = fitz.open()
    page = doc.new_page(width=595, height=842)  # A4 portrait

    # Top 15% header band (y <= 126 pt) holds fictional patient PII for crop/redaction tests.
    page.draw_rect(fitz.Rect(36, 36, 559, 118), color=(0.82, 0.85, 0.88), fill=(0.97, 0.98, 0.99))
    page.insert_text((48, 56), WATERMARK_TEXT, fontsize=11, color=(0.75, 0.15, 0.15))
    page.insert_text((48, 76), "Patient Name: Rahul Sharma", fontsize=11, color=(0.1, 0.1, 0.1))
    page.insert_text((48, 94), "Phone: +91-9876543210", fontsize=11, color=(0.1, 0.1, 0.1))
    page.insert_text((48, 110), "UHID: SYN-992014 | Address: 42 MG Road, Test Nagar", fontsize=9, color=(0.3, 0.3, 0.3))

    # Clinical metadata & biomarker section (below top 15% crop line).
    page.insert_text((48, 154), f"Lab Name: {spec.lab_name}", fontsize=14, color=(0.06, 0.35, 0.35))
    page.insert_text((48, 176), spec.date_line, fontsize=11, color=(0.15, 0.15, 0.15))
    page.draw_line(fitz.Point(48, 190), fitz.Point(547, 190), color=(0.8, 0.8, 0.8))
    page.insert_text((48, 212), "Biomarker Panel Results", fontsize=12, color=(0.1, 0.1, 0.1))

    y = 242
    for row in spec.biomarker_lines:
        page.insert_text((52, y), row, fontsize=11, color=(0.05, 0.05, 0.05))
        y += 28

    # Prominent diagonal/body watermark so it remains visible even after 15% header cropping.
    page.insert_text((70, 520), WATERMARK_TEXT, fontsize=18, color=(0.85, 0.35, 0.35), rotate=0)
    page.insert_text((48, 790), WATERMARK_TEXT, fontsize=10, color=(0.6, 0.2, 0.2))

    pdf_bytes = doc.tobytes()
    output_path.write_bytes(pdf_bytes)
    doc.close()
    return pdf_bytes


def generate_all_fixtures(target_dir: Path = FIXTURES_DIR) -> list[Path]:
    """Generate the 3 synthetic PDFs and 1 rendered .jpg scan fixture."""
    target_dir.mkdir(parents=True, exist_ok=True)
    generated: list[Path] = []

    report_3_pdf_bytes: bytes | None = None
    for spec in REPORTS:
        out_pdf = target_dir / spec.filename
        pdf_bytes = _create_report_pdf(spec, out_pdf)
        generated.append(out_pdf)
        if spec.filename == "report_3_nov2026.pdf":
            report_3_pdf_bytes = pdf_bytes

    if report_3_pdf_bytes is not None:
        doc = fitz.open(stream=report_3_pdf_bytes, filetype="pdf")
        try:
            pix = doc[0].get_pixmap(dpi=150)
            out_jpg = target_dir / "report_3_scanned.jpg"
            out_jpg.write_bytes(pix.tobytes("jpeg"))
            generated.append(out_jpg)
        finally:
            doc.close()

    return generated


if __name__ == "__main__":
    paths = generate_all_fixtures()
    for p in paths:
        print(f"Generated {p.name} ({p.stat().st_size} bytes)")
