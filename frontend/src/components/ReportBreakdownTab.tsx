"use client";

import { Fragment, useMemo, useState } from "react";
import {
  AlertTriangle,
  ArrowRight,
  ChevronDown,
  ChevronRight,
  Download,
  FileText,
  Printer,
  Search,
  Trash2,
} from "lucide-react";
import { fetchReportFhirBundle } from "@/lib/api";
import { staggerStyle, useCountUp } from "@/lib/motion";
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
type StatusFilter = "all" | "attention" | "normal" | "unknown";

interface IndexedReading {
  reading: Reading;
  rowKey: string;
}

function getReadingPanel(reading: Reading): string {
  return reading.panel || "Other / Ratios";
}

function hasReadingClinicalNotes(reading: Reading): boolean {
  return (
    FLAGGED_STATUS_SET.has(reading.status) &&
    (Boolean(reading.explanation) || reading.doctor_questions.length > 0)
  );
}

function AnimatedKpiValue({ value }: { value: number }) {
  const animated = useCountUp(value, 600);
  return <>{animated}</>;
}

interface ReportBreakdownTabProps {
  reports: ReportSummary[];
  activeReport: ReportDetail | null;
  isLoading: boolean;
  isDeleting: boolean;
  errorMessage: string | null;
  justUploadedReportId: number | null;
  uploadDurationSec?: number | null;
  onDismissUploadBanner: () => void;
  onRetryLoad: () => void;
  onSelectReport: (reportId: number) => void;
  onDeleteReport: (reportId: number) => void;
  onNavigateToUpload: () => void;
  onOpenTrend: (canonicalName: string) => void;
}

function BiomarkerTableRows({
  readings,
  showPanelColumn,
  isLastGroup = true,
  isRowExpanded,
  onToggleRow,
  onOpenTrend,
}: {
  readings: IndexedReading[];
  showPanelColumn: boolean;
  isLastGroup?: boolean;
  isRowExpanded: (rowKey: string) => boolean;
  onToggleRow: (rowKey: string) => void;
  onOpenTrend: (canonicalName: string) => void;
}) {
  const notesColSpan = showPanelColumn ? 5 : 4;

  return (
    <>
      {readings.map(({ reading, rowKey }, idx) => {
        const hasClinicalNotes = hasReadingClinicalNotes(reading);
        const isExpanded = hasClinicalNotes && isRowExpanded(rowKey);
        const isCritical = reading.status === "CRITICAL";
        const isVeryLastRow = isLastGroup && idx === readings.length - 1;

        return (
          <tbody key={rowKey} className="print-atomic">
            <tr
              className={`transition-colors hover:bg-[#FAFAFA] ${
                hasClinicalNotes
                  ? isExpanded
                    ? "border-b-0"
                    : isVeryLastRow
                    ? "border-b-0"
                    : "border-b border-[#E5E5E5] print:border-b-0"
                  : isVeryLastRow
                  ? "border-b-0"
                  : "border-b border-[#E5E5E5]"
              } ${isCritical ? "border-l-[3px] border-l-[#C8102E]" : ""}`}
            >
              <td className="px-4 py-3.5 align-top">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-medium text-[#0F172A]">
                    {reading.display_name}
                  </span>
                  {reading.loinc_code && (
                    <span className="font-mono text-[11px] text-[#475569]">
                      {reading.loinc_code}
                    </span>
                  )}
                </div>
                {reading.raw_name !== reading.display_name && (
                  <p className="mt-0.5 text-xs text-[#475569]">
                    Reported as {reading.raw_name}
                  </p>
                )}
                {hasClinicalNotes && (
                  <button
                    type="button"
                    onClick={() => onToggleRow(rowKey)}
                    aria-expanded={isExpanded}
                    className="no-print mt-1.5 inline-flex items-center gap-1 text-xs font-medium text-[#0F766E] transition hover:text-[#0D655E] active:scale-[0.98] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0F766E]"
                  >
                    {isExpanded ? (
                      <ChevronDown className="h-3.5 w-3.5" aria-hidden="true" />
                    ) : (
                      <ChevronRight
                        className="h-3.5 w-3.5"
                        aria-hidden="true"
                      />
                    )}
                    <span>
                      {isExpanded ? "Hide explanation" : "View explanation"}
                    </span>
                  </button>
                )}
              </td>

              {showPanelColumn && (
                <td className="px-4 py-3.5 align-top text-xs text-[#475569]">
                  {getReadingPanel(reading)}
                </td>
              )}

              <td className="whitespace-nowrap px-4 py-3.5 text-right align-top tabular-nums">
                <span className="font-mono text-sm font-bold text-[#0F172A] tabular-nums">
                  {formatNumericValue(reading.value)}
                </span>{" "}
                <span className="text-xs text-[#475569]">{reading.unit}</span>
              </td>

              <td className="whitespace-nowrap px-4 py-3.5 text-right align-top font-mono text-xs text-[#475569] tabular-nums">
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
                    className="rounded-xl px-2.5 py-1 text-xs font-semibold text-[#0F766E] transition-colors hover:bg-[#F0FDFA] hover:text-[#0D655E] active:scale-[0.98] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0F766E]"
                  >
                    Trend
                  </button>
                ) : (
                  <span className="text-xs text-[#475569]">—</span>
                )}
              </td>
            </tr>

            {hasClinicalNotes && (
              <tr
                className={`${
                  isExpanded ? "table-row" : "hidden print:table-row"
                } border-b border-[#E5E5E5] bg-[#FAFAFA] ${
                  isCritical ? "border-l-[3px] border-l-[#C8102E]" : ""
                }`}
              >
                <td colSpan={notesColSpan} className="px-4 pt-1 pb-4">
                  <div className="space-y-2 border-l-2 border-[#E5E5E5] pl-3.5">
                    {reading.explanation && (
                      <p className="text-sm leading-5 text-[#0F172A]">
                        {reading.explanation}
                      </p>
                    )}
                    {reading.doctor_questions.length > 0 && (
                      <div className="text-xs text-[#475569]">
                        <span className="font-semibold text-[#0F172A]">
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
                <td className="no-print" />
              </tr>
            )}
          </tbody>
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
  uploadDurationSec = null,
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
  const [expandedOverride, setExpandedOverride] = useState<{
    reportId: number;
    map: Record<string, boolean>;
  } | null>(null);

  const { sortedReadings, normalCount, flaggedCount, defaultExpandedKey } =
    useMemo(() => {
      if (!activeReport) {
        return {
          sortedReadings: [] as IndexedReading[],
          normalCount: 0,
          flaggedCount: 0,
          defaultExpandedKey: null as string | null,
        };
      }

      const sortedRaw = [...activeReport.readings].sort(
        (a, b) =>
          (STATUS_SORT_ORDER[a.status] ?? 99) -
          (STATUS_SORT_ORDER[b.status] ?? 99)
      );

      let normal = 0;
      let flagged = 0;
      let firstNotesKey: string | null = null;

      const indexed: IndexedReading[] = sortedRaw.map((reading, idx) => {
        const rowKey = `${reading.canonical_name}-${idx}`;
        if (FLAGGED_STATUS_SET.has(reading.status)) {
          flagged += 1;
        } else if (reading.status === "NORMAL") {
          normal += 1;
        }
        if (firstNotesKey === null && hasReadingClinicalNotes(reading)) {
          firstNotesKey = rowKey;
        }
        return { reading, rowKey };
      });

      return {
        sortedReadings: indexed,
        normalCount: normal,
        flaggedCount: flagged,
        defaultExpandedKey: firstNotesKey,
      };
    }, [activeReport]);

  const unknownCount = Math.max(
    0,
    sortedReadings.length - normalCount - flaggedCount
  );
  const effectiveStatusFilter: StatusFilter =
    statusFilter === "unknown" && unknownCount === 0 ? "all" : statusFilter;

  const filteredReadings = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return sortedReadings.filter(({ reading }) => {
      if (
        effectiveStatusFilter === "attention" &&
        !FLAGGED_STATUS_SET.has(reading.status)
      ) {
        return false;
      }
      if (effectiveStatusFilter === "normal" && reading.status !== "NORMAL") {
        return false;
      }
      if (effectiveStatusFilter === "unknown" && reading.status !== "UNKNOWN") {
        return false;
      }
      if (!q) return true;
      const panel = getReadingPanel(reading).toLowerCase();
      return (
        reading.display_name.toLowerCase().includes(q) ||
        reading.raw_name.toLowerCase().includes(q) ||
        reading.canonical_name.toLowerCase().includes(q) ||
        reading.status.toLowerCase().includes(q) ||
        panel.includes(q) ||
        (reading.loinc_code?.toLowerCase().includes(q) ?? false)
      );
    });
  }, [sortedReadings, effectiveStatusFilter, searchQuery]);

  const panelGroups = useMemo(() => {
    const byPanel = new Map<string, IndexedReading[]>();
    for (const item of filteredReadings) {
      const panelName = getReadingPanel(item.reading);
      const bucket = byPanel.get(panelName) ?? [];
      bucket.push(item);
      byPanel.set(panelName, bucket);
    }

    const ordered: Array<{ panel: string; items: IndexedReading[] }> = [];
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

  function isRowExpanded(rowKey: string): boolean {
    if (
      activeReport &&
      expandedOverride &&
      expandedOverride.reportId === activeReport.report_id &&
      rowKey in expandedOverride.map
    ) {
      return expandedOverride.map[rowKey];
    }
    return rowKey === defaultExpandedKey;
  }

  function handleToggleRow(rowKey: string) {
    if (!activeReport) return;
    setExpandedOverride((prev) => {
      const baseMap =
        prev && prev.reportId === activeReport.report_id
          ? prev.map
          : defaultExpandedKey
          ? { [defaultExpandedKey]: true }
          : {};
      const current = baseMap[rowKey] ?? false;
      return {
        reportId: activeReport.report_id,
        map: {
          ...baseMap,
          [rowKey]: !current,
        },
      };
    });
  }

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
        error instanceof Error
          ? error.message
          : "Failed to export FHIR R4 bundle."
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
      <section className="animate-enter mx-auto max-w-2xl space-y-4">
        {errorMessage && (
          <div
            role="alert"
            className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-[#FECACA] bg-[#FEF2F2] px-4 py-3 text-sm text-[#B91C1C]"
          >
            <div className="flex items-start gap-2.5">
              <AlertTriangle
                className="mt-0.5 h-4 w-4 shrink-0"
                aria-hidden="true"
              />
              <span>{errorMessage}</span>
            </div>
            <button
              type="button"
              onClick={onRetryLoad}
              className="rounded-xl border border-[#FECACA] bg-white px-3 py-1.5 text-xs font-semibold text-[#B91C1C] transition-all duration-150 ease-out hover:bg-[#FEF2F2] active:scale-[0.98]"
            >
              Retry
            </button>
          </div>
        )}
        <div className="rounded-2xl border border-[#E5E5E5] bg-white p-12 text-center shadow-[0_1px_2px_rgba(0,0,0,0.04)]">
          <FileText
            className="mx-auto h-6 w-6 text-[#0F766E]"
            aria-hidden="true"
          />
          <h1 className="font-display mt-3 text-lg font-semibold text-[#0F172A]">
            No reports yet
          </h1>
          <button
            type="button"
            onClick={onNavigateToUpload}
            className="group mt-4 inline-flex h-10 items-center gap-2 rounded-xl bg-[#0F766E] px-4 text-sm font-semibold text-white transition-all duration-150 ease-out hover:bg-[#0D655E] active:scale-[0.98] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0F766E]"
          >
            <span>Upload report</span>
            <ArrowRight
              className="h-4 w-4 transition-transform duration-150 ease-out group-hover:translate-x-1"
              aria-hidden="true"
            />
          </button>
        </div>
      </section>
    );
  }

  const isConfirmingCurrent =
    activeReport !== null && confirmDeleteId === activeReport.report_id;
  const showPanelColumn = viewMode === "severity";

  return (
    <section aria-labelledby="breakdown-heading" className="space-y-5">
      <div className="no-print flex flex-col justify-between gap-3 border-b border-[#E5E5E5] pb-4 lg:flex-row lg:items-center">
        <div className="flex flex-wrap items-center gap-3">
          <label
            htmlFor="report-selector"
            className="text-xs font-medium uppercase tracking-wider text-[#475569]"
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
            className="h-9 w-full min-w-0 max-w-full rounded-lg border border-[#E5E5E5] bg-white px-3 text-sm text-[#0F172A] focus:border-[#0F766E] focus:outline-none sm:w-auto sm:max-w-sm"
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
                className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-[#0F766E] px-3.5 text-xs font-semibold text-white transition-all duration-150 ease-out hover:bg-[#0D655E] active:scale-[0.98] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0F766E] disabled:opacity-50"
              >
                <Printer className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Print / Save Doctor Brief</span>
              </button>
              <button
                type="button"
                onClick={() => void handleExportFhir()}
                disabled={isLoading || isExportingFhir}
                className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-[#E5E5E5] bg-white px-3 text-xs font-medium text-[#0F172A] transition-all duration-150 ease-out hover:bg-[#FAFAFA] active:scale-[0.98] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0F766E] disabled:opacity-50"
              >
                <Download className="h-3.5 w-3.5" aria-hidden="true" />
                <span>
                  {isExportingFhir ? "Exporting..." : "Export FHIR R4"}
                </span>
              </button>
            </>
          )}

          {activeReport && !isConfirmingCurrent && (
            <button
              type="button"
              onClick={() => setConfirmDeleteId(activeReport.report_id)}
              disabled={isLoading || isDeleting}
              className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-transparent px-3 text-xs font-medium text-[#475569] transition-all duration-150 ease-out hover:border-[#FECACA] hover:bg-[#FEF2F2] hover:text-[#B91C1C] active:scale-[0.98] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0F766E] disabled:opacity-50"
            >
              <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Delete Report</span>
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
                className="h-9 rounded-xl bg-[#B91C1C] px-3 text-xs font-semibold text-white transition-all duration-150 ease-out hover:bg-[#991B1B] active:scale-[0.98] disabled:opacity-50"
              >
                {isDeleting ? "Deleting..." : "Confirm Delete"}
              </button>
              <button
                type="button"
                onClick={() => setConfirmDeleteId(null)}
                disabled={isDeleting}
                className="h-9 rounded-xl border border-[#E5E5E5] bg-white px-3 text-xs font-medium text-[#0F172A] transition-all duration-150 ease-out hover:bg-[#FAFAFA] active:scale-[0.98]"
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
          className="no-print animate-enter flex items-center justify-between gap-3 rounded-xl border border-[#BBF7D0] bg-[#F0FDF4] px-4 py-2.5 text-sm text-[#15803D]"
        >
          <span>
            Report #{activeReport.report_id} analyzed and saved locally.
          </span>
          <button
            type="button"
            onClick={onDismissUploadBanner}
            className="rounded-lg px-2 py-1 text-xs font-semibold text-[#15803D] transition hover:underline active:scale-[0.98]"
          >
            Dismiss
          </button>
        </div>
      )}

      {(errorMessage || exportError) && (
        <div
          role="alert"
          className="no-print flex flex-wrap items-center justify-between gap-3 rounded-lg border border-[#FECACA] bg-[#FEF2F2] px-4 py-3 text-sm text-[#B91C1C]"
        >
          <div className="flex items-start gap-2.5">
            <AlertTriangle
              className="mt-0.5 h-4 w-4 shrink-0"
              aria-hidden="true"
            />
            <span>{errorMessage || exportError}</span>
          </div>
          {errorMessage && (
            <button
              type="button"
              onClick={onRetryLoad}
              className="rounded-xl border border-[#FECACA] bg-white px-3 py-1.5 text-xs font-semibold text-[#B91C1C] transition-all duration-150 ease-out hover:bg-[#FEF2F2] active:scale-[0.98]"
            >
              Retry
            </button>
          )}
        </div>
      )}

      {isLoading && (
        <div className="space-y-4">
          <h1 id="breakdown-heading" className="sr-only">
            Report Breakdown
          </h1>
          <div className="rounded-2xl border border-[#E5E5E5] bg-white p-6 shadow-[0_1px_2px_rgba(0,0,0,0.04)]">
            <div className="flex flex-col gap-6 lg:flex-row lg:items-center lg:justify-between">
              <div className="space-y-2.5">
                <div className="skeleton-shimmer h-6 w-64 rounded" />
                <div className="skeleton-shimmer h-3.5 w-48 rounded" />
              </div>
              <div className="grid grid-cols-3 gap-6">
                <div className="skeleton-shimmer h-12 w-20 rounded-lg" />
                <div className="skeleton-shimmer h-12 w-20 rounded-lg" />
                <div className="skeleton-shimmer h-12 w-24 rounded-lg" />
              </div>
            </div>
          </div>
          <div className="space-y-3 rounded-2xl border border-[#E5E5E5] bg-white p-6 shadow-[0_1px_2px_rgba(0,0,0,0.04)]">
            {[0, 1, 2, 3, 4].map((idx) => (
              <div
                key={idx}
                className="skeleton-shimmer h-9 w-full rounded-lg"
              />
            ))}
          </div>
        </div>
      )}

      {!isLoading && activeReport && (
        <>
          <div className="hidden border-b border-[#E5E5E5] pb-3 print:block">
            <p className="text-xs font-semibold uppercase tracking-wider text-[#0F172A]">
              MediTrack Clinical Doctor Brief
            </p>
            <p className="text-xs text-[#475569]">
              De-identified consultation summary — status flags computed
              deterministically from printed lab ranges.
            </p>
          </div>

          <div
            key={`summary-${activeReport.report_id}`}
            style={staggerStyle(0)}
            className="print-break-inside-avoid animate-enter rounded-2xl border border-[#E5E5E5] bg-white p-6 shadow-[0_1px_2px_rgba(0,0,0,0.04)] transition-all duration-200 ease-out hover:-translate-y-0.5 hover:shadow-[0_8px_24px_rgba(0,0,0,0.06)]"
          >
            <div className="flex flex-col gap-6 lg:flex-row lg:items-center lg:justify-between print:flex-row print:items-center print:justify-between">
              <div>
                <h1
                  id="breakdown-heading"
                  className="font-display text-2xl font-bold tracking-tight text-[#0F172A]"
                >
                  {activeReport.lab_name}
                </h1>
                <div className="mt-2 flex flex-wrap items-center gap-2 text-xs text-[#475569] tabular-nums">
                  <span>Report Date: {activeReport.report_date}</span>
                  {activeReport.provider_used && (
                    <span className="no-print">
                      · Analyzed via{" "}
                      {PROVIDER_LABELS[activeReport.provider_used] ??
                        activeReport.provider_used}
                    </span>
                  )}
                  {typeof uploadDurationSec === "number" && (
                    <span className="no-print">
                      · {uploadDurationSec.toFixed(1)}s
                    </span>
                  )}
                  {activeReport.date_inferred && (
                    <span className="inline-flex items-center rounded-md border border-[#FDE68A] bg-[#FFFBEB] px-2 py-0.5 text-[11px] font-medium text-[#B45309]">
                      Inferred Date
                    </span>
                  )}
                </div>
              </div>

              <div className="flex flex-wrap items-start gap-4 sm:gap-6">
                <div
                  className="animate-enter rounded-xl px-3 py-1.5 transition-all duration-200 ease-out hover:-translate-y-0.5 hover:bg-[#FAFAFA] hover:shadow-[0_8px_24px_rgba(0,0,0,0.06)]"
                  style={staggerStyle(0)}
                >
                  <p className="text-xs text-[#475569]">Total</p>
                  <p className="mt-1 font-mono text-2xl font-bold text-[#0F172A] tabular-nums">
                    <AnimatedKpiValue value={activeReport.readings.length} />
                  </p>
                </div>
                <div
                  className="animate-enter rounded-xl px-3 py-1.5 transition-all duration-200 ease-out hover:-translate-y-0.5 hover:bg-[#FAFAFA] hover:shadow-[0_8px_24px_rgba(0,0,0,0.06)]"
                  style={staggerStyle(1)}
                >
                  <p className="text-xs text-[#475569]">Normal</p>
                  <p className="mt-1 font-mono text-2xl font-bold text-[#15803D] tabular-nums">
                    <AnimatedKpiValue value={normalCount} />
                  </p>
                </div>
                <div
                  className="animate-enter rounded-xl px-3 py-1.5 transition-all duration-200 ease-out hover:-translate-y-0.5 hover:bg-[#FAFAFA] hover:shadow-[0_8px_24px_rgba(0,0,0,0.06)]"
                  style={staggerStyle(2)}
                >
                  <p className="text-xs text-[#475569]">Attention Needed</p>
                  <p
                    className={`mt-1 font-mono text-2xl font-bold tabular-nums ${
                      activeReport.critical_alerts.length > 0
                        ? "text-[#C8102E]"
                        : flaggedCount > 0
                        ? "text-[#B45309]"
                        : "text-[#0F172A]"
                    }`}
                  >
                    <AnimatedKpiValue value={flaggedCount} />
                  </p>
                </div>
              </div>
            </div>
          </div>

          {activeReport.critical_alerts.length > 0 && (
            <div
              key={`critical-${activeReport.report_id}`}
              style={staggerStyle(1)}
              role="alert"
              aria-live="polite"
              className="print-break-inside-avoid animate-enter rounded-2xl border border-[#F8B4BE] bg-[#FEF2F2] p-4"
            >
              <div className="flex items-start gap-3">
                <AlertTriangle
                  className="mt-0.5 h-5 w-5 shrink-0 text-[#C8102E]"
                  aria-hidden="true"
                />
                <div>
                  <h2 className="text-sm font-semibold text-[#C8102E]">
                    Critical Biomarker Alert — Prompt Medical Evaluation Advised
                  </h2>
                  <ul className="mt-1.5 list-disc space-y-1 pl-4 font-mono text-xs font-medium text-[#991B1B] tabular-nums">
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
                key={`pattern-${activeReport.report_id}`}
                style={staggerStyle(2)}
                aria-label="Cross-Marker Pattern Summary"
                className="print-break-inside-avoid animate-enter border-l-2 border-[#0F766E] py-1 pl-4"
              >
                <h2 className="text-xs font-semibold uppercase tracking-wider text-[#0F766E]">
                  Cross-Marker Pattern Summary
                </h2>
                <ul className="mt-2 list-disc space-y-1.5 pl-4 text-sm leading-5 text-[#0F172A]">
                  {activeReport.clinical_summary.map((bullet, idx) => (
                    <li key={idx}>{bullet}</li>
                  ))}
                </ul>
              </section>
            )}

          <div
            key={`table-${activeReport.report_id}`}
            style={staggerStyle(3)}
            className="animate-enter overflow-hidden rounded-2xl border border-[#E5E5E5] bg-white shadow-[0_1px_2px_rgba(0,0,0,0.04)] print:overflow-visible"
          >
            <div className="no-print flex flex-col gap-3 border-b border-[#E5E5E5] px-5 py-4 lg:flex-row lg:items-center lg:justify-between">
              <div className="flex flex-wrap items-center gap-2">
                {(
                  [
                    ["all", `All (${sortedReadings.length})`],
                    ["attention", `Attention Needed (${flaggedCount})`],
                    ["normal", `Normal (${normalCount})`],
                    ...(unknownCount > 0
                      ? ([["unknown", `Unknown (${unknownCount})`]] as const)
                      : []),
                  ] as const
                ).map(([key, label]) => (
                  <button
                    key={key}
                    type="button"
                    onClick={() => setStatusFilter(key)}
                    aria-pressed={effectiveStatusFilter === key}
                    className={`h-9 rounded-xl px-3 text-xs font-medium transition-all duration-150 ease-out active:scale-[0.98] ${
                      effectiveStatusFilter === key
                        ? "bg-[#0F766E] text-white"
                        : "border border-[#E5E5E5] bg-white text-[#475569] hover:text-[#0F172A]"
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>

              <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
                <div className="relative">
                  <Search
                    className="pointer-events-none absolute top-1/2 left-2.5 h-3.5 w-3.5 -translate-y-1/2 text-[#475569]"
                    aria-hidden="true"
                  />
                  <input
                    id="biomarker-search-input"
                    type="search"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="Filter biomarker, panel, LOINC..."
                    aria-label="Filter biomarker table"
                    className="h-9 w-full rounded-lg border border-[#E5E5E5] bg-white pr-3 pl-8 text-xs text-[#0F172A] placeholder:text-[#475569] placeholder:opacity-100 focus:border-[#0F766E] focus:outline-none sm:w-64"
                  />
                </div>

                <div
                  role="group"
                  aria-label="Biomarker layout mode"
                  className="inline-flex h-9 items-center rounded-lg border border-[#E5E5E5] bg-[#FAFAFA] p-0.5 text-xs"
                >
                  <button
                    type="button"
                    onClick={() => setViewMode("severity")}
                    aria-pressed={viewMode === "severity"}
                    className={`h-7 rounded-md px-2.5 font-medium transition active:scale-[0.98] ${
                      viewMode === "severity"
                        ? "bg-white text-[#0F172A] shadow-[0_1px_2px_rgba(0,0,0,0.04)]"
                        : "text-[#475569] hover:text-[#0F172A]"
                    }`}
                  >
                    By Severity
                  </button>
                  <button
                    type="button"
                    onClick={() => setViewMode("panel")}
                    aria-pressed={viewMode === "panel"}
                    className={`h-7 rounded-md px-2.5 font-medium transition active:scale-[0.98] ${
                      viewMode === "panel"
                        ? "bg-white text-[#0F172A] shadow-[0_1px_2px_rgba(0,0,0,0.04)]"
                        : "text-[#475569] hover:text-[#0F172A]"
                    }`}
                  >
                    Grouped by Organ Panel
                  </button>
                </div>
              </div>
            </div>

            {filteredReadings.length === 0 ? (
              <div className="p-8 text-center text-sm text-[#475569]">
                {searchQuery
                  ? `No biomarkers match "${searchQuery}".`
                  : "No biomarkers in this category."}
              </div>
            ) : (
              <div className="overflow-x-auto print:overflow-visible">
                <table className="min-w-full text-left text-sm [&_tbody:last-child_tr:last-child]:border-b-0">
                  <thead className="border-b border-[#E5E5E5] bg-[#FAFAFA] text-xs font-medium uppercase tracking-wider text-[#475569]">
                    <tr>
                      <th scope="col" className="px-4 py-3">
                        Biomarker
                      </th>
                      {showPanelColumn && (
                        <th scope="col" className="px-4 py-3">
                          Organ Panel
                        </th>
                      )}
                      <th scope="col" className="px-4 py-3 text-right">
                        Result
                      </th>
                      <th scope="col" className="px-4 py-3 text-right">
                        Reference Range
                      </th>
                      <th scope="col" className="px-4 py-3">
                        Status
                      </th>
                      <th
                        scope="col"
                        className="no-print px-4 py-3 text-right"
                      >
                        Trend
                      </th>
                    </tr>
                  </thead>
                  {viewMode === "panel" ? (
                    panelGroups.map(({ panel, items }, groupIdx) => (
                      <Fragment key={panel}>
                        <tbody>
                          <tr className="border-b border-[#E5E5E5] bg-[#FAFAFA]">
                            <td
                              colSpan={4}
                              className="px-4 py-2 text-xs font-semibold uppercase tracking-wider text-[#0F766E]"
                            >
                              {panel} ({items.length})
                            </td>
                            <td className="no-print bg-[#FAFAFA]" />
                          </tr>
                        </tbody>
                        <BiomarkerTableRows
                          readings={items}
                          showPanelColumn={false}
                          isLastGroup={groupIdx === panelGroups.length - 1}
                          isRowExpanded={isRowExpanded}
                          onToggleRow={handleToggleRow}
                          onOpenTrend={onOpenTrend}
                        />
                      </Fragment>
                    ))
                  ) : (
                    <BiomarkerTableRows
                      readings={filteredReadings}
                      showPanelColumn={true}
                      isLastGroup={true}
                      isRowExpanded={isRowExpanded}
                      onToggleRow={handleToggleRow}
                      onOpenTrend={onOpenTrend}
                    />
                  )}
                </table>
              </div>
            )}
          </div>

          <div
            key={`disclaimer-${activeReport.report_id}`}
            style={staggerStyle(4)}
            role="note"
            className="animate-enter rounded-2xl border border-[#E5E5E5] bg-white px-4 py-3 text-xs leading-5 text-[#475569] shadow-[0_1px_2px_rgba(0,0,0,0.04)]"
          >
            <strong className="font-semibold text-[#0F172A]">
              Educational Disclaimer:
            </strong>{" "}
            {activeReport.disclaimer}
          </div>
        </>
      )}
    </section>
  );
}
