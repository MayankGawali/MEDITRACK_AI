from __future__ import annotations

import json
from contextlib import asynccontextmanager

from fastapi import Depends, FastAPI, File, Form, HTTPException, Request, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from pydantic import BaseModel
from sqlalchemy.orm import Session, joinedload

from ai_extractor import (
    MAX_FILE_SIZE_BYTES,
    AllProvidersFailedError,
    ExtractionInputError,
    ExtractionProviderError,
    llm_health_status,
    process_uploaded_report,
)
from clinical_engine import (
    FLAGGED_STATUSES,
    get_biomarker_panel,
    get_canonical_unit,
    get_display_name,
    get_loinc_code,
    get_ucum_unit,
)
from database import get_db, init_db
from models import BiomarkerReading, Report


class ReadingOut(BaseModel):
    """Exact API contract for an evaluated biomarker reading."""

    canonical_name: str
    display_name: str
    raw_name: str
    value: float
    unit: str
    ref_min: float | None
    ref_max: float | None
    status: str
    panel: str = "Other / Ratios"
    loinc_code: str | None = None
    explanation: str | None
    doctor_questions: list[str]


class ReportDetailOut(BaseModel):
    """Exact API contract for POST /api/reports/upload and GET /api/reports/{report_id}."""

    report_id: int
    report_date: str
    date_inferred: bool
    lab_name: str
    provider_used: str | None = None
    disclaimer: str
    critical_alerts: list[str]
    clinical_summary: list[str] = []
    readings: list[ReadingOut]


class ReportSummaryOut(BaseModel):
    """Exact API contract for GET /api/reports list entries."""

    report_id: int
    report_date: str
    lab_name: str
    flagged_count: int
    critical_count: int


class TrendPointOut(BaseModel):
    """Exact API contract for a longitudinal trend point with per-reading bounds."""

    report_id: int
    report_date: str
    lab_name: str
    value: float
    ref_min: float | None
    ref_max: float | None
    status: str


class TrendResponseOut(BaseModel):
    """Exact API contract for GET /api/trends/{canonical_name}."""

    canonical_name: str
    display_name: str
    unit: str
    points: list[TrendPointOut]


class DeleteReportOut(BaseModel):
    """Response payload for DELETE /api/reports/{report_id}."""

    deleted: bool
    report_id: int


@asynccontextmanager
async def lifespan(_app: FastAPI):
    """Initialize SQLite tables cleanly on server startup."""
    init_db()
    yield


app = FastAPI(title="MediTrack API", version="0.1.0", lifespan=lifespan)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["http://localhost:3000"],
    allow_credentials=False,
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.exception_handler(AllProvidersFailedError)
async def handle_all_providers_failed(_request: Request, exc: AllProvidersFailedError) -> JSONResponse:
    """Return exact JSON error contract when all 3 sequential LLM providers fail."""
    return JSONResponse(
        status_code=503,
        content={
            "error": exc.error,
            "providers_tried": exc.providers_tried,
        },
    )


def _serialize_report_detail(report: Report) -> ReportDetailOut:
    """Serialize an ORM Report and its readings to the strict API contract."""
    critical_alerts = json.loads(report.critical_alerts or "[]")
    clinical_summary = json.loads(getattr(report, "clinical_summary", None) or "[]")
    readings_out = [
        ReadingOut(
            canonical_name=r.canonical_name,
            display_name=r.display_name,
            raw_name=r.raw_name,
            value=r.value,
            unit=r.unit,
            ref_min=r.ref_min,
            ref_max=r.ref_max,
            status=r.status,
            panel=get_biomarker_panel(r.canonical_name),
            loinc_code=get_loinc_code(r.canonical_name),
            explanation=r.explanation,
            doctor_questions=json.loads(r.doctor_questions or "[]"),
        )
        for r in report.readings
    ]
    return ReportDetailOut(
        report_id=report.id,
        report_date=report.report_date,
        date_inferred=report.date_inferred,
        lab_name=report.lab_name,
        provider_used=report.provider_used,
        disclaimer=report.disclaimer,
        critical_alerts=critical_alerts,
        clinical_summary=clinical_summary,
        readings=readings_out,
    )


def _fhir_interpretation(reading: BiomarkerReading) -> dict[str, Any]:
    """Map deterministic clinical status to HL7 v3-ObservationInterpretation coding."""
    status = reading.status
    if status == "CRITICAL":
        if reading.ref_min is not None and reading.value < reading.ref_min:
            code, display = "LL", "Critical low"
        elif reading.ref_max is not None and reading.value > reading.ref_max:
            code, display = "HH", "Critical high"
        else:
            code, display = "AA", "Critical abnormal"
    elif status == "HIGH":
        code, display = "H", "High"
    elif status == "LOW":
        code, display = "L", "Low"
    elif status == "BORDERLINE":
        code, display = "A", "Abnormal / Borderline"
    elif status == "NORMAL":
        code, display = "N", "Normal"
    else:
        code, display = "IND", "Indeterminate"

    return {
        "coding": [
            {
                "system": "http://terminology.hl7.org/CodeSystem/v3-ObservationInterpretation",
                "code": code,
                "display": display,
            }
        ],
        "text": status,
    }


def _build_abdm_fhir_bundle(report: Report) -> dict[str, Any]:
    """Build a de-identified HL7 FHIR R4 / ABDM-aligned DiagnosticReport Bundle."""
    clinical_summary = json.loads(getattr(report, "clinical_summary", None) or "[]")
    observation_entries: list[dict[str, Any]] = []
    result_refs: list[dict[str, str]] = []

    for r in report.readings:
        obs_id = f"observation-{r.id}"
        obs_full_url = f"urn:uuid:{obs_id}"
        result_refs.append({"reference": obs_full_url, "display": r.display_name})

        loinc_code = get_loinc_code(r.canonical_name)
        codings: list[dict[str, str]] = []
        if loinc_code:
            codings.append(
                {
                    "system": "http://loinc.org",
                    "code": loinc_code,
                    "display": r.display_name,
                }
            )
        code_obj: dict[str, Any] = {"text": r.raw_name}
        if codings:
            code_obj["coding"] = codings

        ucum = get_ucum_unit(r.unit)
        obs: dict[str, Any] = {
            "resourceType": "Observation",
            "id": obs_id,
            "meta": {
                "profile": [
                    "https://nrces.in/ndhm/fhir/r4/StructureDefinition/ObservationGeneralAssessment"
                ]
            },
            "status": "final",
            "category": [
                {
                    "coding": [
                        {
                            "system": "http://terminology.hl7.org/CodeSystem/observation-category",
                            "code": "laboratory",
                            "display": "Laboratory",
                        }
                    ]
                }
            ],
            "code": code_obj,
            "subject": {"display": "De-identified Patient"},
            "effectiveDateTime": report.report_date,
            "performer": [{"display": report.lab_name}],
            "valueQuantity": {
                "value": r.value,
                "unit": r.unit or ucum,
                "system": "http://unitsofmeasure.org",
                "code": ucum,
            },
            "interpretation": [_fhir_interpretation(r)],
        }

        if r.ref_min is not None or r.ref_max is not None:
            ref_entry: dict[str, Any] = {}
            if r.ref_min is not None:
                ref_entry["low"] = {
                    "value": r.ref_min,
                    "unit": r.unit or ucum,
                    "system": "http://unitsofmeasure.org",
                    "code": ucum,
                }
            if r.ref_max is not None:
                ref_entry["high"] = {
                    "value": r.ref_max,
                    "unit": r.unit or ucum,
                    "system": "http://unitsofmeasure.org",
                    "code": ucum,
                }
            obs["referenceRange"] = [ref_entry]

        if r.explanation:
            obs["note"] = [{"text": r.explanation}]

        observation_entries.append({"fullUrl": obs_full_url, "resource": obs})

    diag_id = f"diagnostic-report-{report.id}"
    conclusion_parts = [report.disclaimer]
    if clinical_summary:
        conclusion_parts.append("Cross-Marker Educational Summary: " + " | ".join(clinical_summary))

    diag_report: dict[str, Any] = {
        "resourceType": "DiagnosticReport",
        "id": diag_id,
        "meta": {
            "profile": [
                "https://nrces.in/ndhm/fhir/r4/StructureDefinition/DiagnosticReportLab"
            ]
        },
        "status": "final",
        "category": [
            {
                "coding": [
                    {
                        "system": "http://terminology.hl7.org/CodeSystem/v2-0074",
                        "code": "LAB",
                        "display": "Laboratory",
                    }
                ]
            }
        ],
        "code": {"text": f"Laboratory Panel - {report.lab_name}"},
        "subject": {"display": "De-identified Patient"},
        "effectiveDateTime": report.report_date,
        "performer": [{"display": report.lab_name}],
        "result": result_refs,
        "conclusion": " ".join(conclusion_parts),
    }

    created_iso = (
        report.created_at.isoformat()
        if getattr(report, "created_at", None) is not None
        else f"{report.report_date}T00:00:00Z"
    )

    return {
        "resourceType": "Bundle",
        "id": f"meditrack-fhir-report-{report.id}",
        "meta": {
            "profile": [
                "https://nrces.in/ndhm/fhir/r4/StructureDefinition/DocumentBundle"
            ]
        },
        "type": "collection",
        "timestamp": created_iso,
        "entry": [
            {"fullUrl": f"urn:uuid:{diag_id}", "resource": diag_report},
            *observation_entries,
        ],
    }


@app.get("/health")
def health_check() -> dict[str, str]:
    """Liveness check endpoint."""
    return {"status": "ok"}


@app.get("/api/llm-health")
def get_llm_health() -> dict[str, bool]:
    """Return boolean availability per configured LLM provider (never returning API keys)."""
    return llm_health_status()


async def _read_upload_bounded(file: UploadFile) -> bytes:
    """Read upload stream cleanly while capping memory usage just above MAX_FILE_SIZE_BYTES."""
    chunks: list[bytes] = []
    total = 0
    chunk_size = 1024 * 1024
    while True:
        chunk = await file.read(chunk_size)
        if not chunk:
            break
        total += len(chunk)
        chunks.append(chunk)
        if total > MAX_FILE_SIZE_BYTES:
            raise HTTPException(
                status_code=413,
                detail="Uploaded file exceeds the 10 MB maximum limit.",
            )
    return b"".join(chunks)


@app.post("/api/reports/upload", response_model=ReportDetailOut)
async def upload_report(
    file: UploadFile = File(...),
    consent: bool = Form(...),
    db: Session = Depends(get_db),
) -> ReportDetailOut:
    """Upload, scrub, extract, deterministically score, and persist a lab report."""
    if not consent:
        raise HTTPException(
            status_code=400,
            detail="Explicit user consent is required before uploading documents to cloud AI.",
        )

    file_bytes = await _read_upload_bounded(file)
    try:
        processed = process_uploaded_report(
            filename=file.filename,
            file_bytes=file_bytes,
            consent=consent,
        )
    except ExtractionInputError as exc:
        raise HTTPException(status_code=exc.status_code, detail=str(exc)) from exc
    except AllProvidersFailedError:
        raise
    except ExtractionProviderError as exc:
        raise HTTPException(status_code=exc.status_code, detail=str(exc)) from exc

    report = Report(
        stored_filename=processed.stored_filename,
        report_date=processed.report_date,
        date_inferred=processed.date_inferred,
        lab_name=processed.lab_name,
        provider_used=processed.provider_used,
        disclaimer=processed.disclaimer,
        critical_alerts=json.dumps(processed.critical_alerts),
        clinical_summary=json.dumps(processed.clinical_summary),
    )
    for item in processed.readings:
        ev = item.evaluated
        report.readings.append(
            BiomarkerReading(
                canonical_name=ev.canonical_name,
                display_name=ev.display_name,
                raw_name=ev.raw_name,
                value=ev.value,
                unit=ev.unit,
                ref_min=ev.ref_min,
                ref_max=ev.ref_max,
                status=ev.status,
                explanation=item.explanation,
                doctor_questions=json.dumps(item.doctor_questions),
            )
        )

    db.add(report)
    db.commit()
    db.refresh(report)
    return _serialize_report_detail(report)


@app.get("/api/reports", response_model=list[ReportSummaryOut])
def list_reports(db: Session = Depends(get_db)) -> list[ReportSummaryOut]:
    """Return report summaries with deterministic flagged and critical counts."""
    reports = (
        db.query(Report)
        .options(joinedload(Report.readings))
        .order_by(Report.report_date.desc(), Report.id.desc())
        .all()
    )
    summaries: list[ReportSummaryOut] = []
    for report in reports:
        flagged_count = sum(1 for r in report.readings if r.status in FLAGGED_STATUSES)
        critical_count = sum(1 for r in report.readings if r.status == "CRITICAL")
        summaries.append(
            ReportSummaryOut(
                report_id=report.id,
                report_date=report.report_date,
                lab_name=report.lab_name,
                flagged_count=flagged_count,
                critical_count=critical_count,
            )
        )
    return summaries


@app.get("/api/reports/{report_id}", response_model=ReportDetailOut)
def get_report(report_id: int, db: Session = Depends(get_db)) -> ReportDetailOut:
    """Return full report details and evaluated biomarker readings."""
    report = (
        db.query(Report)
        .options(joinedload(Report.readings))
        .filter(Report.id == report_id)
        .first()
    )
    if report is None:
        raise HTTPException(status_code=404, detail="Report not found.")
    return _serialize_report_detail(report)


@app.get("/api/reports/{report_id}/fhir")
def get_report_fhir(report_id: int, db: Session = Depends(get_db)) -> dict[str, Any]:
    """Return a de-identified ABDM / HL7 FHIR R4 Bundle for the requested report."""
    report = (
        db.query(Report)
        .options(joinedload(Report.readings))
        .filter(Report.id == report_id)
        .first()
    )
    if report is None:
        raise HTTPException(status_code=404, detail="Report not found.")
    return _build_abdm_fhir_bundle(report)


@app.delete("/api/reports/{report_id}", response_model=DeleteReportOut)
def delete_report(report_id: int, db: Session = Depends(get_db)) -> DeleteReportOut:
    """Delete a stored report and cascade-remove its biomarker readings."""
    report = db.query(Report).filter(Report.id == report_id).first()
    if report is None:
        raise HTTPException(status_code=404, detail="Report not found.")
    db.delete(report)
    db.commit()
    return DeleteReportOut(deleted=True, report_id=report_id)


@app.get("/api/trends/{canonical_name}", response_model=TrendResponseOut)
def get_trends(canonical_name: str, db: Session = Depends(get_db)) -> TrendResponseOut:
    """Return chronological biomarker trend points preserving per-reading ref ranges."""
    rows = (
        db.query(BiomarkerReading, Report)
        .join(Report, BiomarkerReading.report_id == Report.id)
        .filter(BiomarkerReading.canonical_name == canonical_name)
        .order_by(Report.report_date.asc(), Report.id.asc(), BiomarkerReading.id.asc())
        .all()
    )

    canonical_unit = get_canonical_unit(canonical_name)
    display_name = get_display_name(canonical_name)
    points: list[TrendPointOut] = []

    if rows:
        display_name = rows[0][0].display_name
        unit = canonical_unit or rows[0][0].unit
        for reading, report in rows:
            # Exclude readings whose unit failed conversion to the canonical trend unit.
            if canonical_unit and reading.unit != canonical_unit:
                continue
            points.append(
                TrendPointOut(
                    report_id=report.id,
                    report_date=report.report_date,
                    lab_name=report.lab_name,
                    value=reading.value,
                    ref_min=reading.ref_min,
                    ref_max=reading.ref_max,
                    status=reading.status,
                )
            )
    else:
        unit = canonical_unit

    return TrendResponseOut(
        canonical_name=canonical_name,
        display_name=display_name,
        unit=unit,
        points=points,
    )
