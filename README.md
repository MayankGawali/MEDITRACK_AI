# MediTrack AI — Personal Health Intelligence Platform

<p align="center">
  <strong>Privacy-First Laboratory Report Intelligence • Zero-LLM-Math Clinical Engine • Longitudinal Biomarker Analytics • Interactive 3D Blood Visualization</strong>
</p>

<p align="center">
  <img alt="Next.js" src="https://img.shields.io/badge/Frontend-Next.js%2016%20%2B%20React%2019-244B43?style=flat-square" />
  <img alt="FastAPI" src="https://img.shields.io/badge/Backend-FastAPI%20%2B%20SQLite%20WAL-397F79?style=flat-square" />
  <img alt="Clinical Engine" src="https://img.shields.io/badge/Clinical%20Engine-Rule%20v2026.12.0%20(Decimal)-244B43?style=flat-square" />
  <img alt="3D Studio" src="https://img.shields.io/badge/3D%20Visualization-Three.js%20WebGL%20(16%20Layers)-397F79?style=flat-square" />
  <img alt="Interoperability" src="https://img.shields.io/badge/Standards-HL7%20FHIR%20R4%20%7C%20LOINC%20%7C%20UCUM-2B3F39?style=flat-square" />
</p>

**MediTrack AI** turns static diagnostic PDFs and scanned laboratory sheets into a structured, privacy-first personal health intelligence workspace. It pairs **Google Gemini (`google-genai` SDK)** for unstructured extraction and plain-language educational explanations with a **strictly deterministic Python `Decimal` clinical engine** so reference-range scoring is never delegated to an LLM.

> **Educational & Non-Diagnostic Notice:** MediTrack AI is strictly an educational personal health record organizer and visualization tool. It does **not** diagnose diseases, prescribe treatments, or replace professional medical advice. All screenshots below show verified synthetic laboratory test fixtures rather than real patient records.

---

## Visual Tour

<p align="center">
  <img src="meditrack_deliverable_assets/screenshots/01_overview_dashboard.png" alt="MediTrack AI Overview Dashboard" width="100%" />
</p>

| Report Breakdown & Clinical Provenance | Longitudinal Trend Analytics |
| :---: | :---: |
| <img src="meditrack_deliverable_assets/screenshots/04_clinical_provenance_modal.png" alt="Clinical Provenance Modal" width="100%" /> | <img src="meditrack_deliverable_assets/screenshots/05_trend_analytics.png" alt="Trend Analytics" width="100%" /> |

| 3D Biological Studio (16 Interactive Layers) | Ask MediTrack AI & Consultation Prep |
| :---: | :---: |
| <img src="meditrack_deliverable_assets/screenshots/08_3d_biological_studio.png" alt="3D Biological Studio" width="100%" /> | <img src="meditrack_deliverable_assets/screenshots/09_ask_meditrack_ai.png" alt="Ask MediTrack AI" width="100%" /> |

---

## Why MediTrack AI?

Patients routinely accumulate laboratory PDFs and paper printouts across multiple diagnostic chains with varying analyte names (`Hb` vs. `Haemoglobin`), mixed measurement units (`g/L` vs. `g/dL`), uncontextualized acronyms, and privacy risks when pasting raw reports into public chatbots.

MediTrack AI solves this with five architectural guarantees:

1. **Zero LLM Math (`RULE_VERSION = 2026.12.0`):** LLMs extract raw analyte text and generate plain-language educational context only. Exact `Decimal` unit conversions and `CRITICAL`, `HIGH`, `LOW`, `BORDERLINE` (`5%` edge threshold), `NORMAL`, and `UNKNOWN` classifications execute exclusively in deterministic Python.
2. **Privacy First by Design:** Consent-gated uploads scrub patient names, contact info, UHID/MRN, Aadhaar, and PAN lines locally with PyMuPDF (`redact_pii`), crop the top `15%` demographic header on scanned images, strip EXIF tags, delete temporary uploaded files immediately after processing, and run without multi-user accounts or telemetry.
3. **Full Calculation Provenance:** Every biomarker row exposes an inspectable **Clinical Provenance** trail showing original extracted name/value/unit, canonical alias, LOINC mapping, effective reference bounds, rule rationale, and confidence score.
4. **Offline Deterministic Mode (`MOCK_AI=true`):** Enables complete end-to-end testing and demonstrations without live external API calls.
5. **Open Healthcare Interoperability:** Exports de-identified **HL7 FHIR R4 Bundles** (`Patient`, `DiagnosticReport`, `Observation`, `Provenance`), spreadsheet **CSV**, and full portable **JSON** backups.

---

## Core Implemented Features

### Laboratory Ingestion & Deterministic Clinical Engine
- **Dual-Path Document Ingestion:** Automatically separates selectable digital PDF text (`>= 50` chars via PyMuPDF) from scanned PDFs/images (`JPG`/`PNG` up to `10 MB`, max `5` scan pages resized to `<= 1500px` JPEG).
- **Resilient Cloud AI Pipeline:** Uses `gemini-3.8-flash` with strict Pydantic `response_schema` for extraction and `gemini-3.5-flash-lite` for educational explanations, backed by bounded exponential backoff + jitter (respecting `Retry-After` up to `3` retries on HTTP `429`).
- **Indian & International Lab Normalization:** Parses `DD-MM-YYYY`, `DD MMM YYYY`, and ISO dates; normalizes diverse lab aliases and unit systems cleanly; supports nullable single-sided reference bounds (e.g., `LDL < 100 mg/dL`).
- **Human-in-the-Loop Verification:** Inline editing to correct extracted values/bounds while preserving `original_value` and `original_unit` in the provenance log.
- **Calculated Indices:** Automatically computes **Non-HDL Cholesterol**, **AST/ALT Ratio**, **LDL/HDL**, **Total Cholesterol/HDL**, **Triglycerides/HDL**, **BUN/Creatinine**, and **Mentzer Index** deterministically.

### 14-Tab Next.js Workspace
- **Main Dashboard & Health Timeline:** Health KPIs, recent shifts, milestone timeline, and repeat-test follow-up reminders.
- **Upload Reports & Report Analysis:** 3-step consent-gated uploader, urgency-sorted panels, status filters, expandable explanations, and Clinical Provenance modal.
- **Report Comparison:** Canonical side-by-side deltas, newly abnormal/resolved biomarkers, missing analytes from prior panels, and cross-lab reference interval differences.
- **Biomarker Passport & Organ Explorer:** LOINC/UCUM clinical passport profiles with favorite pinning, plus 8 organ-system clinical groupings.
- **Trend Analytics & Multi-Biomarker Relationships:** Interactive Recharts longitudinal plots preserving each reading's original reference range band, plus paired correlation insights (`r` when `n >= 3`).
- **3D Biological Studio:** Lazy-loaded Three.js WebGL interactive explorer across **16 toggleable blood layers** — biconcave erythrocytes, 5 leukocyte subtypes (neutrophils, lymphocytes, monocytes, eosinophils, basophils), platelets & 4-stage coagulation fibrin sequence, plasma proteins, HDL/LDL lipoproteins, electrolytes, and real report-linked inspection (`Your Blood Profile`).
- **Ask MediTrack AI & Doctor Companion:** Retrieval-grounded Q&A citing local database records (`consent=true` enables Gemini 3.5 Flash-Lite; unchecked runs offline retrieval) plus printable Doctor Consultation summaries.
- **Data Quality Center & Privacy Vault:** Completeness scoring, confidence auditing, privacy-safe operational audit log, JSON backup/restore, and one-click local wipe.

---

## System Architecture & Privacy Boundary

<p align="center">
  <img src="meditrack_deliverable_assets/diagrams/system_architecture.png" alt="MediTrack AI System Architecture" width="92%" />
</p>

<p align="center">
  <img src="meditrack_deliverable_assets/diagrams/privacy_llm_boundary.png" alt="Local Vault vs Cloud AI Trust Boundary" width="92%" />
</p>

### Technology Stack

| Layer | Technologies |
| :--- | :--- |
| **Frontend** | Next.js `16` (App Router), React `19`, TypeScript, Tailwind CSS, Lucide Icons |
| **Visualization & 3D** | Recharts (longitudinal reference-band charts), Three.js (WebGL `BloodSceneCanvas`) |
| **Backend API** | Python `3.12`, FastAPI, Uvicorn, Pydantic v2 (`30+` REST & export routes) |
| **Database & Persistence** | SQLAlchemy ORM + SQLite (`WAL` mode, foreign-key cascade deletes) |
| **PDF & Image Processing** | PyMuPDF (`fitz`), Pillow (top `15%` header crop, EXIF stripping, JPEG resize) |
| **Cloud AI Integration** | `google-genai` SDK (`gemini-3.8-flash`, `gemini-3.5-flash-lite`) + offline `MOCK_AI` |
| **Interoperability** | HL7 FHIR R4 Bundle (`Patient`, `DiagnosticReport`, `Observation`, `Provenance`), CSV, JSON |

### Repository Structure

```text
.
├── backend/
│   ├── main.py                      # FastAPI routes, CORS, FHIR/CSV/JSON endpoints
│   ├── clinical_engine.py           # Canonical aliases, Decimal unit conversions, Rule v2026.12.0
│   ├── ai_extractor.py              # Dual-path PyMuPDF extraction, PII scrub & scan preprocessing
│   ├── database.py                  # SQLite WAL engine, migrations & session dependency
│   ├── models.py                    # 6 ORM models (Report, BiomarkerReading, TimelineEvent, etc.)
│   ├── app/
│   │   ├── ai/gemini_client.py      # google-genai wrapper + HTTP 429 exponential backoff
│   │   ├── clinical/intelligence.py # LOINC/UCUM passport metadata, confidence & calculated indices
│   │   ├── core/                    # Config, env-aware CORS, privacy-safe log redaction
│   │   └── services/                # Longitudinal analytics, comparisons, search, assistant, backups
│   ├── tests/                       # 94 automated pytest unit, fixture & API tests
│   ├── .env.example
│   └── requirements.txt
├── frontend/
│   ├── src/
│   │   ├── app/                     # Next.js App Router pages & Warm Ivory/Forest theme
│   │   ├── components/              # 14 workspace modules + bio3d Three.js studio
│   │   └── lib/                     # Typed REST client (api.ts) & TypeScript schemas (types.ts)
│   ├── .env.example
│   └── package.json
├── meditrack_deliverable_assets/    # High-DPI screenshots & architecture diagrams
├── render.yaml                      # Option 1 Render Blueprint for persistent FastAPI backend
├── MediTrack_AI_Project_Presentation.{pptx,pdf}
├── MediTrack_AI_Comprehensive_Project_Report.{docx,pdf}
├── MEDTRACK_API_DOCUMENTATION.md
├── MEDTRACK_ARCHITECTURE.md
├── MEDTRACK_PRIVACY_SECURITY.md
└── MEDTRACK_TEST_REPORT.md
```

---

## Local Setup & Running

### 1. Backend (`http://localhost:8000`)

```bash
cd backend
python -m venv .venv

# Windows:
.venv\Scripts\pip install -r requirements.txt
# macOS / Linux:
# .venv/bin/pip install -r requirements.txt

cp .env.example .env
# Add your GEMINI_API_KEY in backend/.env (or set MOCK_AI=true for offline testing)

# Windows:
.venv\Scripts\uvicorn main:app --port 8000
# macOS / Linux:
# .venv/bin/uvicorn main:app --port 8000
```

### 2. Frontend (`http://localhost:3000`)

```bash
cd frontend
npm install
cp .env.example .env.local
npm run dev -- --port 3000
```

Open `http://localhost:3000` in your browser.

---

## Verification & Automated Tests

```bash
# Backend suite (94 tests covering clinical range math, PII scrubbing, 429 retries, FHIR & API routes)
cd backend
pytest -v

# Frontend static checks & production build
cd ../frontend
npx tsc --noEmit
npm run lint
npm run build
```

Verified locally:
- `pytest -q`: **94 passed**
- `tsc --noEmit`: **exit 0**
- `eslint src`: **exit 0** (`0` errors, `0` warnings)
- `npm run build`: **exit 0**

---

## Cloud Hosting Guide (Render Backend + Vercel Frontend)

This repository includes deployment support for **Render (persistent FastAPI + SQLite disk)** paired with **Vercel (Next.js frontend)**:

1. **Deploy Backend on Render:**
   - Create a **New → Blueprint** on Render connected to this repository (`render.yaml` configures `rootDir: backend`, `/health` check, `/data` persistent disk, `DATABASE_URL=sqlite:////data/meditrack.db`, and `UPLOAD_DIR=/data/uploads`).
   - Set `GEMINI_API_KEY` (or `MOCK_AI=true` for key-free demos).
2. **Deploy Frontend on Vercel:**
   - Import the repository in Vercel and set **Root Directory** to `frontend`.
   - Set Environment Variable: `NEXT_PUBLIC_API_URL=https://<your-render-service>.onrender.com` *(no trailing slash)*.
3. **Connect CORS:**
   - In Render environment variables, set `CORS_ALLOW_ORIGINS=https://<your-vercel-app>.vercel.app`.

> **Shared Public Deployment Note:** MediTrack AI is designed as a single-user local MVP without login authentication. When hosted at a public URL, visitors share one backend database — use synthetic or de-identified reports only.

---

## Documentation & Project Deliverables

- **Presentation Deck (15 Slides, 16:9):** [`MediTrack_AI_Project_Presentation.pptx`](MediTrack_AI_Project_Presentation.pptx) | [`MediTrack_AI_Project_Presentation.pdf`](MediTrack_AI_Project_Presentation.pdf)
- **Comprehensive 25-Section Technical Report:** [`MediTrack_AI_Comprehensive_Project_Report.docx`](MediTrack_AI_Comprehensive_Project_Report.docx) | [`MediTrack_AI_Comprehensive_Project_Report.pdf`](MediTrack_AI_Comprehensive_Project_Report.pdf)
- **Additional Docs:** [`MEDTRACK_API_DOCUMENTATION.md`](MEDTRACK_API_DOCUMENTATION.md) • [`MEDTRACK_ARCHITECTURE.md`](MEDTRACK_ARCHITECTURE.md) • [`MEDTRACK_PRIVACY_SECURITY.md`](MEDTRACK_PRIVACY_SECURITY.md) • [`MEDTRACK_TEST_REPORT.md`](MEDTRACK_TEST_REPORT.md)
