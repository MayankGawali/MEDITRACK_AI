"use client";

import { Fragment, useMemo, useState } from "react";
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

type ViewMode = "severity" | "panel";
type StatusFilter = "all" | "attention" | "normal";

function getReadingPanel(reading: Reading): string {
  return reading.panel || "Other / Ratios";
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

function BiomarkerTableRows({
  readings,
  onOpenTrend,
}: {
  readings: Reading[];
  onOpenTrend: (canonicalName: string) => void;
}) {
  return (
    <>
      {readings.map((reading, idx) => {
        const isFlagged = FLAGGED_STATUS_SET.has(reading.status);
        const hasClinicalNotes =
          isFlagged &&
          (Boolean(reading.explanation) || reading.doctor_questions.length > 0);
        const isCritical = reading.status === "CRITICAL";

        return (
          <Fragment key={`${reading.canonical_name}-${idx}`}>
            <tr
              className={`transition-colors hover:bg-[#FAFAFA] ${
                hasClinicalNotes ? "" : "border-b border-[#F3F4F6]"
              } ${isCritical ? "border-l-2 border-l-[#DC2626]" : ""}`}
            >
              <td className="px-4 py-3.5 align-top">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-medium text-[#111111]">
                    {reading.display_name}
                  </span>
                  {reading.loinc_code && (
                    <span className="font-mono text-[11px] text-[#6B7280]">
                      {reading.loinc_code}
                    </span>
                  )}
                </div>
                {reading.raw_name !== reading.display_name && (
                  <p className="mt-0.5 text-xs text-[#6B7280]">
                    Reported as {reading.raw_name}
                  </p>
                )}
              </td>
              <td className="px-4 py-3.5 align-top text-xs text-[#6B7280]">
                {getReadingPanel(reading)}
              </td>
              <td className="px-4 py-3.5 align-top">
                <span className="font-mono text-base font-bold text-[#111111] tabular-nums">
                  {formatNumericValue(reading.value)}
                </span>{" "}
                <span className="text-xs text-[#6B7280]">{reading.unit}</span>
              </td>
              <td className="px-4 py-3.5 align-top font-mono text-xs text-[#6B7280] tabular-nums">
                {formatReferenceRange(
                  reading.ref_min,
                  reading.ref_max,
                  reading.unit
                )}
              </td>
              <td className="px-4 py-3.5 align-top">
                <StatusBadge status={reading.status} />
              </td>
              <td className="no-print px-4 py-3.5 text-right align-top">
                {TREND_SUPPORTED_SET.has(reading.canonical_name) ? (
                  <button
                    type="button"
                    onClick={() => onOpenTrend(reading.canonical_name)}
                    className="rounded-md px-2 py-1 text-xs font-medium text-[#111111] transition hover:bg-[#F3F4F6] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#111111]"
                  >
                    Trend
                  </button>
                ) : (
                  <span className="text-xs text-[#6B7280]">—</span>
                )}
              </td>
            </tr>

            {hasClinicalNotes && (
              <tr
                className={`border-b border-[#F3F4F6] bg-[#FAFAFA]/70 ${
                  isCritical ? "border-l-2 border-l-[#DC2626]" : ""
                }`}
              >
                <td colSpan={6} className="px-4 pt-1 pb-4">
                  <div className="space-y-2 border-l-2 border-[#E5E5E5] pl-3">
                    {reading.explanation && (
                      <p className="text-sm leading-5 text-[#111111]">
                        {reading.explanation}
                      </p>
                    )}
                    {reading.doctor_questions.length > 0 && (
                      <div className="text-xs text-[#6B7280]">
                        <span className="font-medium text-[#111111]">
                          Questions for Your Doctor:
                        </span>
                        <ul className="mt-1 list-disc space-y-1 pl-4">
                          {reading.doctor_questions.map((question, qIdx) => (
                            <li key={qIdx}>{question}</li>
                          ))}
                        </ul>
                      </div>
                    )}
                  </div>
                </td>
              </tr>
            )}
          </Fragment>
        );
      })}
    </>
  );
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
  const [viewMode, setViewMode] = useState<ViewMode>("severity");
  const [statusFilter, setStatusFilter] = useState<StatusFilter>("all");
  const [searchQuery, setSearchQuery] = useState("");
  const [isExportingFhir, setIsExportingFhir] = useState(false);
  const [exportError, setExportError] = useState<string | null>(null);

  const { sortedReadings, normalCount, flaggedCount } = useMemo(() => {
    if (!activeReport) {
      return {
        sortedReadings: [] as Reading[],
        normalCount: 0,
        flaggedCount: 0,
      };
    }

    const sorted = [...activeReport.readings].sort(
      (a, b) =>
        (STATUS_SORT_ORDER[a.status] ?? 99) -
        (STATUS_SORT_ORDER[b.status] ?? 99)
    );
    let normal = 0;
    let flagged = 0;
    for (const r of sorted) {
      if (FLAGGED_STATUS_SET.has(r.status)) {
        flagged += 1;
      } else if (r.status === "NORMAL") {
        normal += 1;
      }
    }
    return {
      sortedReadings: sorted,
      normalCount: normal,
      flaggedCount: flagged,
    };
  }, [activeReport]);

  const filteredReadings = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return sortedReadings.filter((r) => {
      if (statusFilter === "attention" && !FLAGGED_STATUS_SET.has(r.status)) {
        return false;
      }
      if (statusFilter === "normal" && FLAGGED_STATUS_SET.has(r.status)) {
        return false;
      }
      if (!q) return true;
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
  }, [sortedReadings, statusFilter, searchQuery]);

  const panelGroups = useMemo(() => {
    const byPanel = new Map<string, Reading[]>();
    for (const reading of filteredReadings) {
      const panelName = getReadingPanel(reading);
      const bucket = byPanel.get(panelName) ?? [];
      bucket.push(reading);
      byPanel.set(panelName, bucket);
    }

    const ordered: Array<{ panel: string; items: Reading[] }> = [];
    for (const panel of ORGAN_PANELS) {
      const items = byPanel.get(panel);
      if (items && items.length > 0) {
        ordered.push({ panel, items });
        byPanel.delete(panel);
      }
    }
    for (const [panel, items] of byPanel.entries()) {
      ordered.push({ panel, items });
    }
    return ordered;
  }, [filteredReadings]);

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
            className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-[#FECACA] bg-[#FEF2F2] px-4 py-3 text-sm text-[#DC2626]"
          >
            <span>{errorMessage}</span>
            <button
              type="button"
              onClick={onRetryLoad}
              className="rounded-md border border-[#FECACA] bg-white px-2.5 py-1 text-xs font-medium text-[#DC2626] hover:bg-[#FEF2F2]"
            >
              Retry
            </button>
          </div>
        )}
        <div className="rounded-xl border border-[#E5E5E5] bg-white p-12 text-center shadow-[0_1px_2px_rgba(0,0,0,0.04)]">
          <svg
            className="mx-auto h-6 w-6 text-[#6B7280]"
            fill="none"
            viewBox="0 0 24 24"
            strokeWidth={1.6}
            stroke="currentColor"
            aria-hidden="true"
          >
            <path
              strokeLinecap="round"
              strokeLinejoin="round"
              d="M19.5 14.25v-2.625a3.375 3.375 0 0 0-3.375-3.375h-1.5A1.125 1.125 0 0 1 13.5 7.125v-1.5a3.375 3.375 0 0 0-3.375-3.375H8.25m0 12.75h7.5m-7.5 3H12M10.5 2.25H5.625c-.621 0-1.125.504-1.125 1.125v17.25c0 .621.504 1.125 1.125 1.125h12.75c.621 0 1.125-.504 1.125-1.125V11.25a9 9 0 0 0-9-9Z"
            />
          </svg>
          <p className="mt-3 text-sm font-medium text-[#111111]">
            No reports yet
          </p>
          <button
            type="button"
            onClick={onNavigateToUpload}
            className="mt-4 inline-flex items-center rounded-lg bg-[#111111] px-4 py-2 text-sm font-medium text-white transition hover:bg-[#333333] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#111111]"
          >
            Upload report
          </button>
        </div>
      </section>
    );
  }

  const isConfirmingCurrent =
    activeReport !== null && confirmDeleteId === activeReport.report_id;

  return (
    <section aria-labelledby="breakdown-heading" className="space-y-4">
      <div className="no-print flex flex-col justify-between gap-3 rounded-xl border border-[#E5E5E5] bg-white px-5 py-4 shadow-[0_1px_2px_rgba(0,0,0,0.04)] lg:flex-row lg:items-center">
        <div className="flex flex-wrap items-center gap-3">
          <label
            htmlFor="report-selector"
            className="text-xs font-medium uppercase tracking-wider text-[#6B7280]"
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
            className="w-full min-w-0 max-w-full rounded-lg border border-[#E5E5E5] bg-white px-3 py-2 text-sm text-[#111111] focus:border-[#111111] focus:outline-none sm:w-auto sm:max-w-sm"
          >
            {reports.map((item) => (
              <option key={item.report_id} value={item.report_id}>
                {item.report_date} — {item.lab_name} ({item.flagged_count}{" "}
                flagged)
              </option>
            ))}
          </select>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {activeReport && (
            <>
              <button
                type="button"
                onClick={handlePrintDoctorBrief}
                disabled={isLoading}
                className="rounded-lg border border-[#E5E5E5] bg-white px-3 py-2 text-xs font-medium text-[#111111] transition hover:bg-[#FAFAFA] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#111111] disabled:opacity-50"
              >
                Print / Save Doctor Brief
              </button>
              <button
                type="button"
                onClick={() => void handleExportFhir()}
                disabled={isLoading || isExportingFhir}
                className="rounded-lg border border-[#E5E5E5] bg-white px-3 py-2 text-xs font-medium text-[#111111] transition hover:bg-[#FAFAFA] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#111111] disabled:opacity-50"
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
              className="rounded-lg border border-[#E5E5E5] bg-white px-3 py-2 text-xs font-medium text-[#6B7280] transition hover:border-[#FECACA] hover:bg-[#FEF2F2] hover:text-[#DC2626] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#111111] disabled:opacity-50"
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
                className="rounded-lg bg-[#DC2626] px-3 py-2 text-xs font-medium text-white hover:bg-red-700 disabled:opacity-50"
              >
                {isDeleting ? "Deleting..." : "Confirm Delete"}
              </button>
              <button
                type="button"
                onClick={() => setConfirmDeleteId(null)}
                disabled={isDeleting}
                className="rounded-lg border border-[#E5E5E5] bg-white px-3 py-2 text-xs font-medium text-[#111111] hover:bg-[#FAFAFA]"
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
          aria-live="polite"
          className="no-print flex items-center justify-between gap-3 rounded-lg border border-[#BBF7D0] bg-[#F0FDF4] px-4 py-2.5 text-sm text-[#16A34A]"
        >
          <span>
            Report #{activeReport.report_id} analyzed and saved locally.
          </span>
          <button
            type="button"
            onClick={onDismissUploadBanner}
            className="text-xs font-medium text-[#16A34A] hover:underline"
          >
            Dismiss
          </button>
        </div>
      )}

      {(errorMessage || exportError) && (
        <div
          role="alert"
          className="no-print rounded-lg border border-[#FECACA] bg-[#FEF2F2] px-4 py-3 text-sm text-[#DC2626]"
        >
          {errorMessage || exportError}
        </div>
      )}

      {isLoading && (
        <div className="space-y-4">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            {[0, 1, 2].map((idx) => (
              <div
                key={idx}
                className="h-20 animate-pulse rounded-xl border border-[#E5E5E5] bg-white p-4"
              />
            ))}
          </div>
          <div className="space-y-3 rounded-xl border border-[#E5E5E5] bg-white p-6">
            <div className="h-4 w-48 animate-pulse rounded bg-[#F3F4F6]" />
            <div className="h-4 w-full animate-pulse rounded bg-[#F3F4F6]" />
            <div className="h-4 w-5/6 animate-pulse rounded bg-[#F3F4F6]" />
            <div className="h-4 w-4/6 animate-pulse rounded bg-[#F3F4F6]" />
          </div>
        </div>
      )}

      {!isLoading && activeReport && (
        <>
          <div className="hidden border-b border-[#E5E5E5] pb-3 print:block">
            <p className="text-xs font-semibold uppercase tracking-wider text-[#111111]">
              MediTrack Clinical Doctor Brief
            </p>
            <p className="text-xs text-[#6B7280]">
              De-identified consultation summary — status flags computed deterministically from printed lab ranges.
            </p>
          </div>

          <div className="print-break-inside-avoid rounded-xl border border-[#E5E5E5] bg-white p-6 shadow-[0_1px_2px_rgba(0,0,0,0.04)]">
            <div className="flex flex-col gap-5 lg:flex-row lg:items-end lg:justify-between">
              <div>
                <p className="text-xs font-medium text-[#6B7280] tabular-nums">
                  Report #{activeReport.report_id} · Report Date:{" "}
                  {activeReport.report_date}
                </p>
                <h2
                  id="breakdown-heading"
                  className="mt-1 text-2xl font-bold tracking-tight text-[#111111]"
                >
                  {activeReport.lab_name}
                </h2>
                <div className="mt-2 flex flex-wrap items-center gap-2.5 text-xs text-[#6B7280]">
                  {activeReport.date_inferred && (
                    <span className="inline-flex items-center rounded-md border border-[#FDE68A] bg-[#FFFBEB] px-2 py-0.5 font-medium text-[#B45309]">
                      Inferred Date
                    </span>
                  )}
                  {activeReport.provider_used && (
                    <span className="no-print text-xs text-[#6B7280]">
                      Analyzed via{" "}
                      {PROVIDER_LABELS[activeReport.provider_used] ??
                        activeReport.provider_used}
                    </span>
                  )}
                </div>
              </div>

              <div className="grid grid-cols-3 divide-x divide-[#E5E5E5] rounded-lg bg-[#FAFAFA] py-2">
                <div className="px-4 py-1">
                  <p className="text-xs text-[#6B7280]">Total</p>
                  <p className="mt-1 font-mono text-xl font-bold text-[#111111] tabular-nums">
                    {activeReport.readings.length}
                  </p>
                </div>
                <div className="px-4 py-1">
                  <p className="text-xs text-[#6B7280]">Normal</p>
                  <p className="mt-1 font-mono text-xl font-bold text-[#16A34A] tabular-nums">
                    {normalCount}
                  </p>
                </div>
                <div className="px-4 py-1">
                  <p className="text-xs text-[#6B7280]">Attention Needed</p>
                  <p
                    className={`mt-1 font-mono text-xl font-bold tabular-nums ${
                      activeReport.critical_alerts.length > 0
                        ? "text-[#DC2626]"
                        : flaggedCount > 0
                        ? "text-[#B45309]"
                        : "text-[#111111]"
                    }`}
                  >
                    {flaggedCount}
                  </p>
                </div>
              </div>
            </div>
          </div>

          {activeReport.critical_alerts.length > 0 && (
            <div
              role="alert"
              aria-live="polite"
              className="print-break-inside-avoid rounded-xl border border-[#FECACA] border-l-4 border-l-[#DC2626] bg-[#FEF2F2] p-4"
            >
              <div className="flex items-start gap-3">
                <svg
                  className="mt-0.5 h-5 w-5 shrink-0 text-[#DC2626]"
                  fill="none"
                  viewBox="0 0 24 24"
                  strokeWidth={1.8}
                  stroke="currentColor"
                  aria-hidden="true"
                >
                  <path
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    d="M12 9v3.75m-9.303 3.376c-.866 1.5.217 3.374 1.948 3.374h14.71c1.73 0 2.813-1.874 1.948-3.374L13.949 3.378c-.866-1.5-3.032-1.5-3.898 0L2.697 16.126ZM12 15.75h.007v.008H12v-.008Z"
                  />
                </svg>
                <div>
                  <h3 className="text-sm font-semibold text-[#DC2626]">
                    Critical Biomarker Alert — Prompt Medical Evaluation Advised
                  </h3>
                  <ul className="mt-1.5 list-disc space-y-1 pl-4 font-mono text-xs font-medium text-[#DC2626] tabular-nums">
                    {activeReport.critical_alerts.map((alertText, idx) => (
                      <li key={idx}>{alertText}</li>
                    ))}
                  </ul>
                </div>
              </div>
            </div>
          )}

          {activeReport.clinical_summary &&
            activeReport.clinical_summary.length > 0 && (
              <section
                aria-label="Cross-Marker Pattern Summary"
                className="print-break-inside-avoid rounded-xl border border-[#E5E5E5] bg-white p-5 shadow-[0_1px_2px_rgba(0,0,0,0.04)]"
              >
                <h3 className="text-xs font-semibold uppercase tracking-wider text-[#6B7280]">
                  Cross-Marker Pattern Summary
                </h3>
                <ul className="mt-3 list-disc space-y-1.5 pl-4 text-sm leading-5 text-[#111111]">
                  {activeReport.clinical_summary.map((bullet, idx) => (
                    <li key={idx}>{bullet}</li>
                  ))}
                </ul>
              </section>
            )}

          <div className="rounded-xl border border-[#E5E5E5] bg-white shadow-[0_1px_2px_rgba(0,0,0,0.04)]">
            <div className="no-print flex flex-col gap-3 border-b border-[#E5E5E5] px-5 py-4 lg:flex-row lg:items-center lg:justify-between">
              <div className="flex flex-wrap items-center gap-2">
                {(
                  [
                    ["all", `All (${sortedReadings.length})`],
                    ["attention", `Attention Needed (${flaggedCount})`],
                    ["normal", `Normal (${sortedReadings.length - flaggedCount})`],
                  ] as const
                ).map(([key, label]) => (
                  <button
                    key={key}
                    type="button"
                    onClick={() => setStatusFilter(key)}
                    aria-pressed={statusFilter === key}
                    className={`rounded-lg px-3 py-1.5 text-xs font-medium transition ${
                      statusFilter === key
                        ? "bg-[#111111] text-white"
                        : "border border-[#E5E5E5] bg-white text-[#6B7280] hover:text-[#111111]"
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>

              <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
                <input
                  id="biomarker-search-input"
                  type="search"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Filter biomarker, panel, LOINC..."
                  aria-label="Filter biomarker table"
                  className="w-full rounded-lg border border-[#E5E5E5] bg-white px-3 py-1.5 text-xs text-[#111111] placeholder:text-[#6B7280] focus:border-[#111111] focus:outline-none sm:w-64"
                />

                <div
                  role="group"
                  aria-label="Biomarker layout mode"
                  className="inline-flex rounded-lg border border-[#E5E5E5] bg-[#FAFAFA] p-0.5 text-xs"
                >
                  <button
                    type="button"
                    onClick={() => setViewMode("severity")}
                    aria-pressed={viewMode === "severity"}
                    className={`rounded-md px-2.5 py-1 font-medium transition ${
                      viewMode === "severity"
                        ? "bg-white text-[#111111] shadow-[0_1px_2px_rgba(0,0,0,0.04)]"
                        : "text-[#6B7280] hover:text-[#111111]"
                    }`}
                  >
                    By Severity
                  </button>
                  <button
                    type="button"
                    onClick={() => setViewMode("panel")}
                    aria-pressed={viewMode === "panel"}
                    className={`rounded-md px-2.5 py-1 font-medium transition ${
                      viewMode === "panel"
                        ? "bg-white text-[#111111] shadow-[0_1px_2px_rgba(0,0,0,0.04)]"
                        : "text-[#6B7280] hover:text-[#111111]"
                    }`}
                  >
                    Grouped by Organ Panel
                  </button>
                </div>
              </div>
            </div>

            {filteredReadings.length === 0 ? (
              <div className="p-8 text-center text-sm text-[#6B7280]">
                {searchQuery
                  ? `No biomarkers match "${searchQuery}".`
                  : "No biomarkers in this category."}
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="min-w-full text-left text-sm">
                  <thead className="border-b border-[#E5E5E5] bg-[#FAFAFA] text-xs font-medium uppercase tracking-wider text-[#6B7280]">
                    <tr>
                      <th scope="col" className="px-4 py-3">
                        Biomarker
                      </th>
                      <th scope="col" className="px-4 py-3">
                        Organ Panel
                      </th>
                      <th scope="col" className="px-4 py-3">
                        Result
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
                  <tbody>
                    {viewMode === "panel" ? (
                      panelGroups.map(({ panel, items }) => (
                        <Fragment key={panel}>
                          <tr className="border-b border-[#E5E5E5] bg-[#FAFAFA]">
                            <td
                              colSpan={6}
                              className="px-4 py-2 text-xs font-semibold uppercase tracking-wider text-[#6B7280]"
                            >
                              {panel} ({items.length})
                            </td>
                          </tr>
                          <BiomarkerTableRows
                            readings={items}
                            onOpenTrend={onOpenTrend}
                          />
                        </Fragment>
                      ))
                    ) : (
                      <BiomarkerTableRows
                        readings={filteredReadings}
                        onOpenTrend={onOpenTrend}
                      />
                    )}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          <div
            role="note"
            className="rounded-xl border border-[#E5E5E5] bg-[#FAFAFA] px-4 py-3 text-xs leading-5 text-[#6B7280]"
          >
            <strong className="font-medium text-[#111111]">
              Educational Disclaimer:
            </strong>{" "}
            {activeReport.disclaimer}
          </div>
        </>
      )}
    </section>
  );
}
