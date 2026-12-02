"use client";

import { useEffect, useMemo, useState } from "react";
import { BookOpen, Download, GitCompare, Search, Star } from "lucide-react";
import {
  Area,
  Bar,
  BarChart,
  CartesianGrid,
  ComposedChart,
  Legend,
  Line,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import {
  fetchComparison,
  fetchFavorites,
  fetchMultiComparison,
  fetchPassportDetail,
  fetchPassportList,
  toggleFavorite,
} from "@/lib/api";
import {
  ORGAN_PANELS,
  type MultiComparisonResponse,
  type PassportDetailResponse,
  type PassportSummaryItem,
  type ReportComparisonResponse,
  type ReportSummary,
} from "@/lib/types";
import {
  CHART_COLORS,
  EditorialHeader,
  PastelKpiCard,
  StatusBadge,
  formatNumericValue,
  formatReferenceRange,
} from "./ui/DesignSystem";

export function PassportView() {
  const [items, setItems] = useState<PassportSummaryItem[]>([]);
  const [favorites, setFavorites] = useState<string[]>([]);
  const [favOnly, setFavOnly] = useState(false);
  const [search, setSearch] = useState("");
  const [selected, setSelected] = useState<PassportDetailResponse | null>(null);

  useEffect(() => {
    let cancelled = false;
    fetchFavorites().then((f) => {
      if (!cancelled) setFavorites(f);
    }).catch(() => {});
    fetchPassportList()
      .then((list) => {
        if (cancelled) return;
        setItems(list);
        if (list.length > 0) {
          fetchPassportDetail(list[0].canonical_name)
            .then((d) => {
              if (!cancelled) setSelected(d);
            })
            .catch(() => {});
        }
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, []);

  const filtered = items.filter(
    (i) =>
      (!favOnly || favorites.includes(i.canonical_name)) &&
      (i.display_name.toLowerCase().includes(search.toLowerCase()) ||
        i.panel.toLowerCase().includes(search.toLowerCase()))
  );

  const passportChartData = useMemo(() => {
    const hist = selected?.history ?? [];
    if (!hist.length) return [];
    const maxVal = Math.max(
      ...hist.flatMap((h) => [h.value, h.ref_max ?? 0, h.ref_min ?? 0]),
      1
    );
    return hist.map((h) => ({
      report_date: h.report_date,
      lab_name: h.lab_name,
      value: h.value,
      status: h.status,
      ref_range:
        h.ref_min !== null && h.ref_max !== null
          ? ([h.ref_min, h.ref_max] as [number, number])
          : h.ref_min === null && h.ref_max !== null
            ? ([0, h.ref_max] as [number, number])
            : h.ref_min !== null && h.ref_max === null
              ? ([h.ref_min, Math.max(maxVal * 1.15, h.ref_min * 1.35)] as [
                  number,
                  number,
                ])
              : null,
    }));
  }, [selected]);

  return (
    <div className="space-y-6">
      <EditorialHeader
        title="Personal Biomarker Passport"
        subtitle="Standardized LOINC/UCUM identity, clinical limitations, interactive reference-band chart, and full measurement history."
      />

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        {/* Left Rail */}
        <div className="space-y-3 lg:col-span-4">
          <div className="flex gap-2">
            <div className="relative flex-1">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#6E7F7A]" />
              <input
                type="search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search biomarkers or panels…"
                className="w-full rounded-xl border border-[#D8D4C5] bg-white py-2.5 pl-9 pr-3 text-sm text-[#1A2E29]"
              />
            </div>
            <button
              type="button"
              onClick={() => setFavOnly((v) => !v)}
              title="Filter favourite biomarkers"
              className={`inline-flex items-center gap-1 rounded-xl border px-3 text-xs font-medium ${
                favOnly
                  ? "border-[#244B43] bg-[#E2EEE6] text-[#244B43]"
                  : "border-[#D8D4C5] bg-white text-[#4A5D58]"
              }`}
            >
              <Star className={`h-3.5 w-3.5 ${favOnly ? "fill-[#244B43]" : ""}`} />
            </button>
          </div>
          <div className="max-h-[38rem] space-y-2 overflow-y-auto pr-1">
            {filtered.map((item) => {
              const active =
                selected?.metadata.canonical_name === item.canonical_name;
              return (
                <button
                  key={item.canonical_name}
                  type="button"
                  onClick={() =>
                    fetchPassportDetail(item.canonical_name)
                      .then(setSelected)
                      .catch(() => {})
                  }
                  className={`w-full rounded-xl border p-3.5 text-left transition-colors ${
                    active
                      ? "border-[#244B43] bg-[#E2EEE6]"
                      : "border-[#D8D4C5] bg-white hover:bg-[#FAF9F4]"
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-sm font-semibold text-[#1A2E29]">
                      {item.display_name}
                    </span>
                    <StatusBadge status={item.latest_status} />
                  </div>
                  <div className="mt-1.5 flex items-center justify-between text-xs text-[#4A5D58]">
                    <span className="font-mono font-semibold tabular-nums">
                      {formatNumericValue(item.latest_value)} {item.unit}
                    </span>
                    <span className="font-mono text-[11px] text-[#6E7F7A]">
                      {item.latest_date}
                    </span>
                  </div>
                </button>
              );
            })}
            {filtered.length === 0 && (
              <div className="rounded-xl border border-[#D8D4C5] bg-white p-6 text-center text-xs text-[#6E7F7A]">
                No recorded biomarkers match your search.
              </div>
            )}
          </div>
        </div>

        {/* Right Detail Canvas */}
        <div className="lg:col-span-8">
          {selected ? (
            <div className="med-card-outlined space-y-5 rounded-2xl p-6">
              <div className="flex flex-wrap items-start justify-between gap-4 border-b border-[#E4E0D3] pb-4">
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <h2 className="font-editorial text-2xl font-bold text-[#244B43]">
                      {selected.metadata.display_name}
                    </h2>
                    <button
                      type="button"
                      aria-label="Bookmark biomarker"
                      onClick={async () => {
                        const res = await toggleFavorite(selected.metadata.canonical_name);
                        setFavorites((prev) =>
                          res.is_favorite
                            ? [...prev, res.canonical_name]
                            : prev.filter((x) => x !== res.canonical_name)
                        );
                      }}
                      className="rounded-full border border-[#D8D4C5] bg-white p-1.5 text-[#244B43] hover:bg-[#F3F0E5]"
                    >
                      <Star
                        className={`h-3.5 w-3.5 ${
                          favorites.includes(selected.metadata.canonical_name)
                            ? "fill-[#C4842D] text-[#C4842D]"
                            : ""
                        }`}
                      />
                    </button>
                    <span className="rounded-full border border-[#D8D4C5] bg-[#FAF9F4] px-2.5 py-0.5 text-[11px] font-medium text-[#4A5D58]">
                      {selected.metadata.panel}
                    </span>
                    {selected.metadata.loinc_code && (
                      <span className="rounded-full border border-[#D8D4C5] bg-[#DCEDEA] px-2.5 py-0.5 font-mono text-[11px] text-[#244B43]">
                        LOINC {selected.metadata.loinc_code}
                      </span>
                    )}
                  </div>
                  <p className="mt-2 text-sm text-[#4A5D58]">
                    {selected.metadata.description}
                  </p>
                  <p className="mt-1 text-xs text-[#6E7F7A]">
                    Specimen: {selected.metadata.specimen} · Limitations:{" "}
                    {selected.metadata.limitations}
                  </p>
                </div>

                {selected.statistics.latest_value !== null && (
                  <div className="rounded-xl border border-[#2B3F39]/25 bg-[#E2EEE6] px-4 py-2.5 text-right">
                    <p className="text-[11px] font-medium text-[#4A5D58]">
                      Latest Reading
                    </p>
                    <p className="font-mono text-2xl font-bold text-[#244B43] tabular-nums">
                      {formatNumericValue(selected.statistics.latest_value)}{" "}
                      <span className="text-xs font-normal">
                        {selected.metadata.canonical_unit}
                      </span>
                    </p>
                  </div>
                )}
              </div>

              {/* Trend Graph inside Passport */}
              {passportChartData.length > 0 && (
                <div className="h-56 w-full rounded-xl border border-[#E4E0D3] bg-[#FAF9F4] p-3">
                  <ResponsiveContainer width="100%" height="100%">
                    <ComposedChart
                      data={passportChartData}
                      margin={{ top: 8, right: 12, left: -10, bottom: 4 }}
                    >
                      <CartesianGrid strokeDasharray="3 3" stroke={CHART_COLORS.grid} />
                      <XAxis
                        dataKey="report_date"
                        tick={{ fill: "#4A5D58", fontSize: 11 }}
                      />
                      <YAxis tick={{ fill: "#4A5D58", fontSize: 11 }} />
                      <Tooltip />
                      <Area
                        type="monotone"
                        dataKey="ref_range"
                        stroke="none"
                        fill={CHART_COLORS.band}
                        fillOpacity={0.3}
                        name="Lab Reference Band"
                      />
                      <Line
                        type="monotone"
                        dataKey="value"
                        stroke={CHART_COLORS.forest}
                        strokeWidth={2.5}
                        dot={{ r: 4.5, fill: CHART_COLORS.teal, stroke: "#fff", strokeWidth: 2 }}
                        name="Value"
                      />
                    </ComposedChart>
                  </ResponsiveContainer>
                </div>
              )}

              {/* Stats Row */}
              <div className="grid grid-cols-3 gap-3">
                <div className="rounded-xl border border-[#E4E0D3] bg-[#FAF9F4] p-3">
                  <span className="text-[11px] text-[#6E7F7A]">
                    Historical Min
                  </span>
                  <p className="mt-0.5 font-mono text-base font-bold text-[#1A2E29] tabular-nums">
                    {selected.statistics.historical_min ?? "—"}{" "}
                    {selected.metadata.canonical_unit}
                  </p>
                </div>
                <div className="rounded-xl border border-[#E4E0D3] bg-[#FAF9F4] p-3">
                  <span className="text-[11px] text-[#6E7F7A]">
                    Historical Max
                  </span>
                  <p className="mt-0.5 font-mono text-base font-bold text-[#1A2E29] tabular-nums">
                    {selected.statistics.historical_max ?? "—"}{" "}
                    {selected.metadata.canonical_unit}
                  </p>
                </div>
                <div className="rounded-xl border border-[#E4E0D3] bg-[#FAF9F4] p-3">
                  <span className="text-[11px] text-[#6E7F7A]">
                    Change Since First
                  </span>
                  <p className="mt-0.5 font-mono text-base font-bold text-[#397F79] tabular-nums">
                    {selected.statistics.abs_change_since_first !== null
                      ? `${selected.statistics.abs_change_since_first > 0 ? "+" : ""}${selected.statistics.abs_change_since_first}`
                      : "—"}
                  </p>
                </div>
              </div>

              {/* Results History Table */}
              <div>
                <h3 className="text-xs font-semibold uppercase tracking-wider text-[#6E7F7A]">
                  Results History
                </h3>
                <div className="mt-2 overflow-x-auto rounded-xl border border-[#E4E0D3]">
                  <table className="w-full text-left text-xs">
                    <thead>
                      <tr className="border-b border-[#E4E0D3] bg-[#F3F0E5] text-[#4A5D58]">
                        <th className="px-3 py-2.5">Date</th>
                        <th className="px-3 py-2.5">Laboratory</th>
                        <th className="px-3 py-2.5">Value</th>
                        <th className="px-3 py-2.5">Lab Reference</th>
                        <th className="px-3 py-2.5">Status</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#E4E0D3] bg-white">
                      {selected.history.map((h) => (
                        <tr key={h.reading_id}>
                          <td className="px-3 py-2.5 font-mono tabular-nums">
                            {h.report_date}
                          </td>
                          <td className="px-3 py-2.5">{h.lab_name}</td>
                          <td className="px-3 py-2.5 font-mono font-semibold tabular-nums">
                            {formatNumericValue(h.value)} {h.unit}
                          </td>
                          <td className="px-3 py-2.5 font-mono text-[#4A5D58] tabular-nums">
                            {formatReferenceRange(h.ref_min, h.ref_max, h.unit)}
                          </td>
                          <td className="px-3 py-2.5">
                            <StatusBadge status={h.status} />
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          ) : (
            <div className="med-card rounded-2xl p-10 text-center">
              <BookOpen className="mx-auto h-8 w-8 text-[#6E7F7A]" />
              <p className="mt-3 text-sm font-medium text-[#4A5D58]">
                Upload laboratory reports to populate your Biomarker Passport.
              </p>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

export function ComparisonView({ reports }: { reports: ReportSummary[] }) {
  const [baseId, setBaseId] = useState<number>(
    reports.length >= 2 ? reports[1].report_id : reports[0]?.report_id ?? 0
  );
  const [targetId, setTargetId] = useState<number>(
    reports[0]?.report_id ?? 0
  );
  const [selectedIds, setSelectedIds] = useState<number[]>(() =>
    reports.slice(0, Math.min(3, reports.length)).map((r) => r.report_id)
  );
  const [panelFilter, setPanelFilter] = useState<string>("");
  const [comp, setComp] = useState<ReportComparisonResponse | null>(null);
  const [multiComp, setMultiComp] = useState<MultiComparisonResponse | null>(null);

  useEffect(() => {
    let cancelled = false;
    if (baseId && targetId && baseId !== targetId) {
      fetchComparison(baseId, targetId)
        .then((res) => {
          if (!cancelled) setComp(res);
        })
        .catch(() => {
          if (!cancelled) setComp(null);
        });
    }
    return () => {
      cancelled = true;
    };
  }, [baseId, targetId]);

  useEffect(() => {
    let cancelled = false;
    if (selectedIds.length >= 2) {
      fetchMultiComparison(selectedIds)
        .then((res) => {
          if (!cancelled) setMultiComp(res);
        })
        .catch(() => {
          if (!cancelled) setMultiComp(null);
        });
    }
    return () => {
      cancelled = true;
    };
  }, [selectedIds]);

  function exportComparisonCsv() {
    if (!multiComp) return;
    const headers = [
      "Biomarker",
      "Panel",
      ...multiComp.reports.flatMap((r) => [
        `${r.report_date} Value`,
        `${r.report_date} Range`,
        `${r.report_date} Status`,
      ]),
      "Abs Delta",
      "Pct Change",
    ];
    const lines = [headers.join(",")];
    for (const row of multiComp.rows) {
      if (panelFilter && row.panel !== panelFilter) continue;
      const cells = row.observations.flatMap((obs) =>
        obs
          ? [
              `"${formatNumericValue(obs.value)} ${obs.unit}"`,
              `"${formatReferenceRange(obs.ref_min, obs.ref_max, obs.unit)}"`,
              obs.status,
            ]
          : ["—", "—", "MISSING"]
      );
      lines.push(
        [
          `"${row.display_name}"`,
          `"${row.panel}"`,
          ...cells,
          row.abs_delta !== null ? String(row.abs_delta) : "",
          row.pct_delta !== null ? `${row.pct_delta}%` : "",
        ].join(",")
      );
    }
    const blob = new Blob([lines.join("\n")], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "meditrack_comparison.csv";
    a.click();
    URL.revokeObjectURL(url);
  }

  const barChartData = useMemo(() => {
    if (!comp) return [];
    return comp.changed_markers
      .filter((m) => m.unit_comparable)
      .slice(0, 8)
      .map((m) => ({
        name:
          m.display_name.length > 14
            ? `${m.display_name.slice(0, 12)}…`
            : m.display_name,
        base: m.base_value,
        target: m.target_value,
      }));
  }, [comp]);

  if (reports.length < 2) {
    return (
      <div className="med-card rounded-2xl p-10 text-center">
        <GitCompare className="mx-auto h-8 w-8 text-[#6E7F7A]" />
        <h2 className="mt-3 font-editorial text-xl font-bold text-[#244B43]">
          Upload at least 2 reports to compare
        </h2>
        <p className="mt-1 text-sm text-[#4A5D58]">
          Cross-report intelligence compares canonical values, reference bounds,
          and lab differences deterministically.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <EditorialHeader
        title="Report Comparison"
        subtitle="Compare two reports side-by-side in canonical units while preserving each laboratory's original reference intervals."
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <select
              aria-label="Base report"
              value={baseId}
              onChange={(e) => setBaseId(Number(e.target.value))}
              className="rounded-lg border border-[#D8D4C5] bg-white px-3 py-1.5 text-xs"
            >
              {reports.map((r) => (
                <option key={r.report_id} value={r.report_id}>
                  Base: {r.report_date} · {r.lab_name}
                </option>
              ))}
            </select>
            <span className="text-xs font-medium text-[#6E7F7A]">vs</span>
            <select
              aria-label="Target report"
              value={targetId}
              onChange={(e) => setTargetId(Number(e.target.value))}
              className="rounded-lg border border-[#D8D4C5] bg-white px-3 py-1.5 text-xs"
            >
              {reports.map((r) => (
                <option key={r.report_id} value={r.report_id}>
                  Target: {r.report_date} · {r.lab_name}
                </option>
              ))}
            </select>
            <select
              aria-label="Filter organ panel"
              value={panelFilter}
              onChange={(e) => setPanelFilter(e.target.value)}
              className="rounded-lg border border-[#D8D4C5] bg-white px-3 py-1.5 text-xs"
            >
              <option value="">All Organ Panels</option>
              {ORGAN_PANELS.map((p) => (
                <option key={p} value={p}>
                  {p}
                </option>
              ))}
            </select>
            <button
              type="button"
              onClick={exportComparisonCsv}
              disabled={!multiComp}
              className="inline-flex items-center gap-1.5 rounded-full border border-[#D8D4C5] bg-white px-3 py-1.5 text-xs font-semibold text-[#244B43] hover:bg-[#F3F0E5] disabled:opacity-45"
            >
              <Download className="h-3.5 w-3.5" />
              <span>Export CSV</span>
            </button>
          </div>
        }
      />

      {/* Multi-Report Selector (2 or more chronological reports) */}
      <div className="med-card-outlined rounded-2xl p-4 space-y-2.5 text-xs">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="font-semibold text-[#244B43]">
            Multi-Report Matrix Selection ({selectedIds.length} selected)
          </span>
          <div className="flex gap-2">
            <button
              type="button"
              onClick={() => setSelectedIds(reports.map((r) => r.report_id))}
              className="rounded-full border border-[#D8D4C5] bg-white px-2.5 py-0.5 text-[11px] font-medium text-[#244B43]"
            >
              Select All
            </button>
            <button
              type="button"
              onClick={() => setSelectedIds([])}
              className="rounded-full border border-[#D8D4C5] bg-white px-2.5 py-0.5 text-[11px] font-medium text-[#4A5D58]"
            >
              Clear
            </button>
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          {reports.map((r) => {
            const checked = selectedIds.includes(r.report_id);
            return (
              <button
                key={r.report_id}
                type="button"
                onClick={() =>
                  setSelectedIds((prev) =>
                    checked
                      ? prev.filter((id) => id !== r.report_id)
                      : [...prev, r.report_id]
                  )
                }
                className={`rounded-full border px-3 py-1 text-[11px] font-medium transition-colors ${
                  checked
                    ? "border-[#244B43] bg-[#E2EEE6] font-semibold text-[#244B43]"
                    : "border-[#D8D4C5] bg-white text-[#4A5D58]"
                }`}
              >
                {r.report_date} · {r.lab_name}
              </button>
            );
          })}
        </div>
      </div>

      {multiComp && selectedIds.length >= 2 && (
        <div className="med-card-outlined overflow-hidden rounded-2xl">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#E4E0D3] bg-[#F3F0E5] px-4 py-3 text-xs">
            <span className="font-bold text-[#244B43]">
              Chronological Multi-Report Matrix ({multiComp.reports.length} Reports)
            </span>
            <span className="text-[11px] text-[#6E7F7A]">
              Historical reference intervals preserved per report
            </span>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-[#E4E0D3] bg-[#FAF9F4] text-[#4A5D58]">
                  <th className="px-3 py-2.5">Biomarker</th>
                  {multiComp.reports.map((r) => (
                    <th key={r.report_id} className="px-3 py-2.5 font-mono">
                      <div>{r.report_date}</div>
                      <div className="text-[10px] font-normal text-[#6E7F7A]">
                        {r.lab_name}
                      </div>
                    </th>
                  ))}
                  <th className="px-3 py-2.5">Span Change</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E4E0D3] bg-white">
                {multiComp.rows
                  .filter((row) => !panelFilter || row.panel === panelFilter)
                  .map((row) => (
                    <tr key={row.canonical_name} className="hover:bg-[#FAF9F4]">
                      <td className="px-3 py-2.5">
                        <p className="font-semibold text-[#1A2E29]">
                          {row.display_name}
                        </p>
                        <p className="text-[10px] text-[#6E7F7A]">{row.panel}</p>
                        {row.ref_range_changed && (
                          <span className="mt-0.5 inline-block rounded-full bg-[#F7EEDB] px-2 py-0.5 text-[9px] font-semibold text-[#8F5B14]">
                            Ref Range Changed
                          </span>
                        )}
                      </td>
                      {row.observations.map((obs, idx) => (
                        <td key={idx} className="px-3 py-2.5">
                          {obs ? (
                            <div className="space-y-0.5">
                              <p className="font-mono font-semibold text-[#1A2E29] tabular-nums">
                                {formatNumericValue(obs.value)} {obs.unit}
                              </p>
                              <p className="font-mono text-[10px] text-[#6E7F7A]">
                                {formatReferenceRange(obs.ref_min, obs.ref_max, obs.unit)}
                              </p>
                              <StatusBadge status={obs.status} />
                            </div>
                          ) : (
                            <span className="text-[#9BA8A3]">—</span>
                          )}
                        </td>
                      ))}
                      <td className="px-3 py-2.5 font-mono tabular-nums">
                        {row.abs_delta !== null && row.pct_delta !== null ? (
                          <div>
                            <p className="font-semibold text-[#244B43]">
                              {row.abs_delta > 0 ? "+" : ""}
                              {row.abs_delta}
                            </p>
                            <p className="text-[10px] text-[#6E7F7A]">
                              ({row.pct_delta > 0 ? "+" : ""}
                              {row.pct_delta}%)
                            </p>
                          </div>
                        ) : (
                          <span className="text-[10px] text-[#6E7F7A]">
                            {row.direction === "unit_mismatch"
                              ? "Incompatible units"
                              : "Single point"}
                          </span>
                        )}
                      </td>
                    </tr>
                  ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {comp && (
        <div className="space-y-6">
          {comp.lab_changed && (
            <div className="rounded-xl border border-[#C4842D]/35 bg-[#F7EEDB] px-4 py-3 text-xs text-[#8F5B14]">
              Testing laboratory changed from{" "}
              <strong>{comp.base_report.lab_name}</strong> to{" "}
              <strong>{comp.target_report.lab_name}</strong>. Reference interval
              differences may reflect different lab assays.
            </div>
          )}

          <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
            <PastelKpiCard
              title="Newly Flagged"
              value={comp.newly_abnormal.length}
              icon={<GitCompare className="h-4 w-4" />}
              tone="peach"
            />
            <PastelKpiCard
              title="Resolved to Normal"
              value={comp.resolved_to_normal.length}
              icon={<GitCompare className="h-4 w-4" />}
              tone="mint"
            />
            <PastelKpiCard
              title="Newly Introduced"
              value={comp.newly_introduced.length}
              icon={<GitCompare className="h-4 w-4" />}
              tone="aqua"
            />
            <PastelKpiCard
              title="Absent in Target"
              value={comp.removed_markers.length}
              icon={<GitCompare className="h-4 w-4" />}
              tone="sand"
            />
          </div>

          {barChartData.length > 0 && (
            <div className="med-card-outlined rounded-2xl p-5">
              <h2 className="font-editorial text-lg font-bold text-[#244B43]">
                Side-by-Side Biomarker Comparison
              </h2>
              <p className="text-xs text-[#6E7F7A]">
                {comp.base_report.report_date} vs {comp.target_report.report_date}
              </p>
              <div className="mt-4 h-60 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={barChartData}>
                    <CartesianGrid strokeDasharray="3 3" stroke={CHART_COLORS.grid} />
                    <XAxis dataKey="name" tick={{ fill: "#4A5D58", fontSize: 11 }} />
                    <YAxis tick={{ fill: "#4A5D58", fontSize: 11 }} />
                    <Tooltip />
                    <Legend />
                    <Bar dataKey="base" fill={CHART_COLORS.sage} name={comp.base_report.report_date} radius={[4, 4, 0, 0]} />
                    <Bar dataKey="target" fill={CHART_COLORS.forest} name={comp.target_report.report_date} radius={[4, 4, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>
          )}

          <div className="med-card-outlined overflow-hidden rounded-2xl">
            <table className="w-full text-left text-sm">
              <thead>
                <tr className="border-b border-[#E4E0D3] bg-[#F3F0E5] text-xs font-semibold uppercase text-[#4A5D58]">
                  <th className="px-4 py-3">Biomarker</th>
                  <th className="px-4 py-3">Base</th>
                  <th className="px-4 py-3">Target</th>
                  <th className="px-4 py-3">Change</th>
                  <th className="px-4 py-3">Target Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E4E0D3] bg-white">
                {[...comp.changed_markers, ...comp.stable_markers].map((m) => (
                  <tr key={m.canonical_name} className="hover:bg-[#FAF9F4]">
                    <td className="px-4 py-3 font-semibold text-[#1A2E29]">
                      {m.display_name}
                    </td>
                    <td className="px-4 py-3 font-mono text-xs text-[#4A5D58] tabular-nums">
                      {formatNumericValue(m.base_value)} {m.base_unit}
                    </td>
                    <td className="px-4 py-3 font-mono text-xs font-semibold text-[#1A2E29] tabular-nums">
                      {formatNumericValue(m.target_value)} {m.target_unit}
                    </td>
                    <td className="px-4 py-3 font-mono text-xs tabular-nums">
                      {m.pct_delta !== null
                        ? `${m.pct_delta > 0 ? "+" : ""}${m.pct_delta}%`
                        : "—"}
                    </td>
                    <td className="px-4 py-3">
                      <StatusBadge status={m.target_status} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
