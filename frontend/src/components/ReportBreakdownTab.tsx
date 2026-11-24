"use client";

import {
  FLAGGED_STATUS_SET,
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

interface ReportBreakdownTabProps {
  reports: ReportSummary[];
  activeReport: ReportDetail | null;
  isLoading: boolean;
  errorMessage: string | null;
  onSelectReport: (reportId: number) => void;
  onNavigateToUpload: () => void;
  onOpenTrend: (canonicalName: string) => void;
}

export function ReportBreakdownTab({
  reports,
  activeReport,
  isLoading,
  errorMessage,
  onSelectReport,
  onNavigateToUpload,
  onOpenTrend,
}: ReportBreakdownTabProps) {
  if (reports.length === 0 && !activeReport && !isLoading) {
    return (
      <section className="mx-auto max-w-2xl rounded-2xl border border-slate-200 bg-white p-8 text-center shadow-sm">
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
      </section>
    );
  }

  const flaggedReadings: Reading[] = [];
  const routineReadings: Reading[] = [];

  if (activeReport) {
    const sorted = [...activeReport.readings].sort(
      (a, b) =>
        (STATUS_SORT_ORDER[a.status] ?? 99) -
        (STATUS_SORT_ORDER[b.status] ?? 99)
    );
    for (const reading of sorted) {
      if (FLAGGED_STATUS_SET.has(reading.status)) {
        flaggedReadings.push(reading);
      } else {
        routineReadings.push(reading);
      }
    }
  }

  return (
    <section aria-labelledby="breakdown-heading" className="space-y-6">
      <div className="flex flex-col justify-between gap-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:flex-row sm:items-center">
        <div>
          <h2
            id="breakdown-heading"
            className="text-lg font-semibold text-slate-900"
          >
            Report Breakdown
          </h2>
          <p className="text-xs text-slate-500">
            Select a stored report to inspect deterministic status flags and
            reference intervals.
          </p>
        </div>

        <div className="flex items-center gap-3">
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
              const id = Number(e.target.value);
              if (!Number.isNaN(id)) onSelectReport(id);
            }}
            disabled={isLoading || reports.length === 0}
            className="rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 shadow-xs focus:border-teal-600 focus:outline-none focus:ring-2 focus:ring-teal-600/20"
          >
            {reports.map((item) => (
              <option key={item.report_id} value={item.report_id}>
                {item.report_date} — {item.lab_name} ({item.flagged_count}{" "}
                flagged)
              </option>
            ))}
          </select>
        </div>
      </div>

      {errorMessage && (
        <div
          role="alert"
          className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800"
        >
          {errorMessage}
        </div>
      )}

      {isLoading && (
        <div className="rounded-2xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-600 shadow-sm">
          Loading report breakdown...
        </div>
      )}

      {!isLoading && activeReport && (
        <>
          <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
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
              className="rounded-2xl border-2 border-red-600 bg-red-50 p-5 text-red-950 shadow-sm"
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

          <div className="space-y-4">
            <h4 className="text-base font-semibold text-slate-900">
              Flagged Readings ({flaggedReadings.length})
            </h4>

            {flaggedReadings.length === 0 ? (
              <div className="rounded-xl border border-emerald-200 bg-emerald-50/70 p-4 text-sm text-emerald-900">
                No readings in this report triggered CRITICAL, HIGH, LOW, or
                BORDERLINE flags.
              </div>
            ) : (
              <div className="grid gap-4 md:grid-cols-2">
                {flaggedReadings.map((reading, idx) => (
                  <article
                    key={`${reading.canonical_name}-${idx}`}
                    className={`rounded-2xl border bg-white p-5 shadow-sm ${
                      reading.status === "CRITICAL"
                        ? "border-red-300 ring-1 ring-red-200"
                        : "border-slate-200"
                    }`}
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div>
                        <h5 className="text-base font-semibold text-slate-900">
                          {reading.display_name}
                        </h5>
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
                      <div className="mt-4 flex justify-end">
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
                ))}
              </div>
            )}
          </div>

          <div className="space-y-3">
            <h4 className="text-base font-semibold text-slate-900">
              Normal &amp; Unclassified Readings ({routineReadings.length})
            </h4>

            {routineReadings.length === 0 ? (
              <div className="rounded-xl border border-slate-200 bg-white p-4 text-sm text-slate-600">
                No NORMAL or UNKNOWN readings in this report.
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
                        Measured Value
                      </th>
                      <th scope="col" className="px-4 py-3">
                        Reference Range
                      </th>
                      <th scope="col" className="px-4 py-3">
                        Status
                      </th>
                      <th scope="col" className="px-4 py-3 text-right">
                        Trend
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {routineReadings.map((reading, idx) => (
                      <tr
                        key={`${reading.canonical_name}-${idx}`}
                        className="hover:bg-slate-50/70"
                      >
                        <td className="px-4 py-3">
                          <div className="font-medium text-slate-900">
                            {reading.display_name}
                          </div>
                          {reading.raw_name !== reading.display_name && (
                            <div className="text-xs text-slate-500">
                              Raw: {reading.raw_name}
                            </div>
                          )}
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
                        <td className="px-4 py-3 text-right">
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
