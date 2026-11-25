"use client";

import { useMemo, useState } from "react";
import { fetchReportFhirBundle } from "@/lib/api";
import {
  FLAGGED_STATUS_SET,
  ORGAN_PANELS,
  TREND_BIOMARKERS,
  type Reading,
  type ReportDetail,
  type ReportSummary,
} from "@/lib/types";
import {
  StatusBadge,
  formatNumericValue,
  formatReferenceRange,
} from "./StatusBadge";

const PROVIDER_LABELS: Record<string, string> = {
  groq: "Groq",
  gemini: "Gemini",
  openrouter: "OpenRouter",
  mock: "Offline Mock",
};

const TREND_SUPPORTED_SET = new Set(
  TREND_BIOMARKERS.map((item) => item.canonical_name)
);

const STATUS_SORT_ORDER: Record<string, number> = {
  CRITICAL: 0,
  HIGH: 1,
  LOW: 2,
  BORDERLINE: 3,
  NORMAL: 4,
  UNKNOWN: 5,
};

type FlaggedViewMode = "panel" | "severity";

function getReadingPanel(reading: Reading): string {
  return reading.panel || "Other / Ratios";
}

function FlaggedReadingCard({
  reading,
  onOpenTrend,
}: {
  reading: Reading;
  onOpenTrend: (canonicalName: string) => void;
}) {
  return (
    <article
      className={`print-break-inside-avoid rounded-2xl border bg-white p-5 shadow-sm ${
        reading.status === "CRITICAL"
          ? "border-red-300 ring-1 ring-red-200"
          : "border-slate-200"
      }`}
    >
      <div className="flex items-start justify-between gap-3">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h5 className="text-base font-semibold text-slate-900">
              {reading.display_name}
            </h5>
            {reading.loinc_code && (
              <span className="rounded-md bg-slate-100 px-1.5 py-0.5 font-mono text-[10px] text-slate-500">
                LOINC {reading.loinc_code}
              </span>
            )}
          </div>
          {reading.raw_name !== reading.display_name && (
            <p className="text-xs text-slate-500">
              Reported as: {reading.raw_name}
            </p>
          )}
        </div>
        <StatusBadge status={reading.status} />
      </div>

      <div className="mt-4 flex flex-wrap items-baseline justify-between gap-2 border-y border-slate-100 py-3">
        <div>
          <span className="font-mono text-2xl font-bold text-slate-900 tabular-nums">
            {formatNumericValue(reading.value)}
          </span>{" "}
          <span className="text-sm font-medium text-slate-600">
            {reading.unit}
          </span>
        </div>
        <div className="text-right text-xs text-slate-600">
          <span className="block uppercase tracking-wide text-slate-400">
            Reference Range
          </span>
          <span className="font-mono font-medium text-slate-700 tabular-nums">
            {formatReferenceRange(
              reading.ref_min,
              reading.ref_max,
              reading.unit
            )}
          </span>
        </div>
      </div>

      {reading.explanation && (
        <p className="mt-3 text-sm leading-relaxed text-slate-700">
          {reading.explanation}
        </p>
      )}

      {reading.doctor_questions.length > 0 && (
        <div className="mt-4 rounded-xl bg-slate-50 p-3.5">
          <p className="text-xs font-semibold uppercase tracking-wider text-slate-600">
            Questions for Your Doctor
          </p>
          <ul className="mt-2 list-disc space-y-1.5 pl-4 text-sm text-slate-700">
            {reading.doctor_questions.map((question, qIdx) => (
              <li key={qIdx}>{question}</li>
            ))}
          </ul>
        </div>
      )}

      {TREND_SUPPORTED_SET.has(reading.canonical_name) && (
        <div className="no-print mt-4 flex justify-end">
          <button
            type="button"
            onClick={() => onOpenTrend(reading.canonical_name)}
            className="text-xs font-semibold text-teal-700 hover:text-teal-800 hover:underline"
          >
            View Longitudinal Trend →
          </button>
        </div>
      )}
    </article>
  );
}

interface ReportBreakdownTabProps {
  reports: ReportSummary[];
  activeReport: ReportDetail | null;
  isLoading: boolean;
  isDeleting: boolean;
  errorMessage: string | null;
  justUploadedReportId: number | null;
  onDismissUploadBanner: () => void;
  onRetryLoad: () => void;
  onSelectReport: (reportId: number) => void;
  onDeleteReport: (reportId: number) => void;
  onNavigateToUpload: () => void;
  onOpenTrend: (canonicalName: string) => void;
}

export function ReportBreakdownTab({
  reports,
  activeReport,
  isLoading,
  isDeleting,
  errorMessage,
  justUploadedReportId,
  onDismissUploadBanner,
  onRetryLoad,
  onSelectReport,
  onDeleteReport,
  onNavigateToUpload,
  onOpenTrend,
}: ReportBreakdownTabProps) {
  const [confirmDeleteId, setConfirmDeleteId] = useState<number | null>(null);
  const [flaggedViewMode, setFlaggedViewMode] = useState<FlaggedViewMode>("panel");
  const [searchQuery, setSearchQuery] = useState("");
  const [isExportingFhir, setIsExportingFhir] = useState(false);
  const [exportError, setExportError] = useState<string | null>(null);

  const { flaggedReadings, routineReadings, groupedFlagged } = useMemo(() => {
    const flagged: Reading[] = [];
    const routine: Reading[] = [];
    const byPanel = new Map<string, Reading[]>();

    if (activeReport) {
      const sorted = [...activeReport.readings].sort(
        (a, b) =>
          (STATUS_SORT_ORDER[a.status] ?? 99) -
          (STATUS_SORT_ORDER[b.status] ?? 99)
      );
      for (const reading of sorted) {
        if (FLAGGED_STATUS_SET.has(reading.status)) {
          flagged.push(reading);
          const panelName = getReadingPanel(reading);
          const bucket = byPanel.get(panelName) ?? [];
          bucket.push(reading);
          byPanel.set(panelName, bucket);
        } else {
          routine.push(reading);
        }
      }
    }

    const orderedPanels: Array<{ panel: string; items: Reading[] }> = [];
    for (const panel of ORGAN_PANELS) {
      const items = byPanel.get(panel);
      if (items && items.length > 0) {
        orderedPanels.push({ panel, items });
        byPanel.delete(panel);
      }
    }
    for (const [panel, items] of byPanel.entries()) {
      orderedPanels.push({ panel, items });
    }

    return {
      flaggedReadings: flagged,
      routineReadings: routine,
      groupedFlagged: orderedPanels,
    };
  }, [activeReport]);

  const filteredRoutineReadings = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return routineReadings;
    return routineReadings.filter((r) => {
      const panel = getReadingPanel(r).toLowerCase();
      return (
        r.display_name.toLowerCase().includes(q) ||
        r.raw_name.toLowerCase().includes(q) ||
        r.canonical_name.toLowerCase().includes(q) ||
        r.status.toLowerCase().includes(q) ||
        panel.includes(q) ||
        (r.loinc_code?.toLowerCase().includes(q) ?? false)
      );
    });
  }, [routineReadings, searchQuery]);

  async function handleExportFhir() {
    if (!activeReport) return;
    setIsExportingFhir(true);
    setExportError(null);
    try {
      const bundle = await fetchReportFhirBundle(activeReport.report_id);
      const jsonBlob = new Blob([JSON.stringify(bundle, null, 2)], {
        type: "application/fhir+json",
      });
      const url = URL.createObjectURL(jsonBlob);
      const anchor = document.createElement("a");
      anchor.href = url;
      anchor.download = `meditrack_fhir_${activeReport.report_date}.json`;
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (error) {
      setExportError(
        error instanceof Error ? error.message : "Failed to export FHIR R4 bundle."
      );
    } finally {
      setIsExportingFhir(false);
    }
  }

  function handlePrintDoctorBrief() {
    if (typeof window !== "undefined") {
      window.print();
    }
  }

  if (reports.length === 0 && !activeReport && !isLoading) {
    return (
      <section className="mx-auto max-w-2xl space-y-4">
        {errorMessage && (
          <div
            role="alert"
            className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800"
          >
            <span>{errorMessage}</span>
            <button
              type="button"
              onClick={onRetryLoad}
              className="rounded-lg border border-red-300 bg-white px-3 py-1 text-xs font-semibold text-red-800 hover:bg-red-100"
            >
              Retry Connection
            </button>
          </div>
        )}
        <div className="rounded-2xl border border-slate-200 bg-white p-8 text-center shadow-sm">
          <div className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-full bg-teal-50 text-teal-700">
            <svg
              className="h-6 w-6"
              fill="none"
              viewBox="0 0 24 24"
              strokeWidth={1.8}
              stroke="currentColor"
              aria-hidden="true"
            >
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                d="M19.5 14.25v-2.625a3.375 3.375 0 0 0-3.375-3.375h-1.5A1.125 1.125 0 0 1 13.5 7.125v-1.5a3.375 3.375 0 0 0-3.375-3.375H8.25m0 12.75h7.5m-7.5 3H12M10.5 2.25H5.625c-.621 0-1.125.504-1.125 1.125v17.25c0 .621.504 1.125 1.125 1.125h12.75c.621 0 1.125-.504 1.125-1.125V11.25a9 9 0 0 0-9-9Z"
              />
            </svg>
          </div>
          <h2 className="text-lg font-semibold text-slate-900">
            No Lab Reports Analyzed Yet
          </h2>
          <p className="mt-2 text-sm text-slate-600">
            Upload a synthetic or personal laboratory report PDF or image to view
            normalized biomarker readings, range evaluations, and questions for
            your clinician.
          </p>
          <button
            type="button"
            onClick={onNavigateToUpload}
            className="mt-5 inline-flex items-center rounded-xl bg-teal-700 px-4 py-2 text-sm font-semibold text-white hover:bg-teal-800"
          >
            Go to Upload Report
          </button>
        </div>
      </section>
    );
  }

  const isConfirmingCurrent =
    activeReport !== null && confirmDeleteId === activeReport.report_id;

  return (
    <section aria-labelledby="breakdown-heading" className="space-y-6">
      <div className="no-print flex flex-col justify-between gap-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm lg:flex-row lg:items-center">
        <div>
          <h2
            id="breakdown-heading"
            className="text-lg font-semibold text-slate-900"
          >
            Report Breakdown
          </h2>
          <p className="text-xs text-slate-500">
            Select a stored report to inspect deterministic status flags,
            organ panels, and reference intervals.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <label
            htmlFor="report-selector"
            className="text-xs font-medium uppercase tracking-wider text-slate-500"
          >
            Report
          </label>
          <select
            id="report-selector"
            value={activeReport?.report_id ?? ""}
            onChange={(e) => {
              setConfirmDeleteId(null);
              setExportError(null);
              const id = Number(e.target.value);
              if (!Number.isNaN(id)) onSelectReport(id);
            }}
            disabled={isLoading || isDeleting || reports.length === 0}
            className="w-full min-w-0 max-w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 shadow-xs focus:border-teal-600 focus:outline-none focus:ring-2 focus:ring-teal-600/20 sm:w-auto sm:max-w-sm"
          >
            {reports.map((item) => (
              <option key={item.report_id} value={item.report_id}>
                {item.report_date} — {item.lab_name} ({item.flagged_count}{" "}
                flagged)
              </option>
            ))}
          </select>

          {activeReport && (
            <>
              <button
                type="button"
                onClick={handlePrintDoctorBrief}
                disabled={isLoading}
                className="rounded-xl border border-teal-200 bg-teal-50 px-3 py-2 text-xs font-semibold text-teal-800 transition hover:bg-teal-100 disabled:opacity-50"
              >
                Print / Save Doctor Brief
              </button>
              <button
                type="button"
                onClick={() => void handleExportFhir()}
                disabled={isLoading || isExportingFhir}
                className="rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 transition hover:border-teal-300 hover:bg-teal-50 hover:text-teal-800 disabled:opacity-50"
              >
                {isExportingFhir ? "Exporting..." : "Export FHIR R4"}
              </button>
            </>
          )}

          {activeReport && !isConfirmingCurrent && (
            <button
              type="button"
              onClick={() => setConfirmDeleteId(activeReport.report_id)}
              disabled={isLoading || isDeleting}
              className="rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-700 transition hover:border-rose-300 hover:bg-rose-50 hover:text-rose-800 disabled:opacity-50"
            >
              Delete Report
            </button>
          )}

          {activeReport && isConfirmingCurrent && (
            <div className="inline-flex items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  setConfirmDeleteId(null);
                  onDeleteReport(activeReport.report_id);
                }}
                disabled={isDeleting}
                className="rounded-xl bg-rose-600 px-3 py-2 text-xs font-semibold text-white hover:bg-rose-700 disabled:opacity-50"
              >
                {isDeleting ? "Deleting..." : "Confirm Delete"}
              </button>
              <button
                type="button"
                onClick={() => setConfirmDeleteId(null)}
                disabled={isDeleting}
                className="rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50"
              >
                Cancel
              </button>
            </div>
          )}
        </div>
      </div>

      {activeReport && justUploadedReportId === activeReport.report_id && (
        <div
          role="status"
          className="no-print flex items-center justify-between gap-3 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-sm text-emerald-900"
        >
          <span>
            Report #{activeReport.report_id} extracted, evaluated deterministically,
            and saved locally.
          </span>
          <button
            type="button"
            onClick={onDismissUploadBanner}
            className="text-xs font-semibold text-emerald-800 hover:underline"
          >
            Dismiss
          </button>
        </div>
      )}

      {(errorMessage || exportError) && (
        <div
          role="alert"
          className="no-print rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800"
        >
          {errorMessage || exportError}
        </div>
      )}

      {isLoading && (
        <div className="rounded-2xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-600 shadow-sm">
          Loading report breakdown...
        </div>
      )}

      {!isLoading && activeReport && (
        <>
          <div className="hidden border-b border-slate-300 pb-3 print:block">
            <p className="text-xs font-bold uppercase tracking-widest text-teal-800">
              MediTrack Clinical Doctor Brief
            </p>
            <p className="text-xs text-slate-600">
              De-identified patient consultation summary — computed deterministically from printed lab ranges.
            </p>
          </div>

          <div className="print-break-inside-avoid rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
            <div className="flex flex-wrap items-start justify-between gap-4">
              <div>
                <p className="text-xs font-semibold uppercase tracking-wider text-teal-700">
                  Laboratory Report #{activeReport.report_id}
                </p>
                <h3 className="mt-1 text-2xl font-semibold text-slate-900">
                  {activeReport.lab_name}
                </h3>
                <div className="mt-2 flex flex-wrap items-center gap-2.5">
                  <span className="font-mono text-sm text-slate-700 tabular-nums">
                    Report Date: {activeReport.report_date}
                  </span>
                  {activeReport.date_inferred && (
                    <span className="inline-flex items-center rounded-full border border-amber-300 bg-amber-50 px-2.5 py-0.5 text-xs font-medium text-amber-900">
                      Inferred Date
                    </span>
                  )}
                  {activeReport.provider_used && (
                    <span className="no-print inline-flex items-center rounded-full border border-teal-200 bg-teal-50 px-2.5 py-0.5 text-xs font-medium text-teal-800">
                      Analyzed via{" "}
                      {PROVIDER_LABELS[activeReport.provider_used] ??
                        activeReport.provider_used}
                    </span>
                  )}
                </div>
              </div>

              <div className="flex flex-wrap gap-3 text-sm">
                <div className="rounded-xl border border-slate-200 bg-slate-50 px-4 py-2 text-center">
                  <p className="text-xs text-slate-500">Total Biomarkers</p>
                  <p className="font-mono text-lg font-semibold text-slate-900 tabular-nums">
                    {activeReport.readings.length}
                  </p>
                </div>
                <div className="rounded-xl border border-amber-200 bg-amber-50/70 px-4 py-2 text-center">
                  <p className="text-xs text-amber-800">Flagged</p>
                  <p className="font-mono text-lg font-semibold text-amber-900 tabular-nums">
                    {flaggedReadings.length}
                  </p>
                </div>
                <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-2 text-center">
                  <p className="text-xs text-red-700">Critical</p>
                  <p className="font-mono text-lg font-semibold text-red-800 tabular-nums">
                    {activeReport.critical_alerts.length}
                  </p>
                </div>
              </div>
            </div>
          </div>

          {activeReport.critical_alerts.length > 0 && (
            <div
              role="alert"
              className="print-break-inside-avoid rounded-2xl border-2 border-red-600 bg-red-50 p-5 text-red-950 shadow-sm"
            >
              <div className="flex items-start gap-3">
                <span className="mt-0.5 inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-red-600 text-xs font-bold text-white">
                  !
                </span>
                <div>
                  <h4 className="text-base font-bold text-red-900">
                    Critical Biomarker Alert — Prompt Medical Evaluation Advised
                  </h4>
                  <p className="mt-1 text-sm text-red-800">
                    One or more readings crossed critical safety thresholds.
                    Please contact a qualified physician or urgent medical
                    service promptly to review these values.
                  </p>
                  <ul className="mt-2 list-disc space-y-1 pl-5 font-mono text-sm font-semibold text-red-900">
                    {activeReport.critical_alerts.map((alertText, idx) => (
                      <li key={idx}>{alertText}</li>
                    ))}
                  </ul>
                </div>
              </div>
            </div>
          )}

          <div
            role="note"
            className="rounded-xl border border-sky-200 bg-sky-50/80 px-4 py-3 text-sm text-sky-950"
          >
            <strong className="font-semibold">Educational Disclaimer:</strong>{" "}
            {activeReport.disclaimer}
          </div>

          {activeReport.clinical_summary &&
            activeReport.clinical_summary.length > 0 && (
              <section
                aria-label="Cross-Marker Pattern Summary"
                className="print-break-inside-avoid rounded-2xl border border-teal-200 bg-linear-to-br from-teal-50/70 to-white p-5 shadow-sm"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h4 className="text-sm font-bold uppercase tracking-wider text-teal-900">
                    Cross-Marker Pattern Summary
                  </h4>
                  <span className="rounded-full border border-teal-200 bg-white px-2.5 py-0.5 text-[11px] font-medium text-teal-800">
                    Educational Panel Synthesis
                  </span>
                </div>
                <ul className="mt-3 list-disc space-y-2 pl-5 text-sm leading-relaxed text-slate-800">
                  {activeReport.clinical_summary.map((bullet, idx) => (
                    <li key={idx}>{bullet}</li>
                  ))}
                </ul>
              </section>
            )}

          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h4 className="text-base font-semibold text-slate-900">
                Flagged Readings ({flaggedReadings.length})
              </h4>

              {flaggedReadings.length > 0 && (
                <div
                  role="group"
                  aria-label="Flagged grouping mode"
                  className="no-print inline-flex rounded-xl border border-slate-200 bg-slate-100 p-1 text-xs"
                >
                  <button
                    type="button"
                    onClick={() => setFlaggedViewMode("panel")}
                    aria-pressed={flaggedViewMode === "panel"}
                    className={`rounded-lg px-3 py-1 font-medium transition ${
                      flaggedViewMode === "panel"
                        ? "bg-white text-teal-800 shadow-xs"
                        : "text-slate-600 hover:text-slate-900"
                    }`}
                  >
                    Grouped by Organ Panel
                  </button>
                  <button
                    type="button"
                    onClick={() => setFlaggedViewMode("severity")}
                    aria-pressed={flaggedViewMode === "severity"}
                    className={`rounded-lg px-3 py-1 font-medium transition ${
                      flaggedViewMode === "severity"
                        ? "bg-white text-teal-800 shadow-xs"
                        : "text-slate-600 hover:text-slate-900"
                    }`}
                  >
                    By Severity
                  </button>
                </div>
              )}
            </div>

            {flaggedReadings.length === 0 ? (
              <div className="rounded-xl border border-emerald-200 bg-emerald-50/70 p-4 text-sm text-emerald-900">
                No readings in this report triggered CRITICAL, HIGH, LOW, or
                BORDERLINE flags.
              </div>
            ) : flaggedViewMode === "panel" ? (
              <div className="space-y-6">
                {groupedFlagged.map(({ panel, items }) => (
                  <div key={panel} className="space-y-3">
                    <div className="flex items-center gap-2 border-b border-slate-200 pb-1.5">
                      <h5 className="text-xs font-bold uppercase tracking-wider text-teal-800">
                        {panel}
                      </h5>
                      <span className="rounded-full bg-slate-100 px-2 py-0.5 font-mono text-[11px] font-semibold text-slate-700">
                        {items.length}
                      </span>
                    </div>
                    <div className="grid gap-4 md:grid-cols-2">
                      {items.map((reading, idx) => (
                        <FlaggedReadingCard
                          key={`${reading.canonical_name}-${idx}`}
                          reading={reading}
                          onOpenTrend={onOpenTrend}
                        />
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <div className="grid gap-4 md:grid-cols-2">
                {flaggedReadings.map((reading, idx) => (
                  <FlaggedReadingCard
                    key={`${reading.canonical_name}-${idx}`}
                    reading={reading}
                    onOpenTrend={onOpenTrend}
                  />
                ))}
              </div>
            )}
          </div>

          <div className="space-y-3">
            <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
              <h4 className="text-base font-semibold text-slate-900">
                Normal &amp; Unclassified Readings ({routineReadings.length})
              </h4>

              {routineReadings.length > 0 && (
                <div className="no-print relative sm:w-72">
                  <input
                    id="biomarker-search-input"
                    type="search"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="Filter by biomarker, panel, LOINC..."
                    aria-label="Filter biomarker table"
                    className="w-full rounded-xl border border-slate-300 bg-white px-3 py-1.5 text-xs text-slate-900 shadow-xs placeholder:text-slate-400 focus:border-teal-600 focus:outline-none focus:ring-2 focus:ring-teal-600/20"
                  />
                </div>
              )}
            </div>

            {routineReadings.length === 0 ? (
              <div className="rounded-xl border border-slate-200 bg-white p-4 text-sm text-slate-600">
                No NORMAL or UNKNOWN readings in this report.
              </div>
            ) : filteredRoutineReadings.length === 0 ? (
              <div className="rounded-xl border border-slate-200 bg-white p-4 text-sm text-slate-600">
                No readings match &ldquo;{searchQuery}&rdquo;.
              </div>
            ) : (
              <div className="overflow-x-auto rounded-2xl border border-slate-200 bg-white shadow-sm">
                <table className="min-w-full divide-y divide-slate-200 text-left text-sm">
                  <thead className="bg-slate-50 text-xs font-semibold uppercase tracking-wider text-slate-600">
                    <tr>
                      <th scope="col" className="px-4 py-3">
                        Biomarker
                      </th>
                      <th scope="col" className="px-4 py-3">
                        Organ Panel
                      </th>
                      <th scope="col" className="px-4 py-3">
                        Measured Value
                      </th>
                      <th scope="col" className="px-4 py-3">
                        Reference Range
                      </th>
                      <th scope="col" className="px-4 py-3">
                        Status
                      </th>
                      <th scope="col" className="no-print px-4 py-3 text-right">
                        Trend
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {filteredRoutineReadings.map((reading, idx) => (
                      <tr
                        key={`${reading.canonical_name}-${idx}`}
                        className="hover:bg-slate-50/70"
                      >
                        <td className="px-4 py-3">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="font-medium text-slate-900">
                              {reading.display_name}
                            </span>
                            {reading.loinc_code && (
                              <span className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[10px] text-slate-500">
                                {reading.loinc_code}
                              </span>
                            )}
                          </div>
                          {reading.raw_name !== reading.display_name && (
                            <div className="text-xs text-slate-500">
                              Raw: {reading.raw_name}
                            </div>
                          )}
                        </td>
                        <td className="px-4 py-3 text-xs text-slate-600">
                          {getReadingPanel(reading)}
                        </td>
                        <td className="px-4 py-3 font-mono text-slate-900 tabular-nums">
                          {formatNumericValue(reading.value)} {reading.unit}
                        </td>
                        <td className="px-4 py-3 font-mono text-slate-600 tabular-nums">
                          {formatReferenceRange(
                            reading.ref_min,
                            reading.ref_max,
                            reading.unit
                          )}
                        </td>
                        <td className="px-4 py-3">
                          <StatusBadge status={reading.status} />
                        </td>
                        <td className="no-print px-4 py-3 text-right">
                          {TREND_SUPPORTED_SET.has(reading.canonical_name) ? (
                            <button
                              type="button"
                              onClick={() => onOpenTrend(reading.canonical_name)}
                              className="text-xs font-semibold text-teal-700 hover:underline"
                            >
                              Trend
                            </button>
                          ) : (
                            <span className="text-xs text-slate-400">—</span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </>
      )}
    </section>
  );
}
