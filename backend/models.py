from __future__ import annotations

from datetime import datetime, timezone

from sqlalchemy import Boolean, Column, DateTime, Float, ForeignKey, Integer, String, Text
from sqlalchemy.orm import relationship

from database import Base


class Report(Base):
    """Persisted laboratory report metadata and alert summary."""

    __tablename__ = "reports"

    id = Column(Integer, primary_key=True, index=True)
    stored_filename = Column(String, nullable=False)
    report_date = Column(String(10), nullable=False, index=True)
    date_inferred = Column(Boolean, nullable=False, default=False)
    lab_name = Column(String, nullable=False, default="Unknown Lab")
    disclaimer = Column(Text, nullable=False)
    critical_alerts = Column(Text, nullable=False, default="[]")
    clinical_summary = Column(Text, nullable=False, default="[]")
    provider_used = Column(String(32), nullable=True)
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
    """Individual normalized biomarker measurement with per-reading reference bounds."""

    __tablename__ = "biomarker_readings"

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
    status = Column(String(16), nullable=False)
    explanation = Column(Text, nullable=True)
    doctor_questions = Column(Text, nullable=False, default="[]")

    report = relationship("Report", back_populates="readings")
