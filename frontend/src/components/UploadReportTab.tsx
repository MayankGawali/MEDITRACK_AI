"use client";

import { useEffect, useRef, useState } from "react";
import {
  AlertTriangle,
  ArrowRight,
  CalendarClock,
  CheckCircle2,
  Cpu,
  FileText,
  RefreshCw,
  ShieldCheck,
  Trash2,
  Upload,
} from "lucide-react";
import {
  DEFAULT_AI_MODELS,
  fetchAiModels,
  fetchLlmHealth,
  updateReportMetadata,
  uploadReport,
  type AiModelOption,
} from "@/lib/api";
import type { LlmHealthStatus, ReportDetail } from "@/lib/types";
import { EditorialHeader } from "./ui/DesignSystem";

const ACCEPTED_EXTENSIONS = [".pdf", ".jpg", ".jpeg", ".png"];
const MAX_FILE_BYTES = 10 * 1024 * 1024;

interface QueuedFileItem {
  id: string;
  file: File;
  status: "queued" | "processing" | "succeeded" | "failed" | "skipped";
  error?: string | null;
  validationWarning?: string | null;
  result?: ReportDetail;
  confirmDateInput?: string;
}

interface UploadReportTabProps {
  onUploadSuccess: (
    report: ReportDetail,
    durationSec?: number,
    shouldNavigate?: boolean
  ) => void;
  onAnalyzingChange?: (analyzing: boolean, pendingCount?: number) => void;
  onOpenReport?: (reportId: number) => void;
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function UploadReportTab({
  onUploadSuccess,
  onAnalyzingChange,
  onOpenReport,
}: UploadReportTabProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const nextItemIdRef = useRef(1);
  const [queue, setQueue] = useState<QueuedFileItem[]>([]);
  const [consent, setConsent] = useState(false);
  const [duplicateAction, setDuplicateAction] = useState<"allow" | "skip" | "replace">("allow");
  const [isDragging, setIsDragging] = useState(false);
  const [isUploading, setIsUploading] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [llmHealth, setLlmHealth] = useState<LlmHealthStatus | null>(null);
  const [availableModels, setAvailableModels] = useState<AiModelOption[]>(DEFAULT_AI_MODELS);
  const [selectedModel, setSelectedModel] = useState<string>("auto");

  useEffect(() => {
    let cancelled = false;
    fetchLlmHealth()
      .then((status) => {
        if (!cancelled) setLlmHealth(status);
      })
      .catch(() => {});
    fetchAiModels()
      .then((models) => {
        if (!cancelled && models.length > 0) setAvailableModels(models);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, []);

  function addFilesToQueue(fileList: FileList | File[] | null) {
    setErrorMessage(null);
    if (!fileList || fileList.length === 0) return;

    const additions: QueuedFileItem[] = [];
    for (const file of Array.from(fileList)) {
      const lowerName = file.name.toLowerCase();
      let warning: string | null = null;
      if (!ACCEPTED_EXTENSIONS.some((ext) => lowerName.endsWith(ext))) {
        warning = "Unsupported type (expected .pdf, .jpg, .jpeg, or .png).";
      } else if (file.size === 0) {
        warning = "File is empty (0 bytes).";
      } else if (file.size > MAX_FILE_BYTES) {
        warning = "Exceeds 10 MB per-file limit.";
      }
      const itemId = `q-${nextItemIdRef.current++}`;
      additions.push({
        id: itemId,
        file,
        status: warning ? "failed" : "queued",
        error: warning,
        validationWarning: warning,
      });
    }

    setQueue((prev) => [...prev, ...additions]);
    if (fileInputRef.current) fileInputRef.current.value = "";
  }

  function removeItem(id: string) {
    setQueue((prev) => prev.filter((item) => item.id !== id));
  }

  async function processSingleItem(item: QueuedFileItem): Promise<ReportDetail | null> {
    if (item.validationWarning) return null;
    setQueue((prev) =>
      prev.map((q) => (q.id === item.id ? { ...q, status: "processing", error: null } : q))
    );
    try {
      const res = await uploadReport(
        item.file,
        true,
        duplicateAction,
        selectedModel
      );

      setQueue((prev) =>
        prev.map((q) =>
          q.id === item.id
            ? {
                ...q,
                status: "succeeded",
                result: res,
                confirmDateInput: res.report_date,
              }
            : q
        )
      );
      return res;
    } catch (error) {
      const msg = error instanceof Error ? error.message : "Extraction failed.";
      const isSkipped = msg.startsWith("SKIPPED:");
      setQueue((prev) =>
        prev.map((q) =>
          q.id === item.id
            ? {
                ...q,
                status: isSkipped ? "skipped" : "failed",
                error: isSkipped ? msg.replace("SKIPPED:", "") : msg,
              }
            : q
        )
      );
      return null;
    }
  }

  async function runBatchUpload(itemsToRun?: QueuedFileItem[]) {
    setErrorMessage(null);
    const targets = itemsToRun ?? queue.filter((q) => q.status === "queued" || q.status === "failed");
    const validTargets = targets.filter((t) => !t.validationWarning);

    if (queue.length === 0) {
      setErrorMessage("Select one or more PDF or image lab reports before continuing.");
      return;
    }
    if (validTargets.length === 0) {
      setErrorMessage("No valid queued documents remain to process.");
      return;
    }
    if (!consent) {
      setErrorMessage(
        "Please check the consent confirmation box before uploading to cloud AI."
      );
      return;
    }

    setIsUploading(true);
    onAnalyzingChange?.(true, validTargets.length);

    try {
      for (let idx = 0; idx < validTargets.length; idx++) {
        const item = validTargets[idx];
        const tStart = performance.now();
        const res = await processSingleItem(item);
        const durationSec = Number(((performance.now() - tStart) / 1000).toFixed(1));
        onAnalyzingChange?.(true, validTargets.length - (idx + 1));
        if (res) {
          // Immediately surface each completed report to Report Analysis & Overview
          // Navigate automatically only when analyzing a single file
          onUploadSuccess(res, durationSec, validTargets.length === 1);
        }
      }
    } finally {
      setIsUploading(false);
      onAnalyzingChange?.(false, 0);
    }
  }

  async function confirmDateForItem(item: QueuedFileItem) {
    if (!item.result || !item.confirmDateInput) return;
    try {
      const updated = await updateReportMetadata(item.result.report_id, {
        selected_observation_date: item.confirmDateInput,
      });
      setQueue((prev) =>
        prev.map((q) => (q.id === item.id ? { ...q, result: updated } : q))
      );
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : "Failed to update date.");
    }
  }

  const pendingCount = queue.filter((q) => !q.validationWarning && (q.status === "queued" || q.status === "failed")).length;
  const succeededCount = queue.filter((q) => q.status === "succeeded").length;
  const failedCount = queue.filter((q) => q.status === "failed").length;

  const stepIndex = queue.length === 0 ? 1 : !consent ? 2 : isUploading || succeededCount > 0 ? 3 : 2;
  const providerLabel = llmHealth?.mock_ai
    ? "Offline Mock Mode (MOCK_AI=true)"
    : llmHealth?.gemini
      ? "Gemini 3.8 Flash + 3.5 Flash-Lite Ready"
      : llmHealth === null
        ? "Checking AI provider…"
        : "Gemini API key not configured";

  return (
    <div className="space-y-6">
      <EditorialHeader
        title="Upload Laboratory Reports"
        subtitle="Upload single or multiple historical reports (.pdf, .jpg, .png). Actual lab dates are extracted automatically and reports are arranged chronologically."
        actions={
          <div className="inline-flex items-center gap-2 rounded-full border border-[#2B3F39]/25 bg-[#DCEDEA] px-3.5 py-1.5 text-xs font-medium text-[#244B43]">
            <span
              className={`h-2 w-2 rounded-full ${
                llmHealth?.gemini || llmHealth?.mock_ai
                  ? "bg-[#244B43]"
                  : "bg-[#C4842D]"
              }`}
            />
            <span>{providerLabel}</span>
          </div>
        }
      />

      {/* Workflow Stepper */}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        {[
          { num: 1, title: "1. Select 1 or More Reports", tone: "bg-[#E2EEE6]" },
          { num: 2, title: "2. Privacy Consent & Duplicates", tone: "bg-[#DCEDEA]" },
          { num: 3, title: "3. Extract, Confirm Dates & Score", tone: "bg-[#E9DFC9]" },
        ].map((step) => {
          const active = stepIndex >= step.num;
          return (
            <div
              key={step.num}
              className={`flex items-center gap-2.5 rounded-2xl border px-4 py-3 text-xs font-semibold transition-colors ${
                active
                  ? `${step.tone} border-[#2B3F39]/30 text-[#244B43]`
                  : "border-[#D8D4C5] bg-white text-[#6E7F7A]"
              }`}
            >
              <CheckCircle2 className="h-4 w-4 shrink-0" />
              <span>{step.title}</span>
            </div>
          );
        })}
      </div>

      <form
        onSubmit={(e) => {
          e.preventDefault();
          void runBatchUpload();
        }}
        className="space-y-5"
      >
        <label
          id="upload-dropzone"
          htmlFor="report-file-input"
          tabIndex={0}
          onDragOver={(e) => {
            e.preventDefault();
            e.stopPropagation();
            if (!isDragging) setIsDragging(true);
          }}
          onDragLeave={(e) => {
            e.preventDefault();
            e.stopPropagation();
            setIsDragging(false);
          }}
          onDrop={(e) => {
            e.preventDefault();
            e.stopPropagation();
            setIsDragging(false);
            addFilesToQueue(e.dataTransfer.files);
          }}
          className={`flex cursor-pointer flex-col items-center justify-center rounded-3xl border-2 border-dashed p-9 text-center transition-colors ${
            isDragging
              ? "border-[#244B43] bg-[#E2EEE6]"
              : "border-[#2B3F39]/30 bg-white hover:border-[#244B43] hover:bg-[#FAF9F4]"
          }`}
        >
          <input
            ref={fileInputRef}
            id="report-file-input"
            type="file"
            multiple
            accept=".pdf,.jpg,.jpeg,.png"
            onChange={(e) => addFilesToQueue(e.target.files)}
            className="sr-only"
          />
          <div className="flex h-12 w-12 items-center justify-center rounded-2xl border border-[#2B3F39]/20 bg-[#DCEDEA] text-[#244B43]">
            <Upload className="h-5 w-5" />
          </div>
          <p className="mt-4 font-display text-base font-bold text-[#1A2E29]">
            Drop one or multiple lab reports here, or{" "}
            <span className="text-[#397F79] underline">browse files</span>
          </p>
          <p className="mt-1 text-xs text-[#6E7F7A]">
            Supports multi-PDF & multi-image batches (JPG, PNG, PDF up to 10 MB each) · Partial success supported
          </p>
        </label>

        {/* Queued & Processed Document List */}
        {queue.length > 0 && (
          <div className="med-card-outlined overflow-hidden rounded-2xl">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#E4E0D3] bg-[#F3F0E5] px-5 py-3 text-xs">
              <span className="font-bold text-[#244B43]">
                Document Queue ({queue.length}) · {succeededCount} Succeeded · {failedCount} Failed
              </span>
              {!isUploading && (
                <button
                  type="button"
                  onClick={() => setQueue([])}
                  className="text-[11px] font-semibold text-[#6E7F7A] hover:text-[#244B43]"
                >
                  Clear Queue
                </button>
              )}
            </div>

            <div className="divide-y divide-[#E4E0D3] bg-white">
              {queue.map((item) => {
                const rep = item.result as (ReportDetail & {
                  date_source?: string;
                  requires_date_confirmation?: boolean;
                  report_type?: string;
                }) | undefined;
                return (
                  <div key={item.id} className="space-y-2 p-4 text-xs">
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <div className="flex min-w-0 items-center gap-3">
                        <FileText className="h-4 w-4 shrink-0 text-[#244B43]" />
                        <div className="min-w-0">
                          <p className="truncate font-semibold text-[#1A2E29]">
                            {item.file.name}
                          </p>
                          <p className="font-mono text-[11px] text-[#6E7F7A]">
                            {formatBytes(item.file.size)}
                            {rep
                              ? ` · ${rep.lab_name} · ${rep.report_date} (${rep.readings.length} markers)${
                                  rep.provider_used ? ` · ${rep.provider_used}` : ""
                                }`
                              : ""}
                          </p>
                        </div>
                      </div>

                      <div className="flex items-center gap-2">
                        <span
                          className={`rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${
                            item.status === "succeeded"
                              ? "bg-[#E2EEE6] text-[#244B43]"
                              : item.status === "processing"
                                ? "bg-[#DCEDEA] text-[#244B43]"
                                : item.status === "skipped"
                                  ? "bg-[#E9DFC9] text-[#5C461B]"
                                  : item.status === "failed"
                                    ? "bg-[#FBEAEA] text-[#9A2F2E]"
                                    : "bg-[#F3F0E5] text-[#4A5D58]"
                          }`}
                        >
                          {item.status === "processing"
                            ? "Extracting…"
                            : item.status === "succeeded"
                              ? "Processed"
                              : item.status === "skipped"
                                ? "Duplicate Skipped"
                                : item.status === "failed"
                                  ? "Failed"
                                  : "Ready"}
                        </span>

                        {item.status === "failed" && !item.validationWarning && !isUploading && (
                          <button
                            type="button"
                            onClick={() => void runBatchUpload([item])}
                            className="inline-flex items-center gap-1 rounded-full border border-[#D8D4C5] px-2.5 py-1 text-[11px] font-medium text-[#244B43] hover:bg-[#F3F0E5]"
                          >
                            <RefreshCw className="h-3 w-3" />
                            <span>Retry</span>
                          </button>
                        )}

                        {rep && onOpenReport && (
                          <button
                            type="button"
                            onClick={() => onOpenReport(rep.report_id)}
                            className="rounded-full bg-[#DCEDEA] px-2.5 py-1 text-[11px] font-semibold text-[#244B43]"
                          >
                            Open
                          </button>
                        )}

                        {!isUploading && item.status !== "succeeded" && (
                          <button
                            type="button"
                            onClick={() => removeItem(item.id)}
                            aria-label={`Remove ${item.file.name}`}
                            className="rounded-lg p-1 text-[#6E7F7A] hover:bg-[#F3F0E5]"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        )}
                      </div>
                    </div>

                    {item.error && (
                      <p className="rounded-lg bg-[#FBEAEA] px-3 py-1.5 text-[11px] text-[#9A2F2E]">
                        {item.error}
                      </p>
                    )}

                    {rep?.requires_date_confirmation && (
                      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#C4842D]/35 bg-[#E9DFC9]/70 px-3 py-2 text-[11px]">
                        <span className="inline-flex items-center gap-1.5 font-medium text-[#5C461B]">
                          <CalendarClock className="h-3.5 w-3.5" />
                          Date requires confirmation (source: {rep.date_source ?? "inferred"}):
                        </span>
                        <div className="flex items-center gap-1.5">
                          <input
                            type="date"
                            value={item.confirmDateInput ?? rep.report_date}
                            onChange={(e) =>
                              setQueue((prev) =>
                                prev.map((q) =>
                                  q.id === item.id ? { ...q, confirmDateInput: e.target.value } : q
                                )
                              )
                            }
                            className="rounded-lg border border-[#D8D4C5] bg-white px-2 py-1 font-mono text-[11px]"
                          />
                          <button
                            type="button"
                            onClick={() => void confirmDateForItem(item)}
                            className="rounded-full bg-[#244B43] px-2.5 py-1 font-semibold text-white"
                          >
                            Confirm Date
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* Duplicate Policy + Consent */}
        <div className="grid grid-cols-1 gap-4 md:grid-cols-12">
          <div className="rounded-2xl border border-[#2B3F39]/25 bg-[#F3F0E5] p-5 md:col-span-8">
            <label
              htmlFor="cloud-consent-checkbox"
              className="flex cursor-pointer items-start gap-3"
            >
              <input
                id="cloud-consent-checkbox"
                type="checkbox"
                checked={consent}
                onChange={(e) => {
                  setConsent(e.target.checked);
                  setErrorMessage(null);
                }}
                className="mt-0.5 h-4 w-4 rounded border-[#2B3F39] accent-[#244B43]"
              />
              <div className="text-xs leading-relaxed text-[#4A5D58]">
                <span className="inline-flex items-center gap-1.5 font-semibold text-[#244B43]">
                  <ShieldCheck className="h-4 w-4" />
                  Explicit Cloud AI Processing Consent
                </span>
                <p className="mt-1">
                  MediTrack strips patient names, phone numbers, emails, Aadhaar,
                  PAN, and IDs locally, and crops the top 15% header of scanned
                  pages before sending anonymized biomarker content to Google
                  Gemini. Temporary files are deleted immediately after extraction.
                </p>
              </div>
            </label>
          </div>

          <div className="rounded-2xl border border-[#D8D4C5] bg-white p-5 text-xs md:col-span-4 space-y-4">
            <div>
              <label
                htmlFor="ai-model-select"
                className="flex items-center gap-1.5 font-semibold text-[#244B43]"
              >
                <Cpu className="h-3.5 w-3.5" />
                <span>AI Extraction Model</span>
              </label>
              <p className="mt-0.5 text-[11px] text-[#6E7F7A]">
                Auto-falls back through remaining models if the selected model fails.
              </p>
              <select
                id="ai-model-select"
                aria-label="AI extraction model"
                value={selectedModel}
                onChange={(e) => setSelectedModel(e.target.value)}
                className="mt-2 w-full rounded-xl border border-[#D8D4C5] bg-[#FAF9F4] px-3 py-2 text-xs font-medium text-[#1A2E29]"
              >
                {availableModels.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.label}
                  </option>
                ))}
              </select>
            </div>

            <div className="border-t border-[#E4E0D3] pt-3">
              <p className="font-semibold text-[#244B43]">Duplicate Report Handling</p>
              <p className="mt-0.5 text-[11px] text-[#6E7F7A]">
                Matches by file hash, biomarker fingerprint, or lab + date.
              </p>
              <select
                aria-label="Duplicate handling"
                value={duplicateAction}
                onChange={(e) =>
                  setDuplicateAction(e.target.value as "allow" | "skip" | "replace")
                }
                className="mt-2 w-full rounded-xl border border-[#D8D4C5] bg-[#FAF9F4] px-3 py-2 text-xs font-medium text-[#1A2E29]"
              >
                <option value="allow">Keep Both (Preserve All)</option>
                <option value="skip">Skip Duplicates</option>
                <option value="replace">Replace Matching Report</option>
              </select>
            </div>
          </div>
        </div>

        {errorMessage && (
          <div
            role="alert"
            className="flex flex-wrap items-center justify-between gap-2.5 rounded-2xl border border-[#B94A48]/40 bg-[#FBEAEA] px-4 py-3 text-sm text-[#9A2F2E]"
          >
            <div className="flex items-start gap-2.5">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
              <span>{errorMessage}</span>
            </div>
            {failedCount > 0 && !isUploading && (
              <button
                type="button"
                onClick={() =>
                  void runBatchUpload(
                    queue.filter((q) => q.status === "failed" && !q.validationWarning)
                  )
                }
                className="inline-flex items-center gap-1.5 rounded-full border border-[#B94A48]/40 bg-white px-3 py-1 text-xs font-semibold text-[#9A2F2E] hover:bg-[#F3F0E5]"
              >
                <RefreshCw className="h-3.5 w-3.5" />
                <span>Retry Failed</span>
              </button>
            )}
          </div>
        )}

        <div className="flex flex-col items-center justify-center gap-2.5 pt-2 text-center">
          <div className="flex flex-wrap items-center justify-center gap-3">
            <button
              type="submit"
              disabled={pendingCount === 0 || !consent || isUploading}
              className="inline-flex items-center gap-2 rounded-full bg-[#244B43] px-7 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-[#1A3832] disabled:cursor-not-allowed disabled:opacity-45"
            >
              <span>
                {isUploading
                  ? "Analyzing Reports…"
                  : pendingCount > 1
                    ? `Analyze ${pendingCount} Lab Reports`
                    : "Analyze Lab Report"}
              </span>
              <ArrowRight className="h-4 w-4" />
            </button>

            {failedCount > 0 && !isUploading && (
              <button
                type="button"
                onClick={() =>
                  void runBatchUpload(
                    queue.filter((q) => q.status === "failed" && !q.validationWarning)
                  )
                }
                className="inline-flex items-center gap-1.5 rounded-full border border-[#B94A48]/40 bg-[#FBEAEA] px-5 py-2.5 text-sm font-semibold text-[#9A2F2E] hover:bg-[#F5DADA]"
              >
                <RefreshCw className="h-4 w-4" />
                <span>Retry Failed ({failedCount})</span>
              </button>
            )}
          </div>
          <p className="text-xs text-[#6E7F7A]">
            Educational use only — never a medical diagnosis.
          </p>
        </div>
      </form>
    </div>
  );
}
