"use client";

import { Fragment, useEffect, useMemo, useState } from "react";
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Download,
  Edit3,
  FileText,
  LayoutGrid,
  Printer,
  Search,
  ShieldAlert,
  Table2,
  Trash2,
} from "lucide-react";
import {
  API_BASE_URL,
  correctReportReading,
  fetchMissingBiomarkers,
  fetchReportFhirBundle,
  updateReportTags,
  verifyReport,
} from "@/lib/api";
import {
  FLAGGED_STATUS_SET,
  ORGAN_PANELS,
  TREND_BIOMARKERS,
  type MissingBiomarkersResponse,
  type Reading,
  type ReportDetail,
  type ReportSummary,
} from "@/lib/types";
import {
  EditorialHeader,
  StatusBadge,
  formatNumericValue,
  formatReferenceRange,
} from "./ui/DesignSystem";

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

type ViewMode = "cards" | "table" | "panel";
type StatusFilter = "all" | "attention" | "normal" | "unknown";

interface ReportBreakdownTabProps {
  reports: ReportSummary[];
  activeReport: ReportDetail | null;
  isLoading: boolean;
  isUploadingInBackground?: boolean;
  uploadingCount?: number;
  isDeleting: boolean;
  errorMessage: string | null;
  justUploadedReportId: number | null;
  uploadDurationSec?: number | null;
  onDismissUploadBanner: () => void;
  onRetryLoad: () => void;
  onSelectReport: (reportId: number) => void;
  onReportUpdated: (updated: ReportDetail) => void;
  onDeleteReport: (reportId: number) => void;
  onNavigateToUpload: () => void;
  onOpenTrend: (canonicalName: string) => void;
}

function RangeBarVisual({ reading }: { reading: Reading }) {
  if (reading.ref_min === null && reading.ref_max === null) {
    return (
      <div className="mt-3 rounded-lg bg-[#FAF9F4] px-3 py-2 text-[11px] text-[#6E7F7A]">
        Reference interval not specified on report
      </div>
    );
  }
  const min = reading.ref_min ?? 0;
  const max = reading.ref_max ?? Math.max(reading.value * 1.3, min * 1.5, 10);
  const span = Math.max(max - min, 1);
  const padMin = min >= 0 ? Math.max(0, min - span * 0.25) : min - span * 0.25;
  const padMax = max + span * 0.25;
  const total = Math.max(padMax - padMin, 1);
  const bandLeft = ((min - padMin) / total) * 100;
  const bandWidth = Math.max(8, ((max - min) / total) * 100);
  const markerPct = Math.min(
    96,
    Math.max(4, ((reading.value - padMin) / total) * 100)
  );
  const barColor =
    reading.status === "NORMAL"
      ? "bg-[#397F79]"
      : reading.status === "BORDERLINE"
        ? "bg-[#C4842D]"
        : reading.status === "CRITICAL"
          ? "bg-[#B94A48]"
          : "bg-[#C86D51]";

  return (
    <div className="mt-3">
      <div className="relative h-3 w-full overflow-hidden rounded-full border border-[#D8D4C5] bg-[#F3F0E5]">
        <div
          className="absolute inset-y-0 bg-[#A8C5AF]/55"
          style={{ left: `${bandLeft}%`, width: `${bandWidth}%` }}
        />
        <div
          className={`absolute top-1/2 h-3.5 w-3.5 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-white shadow ${barColor}`}
          style={{ left: `${markerPct}%` }}
        />
      </div>
      <div className="mt-1 flex justify-between font-mono text-[10px] text-[#6E7F7A] tabular-nums">
        <span>{formatReferenceRange(reading.ref_min, reading.ref_max, reading.unit)}</span>
      </div>
    </div>
  );
}

export function ReportBreakdownTab({
  reports,
  activeReport,
  isLoading,
  isUploadingInBackground = false,
  uploadingCount = 0,
  isDeleting,
  errorMessage,
  justUploadedReportId,
  uploadDurationSec,
  onDismissUploadBanner,
  onRetryLoad,
  onSelectReport,
  onReportUpdated,
  onDeleteReport,
  onNavigateToUpload,
  onOpenTrend,
}: ReportBreakdownTabProps) {
  const [viewMode, setViewMode] = useState<ViewMode>("cards");
  const [statusFilter, setStatusFilter] = useState<StatusFilter>("all");
  const [searchQuery, setSearchQuery] = useState("");
  const [expandedKeys, setExpandedKeys] = useState<Record<string, boolean>>({});
  const [confirmDeleteId, setConfirmDeleteId] = useState<number | null>(null);
  const [fhirBusy, setFhirBusy] = useState(false);
  const [editingReading, setEditingReading] = useState<Reading | null>(null);
  const [provenanceReading, setProvenanceReading] = useState<Reading | null>(null);
  const [tagInput, setTagInput] = useState("");
  const [editValue, setEditValue] = useState("");
  const [editUnit, setEditUnit] = useState("");
  const [editMin, setEditMin] = useState("");
  const [editMax, setEditMax] = useState("");
  const [savingEdit, setSavingEdit] = useState(false);
  const [missingData, setMissingData] =
    useState<MissingBiomarkersResponse | null>(null);

  useEffect(() => {
    let cancelled = false;
    const reportId = activeReport?.report_id;
    if (!reportId) return;
    fetchMissingBiomarkers(reportId)
      .then((res) => {
        if (!cancelled) setMissingData(res);
      })
      .catch(() => {
        if (!cancelled) setMissingData(null);
      });
    return () => {
      cancelled = true;
    };
  }, [activeReport?.report_id]);

  const sortedReadings = useMemo(() => {
    const list = activeReport?.readings ?? [];
    const q = searchQuery.trim().toLowerCase();
    return list
      .map((reading, idx) => ({
        reading,
        rowKey: `${reading.canonical_name}-${reading.id ?? idx}`,
      }))
      .filter(({ reading }) => {
        if (
          statusFilter === "attention" &&
          !FLAGGED_STATUS_SET.has(reading.status)
        ) {
          return false;
        }
        if (statusFilter === "normal" && reading.status !== "NORMAL") {
          return false;
        }
        if (statusFilter === "unknown" && reading.status !== "UNKNOWN") {
          return false;
        }
        if (!q) return true;
        return (
          reading.display_name.toLowerCase().includes(q) ||
          reading.raw_name.toLowerCase().includes(q) ||
          reading.canonical_name.toLowerCase().includes(q) ||
          (reading.panel ?? "").toLowerCase().includes(q)
        );
      })
      .sort(
        (a, b) =>
          (STATUS_SORT_ORDER[a.reading.status] ?? 9) -
          (STATUS_SORT_ORDER[b.reading.status] ?? 9)
      );
  }, [activeReport, searchQuery, statusFilter]);

  const defaultExpandedKey = useMemo(() => {
    const firstFlagged = sortedReadings.find(({ reading }) =>
      FLAGGED_STATUS_SET.has(reading.status)
    );
    return firstFlagged?.rowKey ?? null;
  }, [sortedReadings]);

  const panelGroups = useMemo(() => {
    const map = new Map<string, typeof sortedReadings>();
    for (const panel of ORGAN_PANELS) map.set(panel, []);
    for (const item of sortedReadings) {
      const panel = item.reading.panel || "Other / Ratios";
      if (!map.has(panel)) map.set(panel, []);
      map.get(panel)!.push(item);
    }
    return Array.from(map.entries()).filter(([, items]) => items.length > 0);
  }, [sortedReadings]);

  function openEditModal(reading: Reading) {
    setEditingReading(reading);
    setEditValue(String(reading.value));
    setEditUnit(reading.unit);
    setEditMin(reading.ref_min !== null ? String(reading.ref_min) : "");
    setEditMax(reading.ref_max !== null ? String(reading.ref_max) : "");
  }

  async function submitEdit(e: React.FormEvent) {
    e.preventDefault();
    if (!activeReport || !editingReading?.id) return;
    const parsedVal = Number(editValue);
    if (!Number.isFinite(parsedVal)) return;
    setSavingEdit(true);
    try {
      const updated = await correctReportReading(
        activeReport.report_id,
        editingReading.id,
        {
          value: parsedVal,
          unit: editUnit.trim(),
          ref_min: editMin.trim() ? Number(editMin) : null,
          ref_max: editMax.trim() ? Number(editMax) : null,
        }
      );
      onReportUpdated(updated);
      setEditingReading(null);
    } finally {
      setSavingEdit(false);
    }
  }

  async function handleDownloadFhir() {
    if (!activeReport) return;
    setFhirBusy(true);
    try {
      const bundle = await fetchReportFhirBundle(activeReport.report_id);
      const blob = new Blob([JSON.stringify(bundle, null, 2)], {
        type: "application/fhir+json",
      });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `meditrack-fhir-report-${activeReport.report_id}.json`;
      a.click();
      URL.revokeObjectURL(url);
    } finally {
      setFhirBusy(false);
    }
  }

  if (isLoading) {
    return (
      <div className="space-y-4">
        <div className="h-24 animate-pulse rounded-2xl border border-[#D8D4C5] bg-white" />
        <div className="h-64 animate-pulse rounded-2xl border border-[#D8D4C5] bg-white" />
      </div>
    );
  }

  if (errorMessage) {
    return (
      <div className="rounded-2xl border border-[#B94A48]/40 bg-[#FBEAEA] p-6 text-sm text-[#9A2F2E]">
        <p className="font-semibold">Unable to load report</p>
        <p className="mt-1">{errorMessage}</p>
        <button
          type="button"
          onClick={onRetryLoad}
          className="mt-4 rounded-full bg-[#B94A48] px-4 py-2 text-xs font-semibold text-white"
        >
          Retry
        </button>
      </div>
    );
  }

  if (!activeReport || reports.length === 0) {
    if (isUploadingInBackground) {
      return (
        <div className="med-card rounded-2xl p-10 text-center">
          <div className="mx-auto h-8 w-8 animate-spin rounded-full border-2 border-[#244B43] border-t-transparent" />
          <h2 className="mt-4 font-editorial text-xl font-bold text-[#244B43]">
            Analyzing {uploadingCount > 0 ? uploadingCount : "your"} uploaded report{uploadingCount === 1 ? "" : "s"}…
          </h2>
          <p className="mt-1 text-sm text-[#4A5D58]">
            Extraction and deterministic clinical scoring are running in the background. Results will appear here automatically as each report completes.
          </p>
          <button
            type="button"
            onClick={onNavigateToUpload}
            className="mt-5 inline-flex items-center gap-2 rounded-full border border-[#2B3F39]/30 bg-white px-5 py-2.5 text-xs font-semibold text-[#244B43] hover:bg-[#F3F0E5]"
          >
            <span>View Upload Queue</span>
            <ArrowRight className="h-4 w-4" />
          </button>
        </div>
      );
    }
    return (
      <div className="med-card rounded-2xl p-10 text-center">
        <FileText className="mx-auto h-8 w-8 text-[#6E7F7A]" />
        <h2 className="mt-3 font-editorial text-xl font-bold text-[#244B43]">
          No laboratory reports uploaded yet
        </h2>
        <p className="mt-1 text-sm text-[#4A5D58]">
          Upload your first PDF or scanned lab report to view deterministic
          clinical scoring and guidance.
        </p>
        <button
          type="button"
          onClick={onNavigateToUpload}
          className="mt-5 inline-flex items-center gap-2 rounded-full bg-[#244B43] px-5 py-2.5 text-xs font-semibold text-white"
        >
          <span>Upload Lab Report</span>
          <ArrowRight className="h-4 w-4" />
        </button>
      </div>
    );
  }

  const total = Math.max(activeReport.readings.length, 1);
  const normalCount = activeReport.readings.filter(
    (r) => r.status === "NORMAL"
  ).length;
  const borderlineCount = activeReport.readings.filter(
    (r) => r.status === "BORDERLINE"
  ).length;
  const outCount = activeReport.readings.filter((r) =>
    ["CRITICAL", "HIGH", "LOW"].includes(r.status)
  ).length;
  const unknownCount = activeReport.readings.filter(
    (r) => r.status === "UNKNOWN"
  ).length;

  const summaryBars = [
    {
      label: "Within Range",
      pct: Math.round((normalCount / total) * 100),
      color: "bg-[#244B43]",
    },
    {
      label: "Borderline",
      pct: Math.round((borderlineCount / total) * 100),
      color: "bg-[#C4842D]",
    },
    {
      label: "Out of Range",
      pct: Math.round((outCount / total) * 100),
      color: "bg-[#B94A48]",
    },
    {
      label: "Unclassified",
      pct: Math.round((unknownCount / total) * 100),
      color: "bg-[#9CA3AF]",
    },
  ];

  const renderTable = (items: typeof sortedReadings) => (
    <div className="w-full">
      {/* Desktop & Tablet: 100% container-fit table with zero horizontal clipping */}
      <div className="hidden md:block">
        <table className="w-full table-fixed border-collapse text-left text-sm">
          <thead>
            <tr className="border-b border-[#E4E0D3] bg-[#F3F0E5] text-[11px] font-semibold uppercase tracking-wider text-[#4A5D58]">
              <th className="w-[31%] px-3 py-3">Biomarker</th>
              <th className="w-[14%] px-2.5 py-3">Measured</th>
              <th className="w-[17%] px-2.5 py-3">Reference Interval</th>
              <th className="w-[13%] px-2.5 py-3">Status</th>
              <th className="w-[25%] px-3 py-3 text-right no-print">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[#E4E0D3] bg-white">
            {items.map(({ reading, rowKey }) => {
              const hasNotes =
                FLAGGED_STATUS_SET.has(reading.status) &&
                (Boolean(reading.explanation) ||
                  reading.doctor_questions.length > 0);
              const isExpanded =
                rowKey in expandedKeys
                  ? Boolean(expandedKeys[rowKey])
                  : rowKey === defaultExpandedKey;
              return (
                <Fragment key={rowKey}>
                  <tr className="transition-colors hover:bg-[#FAF9F4]">
                    <td className="px-3 py-3 align-top">
                      <div className="flex items-start gap-1.5 min-w-0">
                        {hasNotes ? (
                          <button
                            type="button"
                            onClick={() =>
                              setExpandedKeys((prev) => ({
                                ...prev,
                                [rowKey]: !isExpanded,
                              }))
                            }
                            className="mt-0.5 shrink-0 text-[#6E7F7A] hover:text-[#1A2E29] no-print"
                            aria-label={`Toggle details for ${reading.display_name}`}
                          >
                            {isExpanded ? (
                              <ChevronDown className="h-4 w-4" />
                            ) : (
                              <ChevronRight className="h-4 w-4" />
                            )}
                          </button>
                        ) : (
                          <span className="w-4 shrink-0" />
                        )}
                        <div className="min-w-0">
                          <p className="font-semibold text-[#1A2E29] break-words">
                            {reading.display_name}
                          </p>
                          <p className="text-xs text-[#6E7F7A] break-words">
                            Raw: {reading.raw_name}
                            {reading.loinc_code
                              ? ` · LOINC ${reading.loinc_code}`
                              : ""}
                            {typeof reading.extraction_confidence === "number"
                              ? ` · Conf ${Math.round(
                                  reading.extraction_confidence * 100
                                )}%`
                              : ""}
                          </p>
                          {reading.is_user_corrected && (
                            <span className="mt-1 inline-flex items-center gap-1 rounded-full bg-[#E2EEE6] px-2 py-0.5 text-[10px] font-medium text-[#244B43]">
                              <CheckCircle2 className="h-3 w-3" />
                              User Verified
                            </span>
                          )}
                        </div>
                      </div>
                    </td>
                    <td className="px-2.5 py-3 align-top font-mono text-xs sm:text-sm font-semibold text-[#1A2E29] tabular-nums break-words">
                      {formatNumericValue(reading.value)} {reading.unit}
                    </td>
                    <td className="px-2.5 py-3 align-top font-mono text-xs text-[#4A5D58] tabular-nums break-words">
                      {formatReferenceRange(
                        reading.ref_min,
                        reading.ref_max,
                        reading.unit
                      )}
                    </td>
                    <td className="px-2.5 py-3 align-top">
                      <StatusBadge status={reading.status} />
                    </td>
                    <td className="px-3 py-3 align-top text-right no-print">
                      <div className="flex flex-wrap items-center justify-end gap-1">
                        <button
                          type="button"
                          onClick={() => setProvenanceReading(reading)}
                          className="rounded-full border border-[#D8D4C5] px-2.5 py-1 text-[11px] font-medium text-[#244B43] hover:bg-[#F3F0E5]"
                        >
                          Provenance
                        </button>
                        {reading.id && (
                          <button
                            type="button"
                            onClick={() => openEditModal(reading)}
                            className="inline-flex items-center gap-1 rounded-full border border-[#D8D4C5] px-2.5 py-1 text-[11px] font-medium text-[#4A5D58] hover:bg-[#F3F0E5]"
                          >
                            <Edit3 className="h-3 w-3" />
                            <span>Verify</span>
                          </button>
                        )}
                        {TREND_SUPPORTED_SET.has(reading.canonical_name) && (
                          <button
                            type="button"
                            onClick={() => onOpenTrend(reading.canonical_name)}
                            className="rounded-full border border-[#397F79]/30 bg-[#DCEDEA] px-2.5 py-1 text-[11px] font-semibold text-[#244B43]"
                          >
                            Trend
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                  {hasNotes && isExpanded && (
                    <tr className="bg-[#FAF9F4] print-atomic">
                      <td colSpan={5} className="px-4 py-3">
                        <div className="rounded-xl border border-[#E4E0D3] bg-white p-3.5 text-xs text-[#4A5D58]">
                          {reading.explanation && (
                            <p className="leading-relaxed text-[#1A2E29]">
                              {reading.explanation}
                            </p>
                          )}
                          {reading.doctor_questions.length > 0 && (
                            <div className="mt-2 border-t border-[#E4E0D3] pt-2">
                              <p className="font-semibold text-[#244B43]">
                                Questions for your doctor:
                              </p>
                              <ul className="mt-1 list-disc space-y-1 pl-4">
                                {reading.doctor_questions.map((q, qi) => (
                                  <li key={qi}>{q}</li>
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
          </tbody>
        </table>
      </div>

      {/* Mobile: Stacked cards so nothing clips horizontally */}
      <div className="divide-y divide-[#E4E0D3] bg-white md:hidden">
        {items.map(({ reading, rowKey }) => {
          const hasNotes =
            FLAGGED_STATUS_SET.has(reading.status) &&
            (Boolean(reading.explanation) ||
              reading.doctor_questions.length > 0);
          const isExpanded =
            rowKey in expandedKeys
              ? Boolean(expandedKeys[rowKey])
              : rowKey === defaultExpandedKey;
          return (
            <div key={rowKey} className="space-y-2.5 p-3.5">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <p className="font-semibold text-sm text-[#1A2E29]">
                    {reading.display_name}
                  </p>
                  <p className="text-[11px] text-[#6E7F7A]">
                    Raw: {reading.raw_name}
                    {reading.loinc_code ? ` · LOINC ${reading.loinc_code}` : ""}
                  </p>
                </div>
                <StatusBadge status={reading.status} />
              </div>
              <div className="flex flex-wrap items-baseline justify-between gap-2 text-xs">
                <span className="font-mono font-semibold text-[#1A2E29]">
                  {formatNumericValue(reading.value)} {reading.unit}
                </span>
                <span className="font-mono text-[#4A5D58]">
                  Ref:{" "}
                  {formatReferenceRange(
                    reading.ref_min,
                    reading.ref_max,
                    reading.unit
                  )}
                </span>
              </div>
              <div className="flex flex-wrap items-center gap-1.5 no-print">
                {hasNotes && (
                  <button
                    type="button"
                    onClick={() =>
                      setExpandedKeys((prev) => ({
                        ...prev,
                        [rowKey]: !isExpanded,
                      }))
                    }
                    className="rounded-full border border-[#D8D4C5] px-2.5 py-1 text-[11px] font-medium text-[#244B43]"
                  >
                    {isExpanded ? "Hide Notes" : "View Notes"}
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setProvenanceReading(reading)}
                  className="rounded-full border border-[#D8D4C5] px-2.5 py-1 text-[11px] font-medium text-[#244B43]"
                >
                  Provenance
                </button>
                {reading.id && (
                  <button
                    type="button"
                    onClick={() => openEditModal(reading)}
                    className="inline-flex items-center gap-1 rounded-full border border-[#D8D4C5] px-2.5 py-1 text-[11px] font-medium text-[#4A5D58]"
                  >
                    <Edit3 className="h-3 w-3" />
                    <span>Verify</span>
                  </button>
                )}
                {TREND_SUPPORTED_SET.has(reading.canonical_name) && (
                  <button
                    type="button"
                    onClick={() => onOpenTrend(reading.canonical_name)}
                    className="rounded-full border border-[#397F79]/30 bg-[#DCEDEA] px-2.5 py-1 text-[11px] font-semibold text-[#244B43]"
                  >
                    Trend
                  </button>
                )}
              </div>
              {hasNotes && isExpanded && (
                <div className="rounded-xl border border-[#E4E0D3] bg-[#FAF9F4] p-3 text-xs text-[#4A5D58]">
                  {reading.explanation && (
                    <p className="leading-relaxed text-[#1A2E29]">
                      {reading.explanation}
                    </p>
                  )}
                  {reading.doctor_questions.length > 0 && (
                    <div className="mt-2 border-t border-[#E4E0D3] pt-2">
                      <p className="font-semibold text-[#244B43]">
                        Questions for your doctor:
                      </p>
                      <ul className="mt-1 list-disc space-y-1 pl-4">
                        {reading.doctor_questions.map((q, qi) => (
                          <li key={qi}>{q}</li>
                        ))}
                      </ul>
                    </div>
                  )}
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );

  return (
    <div className="space-y-6">
      {justUploadedReportId === activeReport.report_id && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[#244B43]/30 bg-[#E2EEE6] px-4 py-3 text-sm text-[#244B43] no-print">
          <span>
            Report analyzed and scored deterministically
            {uploadDurationSec ? ` in ${uploadDurationSec}s` : ""}.
          </span>
          <button
            type="button"
            onClick={onDismissUploadBanner}
            className="text-xs font-semibold underline"
          >
            Dismiss
          </button>
        </div>
      )}

      <EditorialHeader
        title="Biomarkers & Lab Results"
        subtitle={`${activeReport.lab_name} · Report Date: ${activeReport.report_date} · Quality Score: ${activeReport.quality_score ?? 100}/100${activeReport.provider_used ? ` · Analyzed via ${PROVIDER_LABELS[activeReport.provider_used] ?? activeReport.provider_used}` : ""}`}
        actions={
          <div className="flex flex-wrap items-center gap-2 no-print">
            <select
              aria-label="Select report"
              value={activeReport.report_id}
              onChange={(e) => onSelectReport(Number(e.target.value))}
              className="rounded-full border border-[#D8D4C5] bg-white px-3.5 py-1.5 text-xs font-medium text-[#1A2E29]"
            >
              {reports.map((rep) => (
                <option key={rep.report_id} value={rep.report_id}>
                  {rep.report_date} · {rep.lab_name}
                </option>
              ))}
            </select>
            <a
              href={`${API_BASE_URL}/api/reports/${activeReport.report_id}/csv`}
              className="inline-flex items-center gap-1.5 rounded-full border border-[#D8D4C5] bg-white px-3.5 py-1.5 text-xs font-medium text-[#1A2E29] hover:bg-[#F3F0E5]"
            >
              <Download className="h-3.5 w-3.5" />
              <span>CSV</span>
            </a>
            <button
              type="button"
              disabled={fhirBusy}
              onClick={handleDownloadFhir}
              className="inline-flex items-center gap-1.5 rounded-full border border-[#D8D4C5] bg-white px-3.5 py-1.5 text-xs font-medium text-[#1A2E29] hover:bg-[#F3F0E5]"
            >
              <Download className="h-3.5 w-3.5" />
              <span>{fhirBusy ? "Exporting…" : "FHIR R4"}</span>
            </button>
            <button
              type="button"
              onClick={() => window.print()}
              className="inline-flex items-center gap-1.5 rounded-full border border-[#D8D4C5] bg-white px-3.5 py-1.5 text-xs font-medium text-[#1A2E29] hover:bg-[#F3F0E5]"
            >
              <Printer className="h-3.5 w-3.5" />
              <span>Print</span>
            </button>
            {confirmDeleteId === activeReport.report_id ? (
              <button
                type="button"
                disabled={isDeleting}
                onClick={() => {
                  onDeleteReport(activeReport.report_id);
                  setConfirmDeleteId(null);
                }}
                className="rounded-full bg-[#B94A48] px-3.5 py-1.5 text-xs font-semibold text-white"
              >
                Confirm Delete
              </button>
            ) : (
              <button
                type="button"
                onClick={() => setConfirmDeleteId(activeReport.report_id)}
                className="inline-flex items-center gap-1 rounded-full border border-[#B94A48]/40 bg-[#FBEAEA] px-3 py-1.5 text-xs font-medium text-[#9A2F2E]"
              >
                <Trash2 className="h-3.5 w-3.5" />
              </button>
            )}
          </div>
        }
      />

      {activeReport.verification_status === "needs_review" && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[#C4842D]/40 bg-[#F7EEDB] p-4 text-xs text-[#8F5B14] no-print">
          <div className="space-y-1">
            <p className="flex items-center gap-1.5 font-semibold">
              <ShieldAlert className="h-4 w-4" />
              Human Verification Recommended (Quality Score:{" "}
              {activeReport.quality_score}/100)
            </p>
            {(activeReport.quality_issues ?? []).slice(0, 3).map((iss, idx) => (
              <p key={idx}>• {iss.message}</p>
            ))}
          </div>
          <button
            type="button"
            onClick={async () => {
              const updated = await verifyReport(activeReport.report_id);
              onReportUpdated(updated);
            }}
            className="rounded-full bg-[#8F5B14] px-4 py-1.5 text-xs font-semibold text-white"
          >
            Mark Verified
          </button>
        </div>
      )}

      {activeReport.critical_alerts.length > 0 && (
        <div className="rounded-2xl border border-[#B94A48]/40 bg-[#FBEAEA] p-4 text-sm text-[#9A2F2E]">
          <p className="flex items-center gap-2 font-semibold">
            <AlertTriangle className="h-4 w-4" />
            Critical Thresholds Detected — Prompt Medical Review Recommended
          </p>
          <ul className="mt-2 list-disc space-y-1 pl-5 text-xs">
            {activeReport.critical_alerts.map((alert, idx) => (
              <li key={idx}>{alert}</li>
            ))}
          </ul>
        </div>
      )}

      {/* Report Tags Bar */}
      <div className="flex flex-wrap items-center gap-2 no-print">
        {(activeReport.tags ?? []).map((t) => (
          <span
            key={t}
            className="inline-flex items-center gap-1 rounded-full border border-[#2B3F39]/25 bg-[#E9DFC9] px-3 py-1 text-xs font-medium text-[#1A2E29]"
          >
            <span>#{t}</span>
            <button
              type="button"
              onClick={async () => {
                const updated = await updateReportTags(
                  activeReport.report_id,
                  (activeReport.tags ?? []).filter((x) => x !== t)
                );
                onReportUpdated(updated);
              }}
              className="ml-1 text-[#6E7F7A] hover:text-[#B94A48]"
            >
              ×
            </button>
          </span>
        ))}
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            if (!tagInput.trim()) return;
            const nextTags = [...(activeReport.tags ?? []), tagInput.trim()];
            const updated = await updateReportTags(activeReport.report_id, nextTags);
            onReportUpdated(updated);
            setTagInput("");
          }}
          className="inline-flex items-center gap-1.5"
        >
          <input
            type="text"
            value={tagInput}
            onChange={(e) => setTagInput(e.target.value)}
            placeholder="+ Add report tag (e.g. Fasting)"
            className="rounded-full border border-[#D8D4C5] bg-white px-3 py-1 text-xs"
          />
          {tagInput.trim() && (
            <button
              type="submit"
              className="rounded-full bg-[#244B43] px-3 py-1 text-xs font-semibold text-white"
            >
              Save
            </button>
          )}
        </form>
      </div>

      {/* Lifeforce-Inspired 2-Column Layout: Left Summary Sidebar + Right Biomarkers */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <aside className="space-y-4 lg:col-span-3">
          <div className="med-card-outlined rounded-2xl p-4">
            <p className="text-[11px] font-bold uppercase tracking-wider text-[#6E7F7A]">
              Chart Key
            </p>
            <div className="mt-2.5 space-y-2 text-xs">
              <div className="flex items-center gap-2">
                <span className="h-3 w-3 rounded bg-[#244B43]" />
                <span>Within Reference Range</span>
              </div>
              <div className="flex items-center gap-2">
                <span className="h-3 w-3 rounded bg-[#C4842D]" />
                <span>Borderline (5% Edge)</span>
              </div>
              <div className="flex items-center gap-2">
                <span className="h-3 w-3 rounded bg-[#B94A48]" />
                <span>Out of Range / Critical</span>
              </div>
            </div>

            <div className="mt-5 border-t border-[#E4E0D3] pt-4">
              <p className="text-[11px] font-bold uppercase tracking-wider text-[#6E7F7A]">
                Biomarker Summary
              </p>
              <p className="mt-1 text-xs text-[#4A5D58]">
                {summaryBars[0].pct}% of {activeReport.readings.length} markers
                are within the laboratory&apos;s reference range.
              </p>
              <div className="mt-3 space-y-2.5">
                {summaryBars.map((bar) => (
                  <div key={bar.label} className="space-y-1 text-[11px]">
                    <div className="flex justify-between">
                      <span className="text-[#4A5D58]">{bar.label}</span>
                      <span className="font-mono font-semibold text-[#1A2E29] tabular-nums">
                        {bar.pct}%
                      </span>
                    </div>
                    <div className="h-2 w-full overflow-hidden rounded-full bg-[#F3F0E5]">
                      <div
                        className={`h-full rounded-full ${bar.color}`}
                        style={{ width: `${bar.pct}%` }}
                      />
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>

          {(activeReport.clinical_summary ?? []).length > 0 && (
            <div className="rounded-2xl border border-[#2B3F39]/25 bg-[#DCEDEA] p-4 text-xs text-[#1A2E29]">
              <p className="font-semibold text-[#244B43]">
                Cross-Marker Overview
              </p>
              <ul className="mt-1.5 list-disc space-y-1 pl-4 text-[#4A5D58]">
                {activeReport.clinical_summary!.map((b, i) => (
                  <li key={i}>{b}</li>
                ))}
              </ul>
            </div>
          )}
        </aside>

        <div className="space-y-5 lg:col-span-9">
          {/* Filter & View Bar */}
          <div className="flex flex-wrap items-center justify-between gap-3 no-print">
            <div className="relative flex-1 min-w-48">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#6E7F7A]" />
              <input
                type="search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search biomarkers or panels…"
                className="w-full rounded-full border border-[#D8D4C5] bg-white py-2 pl-9 pr-4 text-xs text-[#1A2E29]"
              />
            </div>
            <div className="flex flex-wrap items-center gap-1.5">
              {(["all", "attention", "normal", "unknown"] as StatusFilter[]).map(
                (f) => (
                  <button
                    key={f}
                    type="button"
                    onClick={() => setStatusFilter(f)}
                    className={`rounded-full border px-3 py-1.5 text-xs font-medium capitalize ${
                      statusFilter === f
                        ? "border-[#244B43] bg-[#244B43] text-white"
                        : "border-[#D8D4C5] bg-white text-[#4A5D58]"
                    }`}
                  >
                    {f}
                  </button>
                )
              )}
              <button
                type="button"
                onClick={() =>
                  setViewMode((m) =>
                    m === "cards" ? "table" : m === "table" ? "panel" : "cards"
                  )
                }
                className="inline-flex items-center gap-1.5 rounded-full border border-[#D8D4C5] bg-white px-3 py-1.5 text-xs font-medium text-[#1A2E29]"
              >
                {viewMode === "cards" ? (
                  <LayoutGrid className="h-3.5 w-3.5" />
                ) : (
                  <Table2 className="h-3.5 w-3.5" />
                )}
                <span>
                  View:{" "}
                  {viewMode === "cards"
                    ? "Cards"
                    : viewMode === "table"
                      ? "Table"
                      : "Panels"}
                </span>
              </button>
            </div>
          </div>

          {viewMode === "cards" ? (
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
              {sortedReadings.map(({ reading, rowKey }) => {
                const hasNotes =
                  FLAGGED_STATUS_SET.has(reading.status) &&
                  (Boolean(reading.explanation) ||
                    reading.doctor_questions.length > 0);
                const isExpanded =
                  rowKey in expandedKeys
                    ? Boolean(expandedKeys[rowKey])
                    : rowKey === defaultExpandedKey;
                return (
                  <div
                    key={rowKey}
                    className="med-card-outlined rounded-2xl p-4 transition-shadow hover:shadow-md"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <p className="font-display text-sm font-bold text-[#1A2E29]">
                          {reading.display_name}
                        </p>
                        <p className="text-[11px] text-[#6E7F7A]">
                          {reading.panel || "Other / Ratios"}
                          {reading.loinc_code
                            ? ` · LOINC ${reading.loinc_code}`
                            : ""}
                        </p>
                      </div>
                      <StatusBadge status={reading.status} />
                    </div>

                    <div className="mt-3 flex items-baseline justify-between">
                      <span className="font-mono text-2xl font-bold text-[#244B43] tabular-nums">
                        {formatNumericValue(reading.value)}{" "}
                        <span className="text-xs font-normal text-[#4A5D58]">
                          {reading.unit}
                        </span>
                      </span>
                      <div className="flex items-center gap-1.5 no-print">
                        <button
                          type="button"
                          onClick={() => setProvenanceReading(reading)}
                          className="rounded-full border border-[#D8D4C5] px-2 py-0.5 text-[11px] text-[#244B43] hover:bg-[#F3F0E5]"
                        >
                          Provenance
                        </button>
                        {reading.id && (
                          <button
                            type="button"
                            onClick={() => openEditModal(reading)}
                            className="rounded-full border border-[#D8D4C5] px-2 py-0.5 text-[11px] text-[#4A5D58] hover:bg-[#F3F0E5]"
                          >
                            Verify
                          </button>
                        )}
                        {TREND_SUPPORTED_SET.has(reading.canonical_name) && (
                          <button
                            type="button"
                            onClick={() => onOpenTrend(reading.canonical_name)}
                            className="rounded-full bg-[#DCEDEA] px-2.5 py-0.5 text-[11px] font-semibold text-[#244B43]"
                          >
                            Trend
                          </button>
                        )}
                      </div>
                    </div>

                    <RangeBarVisual reading={reading} />

                    {hasNotes && (
                      <div className="mt-3 border-t border-[#E4E0D3] pt-2.5">
                        <button
                          type="button"
                          onClick={() =>
                            setExpandedKeys((prev) => ({
                              ...prev,
                              [rowKey]: !isExpanded,
                            }))
                          }
                          className="flex w-full items-center justify-between text-xs font-semibold text-[#397F79]"
                        >
                          <span>Clinical Context & Questions</span>
                          {isExpanded ? (
                            <ChevronDown className="h-3.5 w-3.5" />
                          ) : (
                            <ChevronRight className="h-3.5 w-3.5" />
                          )}
                        </button>
                        {isExpanded && (
                          <div className="mt-2 space-y-2 text-xs text-[#4A5D58]">
                            {reading.explanation && <p>{reading.explanation}</p>}
                            {reading.doctor_questions.length > 0 && (
                              <ul className="list-disc space-y-1 pl-4 text-[#1A2E29]">
                                {reading.doctor_questions.map((q, qi) => (
                                  <li key={qi}>{q}</li>
                                ))}
                              </ul>
                            )}
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          ) : viewMode === "table" ? (
            <div className="med-card-outlined overflow-hidden rounded-2xl">
              {renderTable(sortedReadings)}
            </div>
          ) : (
            <div className="space-y-4">
              {panelGroups.map(([panelName, items]) => (
                <div
                  key={panelName}
                  className="med-card-outlined overflow-hidden rounded-2xl"
                >
                  <div className="border-b border-[#E4E0D3] bg-[#F3F0E5] px-4 py-2.5 text-xs font-bold text-[#244B43]">
                    {panelName} ({items.length})
                  </div>
                  {renderTable(items)}
                </div>
              ))}
            </div>
          )}

          {/* Calculated Indices */}
          {(activeReport.calculated_indices ?? []).length > 0 && (
            <div className="med-card-outlined rounded-2xl p-5">
              <h2 className="font-editorial text-lg font-bold text-[#244B43]">
                Calculated Clinical Indices
              </h2>
              <p className="text-xs text-[#6E7F7A]">
                Derived deterministically with explicit formula provenance; kept
                distinct from lab-measured results.
              </p>
              <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-3">
                {activeReport.calculated_indices!.map((idxItem) => (
                  <div
                    key={idxItem.canonical_name}
                    className="rounded-xl border border-[#E4E0D3] bg-[#FAF9F4] p-3"
                  >
                    <p className="text-xs font-semibold text-[#1A2E29]">
                      {idxItem.display_name}
                    </p>
                    <p className="mt-1 font-mono text-lg font-bold text-[#244B43] tabular-nums">
                      {idxItem.value} {idxItem.unit}
                    </p>
                    <p className="mt-1 text-[11px] text-[#6E7F7A]">
                      Formula: {idxItem.formula}
                    </p>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Missing Biomarkers */}
          {missingData && missingData.missing_count > 0 && (
            <div className="med-card rounded-2xl p-5 no-print">
              <h2 className="font-editorial text-lg font-bold text-[#244B43]">
                Absent From This Report ({missingData.missing_count})
              </h2>
              <p className="text-xs text-[#6E7F7A]">
                Biomarkers present in earlier reports that do not appear here
                (absence does not imply normal).
              </p>
              <div className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-3">
                {missingData.missing_biomarkers.map((m) => (
                  <div
                    key={m.canonical_name}
                    className="rounded-xl border border-[#E4E0D3] bg-[#FAF9F4] p-3 text-xs"
                  >
                    <p className="font-semibold text-[#1A2E29]">
                      {m.display_name}
                    </p>
                    <p className="mt-0.5 font-mono text-[11px] text-[#4A5D58]">
                      Last: {m.last_value} {m.unit} ({m.last_report_date})
                    </p>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>

      <p className="text-xs text-[#6E7F7A]">
        Educational Disclaimer: {activeReport.disclaimer}
      </p>

      {/* Explainable Clinical Data Provenance Modal */}
      {provenanceReading && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4">
          <div className="w-full max-w-lg space-y-4 rounded-2xl border border-[#2B3F39]/30 bg-[#F8F7F0] p-6 shadow-xl">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h3 className="font-editorial text-xl font-bold text-[#244B43]">
                  Clinical Data Provenance
                </h3>
                <p className="text-xs text-[#4A5D58]">
                  Auditable deterministic pipeline for {provenanceReading.display_name}
                </p>
              </div>
              <StatusBadge status={provenanceReading.status} />
            </div>

            <ol className="space-y-2.5 text-xs">
              <li className="rounded-xl border border-[#E4E0D3] bg-white p-3">
                <p className="font-semibold text-[#244B43]">1. Document Extraction</p>
                <p className="mt-0.5 text-[#4A5D58]">
                  Raw Label: <span className="font-mono">{provenanceReading.raw_name}</span> · Source:{" "}
                  <span className="font-mono">{activeReport.source_type ?? "digital_pdf"}</span> · Confidence:{" "}
                  <span className="font-mono">
                    {Math.round((provenanceReading.extraction_confidence ?? 0.95) * 100)}%
                  </span>
                </p>
              </li>
              <li className="rounded-xl border border-[#E4E0D3] bg-white p-3">
                <p className="font-semibold text-[#244B43]">2. Canonical Normalization</p>
                <p className="mt-0.5 text-[#4A5D58]">
                  Key: <span className="font-mono">{provenanceReading.canonical_name}</span> · Panel:{" "}
                  {provenanceReading.panel ?? "Other / Ratios"}
                  {provenanceReading.loinc_code ? ` · LOINC ${provenanceReading.loinc_code}` : ""}
                </p>
              </li>
              <li className="rounded-xl border border-[#E4E0D3] bg-white p-3">
                <p className="font-semibold text-[#244B43]">3. Canonical Measurement & Bounds</p>
                <p className="mt-0.5 font-mono text-[#1A2E29]">
                  {formatNumericValue(provenanceReading.value)} {provenanceReading.unit} (Ref:{" "}
                  {formatReferenceRange(
                    provenanceReading.ref_min,
                    provenanceReading.ref_max,
                    provenanceReading.unit
                  )}
                  )
                </p>
              </li>
              <li className="rounded-xl border border-[#2B3F39]/25 bg-[#E2EEE6] p-3">
                <p className="font-semibold text-[#244B43]">
                  4. Deterministic Evaluation (Rule {provenanceReading.rule_version ?? "2026.12.0"})
                </p>
                <p className="mt-0.5 text-[#1A2E29]">
                  {provenanceReading.status_reason ||
                    `Status ${provenanceReading.status} computed strictly in Python Decimal math.`}
                </p>
              </li>
            </ol>

            <div className="flex justify-end">
              <button
                type="button"
                onClick={() => setProvenanceReading(null)}
                className="rounded-full bg-[#244B43] px-5 py-1.5 text-xs font-semibold text-white"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Verify/Edit Modal */}
      {editingReading && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4">
          <form
            onSubmit={submitEdit}
            className="w-full max-w-md space-y-4 rounded-2xl border border-[#2B3F39]/30 bg-[#F8F7F0] p-6 shadow-xl"
          >
            <h3 className="font-editorial text-xl font-bold text-[#244B43]">
              Verify / Correct {editingReading.display_name}
            </h3>
            <p className="text-xs text-[#4A5D58]">
              Original extracted values are preserved in the audit trail. Status
              will be recomputed deterministically.
            </p>
            <div className="grid grid-cols-2 gap-3">
              <label className="text-xs font-medium text-[#4A5D58]">
                Value
                <input
                  type="number"
                  step="any"
                  required
                  value={editValue}
                  onChange={(e) => setEditValue(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-[#D8D4C5] bg-white px-3 py-1.5 text-sm"
                />
              </label>
              <label className="text-xs font-medium text-[#4A5D58]">
                Unit
                <input
                  type="text"
                  value={editUnit}
                  onChange={(e) => setEditUnit(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-[#D8D4C5] bg-white px-3 py-1.5 text-sm"
                />
              </label>
              <label className="text-xs font-medium text-[#4A5D58]">
                Ref Min
                <input
                  type="number"
                  step="any"
                  value={editMin}
                  onChange={(e) => setEditMin(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-[#D8D4C5] bg-white px-3 py-1.5 text-sm"
                />
              </label>
              <label className="text-xs font-medium text-[#4A5D58]">
                Ref Max
                <input
                  type="number"
                  step="any"
                  value={editMax}
                  onChange={(e) => setEditMax(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-[#D8D4C5] bg-white px-3 py-1.5 text-sm"
                />
              </label>
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setEditingReading(null)}
                className="rounded-full border border-[#D8D4C5] bg-white px-4 py-1.5 text-xs font-medium text-[#4A5D58]"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={savingEdit}
                className="rounded-full bg-[#244B43] px-5 py-1.5 text-xs font-semibold text-white"
              >
                {savingEdit ? "Saving…" : "Save & Re-Evaluate"}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
