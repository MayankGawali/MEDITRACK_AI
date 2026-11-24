---
name: build-and-verify
description: >-
  End-to-end build and verification checklist for MediTrack. Use after coding
  changes to run backend pytest suites, frontend npm run build checks, and
  headless Playwright end-to-end QA before declaring completion.
---

# Build and Verify

Run every verification gate in order after the final code edit. If any gate
fails, **stop and fix** the failure before advancing or reporting completion.
Never claim tests or browser QA passed unless executed against the current code.

## Gate 1: Backend `pytest`

Run from `backend/` (using the project virtual environment and `MOCK_AI=true` so
tests remain deterministic and offline-safe):

```bash
cd backend && MOCK_AI=true pytest -v
```

Confirm test coverage passes without skipped or relaxed clinical assertions across:
- Clinical range math (`CRITICAL`, `LOW`, `HIGH`, `BORDERLINE`, `NORMAL`, `UNKNOWN`), unit conversions, nullable single-sided bounds, and panic thresholds.
- PII line/regex scrubbing, explicit consent rejection (`consent_given=false`), and Indian date parsing.
- Bounded HTTP `429` exponential backoff with jitter and `Retry-After` handling.
- FastAPI endpoint contracts, CORS (`http://localhost:3000` only), and `MOCK_AI=true` dual-path extraction.

## Gate 2: Frontend `npm run build`

Run from `frontend/`:

```bash
cd frontend && npm run build
```

Also run `npm run lint` / `npx tsc --noEmit` if configured in `package.json`.
Confirm zero TypeScript errors, zero missing imports, and a clean Next.js build.

## Gate 3: Headless Playwright End-to-End Verification

1. **Start Isolated Local Servers (Temporary QA Environment)**
   - Backend (`http://localhost:8000`): `uvicorn main:app --port 8000` with `MOCK_AI=true` and an isolated temporary SQLite DB path so existing user data is untouched.
   - Frontend (`http://localhost:3000`): `npm run dev -- --port 3000` (or production build served on port `3000`).
   - Wait until both ports respond cleanly.
2. **Execute Headless Playwright Suite**
   - Verify upload stays blocked until explicit cloud-AI consent is checked.
   - Upload the 3 synthetic Indian lab report PDFs (6 months apart) and the 1 `.jpg` scan fixture (see `synthetic-lab-tester`).
   - Verify extracted biomarkers render with accurate canonical units, deterministic status badges (including `BORDERLINE` ALT), and the educational non-diagnostic disclaimer.
   - Verify longitudinal trend visualization shows chronological dates across the 12-month span with per-reading reference ranges.
   - Assert zero uncaught page errors, zero failed API requests (`5xx`), and zero leaked secrets in browser console/network logs.
3. **Teardown**
   - Stop the temporary QA backend/frontend servers cleanly.
   - Clean up temporary QA database/upload artifacts so `git status` stays clean.
