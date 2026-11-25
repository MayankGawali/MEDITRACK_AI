"use client";

import { useEffect, useMemo, useState } from "react";
import { Activity, ArrowRight } from "lucide-react";
import { deleteReport, fetchReportDetail, fetchReports } from "@/lib/api";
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
    let cancelled = false;

    async function loadInitialReports() {
      try {
        const list = await fetchReports();
        if (cancelled) return;
        setReports(list);
        if (list.length > 0) {
          setIsBreakdownLoading(true);
          setBreakdownError(null);
          const detail = await fetchReportDetail(list[0].report_id);
          if (!cancelled) {
            setActiveReport(detail);
          }
        }
      } catch (error) {
        if (!cancelled) {
          setBreakdownError(
            error instanceof Error
              ? error.message
              : "Unable to connect to MediTrack backend at http://localhost:8000."
          );
        }
      } finally {
        if (!cancelled) {
          setIsBreakdownLoading(false);
        }
      }
    }

    void loadInitialReports();
    return () => {
      cancelled = true;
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
    <div className="flex min-h-screen flex-col bg-[#080305] text-[#FAF4F5] print:bg-white print:text-[#0F172A]">
      <header className="no-print relative z-30 border-b border-[#2E1A22] bg-[#0A0507]/92 backdrop-blur-md">
        <div className="mx-auto flex max-w-[1200px] flex-wrap items-center justify-between gap-3 px-4 py-3 sm:px-6">
          <div className="order-1 flex items-center gap-3">
            <div className="flex h-8 w-8 items-center justify-center rounded-lg border border-white/15 bg-[#C8102E] text-xs font-bold tracking-tight text-white">
              MT
            </div>
            <span className="font-display text-base font-bold tracking-tight text-[#FAF4F5]">
              MediTrack
            </span>
          </div>

          <nav
            role="tablist"
            aria-label="MediTrack views"
            className="order-3 flex w-full items-center justify-between gap-1 rounded-xl border border-[#2E1A22] bg-[#13090D] p-1 lg:order-2 lg:ml-auto lg:inline-flex lg:w-auto"
          >
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === "upload"}
              onClick={() => setActiveTab("upload")}
              className={`flex-1 whitespace-nowrap rounded-lg px-2 py-1.5 text-[11px] font-medium transition active:scale-[0.98] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#FB7185] lg:flex-none lg:px-3.5 lg:text-sm ${
                activeTab === "upload"
                  ? "border border-[#4B2B37] bg-[#241118] text-[#FAF4F5] shadow-[0_1px_2px_rgba(0,0,0,0.45)]"
                  : "border border-transparent text-[#CBB9C0] hover:text-[#FAF4F5]"
              }`}
            >
              Upload Report
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === "breakdown"}
              onClick={() => setActiveTab("breakdown")}
              className={`inline-flex flex-1 items-center justify-center gap-1 whitespace-nowrap rounded-lg px-2 py-1.5 text-[11px] font-medium transition active:scale-[0.98] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#FB7185] lg:flex-none lg:gap-2 lg:px-3.5 lg:text-sm ${
                activeTab === "breakdown"
                  ? "border border-[#4B2B37] bg-[#241118] text-[#FAF4F5] shadow-[0_1px_2px_rgba(0,0,0,0.45)]"
                  : "border border-transparent text-[#CBB9C0] hover:text-[#FAF4F5]"
              }`}
            >
              <span>Report Breakdown</span>
              {reports.length > 0 && (
                <span className="rounded-md border border-[#F43F5E]/30 bg-[#2E111A] px-1.5 py-0.5 font-mono text-[11px] font-semibold text-[#FDA4AF] tabular-nums">
                  {reports.length}
                </span>
              )}
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === "trends"}
              onClick={() => setActiveTab("trends")}
              className={`flex-1 whitespace-nowrap rounded-lg px-2 py-1.5 text-[11px] font-medium transition active:scale-[0.98] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#FB7185] lg:flex-none lg:px-3.5 lg:text-sm ${
                activeTab === "trends"
                  ? "border border-[#4B2B37] bg-[#241118] text-[#FAF4F5] shadow-[0_1px_2px_rgba(0,0,0,0.45)]"
                  : "border border-transparent text-[#CBB9C0] hover:text-[#FAF4F5]"
              }`}
            >
              Trend Tracker
            </button>
          </nav>

          <div
            className="order-2 relative lg:order-3"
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
              className="inline-flex items-center gap-2 rounded-xl border border-[#2E1A22] bg-[#13090D] px-3 py-1.5 text-xs font-medium text-[#FAF4F5] transition hover:border-[#4B2B37] hover:bg-[#1F0F15] active:scale-[0.98] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#FB7185] disabled:opacity-65"
            >
              <span
                aria-hidden="true"
                className={`h-2 w-2 rounded-full ${
                  isEffectivelyPaused ? "bg-[#B8A2AA]" : "bg-[#E11D48]"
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
                className="absolute right-0 z-40 mt-2 w-72 max-w-[calc(100vw-2rem)] rounded-2xl border border-[#422530] bg-[#150A0E] p-3.5 text-xs text-[#D6C5CB] shadow-[0_16px_40px_rgba(0,0,0,0.7)]"
              >
                <p className="font-semibold text-[#FAF4F5]">
                  3D Hemodynamic Studio Stream
                </p>
                <p className="mt-1 text-[11px] leading-4 text-[#FDA4AF]">
                  Active mode:{" "}
                  <strong className="text-[#FAF4F5]">
                    {activeBioConfig.label}
                  </strong>
                </p>
                <p className="mt-1.5 text-[11px] leading-4 text-[#D6C5CB]">
                  {activeBioConfig.description}
                </p>
              </div>
            )}
          </div>
        </div>
      </header>

      {activeTab === "upload" ? (
        <div className="relative flex flex-1 flex-col overflow-hidden bg-[#080305]">
          <BloodStream3D
            biologicalState={activeBioState}
            isAnalyzing={isAnalyzing}
            paused={streamPaused}
          />

          <section
            aria-label="Interactive Biological Studio Hero"
            className="no-print relative z-10"
          >
            <div className="mx-auto grid max-w-[1200px] grid-cols-1 items-center gap-8 px-4 pt-9 pb-6 sm:px-6 lg:grid-cols-12 lg:pt-12 lg:pb-8">
              <div className="space-y-5 lg:col-span-7">
                <h1 className="font-display max-w-xl text-4xl font-bold leading-[1.03] tracking-[-0.035em] text-[#FAF4F5] sm:text-[44px]">
                  Understand every lab report with clinical precision.
                </h1>

                <p className="max-w-lg text-[15px] leading-6 text-[#D6C5CB]">
                  De-identify documents locally, evaluate biomarkers against
                  exact laboratory intervals, and follow longitudinal shifts
                  over time.
                </p>

                <div className="pt-1">
                  <button
                    type="button"
                    onClick={focusUploadWorkspace}
                    className="group inline-flex items-center gap-2 rounded-lg border border-[#FB7185]/40 bg-[#250912]/88 px-4 py-2 text-sm font-semibold text-[#FFE8EC] backdrop-blur-md transition-all duration-150 ease-out hover:border-[#FB7185]/70 hover:bg-[#380E1B] hover:text-white active:scale-[0.98] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#FB7185]"
                  >
                    <span>Upload Lab Report</span>
                    <ArrowRight
                      className="h-4 w-4 transition-transform duration-150 ease-out group-hover:translate-x-1"
                      aria-hidden="true"
                    />
                  </button>
                </div>

                <div className="max-w-full border-t border-[#2E1A22]/90 pt-4">
                  <div className="mb-2 flex min-h-5 flex-wrap items-center justify-between gap-2 text-xs leading-4 text-[#D6C5CB]">
                    <span className="inline-flex items-center gap-1.5 font-medium text-[#FAF4F5]">
                      <Activity
                        className="h-3.5 w-3.5 text-[#FB7185]"
                        aria-hidden="true"
                      />
                      <span>Physiological Stream</span>
                    </span>
                    {activeReport && manualBioState !== null && (
                      <button
                        type="button"
                        onClick={() => setManualBioState(null)}
                        className="inline-flex items-center leading-4 font-semibold text-[#FDA4AF] transition active:scale-[0.98] hover:text-white hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#FB7185]"
                      >
                        Sync to Report #{activeReport.report_id}
                      </button>
                    )}
                    {activeReport && manualBioState === null && (
                      <span className="inline-flex items-center leading-4 font-medium text-[#FDA4AF] tabular-nums">
                        Synced to Report #{activeReport.report_id}
                      </span>
                    )}
                  </div>

                  <div
                    role="group"
                    aria-label="Biological stream state presets"
                    className="flex flex-wrap gap-1.5"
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
                          className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg px-2.5 py-1.5 text-[11px] font-medium transition-[background-color,border-color,color,transform] duration-150 ease-out active:scale-[0.98] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#FB7185] ${
                            isActive
                              ? "border border-[#FB7185]/60 bg-[#2E0B17]/92 text-[#FFF1F3]"
                              : "border border-[#2E1A22] bg-[#12080C]/84 text-[#CBB9C0] backdrop-blur-sm hover:border-[#4B2B37] hover:text-[#FAF4F5]"
                          }`}
                        >
                          <span
                            aria-hidden="true"
                            className={`h-1.5 w-1.5 rounded-full ${
                              isActive ? "bg-[#FB7185]" : "bg-[#5C3A47]"
                            }`}
                          />
                          <span>{cfg.shortLabel}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>

              <div className="hidden lg:col-span-5 lg:block" aria-hidden="true" />
            </div>
          </section>

          <main
            id="workspace-panel"
            className="relative z-10 mx-auto w-full max-w-[1200px] flex-1 px-4 pt-3 pb-16 sm:px-6 print:px-0 print:py-0"
          >
            <UploadReportTab
              onUploadSuccess={handleUploadSuccess}
              onAnalyzingChange={setIsAnalyzing}
            />
          </main>
        </div>
      ) : (
        <main
          id="workspace-panel"
          className="mx-auto w-full max-w-[1200px] flex-1 px-4 pt-7 pb-16 sm:px-6 print:px-0 print:py-0"
        >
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
      )}

      <footer className="no-print relative z-20 border-t border-[#2E1A22] bg-[#0A0507]/92 px-6 py-4 text-center text-xs text-[#B8A2AA] backdrop-blur-sm">
        MediTrack — Local clinical biomarker interpreter (non-diagnostic).
      </footer>
    </div>
  );
}
