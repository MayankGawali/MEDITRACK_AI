"use client";

import { useEffect, useMemo, useState } from "react";
import {
  Area,
  CartesianGrid,
  ComposedChart,
  Line,
  ReferenceArea,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { fetchTrend } from "@/lib/api";
import {
  TREND_BIOMARKERS,
  type BiomarkerStatus,
  type TrendPoint,
  type TrendResponse,
} from "@/lib/types";
import {
  StatusBadge,
  formatNumericValue,
  formatReferenceRange,
} from "./StatusBadge";

interface ChartDatum extends TrendPoint {
  ref_range: [number, number] | null;
}

const DOT_COLOR_MAP: Record<BiomarkerStatus, string> = {
  CRITICAL: "#dc2626",
  HIGH: "#e11d48",
  LOW: "#0284c7",
  BORDERLINE: "#d97706",
  NORMAL: "#059669",
  UNKNOWN: "#64748b",
};

interface CustomDotProps {
  cx?: number;
  cy?: number;
  payload?: ChartDatum;
}

function StatusTrendDot({ cx, cy, payload }: CustomDotProps) {
  if (typeof cx !== "number" || typeof cy !== "number" || !payload) {
    return null;
  }
  const fill = DOT_COLOR_MAP[payload.status] ?? "#0f766e";
  return (
    <circle
      cx={cx}
      cy={cy}
      r={5}
      fill={fill}
      stroke="#ffffff"
      strokeWidth={2}
    />
  );
}

interface CustomTooltipProps {
  active?: boolean;
  payload?: ReadonlyArray<{ payload?: ChartDatum }>;
  unit: string;
}

function TrendTooltip({ active, payload, unit }: CustomTooltipProps) {
  if (!active || !payload || payload.length === 0) return null;
  const datum = payload.find((entry) => entry.payload)?.payload;
  if (!datum) return null;

  const hasUpperOnly = datum.ref_min === null && datum.ref_max !== null;
  const hasLowerOnly = datum.ref_min !== null && datum.ref_max === null;

  return (
    <div className="min-w-56 rounded-xl border border-slate-200 bg-white p-3.5 text-xs shadow-lg">
      <div className="flex items-center justify-between gap-4">
        <span className="font-mono font-semibold text-slate-900">
          {datum.report_date}
        </span>
        <StatusBadge status={datum.status} />
      </div>
      <p className="mt-1 truncate text-slate-600">{datum.lab_name}</p>
      <div className="mt-2.5 space-y-1.5 border-t border-slate-100 pt-2">
        <div className="flex items-center justify-between gap-3">
          <span className="inline-flex items-center gap-1.5 text-slate-600">
            <span
              className="inline-block h-2.5 w-2.5 rounded-full"
              style={{
                backgroundColor: DOT_COLOR_MAP[datum.status] ?? "#0f766e",
              }}
            />
            Measured Value
          </span>
          <span className="font-mono font-bold text-slate-900">
            {formatNumericValue(datum.value)} {unit}
          </span>
        </div>
        <div className="flex items-center justify-between gap-3">
          <span className="inline-flex items-center gap-1.5 text-slate-600">
            <span className="inline-block h-2.5 w-2.5 rounded-xs border border-emerald-500/70 bg-emerald-500/20" />
            Lab Normal Band
          </span>
          <span className="font-mono font-medium text-slate-800">
            {formatReferenceRange(datum.ref_min, datum.ref_max, unit)}
          </span>
        </div>
        {(hasUpperOnly || hasLowerOnly) && (
          <p className="text-[11px] text-slate-400">
            {hasUpperOnly ? "Single upper limit reported" : "Single lower limit reported"}
          </p>
        )}
      </div>
    </div>
  );
}

interface TrendTrackerTabProps {
  selectedBiomarker: string;
  refreshVersion: number;
  onSelectBiomarker: (canonicalName: string) => void;
  onOpenReport?: (reportId: number) => void;
}

export function TrendTrackerTab({
  selectedBiomarker,
  refreshVersion,
  onSelectBiomarker,
  onOpenReport,
}: TrendTrackerTabProps) {
  const [trend, setTrend] = useState<TrendResponse | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;

    async function loadTrend() {
      setIsLoading(true);
      setErrorMessage(null);
      try {
        const data = await fetchTrend(selectedBiomarker);
        if (!cancelled) {
          setTrend(data);
        }
      } catch (error) {
        if (!cancelled) {
          setErrorMessage(
            error instanceof Error
              ? error.message
              : "Unable to load biomarker trend."
          );
          setTrend(null);
        }
      } finally {
        if (!cancelled) {
          setIsLoading(false);
        }
      }
    }

    void loadTrend();
    return () => {
      cancelled = true;
    };
  }, [selectedBiomarker, refreshVersion]);

  const { chartData, yDomain } = useMemo(() => {
    const points = trend?.points ?? [];
    if (points.length === 0) {
      return {
        chartData: [] as ChartDatum[],
        yDomain: [0, 100] as [number, number],
      };
    }

    const numericSamples: number[] = [];
    for (const p of points) {
      numericSamples.push(p.value);
      if (p.ref_min !== null) numericSamples.push(p.ref_min);
      if (p.ref_max !== null) numericSamples.push(p.ref_max);
    }

    const rawMin = Math.min(...numericSamples);
    const rawMax = Math.max(...numericSamples);
    const upperFallback = Math.max(rawMax * 1.15, 1);

    const mapped: ChartDatum[] = points.map((p) => {
      let ref_range: [number, number] | null = null;
      if (p.ref_min !== null && p.ref_max !== null) {
        ref_range = [p.ref_min, p.ref_max];
      } else if (p.ref_min === null && p.ref_max !== null) {
        ref_range = [0, p.ref_max];
      } else if (p.ref_min !== null && p.ref_max === null) {
        ref_range = [p.ref_min, Math.max(upperFallback, p.ref_min * 1.35)];
      }
      return { ...p, ref_range };
    });

    const span = Math.max(rawMax - rawMin, Math.abs(rawMax) * 0.1, 1);
    const pad = span * 0.12;
    const minDomain = rawMin >= 0 ? Math.max(0, rawMin - pad) : rawMin - pad;
    const maxDomain = rawMax + pad;

    return {
      chartData: mapped,
      yDomain: [Number(minDomain.toFixed(2)), Number(maxDomain.toFixed(2))] as [
        number,
        number,
      ],
    };
  }, [trend]);

  const selectedLabel =
    TREND_BIOMARKERS.find((b) => b.canonical_name === selectedBiomarker)
      ?.label ?? selectedBiomarker;

  return (
    <section aria-labelledby="trend-heading" className="space-y-6">
      <div className="flex flex-col justify-between gap-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:flex-row sm:items-center">
        <div>
          <h2
            id="trend-heading"
            className="text-lg font-semibold text-slate-900"
          >
            Longitudinal Biomarker Trend Tracker
          </h2>
          <p className="text-xs text-slate-500">
            Shaded reference bands reflect each reading&apos;s own lab-reported
            normal interval after unit normalization.
          </p>
        </div>

        <div className="flex items-center gap-3">
          <label
            htmlFor="trend-biomarker-select"
            className="text-xs font-medium uppercase tracking-wider text-slate-500"
          >
            Biomarker
          </label>
          <select
            id="trend-biomarker-select"
            value={selectedBiomarker}
            onChange={(e) => onSelectBiomarker(e.target.value)}
            className="rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 shadow-xs focus:border-teal-600 focus:outline-none focus:ring-2 focus:ring-teal-600/20"
          >
            {TREND_BIOMARKERS.map((option) => (
              <option key={option.canonical_name} value={option.canonical_name}>
                {option.label}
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
          Loading trend history for {selectedLabel}...
        </div>
      )}

      {!isLoading && trend && chartData.length === 0 && (
        <div className="rounded-2xl border border-slate-200 bg-white p-8 text-center shadow-sm">
          <h3 className="text-base font-semibold text-slate-900">
            No {trend.display_name || selectedLabel} Readings Yet
          </h3>
          <p className="mt-1 text-sm text-slate-600">
            Upload reports containing {trend.display_name || selectedLabel} to
            plot chronological changes and lab reference bands.
          </p>
        </div>
      )}

      {!isLoading && trend && chartData.length > 0 && (
        <>
          <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
            <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="text-lg font-semibold text-slate-900">
                  {trend.display_name}
                </h3>
                <p className="text-xs text-slate-500">
                  Canonical Unit:{" "}
                  <span className="font-mono font-medium text-slate-700">
                    {trend.unit || "N/A"}
                  </span>{" "}
                  · {chartData.length} chronological reading
                  {chartData.length === 1 ? "" : "s"}
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-xs text-slate-600">
                <span className="inline-flex items-center gap-1.5">
                  <span className="inline-block h-3 w-3 rounded-xs border border-emerald-500/60 bg-emerald-500/20" />
                  Per-reading reference band
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="inline-block h-0.5 w-4 bg-teal-700" />
                  Measured value
                </span>
                <span className="inline-flex items-center gap-1 text-slate-500">
                  <span className="inline-block h-2 w-2 rounded-full bg-emerald-600" />
                  Normal
                </span>
                <span className="inline-flex items-center gap-1 text-slate-500">
                  <span className="inline-block h-2 w-2 rounded-full bg-amber-600" />
                  Borderline
                </span>
                <span className="inline-flex items-center gap-1 text-slate-500">
                  <span className="inline-block h-2 w-2 rounded-full bg-rose-600" />
                  High /
                  <span className="inline-block h-2 w-2 rounded-full bg-sky-600" />
                  Low
                </span>
                <span className="inline-flex items-center gap-1 text-slate-500">
                  <span className="inline-block h-2 w-2 rounded-full bg-red-600" />
                  Critical
                </span>
              </div>
            </div>

            <div className="h-80 w-full min-w-0">
              <ResponsiveContainer width="100%" height="100%">
                <ComposedChart
                  data={chartData}
                  margin={{ top: 12, right: 20, bottom: 8, left: 8 }}
                >
                  <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                  <XAxis
                    dataKey="report_date"
                    tick={{ fontSize: 12, fill: "#475569" }}
                    tickMargin={8}
                  />
                  <YAxis
                    domain={yDomain}
                    tick={{ fontSize: 12, fill: "#475569" }}
                    width={64}
                    label={
                      trend.unit
                        ? {
                            value: trend.unit,
                            angle: -90,
                            position: "insideLeft",
                            style: { fontSize: 12, fill: "#64748b" },
                          }
                        : undefined
                    }
                  />
                  <Tooltip content={<TrendTooltip unit={trend.unit} />} />
                  {chartData.length === 1 && chartData[0].ref_range && (
                    <ReferenceArea
                      y1={chartData[0].ref_range[0]}
                      y2={chartData[0].ref_range[1]}
                      fill="#10b981"
                      fillOpacity={0.14}
                      stroke="#10b981"
                      strokeOpacity={0.55}
                      strokeDasharray="4 4"
                    />
                  )}
                  <Area
                    type="monotone"
                    dataKey="ref_range"
                    stroke="#10b981"
                    strokeOpacity={0.55}
                    strokeDasharray="4 4"
                    fill="#10b981"
                    fillOpacity={0.14}
                    name="Reference Range"
                    connectNulls={false}
                    isAnimationActive={false}
                  />
                  <Line
                    type="monotone"
                    dataKey="value"
                    stroke="#0f766e"
                    strokeWidth={2.5}
                    dot={<StatusTrendDot />}
                    activeDot={{ r: 7, strokeWidth: 2, stroke: "#0f766e" }}
                    name={trend.display_name}
                    isAnimationActive={false}
                  />
                </ComposedChart>
              </ResponsiveContainer>
            </div>
          </div>

          <div className="overflow-x-auto rounded-2xl border border-slate-200 bg-white shadow-sm">
            <table className="min-w-full divide-y divide-slate-200 text-left text-sm">
              <thead className="bg-slate-50 text-xs font-semibold uppercase tracking-wider text-slate-600">
                <tr>
                  <th scope="col" className="px-4 py-3">
                    Report Date
                  </th>
                  <th scope="col" className="px-4 py-3">
                    Laboratory
                  </th>
                  <th scope="col" className="px-4 py-3">
                    Value
                  </th>
                  <th scope="col" className="px-4 py-3">
                    Per-Reading Reference Range
                  </th>
                  <th scope="col" className="px-4 py-3">
                    Status
                  </th>
                  {onOpenReport && (
                    <th scope="col" className="px-4 py-3 text-right">
                      Source
                    </th>
                  )}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {chartData.map((point) => (
                  <tr
                    key={`${point.report_id}-${point.report_date}`}
                    className="hover:bg-slate-50/70"
                  >
                    <td className="px-4 py-3 font-mono text-slate-900 tabular-nums">
                      {point.report_date}
                    </td>
                    <td className="px-4 py-3 text-slate-700">
                      {point.lab_name}
                    </td>
                    <td className="px-4 py-3 font-mono font-semibold text-slate-900 tabular-nums">
                      {formatNumericValue(point.value)} {trend.unit}
                    </td>
                    <td className="px-4 py-3 font-mono text-slate-600 tabular-nums">
                      {formatReferenceRange(
                        point.ref_min,
                        point.ref_max,
                        trend.unit
                      )}
                    </td>
                    <td className="px-4 py-3">
                      <StatusBadge status={point.status} />
                    </td>
                    {onOpenReport && (
                      <td className="px-4 py-3 text-right">
                        <button
                          type="button"
                          onClick={() => onOpenReport(point.report_id)}
                          className="text-xs font-semibold text-teal-700 hover:underline"
                        >
                          View Report
                        </button>
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}

      <div
        role="note"
        className="rounded-xl border border-sky-200 bg-sky-50/80 px-4 py-3 text-xs text-sky-950"
      >
        <strong className="font-semibold">Educational Notice:</strong>{" "}
        Longitudinal charts visualize normalized laboratory trends for personal
        tracking only and do not constitute medical advice or diagnosis.
      </div>
    </section>
  );
}
