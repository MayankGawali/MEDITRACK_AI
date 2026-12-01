# MediTrack AI — Master Repository Audit

**Audit Date:** 2026-12-01  
**Scope:** Full-stack audit of `backend/`, `frontend/`, `backend/tests/`, `frontend/e2e/`, `GEMINI.md`, `ASSUMPTIONS.md`, `Walkthrough.md`, and `vercel.json`.

---

## 1. Current Architecture

- **Backend (`backend/`):** FastAPI + SQLAlchemy + SQLite (`WAL` mode, `foreign_keys=ON`, `busy_timeout=5000`) + PyMuPDF (`fitz`) + Pydantic + `clinical_engine.py` (`Decimal`-based deterministic range math).
- **Frontend (`frontend/`):** Next.js 16 (App Router) + React 19 + TypeScript + Tailwind CSS v4 + Recharts + Three.js (`BloodStream3D.tsx`) + offline-bundled `@fontsource` fonts (`Schibsted Grotesk`, `Figtree`, `JetBrains Mono`).
- **Deployment (`vercel.json`):** Multi-service config routing `/api/*` and `/health` to `backend` and `/*` to `frontend`.

---

## 2. Existing Working Features (Verified by Code Inspection)

1. **Consent-Gated Upload & Validation (`backend/main.py`, `backend/ai_extractor.py`):**
   - Rejects `consent=false` with HTTP `400`, invalid extensions/magic bytes with `400`, and `>10 MB` files with `413`.
   - Stages uploads in `backend/uploads/` with UUID filenames and deletes them in a `finally` block.
2. **Dual-Path Extraction & PII Scrubbing (`backend/ai_extractor.py`):**
   - Digital PDFs (`>50` chars selectable text) run `redact_pii()` (strips demographic lines, emails, Indian phone numbers, Aadhaar, PAN, MRN/UHID) while preserving report dates.
   - Scanned PDFs/images crop the top 15% header band (`HEADER_CROP_FRACTION = 0.15`), strip EXIF metadata via `fitz.Pixmap`, and compress to JPEG.
   - Offline deterministic `MOCK_AI=true` mode parses digital fixtures and returns deterministic scan fixtures.
3. **Deterministic Clinical Engine (`backend/clinical_engine.py`):**
   - Normalizes Indian & international lab aliases (e.g., `SGPT`, `SGOT`, `Haemoglobin`, `TLC`, calculated ratios/indices) to canonical names, 8 organ panels, LOINC codes, and UCUM units.
   - Performs `Decimal` unit conversions (`convert_to_canonical_unit`) and deterministic status evaluation (`CRITICAL`, `UNKNOWN`, `LOW`, `HIGH`, `BORDERLINE`, `NORMAL`).
4. **ABDM / HL7 FHIR R4 Export (`backend/main.py`):**
   - `GET /api/reports/{id}/fhir` produces a de-identified `Bundle` (`DiagnosticReport` + LOINC/UCUM `Observation` entries).
5. **Longitudinal Trends & Per-Reading Reference Bands (`backend/main.py`, `TrendTrackerTab.tsx`):**
   - `GET /api/trends/{canonical_name}` returns chronological points preserving each reading's original `ref_min`/`ref_max`.
6. **Three.js Bloodstream Visualization (`BloodStream3D.tsx`):**
   - Uses `InstancedMesh`, reduced-motion/non-WebGL 2D canvas fallback, and derives visual state (`normal`, `immune`, `lipid`, `anemia`) from active report readings.

---

## 3. Critical Backend & AI Pipeline Issues (`BLOCKER`)

1. **Gemini SDK Mismatch (`backend/ai_extractor.py:17, 560-638`):**
   - `GEMINI.md` requires using the `google-genai` SDK reading `GEMINI_API_KEY`.
   - Currently, `ai_extractor.py` imports `openai.OpenAI` pointed at `https://generativelanguage.googleapis.com/v1beta/openai/` even though `google-genai` is in `requirements.txt`.
2. **Model Assignment & `response_schema` Mismatch (`backend/ai_extractor.py:507-517, 634-651`):**
   - `GEMINI.md` requires `gemini-3.8-flash` (with Pydantic `response_schema`) for structured extraction and `gemini-3.5-flash-lite` for plain-language explanations.
   - Currently, `get_provider_chain()` defaults to `gemini-3.5-flash-lite` for both extraction and explanation and parses JSON via markdown fence stripping instead of native `google-genai` `response_schema`.
3. **Rate-Limit Resilience Gap (`backend/ai_extractor.py:34, 592-656`):**
   - `GEMINI.md` requires bounded exponential backoff with jitter for HTTP `429` responses (respecting `Retry-After` if present, max `3` retries).
   - Currently, `MAX_RETRIES_PER_PROVIDER = 1` performs an immediate retry with zero backoff, jitter, or `Retry-After` parsing.
4. **Monolithic Backend Structure:**
   - `ai_extractor.py` (1,156 lines), `clinical_engine.py` (959 lines), and `main.py` (532 lines) mix routing, schemas, FHIR serialization, PII redaction, AI orchestration, and DB queries in 3 large files.
5. **Missing Human-in-the-Loop Verification & Confidence Scoring:**
   - No extraction confidence scoring, validation warnings, or pre-finalization review/correction workflow with audit trail.
6. **Limited Longitudinal & Clinical Intelligence:**
   - No report-to-report comparison endpoint, missing biomarker detection, biomarker passport endpoint, health timeline/notes, repeat-test reminders, consultation assistant workspace, global search, or privacy data-management endpoints.

---

## 4. Environment, Testing & Repo Hygiene Issues

1. **Cross-Platform Environment Breakage (Windows vs. macOS):**
   - `backend/.venv` was created on macOS (`bin/`, no `Scripts/python.exe`), preventing `pytest` from running on Windows.
   - `frontend/node_modules/.bin` lacked Windows `.cmd` shims, causing `npm run build` to fail (`'next' is not recognized`).
   - `frontend/e2e/verify_meditrack.mjs` hardcodes macOS Chromium paths in `resolveChromiumExecutable()`.
2. **Repository Hygiene:**
   - Numerous untracked macOS AppleDouble `._*` files pollute `git status`.

---

## 5. Security & Privacy Findings

- **Good Baseline:** Consent enforcement, PII scrubbing, magic-byte validation, path traversal guard (`dest_path.is_relative_to(upload_dir)`), immediate file deletion, CORS locked to `http://localhost:3000`, and key redaction in `_sanitize_error_for_log`.
- **Hardening Needed:**
  - Prompt injection defense: wrap scrubbed document text as untrusted data and enforce strict `google-genai` `response_schema` structured outputs.
  - Add request-id correlation, structured non-PHI security/audit logging, and explicit confirmation + endpoints for clearing/exporting all local data.

---

## 6. Frontend Design & UX Findings

- **Current State:** Dark oxblood-obsidian theme (`#080305`) with a single-page 3-tab layout (`Upload Report`, `Report Breakdown`, `Trend Tracker`), `ReportBreakdownTab.tsx` (971 lines) and `BloodStream3D.tsx` (2,113 lines).
- **Gaps:**
  - Lacks a clinical light-mode, warm off-white, high-scannability product aesthetic and multi-view sidebar navigation.
  - Missing Overview Dashboard, Biomarker Passport, Report Comparison, Health Timeline, Consultation Assistant, Reminders, Global Search/Assistant, and Privacy Center.
  - Heavy `BloodStream3D.tsx` should be dynamically imported (`ssr: false`) and isolated cleanly so main clinical views stay fast and uncluttered.

---

## 7. Implementation Roadmap

1. **Phase 1 (Current):** Fix Windows `.venv` and `node_modules`; establish baseline `pytest` & `next build`.
2. **Phase 2:** Refactor backend into modular packages (`app/core`, `app/db`, `app/clinical`, `app/ai`, `app/services`, `app/api`) while preserving all existing `/api/*` contracts; fix `google-genai` SDK (`gemini-3.8-flash` extraction + `gemini-3.5-flash-lite` explanation) and `429` exponential backoff + jitter + `Retry-After`.
3. **Phase 3:** Upgrade Clinical Engine (registry metadata, calculated indices with provenance, rule versioning) & Extraction Verification (confidence scores, quality checks, human-in-the-loop review/corrections).
4. **Phase 4:** Implement backend services & endpoints for Report Comparison, Biomarker Passport, Health Timeline + Notes, Missing Biomarker Detection, Consultation Assistant, Repeat-Test Reminders, Global Search & Assistant, and Privacy/Portability (JSON/CSV/FHIR).
5. **Phase 5:** Complete Frontend UI/UX Redesign (warm off-white clinical design system, collapsible sidebar, all 10+ views, responsive mobile nav, optimized lazy-loaded `BloodStream3D`).
6. **Phase 6:** Full automated testing (`pytest`, `tsc`, `eslint`, `npm run build`, cross-platform Playwright E2E) and complete documentation suite.
