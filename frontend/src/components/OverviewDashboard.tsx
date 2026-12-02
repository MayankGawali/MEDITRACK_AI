"use client";

import { useEffect, useMemo, useState } from "react";
import {
  Activity,
  AlertCircle,
  AlertTriangle,
  ArrowRight,
  BarChart3,
  BookOpen,
  CalendarClock,
  CheckCircle2,
  Clock,
  FileCheck2,
  FileSpreadsheet,
  FileText,
  GitCompare,
  Lock,
  MessageSquare,
  ShieldCheck,
  Stethoscope,
  Upload,
} from "lucide-react";
import {
  Area,
  Bar,
  BarChart,
  CartesianGrid,
  ComposedChart,
  Line,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import {
  DEFAULT_AI_MODELS,
  askAssistant,
  fetchAiModels,
  fetchLlmHealth,
  fetchOverview,
  fetchTrend,
  type AiModelOption,
} from "@/lib/api";
import {
  TREND_BIOMARKERS,
  type AssistantResponse,
  type LlmHealthStatus,
  type OverviewResponse,
  type ReportDetail,
  type TrendResponse,
} from "@/lib/types";
import {
  CHART_COLORS,
  PastelKpiCard,
  StatusBadge,
  formatNumericValue,
  type PastelTone,
} from "./ui/DesignSystem";

export function OverviewDashboard({
  activeReport,
  refreshVersion = 0,
  onNavigate,
  onOpenReport,
}: {
  activeReport: ReportDetail | null;
  refreshVersion?: number;
  onNavigate: (tab: string) => void;
  onOpenReport: (reportId: number) => void;
}) {
  const [overview, setOverview] = useState<OverviewResponse | null>(null);
  const [llmHealth, setLlmHealth] = useState<LlmHealthStatus | null>(null);
  const [selectedMarker, setSelectedMarker] = useState("hemoglobin");
  const [rangeFilter, setRangeFilter] = useState<"all" | "5y" | "3y" | "1y" | "6m">("all");
  const [trend, setTrend] = useState<TrendResponse | null>(null);
  const [question, setQuestion] = useState("");
  const [aiConsent, setAiConsent] = useState(false);
  const [availableModels, setAvailableModels] = useState<AiModelOption[]>(DEFAULT_AI_MODELS);
  const [selectedModel, setSelectedModel] = useState("auto");
  const [answer, setAnswer] = useState<AssistantResponse | null>(null);
  const [asking, setAsking] = useState(false);

  useEffect(() => {
    fetchOverview().then(setOverview).catch(() => {});
    fetchLlmHealth().then(setLlmHealth).catch(() => {});
    fetchAiModels().then((m) => { if (m.length > 0) setAvailableModels(m); }).catch(() => {});
  }, [refreshVersion]);

  useEffect(() => {
    let cancelled = false;
    fetchTrend(selectedMarker)
      .then((res) => {
        if (!cancelled) setTrend(res);
      })
      .catch(() => {
        if (!cancelled) setTrend(null);
      });
    return () => {
      cancelled = true;
    };
  }, [selectedMarker, refreshVersion]);

  const filteredTrendData = useMemo(() => {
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

    const subset = cutoff
      ? pts.filter((p) => new Date(p.report_date) >= cutoff)
      : pts;
    const maxVal = Math.max(
      ...subset.flatMap((p) => [p.value, p.ref_max ?? 0, p.ref_min ?? 0]),
      1
    );

    return subset
      .map((p) => ({
        ...p,
        timestamp: new Date(p.report_date).getTime(),
        ref_range:
          p.ref_min !== null && p.ref_max !== null
            ? ([p.ref_min, p.ref_max] as [number, number])
            : p.ref_min === null && p.ref_max !== null
            ? ([0, p.ref_max] as [number, number])
            : p.ref_min !== null && p.ref_max === null
              ? ([p.ref_min, Math.max(maxVal * 1.15, p.ref_min * 1.35)] as [
                  number,
                  number,
                ])
              : null,
      }))
      .sort((a, b) => a.timestamp - b.timestamp);
  }, [trend, rangeFilter]);

  const panelChartData = useMemo(() => {
    if (!activeReport?.readings?.length) return [];
    const counts = new Map<string, { panel: string; normal: number; flagged: number }>();
    for (const r of activeReport.readings) {
      const p = (r.panel || "Other").split(" (")[0];
      if (!counts.has(p)) counts.set(p, { panel: p, normal: 0, flagged: 0 });
      const row = counts.get(p)!;
      if (r.status === "NORMAL") row.normal += 1;
      else if (r.status !== "UNKNOWN") row.flagged += 1;
    }
    return Array.from(counts.values()).slice(0, 6);
  }, [activeReport]);

  const normalCount = useMemo(
    () =>
      activeReport?.readings.filter((r) => r.status === "NORMAL").length ?? 0,
    [activeReport]
  );

  async function handleAsk(e: React.FormEvent) {
    e.preventDefault();
    if (!question.trim()) return;
    setAsking(true);
    try {
      const res = await askAssistant(question.trim(), aiConsent, selectedModel);
      setAnswer(res);
    } finally {
      setAsking(false);
    }
  }

  const aiBadgeText = llmHealth?.mock_ai
    ? "Offline Deterministic Mode"
    : llmHealth?.gemini
      ? "Gemini 3.8 Flash Ready"
      : "AI Provider Standby";

  const features: Array<{
    tab: string;
    title: string;
    desc: string;
    tone: PastelTone;
    icon: React.ReactNode;
  }> = [
    {
      tab: "upload",
      title: "Smart Report Extraction",
      desc: "PII-scrubbed PDF and scan ingestion with confidence scoring and human verification.",
      tone: "aqua",
      icon: <Upload className="h-4 w-4" />,
    },
    {
      tab: "breakdown",
      title: "Biomarker Intelligence",
      desc: "Deterministic Decimal range math, LOINC/UCUM normalization, and 8 organ panels.",
      tone: "mint",
      icon: <FileCheck2 className="h-4 w-4" />,
    },
    {
      tab: "trends",
      title: "Health Trend Tracking",
      desc: "Longitudinal charts that preserve each lab's original reference interval.",
      tone: "sand",
      icon: <BarChart3 className="h-4 w-4" />,
    },
    {
      tab: "compare",
      title: "Report Comparison",
      desc: "Side-by-side canonical deltas, newly flagged markers, and missing tests.",
      tone: "peach",
      icon: <GitCompare className="h-4 w-4" />,
    },
    {
      tab: "passport",
      title: "Personal Biomarker Passport",
      desc: "Searchable history, clinical limitations, and historical min/max per analyte.",
      tone: "blue",
      icon: <BookOpen className="h-4 w-4" />,
    },
    {
      tab: "consultation",
      title: "Doctor Consultation Assistant",
      desc: "Printable visit sheet with flagged markers, deltas, and doctor questions.",
      tone: "lavender",
      icon: <Stethoscope className="h-4 w-4" />,
    },
    {
      tab: "breakdown",
      title: "Healthcare Data Portability",
      desc: "De-identified HL7 FHIR R4 / ABDM bundles, CSV exports, and JSON backups.",
      tone: "aqua",
      icon: <FileSpreadsheet className="h-4 w-4" />,
    },
    {
      tab: "privacy",
      title: "Privacy-First Architecture",
      desc: "Local SQLite storage, explicit cloud consent, and immediate file cleanup.",
      tone: "mint",
      icon: <Lock className="h-4 w-4" />,
    },
  ];

  return (
    <div className="space-y-8">
      {/* Editorial Welcome Hero */}
      <section className="rounded-3xl border border-[#2B3F39]/25 bg-[#F3F0E5] p-6 sm:p-8">
        <div className="flex flex-wrap items-start justify-between gap-6">
          <div className="max-w-2xl">
            <span className="inline-flex items-center gap-2 rounded-full border border-[#2B3F39]/20 bg-[#DCEDEA] px-3 py-1 text-xs font-medium text-[#244B43]">
              <ShieldCheck className="h-3.5 w-3.5" />
              {aiBadgeText} · Local-First Health Intelligence
            </span>
            <h1 className="mt-4 font-editorial text-3xl font-bold tracking-tight text-[#244B43] sm:text-4xl">
              Your Health, Clearly Understood.
            </h1>
            <p className="mt-2.5 text-sm leading-relaxed text-[#4A5D58] sm:text-base">
              One place to organize your laboratory reports, understand your
              biomarkers with deterministic clinical math, and follow your
              longitudinal health history.
            </p>
            <div className="mt-5 flex flex-wrap items-center gap-3">
              <button
                type="button"
                onClick={() => onNavigate("upload")}
                className="inline-flex items-center gap-2 rounded-full bg-[#244B43] px-5 py-2.5 text-xs font-semibold text-white transition-colors hover:bg-[#1A3832]"
              >
                <Upload className="h-3.5 w-3.5" />
                <span>Upload Lab Report</span>
              </button>
              <button
                type="button"
                onClick={() => onNavigate("timeline")}
                className="inline-flex items-center gap-2 rounded-full border border-[#2B3F39]/30 bg-white px-5 py-2.5 text-xs font-semibold text-[#244B43] transition-colors hover:bg-[#F8F7F0]"
              >
                <span>View Health History</span>
                <ArrowRight className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>

          {overview?.latest_report && (
            <div className="w-full max-w-xs rounded-2xl border border-[#2B3F39]/25 bg-white p-4">
              <p className="text-[11px] font-semibold uppercase tracking-wider text-[#6E7F7A]">
                Latest Report
              </p>
              <p className="mt-1 font-semibold text-[#1A2E29]">
                {overview.latest_report.lab_name}
              </p>
              <p className="mt-0.5 font-mono text-xs text-[#4A5D58] tabular-nums">
                {overview.latest_report.report_date} ·{" "}
                {overview.latest_report.total_readings} markers
              </p>
              <button
                type="button"
                onClick={() => onOpenReport(overview.latest_report!.report_id)}
                className="mt-3 inline-flex items-center gap-1.5 text-xs font-semibold text-[#397F79] hover:underline"
              >
                <span>Inspect Breakdown</span>
                <ArrowRight className="h-3 w-3" />
              </button>
            </div>
          )}
        </div>
      </section>

      {/* Pastel KPI Cards Grid */}
      <section className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-6">
        <PastelKpiCard
          title="Total Reports"
          value={overview?.total_reports ?? 0}
          subtitle="Stored locally"
          icon={<FileText className="h-4 w-4" />}
          tone="mint"
        />
        <PastelKpiCard
          title="Biomarkers"
          value={overview?.total_biomarkers_tracked ?? 0}
          subtitle="Unique analytes"
          icon={<Activity className="h-4 w-4" />}
          tone="aqua"
        />
        <PastelKpiCard
          title="Normal Results"
          value={normalCount}
          subtitle="In latest report"
          icon={<CheckCircle2 className="h-4 w-4" />}
          tone="mint"
        />
        <PastelKpiCard
          title="Flagged Results"
          value={overview?.current_flagged_count ?? 0}
          subtitle="Require review"
          icon={<AlertTriangle className="h-4 w-4" />}
          tone="sand"
        />
        <PastelKpiCard
          title="Critical Findings"
          value={overview?.current_critical_count ?? 0}
          subtitle="Panic thresholds"
          icon={<AlertCircle className="h-4 w-4" />}
          tone="peach"
        />
        <PastelKpiCard
          title="Days Since Test"
          value={overview?.days_since_last_report ?? "—"}
          subtitle="From latest date"
          icon={<Clock className="h-4 w-4" />}
          tone="blue"
        />
      </section>

      {/* Main Analytics Workspace */}
      <section className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        <div className="med-card-outlined rounded-2xl p-5 lg:col-span-2">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#E4E0D3] pb-4">
            <div>
              <h2 className="font-editorial text-xl font-bold text-[#244B43]">
                Biomarker Trend Analytics
              </h2>
              <p className="text-xs text-[#6E7F7A]">
                {trend?.display_name ?? selectedMarker}{" "}
                {trend?.unit ? `(${trend.unit})` : ""} · Per-reading reference
                bands preserved
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <select
                aria-label="Select dashboard biomarker"
                value={selectedMarker}
                onChange={(e) => setSelectedMarker(e.target.value)}
                className="rounded-lg border border-[#D8D4C5] bg-[#FAF9F4] px-2.5 py-1.5 text-xs font-medium text-[#1A2E29]"
              >
                {TREND_BIOMARKERS.map((b) => (
                  <option key={b.canonical_name} value={b.canonical_name}>
                    {b.label}
                  </option>
                ))}
              </select>
              <div className="flex rounded-lg border border-[#D8D4C5] bg-[#FAF9F4] p-0.5 text-[11px]">
                {(["all", "5y", "3y", "1y", "6m"] as const).map((rf) => (
                  <button
                    key={rf}
                    type="button"
                    onClick={() => setRangeFilter(rf)}
                    className={`rounded-md px-2 py-1 font-medium uppercase ${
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
          </div>

          <div className="mt-4 h-64 w-full">
            {filteredTrendData.length > 0 ? (
              <ResponsiveContainer width="100%" height="100%">
                <ComposedChart
                  data={filteredTrendData}
                  margin={{ top: 10, right: 16, left: 0, bottom: 4 }}
                >
                  <CartesianGrid strokeDasharray="3 3" stroke={CHART_COLORS.grid} />
                  <XAxis
                    dataKey="timestamp"
                    type="number"
                    scale="time"
                    domain={["dataMin", "dataMax"]}
                    tickFormatter={(ts: number) => {
                      const d = new Date(ts);
                      return `${d.toLocaleString("en-US", { month: "short" })} '${String(d.getFullYear()).slice(-2)}`;
                    }}
                    tick={{ fill: "#4A5D58", fontSize: 11 }}
                    minTickGap={26}
                  />
                  <YAxis tick={{ fill: "#4A5D58", fontSize: 11 }} />
                  <Tooltip
                    labelFormatter={(ts) => {
                      const d = new Date(Number(ts));
                      return Number.isNaN(d.getTime())
                        ? String(ts)
                        : d.toISOString().slice(0, 10);
                    }}
                    contentStyle={{
                      backgroundColor: "#FFFFFF",
                      borderColor: "#D8D4C5",
                      borderRadius: "12px",
                      fontSize: "12px",
                    }}
                  />
                  <Area
                    type="monotone"
                    dataKey="ref_range"
                    stroke="none"
                    fill={CHART_COLORS.band}
                    fillOpacity={0.28}
                    name="Lab Reference Range"
                  />
                  <Line
                    type="monotone"
                    dataKey="value"
                    stroke={CHART_COLORS.forest}
                    strokeWidth={2.5}
                    dot={{ r: 4.5, fill: CHART_COLORS.teal, stroke: "#fff", strokeWidth: 2 }}
                    name="Measured Value"
                  />
                </ComposedChart>
              </ResponsiveContainer>
            ) : (
              <div className="flex h-full flex-col items-center justify-center rounded-xl border border-dashed border-[#D8D4C5] bg-[#FAF9F4] text-center">
                <BarChart3 className="h-7 w-7 text-[#6E7F7A]" />
                <p className="mt-2 text-xs font-medium text-[#4A5D58]">
                  No longitudinal observations yet for this biomarker.
                </p>
                <button
                  type="button"
                  onClick={() => onNavigate("upload")}
                  className="mt-2 text-xs font-semibold text-[#397F79] hover:underline"
                >
                  Upload a report to plot trends →
                </button>
              </div>
            )}
          </div>
        </div>

        {/* Organ-Panel Distribution Chart */}
        <div className="med-card-outlined flex flex-col justify-between rounded-2xl p-5">
          <div>
            <h2 className="font-editorial text-xl font-bold text-[#244B43]">
              Panel Distribution
            </h2>
            <p className="text-xs text-[#6E7F7A]">
              Normal vs. flagged biomarkers in latest report
            </p>
          </div>
          <div className="mt-4 h-52 w-full">
            {panelChartData.length > 0 ? (
              <ResponsiveContainer width="100%" height="100%">
                <BarChart
                  data={panelChartData}
                  margin={{ top: 8, right: 8, left: -18, bottom: 4 }}
                >
                  <CartesianGrid strokeDasharray="3 3" stroke={CHART_COLORS.grid} />
                  <XAxis
                    dataKey="panel"
                    tick={{ fill: "#4A5D58", fontSize: 10 }}
                  />
                  <YAxis allowDecimals={false} tick={{ fill: "#4A5D58", fontSize: 10 }} />
                  <Tooltip />
                  <Bar dataKey="normal" stackId="a" fill={CHART_COLORS.sage} radius={[0, 0, 0, 0]} name="Normal" />
                  <Bar dataKey="flagged" stackId="a" fill={CHART_COLORS.coral} radius={[4, 4, 0, 0]} name="Flagged" />
                </BarChart>
              </ResponsiveContainer>
            ) : (
              <div className="flex h-full items-center justify-center rounded-xl border border-dashed border-[#D8D4C5] bg-[#FAF9F4] text-xs text-[#6E7F7A]">
                Upload a report to see panel distribution
              </div>
            )}
          </div>
          {overview?.latest_report?.critical_alerts &&
            overview.latest_report.critical_alerts.length > 0 && (
              <div className="mt-3 rounded-xl border border-[#B94A48]/35 bg-[#FBEAEA] p-3 text-xs text-[#9A2F2E]">
                <p className="font-semibold">Critical Alerts Active</p>
                <p className="mt-0.5 truncate">
                  {overview.latest_report.critical_alerts[0]}
                </p>
              </div>
            )}
        </div>
      </section>

      {/* Supporting Panels: Recent Changes, Reminders, Assistant */}
      <section className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        <div className="med-card rounded-2xl p-5">
          <h3 className="font-editorial text-lg font-bold text-[#244B43]">
            Recent Biomarker Changes
          </h3>
          {overview && overview.recent_changes.length > 0 ? (
            <div className="mt-3 divide-y divide-[#E4E0D3]">
              {overview.recent_changes.slice(0, 5).map((c) => (
                <div
                  key={c.canonical_name}
                  className="flex items-center justify-between py-2.5 text-xs"
                >
                  <div>
                    <p className="font-semibold text-[#1A2E29]">
                      {c.display_name}
                    </p>
                    <p className="font-mono text-[11px] text-[#6E7F7A] tabular-nums">
                      {formatNumericValue(c.base_value)} →{" "}
                      {formatNumericValue(c.target_value)} {c.target_unit}
                    </p>
                  </div>
                  <StatusBadge status={c.target_status} />
                </div>
              ))}
            </div>
          ) : (
            <p className="mt-3 text-xs text-[#6E7F7A]">
              Upload at least 2 reports to compare changes automatically.
            </p>
          )}
        </div>

        <div className="med-card rounded-2xl p-5">
          <div className="flex items-center justify-between">
            <h3 className="font-editorial text-lg font-bold text-[#244B43]">
              Follow-Up Reminders
            </h3>
            <CalendarClock className="h-4 w-4 text-[#397F79]" />
          </div>
          {overview && overview.upcoming_reminders.length > 0 ? (
            <ul className="mt-3 space-y-2 text-xs">
              {overview.upcoming_reminders.map((r) => (
                <li
                  key={r.id}
                  className="rounded-xl border border-[#E4E0D3] bg-[#FAF9F4] p-2.5"
                >
                  <div className="flex justify-between font-semibold text-[#1A2E29]">
                    <span>{r.display_name}</span>
                    <span className="font-mono text-[#397F79]">{r.due_date}</span>
                  </div>
                  {r.reason && (
                    <p className="mt-0.5 text-[#4A5D58]">{r.reason}</p>
                  )}
                </li>
              ))}
            </ul>
          ) : (
            <p className="mt-3 text-xs text-[#6E7F7A]">
              No pending repeat-test reminders.
            </p>
          )}
          <button
            type="button"
            onClick={() => onNavigate("timeline")}
            className="mt-3 text-xs font-semibold text-[#397F79] hover:underline"
          >
            Open Timeline & Reminders →
          </button>
        </div>

        <div className="med-card rounded-2xl p-5">
          <div className="flex items-center justify-between">
            <h3 className="font-editorial text-lg font-bold text-[#244B43]">
              Ask MediTrack
            </h3>
            <MessageSquare className="h-4 w-4 text-[#397F79]" />
          </div>
          <p className="mt-1 text-xs text-[#6E7F7A]">
            Query your verified local records (cloud AI optional).
          </p>
          <form onSubmit={handleAsk} className="mt-3 space-y-2">
            <div className="flex gap-2">
              <input
                type="text"
                value={question}
                onChange={(e) => setQuestion(e.target.value)}
                placeholder="Ask about your latest report…"
                className="flex-1 rounded-lg border border-[#D8D4C5] bg-[#FAF9F4] px-3 py-1.5 text-xs text-[#1A2E29]"
              />
              <button
                type="submit"
                disabled={asking}
                className="rounded-lg bg-[#244B43] px-3 py-1.5 text-xs font-semibold text-white"
              >
                {asking ? "…" : "Ask"}
              </button>
            </div>
            <select
              aria-label="Dashboard AI model"
              value={selectedModel}
              onChange={(e) => setSelectedModel(e.target.value)}
              className="w-full rounded-lg border border-[#D8D4C5] bg-[#FAF9F4] px-2.5 py-1 text-[11px] font-medium text-[#1A2E29]"
            >
              {availableModels.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.label}
                </option>
              ))}
            </select>
            <label className="flex items-center gap-2 text-[11px] text-[#4A5D58]">
              <input
                type="checkbox"
                checked={aiConsent}
                onChange={(e) => setAiConsent(e.target.checked)}
                className="accent-[#244B43]"
              />
              <span>Allow Cloud AI synthesis</span>
            </label>
          </form>
          {answer && (
            <div className="mt-3 rounded-xl border border-[#E4E0D3] bg-[#FAF9F4] p-3 text-xs text-[#1A2E29]">
              <p className="leading-relaxed">{answer.answer}</p>
            </div>
          )}
        </div>
      </section>

      {/* Feature Discovery Grid (Reference-Inspired Pastel Cards) */}
      <section className="space-y-4">
        <div className="text-center">
          <h2 className="font-editorial text-2xl font-bold text-[#244B43]">
            Explore MediTrack Capabilities
          </h2>
          <p className="mt-1 text-xs text-[#4A5D58]">
            Every module connects directly to your local SQLite database and
            deterministic clinical engine.
          </p>
        </div>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {features.map((feat) => {
            const toneBg: Record<PastelTone, string> = {
              aqua: "bg-[#DCEDEA]",
              mint: "bg-[#E2EEE6]",
              sand: "bg-[#E9DFC9]",
              peach: "bg-[#F2DFD3]",
              blue: "bg-[#DCE7EF]",
              lavender: "bg-[#E9E5F0]",
              ivory: "bg-white",
            };
            return (
              <button
                key={feat.title}
                type="button"
                onClick={() => onNavigate(feat.tab)}
                className={`group rounded-2xl border border-[#2B3F39]/25 p-4 text-left transition-all duration-200 hover:-translate-y-0.5 hover:shadow-md ${toneBg[feat.tone]}`}
              >
                <div className="flex h-8 w-8 items-center justify-center rounded-lg border border-[#2B3F39]/20 bg-white/80 text-[#244B43]">
                  {feat.icon}
                </div>
                <h3 className="mt-3 font-display text-sm font-bold text-[#1A2E29]">
                  {feat.title}
                </h3>
                <p className="mt-1 text-xs leading-relaxed text-[#4A5D58]">
                  {feat.desc}
                </p>
              </button>
            );
          })}
        </div>
      </section>
    </div>
  );
}
