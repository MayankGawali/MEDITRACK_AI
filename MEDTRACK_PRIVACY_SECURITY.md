# MediTrack AI — Clinical Engine & Privacy Architecture

## 1. Deterministic Clinical Engine (`backend/clinical_engine.py`, `RULE_VERSION = 2026.12.0`)

- **Zero LLM Math:** LLMs never decide `status`, unit conversions, or thresholds.
- **Canonical Normalization:** Maps Indian and international lab aliases (e.g., `SGPT`, `SGOT`, `Haemoglobin`, `TLC`, calculated ratios/indices) to canonical keys, LOINC codes, UCUM units, and 8 organ panels.
- **Unit Conversion:** Uses `Decimal` arithmetic (`_scale_value`) and rejects incompatible/unsupported units cleanly (`conversion_ok = False`).
- **Status Evaluation Priority (`compute_status`):**
  1. `CRITICAL` (panic thresholds for Hemoglobin, Potassium, Fasting Glucose, Platelets in canonical units)
  2. `UNKNOWN` (failed conversion, non-finite inputs, missing or inverted bounds)
  3. `LOW` / `HIGH` (outside reported reference interval)
  4. `BORDERLINE` (within 5% inside two-sided reference interval)
  5. `NORMAL`
- **Explainable Provenance (`explain_status_reason`):** Records the exact mathematical reason each status was assigned alongside rule version and source.
- **Calculated Indices (`backend/app/clinical/intelligence.py`):** Computes Non-HDL Cholesterol, AST/ALT, LDL/HDL, TC/HDL, TG/HDL, BUN/Creatinine, and Mentzer Index with formula & input provenance without inventing unsupported reference ranges.

## 2. Privacy & Security Safeguards

- **Explicit Cloud Consent:** `/api/reports/upload` and `/api/assistant/ask` enforce explicit consent before transmitting scrubbed data to Google Gemini.
- **PII Scrubbing (`redact_pii`):** Removes demographic header lines, emails, Indian phone numbers, Aadhaar, PAN, MRN/UHID while preserving report dates.
- **Scan Cropping & EXIF Removal:** Crops top 15% header band and re-encodes via PyMuPDF `Pixmap`, stripping EXIF metadata.
- **Zero Retention of Raw Uploads:** Staged files in `backend/uploads/` are deleted in a `finally` block.
- **Prompt Injection Defense:** Wraps scrubbed report text in `<scrubbed_lab_report>` untrusted-data tags and validates outputs with Pydantic `response_schema`.
- **Rate-Limit Resilience:** `google-genai` client uses bounded exponential backoff with jitter and `Retry-After` support (max 3 retries on HTTP `429`).
