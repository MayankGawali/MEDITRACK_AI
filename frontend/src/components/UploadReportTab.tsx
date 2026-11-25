"use client";

import { useEffect, useRef, useState } from "react";
import { AlertTriangle, ArrowRight, FileText, Upload } from "lucide-react";
import { fetchLlmHealth, uploadReport } from "@/lib/api";
import type { LlmHealthStatus, ReportDetail } from "@/lib/types";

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
    const controller = new AbortController();
    fetchLlmHealth(controller.signal)
      .then((status) => {
        if (!controller.signal.aborted) setLlmHealth(status);
      })
      .catch(() => {
        // Ignore transient offline status or StrictMode unmount abort on initial mount.
      });
    return () => {
      controller.abort();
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

  function handleDragOver(event: React.DragEvent<HTMLLabelElement>) {
    event.preventDefault();
    event.stopPropagation();
    if (!isDragging) setIsDragging(true);
  }

  function handleDragLeave(event: React.DragEvent<HTMLLabelElement>) {
    event.preventDefault();
    event.stopPropagation();
    setIsDragging(false);
  }

  function handleDrop(event: React.DragEvent<HTMLLabelElement>) {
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
    onAnalyzingChange?.(true);
    const t0 = performance.now();
    try {
      const report = await uploadReport(selectedFile, consent);
      const durationSec = Number(((performance.now() - t0) / 1000).toFixed(1));
      setSelectedFile(null);
      if (fileInputRef.current) {
        fileInputRef.current.value = "";
      }
      onUploadSuccess(report, durationSec);
    } catch (error) {
      setErrorMessage(
        error instanceof Error
          ? error.message
          : "Unable to analyze report right now. Retry in 1 min."
      );
    } finally {
      setIsUploading(false);
      onAnalyzingChange?.(false);
    }
  }

  function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    void runUpload();
  }

  const quietStatusLine =
    selectedFile && !consent
      ? "Confirm privacy consent to continue."
      : llmHealth?.mock_ai
      ? "Offline mock mode active"
      : "PII scrubbed locally before extraction";

  return (
    <section
      aria-labelledby="upload-heading"
      className="animate-enter mx-auto max-w-2xl"
    >
      <div className="rounded-2xl border border-[#E5E5E5] bg-white p-6 shadow-[0_1px_2px_rgba(0,0,0,0.04)] sm:p-7">
        <div className="mb-5">
          <h2
            id="upload-heading"
            className="font-display text-2xl font-bold tracking-tight text-[#0F172A]"
          >
            Analyze Lab Document
          </h2>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          <label
            id="upload-dropzone"
            htmlFor="report-file-input"
            tabIndex={0}
            aria-disabled={isUploading}
            onDragOver={handleDragOver}
            onDragLeave={handleDragLeave}
            onDrop={(e) => {
              if (!isUploading) handleDrop(e);
            }}
            onClick={(e) => {
              if (isUploading) e.preventDefault();
            }}
            onKeyDown={(e) => {
              if (!isUploading && (e.key === "Enter" || e.key === " ")) {
                e.preventDefault();
                fileInputRef.current?.click();
              }
            }}
            className={`flex flex-col items-start justify-center rounded-lg border border-dashed px-5 py-6 transition-all duration-150 ease-out focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0F766E] ${
              isUploading
                ? "cursor-wait border-[#E5E5E5] bg-[#FAFAFA] opacity-60"
                : isDragging
                ? "cursor-pointer border-[#0F766E] bg-[#F0FDFA]"
                : "cursor-pointer border-[#475569]/35 bg-[#FAFAFA] hover:border-[#0F766E] hover:bg-white"
            }`}
          >
            <input
              id="report-file-input"
              ref={fileInputRef}
              type="file"
              accept=".pdf,.jpg,.jpeg,.png"
              onChange={handleFileChange}
              aria-label="Upload lab report file"
              className="sr-only"
            />
            <span className="flex items-center gap-3.5">
              <Upload
                className="h-5 w-5 shrink-0 text-[#0F766E]"
                aria-hidden="true"
              />
              <span>
                <span className="block text-sm font-semibold text-[#0F172A]">
                  Select a file{" "}
                  <span className="font-normal text-[#475569]">
                    or drag and drop here
                  </span>
                </span>
                <span className="mt-0.5 block text-xs text-[#475569]">
                  PDF, JPG, JPEG, or PNG up to 10 MB
                </span>
              </span>
            </span>
          </label>

          {selectedFile && (
            <div className="flex items-center justify-between gap-3 border-t border-[#E5E5E5] pt-4 text-sm">
              <div className="flex min-w-0 items-center gap-3">
                <FileText
                  className="h-4 w-4 shrink-0 text-[#0F766E]"
                  aria-hidden="true"
                />
                <div className="min-w-0">
                  <p className="truncate font-medium text-[#0F172A]">
                    {selectedFile.name}
                  </p>
                  <p className="font-mono text-xs text-[#475569] tabular-nums">
                    {formatBytes(selectedFile.size)}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={handleClearFile}
                disabled={isUploading}
                className="shrink-0 rounded-xl border border-[#E5E5E5] bg-white px-3 py-1.5 text-xs font-medium text-[#0F172A] transition-all duration-150 ease-out hover:bg-[#FAFAFA] active:scale-[0.98] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0F766E] disabled:opacity-50"
              >
                Remove
              </button>
            </div>
          )}

          <div className="border-t border-[#E5E5E5] pt-4">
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
                className="mt-0.5 h-4 w-4 rounded border-[#E5E5E5] accent-[#0F766E] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0F766E]"
              />
              <span className="text-sm leading-5 text-[#475569]">
                <strong className="font-semibold text-[#0F172A]">
                  Privacy consent:
                </strong>{" "}
                Patient names, contact numbers, IDs, and scan headers are
                removed locally before de-identified text is sent to cloud AI
                for extraction. Uploaded files are deleted immediately after
                processing, and outputs are educational only.
              </span>
            </label>
          </div>

          {errorMessage && (
            <div
              role="alert"
              className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-[#FECACA] bg-[#FEF2F2] px-4 py-3 text-sm text-[#B91C1C]"
            >
              <div className="flex items-start gap-2.5">
                <AlertTriangle
                  className="mt-0.5 h-4 w-4 shrink-0"
                  aria-hidden="true"
                />
                <span>{errorMessage}</span>
              </div>
              {selectedFile && consent && !isUploading && (
                <button
                  type="button"
                  onClick={() => void runUpload()}
                  className="rounded-xl border border-[#FECACA] bg-white px-3 py-1.5 text-xs font-semibold text-[#B91C1C] transition-all duration-150 ease-out hover:bg-[#FEF2F2] active:scale-[0.98]"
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
              className="space-y-3 border-t border-[#E5E5E5] pt-4"
            >
              <p className="text-xs font-medium text-[#0F766E]">
                Extracting biomarkers and checking deterministic reference
                ranges...
              </p>
              <div className="grid grid-cols-3 gap-3">
                <div className="skeleton-shimmer h-12 rounded-lg" />
                <div className="skeleton-shimmer h-12 rounded-lg" />
                <div className="skeleton-shimmer h-12 rounded-lg" />
              </div>
              <div className="space-y-2 pt-1">
                <div className="skeleton-shimmer h-3.5 w-2/5 rounded" />
                <div className="skeleton-shimmer h-3.5 w-full rounded" />
                <div className="skeleton-shimmer h-3.5 w-4/5 rounded" />
              </div>
            </div>
          )}

          <div className="flex flex-col gap-3 border-t border-[#E5E5E5] pt-4 sm:flex-row sm:items-center sm:justify-between">
            <p className="text-xs text-[#475569]">{quietStatusLine}</p>

            <button
              type="submit"
              disabled={!selectedFile || !consent || isUploading}
              className="group inline-flex h-10 items-center justify-center gap-2 rounded-xl bg-[#0F766E] px-5 text-sm font-semibold text-white transition-all duration-150 ease-out hover:bg-[#0D655E] active:scale-[0.98] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0F766E] disabled:cursor-not-allowed disabled:bg-[#E5E5E5] disabled:text-[#475569]"
            >
              <span>
                {isUploading ? "Extracting biomarkers..." : "Analyze Lab Report"}
              </span>
              {!isUploading && (
                <ArrowRight
                  className="h-4 w-4 transition-transform duration-150 ease-out group-hover:translate-x-1"
                  aria-hidden="true"
                />
              )}
            </button>
          </div>
        </form>
      </div>
    </section>
  );
}
