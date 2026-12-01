# MediTrack AI — Personal Health Intelligence Platform

MediTrack AI is a local, privacy-first laboratory report intelligence and longitudinal biomarker tracking platform. It combines **Gemini AI** (`google-genai` SDK) for unstructured document extraction and plain-language educational explanations with a **strictly deterministic Python (`Decimal`) clinical engine** for unit conversions and clinical range scoring.

> **Educational Disclaimer:** MediTrack is strictly educational and informational. It does **not** diagnose diseases, prescribe medications, or replace professional medical consultation.

---

## Key Capabilities

- **Consent-Gated Dual-Path Ingestion:** Supports digital PDFs, scanned PDFs, JPG, and PNG (up to 10 MB) with magic-byte validation, PII redaction (`redact_pii`), 15% header cropping & EXIF stripping on scans, and immediate temporary-file deletion.
- **Deterministic Clinical Engine (`Decimal`):** Normalizes Indian and international lab aliases, converts units to canonical standards, and computes `CRITICAL`, `HIGH`, `LOW`, `BORDERLINE` (5% edges), `NORMAL`, and `UNKNOWN` strictly in Python (`RULE_VERSION = 2026.12.0`).
- **Human-in-the-Loop Verification & Quality Checker:** Scores extraction completeness, flags missing units/bounds/duplicates, and lets users edit/verify extracted values while preserving original values in an audit trail.
- **Calculated Indices with Provenance:** Deterministically derives Non-HDL Cholesterol, AST/ALT, LDL/HDL, TC/HDL, TG/HDL, BUN/Creatinine, and Mentzer Index with explicit formulas.
- **Longitudinal Health Intelligence:**
  - **Personal Health Intelligence Overview**
  - **Report Comparison Engine** (canonical deltas, newly abnormal/resolved, missing biomarkers, lab reference differences)
  - **Personal Biomarker Passport** (LOINC, UCUM, specimen, limitations, full history)
  - **Health Trends & Multi-Biomarker Relationships** (per-reading historical reference bands)
  - **Health History Timeline & Repeat-Test Reminders**
  - **Doctor Consultation Assistant** (printable visit summary & questions)
  - **Global Search & Consent-Gated Conversational Assistant** (with offline local fallback)
  - **ABDM / HL7 FHIR R4, CSV & Full JSON Backup Exports**
  - **Privacy & Security Center** + **3D Biological Studio** (lazy-loaded Three.js)

---

## Setup & Running Locally

### 1. Backend (`http://localhost:8000`)

```bash
cd backend
python -m venv .venv
# Windows:
.venv\Scripts\pip install -r requirements.txt
# macOS / Linux:
# .venv/bin/pip install -r requirements.txt

cp .env.example .env
# Set GEMINI_API_KEY in backend/.env (or MOCK_AI=true for offline testing)

# Windows:
.venv\Scripts\uvicorn main:app --port 8000
# macOS / Linux:
# .venv/bin/uvicorn main:app --port 8000
```

### 2. Frontend (`http://localhost:3000`)

```bash
cd frontend
npm install
npm run dev -- --port 3000
```

### 3. Testing

```bash
# Backend unit & API tests
cd backend
pytest -v

# Frontend typecheck, lint & production build
cd frontend
npx tsc --noEmit
npm run lint
npm run build
```
