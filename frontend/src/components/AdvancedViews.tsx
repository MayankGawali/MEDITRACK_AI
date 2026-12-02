"use client";

import { useEffect, useState } from "react";
import {
  Activity,
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  Cpu,
  HeartPulse,
  MessageSquare,
  ShieldCheck,
  Sparkles,
} from "lucide-react";
import {
  DEFAULT_AI_MODELS,
  askAssistant,
  fetchAiModels,
  fetchOrganExplorer,
  fetchQualitySummary,
  type AiModelOption,
} from "@/lib/api";
import type {
  AssistantResponse,
  DataQualityResponse,
  OrganExplorerResponse,
} from "@/lib/types";
import {
  EditorialHeader,
  PastelKpiCard,
  StatusBadge,
  formatNumericValue,
  formatReferenceRange,
  type PastelTone,
} from "./ui/DesignSystem";

const PANEL_TONES: PastelTone[] = [
  "mint",
  "aqua",
  "blue",
  "sand",
  "peach",
  "lavender",
  "mint",
  "aqua",
];

export function OrganExplorerView({
  onOpenTrend,
}: {
  onOpenTrend: (canonicalName: string) => void;
}) {
  const [data, setData] = useState<OrganExplorerResponse | null>(null);
  const [selectedPanel, setSelectedPanel] = useState<string>("Lipid Profile");

  useEffect(() => {
    fetchOrganExplorer()
      .then((res) => {
        setData(res);
        const firstPopulated = res.systems.find((s) => s.tracked_count > 0);
        if (firstPopulated) setSelectedPanel(firstPopulated.panel);
      })
      .catch(() => {});
  }, []);

  const activeSystem =
    data?.systems.find((s) => s.panel === selectedPanel) ?? data?.systems[0];

  return (
    <div className="space-y-6">
      <EditorialHeader
        title="Organ-System Explorer"
        subtitle="Explore your recorded laboratory biomarkers grouped by clinical organ panel."
      />

      {data && (
        <div className="rounded-2xl border border-[#2B3F39]/25 bg-[#F3F0E5] px-4 py-3 text-xs text-[#4A5D58]">
          {data.note}
        </div>
      )}

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        {(data?.systems ?? []).map((sys, idx) => {
          const active = sys.panel === selectedPanel;
          const tone = PANEL_TONES[idx % PANEL_TONES.length];
          const toneCls: Record<PastelTone, string> = {
            mint: "bg-[#E2EEE6]",
            aqua: "bg-[#DCEDEA]",
            blue: "bg-[#DCE7EF]",
            sand: "bg-[#E9DFC9]",
            peach: "bg-[#F2DFD3]",
            lavender: "bg-[#E9E5F0]",
            ivory: "bg-white",
          };
          return (
            <button
              key={sys.panel}
              type="button"
              onClick={() => setSelectedPanel(sys.panel)}
              className={`rounded-2xl border p-4 text-left transition-all ${
                active
                  ? "border-[#244B43] ring-2 ring-[#244B43]/20 " + toneCls[tone]
                  : "border-[#D8D4C5] bg-white hover:bg-[#FAF9F4]"
              }`}
            >
              <div className="flex items-center justify-between">
                <HeartPulse className="h-4 w-4 text-[#244B43]" />
                {sys.flagged_count > 0 && (
                  <span className="rounded-full bg-[#FBEAEA] px-2 py-0.5 text-[10px] font-semibold text-[#9A2F2E]">
                    {sys.flagged_count} flagged
                  </span>
                )}
              </div>
              <p className="mt-2 font-display text-xs font-bold text-[#1A2E29]">
                {sys.panel}
              </p>
              <p className="mt-0.5 font-mono text-[11px] text-[#6E7F7A]">
                {sys.tracked_count} tracked
              </p>
            </button>
          );
        })}
      </div>

      {activeSystem && (
        <div className="med-card-outlined rounded-2xl p-5">
          <h2 className="font-editorial text-xl font-bold text-[#244B43]">
            {activeSystem.panel}
          </h2>
          {activeSystem.biomarkers.length > 0 ? (
            <div className="mt-4 grid grid-cols-1 gap-3 md:grid-cols-2">
              {activeSystem.biomarkers.map((b) => (
                <div
                  key={b.canonical_name}
                  className="flex items-center justify-between rounded-xl border border-[#E4E0D3] bg-[#FAF9F4] p-3.5 text-xs"
                >
                  <div>
                    <p className="font-semibold text-[#1A2E29]">
                      {b.display_name}
                    </p>
                    <p className="mt-0.5 font-mono text-[11px] text-[#6E7F7A]">
                      {b.latest_date} · {b.lab_name} ·{" "}
                      {formatReferenceRange(b.ref_min, b.ref_max, b.unit)}
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <div className="text-right">
                      <p className="font-mono font-bold text-[#244B43]">
                        {formatNumericValue(b.latest_value)} {b.unit}
                      </p>
                      <StatusBadge status={b.status} />
                    </div>
                    <button
                      type="button"
                      onClick={() => onOpenTrend(b.canonical_name)}
                      className="rounded-full bg-[#DCEDEA] px-2.5 py-1 text-[11px] font-semibold text-[#244B43]"
                    >
                      Trend
                    </button>
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <p className="mt-3 text-sm text-[#6E7F7A]">
              No biomarkers recorded in this organ system yet.
            </p>
          )}
        </div>
      )}
    </div>
  );
}

export function QualityCenterView({
  onOpenReport,
}: {
  onOpenReport: (reportId: number) => void;
}) {
  const [data, setData] = useState<DataQualityResponse | null>(null);

  useEffect(() => {
    fetchQualitySummary().then(setData).catch(() => {});
  }, []);

  return (
    <div className="space-y-6">
      <EditorialHeader
        title="Health Data Quality & Extraction Confidence"
        subtitle="Monitors completeness, missing units or reference bounds, and verification status of stored lab data (not a clinical health score)."
      />

      {data && (
        <>
          <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
            <PastelKpiCard
              title="Avg Data Quality"
              value={`${data.average_quality_score}/100`}
              subtitle={`${data.total_reports} reports`}
              icon={<CheckCircle2 className="h-4 w-4" />}
              tone="mint"
            />
            <PastelKpiCard
              title="Needs Review"
              value={data.unverified_reports}
              subtitle="Unverified reports"
              icon={<AlertTriangle className="h-4 w-4" />}
              tone="sand"
            />
            <PastelKpiCard
              title="Missing Units / Bounds"
              value={data.missing_unit_count + data.missing_bounds_count}
              subtitle={`${data.missing_unit_count} units · ${data.missing_bounds_count} bounds`}
              icon={<Activity className="h-4 w-4" />}
              tone="peach"
            />
            <PastelKpiCard
              title="User Corrections"
              value={data.user_corrected_count}
              subtitle="Audited edits"
              icon={<ShieldCheck className="h-4 w-4" />}
              tone="aqua"
            />
          </div>

          <div className="med-card-outlined overflow-hidden rounded-2xl">
            <div className="border-b border-[#E4E0D3] bg-[#F3F0E5] px-5 py-3 text-xs font-bold text-[#244B43]">
              Report Ingestion Quality Audit
            </div>
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-[#E4E0D3] text-[#6E7F7A]">
                  <th className="px-4 py-3">Date</th>
                  <th className="px-4 py-3">Laboratory</th>
                  <th className="px-4 py-3">Source</th>
                  <th className="px-4 py-3">Quality Score</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E4E0D3] bg-white">
                {data.report_quality_list.map((rep) => (
                  <tr key={rep.report_id}>
                    <td className="px-4 py-3 font-mono">{rep.report_date}</td>
                    <td className="px-4 py-3 font-medium text-[#1A2E29]">
                      {rep.lab_name}
                    </td>
                    <td className="px-4 py-3 font-mono text-[#6E7F7A]">
                      {rep.source_type}
                    </td>
                    <td className="px-4 py-3 font-mono font-bold text-[#244B43]">
                      {rep.quality_score}/100
                    </td>
                    <td className="px-4 py-3">
                      <span
                        className={`rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${
                          rep.verification_status === "verified"
                            ? "bg-[#E2EEE6] text-[#244B43]"
                            : "bg-[#F7EEDB] text-[#8F5B14]"
                        }`}
                      >
                        {rep.verification_status}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-right">
                      <button
                        type="button"
                        onClick={() => onOpenReport(rep.report_id)}
                        className="inline-flex items-center gap-1 rounded-full bg-[#DCEDEA] px-3 py-1 font-semibold text-[#244B43]"
                      >
                        <span>Review</span>
                        <ArrowRight className="h-3 w-3" />
                      </button>
                    </td>
                  </tr>
                ))}
                {data.report_quality_list.length === 0 && (
                  <tr>
                    <td
                      colSpan={6}
                      className="px-4 py-8 text-center text-[#6E7F7A]"
                    >
                      No reports uploaded yet.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </>
      )}
    </div>
  );
}

const SUGGESTED_QUESTIONS = [
  "What does my latest report contain?",
  "Compare my latest two reports",
  "Show all my previous Hemoglobin measurements",
  "Show all my previous HbA1c measurements",
  "Show the historical trend of Vitamin D",
];

export function AskMediTrackView() {
  const [question, setQuestion] = useState("");
  const [consent, setConsent] = useState(false);
  const [availableModels, setAvailableModels] = useState<AiModelOption[]>(DEFAULT_AI_MODELS);
  const [selectedModel, setSelectedModel] = useState("auto");
  const [loading, setLoading] = useState(false);
  const [history, setHistory] = useState<
    Array<{ question: string; response: AssistantResponse }>
  >([]);

  useEffect(() => {
    let cancelled = false;
    fetchAiModels()
      .then((models) => {
        if (!cancelled && models.length > 0) setAvailableModels(models);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, []);

  async function submitQuestion(qText: string) {
    if (!qText.trim()) return;
    setLoading(true);
    try {
      const res = await askAssistant(qText.trim(), consent, selectedModel);
      setHistory((prev) => [{ question: qText.trim(), response: res }, ...prev]);
      setQuestion("");
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="space-y-6">
      <EditorialHeader
        title="Ask MediTrack AI"
        subtitle="Retrieval-grounded educational assistant powered by your verified local database records."
      />

      <div className="med-card-outlined rounded-2xl p-5 space-y-4">
        <div className="flex flex-wrap gap-2">
          {SUGGESTED_QUESTIONS.map((q) => (
            <button
              key={q}
              type="button"
              onClick={() => void submitQuestion(q)}
              className="rounded-full border border-[#D8D4C5] bg-[#FAF9F4] px-3 py-1.5 text-xs font-medium text-[#244B43] hover:bg-[#E2EEE6]"
            >
              {q}
            </button>
          ))}
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            void submitQuestion(question);
          }}
          className="space-y-3"
        >
          <div className="flex gap-2">
            <input
              type="text"
              value={question}
              onChange={(e) => setQuestion(e.target.value)}
              placeholder="Ask a question about your uploaded laboratory history…"
              className="flex-1 rounded-xl border border-[#D8D4C5] bg-[#FAF9F4] px-4 py-2.5 text-sm text-[#1A2E29]"
            />
            <button
              type="submit"
              disabled={loading || !question.trim()}
              className="inline-flex items-center gap-1.5 rounded-xl bg-[#244B43] px-5 py-2.5 text-xs font-semibold text-white disabled:opacity-50"
            >
              <MessageSquare className="h-3.5 w-3.5" />
              <span>{loading ? "Retrieving…" : "Ask"}</span>
            </button>
          </div>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <label className="flex items-center gap-2 text-xs text-[#4A5D58]">
              <input
                type="checkbox"
                checked={consent}
                onChange={(e) => setConsent(e.target.checked)}
                className="accent-[#244B43]"
              />
              <span>
                Allow sending minimized retrieved records to Cloud AI
                (leave unchecked for offline deterministic retrieval)
              </span>
            </label>
            <div className="flex items-center gap-2">
              <Cpu className="h-3.5 w-3.5 text-[#244B43]" />
              <select
                aria-label="Ask MediTrack AI model"
                value={selectedModel}
                onChange={(e) => setSelectedModel(e.target.value)}
                className="rounded-lg border border-[#D8D4C5] bg-[#FAF9F4] px-2.5 py-1 text-xs font-medium text-[#1A2E29]"
              >
                {availableModels.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.label}
                  </option>
                ))}
              </select>
            </div>
          </div>
        </form>
      </div>

      <div className="space-y-4">
        {history.map((item, idx) => (
          <div key={idx} className="med-card-outlined rounded-2xl p-5 space-y-3">
            <p className="font-display text-sm font-bold text-[#244B43]">
              Q: {item.question}
            </p>
            <p className="text-sm leading-relaxed text-[#1A2E29]">
              {item.response.answer}
            </p>
            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#E4E0D3] pt-2.5 text-[11px] text-[#6E7F7A]">
              <span className="inline-flex items-center gap-1">
                <Sparkles className="h-3 w-3 text-[#397F79]" />
                {item.response.used_cloud_ai
                  ? `${item.response.model_used || "Cloud AI"} (Grounded)`
                  : "Offline Local Retrieval"}
              </span>
              <span>
                Sources:{" "}
                {item.response.sources
                  .map((s) => `#${s.report_id} (${s.report_date})`)
                  .join(", ") || "None"}
              </span>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
