"use client";

import { useEffect, useMemo, useState } from "react";
import {
  Area,
  CartesianGrid,
  ComposedChart,
  Line,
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
  CRITICAL: "#DC2626",
  HIGH: "#D97706",
  LOW: "#2563EB",
  BORDERLINE: "#B45309",
  NORMAL: "#16A34A",
  UNKNOWN: "#6B7280",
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
  const fill = DOT_COLOR_MAP[payload.status] ?? "#111111";
  return (
    <circle
      cx={cx}
      cy={cy}
      r={5}
      fill={fill}
      stroke="#FFFFFF"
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
    <div className="min-w-56 rounded-xl border border-[#E5E5E5] bg-white p-3.5 text-xs shadow-[0_1px_2px_rgba(0,0,0,0.04)]">
      <div className="flex items-center justify-between gap-4">
        <span className="font-mono font-semibold text-[#111111] tabular-nums">
          {datum.report_date}
        </span>
        <StatusBadge status={datum.status} />
      </div>
      <p className="mt-1 truncate text-[#6B7280]">{datum.lab_name}</p>
      <div className="mt-2.5 space-y-1.5 border-t border-[#F3F4F6] pt-2">
        <div className="flex items-center justify-between gap-3">
          <span className="inline-flex items-center gap-1.5 text-[#6B7280]">
            <span
              className="inline-block h-2 w-2 rounded-full"
              style={{
                backgroundColor: DOT_COLOR_MAP[datum.status] ?? "#111111",
              }}
            />
            Measured Value
          </span>
          <span className="font-mono font-bold text-[#111111] tabular-nums">
            {formatNumericValue(datum.value)} {unit}
          </span>
        </div>
        <div className="flex items-center justify-between gap-3">
          <span className="inline-flex items-center gap-1.5 text-[#6B7280]">
            <span className="inline-block h-2.5 w-2.5 rounded-xs border border-[#86EFAC] bg-[#F0FDF4]" />
            Lab Reference
          </span>
          <span className="font-mono font-medium text-[#111111] tabular-nums">
            {formatReferenceRange(datum.ref_min, datum.ref_max, unit)}
          </span>
        </div>
        {(hasUpperOnly || hasLowerOnly) && (
          <p className="text-[11px] text-[#6B7280]">
            {hasUpperOnly
              ? "Single upper limit reported"
              : "Single lower limit reported"}
          </p>
        )}
      </div>
    </div>
  );
}

function FirstReportRangeGauge({
  point,
  displayName,
  unit,
}: {
  point: ChartDatum;
  displayName: string;
  unit: string;
}) {
  const { value, ref_min, ref_max, status } = point;
  const dotColor = DOT_COLOR_MAP[status] ?? "#111111";

  if (ref_min === null && ref_max === null) {
    return (
      <div className="rounded-xl border border-[#E5E5E5] bg-white p-6 shadow-[0_1px_2px_rgba(0,0,0,0.04)]">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <p className="text-xs text-[#6B7280]">{displayName}</p>
            <p className="mt-1 font-mono text-2xl font-bold text-[#111111] tabular-nums">
              {formatNumericValue(value)} {unit}
            </p>
            <p className="mt-1 text-xs text-[#6B7280] tabular-nums">
              {point.report_date} · {point.lab_name}
            </p>
          </div>
          <StatusBadge status={status} />
        </div>
        <p className="mt-4 text-sm text-[#6B7280]">
          No printed reference bounds included on this report. Upload a follow-up
          report to plot longitudinal changes.
        </p>
      </div>
    );
  }

  let domainMin = 0;
  let domainMax = 100;
  let normalStartPct = 20;
  let normalEndPct = 80;
  let callout = "Measured relative to printed reference interval.";

  if (ref_min !== null && ref_max !== null && ref_max > ref_min) {
    const span = ref_max - ref_min;
    const pad = Math.max(span * 0.4, Math.abs(value - ref_min) * 1.15 - span, 1);
    domainMin = ref_min >= 0 ? Math.max(0, ref_min - pad) : ref_min - pad;
    domainMax = Math.max(ref_max + pad, value + span * 0.12);
    if (value < ref_min) {
      domainMin = Math.min(domainMin, value - span * 0.12);
      if (ref_min >= 0) domainMin = Math.max(0, domainMin);
    }
    const full = domainMax - domainMin || 1;
    normalStartPct = ((ref_min - domainMin) / full) * 100;
    normalEndPct = ((ref_max - domainMin) / full) * 100;

    if (value < ref_min) {
      callout = `${formatNumericValue(ref_min - value)} ${unit} below lower reference bound`;
    } else if (value > ref_max) {
      callout = `${formatNumericValue(value - ref_max)} ${unit} above upper reference bound`;
    } else if (status === "BORDERLINE") {
      callout = "Inside interval, within 5% borderline threshold zone";
    } else {
      callout = "Within lab reference interval";
    }
  } else if (ref_min === null && ref_max !== null) {
    domainMin = Math.min(0, value * 1.1);
    domainMax = Math.max(ref_max * 1.45, value * 1.15, 1);
    const full = domainMax - domainMin || 1;
    normalStartPct = 0;
    normalEndPct = ((ref_max - domainMin) / full) * 100;
    callout =
      value > ref_max
        ? `${formatNumericValue(value - ref_max)} ${unit} above upper limit of ≤ ${formatNumericValue(ref_max)} ${unit}`
        : `Within upper limit of ≤ ${formatNumericValue(ref_max)} ${unit}`;
  } else if (ref_min !== null && ref_max === null) {
    domainMin =
      ref_min >= 0
        ? Math.max(0, Math.min(ref_min * 0.55, value * 0.85))
        : Math.min(ref_min * 1.4, value * 1.1);
    domainMax = Math.max(ref_min * 1.65, value * 1.2, domainMin + 1);
    const full = domainMax - domainMin || 1;
    normalStartPct = ((ref_min - domainMin) / full) * 100;
    normalEndPct = 100;
    callout =
      value < ref_min
        ? `${formatNumericValue(ref_min - value)} ${unit} below lower limit of ≥ ${formatNumericValue(ref_min)} ${unit}`
        : `Meets lower threshold of ≥ ${formatNumericValue(ref_min)} ${unit}`;
  }

  const fullDomain = domainMax - domainMin || 1;
  const markerPct = Math.min(
    98,
    Math.max(2, ((value - domainMin) / fullDomain) * 100)
  );

  return (
    <div className="rounded-xl border border-[#E5E5E5] bg-white p-6 shadow-[0_1px_2px_rgba(0,0,0,0.04)]">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="text-xs font-medium uppercase tracking-wider text-[#6B7280]">
            First-Report Reference Position Gauge
          </p>
          <p className="mt-2 text-xs text-[#6B7280]">{displayName}</p>
          <p className="mt-0.5 font-mono text-2xl font-bold text-[#111111] tabular-nums">
            {formatNumericValue(value)} {unit}
          </p>
          <p className="mt-1 text-xs text-[#6B7280] tabular-nums">
            {point.report_date} · {point.lab_name} · Ref:{" "}
            <span className="font-mono text-[#111111]">
              {formatReferenceRange(ref_min, ref_max, unit)}
            </span>
          </p>
        </div>
        <StatusBadge status={status} />
      </div>

      <div className="mt-6">
        <div className="relative h-4 w-full overflow-hidden rounded-md border border-[#E5E5E5] bg-[#F3F4F6]">
          <div
            className="absolute inset-y-0 border-x border-[#86EFAC] bg-[#DCFCE7]"
            style={{
              left: `${normalStartPct}%`,
              width: `${Math.max(4, normalEndPct - normalStartPct)}%`,
            }}
          />
          <div
            aria-label={`Measured value ${formatNumericValue(value)} ${unit}`}
            className="absolute top-1/2 h-3.5 w-3.5 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-white shadow-xs"
            style={{ left: `${markerPct}%`, backgroundColor: dotColor }}
          />
        </div>

        <div className="mt-2 flex items-center justify-between font-mono text-[11px] text-[#6B7280] tabular-nums">
          <span>{formatNumericValue(domainMin)}</span>
          {ref_min !== null && (
            <span className="font-medium text-[#16A34A]">
              Min {formatNumericValue(ref_min)}
            </span>
          )}
          {ref_max !== null && (
            <span className="font-medium text-[#16A34A]">
              Max {formatNumericValue(ref_max)}
            </span>
          )}
          <span>{formatNumericValue(domainMax)}</span>
        </div>
      </div>

      <div className="mt-4 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[#E5E5E5] bg-[#FAFAFA] px-3.5 py-2.5 text-xs">
        <span className="font-medium text-[#111111]">{callout}</span>
        <span className="text-[#6B7280]">
          Upload a follow-up report to view longitudinal trend charts.
        </span>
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
    <section aria-labelledby="trend-heading" className="space-y-4">
      <div className="flex flex-col justify-between gap-4 rounded-xl border border-[#E5E5E5] bg-white px-5 py-4 shadow-[0_1px_2px_rgba(0,0,0,0.04)] sm:flex-row sm:items-center">
        <div>
          <h2
            id="trend-heading"
            className="text-lg font-bold tracking-tight text-[#111111]"
          >
            Biomarker Trends
          </h2>
          <p className="text-xs text-[#6B7280]">
            Per-reading lab intervals preserved after deterministic unit normalization.
          </p>
        </div>

        <div className="flex items-center gap-3">
          <label
            htmlFor="trend-biomarker-select"
            className="text-xs font-medium uppercase tracking-wider text-[#6B7280]"
          >
            Biomarker
          </label>
          <select
            id="trend-biomarker-select"
            value={selectedBiomarker}
            onChange={(e) => onSelectBiomarker(e.target.value)}
            className="rounded-lg border border-[#E5E5E5] bg-white px-3 py-2 text-sm text-[#111111] focus:border-[#111111] focus:outline-none"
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
          className="rounded-lg border border-[#FECACA] bg-[#FEF2F2] px-4 py-3 text-sm text-[#DC2626]"
        >
          {errorMessage}
        </div>
      )}

      {isLoading && (
        <div className="space-y-4 rounded-xl border border-[#E5E5E5] bg-white p-6 shadow-[0_1px_2px_rgba(0,0,0,0.04)]">
          <div className="h-4 w-44 animate-pulse rounded bg-[#F3F4F6]" />
          <div className="h-56 w-full animate-pulse rounded bg-[#F3F4F6]" />
        </div>
      )}

      {!isLoading && trend && chartData.length === 0 && (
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
              d="M3 3v18h18M9 17V9m4 8V5m4 12v-4"
            />
          </svg>
          <p className="mt-3 text-sm font-medium text-[#111111]">
            No readings yet for {trend.display_name || selectedLabel}
          </p>
          <p className="mt-1 text-xs text-[#6B7280]">
            Upload reports containing this biomarker to view trends over time.
          </p>
        </div>
      )}

      {!isLoading && trend && chartData.length > 0 && (
        <>
          {chartData.length === 1 ? (
            <FirstReportRangeGauge
              point={chartData[0]}
              displayName={trend.display_name}
              unit={trend.unit}
            />
          ) : (
            <div className="rounded-xl border border-[#E5E5E5] bg-white p-6 shadow-[0_1px_2px_rgba(0,0,0,0.04)]">
              <div className="mb-5 flex flex-wrap items-start justify-between gap-3">
                <div>
                  <h3 className="text-xs font-medium text-[#6B7280]">
                    {trend.display_name}
                  </h3>
                  <p className="mt-0.5 font-mono text-2xl font-bold text-[#111111] tabular-nums">
                    {formatNumericValue(chartData[chartData.length - 1].value)}{" "}
                    {trend.unit}
                  </p>
                  <p className="mt-0.5 text-xs text-[#6B7280] tabular-nums">
                    Canonical unit {trend.unit || "N/A"} · {chartData.length}{" "}
                    readings
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-xs text-[#6B7280]">
                  <span className="inline-flex items-center gap-1.5">
                    <span className="inline-block h-2.5 w-2.5 rounded-xs border border-[#86EFAC] bg-[#F0FDF4]" />
                    Normal band
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <span className="inline-block h-0.5 w-4 bg-[#111111]" />
                    Value
                  </span>
                  <span className="inline-flex items-center gap-1">
                    <span className="inline-block h-2 w-2 rounded-full bg-[#16A34A]" />
                    Normal
                  </span>
                  <span className="inline-flex items-center gap-1">
                    <span className="inline-block h-2 w-2 rounded-full bg-[#D97706]" />
                    High
                  </span>
                  <span className="inline-flex items-center gap-1">
                    <span className="inline-block h-2 w-2 rounded-full bg-[#2563EB]" />
                    Low
                  </span>
                  <span className="inline-flex items-center gap-1">
                    <span className="inline-block h-2 w-2 rounded-full bg-[#DC2626]" />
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
                    <CartesianGrid strokeDasharray="3 3" stroke="#F3F4F6" />
                    <XAxis
                      dataKey="report_date"
                      tick={{ fontSize: 12, fill: "#6B7280" }}
                      axisLine={{ stroke: "#E5E5E5" }}
                      tickLine={{ stroke: "#E5E5E5" }}
                      tickMargin={8}
                    />
                    <YAxis
                      domain={yDomain}
                      tick={{ fontSize: 12, fill: "#6B7280" }}
                      axisLine={{ stroke: "#E5E5E5" }}
                      tickLine={{ stroke: "#E5E5E5" }}
                      width={64}
                      label={
                        trend.unit
                          ? {
                              value: trend.unit,
                              angle: -90,
                              position: "insideLeft",
                              style: { fontSize: 12, fill: "#6B7280" },
                            }
                          : undefined
                      }
                    />
                    <Tooltip content={<TrendTooltip unit={trend.unit} />} />
                    <Area
                      type="monotone"
                      dataKey="ref_range"
                      stroke="#16A34A"
                      strokeOpacity={0.35}
                      strokeDasharray="4 4"
                      fill="#16A34A"
                      fillOpacity={0.08}
                      name="Reference Range"
                      connectNulls={false}
                      isAnimationActive={false}
                    />
                    <Line
                      type="monotone"
                      dataKey="value"
                      stroke="#111111"
                      strokeWidth={2}
                      dot={<StatusTrendDot />}
                      activeDot={{ r: 6, strokeWidth: 2, stroke: "#111111" }}
                      name={trend.display_name}
                      isAnimationActive={false}
                    />
                  </ComposedChart>
                </ResponsiveContainer>
              </div>
            </div>
          )}

          <div className="overflow-x-auto rounded-xl border border-[#E5E5E5] bg-white shadow-[0_1px_2px_rgba(0,0,0,0.04)]">
            <table className="min-w-full text-left text-sm">
              <thead className="border-b border-[#E5E5E5] bg-[#FAFAFA] text-xs font-medium uppercase tracking-wider text-[#6B7280]">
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
                    Reference Range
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
              <tbody>
                {chartData.map((point) => (
                  <tr
                    key={`${point.report_id}-${point.report_date}`}
                    className="border-b border-[#F3F4F6] transition-colors hover:bg-[#FAFAFA]"
                  >
                    <td className="px-4 py-3 font-mono text-[#111111] tabular-nums">
                      {point.report_date}
                    </td>
                    <td className="px-4 py-3 text-[#6B7280]">
                      {point.lab_name}
                    </td>
                    <td className="px-4 py-3 font-mono font-semibold text-[#111111] tabular-nums">
                      {formatNumericValue(point.value)} {trend.unit}
                    </td>
                    <td className="px-4 py-3 font-mono text-xs text-[#6B7280] tabular-nums">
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
                          className="rounded-md px-2 py-1 text-xs font-medium text-[#111111] transition hover:bg-[#F3F4F6]"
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
        className="rounded-xl border border-[#E5E5E5] bg-[#FAFAFA] px-4 py-3 text-xs leading-5 text-[#6B7280]"
      >
        <strong className="font-medium text-[#111111]">
          Educational Notice:
        </strong>{" "}
        Longitudinal charts visualize normalized laboratory trends for personal
        tracking only and do not constitute medical advice or diagnosis.
      </div>
    </section>
  );
}
