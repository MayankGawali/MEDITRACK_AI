"use client";

import { useEffect, useMemo, useState } from "react";
import { deleteReport, fetchReportDetail, fetchReports } from "@/lib/api";
import type { ReportDetail, ReportSummary } from "@/lib/types";
import {
  BloodStreamCanvas,
  computeHemodynamicProfile,
} from "./BloodStreamCanvas";
import { ReportBreakdownTab } from "./ReportBreakdownTab";
import { TrendTrackerTab } from "./TrendTrackerTab";
import { UploadReportTab } from "./UploadReportTab";

type ActiveTab = "upload" | "breakdown" | "trends";

export function MediTrackDashboard() {
  const [activeTab, setActiveTab] = useState<ActiveTab>("upload");
  const [reports, setReports] = useState<ReportSummary[]>([]);
  const [activeReport, setActiveReport] = useState<ReportDetail | null>(null);
  const [isBreakdownLoading, setIsBreakdownLoading] = useState(false);
  const [isDeletingReport, setIsDeletingReport] = useState(false);
  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [streamPaused, setStreamPaused] = useState(false);
  const [reducedMotion, setReducedMotion] = useState(false);
  const [showHudTooltip, setShowHudTooltip] = useState(false);
  const [breakdownError, setBreakdownError] = useState<string | null>(null);
  const [justUploadedReportId, setJustUploadedReportId] = useState<number | null>(
    null
  );
  const [selectedBiomarker, setSelectedBiomarker] = useState("hemoglobin");
  const [trendRefreshVersion, setTrendRefreshVersion] = useState(0);

  const hemodynamicProfile = useMemo(
    () => computeHemodynamicProfile(activeReport?.readings),
    [activeReport]
  );

  useEffect(() => {
    if (typeof window === "undefined") return;
    const mq = window.matchMedia("(prefers-reduced-motion: reduce)");
    const sync = () => setReducedMotion(mq.matches);
    sync();
    mq.addEventListener("change", sync);
    return () => mq.removeEventListener("change", sync);
  }, []);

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

  async function handleUploadSuccess(uploaded: ReportDetail) {
    setActiveReport(uploaded);
    setJustUploadedReportId(uploaded.report_id);
    setBreakdownError(null);
    setActiveTab("breakdown");
    setTrendRefreshVersion((prev) => prev + 1);
    if (typeof window !== "undefined") {
      window.scrollTo({ top: 0, behavior: "smooth" });
    }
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
  }

  async function handleOpenReportFromTrend(reportId: number) {
    setActiveTab("breakdown");
    await handleSelectReport(reportId);
  }

  const isEffectivelyPaused = streamPaused || reducedMotion;

  return (
    <div className="relative min-h-screen bg-[#090608] text-[#F8FAFC] print:bg-white print:text-[#111111]">
      <BloodStreamCanvas
        readings={activeReport?.readings}
        isAnalyzing={isAnalyzing}
        paused={streamPaused}
      />

      <div className="relative z-10 flex min-h-screen flex-col">
        <header className="no-print border-b border-white/10 bg-[#0F0B0E]/88 backdrop-blur-md">
          <div className="mx-auto flex max-w-[1200px] flex-col gap-4 px-6 py-4 lg:flex-row lg:items-center lg:justify-between">
            <div className="flex items-center gap-3">
              <div className="flex h-8 w-8 items-center justify-center rounded-lg border border-rose-400/20 bg-[#9F1239] text-xs font-semibold tracking-tight text-white">
                MT
              </div>
              <div>
                <h1 className="text-base font-bold tracking-tight text-[#F8FAFC]">
                  MediTrack
                </h1>
                <p className="text-xs text-[#A1A1AA]">
                  Clinical lab breakdown and biomarker trends
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 sm:justify-end">
              <nav
                role="tablist"
                aria-label="MediTrack views"
                className="inline-flex overflow-x-auto rounded-lg border border-white/10 bg-[#090608]/80 p-1"
              >
                <button
                  type="button"
                  role="tab"
                  aria-selected={activeTab === "upload"}
                  onClick={() => setActiveTab("upload")}
                  className={`whitespace-nowrap rounded-md px-3.5 py-1.5 text-sm font-medium transition focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white ${
                    activeTab === "upload"
                      ? "border border-white/15 bg-[#1B1318] text-white shadow-xs"
                      : "border border-transparent text-[#A1A1AA] hover:text-white"
                  }`}
                >
                  Upload Report
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={activeTab === "breakdown"}
                  onClick={() => setActiveTab("breakdown")}
                  className={`inline-flex items-center gap-2 whitespace-nowrap rounded-md px-3.5 py-1.5 text-sm font-medium transition focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white ${
                    activeTab === "breakdown"
                      ? "border border-white/15 bg-[#1B1318] text-white shadow-xs"
                      : "border border-transparent text-[#A1A1AA] hover:text-white"
                  }`}
                >
                  Report Breakdown
                  {reports.length > 0 && (
                    <span className="rounded-md bg-white/10 px-1.5 py-0.5 font-mono text-xs font-medium text-white tabular-nums">
                      {reports.length}
                    </span>
                  )}
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={activeTab === "trends"}
                  onClick={() => setActiveTab("trends")}
                  className={`whitespace-nowrap rounded-md px-3.5 py-1.5 text-sm font-medium transition focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white ${
                    activeTab === "trends"
                      ? "border border-white/15 bg-[#1B1318] text-white shadow-xs"
                      : "border border-transparent text-[#A1A1AA] hover:text-white"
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
                  title={
                    reducedMotion
                      ? "Animation paused by system reduced-motion setting"
                      : "Toggle hemodynamic blood-stream animation"
                  }
                  className="inline-flex items-center gap-2 rounded-lg border border-white/10 bg-[#090608]/85 px-3 py-1.5 text-xs font-medium text-[#E4E4E7] transition hover:border-white/25 hover:text-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white disabled:opacity-75"
                >
                  <span
                    className={`h-2 w-2 rounded-full ${
                      isEffectivelyPaused
                        ? "bg-[#71717A]"
                        : isAnalyzing
                        ? "animate-ping bg-rose-400"
                        : "bg-rose-500"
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
                    className="absolute right-0 z-30 mt-2 w-72 rounded-xl border border-white/15 bg-[#0F0B0E]/95 p-3.5 text-xs text-[#E4E4E7] shadow-lg backdrop-blur-md"
                  >
                    <p className="font-semibold text-white">
                      Hemodynamic Biomarker Stream
                    </p>
                    <p className="mt-1 text-[11px] leading-4 text-[#A1A1AA]">
                      Laminar Poiseuille flow modulates cell ratios from the active
                      report:
                    </p>
                    <ul className="mt-2 list-disc space-y-1 pl-4 text-[11px] text-[#D4D4D8]">
                      {hemodynamicProfile.summaryLines.map((line, i) => (
                        <li key={i}>{line}</li>
                      ))}
                    </ul>
                  </div>
                )}
              </div>
            </div>
          </div>
        </header>

        <main className="mx-auto w-full max-w-[1200px] flex-1 px-6 pt-6 pb-16 print:px-0 print:py-0">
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

        <footer className="no-print border-t border-white/10 bg-[#0F0B0E]/88 px-6 py-4 text-center text-xs text-[#A1A1AA] backdrop-blur-md">
          MediTrack is a local single-user educational tool and does not provide
          medical diagnoses or treatment recommendations.
        </footer>
      </div>
    </div>
  );
}
