"use client";

import { useEffect, useRef, useState } from "react";
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  FileText,
  ShieldCheck,
  Upload,
} from "lucide-react";
import { fetchLlmHealth, uploadReport } from "@/lib/api";
import type { LlmHealthStatus, ReportDetail } from "@/lib/types";
import { EditorialHeader } from "./ui/DesignSystem";

const ACCEPTED_EXTENSIONS = [".pdf", ".jpg", ".jpeg", ".png"];
const MAX_FILE_BYTES = 10 * 1024 * 1024;

interface UploadReportTabProps {
  onUploadSuccess: (report: ReportDetail, durationSec?: number) => void;
  onAnalyzingChange?: (analyzing: boolean) => void;
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function UploadReportTab({
  onUploadSuccess,
  onAnalyzingChange,
}: UploadReportTabProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [consent, setConsent] = useState(false);
  const [isDragging, setIsDragging] = useState(false);
  const [isUploading, setIsUploading] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [llmHealth, setLlmHealth] = useState<LlmHealthStatus | null>(null);

  useEffect(() => {
    let cancelled = false;
    fetchLlmHealth()
      .then((status) => {
        if (!cancelled) setLlmHealth(status);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, []);

  function validateAndSelectFile(file: File | null) {
    setErrorMessage(null);
    if (!file) {
      setSelectedFile(null);
      return;
    }

    const lowerName = file.name.toLowerCase();
    if (!ACCEPTED_EXTENSIONS.some((ext) => lowerName.endsWith(ext))) {
      setSelectedFile(null);
      setErrorMessage(
        "Unsupported file type. Choose a .pdf, .jpg, .jpeg, or .png report."
      );
      return;
    }
    if (file.size === 0) {
      setSelectedFile(null);
      setErrorMessage("The selected file is empty.");
      return;
    }
    if (file.size > MAX_FILE_BYTES) {
      setSelectedFile(null);
      setErrorMessage(
        "File exceeds the 10 MB limit. Upload a smaller document."
      );
      return;
    }

    setSelectedFile(file);
  }

  async function runUpload() {
    setErrorMessage(null);
    if (!selectedFile) {
      setErrorMessage("Select a PDF or image lab report before continuing.");
      return;
    }
    if (!consent) {
      setErrorMessage(
        "Please check the consent confirmation box before uploading to cloud AI."
      );
      return;
    }

    setIsUploading(true);
    onAnalyzingChange?.(true);
    const startedAt = performance.now();
    try {
      const result = await uploadReport(selectedFile, true);
      const durationSec = Number(
        ((performance.now() - startedAt) / 1000).toFixed(1)
      );
      setSelectedFile(null);
      if (fileInputRef.current) fileInputRef.current.value = "";
      onUploadSuccess(result, durationSec);
    } catch (error) {
      setErrorMessage(
        error instanceof Error
          ? error.message
          : "Upload failed. Please verify the file and try again."
      );
    } finally {
      setIsUploading(false);
      onAnalyzingChange?.(false);
    }
  }

  const stepIndex = !selectedFile ? 1 : !consent ? 2 : isUploading ? 3 : 2;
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
        title="Upload Laboratory Report"
        subtitle="Documents are scrubbed locally with PyMuPDF before extraction, then scored deterministically in Python."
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
          { num: 1, title: "1. Select Lab Document", tone: "bg-[#E2EEE6]" },
          { num: 2, title: "2. Review Privacy & Consent", tone: "bg-[#DCEDEA]" },
          { num: 3, title: "3. Extract, Verify & Score", tone: "bg-[#E9DFC9]" },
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
          void runUpload();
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
            validateAndSelectFile(e.dataTransfer.files?.[0] ?? null);
          }}
          className={`flex cursor-pointer flex-col items-center justify-center rounded-3xl border-2 border-dashed p-10 text-center transition-colors ${
            isDragging
              ? "border-[#244B43] bg-[#E2EEE6]"
              : "border-[#2B3F39]/30 bg-white hover:border-[#244B43] hover:bg-[#FAF9F4]"
          }`}
        >
          <input
            ref={fileInputRef}
            id="report-file-input"
            type="file"
            accept=".pdf,.jpg,.jpeg,.png"
            onChange={(e) => validateAndSelectFile(e.target.files?.[0] ?? null)}
            className="sr-only"
          />
          <div className="flex h-12 w-12 items-center justify-center rounded-2xl border border-[#2B3F39]/20 bg-[#DCEDEA] text-[#244B43]">
            <Upload className="h-5 w-5" />
          </div>
          <p className="mt-4 font-display text-base font-bold text-[#1A2E29]">
            Drop your laboratory report here, or{" "}
            <span className="text-[#397F79] underline">browse files</span>
          </p>
          <p className="mt-1 text-xs text-[#6E7F7A]">
            Digital PDFs, scanned PDFs, JPG, and PNG up to 10 MB
          </p>
        </label>

        {selectedFile && (
          <div className="med-card-outlined flex items-center justify-between gap-3 rounded-2xl px-4 py-3.5">
            <div className="flex items-center gap-3 min-w-0">
              <FileText className="h-5 w-5 shrink-0 text-[#244B43]" />
              <div className="min-w-0">
                <p className="truncate text-sm font-semibold text-[#1A2E29]">
                  {selectedFile.name}
                </p>
                <p className="font-mono text-xs text-[#6E7F7A] tabular-nums">
                  {formatBytes(selectedFile.size)}
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => {
                setSelectedFile(null);
                setErrorMessage(null);
                if (fileInputRef.current) fileInputRef.current.value = "";
              }}
              className="rounded-full border border-[#D8D4C5] px-3 py-1 text-xs font-medium text-[#4A5D58] hover:bg-[#F3F0E5]"
            >
              Remove
            </button>
          </div>
        )}

        <div className="rounded-2xl border border-[#2B3F39]/25 bg-[#F3F0E5] p-5">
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
                PAN, and IDs from digital text, and crops the top 15% header of
                scanned pages before sending anonymized biomarker content to
                Google Gemini. Temporary files are deleted immediately after
                extraction.
              </p>
            </div>
          </label>
        </div>

        {errorMessage && (
          <div
            role="alert"
            className="flex items-start gap-2.5 rounded-2xl border border-[#B94A48]/40 bg-[#FBEAEA] px-4 py-3 text-sm text-[#9A2F2E]"
          >
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
            <span>{errorMessage}</span>
          </div>
        )}

        <div className="flex flex-col items-center justify-center gap-2.5 pt-2 text-center">
          <button
            type="submit"
            disabled={!selectedFile || !consent || isUploading}
            className="inline-flex items-center gap-2 rounded-full bg-[#244B43] px-7 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-[#1A3832] disabled:cursor-not-allowed disabled:opacity-45"
          >
            <span>
              {isUploading ? "Analyzing Report…" : "Analyze Lab Report"}
            </span>
            <ArrowRight className="h-4 w-4" />
          </button>
          <p className="text-xs text-[#6E7F7A]">
            Educational use only — never a medical diagnosis.
          </p>
        </div>
      </form>
    </div>
  );
}
