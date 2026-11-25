"use client";

import { useEffect, useMemo, useState } from "react";
import { Activity, ArrowRight } from "lucide-react";
import {
  deleteReport,
  fetchReportDetail,
  fetchReports,
  isAbortError,
} from "@/lib/api";
import { useReducedMotion } from "@/lib/motion";
import type { ReportDetail, ReportSummary } from "@/lib/types";
import {
  BIOLOGICAL_STATES,
  BloodStream3D,
  deriveBiologicalStateFromReadings,
  type BiologicalStateId,
} from "./BloodStream3D";
import { ReportBreakdownTab } from "./ReportBreakdownTab";
import { TrendTrackerTab } from "./TrendTrackerTab";
import { UploadReportTab } from "./UploadReportTab";

type ActiveTab = "upload" | "breakdown" | "trends";

export function MediTrackDashboard() {
  const reducedMotion = useReducedMotion();
  const [activeTab, setActiveTab] = useState<ActiveTab>("upload");
  const [reports, setReports] = useState<ReportSummary[]>([]);
  const [activeReport, setActiveReport] = useState<ReportDetail | null>(null);
  const [isBreakdownLoading, setIsBreakdownLoading] = useState(false);
  const [isDeletingReport, setIsDeletingReport] = useState(false);
  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [streamPaused, setStreamPaused] = useState(false);
  const [showHudTooltip, setShowHudTooltip] = useState(false);
  const [manualBioState, setManualBioState] = useState<BiologicalStateId | null>(
    null
  );
  const [breakdownError, setBreakdownError] = useState<string | null>(null);
  const [justUploadedReportId, setJustUploadedReportId] = useState<number | null>(
    null
  );
  const [uploadLatencySec, setUploadLatencySec] = useState<
    Record<number, number>
  >({});
  const [selectedBiomarker, setSelectedBiomarker] = useState("hemoglobin");
  const [trendRefreshVersion, setTrendRefreshVersion] = useState(0);

  const reportDerivedState = useMemo(
    () => deriveBiologicalStateFromReadings(activeReport?.readings),
    [activeReport]
  );
  const activeBioState: BiologicalStateId = manualBioState ?? reportDerivedState;
  const activeBioConfig = BIOLOGICAL_STATES[activeBioState];

  function scrollToWorkspace() {
    if (typeof window !== "undefined") {
      document
        .getElementById("workspace-panel")
        ?.scrollIntoView({ behavior: reducedMotion ? "auto" : "smooth" });
    }
  }

  function focusUploadWorkspace() {
    setActiveTab("upload");
    scrollToWorkspace();
    if (typeof window !== "undefined") {
      window.requestAnimationFrame(() => {
        document
          .getElementById("upload-dropzone")
          ?.focus({ preventScroll: true });
      });
    }
  }

  async function refreshReportsAndSelect(preferredId?: number | null) {
    setIsBreakdownLoading(true);
    setBreakdownError(null);
    try {
      const list = await fetchReports();
      setReports(list);
      if (list.length === 0) {
        setActiveReport(null);
        return;
      }
      const targetId =
        preferredId && list.some((r) => r.report_id === preferredId)
          ? preferredId
          : list[0].report_id;
      const detail = await fetchReportDetail(targetId);
      setActiveReport(detail);
      setManualBioState(null);
    } catch (error) {
      setBreakdownError(
        error instanceof Error
          ? error.message
          : "Unable to connect to MediTrack backend at http://localhost:8000."
      );
    } finally {
      setIsBreakdownLoading(false);
    }
  }

  useEffect(() => {
    const controller = new AbortController();

    async function loadInitialReports() {
      try {
        const list = await fetchReports(controller.signal);
        if (controller.signal.aborted) return;
        setReports(list);
        if (list.length > 0) {
          setIsBreakdownLoading(true);
          setBreakdownError(null);
          const detail = await fetchReportDetail(
            list[0].report_id,
            controller.signal
          );
          if (!controller.signal.aborted) {
            setActiveReport(detail);
          }
        }
      } catch (error) {
        if (controller.signal.aborted || isAbortError(error)) return;
        setBreakdownError(
          error instanceof Error
            ? error.message
            : "Unable to connect to MediTrack backend at http://localhost:8000."
        );
      } finally {
        if (!controller.signal.aborted) {
          setIsBreakdownLoading(false);
        }
      }
    }

    void loadInitialReports();
    return () => {
      controller.abort();
    };
  }, []);

  async function handleSelectReport(reportId: number) {
    setIsBreakdownLoading(true);
    setBreakdownError(null);
    try {
      const detail = await fetchReportDetail(reportId);
      setActiveReport(detail);
      setManualBioState(null);
    } catch (error) {
      setBreakdownError(
        error instanceof Error ? error.message : "Failed to load report detail."
      );
    } finally {
      setIsBreakdownLoading(false);
    }
  }

  async function handleDeleteReport(reportId: number) {
    setIsDeletingReport(true);
    setBreakdownError(null);
    try {
      await deleteReport(reportId);
      if (justUploadedReportId === reportId) {
        setJustUploadedReportId(null);
      }
      setManualBioState(null);
      setTrendRefreshVersion((prev) => prev + 1);
      await refreshReportsAndSelect(null);
    } catch (error) {
      setBreakdownError(
        error instanceof Error ? error.message : "Failed to delete report."
      );
    } finally {
      setIsDeletingReport(false);
    }
  }

  async function handleUploadSuccess(
    uploaded: ReportDetail,
    durationSec?: number
  ) {
    if (typeof durationSec === "number" && Number.isFinite(durationSec)) {
      setUploadLatencySec((prev) => ({
        ...prev,
        [uploaded.report_id]: durationSec,
      }));
    }
    setActiveReport(uploaded);
    setManualBioState(null);
    setJustUploadedReportId(uploaded.report_id);
    setBreakdownError(null);
    setActiveTab("breakdown");
    scrollToWorkspace();
    setTrendRefreshVersion((prev) => prev + 1);
    try {
      const updatedList = await fetchReports();
      setReports(updatedList);
    } catch {
      // Keep activeReport visible even if summary refresh fails transiently.
    }
  }

  function handleOpenTrend(canonicalName: string) {
    setSelectedBiomarker(canonicalName);
    setActiveTab("trends");
    scrollToWorkspace();
  }

  async function handleOpenReportFromTrend(reportId: number) {
    setActiveTab("breakdown");
    scrollToWorkspace();
    await handleSelectReport(reportId);
  }

  const isEffectivelyPaused = streamPaused || reducedMotion;

  return (
    <div className="flex min-h-screen flex-col bg-[#FAFAFA] text-[#0F172A] print:bg-white">
      <header className="no-print relative z-30 border-b border-[#E5E5E5] bg-white">
        <div className="mx-auto flex max-w-[1200px] flex-col gap-3 px-4 py-3 sm:px-6 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex items-center gap-3">
            <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-[#0F766E] text-xs font-bold tracking-tight text-white">
              MT
            </div>
            <span className="font-display text-base font-bold tracking-tight text-[#0F172A]">
              MediTrack
            </span>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2.5 sm:justify-end sm:gap-3">
            <nav
              role="tablist"
              aria-label="MediTrack views"
              className="flex flex-wrap items-center gap-1 rounded-xl border border-[#E5E5E5] bg-[#FAFAFA] p-1 sm:inline-flex"
            >
              <button
                type="button"
                role="tab"
                aria-selected={activeTab === "upload"}
                onClick={() => setActiveTab("upload")}
                className={`whitespace-nowrap rounded-lg px-2.5 py-1.5 text-xs font-medium transition active:scale-[0.98] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0F766E] sm:px-3.5 sm:text-sm ${
                  activeTab === "upload"
                    ? "border border-[#E5E5E5] bg-white text-[#0F172A] shadow-[0_1px_2px_rgba(0,0,0,0.04)]"
                    : "border border-transparent text-[#475569] hover:text-[#0F172A]"
                }`}
              >
                Upload Report
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={activeTab === "breakdown"}
                onClick={() => setActiveTab("breakdown")}
                className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg px-2.5 py-1.5 text-xs font-medium transition active:scale-[0.98] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0F766E] sm:gap-2 sm:px-3.5 sm:text-sm ${
                  activeTab === "breakdown"
                    ? "border border-[#E5E5E5] bg-white text-[#0F172A] shadow-[0_1px_2px_rgba(0,0,0,0.04)]"
                    : "border border-transparent text-[#475569] hover:text-[#0F172A]"
                }`}
              >
                <span>Report Breakdown</span>
                {reports.length > 0 && (
                  <span className="rounded-md border border-[#E5E5E5] bg-[#FAFAFA] px-1.5 py-0.5 font-mono text-[11px] font-semibold text-[#0F172A] tabular-nums">
                    {reports.length}
                  </span>
                )}
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={activeTab === "trends"}
                onClick={() => setActiveTab("trends")}
                className={`whitespace-nowrap rounded-lg px-2.5 py-1.5 text-xs font-medium transition active:scale-[0.98] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0F766E] sm:px-3.5 sm:text-sm ${
                  activeTab === "trends"
                    ? "border border-[#E5E5E5] bg-white text-[#0F172A] shadow-[0_1px_2px_rgba(0,0,0,0.04)]"
                    : "border border-transparent text-[#475569] hover:text-[#0F172A]"
                }`}
              >
                Trend Tracker
              </button>
            </nav>

            <div
              className="relative"
              onMouseEnter={() => setShowHudTooltip(true)}
              onMouseLeave={() => setShowHudTooltip(false)}
            >
              <button
                id="stream-toggle-button"
                type="button"
                onClick={() => setStreamPaused((prev) => !prev)}
                onFocus={() => setShowHudTooltip(true)}
                onBlur={() => setShowHudTooltip(false)}
                aria-pressed={!isEffectivelyPaused}
                aria-describedby="stream-hud-tooltip"
                disabled={reducedMotion}
                className="inline-flex items-center gap-2 rounded-xl border border-[#E5E5E5] bg-white px-3 py-1.5 text-xs font-medium text-[#0F172A] transition hover:bg-[#FAFAFA] active:scale-[0.98] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0F766E] disabled:opacity-70"
              >
                <span
                  aria-hidden="true"
                  className={`h-2 w-2 rounded-full ${
                    isEffectivelyPaused ? "bg-[#475569]" : "bg-[#0F766E]"
                  }`}
                />
                <span className="tabular-nums">
                  {isEffectivelyPaused ? "Stream: Paused" : "Stream: Live"}
                </span>
              </button>

              {showHudTooltip && (
                <div
                  id="stream-hud-tooltip"
                  role="tooltip"
                  className="absolute left-0 z-40 mt-2 w-72 max-w-[calc(100vw-3rem)] rounded-2xl border border-[#E5E5E5] bg-white p-3.5 text-xs text-[#475569] shadow-[0_8px_24px_rgba(0,0,0,0.06)] sm:left-auto sm:right-0"
                >
                  <p className="font-semibold text-[#0F172A]">
                    3D Hemodynamic Studio Stream
                  </p>
                  <p className="mt-1 text-[11px] leading-4 text-[#475569]">
                    Active mode: <strong>{activeBioConfig.label}</strong>
                  </p>
                  <p className="mt-1.5 text-[11px] leading-4 text-[#475569]">
                    {activeBioConfig.description}
                  </p>
                </div>
              )}
            </div>
          </div>
        </div>
      </header>

      {activeTab === "upload" && (
        <section
          aria-label="Interactive Biological Studio Hero"
          className="no-print relative min-h-[340px] overflow-hidden border-b border-[#E5E5E5] bg-[#FAFAFA] lg:min-h-[380px]"
        >
          <BloodStream3D
            biologicalState={activeBioState}
            isAnalyzing={isAnalyzing}
            paused={streamPaused}
          />

          <div className="relative z-10 mx-auto grid max-w-[1200px] grid-cols-1 items-center gap-6 px-4 py-8 sm:px-6 lg:grid-cols-12 lg:py-12">
            <div className="space-y-4 lg:col-span-7">
              <h1 className="font-display max-w-xl text-4xl font-bold leading-[1.05] tracking-[-0.04em] text-[#0F172A] sm:text-[42px]">
                Understand every lab report with clinical precision.
              </h1>

              <p className="max-w-lg text-sm leading-6 text-[#475569]">
                De-identify documents locally, evaluate biomarkers against exact
                laboratory intervals, and follow longitudinal shifts over time.
              </p>

              <div className="pt-1">
                <button
                  type="button"
                  onClick={focusUploadWorkspace}
                  className="group inline-flex items-center gap-2 rounded-xl bg-[#0F766E] px-5 py-2.5 text-sm font-semibold text-white transition-all duration-150 ease-out hover:bg-[#0D655E] active:scale-[0.98] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0F766E]"
                >
                  <span>Upload Lab Report</span>
                  <ArrowRight
                    className="h-4 w-4 transition-transform duration-150 ease-out group-hover:translate-x-1"
                    aria-hidden="true"
                  />
                </button>
              </div>

              <div className="w-fit max-w-full rounded-2xl border border-[#E5E5E5] bg-white/80 p-2.5 backdrop-blur-xl">
                <div className="mb-1.5 flex flex-wrap items-center justify-between gap-2 px-1.5 text-[11px] text-[#475569]">
                  <span className="inline-flex items-center gap-1.5 font-medium">
                    <Activity
                      className="h-3.5 w-3.5 text-[#0F766E]"
                      aria-hidden="true"
                    />
                    <span>Physiological Stream</span>
                  </span>
                  {activeReport && manualBioState !== null && (
                    <button
                      type="button"
                      onClick={() => setManualBioState(null)}
                      className="font-semibold text-[#0F766E] transition active:scale-[0.98] hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0F766E]"
                    >
                      Sync to Report #{activeReport.report_id}
                    </button>
                  )}
                  {activeReport && manualBioState === null && (
                    <span className="font-medium text-[#0F766E] tabular-nums">
                      Synced to Report #{activeReport.report_id}
                    </span>
                  )}
                </div>

                <div
                  role="group"
                  aria-label="Biological stream state presets"
                  className="flex flex-wrap gap-1.5 lg:flex-nowrap"
                >
                  {(
                    Object.keys(BIOLOGICAL_STATES) as BiologicalStateId[]
                  ).map((stateId) => {
                    const cfg = BIOLOGICAL_STATES[stateId];
                    const isActive = activeBioState === stateId;
                    return (
                      <button
                        key={stateId}
                        type="button"
                        onClick={() => setManualBioState(stateId)}
                        aria-pressed={isActive}
                        className={`whitespace-nowrap rounded-xl px-2.5 py-1.5 text-[11px] font-medium transition-all duration-150 ease-out active:scale-[0.98] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0F766E] ${
                          isActive
                            ? "bg-[#0F766E] text-white shadow-[0_1px_2px_rgba(0,0,0,0.04)]"
                            : "border border-[#E5E5E5] bg-white/85 text-[#0F172A] hover:bg-white"
                        }`}
                      >
                        {cfg.shortLabel}
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>

            <div className="hidden lg:col-span-5 lg:block" aria-hidden="true" />
          </div>
        </section>
      )}

      <main
        id="workspace-panel"
        className="mx-auto w-full max-w-[1200px] flex-1 px-6 pt-6 pb-16 print:px-0 print:py-0"
      >
        {activeTab === "upload" && (
          <UploadReportTab
            onUploadSuccess={handleUploadSuccess}
            onAnalyzingChange={setIsAnalyzing}
          />
        )}
        {activeTab === "breakdown" && (
          <ReportBreakdownTab
            reports={reports}
            activeReport={activeReport}
            isLoading={isBreakdownLoading}
            isDeleting={isDeletingReport}
            errorMessage={breakdownError}
            justUploadedReportId={justUploadedReportId}
            uploadDurationSec={
              activeReport
                ? uploadLatencySec[activeReport.report_id] ?? null
                : null
            }
            onDismissUploadBanner={() => setJustUploadedReportId(null)}
            onRetryLoad={() =>
              void refreshReportsAndSelect(activeReport?.report_id)
            }
            onSelectReport={handleSelectReport}
            onDeleteReport={handleDeleteReport}
            onNavigateToUpload={() => setActiveTab("upload")}
            onOpenTrend={handleOpenTrend}
          />
        )}
        {activeTab === "trends" && (
          <TrendTrackerTab
            selectedBiomarker={selectedBiomarker}
            refreshVersion={trendRefreshVersion}
            onSelectBiomarker={setSelectedBiomarker}
            onOpenReport={(reportId) => void handleOpenReportFromTrend(reportId)}
          />
        )}
      </main>

      <footer className="no-print border-t border-[#E5E5E5] bg-white px-6 py-4 text-center text-xs text-[#475569]">
        MediTrack — Local clinical biomarker interpreter (non-diagnostic).
      </footer>
    </div>
  );
}
