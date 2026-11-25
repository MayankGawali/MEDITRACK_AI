"use client";

import { useEffect, useState } from "react";
import { deleteReport, fetchReportDetail, fetchReports } from "@/lib/api";
import type { ReportDetail, ReportSummary } from "@/lib/types";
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
  const [breakdownError, setBreakdownError] = useState<string | null>(null);
  const [justUploadedReportId, setJustUploadedReportId] = useState<number | null>(
    null
  );
  const [selectedBiomarker, setSelectedBiomarker] = useState("hemoglobin");
  const [trendRefreshVersion, setTrendRefreshVersion] = useState(0);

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

  return (
    <div className="flex min-h-screen flex-col bg-[#FAFAFA] text-[#111111]">
      <header className="no-print border-b border-[#E5E5E5] bg-white">
        <div className="mx-auto flex max-w-[1200px] flex-col gap-4 px-6 py-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-center gap-3">
            <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-[#111111] text-xs font-semibold tracking-tight text-white">
              MT
            </div>
            <div>
              <h1 className="text-base font-bold tracking-tight text-[#111111]">
                MediTrack
              </h1>
              <p className="text-xs text-[#6B7280]">
                Clinical lab breakdown and biomarker trends
              </p>
            </div>
          </div>

          <nav
            role="tablist"
            aria-label="MediTrack views"
            className="inline-flex w-full overflow-x-auto rounded-lg border border-[#E5E5E5] bg-[#FAFAFA] p-1 sm:w-auto"
          >
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === "upload"}
              onClick={() => setActiveTab("upload")}
              className={`whitespace-nowrap rounded-md px-3.5 py-1.5 text-sm font-medium transition focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#111111] ${
                activeTab === "upload"
                  ? "border border-[#E5E5E5] bg-white text-[#111111] shadow-[0_1px_2px_rgba(0,0,0,0.04)]"
                  : "border border-transparent text-[#6B7280] hover:text-[#111111]"
              }`}
            >
              Upload Report
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === "breakdown"}
              onClick={() => setActiveTab("breakdown")}
              className={`inline-flex items-center gap-2 whitespace-nowrap rounded-md px-3.5 py-1.5 text-sm font-medium transition focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#111111] ${
                activeTab === "breakdown"
                  ? "border border-[#E5E5E5] bg-white text-[#111111] shadow-[0_1px_2px_rgba(0,0,0,0.04)]"
                  : "border border-transparent text-[#6B7280] hover:text-[#111111]"
              }`}
            >
              Report Breakdown
              {reports.length > 0 && (
                <span className="rounded-md bg-[#F3F4F6] px-1.5 py-0.5 font-mono text-xs font-medium text-[#111111] tabular-nums">
                  {reports.length}
                </span>
              )}
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === "trends"}
              onClick={() => setActiveTab("trends")}
              className={`whitespace-nowrap rounded-md px-3.5 py-1.5 text-sm font-medium transition focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#111111] ${
                activeTab === "trends"
                  ? "border border-[#E5E5E5] bg-white text-[#111111] shadow-[0_1px_2px_rgba(0,0,0,0.04)]"
                  : "border border-transparent text-[#6B7280] hover:text-[#111111]"
              }`}
            >
              Trend Tracker
            </button>
          </nav>
        </div>
      </header>

      <main className="mx-auto w-full max-w-[1200px] flex-1 px-6 pt-6 pb-16">
        {activeTab === "upload" && (
          <UploadReportTab onUploadSuccess={handleUploadSuccess} />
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
            onRetryLoad={() => void refreshReportsAndSelect(activeReport?.report_id)}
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

      <footer className="no-print border-t border-[#E5E5E5] bg-white px-6 py-4 text-center text-xs text-[#6B7280]">
        MediTrack is a local single-user educational tool and does not provide
        medical diagnoses or treatment recommendations.
      </footer>
    </div>
  );
}
