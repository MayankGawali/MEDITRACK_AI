"use client";

import { useEffect, useMemo, useState } from "react";
import { AlertTriangle, BarChart3, TrendingUp } from "lucide-react";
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
import { fetchRelationships, fetchTrend } from "@/lib/api";
import {
  TREND_BIOMARKERS,
  type BiomarkerStatus,
  type RelationshipsResponse,
  type TrendPoint,
  type TrendResponse,
} from "@/lib/types";
import {
  CHART_COLORS,
  EditorialHeader,
  PastelKpiCard,
  StatusBadge,
  formatNumericValue,
  formatReferenceRange,
} from "./ui/DesignSystem";

interface ChartDatum extends TrendPoint {
  ref_range: [number, number] | null;
}

const DOT_COLOR_MAP: Record<BiomarkerStatus, string> = {
  CRITICAL: CHART_COLORS.alert,
  HIGH: CHART_COLORS.coral,
  LOW: CHART_COLORS.dustyBlue,
  BORDERLINE: CHART_COLORS.amber,
  NORMAL: CHART_COLORS.forest,
  UNKNOWN: "#6E7F7A",
};

function StatusTrendDot({
  cx,
  cy,
  payload,
}: {
  cx?: number;
  cy?: number;
  payload?: ChartDatum;
}) {
  if (typeof cx !== "number" || typeof cy !== "number" || !payload) return null;
  const fill = DOT_COLOR_MAP[payload.status] ?? CHART_COLORS.teal;
  return (
    <circle cx={cx} cy={cy} r={5} fill={fill} stroke="#FFFFFF" strokeWidth={2} />
  );
}

function TrendTooltip({
  active,
  payload,
  unit,
}: {
  active?: boolean;
  payload?: ReadonlyArray<{ payload?: ChartDatum }>;
  unit: string;
}) {
  if (!active || !payload || payload.length === 0) return null;
  const datum = payload.find((entry) => entry.payload)?.payload;
  if (!datum) return null;

  return (
    <div className="min-w-52 rounded-xl border border-[#D8D4C5] bg-white p-3 text-xs shadow-lg">
      <div className="flex items-center justify-between gap-3">
        <span className="font-mono font-semibold text-[#1A2E29] tabular-nums">
          {datum.report_date}
        </span>
        <StatusBadge status={datum.status} />
      </div>
      <p className="mt-1 truncate text-[#4A5D58]">{datum.lab_name}</p>
      <div className="mt-2 space-y-1 border-t border-[#E4E0D3] pt-2">
        <div className="flex justify-between">
          <span className="text-[#6E7F7A]">Measured</span>
          <span className="font-mono font-bold text-[#1A2E29] tabular-nums">
            {formatNumericValue(datum.value)} {unit}
          </span>
        </div>
        <div className="flex justify-between">
          <span className="text-[#6E7F7A]">Lab Reference</span>
          <span className="font-mono text-[#4A5D58] tabular-nums">
            {formatReferenceRange(datum.ref_min, datum.ref_max, unit)}
          </span>
        </div>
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
  const [relationships, setRelationships] =
    useState<RelationshipsResponse | null>(null);
  const [rangeFilter, setRangeFilter] = useState<"all" | "1y" | "6m">("all");
  const [isLoading, setIsLoading] = useState(true);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    async function load() {
      try {
        const [trendData, relData] = await Promise.all([
          fetchTrend(selectedBiomarker),
          fetchRelationships(),
        ]);
        if (!cancelled) {
          setTrend(trendData);
          setRelationships(relData);
          setErrorMessage(null);
        }
      } catch (err) {
        if (!cancelled) {
          setErrorMessage(
            err instanceof Error ? err.message : "Unable to load trend data."
          );
        }
      } finally {
        if (!cancelled) setIsLoading(false);
      }
    }
    void load();
    return () => {
      cancelled = true;
    };
  }, [selectedBiomarker, refreshVersion]);

  const chartData = useMemo<ChartDatum[]>(() => {
    const pts = trend?.points ?? [];
    if (!pts.length) return [];
    const now = new Date();
    const cutoff =
      rangeFilter === "6m"
        ? new Date(now.getFullYear(), now.getMonth() - 6, now.getDate())
        : rangeFilter === "1y"
          ? new Date(now.getFullYear() - 1, now.getMonth(), now.getDate())
          : null;
    const subset = cutoff
      ? pts.filter((p) => new Date(p.report_date) >= cutoff)
      : pts;

    const maxVal = Math.max(
      ...subset.flatMap((p) => [p.value, p.ref_max ?? 0, p.ref_min ?? 0]),
      1
    );
    return subset.map((p) => {
      let ref_range: [number, number] | null = null;
      if (p.ref_min !== null && p.ref_max !== null) {
        ref_range = [p.ref_min, p.ref_max];
      } else if (p.ref_min === null && p.ref_max !== null) {
        ref_range = [0, p.ref_max];
      } else if (p.ref_min !== null && p.ref_max === null) {
        ref_range = [p.ref_min, Math.max(maxVal * 1.15, p.ref_min * 1.35)];
      }
      return { ...p, ref_range };
    });
  }, [trend, rangeFilter]);

  const selectedLabel =
    TREND_BIOMARKERS.find((b) => b.canonical_name === selectedBiomarker)?.label ??
    selectedBiomarker;

  const firstPt = chartData[0];
  const latestPt = chartData[chartData.length - 1];
  const absChange =
    firstPt && latestPt ? Number((latestPt.value - firstPt.value).toFixed(2)) : null;
  const pctChange =
    firstPt && latestPt && firstPt.value !== 0
      ? Number((((latestPt.value - firstPt.value) / firstPt.value) * 100).toFixed(1))
      : null;

  return (
    <div className="space-y-6">
      <EditorialHeader
        title="Health Trend Tracker"
        subtitle="Chronological tracking in canonical units while preserving each laboratory's original reference interval."
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <select
              aria-label="Select biomarker for trend"
              value={selectedBiomarker}
              onChange={(e) => onSelectBiomarker(e.target.value)}
              className="rounded-xl border border-[#D8D4C5] bg-white px-3 py-2 text-xs font-medium text-[#1A2E29]"
            >
              {TREND_BIOMARKERS.map((b) => (
                <option key={b.canonical_name} value={b.canonical_name}>
                  {b.label}
                </option>
              ))}
            </select>
            <div className="flex rounded-xl border border-[#D8D4C5] bg-white p-0.5 text-xs">
              {(["all", "1y", "6m"] as const).map((rf) => (
                <button
                  key={rf}
                  type="button"
                  onClick={() => setRangeFilter(rf)}
                  className={`rounded-lg px-2.5 py-1 font-medium uppercase ${
                    rangeFilter === rf
                      ? "bg-[#244B43] text-white"
                      : "text-[#4A5D58]"
                  }`}
                >
                  {rf}
                </button>
              ))}
            </div>
          </div>
        }
      />

      {isLoading ? (
        <div className="h-72 animate-pulse rounded-2xl border border-[#D8D4C5] bg-white" />
      ) : errorMessage ? (
        <div className="rounded-2xl border border-[#B94A48]/40 bg-[#FBEAEA] p-4 text-sm text-[#9A2F2E]">
          <AlertTriangle className="mr-2 inline h-4 w-4" />
          {errorMessage}
        </div>
      ) : chartData.length === 0 ? (
        <div className="med-card rounded-2xl p-10 text-center">
          <BarChart3 className="mx-auto h-8 w-8 text-[#6E7F7A]" />
          <p className="mt-3 text-sm font-semibold text-[#1A2E29]">
            No measurements recorded yet for {selectedLabel}
          </p>
          <p className="mt-1 text-xs text-[#6E7F7A]">
            Upload reports containing {selectedLabel} to visualize longitudinal
            changes.
          </p>
        </div>
      ) : (
        <>
          <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
            <PastelKpiCard
              title="Latest Measurement"
              value={`${formatNumericValue(latestPt.value)} ${trend?.unit ?? ""}`}
              subtitle={latestPt.report_date}
              icon={<TrendingUp className="h-4 w-4" />}
              tone="mint"
            />
            <PastelKpiCard
              title="First Recorded"
              value={`${formatNumericValue(firstPt.value)} ${trend?.unit ?? ""}`}
              subtitle={firstPt.report_date}
              icon={<BarChart3 className="h-4 w-4" />}
              tone="aqua"
            />
            <PastelKpiCard
              title="Absolute Change"
              value={
                absChange !== null
                  ? `${absChange > 0 ? "+" : ""}${absChange}`
                  : "—"
              }
              subtitle={trend?.unit ?? ""}
              icon={<TrendingUp className="h-4 w-4" />}
              tone="sand"
            />
            <PastelKpiCard
              title="Percentage Change"
              value={
                pctChange !== null
                  ? `${pctChange > 0 ? "+" : ""}${pctChange}%`
                  : "—"
              }
              subtitle="Numerical change ≠ diagnosis"
              icon={<TrendingUp className="h-4 w-4" />}
              tone="blue"
            />
          </div>

          <div className="med-card-outlined rounded-2xl p-6">
            <div className="mb-4 flex items-center justify-between">
              <div>
                <h2 className="font-editorial text-xl font-bold text-[#244B43]">
                  {trend?.display_name ?? selectedLabel} ({trend?.unit})
                </h2>
                <p className="text-xs text-[#6E7F7A]">
                  Shaded sage band preserves each report&apos;s original
                  laboratory reference interval
                </p>
              </div>
              <span className="rounded-full border border-[#D8D4C5] bg-[#FAF9F4] px-3 py-1 text-xs font-medium text-[#4A5D58]">
                {chartData.length} observation{chartData.length === 1 ? "" : "s"}
              </span>
            </div>

            <div className="h-72 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <ComposedChart
                  data={chartData}
                  margin={{ top: 12, right: 20, left: 4, bottom: 8 }}
                >
                  <CartesianGrid strokeDasharray="3 3" stroke={CHART_COLORS.grid} />
                  <XAxis
                    dataKey="report_date"
                    tick={{ fill: "#4A5D58", fontSize: 12 }}
                  />
                  <YAxis tick={{ fill: "#4A5D58", fontSize: 12 }} />
                  <Tooltip
                    content={<TrendTooltip unit={trend?.unit ?? ""} />}
                  />
                  <Area
                    type="monotone"
                    dataKey="ref_range"
                    stroke="none"
                    fill={CHART_COLORS.band}
                    fillOpacity={0.3}
                    connectNulls
                  />
                  <Line
                    type="monotone"
                    dataKey="value"
                    stroke={CHART_COLORS.forest}
                    strokeWidth={2.5}
                    dot={<StatusTrendDot />}
                    activeDot={{ r: 7 }}
                  />
                </ComposedChart>
              </ResponsiveContainer>
            </div>
          </div>

          <div className="med-card-outlined overflow-hidden rounded-2xl">
            <table className="w-full border-collapse text-left text-sm">
              <thead>
                <tr className="border-b border-[#E4E0D3] bg-[#F3F0E5] text-xs font-semibold uppercase tracking-wider text-[#4A5D58]">
                  <th className="px-4 py-3">Date</th>
                  <th className="px-4 py-3">Laboratory</th>
                  <th className="px-4 py-3">Value</th>
                  <th className="px-4 py-3">Original Lab Range</th>
                  <th className="px-4 py-3">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E4E0D3] bg-white">
                {chartData.map((pt, idx) => (
                  <tr
                    key={`${pt.report_id}-${idx}`}
                    onClick={() => onOpenReport?.(pt.report_id)}
                    className="cursor-pointer hover:bg-[#FAF9F4]"
                  >
                    <td className="px-4 py-3 font-mono text-xs text-[#1A2E29] tabular-nums">
                      {pt.report_date}
                    </td>
                    <td className="px-4 py-3 text-[#4A5D58]">{pt.lab_name}</td>
                    <td className="px-4 py-3 font-mono font-semibold text-[#1A2E29] tabular-nums">
                      {formatNumericValue(pt.value)} {trend?.unit}
                    </td>
                    <td className="px-4 py-3 font-mono text-xs text-[#4A5D58] tabular-nums">
                      {formatReferenceRange(pt.ref_min, pt.ref_max, trend?.unit)}
                    </td>
                    <td className="px-4 py-3">
                      <StatusBadge status={pt.status} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}

      {relationships && relationships.relationships.length > 0 && (
        <div className="med-card-outlined rounded-2xl p-5">
          <h2 className="font-editorial text-lg font-bold text-[#244B43]">
            Multi-Biomarker Relationships
          </h2>
          <p className="mt-0.5 text-xs text-[#6E7F7A]">{relationships.note}</p>
          <div className="mt-4 grid grid-cols-1 gap-3 md:grid-cols-2">
            {relationships.relationships.map((rel) => (
              <div
                key={rel.title}
                className="rounded-xl border border-[#E4E0D3] bg-[#FAF9F4] p-3.5 text-xs"
              >
                <div className="flex items-center justify-between">
                  <p className="font-semibold text-[#1A2E29]">{rel.title}</p>
                  <span className="font-mono text-[#4A5D58]">
                    n={rel.paired_observations}
                    {rel.pearson_r !== null ? ` · r=${rel.pearson_r}` : ""}
                  </span>
                </div>
                <p className="mt-1 text-[#4A5D58]">
                  {rel.display_a} vs {rel.display_b}
                </p>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
