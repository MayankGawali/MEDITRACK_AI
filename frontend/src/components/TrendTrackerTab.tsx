"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { AlertTriangle, BarChart3, Download, ImageDown, RefreshCw, RotateCcw, TrendingUp } from "lucide-react";
import {
  Area,
  Brush,
  CartesianGrid,
  ComposedChart,
  Line,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { fetchPassportList, fetchRelationships, fetchTrend } from "@/lib/api";
import {
  TREND_BIOMARKERS,
  type BiomarkerStatus,
  type PassportSummaryItem,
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
  timestamp: number;
  ref_range: [number, number] | null;
}

function formatTimelineTick(ts: number): string {
  if (!Number.isFinite(ts)) return "";
  const d = new Date(ts);
  const mon = d.toLocaleString("en-US", { month: "short" });
  const yr = String(d.getFullYear()).slice(-2);
  return `${mon} '${yr}`;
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
  const [availableMarkers, setAvailableMarkers] = useState<PassportSummaryItem[]>([]);
  const [rangeFilter, setRangeFilter] = useState<"all" | "5y" | "3y" | "1y" | "6m">("all");
  const [reloadNonce, setReloadNonce] = useState(0);
  const [chartType, setChartType] = useState<"band_line" | "line" | "area">("band_line");
  const [showRefBand, setShowRefBand] = useState(true);
  const [startDate, setStartDate] = useState("");
  const [endDate, setEndDate] = useState("");
  const [brushKey, setBrushKey] = useState(0);
  const chartContainerRef = useRef<HTMLDivElement | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    async function load() {
      try {
        const [trendRes, relRes, passportRes] = await Promise.allSettled([
          fetchTrend(selectedBiomarker),
          fetchRelationships(),
          fetchPassportList(),
        ]);
        if (cancelled) return;
        if (trendRes.status === "fulfilled") {
          setTrend(trendRes.value);
          setErrorMessage(null);
        } else {
          setErrorMessage(
            trendRes.reason instanceof Error
              ? trendRes.reason.message
              : "Unable to load trend data."
          );
        }
        if (relRes.status === "fulfilled") {
          setRelationships(relRes.value);
        }
        if (passportRes.status === "fulfilled") {
          setAvailableMarkers(passportRes.value);
        }
      } finally {
        if (!cancelled) setIsLoading(false);
      }
    }
    void load();
    return () => {
      cancelled = true;
    };
  }, [selectedBiomarker, refreshVersion, reloadNonce]);

  const chartData = useMemo<ChartDatum[]>(() => {
    const pts = trend?.points ?? [];
    if (!pts.length) return [];
    const sortedDates = pts
      .map((p) => new Date(p.report_date).getTime())
      .filter((t) => Number.isFinite(t));
    const anchorMs = sortedDates.length > 0 ? Math.max(...sortedDates) : 0;
    const anchor = new Date(anchorMs);
    const cutoff =
      rangeFilter === "6m"
        ? new Date(anchor.getFullYear(), anchor.getMonth() - 6, anchor.getDate())
        : rangeFilter === "1y"
          ? new Date(anchor.getFullYear() - 1, anchor.getMonth(), anchor.getDate())
          : rangeFilter === "3y"
            ? new Date(anchor.getFullYear() - 3, anchor.getMonth(), anchor.getDate())
            : rangeFilter === "5y"
              ? new Date(anchor.getFullYear() - 5, anchor.getMonth(), anchor.getDate())
              : null;
    let subset = cutoff
      ? pts.filter((p) => new Date(p.report_date) >= cutoff)
      : pts;
    if (startDate) subset = subset.filter((p) => p.report_date >= startDate);
    if (endDate) subset = subset.filter((p) => p.report_date <= endDate);

    const maxVal = Math.max(
      ...subset.flatMap((p) => [p.value, p.ref_max ?? 0, p.ref_min ?? 0]),
      1
    );
    return subset
      .map((p) => {
        let ref_range: [number, number] | null = null;
        if (p.ref_min !== null && p.ref_max !== null) {
          ref_range = [p.ref_min, p.ref_max];
        } else if (p.ref_min === null && p.ref_max !== null) {
          ref_range = [0, p.ref_max];
        } else if (p.ref_min !== null && p.ref_max === null) {
          ref_range = [p.ref_min, Math.max(maxVal * 1.15, p.ref_min * 1.35)];
        }
        return {
          ...p,
          timestamp: new Date(p.report_date).getTime(),
          ref_range,
        };
      })
      .sort((a, b) => a.timestamp - b.timestamp);
  }, [trend, rangeFilter, startDate, endDate]);

  function exportTrendCsv() {
    if (!chartData.length) return;
    const headers = ["Date", "Laboratory", "Value", "Unit", "Ref Min", "Ref Max", "Status"];
    const rows = chartData.map((p) =>
      [
        p.report_date,
        `"${p.lab_name}"`,
        p.value,
        `"${trend?.unit ?? ""}"`,
        p.ref_min ?? "",
        p.ref_max ?? "",
        p.status,
      ].join(",")
    );
    const blob = new Blob([[headers.join(","), ...rows].join("\n")], {
      type: "text/csv;charset=utf-8;",
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `meditrack_trend_${selectedBiomarker}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  function exportTrendPng() {
    const svg = chartContainerRef.current?.querySelector("svg");
    if (!svg) return;
    const rect = svg.getBoundingClientRect();
    const xml = new XMLSerializer().serializeToString(svg);
    const svgBlob = new Blob([xml], { type: "image/svg+xml;charset=utf-8" });
    const svgUrl = URL.createObjectURL(svgBlob);
    const img = new Image();
    img.onload = () => {
      const canvas = document.createElement("canvas");
      canvas.width = Math.max(800, Math.round(rect.width * 2));
      canvas.height = Math.max(400, Math.round(rect.height * 2));
      const ctx = canvas.getContext("2d");
      if (ctx) {
        ctx.fillStyle = "#F8F7F0";
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        const pngUrl = canvas.toDataURL("image/png");
        const a = document.createElement("a");
        a.href = pngUrl;
        a.download = `meditrack_trend_${selectedBiomarker}.png`;
        a.click();
      }
      URL.revokeObjectURL(svgUrl);
    };
    img.src = svgUrl;
  }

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
              {(["all", "5y", "3y", "1y", "6m"] as const).map((rf) => (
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
                  {rf === "all" ? "ALL (Full)" : rf}
                </button>
              ))}
            </div>
          </div>
        }
      />

      {isLoading ? (
        <div className="h-72 animate-pulse rounded-2xl border border-[#D8D4C5] bg-white" />
      ) : errorMessage ? (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[#B94A48]/40 bg-[#FBEAEA] p-4 text-sm text-[#9A2F2E]">
          <span>
            <AlertTriangle className="mr-2 inline h-4 w-4" />
            {errorMessage}
          </span>
          <button
            type="button"
            onClick={() => {
              setIsLoading(true);
              setErrorMessage(null);
              setReloadNonce((n) => n + 1);
            }}
            className="inline-flex items-center gap-1.5 rounded-full border border-[#B94A48]/40 bg-white px-3 py-1 text-xs font-semibold text-[#9A2F2E] hover:bg-[#F3F0E5]"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            <span>Retry</span>
          </button>
        </div>
      ) : chartData.length === 0 ? (
        <div className="med-card rounded-2xl p-10 text-center">
          <BarChart3 className="mx-auto h-8 w-8 text-[#6E7F7A]" />
          <p className="mt-3 text-sm font-semibold text-[#1A2E29]">
            {(trend?.points.length ?? 0) > 0
              ? `No ${selectedLabel} measurements in the selected date range (${trend?.points.length} total recorded)`
              : `No measurements recorded yet for ${selectedLabel}`}
          </p>
          {(trend?.points.length ?? 0) > 0 ? (
            <button
              type="button"
              onClick={() => {
                setRangeFilter("all");
                setStartDate("");
                setEndDate("");
              }}
              className="mt-4 inline-flex items-center gap-1.5 rounded-full bg-[#244B43] px-4 py-2 text-xs font-semibold text-white"
            >
              Show ALL (Full History)
            </button>
          ) : (
            <>
              <p className="mt-1 text-xs text-[#6E7F7A]">
                Upload reports containing {selectedLabel} to visualize longitudinal
                changes, or select a tracked biomarker below:
              </p>
              {availableMarkers.length > 0 && (
                <div className="mt-4 flex flex-wrap justify-center gap-1.5">
                  {availableMarkers.slice(0, 10).map((m) => (
                    <button
                      key={m.canonical_name}
                      type="button"
                      onClick={() => onSelectBiomarker(m.canonical_name)}
                      className="rounded-full border border-[#D8D4C5] bg-white px-3 py-1 text-xs font-medium text-[#244B43] hover:bg-[#E2EEE6]"
                    >
                      {m.display_name} ({m.latest_value} {m.unit})
                    </button>
                  ))}
                </div>
              )}
            </>
          )}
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
            <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="font-editorial text-xl font-bold text-[#244B43]">
                  {trend?.display_name ?? selectedLabel} ({trend?.unit})
                </h2>
                <p className="text-xs text-[#6E7F7A]">
                  Shaded sage band preserves each report&apos;s original
                  laboratory reference interval
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2 text-xs">
                <select
                  aria-label="Chart type"
                  value={chartType}
                  onChange={(e) => setChartType(e.target.value as "band_line" | "line" | "area")}
                  className="rounded-lg border border-[#D8D4C5] bg-white px-2.5 py-1 text-xs"
                >
                  <option value="band_line">Reference Band + Line</option>
                  <option value="line">Line Chart</option>
                  <option value="area">Area Chart</option>
                </select>
                <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-[#D8D4C5] bg-white px-2.5 py-1 text-xs text-[#4A5D58]">
                  <input
                    type="checkbox"
                    checked={showRefBand}
                    onChange={(e) => setShowRefBand(e.target.checked)}
                    className="accent-[#244B43]"
                  />
                  <span>Ref Band</span>
                </label>
                <input
                  type="date"
                  aria-label="Start date"
                  value={startDate}
                  onChange={(e) => setStartDate(e.target.value)}
                  className="rounded-lg border border-[#D8D4C5] bg-white px-2 py-1 font-mono text-[11px]"
                />
                <input
                  type="date"
                  aria-label="End date"
                  value={endDate}
                  onChange={(e) => setEndDate(e.target.value)}
                  className="rounded-lg border border-[#D8D4C5] bg-white px-2 py-1 font-mono text-[11px]"
                />
                <button
                  type="button"
                  onClick={() => {
                    setStartDate("");
                    setEndDate("");
                    setRangeFilter("all");
                    setBrushKey((k) => k + 1);
                  }}
                  title="Reset zoom & dates"
                  className="inline-flex items-center gap-1 rounded-lg border border-[#D8D4C5] bg-white px-2.5 py-1 text-[11px] font-medium text-[#4A5D58] hover:bg-[#F3F0E5]"
                >
                  <RotateCcw className="h-3 w-3" />
                  <span>Reset</span>
                </button>
                <button
                  type="button"
                  onClick={exportTrendPng}
                  className="inline-flex items-center gap-1 rounded-lg border border-[#D8D4C5] bg-white px-2.5 py-1 text-[11px] font-semibold text-[#244B43] hover:bg-[#F3F0E5]"
                >
                  <ImageDown className="h-3 w-3" />
                  <span>PNG</span>
                </button>
                <button
                  type="button"
                  onClick={exportTrendCsv}
                  className="inline-flex items-center gap-1 rounded-lg border border-[#D8D4C5] bg-white px-2.5 py-1 text-[11px] font-semibold text-[#244B43] hover:bg-[#F3F0E5]"
                >
                  <Download className="h-3 w-3" />
                  <span>CSV</span>
                </button>
              </div>
            </div>

            <div ref={chartContainerRef} className="h-80 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <ComposedChart
                  key={brushKey}
                  data={chartData}
                  margin={{ top: 12, right: 20, left: 4, bottom: 8 }}
                >
                  <CartesianGrid strokeDasharray="3 3" stroke={CHART_COLORS.grid} />
                  <XAxis
                    dataKey="timestamp"
                    type="number"
                    scale="time"
                    domain={["dataMin", "dataMax"]}
                    tickFormatter={formatTimelineTick}
                    tick={{ fill: "#4A5D58", fontSize: 11 }}
                    minTickGap={28}
                  />
                  <YAxis tick={{ fill: "#4A5D58", fontSize: 12 }} />
                  <Tooltip
                    content={<TrendTooltip unit={trend?.unit ?? ""} />}
                  />
                  {showRefBand && chartType === "band_line" && (
                    <Area
                      type="monotone"
                      dataKey="ref_range"
                      stroke="none"
                      fill={CHART_COLORS.band}
                      fillOpacity={0.3}
                      connectNulls
                    />
                  )}
                  {chartType === "area" && (
                    <Area
                      type="monotone"
                      dataKey="value"
                      stroke={CHART_COLORS.forest}
                      fill={CHART_COLORS.band}
                      fillOpacity={0.45}
                      strokeWidth={2.5}
                    />
                  )}
                  <Line
                    type="monotone"
                    dataKey="value"
                    stroke={CHART_COLORS.forest}
                    strokeWidth={2.5}
                    dot={<StatusTrendDot />}
                    activeDot={{ r: 7 }}
                  />
                  {chartData.length >= 3 && (
                    <Brush dataKey="report_date" height={20} stroke={CHART_COLORS.teal} />
                  )}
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
