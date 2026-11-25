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
    <div className="flex min-h-screen flex-col bg-slate-50 text-slate-900">
      <header className="no-print border-b border-slate-200 bg-white/95 backdrop-blur-xs">
        <div className="mx-auto flex max-w-6xl flex-col gap-4 px-4 py-4 sm:flex-row sm:items-center sm:justify-between sm:px-6">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-teal-700 text-sm font-bold text-white shadow-xs">
              MT
            </div>
            <div>
              <h1 className="text-lg font-bold tracking-tight text-slate-900">
                MediTrack
              </h1>
              <p className="text-xs text-slate-500">
                Clinical Lab Breakdown, ABDM FHIR Export &amp; Biomarker Trends
              </p>
            </div>
          </div>

          <nav
            role="tablist"
            aria-label="MediTrack views"
            className="inline-flex w-full overflow-x-auto rounded-xl border border-slate-200 bg-slate-100 p-1 sm:w-auto"
          >
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === "upload"}
              onClick={() => setActiveTab("upload")}
              className={`whitespace-nowrap rounded-lg px-4 py-2 text-sm font-medium transition ${
                activeTab === "upload"
                  ? "bg-white text-teal-800 shadow-xs"
                  : "text-slate-600 hover:text-slate-900"
              }`}
            >
              Upload Report
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === "breakdown"}
              onClick={() => setActiveTab("breakdown")}
              className={`inline-flex items-center gap-2 whitespace-nowrap rounded-lg px-4 py-2 text-sm font-medium transition ${
                activeTab === "breakdown"
                  ? "bg-white text-teal-800 shadow-xs"
                  : "text-slate-600 hover:text-slate-900"
              }`}
            >
              Report Breakdown
              {reports.length > 0 && (
                <span className="rounded-full bg-teal-100 px-2 py-0.5 font-mono text-xs font-semibold text-teal-800">
                  {reports.length}
                </span>
              )}
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === "trends"}
              onClick={() => setActiveTab("trends")}
              className={`whitespace-nowrap rounded-lg px-4 py-2 text-sm font-medium transition ${
                activeTab === "trends"
                  ? "bg-white text-teal-800 shadow-xs"
                  : "text-slate-600 hover:text-slate-900"
              }`}
            >
              Trend Tracker
            </button>
          </nav>
        </div>
      </header>

      <main className="mx-auto w-full max-w-6xl flex-1 px-4 pt-8 pb-16 sm:px-6">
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

      <footer className="no-print border-t border-slate-200 bg-white px-4 py-5 pb-8 text-center text-xs text-slate-500">
        MediTrack is a local single-user educational tool and does not provide
        medical diagnoses or treatment recommendations.
      </footer>
    </div>
  );
}
