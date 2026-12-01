# MediTrack AI — API Documentation

Base URL: `http://localhost:8000` (CORS: `http://localhost:3000` only)

| Method | Path | Description |
| :--- | :--- | :--- |
| `GET` | `/health` | Liveness check (`{"status": "ok"}`). |
| `GET` | `/api/llm-health` | Boolean availability (`groq`, `gemini`, `openrouter`, `mock_ai`), never exposing keys. |
| `POST` | `/api/reports/upload` | Consent-gated multipart upload (`file`, `consent`). Scrubs PII, extracts via `gemini-3.8-flash` (or `MOCK_AI`), scores deterministically, explains flagged rows via `gemini-3.5-flash-lite`, and deletes temporary file. |
| `GET` | `/api/reports` | List stored reports ordered newest-first with `flagged_count` and `critical_count`. |
| `GET` | `/api/reports/{report_id}` | Full report detail including `status_reason`, `extraction_confidence`, `quality_score`, `quality_issues`, `calculated_indices`, and `tags`. |
| `PATCH` | `/api/reports/{report_id}/readings/{reading_id}` | Human-in-the-loop correction preserving `original_value`/`original_unit` and recomputing deterministic `status`. |
| `POST` | `/api/reports/{report_id}/verify` | Mark report `verification_status = "verified"`. |
| `PATCH` | `/api/reports/{report_id}/tags` | Update user-defined tags on a report. |
| `GET` | `/api/reports/{report_id}/missing` | Detect biomarkers present in earlier reports that are absent from this report. |
| `GET` | `/api/reports/{report_id}/fhir` | De-identified HL7 FHIR R4 / ABDM-aligned `Bundle` (`Patient`, `DiagnosticReport`, `Observation`, `Provenance`). |
| `GET` | `/api/reports/{report_id}/csv` | Downloadable CSV export of evaluated readings. |
| `DELETE` | `/api/reports/{report_id}` | Delete report and cascade-remove readings. |
| `GET` | `/api/trends/{canonical_name}` | Chronological trend series preserving per-reading reference intervals. |
| `GET` | `/api/overview` | Personal Health Intelligence overview metrics, recent changes, reminders, and timeline. |
| `GET` | `/api/comparisons?base_id=&target_id=` | Deterministic canonical comparison between two reports. |
| `GET` | `/api/biomarkers/passport` | Searchable list of all tracked biomarkers. |
| `GET` | `/api/biomarkers/passport/{canonical_name}` | Detailed Biomarker Passport profile, LOINC/UCUM metadata, and history. |
| `GET/POST` | `/api/biomarkers/favorites` & `/api/biomarkers/favorites/{canonical_name}` | List or toggle bookmarked biomarkers. |
| `GET` | `/api/organs` | 8 clinical organ-system biomarker groupings with latest readings. |
| `GET` | `/api/relationships` | Multi-biomarker paired observations and Pearson `r` (when `n >= 3`). |
| `GET` | `/api/consultations/{report_id}` | Structured Doctor Consultation summary. |
| `GET/POST/DELETE` | `/api/timeline` & `/api/timeline/{event_id}` | Chronological health timeline and private notes. |
| `GET/POST/PATCH/DELETE` | `/api/reminders` & `/api/reminders/{reminder_id}` | User-entered repeat-test reminders. |
| `GET` | `/api/search?q=` | Global deterministic search across biomarkers, reports, labs, panels, notes, and reminders. |
| `POST` | `/api/assistant/ask` | Retrieval-grounded assistant (`consent=true` enables Gemini 3.5 Flash-Lite; `consent=false` uses offline deterministic lookup). |
| `GET` | `/api/quality` | Health Data Quality Center & Extraction Confidence metrics. |
| `GET` | `/api/privacy/status` | Storage counts, PII protections, AI status, and privacy-safe audit events. |
| `GET` | `/api/exports/backup` | Full portable JSON backup export. |
| `POST` | `/api/privacy/restore` | Restore reports, timeline events, and reminders from JSON backup. |
| `DELETE` | `/api/privacy/clear?confirm=true` | Permanently clear all local SQLite records. |
