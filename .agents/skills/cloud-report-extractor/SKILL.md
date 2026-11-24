---
name: cloud-report-extractor
description: >-
  Rules for dual-path PyMuPDF and Gemini cloud report extraction in MediTrack.
  Use when implementing or debugging PDF text extraction, image/scan vision
  fallback, PII scrubbing, Indian date parsing, HTTP 429 retries, or MOCK_AI
  offline testing.
---

# Cloud Report Extractor

MediTrack uses a cloud-only extraction pipeline powered by `pymupdf` (`fitz`) and
`google-genai`. Never install or invoke local ML/OCR libraries (`torch`,
`paddleocr`, `ollama`).

## Model & SDK Configuration

- **SDK:** `google-genai`, reading `GEMINI_API_KEY` from `backend/.env`.
- **Structured Extraction:** `gemini-3.8-flash` with a strict Pydantic `response_schema`.
- **Plain-Language Explanations:** `gemini-3.5-flash-lite` (educational summaries only; never computes or alters `status`).
- **Disclaimer:** Every explanation and report response MUST include an educational, non-diagnostic disclaimer.

## Consent, Privacy & PII Scrubbing

1. **Explicit User Consent Gate**
   - Reject extraction requests unless explicit user cloud-AI consent (`consent_given=True`) is verified prior to calling Gemini.
2. **Line-Level PII Scrubbing (Digital PDF Text)**
   - Before sending extracted text to Gemini, filter or redact lines beginning with or containing patient identity metadata:
     - `Patient Name`, `Name:`, `Age`, `Sex`, `Gender`, `DOB`, `Date of Birth`, `Phone`, `Mobile`, `Tel`, `Email`, `Address`, `UHID`, `MRN`, `Patient ID`, `Passport`, `Aadhaar`, `PAN`, `Referred By`, `Ref. By`.
   - **Preserve** clinical report dates (`Report Date`, `Sample Date`, `Collected Date`, `Tested On`) and all biomarker rows.
3. **Regex PII Scrubbing**
   - Scrub inline matches before cloud transmission:
     - Email addresses
     - Phone/mobile numbers (including `+91`, `0`-prefixed, and 10-digit Indian numbers)
     - 12-digit Aadhaar-like sequences (`\b\d{4}[\s-]?\d{4}[\s-]?\d{4}\b`)
     - PAN numbers (`\b[A-Z]{5}\d{4}[A-Z]\b`)
     - Explicit MRN/UHID/IP/OP identifiers
4. **Zero Sensitive Logging**
   - Never log raw extracted report text, uploaded file bytes, patient PII, or `GEMINI_API_KEY`.

## Dual-Path Ingestion

- **Path A — Digital PDF Text:**
  - Extract text per page with `pymupdf` (`fitz`).
  - If extracted text passes the digital-text threshold (non-empty meaningful alphanumeric lab content), run line-level + regex PII scrubbing on the text, then call `gemini-3.8-flash` with Pydantic `response_schema`.
- **Path B — Image / Scanned PDF Vision:**
  - Triggered for `.jpg`, `.jpeg`, `.png` uploads OR PDFs whose `pymupdf` text extraction yields insufficient/empty text (scanned PDFs rendered to PNG/JPEG via `fitz` `get_pixmap`).
  - Verify explicit user consent, keep logs free of report payloads, and submit the image to `gemini-3.8-flash` with the same Pydantic `response_schema`.

## Indian Date Parsing

Parse extracted date strings deterministically in Python into ISO-8601 `YYYY-MM-DD`, enforcing day-first semantics for Indian formats:

- `DD-MM-YYYY` (e.g., `15-11-2025`)
- `DD/MM/YYYY` (e.g., `15/05/2026`)
- `DD MMM YYYY` and `DD-MMM-YYYY` (e.g., `15 Nov 2025`, `15-May-2026`)
- `YYYY-MM-DD` (ISO-8601)

Never allow ambiguous numeric dates like `05/11/2025` to flip month/day to US ordering; parse numeric slash/dash dates with `DD/MM/YYYY` / `DD-MM-YYYY` priority first.

## Bounded `429` Retry & Backoff

When `google-genai` returns HTTP `429` / rate-limit errors:

- Maximum retries: `3` (up to `4` total attempts).
- If `Retry-After` header is present and parseable, wait at least that duration (clamped to a reasonable max cap).
- Otherwise use bounded exponential backoff with random jitter (e.g., `base * 2^attempt + uniform(0, jitter)` capped cleanly).
- Do not retry non-transient auth/schema `4xx` failures (`400`, `401`, `403`).
- Raise a sanitized user-facing error if retries exhaust.

## `MOCK_AI=true` Offline Fallback

- Read `MOCK_AI` from `backend/.env` / environment (`false` by default).
- When `MOCK_AI=true`:
  - Make **zero** outbound `google-genai` network calls and do not require a live `GEMINI_API_KEY`.
  - For digital PDFs, parse deterministic fixture/text biomarkers from the `pymupdf`-extracted scrubbed text into the exact Pydantic extraction schema.
  - For `.jpg`/scan inputs, return deterministic fixture biomarker extraction matching the scan fixture schema.
  - Still run full PII scrubbing, Indian date parsing, and Python deterministic clinical range math so offline tests exercise the real pipeline end-to-end.
