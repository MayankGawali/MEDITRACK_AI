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

  async function runUpload() {
    setErrorMessage(null);

    if (!selectedFile) {
      setErrorMessage("Select a lab report file to upload.");
      return;
    }
    if (!consent) {
      setErrorMessage(
        "Privacy consent is required before sending de-identified text to AI."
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
          : "Unable to analyze report right now. Retry in 1 min."
      );
    } finally {
      setIsUploading(false);
    }
  }

  function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    void runUpload();
  }

  return (
    <section aria-labelledby="upload-heading" className="mx-auto max-w-2xl">
      <div className="rounded-xl border border-[#E5E5E5] bg-white p-6 shadow-[0_1px_2px_rgba(0,0,0,0.04)]">
        <div className="mb-6">
          <h2
            id="upload-heading"
            className="text-2xl font-bold tracking-tight text-[#111111]"
          >
            Upload Lab Report
          </h2>
          <p className="mt-1 text-sm text-[#6B7280]">
            Add a digital PDF or scan (.pdf, .jpg, .jpeg, .png, max 10 MB).
            Ranges and status flags are evaluated deterministically in Python.
          </p>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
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
            className={`flex flex-col items-start justify-center rounded-xl border border-dashed px-6 py-8 transition focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#111111] ${
              isUploading
                ? "cursor-wait border-[#E5E5E5] bg-[#FAFAFA] opacity-60"
                : isDragging
                ? "cursor-pointer border-[#111111] bg-white"
                : "cursor-pointer border-[#D1D5DB] bg-[#FAFAFA] hover:border-[#111111] hover:bg-white"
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
            <div className="flex items-center gap-3">
              <svg
                className="h-5 w-5 shrink-0 text-[#6B7280]"
                fill="none"
                viewBox="0 0 24 24"
                strokeWidth={1.6}
                stroke="currentColor"
                aria-hidden="true"
              >
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  d="M3 16.5v2.25A2.25 2.25 0 0 0 5.25 21h13.5A2.25 2.25 0 0 0 21 18.75V16.5m-13.5-9L12 3m0 0 4.5 4.5M12 3v13.5"
                />
              </svg>
              <div>
                <label
                  htmlFor="report-file-input"
                  onClick={(e) => e.stopPropagation()}
                  className="cursor-pointer text-sm font-medium text-[#111111]"
                >
                  Select a file{" "}
                  <span className="font-normal text-[#6B7280]">
                    or drag and drop here
                  </span>
                </label>
                <p className="mt-0.5 text-xs text-[#6B7280]">
                  PDF, JPG, JPEG, PNG up to 10 MB
                </p>
              </div>
            </div>
          </div>

          {selectedFile && (
            <div className="flex items-center justify-between border-t border-[#F3F4F6] pt-4 text-sm">
              <div className="min-w-0 pr-3">
                <p className="truncate font-medium text-[#111111]">
                  {selectedFile.name}
                </p>
                <p className="font-mono text-xs text-[#6B7280] tabular-nums">
                  {formatBytes(selectedFile.size)}
                </p>
              </div>
              <button
                type="button"
                onClick={handleClearFile}
                disabled={isUploading}
                className="shrink-0 rounded-lg border border-[#E5E5E5] bg-white px-3 py-1.5 text-xs font-medium text-[#111111] transition hover:bg-[#FAFAFA] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#111111] disabled:opacity-50"
              >
                Remove
              </button>
            </div>
          )}

          <div className="border-t border-[#F3F4F6] pt-4">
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
                className="mt-0.5 h-4 w-4 rounded border-[#D1D5DB] accent-[#111111] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#111111]"
              />
              <span className="text-sm leading-5 text-[#6B7280]">
                <strong className="font-medium text-[#111111]">
                  Privacy consent:
                </strong>{" "}
                Patient names, phones, emails, and IDs (or the top 15% header on
                scans) are stripped locally before de-identified data is sent
                sequentially to Groq, Gemini, or OpenRouter AI. Raw uploaded files
                are deleted immediately after extraction. Outputs are educational
                only.
              </span>
            </label>
          </div>

          {errorMessage && (
            <div
              role="alert"
              className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-[#FECACA] bg-[#FEF2F2] px-4 py-3 text-sm text-[#DC2626]"
            >
              <span>{errorMessage}</span>
              {selectedFile && consent && !isUploading && (
                <button
                  type="button"
                  onClick={() => void runUpload()}
                  className="rounded-md border border-[#FECACA] bg-white px-2.5 py-1 text-xs font-medium text-[#DC2626] hover:bg-[#FEF2F2]"
                >
                  Retry
                </button>
              )}
            </div>
          )}

          {isUploading && (
            <div
              role="status"
              aria-live="polite"
              className="space-y-2.5 border-t border-[#F3F4F6] pt-4"
            >
              <p className="text-xs font-medium text-[#111111]">
                Extracting biomarkers &amp; checking deterministic ranges...
              </p>
              <div className="space-y-2">
                <div className="h-3 w-3/4 animate-pulse rounded bg-[#E5E5E5]" />
                <div className="h-3 w-1/2 animate-pulse rounded bg-[#E5E5E5]" />
              </div>
            </div>
          )}

          <div className="flex flex-col gap-3 border-t border-[#F3F4F6] pt-4 sm:flex-row sm:items-center sm:justify-between">
            <div className="space-y-1">
              <p className="text-xs text-[#6B7280]">
                {selectedFile && !consent
                  ? "Confirm privacy consent to continue."
                  : "Local API at http://localhost:8000"}
              </p>
              {llmHealth && (
                <div className="flex flex-wrap items-center gap-3 text-xs text-[#6B7280]">
                  <span>Providers:</span>
                  {(
                    [
                      ["Groq", llmHealth.groq],
                      ["Gemini", llmHealth.gemini],
                      ["OpenRouter", llmHealth.openrouter],
                    ] as const
                  ).map(([label, ready]) => (
                    <span
                      key={label}
                      className="inline-flex items-center gap-1.5 text-[#6B7280]"
                    >
                      <span
                        className={`h-1.5 w-1.5 rounded-full ${
                          ready ? "bg-[#16A34A]" : "bg-[#D1D5DB]"
                        }`}
                      />
                      {label}
                    </span>
                  ))}
                  {llmHealth.mock_ai && (
                    <span className="font-mono text-[11px] text-[#B45309]">
                      MOCK_AI
                    </span>
                  )}
                </div>
              )}
            </div>

            <button
              type="submit"
              disabled={!selectedFile || !consent || isUploading}
              className="inline-flex items-center justify-center rounded-lg bg-[#111111] px-4 py-2.5 text-sm font-medium text-white transition hover:bg-[#333333] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#111111] disabled:cursor-not-allowed disabled:bg-[#E5E5E5] disabled:text-[#6B7280]"
            >
              {isUploading ? "Extracting biomarkers..." : "Analyze Lab Report"}
            </button>
          </div>
        </form>
      </div>
    </section>
  );
}
