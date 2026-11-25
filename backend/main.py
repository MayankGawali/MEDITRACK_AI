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
from clinical_engine import FLAGGED_STATUSES, get_canonical_unit, get_display_name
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
        readings=readings_out,
    )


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
