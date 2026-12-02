from __future__ import annotations

import json
from contextlib import asynccontextmanager

from fastapi import Depends, FastAPI, File, Form, HTTPException, Query, Request, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse, Response
from pydantic import BaseModel
from sqlalchemy.orm import Session, joinedload

from ai_extractor import (
    MAX_FILE_SIZE_BYTES,
    AllProvidersFailedError,
    ExtractionInputError,
    ExtractionProviderError,
    get_available_models,
    llm_health_status,
    process_uploaded_report,
)
from app.clinical.intelligence import compute_calculated_biomarkers
from app.core.config import CORS_ALLOW_ORIGINS
from app.services.intelligence_service import (
    answer_health_question,
    build_consultation_summary,
    clear_all_local_data,
    compare_reports,
    correct_reading_and_recompute,
    export_all_data_json,
    export_report_csv,
    get_biomarker_passport_detail,
    get_biomarker_passport_list,
    get_biomarker_relationships,
    get_dashboard_overview,
    get_data_quality_summary,
    get_missing_biomarkers,
    get_organ_explorer,
    get_privacy_status,
    list_favorite_biomarkers,
    record_audit_event,
    restore_backup_json,
    search_health_data,
    toggle_favorite_biomarker,
    update_report_tags,
)
from app.services.longitudinal_service import (
    compare_multiple_reports,
    export_chronological_csv,
    find_duplicate_report,
    get_chronological_reports,
    get_multi_biomarker_series,
    persist_processed_report,
    update_report_metadata,
)
from clinical_engine import (
    FLAGGED_STATUSES,
    RULE_VERSION,
    explain_status_reason,
    get_biomarker_panel,
    get_canonical_unit,
    get_display_name,
    get_loinc_code,
    get_ucum_unit,
)
from database import get_db, init_db
from models import BiomarkerReading, FollowUpReminder, Report, TimelineEvent


class ReadingOut(BaseModel):
    """Exact API contract for an evaluated biomarker reading."""

    id: int | None = None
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
    extraction_confidence: float = 0.95
    is_user_corrected: bool = False
    original_value: float | None = None
    original_unit: str | None = None
    rule_version: str = RULE_VERSION
    status_reason: str = ""


class QualityIssueOut(BaseModel):
    code: str
    severity: str
    message: str
    canonical_name: str | None = None
    raw_name: str | None = None


class CalculatedIndexOut(BaseModel):
    canonical_name: str
    display_name: str
    value: float
    unit: str
    panel: str
    loinc_code: str | None = None
    formula: str
    inputs: dict[str, float]
    is_calculated: bool = True
    rule_version: str = RULE_VERSION


class ReportDetailOut(BaseModel):
    """Exact API contract for POST /api/reports/upload and GET /api/reports/{report_id}."""

    report_id: int
    report_date: str
    selected_observation_date: str | None = None
    collection_date: str | None = None
    test_date: str | None = None
    verification_date: str | None = None
    date_source: str = "report_date"
    date_confidence: float = 0.95
    requires_date_confirmation: bool = False
    detected_dates: list[dict[str, str]] = []
    date_inferred: bool
    report_name: str = "Laboratory Report"
    report_type: str = "General Lab Panel"
    lab_name: str
    provider_used: str | None = None
    disclaimer: str
    critical_alerts: list[str]
    clinical_summary: list[str] = []
    readings: list[ReadingOut]
    source_type: str = "digital_pdf"
    quality_score: int = 100
    quality_issues: list[QualityIssueOut] = []
    verification_status: str = "verified"
    calculated_indices: list[CalculatedIndexOut] = []
    tags: list[str] = []
    duplicate_match: dict | None = None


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
    allow_origins=CORS_ALLOW_ORIGINS,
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
    quality_issues_raw = json.loads(getattr(report, "quality_issues", None) or "[]")
    readings_out = [
        ReadingOut(
            id=r.id,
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
            extraction_confidence=float(getattr(r, "extraction_confidence", 0.95)),
            is_user_corrected=bool(getattr(r, "is_user_corrected", False)),
            original_value=getattr(r, "original_value", None),
            original_unit=getattr(r, "original_unit", None),
            rule_version=getattr(r, "rule_version", RULE_VERSION) or RULE_VERSION,
            status_reason=explain_status_reason(
                canonical_name=r.canonical_name,
                value=r.value,
                unit=r.unit,
                ref_min=r.ref_min,
                ref_max=r.ref_max,
                status=r.status,
            ),
        )
        for r in report.readings
    ]
    calculated = [
        CalculatedIndexOut(
            canonical_name=c.canonical_name,
            display_name=c.display_name,
            value=c.value,
            unit=c.unit,
            panel=c.panel,
            loinc_code=c.loinc_code,
            formula=c.formula,
            inputs=c.inputs,
            is_calculated=True,
            rule_version=c.rule_version,
        )
        for c in compute_calculated_biomarkers(report.readings)
    ]
    return ReportDetailOut(
        report_id=report.id,
        report_date=report.report_date,
        selected_observation_date=report.report_date,
        collection_date=getattr(report, "collection_date", None),
        test_date=getattr(report, "test_date", None),
        verification_date=getattr(report, "verification_date", None),
        date_source=getattr(report, "date_source", "report_date") or "report_date",
        date_confidence=float(getattr(report, "date_confidence", 0.95) or 0.95),
        requires_date_confirmation=bool(getattr(report, "requires_date_confirmation", False)),
        detected_dates=json.loads(getattr(report, "detected_dates_json", "[]") or "[]"),
        date_inferred=report.date_inferred,
        report_name=getattr(report, "report_name", "Laboratory Report") or "Laboratory Report",
        report_type=getattr(report, "report_type", "General Lab Panel") or "General Lab Panel",
        lab_name=report.lab_name,
        provider_used=report.provider_used,
        disclaimer=report.disclaimer,
        critical_alerts=critical_alerts,
        clinical_summary=clinical_summary,
        readings=readings_out,
        source_type=getattr(report, "source_type", "digital_pdf") or "digital_pdf",
        quality_score=int(getattr(report, "quality_score", 100) or 100),
        quality_issues=[QualityIssueOut(**item) for item in quality_issues_raw],
        verification_status=getattr(report, "verification_status", "verified") or "verified",
        calculated_indices=calculated,
        tags=json.loads(getattr(report, "tags", None) or "[]"),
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

    patient_id = "patient-local"
    patient_full_url = f"urn:uuid:{patient_id}"
    patient_resource: dict[str, Any] = {
        "resourceType": "Patient",
        "id": patient_id,
        "meta": {
            "profile": [
                "https://nrces.in/ndhm/fhir/r4/StructureDefinition/Patient"
            ]
        },
        "identifier": [
            {
                "system": "urn:meditrack:local-synthetic-id",
                "value": "local-single-user",
            }
        ],
        "active": True,
    }
    diag_report["subject"] = {"reference": patient_full_url, "display": "De-identified Patient"}

    prov_id = f"provenance-{report.id}"
    provenance_resource: dict[str, Any] = {
        "resourceType": "Provenance",
        "id": prov_id,
        "target": [
            {"reference": f"urn:uuid:{diag_id}"},
            *[{"reference": ref["reference"]} for ref in result_refs],
        ],
        "recorded": created_iso,
        "activity": {
            "coding": [
                {
                    "system": "http://terminology.hl7.org/CodeSystem/v3-DataOperation",
                    "code": "CREATE",
                    "display": "create",
                }
            ],
            "text": f"Deterministic evaluation (rule {RULE_VERSION}) after scrubbed extraction ({report.provider_used or 'local'})",
        },
        "agent": [
            {
                "who": {"display": "MediTrack Deterministic Clinical Engine"},
            }
        ],
    }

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
            {"fullUrl": patient_full_url, "resource": patient_resource},
            {"fullUrl": f"urn:uuid:{diag_id}", "resource": diag_report},
            *observation_entries,
            {"fullUrl": f"urn:uuid:{prov_id}", "resource": provenance_resource},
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


@app.get("/api/ai/models")
def list_ai_models() -> dict[str, list[dict]]:
    """Return selectable AI models for report extraction and automatic fallback."""
    return {"models": get_available_models()}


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


class ReportMetadataUpdateIn(BaseModel):
    selected_observation_date: str | None = None
    lab_name: str | None = None
    report_name: str | None = None
    report_type: str | None = None


@app.post("/api/reports/upload", response_model=ReportDetailOut)
async def upload_report(
    file: UploadFile = File(...),
    consent: bool = Form(...),
    duplicate_action: str = Form("allow"),
    model: str | None = Form(None),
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
            selected_model=model,
        )
    except ExtractionInputError as exc:
        raise HTTPException(status_code=exc.status_code, detail=str(exc)) from exc
    except AllProvidersFailedError:
        raise
    except ExtractionProviderError as exc:
        raise HTTPException(status_code=exc.status_code, detail=str(exc)) from exc

    report, dup = persist_processed_report(db, processed, duplicate_action=duplicate_action)
    if report is None:
        raise HTTPException(
            status_code=409,
            detail=f"Duplicate report skipped (matches existing report #{dup['report_id']} from {dup['report_date']}).",
        )
    out = _serialize_report_detail(report)
    out.duplicate_match = dup
    return out


@app.post("/api/reports/batch-upload")
async def batch_upload_reports(
    files: list[UploadFile] = File(...),
    consent: bool = Form(...),
    duplicate_action: str = Form("allow"),
    model: str | None = Form(None),
    db: Session = Depends(get_db),
):
    """Upload and process multiple reports independently with partial-success support."""
    if not consent:
        raise HTTPException(
            status_code=400,
            detail="Explicit user consent is required before uploading documents to cloud AI.",
        )

    results: list[dict] = []
    succeeded = 0
    failed = 0
    skipped = 0

    for idx, upload_file in enumerate(files):
        fname = upload_file.filename or f"report_{idx + 1}"
        try:
            file_bytes = await _read_upload_bounded(upload_file)
            processed = process_uploaded_report(
                filename=fname,
                file_bytes=file_bytes,
                consent=consent,
                selected_model=model,
            )
            report, dup = persist_processed_report(
                db,
                processed,
                duplicate_action=duplicate_action,
            )
            if report is None:
                skipped += 1
                results.append(
                    {
                        "index": idx,
                        "filename": fname,
                        "status": "duplicate_skipped",
                        "duplicate_match": dup,
                        "error": None,
                        "report": None,
                    }
                )
                continue

            succeeded += 1
            detail = _serialize_report_detail(report)
            detail.duplicate_match = dup
            results.append(
                {
                    "index": idx,
                    "filename": fname,
                    "status": "succeeded",
                    "duplicate_match": dup,
                    "error": None,
                    "report": detail.model_dump(),
                }
            )
        except Exception as exc:
            db.rollback()
            failed += 1
            err_msg = getattr(exc, "detail", None) or getattr(exc, "error", None) or str(exc)
            results.append(
                {
                    "index": idx,
                    "filename": fname,
                    "status": "failed",
                    "duplicate_match": None,
                    "error": err_msg,
                    "report": None,
                }
            )

    return {
        "total": len(files),
        "succeeded": succeeded,
        "failed": failed,
        "skipped": skipped,
        "results": results,
    }


@app.post("/api/reports/check-duplicate")
async def check_duplicate_report(
    file: UploadFile | None = File(None),
    lab_name: str | None = Form(None),
    report_date: str | None = Form(None),
    db: Session = Depends(get_db),
):
    """Check whether an uploaded file hash or lab+date matches an existing stored report."""
    import hashlib

    file_hash = None
    if file is not None:
        raw = await _read_upload_bounded(file)
        file_hash = hashlib.sha256(raw).hexdigest()
    dup = find_duplicate_report(
        db,
        file_hash=file_hash,
        lab_name=lab_name,
        report_date=report_date,
    )
    return {"is_duplicate": dup is not None, "match": dup}


@app.get("/api/reports/chronological")
def list_chronological_reports(
    sort: str = "desc",
    year: str | None = None,
    month: str | None = None,
    start_date: str | None = None,
    end_date: str | None = None,
    lab_name: str | None = None,
    report_type: str | None = None,
    biomarker: str | None = None,
    status: str | None = None,
    needs_date_confirmation: bool | None = None,
    db: Session = Depends(get_db),
):
    """Chronological health timeline & report explorer with structured filtering."""
    return get_chronological_reports(
        db,
        sort=sort,
        year=year,
        month=month,
        start_date=start_date,
        end_date=end_date,
        lab_name=lab_name,
        report_type=report_type,
        biomarker=biomarker,
        status=status,
        needs_date_confirmation=needs_date_confirmation,
    )


@app.get("/api/reports/export/csv")
def export_all_reports_csv(db: Session = Depends(get_db)):
    """Download complete chronological report summary as CSV."""
    payload = get_chronological_reports(db, sort="asc")
    csv_text = export_chronological_csv(payload["reports"])
    return Response(
        content=csv_text,
        media_type="text/csv",
        headers={"Content-Disposition": 'attachment; filename="meditrack_report_history.csv"'},
    )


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


@app.patch("/api/reports/{report_id}/metadata", response_model=ReportDetailOut)
def patch_report_metadata(
    report_id: int,
    payload: ReportMetadataUpdateIn,
    db: Session = Depends(get_db),
) -> ReportDetailOut:
    """Confirm or correct a report's observation date, lab name, report name, or category."""
    try:
        updated = update_report_metadata(
            db,
            report_id,
            selected_observation_date=payload.selected_observation_date,
            lab_name=payload.lab_name,
            report_name=payload.report_name,
            report_type=payload.report_type,
        )
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    if updated is None:
        raise HTTPException(status_code=404, detail="Report not found.")
    return _serialize_report_detail(updated)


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


class ReadingCorrectionIn(BaseModel):
    value: float
    unit: str = ""
    ref_min: float | None = None
    ref_max: float | None = None


class TimelineEventIn(BaseModel):
    event_date: str
    event_type: str = "note"
    title: str
    notes: str = ""
    report_id: int | None = None
    canonical_name: str | None = None


class ReminderIn(BaseModel):
    canonical_name: str
    due_date: str
    reason: str = ""
    suggested_by: str = "User"


class ReminderPatchIn(BaseModel):
    completed: bool


class AssistantAskIn(BaseModel):
    question: str
    consent: bool = False
    model: str | None = None


@app.patch("/api/reports/{report_id}/readings/{reading_id}", response_model=ReportDetailOut)
def correct_report_reading(
    report_id: int,
    reading_id: int,
    body: ReadingCorrectionIn,
    db: Session = Depends(get_db),
) -> ReportDetailOut:
    """Apply a user-verified correction to an extracted reading and recompute status deterministically."""
    updated = correct_reading_and_recompute(
        db,
        report_id,
        reading_id,
        value=body.value,
        unit=body.unit,
        ref_min=body.ref_min,
        ref_max=body.ref_max,
    )
    if updated is None:
        raise HTTPException(status_code=404, detail="Report or reading not found.")
    return _serialize_report_detail(updated)


@app.post("/api/reports/{report_id}/verify", response_model=ReportDetailOut)
def verify_report(report_id: int, db: Session = Depends(get_db)) -> ReportDetailOut:
    """Mark an uploaded report as human-verified."""
    report = (
        db.query(Report)
        .options(joinedload(Report.readings))
        .filter(Report.id == report_id)
        .first()
    )
    if report is None:
        raise HTTPException(status_code=404, detail="Report not found.")
    report.verification_status = "verified"
    record_audit_event(db, "report_verified", f"report_id={report_id}")
    db.commit()
    db.refresh(report)
    return _serialize_report_detail(report)


@app.get("/api/reports/{report_id}/missing")
def get_report_missing_biomarkers(report_id: int, db: Session = Depends(get_db)) -> dict[str, Any]:
    """Identify biomarkers present in prior reports that are absent from this report."""
    res = get_missing_biomarkers(db, report_id)
    if res is None:
        raise HTTPException(status_code=404, detail="Report not found.")
    return res


@app.get("/api/reports/{report_id}/csv")
def get_report_csv(report_id: int, db: Session = Depends(get_db)) -> Response:
    """Export report readings as a downloadable CSV file."""
    csv_text = export_report_csv(db, report_id)
    if csv_text is None:
        raise HTTPException(status_code=404, detail="Report not found.")
    return Response(
        content=csv_text,
        media_type="text/csv; charset=utf-8",
        headers={"Content-Disposition": f'attachment; filename="meditrack-report-{report_id}.csv"'},
    )


@app.get("/api/overview")
def get_overview(db: Session = Depends(get_db)) -> dict[str, Any]:
    """Return Personal Health Intelligence dashboard overview."""
    return get_dashboard_overview(db)


@app.get("/api/comparisons")
def get_report_comparison(
    base_id: int = Query(..., ge=1),
    target_id: int = Query(..., ge=1),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    """Deterministically compare two stored laboratory reports in canonical units."""
    comp = compare_reports(db, base_id, target_id)
    if comp is None:
        raise HTTPException(status_code=404, detail="One or both reports not found.")
    return comp


@app.get("/api/comparisons/multi")
def get_multi_report_comparison(
    report_ids: str = Query(..., min_length=1),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    """Compare 2 or more reports side by side preserving historical reference bounds."""
    parsed_ids: list[int] = []
    for tok in report_ids.split(","):
        tok = tok.strip()
        if tok.isdigit():
            parsed_ids.append(int(tok))
    comp = compare_multiple_reports(db, parsed_ids)
    if comp is None:
        raise HTTPException(status_code=400, detail="Select at least 2 valid reports to compare.")
    return comp


@app.get("/api/analytics/series")
def get_analytics_series(
    biomarkers: str = Query(..., min_length=1),
    start_date: str | None = None,
    end_date: str | None = None,
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    """Return chronological multi-biomarker time series preserving per-reading ranges."""
    names = [b.strip() for b in biomarkers.split(",") if b.strip()]
    return get_multi_biomarker_series(db, names, start_date=start_date, end_date=end_date)


@app.get("/api/biomarkers/passport")
def list_biomarker_passport(db: Session = Depends(get_db)) -> list[dict[str, Any]]:
    """Return all tracked biomarkers for the searchable Biomarker Passport."""
    return get_biomarker_passport_list(db)


@app.get("/api/biomarkers/passport/{canonical_name}")
def get_biomarker_passport(canonical_name: str, db: Session = Depends(get_db)) -> dict[str, Any]:
    """Return detailed Biomarker Passport profile, metadata, and history."""
    return get_biomarker_passport_detail(db, canonical_name)


@app.get("/api/relationships")
def list_biomarker_relationships(db: Session = Depends(get_db)) -> dict[str, Any]:
    """Return paired biomarker relationship observations across reports."""
    return get_biomarker_relationships(db)


@app.get("/api/consultations/{report_id}")
def get_consultation_summary(report_id: int, db: Session = Depends(get_db)) -> dict[str, Any]:
    """Build structured Doctor Consultation Assistant summary for a report."""
    summary = build_consultation_summary(db, report_id)
    if summary is None:
        raise HTTPException(status_code=404, detail="Report not found.")
    return summary


@app.get("/api/timeline")
def list_timeline(db: Session = Depends(get_db)) -> list[dict[str, Any]]:
    """Return chronological health history timeline."""
    rows = (
        db.query(TimelineEvent)
        .order_by(TimelineEvent.event_date.desc(), TimelineEvent.id.desc())
        .all()
    )
    return [
        {
            "id": ev.id,
            "event_date": ev.event_date,
            "event_type": ev.event_type,
            "title": ev.title,
            "notes": ev.notes,
            "report_id": ev.report_id,
            "canonical_name": ev.canonical_name,
        }
        for ev in rows
    ]


@app.post("/api/timeline")
def create_timeline_event(body: TimelineEventIn, db: Session = Depends(get_db)) -> dict[str, Any]:
    """Add a private user annotation or health event to the local timeline."""
    if not body.title.strip():
        raise HTTPException(status_code=400, detail="Timeline event title is required.")
    ev = TimelineEvent(
        event_date=body.event_date.strip()[:10],
        event_type=body.event_type.strip()[:32] or "note",
        title=body.title.strip()[:200],
        notes=body.notes.strip(),
        report_id=body.report_id,
        canonical_name=body.canonical_name,
    )
    db.add(ev)
    record_audit_event(db, "timeline_note_added", f"type={ev.event_type}")
    db.commit()
    db.refresh(ev)
    return {
        "id": ev.id,
        "event_date": ev.event_date,
        "event_type": ev.event_type,
        "title": ev.title,
        "notes": ev.notes,
        "report_id": ev.report_id,
        "canonical_name": ev.canonical_name,
    }


@app.delete("/api/timeline/{event_id}")
def delete_timeline_event(event_id: int, db: Session = Depends(get_db)) -> dict[str, Any]:
    """Delete a timeline annotation."""
    ev = db.query(TimelineEvent).filter(TimelineEvent.id == event_id).first()
    if ev is None:
        raise HTTPException(status_code=404, detail="Timeline event not found.")
    db.delete(ev)
    db.commit()
    return {"deleted": True, "id": event_id}


@app.get("/api/reminders")
def list_reminders(db: Session = Depends(get_db)) -> list[dict[str, Any]]:
    """List user-created or clinician-suggested repeat-test reminders."""
    rows = db.query(FollowUpReminder).order_by(FollowUpReminder.due_date.asc(), FollowUpReminder.id.asc()).all()
    return [
        {
            "id": rem.id,
            "canonical_name": rem.canonical_name,
            "display_name": rem.display_name,
            "due_date": rem.due_date,
            "reason": rem.reason,
            "suggested_by": rem.suggested_by,
            "completed": rem.completed,
        }
        for rem in rows
    ]


@app.post("/api/reminders")
def create_reminder(body: ReminderIn, db: Session = Depends(get_db)) -> dict[str, Any]:
    """Create a repeat-test reminder associated with a biomarker."""
    rem = FollowUpReminder(
        canonical_name=body.canonical_name.strip(),
        display_name=get_display_name(body.canonical_name.strip()),
        due_date=body.due_date.strip()[:10],
        reason=body.reason.strip(),
        suggested_by=body.suggested_by.strip()[:64] or "User",
    )
    db.add(rem)
    record_audit_event(db, "reminder_created", f"biomarker={rem.canonical_name}")
    db.commit()
    db.refresh(rem)
    return {
        "id": rem.id,
        "canonical_name": rem.canonical_name,
        "display_name": rem.display_name,
        "due_date": rem.due_date,
        "reason": rem.reason,
        "suggested_by": rem.suggested_by,
        "completed": rem.completed,
    }


@app.patch("/api/reminders/{reminder_id}")
def update_reminder(
    reminder_id: int,
    body: ReminderPatchIn,
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    """Mark a repeat-test reminder completed or pending."""
    from datetime import datetime, timezone

    rem = db.query(FollowUpReminder).filter(FollowUpReminder.id == reminder_id).first()
    if rem is None:
        raise HTTPException(status_code=404, detail="Reminder not found.")
    rem.completed = body.completed
    rem.completed_at = datetime.now(timezone.utc) if body.completed else None
    db.commit()
    db.refresh(rem)
    return {
        "id": rem.id,
        "canonical_name": rem.canonical_name,
        "display_name": rem.display_name,
        "due_date": rem.due_date,
        "reason": rem.reason,
        "suggested_by": rem.suggested_by,
        "completed": rem.completed,
    }


@app.delete("/api/reminders/{reminder_id}")
def delete_reminder(reminder_id: int, db: Session = Depends(get_db)) -> dict[str, Any]:
    """Delete a repeat-test reminder."""
    rem = db.query(FollowUpReminder).filter(FollowUpReminder.id == reminder_id).first()
    if rem is None:
        raise HTTPException(status_code=404, detail="Reminder not found.")
    db.delete(rem)
    db.commit()
    return {"deleted": True, "id": reminder_id}


@app.get("/api/search")
def global_search(q: str = Query("", min_length=0), db: Session = Depends(get_db)) -> dict[str, Any]:
    """Global deterministic search across biomarkers, reports, labs, panels, notes, and reminders."""
    return search_health_data(db, q)


@app.post("/api/assistant/ask")
def ask_assistant(body: AssistantAskIn, db: Session = Depends(get_db)) -> dict[str, Any]:
    """Answer questions over local health records (cloud synthesis requires explicit consent)."""
    if not body.question.strip():
        raise HTTPException(status_code=400, detail="Question cannot be empty.")
    return answer_health_question(
        db,
        body.question.strip(),
        consent=body.consent,
        selected_model=body.model,
    )


@app.get("/api/privacy/status")
def privacy_status(db: Session = Depends(get_db)) -> dict[str, Any]:
    """Return local storage counts, PII protections, AI provider status, and recent audit events."""
    return get_privacy_status(db)


@app.get("/api/exports/backup")
def export_backup(db: Session = Depends(get_db)) -> dict[str, Any]:
    """Export all local reports, timeline events, and reminders as portable JSON."""
    return export_all_data_json(db)


@app.delete("/api/privacy/clear")
def clear_privacy_data(confirm: bool = Query(False), db: Session = Depends(get_db)) -> dict[str, int]:
    """Clear all locally stored health data (requires explicit confirm=true)."""
    if not confirm:
        raise HTTPException(
            status_code=400,
            detail="Explicit confirmation (confirm=true) is required to delete all local data.",
        )
    return clear_all_local_data(db)


class ReportTagsIn(BaseModel):
    tags: list[str]


@app.get("/api/quality")
def data_quality_summary(db: Session = Depends(get_db)) -> dict[str, Any]:
    """Return Health Data Quality Center & Extraction Confidence metrics."""
    return get_data_quality_summary(db)


@app.get("/api/organs")
def organ_explorer(db: Session = Depends(get_db)) -> dict[str, Any]:
    """Return 8 organ-system biomarker groups with latest readings."""
    return get_organ_explorer(db)


@app.get("/api/biomarkers/favorites")
def get_favorites(db: Session = Depends(get_db)) -> list[str]:
    """List bookmarked canonical biomarker names."""
    return list_favorite_biomarkers(db)


@app.post("/api/biomarkers/favorites/{canonical_name}")
def toggle_favorite(canonical_name: str, db: Session = Depends(get_db)) -> dict[str, Any]:
    """Toggle bookmark state for a biomarker."""
    return toggle_favorite_biomarker(db, canonical_name)


@app.patch("/api/reports/{report_id}/tags", response_model=ReportDetailOut)
def patch_report_tags(
    report_id: int,
    body: ReportTagsIn,
    db: Session = Depends(get_db),
) -> ReportDetailOut:
    """Update user-defined tags on a stored report."""
    updated = update_report_tags(db, report_id, body.tags)
    if updated is None:
        raise HTTPException(status_code=404, detail="Report not found.")
    return _serialize_report_detail(updated)


@app.post("/api/privacy/restore")
def restore_backup(payload: dict[str, Any], db: Session = Depends(get_db)) -> dict[str, int]:
    """Restore reports, timeline events, and reminders from a MediTrack JSON backup."""
    return restore_backup_json(db, payload)
