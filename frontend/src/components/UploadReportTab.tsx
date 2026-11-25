"use client";

import { useEffect, useRef, useState } from "react";
import { fetchLlmHealth, uploadReport } from "@/lib/api";
import type { LlmHealthStatus, ReportDetail } from "@/lib/types";

const ACCEPTED_EXTENSIONS = [".pdf", ".jpg", ".jpeg", ".png"];
const MAX_FILE_BYTES = 10 * 1024 * 1024;

interface UploadReportTabProps {
  onUploadSuccess: (report: ReportDetail) => void;
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function UploadReportTab({ onUploadSuccess }: UploadReportTabProps) {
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
      .catch(() => {
        // Ignore transient offline status on initial mount.
      });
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
    const hasValidExt = ACCEPTED_EXTENSIONS.some((ext) =>
      lowerName.endsWith(ext)
    );
    if (!hasValidExt) {
      setSelectedFile(null);
      setErrorMessage(
        "Unsupported file type. Please choose a .pdf, .jpg, .jpeg, or .png lab report."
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
        "File exceeds the 10 MB size limit. Please upload a smaller document."
      );
      return;
    }

    setSelectedFile(file);
  }

  function handleFileChange(event: React.ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0] ?? null;
    validateAndSelectFile(file);
  }

  function handleDragOver(event: React.DragEvent<HTMLDivElement>) {
    event.preventDefault();
    event.stopPropagation();
    if (!isDragging) setIsDragging(true);
  }

  function handleDragLeave(event: React.DragEvent<HTMLDivElement>) {
    event.preventDefault();
    event.stopPropagation();
    setIsDragging(false);
  }

  function handleDrop(event: React.DragEvent<HTMLDivElement>) {
    event.preventDefault();
    event.stopPropagation();
    setIsDragging(false);
    const droppedFile = event.dataTransfer.files?.[0] ?? null;
    validateAndSelectFile(droppedFile);
  }

  function handleClearFile() {
    setSelectedFile(null);
    setErrorMessage(null);
    if (fileInputRef.current) {
      fileInputRef.current.value = "";
    }
  }

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setErrorMessage(null);

    if (!selectedFile) {
      setErrorMessage("Please select a lab report file to upload.");
      return;
    }
    if (!consent) {
      setErrorMessage(
        "Explicit privacy consent is required before sending a report to cloud AI."
      );
      return;
    }

    setIsUploading(true);
    try {
      const report = await uploadReport(selectedFile, consent);
      setSelectedFile(null);
      if (fileInputRef.current) {
        fileInputRef.current.value = "";
      }
      onUploadSuccess(report);
    } catch (error) {
      setErrorMessage(
        error instanceof Error
          ? error.message
          : "Failed to upload and analyze the report."
      );
    } finally {
      setIsUploading(false);
    }
  }

  return (
    <section aria-labelledby="upload-heading" className="mx-auto max-w-2xl">
      <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm sm:p-8">
        <div className="mb-6">
          <h2
            id="upload-heading"
            className="text-xl font-semibold text-slate-900"
          >
            Upload Laboratory Report
          </h2>
          <p className="mt-1 text-sm text-slate-600">
            Upload a digital PDF or scanned report image (`.pdf`, `.jpg`, `.jpeg`,
            `.png`, up to 10 MB) to extract biomarkers and compute clinical
            status ranges deterministically.
          </p>
        </div>

        <form onSubmit={handleSubmit} className="space-y-6">
          <div
            role="button"
            tabIndex={0}
            aria-disabled={isUploading}
            onDragOver={handleDragOver}
            onDragLeave={handleDragLeave}
            onDrop={(e) => {
              if (!isUploading) handleDrop(e);
            }}
            onClick={() => {
              if (!isUploading) fileInputRef.current?.click();
            }}
            onKeyDown={(e) => {
              if (!isUploading && (e.key === "Enter" || e.key === " ")) {
                e.preventDefault();
                fileInputRef.current?.click();
              }
            }}
            className={`relative flex flex-col items-center justify-center rounded-xl border-2 border-dashed px-6 py-10 text-center transition focus:outline-none focus:ring-2 focus:ring-teal-600 focus:ring-offset-2 ${
              isUploading
                ? "cursor-wait border-slate-200 bg-slate-100/70 opacity-75"
                : isDragging
                ? "cursor-pointer border-teal-600 bg-teal-50/70"
                : "cursor-pointer border-slate-300 bg-slate-50/70 hover:border-teal-500 hover:bg-teal-50/30"
            }`}
          >
            <input
              id="report-file-input"
              ref={fileInputRef}
              type="file"
              accept=".pdf,.jpg,.jpeg,.png"
              onChange={handleFileChange}
              onClick={(e) => e.stopPropagation()}
              aria-label="Upload lab report file"
              className="sr-only"
            />
            <div className="mb-3 flex h-12 w-12 items-center justify-center rounded-full bg-teal-100 text-teal-700">
              <svg
                className="h-6 w-6"
                fill="none"
                viewBox="0 0 24 24"
                strokeWidth={1.8}
                stroke="currentColor"
                aria-hidden="true"
              >
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  d="M3 16.5v2.25A2.25 2.25 0 0 0 5.25 21h13.5A2.25 2.25 0 0 0 21 18.75V16.5m-13.5-9L12 3m0 0 4.5 4.5M12 3v13.5"
                />
              </svg>
            </div>
            <label
              htmlFor="report-file-input"
              onClick={(e) => e.stopPropagation()}
              className="cursor-pointer text-sm font-medium text-teal-700 hover:text-teal-800"
            >
              Click to select a file{" "}
              <span className="font-normal text-slate-600">
                or drag and drop here
              </span>
            </label>
            <p className="mt-1 text-xs text-slate-500">
              Supported formats: PDF, JPG, JPEG, PNG (max 10 MB)
            </p>
          </div>

          {selectedFile && (
            <div className="flex items-center justify-between rounded-xl border border-teal-200 bg-teal-50/60 px-4 py-3 text-sm">
              <div className="min-w-0 pr-3">
                <p className="truncate font-medium text-slate-900">
                  {selectedFile.name}
                </p>
                <p className="text-xs text-slate-600 font-mono tabular-nums">
                  {formatBytes(selectedFile.size)}
                </p>
              </div>
              <button
                type="button"
                onClick={handleClearFile}
                disabled={isUploading}
                className="shrink-0 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100 disabled:opacity-50"
              >
                Remove
              </button>
            </div>
          )}

          <div className="rounded-xl border border-slate-200 bg-slate-50 p-4">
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
                  if (e.target.checked) setErrorMessage(null);
                }}
                disabled={isUploading}
                className="mt-0.5 h-4 w-4 rounded border-slate-300 text-teal-700 focus:ring-teal-600"
              />
              <span className="text-sm leading-relaxed text-slate-700">
                <strong className="font-semibold text-slate-900">
                  Privacy &amp; Cloud AI Processing Consent:
                </strong>{" "}
                I understand that patient identity headers, phone numbers,
                emails, and government IDs (or the top 15% header band on
                scanned images) are stripped locally before de-identified text or
                cropped images are processed sequentially via Groq, Gemini, or
                OpenRouter AI. Raw uploaded files are deleted immediately after
                analysis, all status classifications are computed
                deterministically, and outputs are educational only.
              </span>
            </label>
          </div>

          {errorMessage && (
            <div
              role="alert"
              className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800"
            >
              {errorMessage}
            </div>
          )}

          {isUploading && (
            <div
              role="status"
              className="rounded-xl border border-teal-200 bg-teal-50/70 px-4 py-3 text-xs leading-relaxed text-teal-900"
            >
              Scrubbing patient identifiers locally and running sequential cloud
              extraction (Groq → Gemini → OpenRouter) with deterministic Python
              range evaluation. Raw temporary files are deleted immediately
              after analysis.
            </div>
          )}

          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="space-y-1">
              <p className="text-xs text-slate-500">
                {selectedFile && !consent
                  ? "Confirm privacy consent above to analyze."
                  : "Processed locally at http://localhost:8000"}
              </p>
              {llmHealth && (
                <div className="flex flex-wrap items-center gap-2 text-[11px] text-slate-500">
                  <span>Fallback chain:</span>
                  {(
                    [
                      ["Groq", llmHealth.groq],
                      ["Gemini", llmHealth.gemini],
                      ["OpenRouter", llmHealth.openrouter],
                    ] as const
                  ).map(([label, ready]) => (
                    <span
                      key={label}
                      className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 ${
                        ready
                          ? "border-emerald-200 bg-emerald-50 text-emerald-800"
                          : "border-slate-200 bg-slate-100 text-slate-500"
                      }`}
                    >
                      <span
                        className={`h-1.5 w-1.5 rounded-full ${
                          ready ? "bg-emerald-500" : "bg-slate-400"
                        }`}
                      />
                      {label}
                    </span>
                  ))}
                  {llmHealth.mock_ai && (
                    <span className="rounded-full border border-amber-200 bg-amber-50 px-2 py-0.5 text-amber-800">
                      MOCK_AI
                    </span>
                  )}
                </div>
              )}
            </div>
            <button
              type="submit"
              disabled={!selectedFile || !consent || isUploading}
              className="inline-flex items-center justify-center gap-2 rounded-xl bg-teal-700 px-5 py-2.5 text-sm font-semibold text-white shadow-sm transition hover:bg-teal-800 focus:outline-none focus:ring-2 focus:ring-teal-600 focus:ring-offset-2 disabled:cursor-not-allowed disabled:bg-slate-300 disabled:text-slate-600"
            >
              {isUploading ? (
                <>
                  <span
                    className="h-4 w-4 animate-spin rounded-full border-2 border-white border-t-transparent"
                    aria-hidden="true"
                  />
                  Analyzing Report...
                </>
              ) : (
                "Analyze Lab Report"
              )}
            </button>
          </div>
        </form>
      </div>
    </section>
  );
}
