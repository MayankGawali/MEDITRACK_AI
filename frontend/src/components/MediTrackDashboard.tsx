"use client";

import dynamic from "next/dynamic";
import { useEffect, useState, useSyncExternalStore } from "react";
import {
  Activity,
  BarChart3,
  BookOpen,
  CalendarClock,
  ChevronDown,
  ChevronRight,
  FileSearch,
  FileText,
  GitCompare,
  HeartPulse,
  LayoutDashboard,
  Menu,
  MessageSquare,
  PanelLeftClose,
  PanelLeftOpen,
  Search,
  Shield,
  ShieldCheck,
  Stethoscope,
  Upload,
  X,
} from "lucide-react";
import { API_BASE_URL, deleteReport, fetchReportDetail, fetchReports } from "@/lib/api";
import type { ReportDetail, ReportSummary } from "@/lib/types";
import {
  AskMediTrackView,
  OrganExplorerView,
  QualityCenterView,
} from "./AdvancedViews";
import { FloatingChatDrawer } from "./FloatingChatDrawer";
import { OverviewDashboard } from "./OverviewDashboard";
import { ComparisonView, PassportView } from "./PassportAndCompare";
import { ReportBreakdownTab } from "./ReportBreakdownTab";
import {
  ConsultationView,
  ExplorerSearchView,
  PrivacyCenterView,
  TimelineRemindersView,
} from "./TimelineConsultationPrivacy";
import { TrendTrackerTab } from "./TrendTrackerTab";
import { UploadReportTab } from "./UploadReportTab";

const BiologicalStudio3D = dynamic(
  () => import("./BiologicalStudio3D").then((m) => m.BiologicalStudio3D),
  {
    ssr: false,
    loading: () => (
      <div className="flex h-96 items-center justify-center rounded-3xl border border-[#D8D4C5] bg-[#12090D] text-xs text-white/75">
        Loading Advanced 3D Biological Studio…
      </div>
    ),
  }
);

type ActiveTab =
  | "overview"
  | "upload"
  | "breakdown"
  | "passport"
  | "trends"
  | "compare"
  | "organs"
  | "timeline"
  | "assistant"
  | "consultation"
  | "quality"
  | "explorer"
  | "studio3d"
  | "privacy";

interface NavItem {
  id: ActiveTab;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
}

const NAV_GROUPS: Array<{ title: string; items: NavItem[] }> = [
  {
    title: "HEALTH OVERVIEW",
    items: [
      { id: "overview", label: "Main Dashboard", icon: LayoutDashboard },
      { id: "timeline", label: "Health Timeline", icon: CalendarClock },
    ],
  },
  {
    title: "LABORATORY",
    items: [
      { id: "upload", label: "Upload Reports", icon: Upload },
      { id: "breakdown", label: "Report Analysis", icon: FileText },
      { id: "compare", label: "Report Comparison", icon: GitCompare },
      { id: "explorer", label: "All Reports & Search", icon: FileSearch },
    ],
  },
  {
    title: "HEALTH INTELLIGENCE",
    items: [
      { id: "passport", label: "Biomarker Passport", icon: BookOpen },
      { id: "trends", label: "Trend Analytics", icon: BarChart3 },
      { id: "organs", label: "Organ Explorer", icon: HeartPulse },
      { id: "studio3d", label: "3D Bio-Studio", icon: Activity },
    ],
  },
  {
    title: "AI ASSISTANCE",
    items: [
      { id: "assistant", label: "Ask MediTrack AI", icon: MessageSquare },
      { id: "consultation", label: "Doctor Companion", icon: Stethoscope },
    ],
  },
  {
    title: "DATA & MANAGEMENT",
    items: [
      { id: "quality", label: "Data Quality Center", icon: ShieldCheck },
      { id: "privacy", label: "Privacy & Backup", icon: Shield },
    ],
  },
];

const ALL_NAV_ITEMS = NAV_GROUPS.flatMap((g) => g.items);
const EMPTY_SUBSCRIBE = () => () => {};

export function MediTrackDashboard() {
  const [activeTab, setActiveTab] = useState<ActiveTab>("overview");
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [collapsedGroups, setCollapsedGroups] = useState<Record<string, boolean>>({});
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [cmdOpen, setCmdOpen] = useState(false);
  const [cmdQuery, setCmdQuery] = useState("");
  const [reports, setReports] = useState<ReportSummary[]>([]);
  const [activeReport, setActiveReport] = useState<ReportDetail | null>(null);
  const [isBreakdownLoading, setIsBreakdownLoading] = useState(false);
  const [isDeletingReport, setIsDeletingReport] = useState(false);
  const [breakdownError, setBreakdownError] = useState<string | null>(null);
  const [uploadingInBackground, setUploadingInBackground] = useState(false);
  const [uploadingRemainingCount, setUploadingRemainingCount] = useState(0);
  const [justUploadedReportId, setJustUploadedReportId] = useState<
    number | null
  >(null);
  const [uploadLatencySec, setUploadLatencySec] = useState<
    Record<number, number>
  >({});
  const [selectedBiomarker, setSelectedBiomarker] = useState("hemoglobin");
  const [trendRefreshVersion, setTrendRefreshVersion] = useState(0);
  const [publicNoticeDismissed, setPublicNoticeDismissed] = useState(false);
  const isPublicHost = useSyncExternalStore(
    EMPTY_SUBSCRIBE,
    () => {
      const host = window.location.hostname;
      return host !== "localhost" && host !== "127.0.0.1";
    },
    () => false
  );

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
          : `Unable to connect to MediTrack backend at ${API_BASE_URL}.`
      );
    } finally {
      setIsBreakdownLoading(false);
    }
  }

  useEffect(() => {
    let cancelled = false;
    async function loadInitial() {
      try {
        const list = await fetchReports();
        if (cancelled) return;
        setReports(list);
        if (list.length > 0) {
          const detail = await fetchReportDetail(list[0].report_id);
          if (!cancelled) setActiveReport(detail);
        }
      } catch (error) {
        if (!cancelled) {
          setBreakdownError(
            error instanceof Error
              ? error.message
              : `Unable to connect to MediTrack backend at ${API_BASE_URL}.`
          );
        }
      }
    }
    void loadInitial();
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setCmdOpen((open) => !open);
      } else if (e.key === "Escape") {
        setCmdOpen(false);
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  async function handleSelectReport(reportId: number) {
    setIsBreakdownLoading(true);
    setBreakdownError(null);
    try {
      const detail = await fetchReportDetail(reportId);
      setActiveReport(detail);
      setActiveTab("breakdown");
    } catch (error) {
      setBreakdownError(
        error instanceof Error ? error.message : "Failed to load report."
      );
    } finally {
      setIsBreakdownLoading(false);
    }
  }

  function handleUploadSuccess(
    report: ReportDetail,
    durationSec?: number,
    shouldNavigate = true
  ) {
    setActiveReport(report);
    setJustUploadedReportId(report.report_id);
    if (typeof durationSec === "number") {
      setUploadLatencySec((prev) => ({
        ...prev,
        [report.report_id]: durationSec,
      }));
    }
    setReports((prev) => {
      const summary: ReportSummary = {
        report_id: report.report_id,
        lab_name: report.lab_name,
        report_date: report.report_date,
        flagged_count: report.readings.filter((r) =>
          ["CRITICAL", "HIGH", "LOW", "BORDERLINE"].includes(r.status)
        ).length,
        critical_count: report.readings.filter((r) => r.status === "CRITICAL").length,
      };
      const filtered = prev.filter((item) => item.report_id !== report.report_id);
      return [summary, ...filtered];
    });
    setTrendRefreshVersion((v) => v + 1);
    if (shouldNavigate && activeTab === "upload") {
      setActiveTab("breakdown");
    }
    void fetchReports().then(setReports).catch(() => {});
  }

  async function handleDeleteReport(reportId: number) {
    setIsDeletingReport(true);
    try {
      await deleteReport(reportId);
      setTrendRefreshVersion((v) => v + 1);
      await refreshReportsAndSelect();
    } finally {
      setIsDeletingReport(false);
    }
  }

  function navigateTo(tab: string) {
    setActiveTab(tab as ActiveTab);
    setMobileMenuOpen(false);
    setCmdOpen(false);
  }

  const filteredCmdItems = ALL_NAV_ITEMS.filter((item) =>
    item.label.toLowerCase().includes(cmdQuery.toLowerCase())
  );

  return (
    <div className="flex h-screen overflow-hidden bg-[#F8F7F0] text-[#1A2E29] print:h-auto print:overflow-visible">
      {/* Soft Medical Cream Grouped Sidebar (Fixed Full-Height Independent Scroll) */}
      <aside
        className={`no-print hidden h-full shrink-0 flex-col overflow-hidden border-r border-[#D8D4C5] bg-[#F3F0E5] transition-all md:flex ${
          sidebarCollapsed ? "w-16" : "w-64"
        }`}
      >
        <div className="flex h-16 shrink-0 items-center justify-between border-b border-[#D8D4C5] px-4">
          {!sidebarCollapsed && (
            <div className="flex items-center gap-2.5">
              <div className="flex h-8 w-8 items-center justify-center rounded-xl border border-[#2B3F39]/25 bg-[#244B43] text-white">
                <Activity className="h-4 w-4" />
              </div>
              <div>
                <p className="font-editorial text-base font-bold leading-none text-[#244B43]">
                  MediTrack
                </p>
                <p className="text-[10px] font-medium text-[#6E7F7A]">
                  Health Intelligence
                </p>
              </div>
            </div>
          )}
          <button
            type="button"
            onClick={() => setSidebarCollapsed((c) => !c)}
            aria-label="Toggle sidebar"
            className="rounded-lg p-1.5 text-[#4A5D58] hover:bg-white/60 hover:text-[#244B43]"
          >
            {sidebarCollapsed ? (
              <PanelLeftOpen className="h-4 w-4" />
            ) : (
              <PanelLeftClose className="h-4 w-4" />
            )}
          </button>
        </div>

        <nav className="flex-1 space-y-3 overflow-y-auto overscroll-contain p-3">
          {NAV_GROUPS.map((group) => {
            const isGroupCollapsed = Boolean(collapsedGroups[group.title]);
            return (
              <div key={group.title} className="space-y-1">
                {!sidebarCollapsed && (
                  <button
                    type="button"
                    onClick={() =>
                      setCollapsedGroups((prev) => ({
                        ...prev,
                        [group.title]: !isGroupCollapsed,
                      }))
                    }
                    className="flex w-full items-center justify-between px-2 py-1 text-[10px] font-bold tracking-wider text-[#6E7F7A] hover:text-[#244B43]"
                  >
                    <span>{group.title}</span>
                    {isGroupCollapsed ? (
                      <ChevronRight className="h-3 w-3" />
                    ) : (
                      <ChevronDown className="h-3 w-3" />
                    )}
                  </button>
                )}
                {(!isGroupCollapsed || sidebarCollapsed) &&
                  group.items.map((item) => {
                    const Icon = item.icon;
                    const active = activeTab === item.id;
                    return (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => navigateTo(item.id)}
                        title={sidebarCollapsed ? item.label : undefined}
                        className={`flex w-full items-center gap-3 rounded-xl px-3 py-1.5 text-left text-xs font-medium transition-colors ${
                          active
                            ? "border border-[#2B3F39]/25 bg-[#E2EEE6] font-semibold text-[#244B43]"
                            : "border border-transparent text-[#4A5D58] hover:bg-white/60 hover:text-[#1A2E29]"
                        }`}
                      >
                        <Icon className="h-4 w-4 shrink-0" />
                        {!sidebarCollapsed && <span>{item.label}</span>}
                      </button>
                    );
                  })}
              </div>
            );
          })}
        </nav>

        {!sidebarCollapsed && (
          <div className="shrink-0 border-t border-[#D8D4C5] p-4 text-[11px] text-[#6E7F7A]">
            Local-first · Zero LLM math · Ctrl+K
          </div>
        )}
      </aside>

      {/* Main Content Shell */}
      <div className="flex h-full min-w-0 flex-1 flex-col overflow-hidden print:h-auto print:overflow-visible">
        {/* Desktop Top Utility Bar */}
        <header className="no-print hidden h-16 shrink-0 items-center justify-between border-b border-[#D8D4C5] bg-[#F8F7F0] px-8 md:flex">
          <button
            type="button"
            onClick={() => setCmdOpen(true)}
            className="flex w-80 items-center justify-between rounded-full border border-[#D8D4C5] bg-white px-4 py-1.5 text-xs text-[#6E7F7A] hover:border-[#244B43]/40"
          >
            <span className="inline-flex items-center gap-2">
              <Search className="h-3.5 w-3.5" />
              <span>Quick jump or search…</span>
            </span>
            <kbd className="rounded bg-[#F3F0E5] px-1.5 py-0.5 font-mono text-[10px] text-[#4A5D58]">
              Ctrl K
            </kbd>
          </button>
          <div className="flex items-center gap-2.5">
            <button
              type="button"
              onClick={() => navigateTo("assistant")}
              className="rounded-full border border-[#D8D4C5] bg-white px-3.5 py-1.5 text-xs font-medium text-[#244B43] hover:bg-[#F3F0E5]"
            >
              Ask MediTrack
            </button>
            <button
              type="button"
              onClick={() => navigateTo("consultation")}
              className="rounded-full border border-[#D8D4C5] bg-white px-3.5 py-1.5 text-xs font-medium text-[#244B43] hover:bg-[#F3F0E5]"
            >
              Doctor Companion
            </button>
            <button
              type="button"
              onClick={() => navigateTo("upload")}
              className="rounded-full bg-[#244B43] px-4 py-1.5 text-xs font-semibold text-white hover:bg-[#1A3832]"
            >
              + Upload Report
            </button>
          </div>
        </header>

        {/* Mobile Top Bar */}
        <header className="no-print flex h-14 items-center justify-between border-b border-[#D8D4C5] bg-[#F3F0E5] px-4 md:hidden">
          <div className="flex items-center gap-2">
            <Activity className="h-5 w-5 text-[#244B43]" />
            <span className="font-editorial text-base font-bold text-[#244B43]">
              MediTrack
            </span>
          </div>
          <button
            type="button"
            onClick={() => setMobileMenuOpen((o) => !o)}
            aria-label="Toggle mobile menu"
            className="rounded-lg border border-[#D8D4C5] bg-white p-1.5"
          >
            {mobileMenuOpen ? (
              <X className="h-5 w-5" />
            ) : (
              <Menu className="h-5 w-5" />
            )}
          </button>
        </header>

        {mobileMenuOpen && (
          <nav className="no-print grid grid-cols-2 gap-1.5 border-b border-[#D8D4C5] bg-[#F3F0E5] p-3 md:hidden">
            {ALL_NAV_ITEMS.map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => navigateTo(item.id)}
                className={`rounded-xl px-3 py-2 text-left text-xs font-medium ${
                  activeTab === item.id
                    ? "border border-[#2B3F39]/25 bg-[#E2EEE6] font-semibold text-[#244B43]"
                    : "bg-white text-[#4A5D58]"
                }`}
              >
                {item.label}
              </button>
            ))}
          </nav>
        )}

        <main className="flex-1 overflow-y-auto overscroll-contain p-5 pb-24 sm:p-8 sm:pb-24 print:overflow-visible print:pb-0">
          <div className="mx-auto w-full max-w-6xl">
          {isPublicHost && !publicNoticeDismissed && (
            <div className="no-print mb-5 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[#C4842D]/40 bg-[#E9DFC9] px-4 py-3 text-xs text-[#1A2E29]">
              <p>
                <span className="font-semibold text-[#244B43]">Public Single-User Demo Notice:</span>{" "}
                Hosted deployments do not separate user accounts and share one database. Upload synthetic or de-identified lab reports only.
              </p>
              <button
                type="button"
                onClick={() => setPublicNoticeDismissed(true)}
                className="rounded-full border border-[#2B3F39]/25 bg-white/80 px-2.5 py-1 text-[11px] font-medium text-[#244B43] hover:bg-white"
              >
                Dismiss
              </button>
            </div>
          )}
          {activeTab === "overview" && (
            <OverviewDashboard
              activeReport={activeReport}
              refreshVersion={trendRefreshVersion}
              onNavigate={navigateTo}
              onOpenReport={handleSelectReport}
            />
          )}

          {/* Keep UploadReportTab mounted across tab switches so queued & in-progress uploads never reset */}
          <div className={activeTab === "upload" ? "block" : "hidden"}>
            <UploadReportTab
              onUploadSuccess={handleUploadSuccess}
              onAnalyzingChange={(analyzing, remaining) => {
                setUploadingInBackground(analyzing);
                setUploadingRemainingCount(remaining ?? 0);
              }}
              onOpenReport={(id) => void handleSelectReport(id)}
            />
          </div>

          {activeTab === "breakdown" && (
            <ReportBreakdownTab
              reports={reports}
              activeReport={activeReport}
              isLoading={isBreakdownLoading}
              isUploadingInBackground={uploadingInBackground}
              uploadingCount={uploadingRemainingCount}
              isDeleting={isDeletingReport}
              errorMessage={breakdownError}
              justUploadedReportId={justUploadedReportId}
              uploadDurationSec={
                activeReport
                  ? uploadLatencySec[activeReport.report_id] ?? null
                  : null
              }
              onDismissUploadBanner={() => setJustUploadedReportId(null)}
              onRetryLoad={() => void refreshReportsAndSelect()}
              onSelectReport={(id) => void handleSelectReport(id)}
              onReportUpdated={(updated) => {
                setActiveReport(updated);
                void fetchReports().then(setReports).catch(() => {});
              }}
              onDeleteReport={(id) => void handleDeleteReport(id)}
              onNavigateToUpload={() => navigateTo("upload")}
              onOpenTrend={(canonicalName) => {
                setSelectedBiomarker(canonicalName);
                navigateTo("trends");
              }}
            />
          )}

          {activeTab === "passport" && <PassportView />}

          {activeTab === "trends" && (
            <TrendTrackerTab
              selectedBiomarker={selectedBiomarker}
              refreshVersion={trendRefreshVersion}
              onSelectBiomarker={setSelectedBiomarker}
              onOpenReport={(id) => void handleSelectReport(id)}
            />
          )}

          {activeTab === "organs" && (
            <OrganExplorerView
              onOpenTrend={(canonicalName) => {
                setSelectedBiomarker(canonicalName);
                navigateTo("trends");
              }}
            />
          )}

          {activeTab === "compare" && <ComparisonView reports={reports} />}

          {activeTab === "timeline" && (
            <TimelineRemindersView
              onOpenReport={(id) => void handleSelectReport(id)}
            />
          )}

          {activeTab === "assistant" && <AskMediTrackView />}

          {activeTab === "consultation" && (
            <ConsultationView reports={reports} />
          )}

          {activeTab === "quality" && (
            <QualityCenterView onOpenReport={(id) => void handleSelectReport(id)} />
          )}

          {activeTab === "explorer" && <ExplorerSearchView />}

          {activeTab === "studio3d" && (
            <BiologicalStudio3D
              key={activeReport?.report_id ?? "no-report"}
              activeReport={activeReport}
              onNavigate={navigateTo}
            />
          )}

          {activeTab === "privacy" && (
            <PrivacyCenterView
              onDataCleared={() => {
                setReports([]);
                setActiveReport(null);
                setTrendRefreshVersion((v) => v + 1);
                void refreshReportsAndSelect();
              }}
            />
          )}
          </div>
        </main>
      </div>

      {/* Ctrl + K Command Palette */}
      {cmdOpen && (
        <div
          className="fixed inset-0 z-50 flex items-start justify-center bg-black/40 p-4 pt-20"
          onClick={() => setCmdOpen(false)}
        >
          <div
            className="w-full max-w-md overflow-hidden rounded-2xl border border-[#2B3F39]/30 bg-[#F8F7F0] shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center gap-2 border-b border-[#D8D4C5] bg-white px-4 py-3">
              <Search className="h-4 w-4 text-[#6E7F7A]" />
              <input
                type="text"
                autoFocus
                value={cmdQuery}
                onChange={(e) => setCmdQuery(e.target.value)}
                placeholder="Jump to workspace…"
                className="flex-1 bg-transparent text-sm text-[#1A2E29] outline-none"
              />
              <button
                type="button"
                onClick={() => setCmdOpen(false)}
                className="text-xs text-[#6E7F7A]"
              >
                ESC
              </button>
            </div>
            <div className="max-h-72 overflow-y-auto p-2">
              {filteredCmdItems.map((item) => {
                const Icon = item.icon;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => navigateTo(item.id)}
                    className="flex w-full items-center gap-3 rounded-xl px-3 py-2 text-left text-xs font-medium text-[#1A2E29] hover:bg-[#E2EEE6]"
                  >
                    <Icon className="h-4 w-4 text-[#244B43]" />
                    <span>{item.label}</span>
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {/* Floating Bottom-Right Chatbot & Slide-In Drawer */}
      <FloatingChatDrawer />
    </div>
  );
}
