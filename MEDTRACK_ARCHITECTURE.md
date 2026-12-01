# MediTrack AI — System Architecture

## 1. High-Level Architecture

```text
Next.js 16 (http://localhost:3000)
  ├── Overview, Upload & Verification, Report Analysis, Biomarker Passport
  ├── Health Trends & Relationships, Report Comparison, Timeline & Reminders
  ├── Consultation Assistant, Global Search, Privacy Center, 3D Bio-Studio (lazy)
  └── Typed API Client (frontend/src/lib/api.ts)
         │
         ▼  (CORS: http://localhost:3000 only)
FastAPI Backend (http://localhost:8000)
  ├── main.py (REST API, FHIR R4 / ABDM Bundle, CSV/JSON Exports)
  ├── app/core/ (config.py, logging_utils.py — key/PHI redaction)
  ├── app/ai/gemini_client.py (google-genai SDK, gemini-3.8-flash extraction,
  │     gemini-3.5-flash-lite explanations, 429 exponential backoff + jitter + Retry-After)
  ├── ai_extractor.py (PyMuPDF text/scan extraction, PII scrubbing, 15% header crop, MOCK_AI)
  ├── clinical_engine.py (Decimal unit conversion, deterministic status, LOINC/UCUM registry)
  ├── app/clinical/intelligence.py (confidence scoring, quality checker, calculated indices)
  ├── app/services/intelligence_service.py (comparison, passport, timeline, search, assistant, privacy)
  └── models.py / database.py (SQLAlchemy + SQLite WAL, foreign_keys=ON, idempotent migrations)
```

## 2. Privacy & Clinical Safety Boundaries

- **Zero LLM Clinical Math:** LLMs never compute or alter `status`. All scoring runs in `clinical_engine.py` after canonical unit conversion.
- **Consent & Scrubbing:** Cloud AI calls require explicit `consent=true`. Digital PDFs are scrubbed via `redact_pii()`; scans are cropped by 15% at the top and stripped of EXIF metadata.
- **Zero File Retention:** Uploaded files in `backend/uploads/` are deleted in a `finally` block immediately after extraction.
