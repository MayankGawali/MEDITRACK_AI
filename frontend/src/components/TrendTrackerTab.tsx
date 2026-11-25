"use client";

import { useEffect, useMemo, useState } from "react";
import { AlertTriangle, BarChart3 } from "lucide-react";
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
import { fetchTrend, isAbortError } from "@/lib/api";
import { staggerStyle, useCountUp, useReducedMotion } from "@/lib/motion";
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
  CRITICAL: "#C8102E",
  HIGH: "#C2410C",
  LOW: "#1D4ED8",
  BORDERLINE: "#B45309",
  NORMAL: "#15803D",
  UNKNOWN: "#475569",
};

function AnimatedMetricValue({ value }: { value: number }) {
  const animated = useCountUp(value, 600);
  return <>{formatNumericValue(animated)}</>;
}

interface CustomDotProps {
  cx?: number;
  cy?: number;
  payload?: ChartDatum;
}

function StatusTrendDot({ cx, cy, payload }: CustomDotProps) {
  if (typeof cx !== "number" || typeof cy !== "number" || !payload) {
    return null;
  }
  const fill = DOT_COLOR_MAP[payload.status] ?? "#0F766E";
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
    <div className="min-w-56 rounded-2xl border border-[#E5E5E5] bg-white p-3.5 text-xs shadow-[0_8px_24px_rgba(0,0,0,0.06)]">
      <div className="flex items-center justify-between gap-4">
        <span className="font-mono font-semibold text-[#0F172A] tabular-nums">
          {datum.report_date}
        </span>
        <StatusBadge status={datum.status} />
      </div>
      <p className="mt-1 truncate text-[#475569]">{datum.lab_name}</p>
      <div className="mt-2.5 space-y-1.5 border-t border-[#E5E5E5] pt-2">
        <div className="flex items-center justify-between gap-3">
          <span className="inline-flex items-center gap-1.5 text-[#475569]">
            <span
              className="inline-block h-2 w-2 rounded-full"
              style={{
                backgroundColor: DOT_COLOR_MAP[datum.status] ?? "#0F766E",
              }}
            />
            Measured
          </span>
          <span className="font-mono font-bold text-[#0F172A] tabular-nums">
            {formatNumericValue(datum.value)} {unit}
          </span>
        </div>
        <div className="flex items-center justify-between gap-3">
          <span className="inline-flex items-center gap-1.5 text-[#475569]">
            <span className="inline-block h-2.5 w-2.5 rounded-xs border border-[#BBF7D0] bg-[#F0FDF4]" />
            Lab Reference Band
          </span>
          <span className="font-mono font-medium text-[#0F172A] tabular-nums">
            {formatReferenceRange(datum.ref_min, datum.ref_max, unit)}
          </span>
        </div>
        {(hasUpperOnly || hasLowerOnly) && (
          <p className="text-[11px] text-[#475569]">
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
  animationIndex,
}: {
  point: ChartDatum;
  displayName: string;
  unit: string;
  animationIndex: number;
}) {
  const reducedMotion = useReducedMotion();
  const [barExpanded, setBarExpanded] = useState(false);
  const animatedValue = useCountUp(point.value, 600);

  useEffect(() => {
    if (reducedMotion) return;
    let raf2 = 0;
    const raf1 = window.requestAnimationFrame(() => {
      raf2 = window.requestAnimationFrame(() => {
        setBarExpanded(true);
      });
    });
    return () => {
      window.cancelAnimationFrame(raf1);
      if (raf2) window.cancelAnimationFrame(raf2);
    };
  }, [reducedMotion]);

  const isBarReady = reducedMotion || barExpanded;
  const { value, ref_min, ref_max, status } = point;
  const dotColor = DOT_COLOR_MAP[status] ?? "#0F766E";

  if (ref_min === null && ref_max === null) {
    return (
      <div
        style={staggerStyle(animationIndex)}
        className="animate-enter rounded-2xl border border-[#E5E5E5] bg-white p-6 shadow-[0_1px_2px_rgba(0,0,0,0.04)] transition-all duration-200 ease-out hover:-translate-y-0.5 hover:shadow-[0_8px_24px_rgba(0,0,0,0.06)]"
      >
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <p className="text-xs font-medium text-[#475569]">{displayName}</p>
            <p className="mt-1 font-mono text-2xl font-bold text-[#0F172A] tabular-nums">
              {formatNumericValue(animatedValue)} {unit}
            </p>
            <p className="mt-1 text-xs text-[#475569] tabular-nums">
              {point.report_date} · {point.lab_name}
            </p>
          </div>
          <StatusBadge status={status} />
        </div>
        <p className="mt-4 border-t border-[#E5E5E5] pt-3.5 text-sm text-[#475569]">
          No printed reference bounds included on this report. Upload a
          follow-up report to plot longitudinal changes.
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
    <div
      style={staggerStyle(animationIndex)}
      className="animate-enter rounded-2xl border border-[#E5E5E5] bg-white p-6 shadow-[0_1px_2px_rgba(0,0,0,0.04)] transition-all duration-200 ease-out hover:-translate-y-0.5 hover:shadow-[0_8px_24px_rgba(0,0,0,0.06)]"
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="text-[11px] font-semibold uppercase tracking-wider text-[#0F766E]">
            First-Report Reference Position Gauge
          </p>
          <p className="mt-2 text-xs text-[#475569]">{displayName}</p>
          <p className="mt-0.5 font-mono text-2xl font-bold text-[#0F172A] tabular-nums">
            {formatNumericValue(animatedValue)} {unit}
          </p>
          <p className="mt-1 text-xs text-[#475569] tabular-nums">
            {point.report_date} · {point.lab_name} · Ref:{" "}
            <span className="font-mono text-[#0F172A]">
              {formatReferenceRange(ref_min, ref_max, unit)}
            </span>
          </p>
        </div>
        <StatusBadge status={status} />
      </div>

      <div className="mt-6">
        <div className="relative h-4 w-full overflow-hidden rounded-md border border-[#E5E5E5] bg-[#FAFAFA]">
          <div
            className={`absolute inset-y-0 origin-left border-x border-[#86EFAC] bg-[#DCFCE7] ${
              reducedMotion ? "" : "transition-transform duration-[800ms] ease-out"
            }`}
            style={{
              left: `${normalStartPct}%`,
              width: `${Math.max(4, normalEndPct - normalStartPct)}%`,
              transform: isBarReady ? "scaleX(1)" : "scaleX(0)",
            }}
          />
          <div
            aria-label={`Measured value ${formatNumericValue(value)} ${unit}`}
            className="absolute top-1/2 h-3.5 w-3.5 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-white shadow-[0_1px_2px_rgba(0,0,0,0.16)]"
            style={{ left: `${markerPct}%`, backgroundColor: dotColor }}
          />
        </div>

        <div className="mt-2 flex items-center justify-between font-mono text-[11px] text-[#475569] tabular-nums">
          <span>{formatNumericValue(domainMin)}</span>
          {ref_min !== null && (
            <span className="font-medium text-[#15803D]">
              Min {formatNumericValue(ref_min)}
            </span>
          )}
          {ref_max !== null && (
            <span className="font-medium text-[#15803D]">
              Max {formatNumericValue(ref_max)}
            </span>
          )}
          <span>{formatNumericValue(domainMax)}</span>
        </div>
      </div>

      <div className="mt-5 flex flex-wrap items-center justify-between gap-2 border-t border-[#E5E5E5] pt-3.5 text-xs">
        <span className="font-medium text-[#0F172A]">{callout}</span>
        <span className="text-[#475569]">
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
    const controller = new AbortController();

    async function loadTrend() {
      setIsLoading(true);
      setErrorMessage(null);
      try {
        const data = await fetchTrend(selectedBiomarker, controller.signal);
        if (!controller.signal.aborted) {
          setTrend(data);
        }
      } catch (error) {
        if (controller.signal.aborted || isAbortError(error)) return;
        setErrorMessage(
          error instanceof Error
            ? error.message
            : "Unable to load biomarker trend."
        );
        setTrend(null);
      } finally {
        if (!controller.signal.aborted) {
          setIsLoading(false);
        }
      }
    }

    void loadTrend();
    return () => {
      controller.abort();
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
    <section aria-labelledby="trend-heading" className="space-y-5">
      <div className="flex flex-col justify-between gap-4 border-b border-[#E5E5E5] pb-4 sm:flex-row sm:items-center">
        <div>
          <h1
            id="trend-heading"
            className="font-display text-2xl font-bold tracking-tight text-[#0F172A]"
          >
            Biomarker Trends
          </h1>
          <p className="mt-0.5 text-xs text-[#475569]">
            Per-reading lab intervals preserved after deterministic unit
            normalization.
          </p>
        </div>

        <div className="no-print flex items-center gap-3">
          <label
            htmlFor="trend-biomarker-select"
            className="text-xs font-medium uppercase tracking-wider text-[#475569]"
          >
            Biomarker
          </label>
          <select
            id="trend-biomarker-select"
            value={selectedBiomarker}
            onChange={(e) => onSelectBiomarker(e.target.value)}
            className="h-9 rounded-lg border border-[#E5E5E5] bg-white px-3 text-sm text-[#0F172A] focus:border-[#0F766E] focus:outline-none"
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
          className="flex items-start gap-2.5 rounded-lg border border-[#FECACA] bg-[#FEF2F2] px-4 py-3 text-sm text-[#B91C1C]"
        >
          <AlertTriangle
            className="mt-0.5 h-4 w-4 shrink-0"
            aria-hidden="true"
          />
          <span>{errorMessage}</span>
        </div>
      )}

      {isLoading && (
        <div className="space-y-4 rounded-2xl border border-[#E5E5E5] bg-white p-6 shadow-[0_1px_2px_rgba(0,0,0,0.04)]">
          <div className="space-y-2">
            <div className="skeleton-shimmer h-3.5 w-32 rounded" />
            <div className="skeleton-shimmer h-7 w-44 rounded" />
          </div>
          <div className="skeleton-shimmer h-72 w-full rounded-lg" />
        </div>
      )}

      {!isLoading && trend && chartData.length === 0 && (
        <div
          key={`empty-${selectedBiomarker}`}
          style={staggerStyle(0)}
          className="animate-enter rounded-2xl border border-[#E5E5E5] bg-white p-12 text-center shadow-[0_1px_2px_rgba(0,0,0,0.04)]"
        >
          <BarChart3
            className="mx-auto h-6 w-6 text-[#0F766E]"
            aria-hidden="true"
          />
          <p className="mt-3 text-sm font-medium text-[#0F172A]">
            No readings yet for {trend.display_name || selectedLabel}
          </p>
        </div>
      )}

      {!isLoading && trend && chartData.length > 0 && (
        <>
          {chartData.length === 1 ? (
            <FirstReportRangeGauge
              key={`gauge-${selectedBiomarker}-${chartData[0].report_id}`}
              point={chartData[0]}
              displayName={trend.display_name}
              unit={trend.unit}
              animationIndex={0}
            />
          ) : (
            <div
              key={`chart-${selectedBiomarker}`}
              style={staggerStyle(0)}
              className="animate-enter rounded-2xl border border-[#E5E5E5] bg-white p-6 shadow-[0_1px_2px_rgba(0,0,0,0.04)] transition-all duration-200 ease-out hover:-translate-y-0.5 hover:shadow-[0_8px_24px_rgba(0,0,0,0.06)]"
            >
              <div className="mb-5 flex flex-wrap items-start justify-between gap-3">
                <div>
                  <h2 className="text-xs font-medium text-[#475569]">
                    {trend.display_name}
                  </h2>
                  <p className="mt-0.5 font-mono text-2xl font-bold text-[#0F172A] tabular-nums">
                    <AnimatedMetricValue
                      value={chartData[chartData.length - 1].value}
                    />{" "}
                    {trend.unit}
                  </p>
                  <p className="mt-0.5 text-xs text-[#475569] tabular-nums">
                    Canonical unit {trend.unit || "N/A"} · {chartData.length}{" "}
                    readings
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-4 text-xs text-[#475569]">
                  <span className="inline-flex items-center gap-1.5">
                    <span className="inline-block h-0.5 w-4 bg-[#0F766E]" />
                    Measured
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <span className="inline-block h-2.5 w-2.5 rounded-xs border border-[#BBF7D0] bg-[#F0FDF4]" />
                    Lab Reference Band
                  </span>
                </div>
              </div>

              <div className="h-80 w-full min-w-0">
                <ResponsiveContainer width="100%" height="100%" minWidth={0} minHeight={280}>
                  <ComposedChart
                    data={chartData}
                    margin={{ top: 12, right: 28, bottom: 8, left: 8 }}
                  >
                    <CartesianGrid strokeDasharray="3 3" stroke="#E5E5E5" />
                    <XAxis
                      dataKey="report_date"
                      tick={{ fontSize: 12, fill: "#475569" }}
                      axisLine={{ stroke: "#E5E5E5" }}
                      tickLine={{ stroke: "#E5E5E5" }}
                      tickMargin={8}
                    />
                    <YAxis
                      domain={yDomain}
                      tick={{ fontSize: 12, fill: "#475569" }}
                      axisLine={{ stroke: "#E5E5E5" }}
                      tickLine={{ stroke: "#E5E5E5" }}
                      width={72}
                    />
                    <Tooltip content={<TrendTooltip unit={trend.unit} />} />
                    <Area
                      type="monotone"
                      dataKey="ref_range"
                      stroke="#15803D"
                      strokeOpacity={0.35}
                      strokeDasharray="4 4"
                      fill="#15803D"
                      fillOpacity={0.09}
                      name="Lab Reference Band"
                      connectNulls={false}
                      isAnimationActive={false}
                    />
                    <Line
                      type="monotone"
                      dataKey="value"
                      stroke="#0F766E"
                      strokeWidth={2.25}
                      dot={<StatusTrendDot />}
                      activeDot={{ r: 6, strokeWidth: 2, stroke: "#0F766E" }}
                      name={trend.display_name}
                      isAnimationActive={false}
                    />
                  </ComposedChart>
                </ResponsiveContainer>
              </div>
            </div>
          )}

          <div
            key={`history-${selectedBiomarker}`}
            style={staggerStyle(1)}
            className="animate-enter overflow-hidden rounded-2xl border border-[#E5E5E5] bg-white shadow-[0_1px_2px_rgba(0,0,0,0.04)] print:overflow-visible"
          >
            <div className="overflow-x-auto print:overflow-visible">
              <table className="min-w-full text-left text-sm">
                <thead className="border-b border-[#E5E5E5] bg-[#FAFAFA] text-xs font-medium uppercase tracking-wider text-[#475569]">
                  <tr>
                    <th scope="col" className="px-4 py-3">
                      Report Date
                    </th>
                    <th scope="col" className="px-4 py-3">
                      Laboratory
                    </th>
                    <th scope="col" className="px-4 py-3 text-right">
                      Value
                    </th>
                    <th scope="col" className="px-4 py-3 text-right">
                      Reference Range
                    </th>
                    <th scope="col" className="px-4 py-3">
                      Status
                    </th>
                    {onOpenReport && (
                      <th
                        scope="col"
                        className="no-print px-4 py-3 text-right"
                      >
                        Source
                      </th>
                    )}
                  </tr>
                </thead>
                <tbody>
                  {chartData.map((point) => (
                    <tr
                      key={`${point.report_id}-${point.report_date}`}
                      className="border-b border-[#E5E5E5] transition-colors last:border-b-0 hover:bg-[#FAFAFA]"
                    >
                      <td className="whitespace-nowrap px-4 py-3 font-mono text-[#0F172A] tabular-nums">
                        {point.report_date}
                      </td>
                      <td className="px-4 py-3 text-[#475569]">
                        {point.lab_name}
                      </td>
                      <td className="whitespace-nowrap px-4 py-3 text-right font-mono font-semibold text-[#0F172A] tabular-nums">
                        {formatNumericValue(point.value)} {trend.unit}
                      </td>
                      <td className="whitespace-nowrap px-4 py-3 text-right font-mono text-xs text-[#475569] tabular-nums">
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
                        <td className="no-print px-4 py-3 text-right">
                          <button
                            type="button"
                            onClick={() => onOpenReport(point.report_id)}
                            className="no-print rounded-xl px-2.5 py-1 text-xs font-semibold text-[#0F766E] transition-colors hover:bg-[#F0FDFA] hover:text-[#0D655E] active:scale-[0.98]"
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
          </div>
        </>
      )}

      <div
        key={`disclaimer-${selectedBiomarker}`}
        style={staggerStyle(2)}
        role="note"
        className="animate-enter rounded-2xl border border-[#E5E5E5] bg-white px-4 py-3 text-xs leading-5 text-[#475569] shadow-[0_1px_2px_rgba(0,0,0,0.04)]"
      >
        <strong className="font-semibold text-[#0F172A]">
          Educational Disclaimer:
        </strong>{" "}
        Longitudinal charts visualize normalized laboratory trends for personal
        tracking only and do not constitute medical advice or diagnosis.
      </div>
    </section>
  );
}
