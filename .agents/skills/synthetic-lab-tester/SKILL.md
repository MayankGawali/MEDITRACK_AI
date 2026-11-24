---
name: synthetic-lab-tester
description: >-
  Specification for generating fictional Indian lab report PDF fixtures and a
  rendered JPG scan fixture for MediTrack. Use when building test fixtures or
  verifying dual-path extraction, PII scrubbing, alias normalization, unit
  conversions, borderline ALT, and longitudinal trends.
---

# Synthetic Lab Tester

Use synthetic, fully fictional diagnostic reports to test ingestion, PII
scrubbing, Indian date parsing, unit conversion, borderline evaluation, and
longitudinal trends without ever touching real patient data or real lab
trademarks.

## Mandatory Fixture Rules

- **100% Fictional Entities:** Invent fictional lab names (e.g., `Kaveri Reference Diagnostics — Synthetic Fixture` or `Narmada PathLabs (FICTIONAL)`). Never use real lab chain names, logos, or trademarks.
- **Prominent Watermark:** Stamp `"SYNTHETIC TEST FIXTURE — NOT A REAL MEDICAL REPORT"` visibly across every PDF page and the rendered `.jpg` scan.
- **Deterministic Generator:** Store a Python generator (using `pymupdf` / `reportlab`) in test fixtures rather than committing sensitive or unverified external PDFs.

## Required Fixture Suite

Generate **3 digital PDFs** dated **6 months apart across a 12-month span** plus **1 rendered `.jpg` scan fixture**:

### Report 1 — Baseline (`T = 0 months`, e.g., `15-11-2025`, format `DD-MM-YYYY`)
- Include synthetic PII header lines to test the scrubber:
  - `Patient Name: Aarav Testuser`
  - `Phone: +91 98765 43210`
  - `Email: aarav.synthetic@example.test`
  - `UHID: SYN-992014`
  - `Address: 42 MG Road, Test Nagar, Bengaluru 560001`
- Include biomarkers using Indian lab conventions:
  - `Haemoglobin`: `13.2 g/dL` (ref `13.0 - 17.0 g/dL`)
  - `Platelet Count`: `1.65 lakh/cumm` (ref `1.5 - 4.5 lakh/cumm`) -> tests `lakh/cumm` conversion (`165 × 10^3/uL`)
  - `Fasting Blood Sugar`: `96 mg/dL` (ref `70 - 100 mg/dL`)
  - `SGPT (ALT)`: `28 U/L` (ref `<= 40 U/L`)
  - `25-OH Vitamin D`: `45 nmol/L` (ref `75 - 250 nmol/L` or `30 - 100 ng/mL`) -> tests `nmol/L` -> `ng/mL` conversion & `LOW` status

### Report 2 — Midpoint (`T = +6 months`, e.g., `15/05/2026`, format `DD/MM/YYYY`)
- Include synthetic PII header lines in a slightly different layout (`Name:`, `Mobile:`, `MRN:`).
- Exercise **alias variation**, **unit conversion**, and a **`BORDERLINE` ALT reading**:
  - `Hb`: `138 g/L` (ref `130 - 170 g/L`) -> tests `g/L` -> `g/dL` (`13.8 g/dL`)
  - `Platelets`: `182 x10^3/uL` (ref `150 - 450 x10^3/uL`) -> tests alias merge with Report 1
  - `FBS`: `5.8 mmol/L` (ref `3.9 - 5.5 mmol/L`) -> tests `mmol/L` -> `mg/dL` (`~104.5 mg/dL`, `HIGH`)
  - `ALT`: `39 U/L` (ref `<= 40 U/L`) -> **MUST** evaluate deterministically to `BORDERLINE` (within 5% inside upper bound `[38.0, 40.0]`)
  - `Serum Potassium (K+)`: `4.2 mEq/L` (ref `3.5 - 5.1 mEq/L`) -> tests `mEq/L` -> `mmol/L` (`1:1`)

### Report 3 — 12-Month Follow-Up (`T = +12 months`, e.g., `15 Nov 2026`, format `DD MMM YYYY`)
- Include synthetic PII header lines (`Patient Name:`, `Aadhaar: 1234 5678 9012` synthetic dummy pattern).
- Exercise longitudinal continuity, lipids, and edge cases:
  - `Hemoglobin`: `14.1 g/dL` (ref `13.5 - 17.5 g/dL` — intentionally shifted lab reference range to verify **per-reading** trend reference ranges)
  - `Platelet Count`: `2.10 lakh/cumm` (ref `1.5 - 4.5 lakh/cumm`)
  - `Glucose Fasting`: `92 mg/dL` (ref `70 - 100 mg/dL`)
  - `ALT (SGPT)`: `31 U/L` (ref `<= 45 U/L`)
  - `Total Cholesterol`: `5.4 mmol/L` (ref `< 5.2 mmol/L`) -> tests lipid `mmol/L` -> `mg/dL`
  - `Unmapped Experimental Marker`: `12.5 foo/bar` (no bounds / unknown unit) -> tests `UNKNOWN` status without crashing

### Fixture 4 — Rendered `.jpg` Scan Fixture
- Render a synthetic lab report PDF page via `pymupdf` (`page.get_pixmap(dpi=150)`) to a `.jpg` image (with `"SYNTHETIC TEST FIXTURE"` watermark intact and zero selectable text layer).
- Use this `.jpg` fixture to verify the multimodal image/vision path (Path B) in both `MOCK_AI=true` tests and opt-in live Gemini verification.

## Assertions to Verify

- PII scrubber strips all synthetic names, phones, emails, addresses, UHID/MRN, and Aadhaar patterns before cloud payload dispatch.
- All 3 date formats parse cleanly to `2025-11-15`, `2026-05-15`, `2026-11-15` (chronological 6-month intervals across 12 months).
- `Haemoglobin` / `Hb` / `Hemoglobin`, `SGPT (ALT)` / `ALT` / `ALT (SGPT)`, `Fasting Blood Sugar` / `FBS` / `Glucose Fasting`, and `Platelet Count` / `Platelets` align into unified longitudinal series with per-reading reference bounds.
- Report 2 `ALT` (`39 U/L` with upper bound `40 U/L`) returns `BORDERLINE`.
