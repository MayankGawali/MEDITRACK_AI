# MediTrack Walkthrough

MediTrack is a local, single-user laboratory report breakdown and longitudinal biomarker trend tracker built with FastAPI, SQLite, `PyMuPDF`, `google-genai`, Next.js (App Router), TypeScript, Tailwind CSS, and Recharts.

> **Educational Disclaimer:** MediTrack is strictly educational and informational. It does **not** provide medical diagnoses, clinical triage, or treatment advice. All `status` evaluations (`CRITICAL`, `HIGH`, `LOW`, `BORDERLINE`, `NORMAL`, `UNKNOWN`) are computed deterministically in Python after unit conversion — never by an LLM.

---

## 1. Local Setup Instructions

### Backend (`http://localhost:8000`)

1. Create and activate the Python virtual environment and install dependencies:
   ```bash
   cd backend
   python3 -m venv .venv
   .venv/bin/pip install -r requirements.txt
   ```
2. Configure environment variables from [backend/.env.example](backend/.env.example):
   ```bash
   cp .env.example .env
   ```
3. Start the FastAPI server on port `8000`:
   ```bash
   .venv/bin/uvicorn main:app --port 8000
   ```
   SQLite tables are initialized automatically in `backend/meditrack.db` (with SQLite `WAL`, `busy_timeout`, and `foreign_keys=ON`). Uploaded files are transiently validated in `backend/uploads/` and immediately deleted after extraction completes.

### Frontend (`http://localhost:3000`)

1. Install Node packages:
   ```bash
   cd frontend
   npm install
   ```
2. Start the Next.js development server on port `3000`:
   ```bash
   npm run dev -- --port 3000
   ```
3. Open [http://localhost:3000](http://localhost:3000) in your browser. CORS is configured to allow `http://localhost:3000` only.

---

## 2. Switching Between `MOCK_AI=true` and Live Gemini AI

Edit `backend/.env`:

- **Offline / Deterministic Mode (for local QA without network or API quota):**
  ```env
  GEMINI_API_KEY=test-key
  MOCK_AI=true
  ```
  Digital PDFs still run `PyMuPDF` extraction, line-level + regex PII scrubbing, Indian date parsing, and Python deterministic clinical range math. Scanned images/PDFs still execute the 15% top-header crop via `PyMuPDF` and return deterministic fixture readings.

- **Live Cloud AI Mode (`Groq -> Gemini -> OpenRouter` Sequential Fallback via OpenAI-Compatible Client):**
  ```env
  GROQ_API_KEY=your_groq_key_here
  GEMINI_API_KEY=your_gemini_key_here
  OPENROUTER_API_KEY=your_openrouter_key_here
  MOCK_AI=false
  ```
  Optional model overrides (`GROQ_MODEL`, `GEMINI_MODEL`, `OPENROUTER_MODEL`) default to `qwen/qwen3.8-27b` (Groq), `gemini-flash-lite-latest` (Gemini OpenAI-compatible endpoint), and `nvidia/nemotron-3.5-super-vl:free` (OpenRouter).
  - Extraction and optional plain-language explanations use the exact same `openai.OpenAI` chat completions payload sequentially across `groq -> gemini -> openrouter` with a strict `30s` timeout and zero sleeping (`429`, `503`, `500`, timeouts, auth errors, or empty JSON log `[provider] failed: [error]` and advance immediately).
  - Successful uploads return `provider_used` (`"groq"`, `"gemini"`, `"openrouter"`, or `"mock"`) and display an `"Analyzed via ..."` badge in Report Breakdown.
  - If all 3 providers fail, `POST /api/reports/upload` returns HTTP `503` with `{"error": "All 3 LLMs busy, try again in 1 min", "providers_tried": ["groq", "gemini", "openrouter"]}`.
  - Plain-language explanations are requested **only** for readings flagged as `CRITICAL`, `HIGH`, `LOW`, or `BORDERLINE` after deterministic Python clinical range evaluation.

---

## 3. API Endpoints

Base URL: `http://localhost:8000`

| Method | Path | Description |
| :--- | :--- | :--- |
| `GET` | `/health` | Liveness check (`{"status": "ok"}`). |
| `GET` | `/api/llm-health` | Returns boolean API key availability (`{"groq", "gemini", "openrouter", "mock_ai"}`) without ever returning key values. |
| `POST` | `/api/reports/upload` | Multipart upload (`file`, `consent` boolean form field). Rejects `consent=false` with HTTP `400`, unsupported/spoofed file types with `400`, and `>10 MB` files with `413`. Returns `{ report_id, report_date, date_inferred, lab_name, provider_used, disclaimer, critical_alerts, readings }`. |
| `GET` | `/api/reports` | Lists stored reports ordered newest-first with `{ report_id, report_date, lab_name, flagged_count, critical_count }`. |
| `GET` | `/api/reports/{report_id}` | Returns full report detail matching the upload response schema (HTTP `404` if missing). |
| `DELETE` | `/api/reports/{report_id}` | Deletes a stored report and cascade-removes its biomarker readings (`{"deleted": true, "report_id": <id>}`, HTTP `404` if missing). |
| `GET` | `/api/trends/{canonical_name}` | Returns `{ canonical_name, display_name, unit, points }` sorted chronologically with per-reading `{ report_id, report_date, lab_name, value, ref_min, ref_max, status }`. |

---

## 4. Verification & Test Suite

### Regenerating Synthetic Fixtures

All synthetic reports carry `"SYNTHETIC TEST REPORT - NOT FOR MEDICAL USE"` watermarks and fictional PII headers (`Patient Name: Rahul Sharma`, `Phone: +91-9876543210`) for redaction testing:

```bash
backend/.venv/bin/python backend/tests/fixtures/generate_fixtures.py
```

Generates in `backend/tests/fixtures/`:
- `report_1_nov2025.pdf` (`15-11-2025`)
- `report_2_may2026.pdf` (`15 May 2026`, includes `ALT: 54 U/L (7 - 56)` -> `BORDERLINE`)
- `report_3_nov2026.pdf` (`2026-11-15`)
- `report_3_scanned.jpg` (rasterized scan of Report 3)

### Test & Build Gates

- **Backend `pytest`:** **84 passed** across:
  - `backend/tests/test_clinical_engine.py` (67 tests: 61 parametrized Indian/international aliases covering 25 canonical biomarkers, registry completeness check, unit conversions across CBC/LFT/KFT/lipid/thyroid panels, critical post-conversion priority, `UNKNOWN` handling, single-sided bounds, 5% borderline edges)
  - `backend/tests/test_ai_extractor.py` (10 tests: line + inline + regex PII redaction preserving dates, Indian dates & fallbacks, native 15% header crop, sequential `groq -> gemini -> openrouter` fallback on `429`/`503`/`500`/timeout/empty JSON, all-3-failed `AllProvidersFailedError` contract, explanation fallback & log secret sanitization, spoofed magic-byte rejection, Indian formatting quirks `< 200`, `> 40`, `4,000 - 11,000`, `10.6 L`, `Nil`/`Borderline`, multi-page PDFs)
  - `backend/tests/test_api.py` (6 tests: consent/validation/CORS, `MOCK_AI` digital PDF & `.jpg` contracts, multi-date longitudinal per-reading trend ranges & `UNKNOWN`-unit exclusion, immediate upload file cleanup, `DELETE /api/reports/{report_id}` cascade deletion, and `GET /api/llm-health` + HTTP `503` all-providers-failed response)
  - `backend/tests/test_fixtures_pipeline.py` (1 end-to-end integration test across all 4 synthetic fixtures)
  ```bash
  cd backend && .venv/bin/pytest -v
  ```
- **Frontend Lint, TypeScript & Production Build:** **0 ESLint errors/warnings, 0 TypeScript errors, clean Next.js build**:
  ```bash
  cd frontend && npm run lint && npx tsc --noEmit && npm run build
  ```
- **Headless Playwright End-to-End Verification (`frontend/e2e/verify_meditrack.mjs`):** Passed against live backend (`http://localhost:8000`, `MOCK_AI=true`, isolated temp SQLite DB) and production Next.js frontend (`http://localhost:3000`), verifying:
  - Explicit privacy consent gate prior to upload
  - Upload & rendering of `report_1_nov2025.pdf`, `report_2_may2026.pdf` (`BORDERLINE` ALT `54 U/L`), `report_3_nov2026.pdf`, and `report_3_scanned.jpg` (`Inferred Date`)
  - Educational disclaimer banners and doctor questions
  - Trend Tracker charts for `hemoglobin` and `vitamin_d` displaying chronological dates `2025-11-15`, `2026-05-15`, and `2026-11-15`
  - Navigation from Trend table `"View Report"` back to Breakdown and inline `"Delete Report"` -> `"Confirm Delete"` workflow
  - Zero remaining files in temporary `UPLOAD_DIR`, zero uncaught page errors, zero console errors, and zero HTTP `4xx`/`5xx` responses

---

## 5. Audit & Hardening Summary

- **Clinical & Parsing Resilience:** Expanded `clinical_engine.py` from 14 to 25 canonical analytes (`wbc`, `rbc`, `pcv`, `mcv`, `creatinine`, `uric_acid`, `bilirubin_total`, `alp`, `vldl`, `free_t3`, `free_t4`, plus dotted acronym/specimen/unit normalization such as `S.G.P.T.`, `/cu.mm`, `10⁶/µL`, `L/L`). Hardened `ai_extractor.py` to strip commas and `H`/`L`/`*` flags, gracefully skip qualitative values (`Nil`, `Borderline`), parse `< 200` / `> 40` / `Desirable: < 200` intervals, and handle multi-page PDFs.
- **Live Gemini AI Resilience (`MOCK_AI=false`):** Unified Gemini structured extraction, added hybrid PDF vision fallback when selectable-text PDFs return zero readings, extended bounded backoff retry to transient `503` availability spikes alongside `429`, guarded malformed/empty structured responses, classified auth/rate-limit/unavailable errors clearly, and ensured partial/failed explanation calls fall back per item without failing report uploads.
- **Security, Privacy & Cleanup:** Added file magic-byte signature validation, bounded streaming upload reads in `main.py`, inline PII scrubbing that preserves report dates on shared lines, SQLite `WAL`/`foreign_keys=ON`/`busy_timeout` pragmas, and `finally` cleanup deleting temporary uploaded raw files immediately after processing.
- **Frontend UX & Report Management:** Added `DELETE /api/reports/{report_id}` with inline two-step delete confirmation in **Report Breakdown**, backend retry controls on connection error empty state, keyboard-accessible dropzone and live progress messaging in **Upload Report**, and **Trend Tracker** clarity upgrades (single-point reference band, dot status legend, enriched tooltip, and `"View Report"` navigation).

---

## 6. Known MVP Limitations

1. **Single-User Local MVP:** No authentication, user accounts, or multi-tenant isolation; all reports are stored in a single local `backend/meditrack.db`.
2. **Header Cropping Trade-off on Scans:** Cropping the top 15% of scanned PDFs/images removes standard patient demographic headers before Gemini vision calls; if a report's date is also inside that top 15% band, date resolution falls back to `YYYY-MM-DD` in the filename or today's upload date (`date_inferred = true`).
3. **`MOCK_AI=true` Scan Behavior:** Offline mode parses deterministic text patterns for digital PDFs and returns a fixed fixture payload for image/scan uploads; diverse real-world scan layouts require live `gemini-3.8-flash` (`MOCK_AI=false`).
4. **Webpack Build/Dev Mode on Node 26:** Next.js `16.4.6` scripts in `frontend/package.json` use `next dev --webpack` and `next build --webpack` with `@tailwindcss/postcss` because Turbopack's Rust CSS loader pool exited early under Node `v26.12.1` in this environment.
5. **Incompatible Units Excluded from Trends:** Readings whose units cannot be converted to an analyte's canonical unit receive `status = "UNKNOWN"` on the Report Breakdown view and are excluded from canonical-unit Trend Tracker series so incompatible scales are never mixed on one axis.
