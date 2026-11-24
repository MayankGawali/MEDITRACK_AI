# MediTrack Workspace Rules

These rules are non-negotiable for all planning, code generation, review, and verification in the MediTrack workspace.

## 1. Scope & Local Runtime

- **Single-User Local MVP:** Do **NOT** build login, signup, multi-user accounts, or JWT/session authentication.
- **Backend Server:** Runs on `http://localhost:8000` (`uvicorn main:app --port 8000`).
- **Frontend App:** Runs on `http://localhost:3000` (`npm run dev -- --port 3000`).
- **CORS Policy:** Allow `http://localhost:3000` only.

## 2. Cloud-Only AI

- **Digital PDF Extraction:** Use `pymupdf` (`fitz`) to extract text from digital PDFs (and render scan images when needed).
- **Gemini SDK & Auth:** Use the `google-genai` SDK reading `GEMINI_API_KEY` from `backend/.env`.
- **Model Assignment:**
  - `gemini-3.8-flash` (with Pydantic `response_schema`) for structured biomarker and report extraction.
  - `gemini-3.5-flash-lite` for plain-language educational explanations.
- **Rate-Limit Resilience:** Include bounded exponential backoff with jitter for HTTP `429` responses (respecting `Retry-After` if present, max `3` retries).
- **No Local ML/OCR:** **NEVER** install or import local ML/OCR libraries (`torch`, `paddleocr`, `ollama`).

## 3. Deterministic Range Math

- **Zero LLM Math:** Never let an LLM decide or compute `status`.
- **Strict Python Evaluation:** Compute `status` (`CRITICAL`, `LOW`, `HIGH`, `BORDERLINE`, `NORMAL`, `UNKNOWN`) strictly in deterministic Python *after* validated unit conversion.

## 4. Privacy & Safety

- **PII Scrubbing:** Strip PII lines and regex patterns before sending extracted text to Gemini.
- **Explicit Consent:** Require explicit user consent before uploading or dispatching documents to cloud AI.
- **No Sensitive Logging:** Never log raw medical reports, patient PII, or API keys.
- **Non-Diagnostic Disclaimer:** Always return an educational, non-diagnostic disclaimer with explanations and interpretations.

## 5. Git & Agent Execution Rules

- **Inspect Before Acting:** Inspect existing workspace files before every phase; never overwrite working code without inspection.
- **Secret & Data Hygiene:** Never commit `.env`, `*.db`, uploaded medical reports, API keys, or PII.
- **Explicit Staging Only:** Always inspect `git status` and `git diff` before committing; never run `git add .` blindly.
- **Honest Verification:** Never fabricate test results or claim Playwright/browser QA passed unless actually executed.
- **Stop on Failure:** If any phase fails verification, stop and fix it before advancing.

## 6. Workspace Skills

Consult the project skills under `.agents/skills/` when executing domain tasks:

- `clinical-range-engine` — Alias normalization, unit conversions, nullable bounds, 5% borderline math, and panic thresholds.
- `cloud-report-extractor` — Dual-path `PyMuPDF` + `gemini-3.8-flash` extraction, PII scrubbing, Indian dates, `429` retries, and `MOCK_AI=true` mode.
- `clinical-code-reviewer` — Independent checklist for zero LLM math, contract adherence, per-reading trend ranges, secret hygiene, and build/test gates.
- `synthetic-lab-tester` — Synthetic Indian lab PDF and `.jpg` scan fixture generation rules.
- `build-and-verify` — Backend `pytest`, frontend `npm run build`, and headless Playwright verification gates.
