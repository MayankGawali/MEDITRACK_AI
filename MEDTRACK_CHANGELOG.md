# MediTrack AI — Transformation Changelog

## Backend Changes
- **Created:**
  - `backend/app/core/config.py` — Centralized configuration (`GEMINI_EXTRACTION_MODEL=gemini-3.8-flash`, `GEMINI_EXPLANATION_MODEL=gemini-3.5-flash-lite`, `MAX_RETRIES_429=3`, CORS, upload limits).
  - `backend/app/core/logging_utils.py` — Sanitized error logging and `Retry-After` / HTTP status extraction.
  - `backend/app/ai/gemini_client.py` — Native `google-genai` SDK client with Pydantic `response_schema` and bounded exponential backoff + jitter on `429`.
  - `backend/app/clinical/intelligence.py` — Deterministic confidence scoring, report quality checker, and calculated indices with formula provenance.
  - `backend/app/services/intelligence_service.py` — Overview, report comparison, missing biomarker detection, biomarker passport, relationships, consultation prep, global search, retrieval-grounded assistant, organ explorer, data quality summary, favorites, tags, CSV/JSON export, backup restore, and privacy controls.
  - `backend/tests/test_intelligence.py` — Unit and integration tests for all new intelligence services.
- **Modified:**
  - `backend/requirements.txt` — Replaced `openai` with `google-genai`.
  - `backend/.env.example` — Documented `GEMINI_EXTRACTION_MODEL` and `GEMINI_EXPLANATION_MODEL`.
  - `backend/ai_extractor.py` — Migrated to `google-genai`, added prompt-injection delimiters, confidence/quality metrics.
  - `backend/clinical_engine.py` — Added 12 analytes, `RULE_VERSION`, `get_biomarker_metadata`, and `explain_status_reason`.
  - `backend/models.py` & `backend/database.py` — Added `TimelineEvent`, `FollowUpReminder`, `AuditEvent`, `FavoriteBiomarker`, `Report.tags`, provenance/quality columns, and idempotent SQLite migrations.
  - `backend/main.py` — Added new endpoints (`/api/overview`, `/api/comparisons`, `/api/biomarkers/passport`, `/api/biomarkers/favorites`, `/api/organs`, `/api/relationships`, `/api/consultations/{id}`, `/api/timeline`, `/api/reminders`, `/api/search`, `/api/assistant/ask`, `/api/quality`, `/api/privacy/*`, `/api/exports/backup`) and enhanced FHIR R4 bundle with `Patient` & `Provenance`.

## Frontend Changes
- **Created:**
  - `frontend/src/components/ui/DesignSystem.tsx` — Warm Ivory & Deep Forest Green design tokens, `PastelKpiCard`, `EditorialHeader`, `StatusBadge`.
  - `frontend/src/components/OverviewDashboard.tsx` — Editorial hero, 6 pastel KPI cards, Recharts trend & organ-panel charts, reminders, assistant, and 8-card feature discovery grid.
  - `frontend/src/components/PassportAndCompare.tsx` — Biomarker Passport with bookmarking & Recharts trend, plus Report Comparison with grouped bar chart.
  - `frontend/src/components/TimelineConsultationPrivacy.tsx` — Vertical Health Timeline, Repeat-Test Reminders, Doctor Consultation sheet, Search, and Privacy/Backup/Restore Center.
  - `frontend/src/components/AdvancedViews.tsx` — `OrganExplorerView`, `QualityCenterView`, and `AskMediTrackView`.
- **Modified:**
  - `frontend/src/app/globals.css`, `frontend/src/app/layout.tsx`
  - `frontend/src/lib/types.ts`, `frontend/src/lib/api.ts`
  - `frontend/src/components/StatusBadge.tsx`, `frontend/src/components/UploadReportTab.tsx`, `frontend/src/components/ReportBreakdownTab.tsx` (added Visual Cards vs Table toggle, Lifeforce-inspired Biomarker Summary sidebar, Clinical Data Provenance modal, Report Tags, Verify/Edit modal), `frontend/src/components/TrendTrackerTab.tsx`, `frontend/src/components/MediTrackDashboard.tsx` (6 grouped collapsible sidebar sections + `Ctrl + K` Command Palette).
  - `frontend/e2e/verify_meditrack.mjs` — Cross-platform Chromium path resolution.
- **Removed:**
  - `frontend/src/components/IntelligenceViews.tsx` — Replaced by focused modular files (`OverviewDashboard.tsx`, `PassportAndCompare.tsx`, `TimelineConsultationPrivacy.tsx`).
