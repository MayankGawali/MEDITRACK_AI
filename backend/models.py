from __future__ import annotations

from datetime import datetime, timezone

from sqlalchemy import Boolean, Column, DateTime, Float, ForeignKey, Index, Integer, String, Text
from sqlalchemy.orm import relationship

from database import Base


class Report(Base):
    """Persisted laboratory report metadata, quality metrics, and alert summary."""

    __tablename__ = "reports"

    id = Column(Integer, primary_key=True, index=True)
    stored_filename = Column(String, nullable=False)
    report_name = Column(String, nullable=False, default="Laboratory Report")
    report_type = Column(String(120), nullable=False, default="General Lab Panel")
    report_date = Column(String(10), nullable=False, index=True)
    collection_date = Column(String(10), nullable=True)
    test_date = Column(String(10), nullable=True)
    verification_date = Column(String(10), nullable=True)
    date_source = Column(String(32), nullable=False, default="report_date")
    date_confidence = Column(Float, nullable=False, default=0.95)
    requires_date_confirmation = Column(Boolean, nullable=False, default=False)
    detected_dates_json = Column(Text, nullable=False, default="[]")
    date_inferred = Column(Boolean, nullable=False, default=False)
    lab_name = Column(String, nullable=False, default="Unknown Lab")
    file_hash = Column(String(64), nullable=True, index=True)
    report_fingerprint = Column(String(64), nullable=True, index=True)
    disclaimer = Column(Text, nullable=False)
    critical_alerts = Column(Text, nullable=False, default="[]")
    clinical_summary = Column(Text, nullable=False, default="[]")
    provider_used = Column(String(32), nullable=True)
    source_type = Column(String(32), nullable=False, default="digital_pdf")
    quality_score = Column(Integer, nullable=False, default=100)
    quality_issues = Column(Text, nullable=False, default="[]")
    verification_status = Column(String(32), nullable=False, default="verified")
    tags = Column(Text, nullable=False, default="[]")
    created_at = Column(
        DateTime(timezone=True),
        nullable=False,
        default=lambda: datetime.now(timezone.utc),
    )

    readings = relationship(
        "BiomarkerReading",
        back_populates="report",
        cascade="all, delete-orphan",
        order_by="BiomarkerReading.id",
    )


class BiomarkerReading(Base):
    """Individual normalized biomarker measurement with per-reading reference bounds and provenance."""

    __tablename__ = "biomarker_readings"
    __table_args__ = (
        Index("ix_biomarker_report_canonical", "report_id", "canonical_name"),
    )

    id = Column(Integer, primary_key=True, index=True)
    report_id = Column(
        Integer,
        ForeignKey("reports.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    canonical_name = Column(String, nullable=False, index=True)
    display_name = Column(String, nullable=False)
    raw_name = Column(String, nullable=False)
    value = Column(Float, nullable=False)
    unit = Column(String, nullable=False, default="")
    ref_min = Column(Float, nullable=True)
    ref_max = Column(Float, nullable=True)
    status = Column(String(16), nullable=False, index=True)
    explanation = Column(Text, nullable=True)
    doctor_questions = Column(Text, nullable=False, default="[]")
    extraction_confidence = Column(Float, nullable=False, default=0.95)
    original_value = Column(Float, nullable=True)
    original_unit = Column(String, nullable=True)
    is_user_corrected = Column(Boolean, nullable=False, default=False)
    rule_version = Column(String(32), nullable=False, default="2026.12.0")

    report = relationship("Report", back_populates="readings")


class TimelineEvent(Base):
    """Chronological health history annotations (doctor visits, repeat tests, lifestyle notes)."""

    __tablename__ = "timeline_events"

    id = Column(Integer, primary_key=True, index=True)
    event_date = Column(String(10), nullable=False, index=True)
    event_type = Column(String(32), nullable=False, default="note")
    title = Column(String(200), nullable=False)
    notes = Column(Text, nullable=False, default="")
    report_id = Column(
        Integer,
        ForeignKey("reports.id", ondelete="SET NULL"),
        nullable=True,
    )
    canonical_name = Column(String, nullable=True)
    created_at = Column(
        DateTime(timezone=True),
        nullable=False,
        default=lambda: datetime.now(timezone.utc),
    )


class FollowUpReminder(Base):
    """User-entered or doctor-suggested repeat-test reminders."""

    __tablename__ = "follow_up_reminders"

    id = Column(Integer, primary_key=True, index=True)
    canonical_name = Column(String, nullable=False, index=True)
    display_name = Column(String, nullable=False)
    due_date = Column(String(10), nullable=False, index=True)
    reason = Column(Text, nullable=False, default="")
    suggested_by = Column(String(64), nullable=False, default="User")
    completed = Column(Boolean, nullable=False, default=False)
    completed_at = Column(DateTime(timezone=True), nullable=True)
    created_at = Column(
        DateTime(timezone=True),
        nullable=False,
        default=lambda: datetime.now(timezone.utc),
    )


class AuditEvent(Base):
    """Privacy-safe local audit trail (never stores PHI, API keys, or raw report text)."""

    __tablename__ = "audit_events"

    id = Column(Integer, primary_key=True, index=True)
    event_type = Column(String(64), nullable=False, index=True)
    detail = Column(String(256), nullable=False, default="")
    created_at = Column(
        DateTime(timezone=True),
        nullable=False,
        default=lambda: datetime.now(timezone.utc),
    )


class FavoriteBiomarker(Base):
    """Bookmarked biomarkers for quick access in Biomarker Passport and Overview."""

    __tablename__ = "favorite_biomarkers"

    id = Column(Integer, primary_key=True, index=True)
    canonical_name = Column(String, nullable=False, unique=True, index=True)
    created_at = Column(
        DateTime(timezone=True),
        nullable=False,
        default=lambda: datetime.now(timezone.utc),
    )
