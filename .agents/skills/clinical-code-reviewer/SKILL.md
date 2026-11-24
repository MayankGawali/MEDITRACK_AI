---
name: clinical-code-reviewer
description: >-
  Independent clinical and security review checklist for MediTrack. Use after
  implementing backend or frontend modules or before committing to verify zero
  LLM math, JSON contract adherence, per-reading trend ranges, secret hygiene,
  and passing test/build gates.
---

# Clinical Code Reviewer

Perform an independent, adversarial review of MediTrack changes against the
rules in `GEMINI.md`. Do not mark a phase complete while any `BLOCKER` item
fails.

## Review Checklist

### 1. Zero LLM Math (BLOCKER)
- Inspect all Gemini prompts, Pydantic `response_schema` models, and ingestion pipelines.
- Confirm the LLM never outputs, overrides, or decides `status` (`CRITICAL`, `LOW`, `HIGH`, `BORDERLINE`, `NORMAL`, `UNKNOWN`).
- Confirm `status` is computed strictly in Python **after** unit conversion to canonical units.
- Confirm explanation calls (`gemini-3.5-flash-lite`) only summarize already-computed Python statuses and include the educational non-diagnostic disclaimer.

### 2. Exact JSON Contract Adherence (BLOCKER)
- Verify backend FastAPI Pydantic request/response schemas match frontend TypeScript types field-for-field:
  - Report upload & consent payload
  - Reading schema (`raw_name`, `canonical_name`, `value`, `unit`, `canonical_value`, `canonical_unit`, `ref_low`, `ref_high`, `status`, `report_date`, etc.)
  - Trend series response shape
  - Explanation & disclaimer fields
  - Error response payloads (no stack traces or secrets leaked)

### 3. Per-Reading Trend Reference Ranges (BLOCKER)
- Inspect longitudinal trend queries, serializers, and chart components.
- Confirm each data point in a biomarker trend carries its **own** reading-level reference range (`ref_low`, `ref_high`, converted to the canonical unit) rather than overwriting historical points with a single static/latest lab range.
- Confirm trend points sort chronologically by parsed ISO `report_date`.

### 4. Privacy, Consent, Scope & Secret Hygiene (BLOCKER)
- **No Auth Bloat:** Verify no login, signup, or JWT auth routes/middleware exist.
- **CORS:** Verify FastAPI CORS allows `http://localhost:3000` only.
- **No Forbidden ML/OCR:** Verify `torch`, `paddleocr`, and `ollama` are absent from dependencies and source imports.
- **Consent & Scrubbing:** Verify cloud upload consent is enforced before Gemini calls and PII scrubbing runs on extracted text before outbound transmission.
- **No Secrets or Raw PII in Repo/Logs:**
  - Check `git status` and `git diff` for `.env`, `*.db`, uploaded reports, API keys, or patient PII.
  - Grep logging statements to ensure neither `GEMINI_API_KEY` nor raw report text/bytes are logged.

### 5. Build & Test Verification (BLOCKER)
- Confirm `pytest` passes in `backend/` after the final edit with real assertions (no skipped or weakened tests).
- Confirm `npm run build` passes cleanly in `frontend/`.
- If browser/Playwright QA is claimed, verify actual execution output from the current code state exists.

## Output Format

Report every check with status (`PASS` / `WARNING` / `BLOCKER`), exact `file:line` references inspected, and concrete fixes required for any failing item.
