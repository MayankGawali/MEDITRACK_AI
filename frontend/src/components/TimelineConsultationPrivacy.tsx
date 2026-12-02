"use client";

import { useEffect, useState } from "react";
import {
  AlertTriangle,
  CalendarClock,
  CheckCircle2,
  Download,
  FileSearch,
  Printer,
  Search,
  Shield,
  Sparkles,
  Trash2,
} from "lucide-react";
import {
  clearAllLocalData,
  createReminder,
  createTimelineEvent,
  deleteReminder,
  deleteReport,
  deleteTimelineEvent,
  fetchBackupJson,
  fetchChronologicalReports,
  fetchConsultationSummary,
  fetchPrivacyStatus,
  fetchReminders,
  fetchTimeline,
  getChronologicalCsvUrl,
  restoreBackupJson,
  searchHealthData,
  toggleReminder,
  updateReportMetadata,
} from "@/lib/api";
import {
  TREND_BIOMARKERS,
  type ChronologicalReportEntry,
  type ChronologicalReportsResponse,
  type ConsultationSummaryResponse,
  type PrivacyStatusResponse,
  type ReminderItem,
  type ReportSummary,
  type SearchResponse,
  type TimelineItem,
} from "@/lib/types";
import {
  EditorialHeader,
  PastelKpiCard,
  StatusBadge,
  formatNumericValue,
} from "./ui/DesignSystem";

const EVENT_TONE: Record<string, string> = {
  report_upload: "bg-[#DCEDEA] text-[#244B43] border-[#397F79]/30",
  correction: "bg-[#E9DFC9] text-[#5C461B] border-[#C4842D]/30",
  consultation: "bg-[#E9E5F0] text-[#4B3F6B] border-[#4B3F6B]/25",
  note: "bg-[#E2EEE6] text-[#244B43] border-[#244B43]/25",
};

export function TimelineRemindersView({
  onOpenReport,
}: {
  onOpenReport?: (reportId: number) => void;
}) {
  const [timeline, setTimeline] = useState<TimelineItem[]>([]);
  const [reminders, setReminders] = useState<ReminderItem[]>([]);
  const [chrono, setChrono] = useState<ChronologicalReportsResponse | null>(null);
  const [viewMode, setViewMode] = useState<"timeline" | "table">("timeline");
  const [sortOrder, setSortOrder] = useState<"desc" | "asc">("desc");
  const [yearFilter, setYearFilter] = useState("");
  const [monthFilter, setMonthFilter] = useState("");
  const [labFilter, setLabFilter] = useState("");
  const [typeFilter, setTypeFilter] = useState("");
  const [statusFilter, setStatusFilter] = useState("");
  const [bioSearch, setBioSearch] = useState("");
  const [editingMeta, setEditingMeta] = useState<ChronologicalReportEntry | null>(null);
  const [editDate, setEditDate] = useState("");
  const [editLab, setEditLab] = useState("");
  const [editName, setEditName] = useState("");
  const [filterText, setFilterText] = useState("");
  const [noteTitle, setNoteTitle] = useState("");
  const [noteDate, setNoteDate] = useState(
    new Date().toISOString().slice(0, 10)
  );
  const [noteType, setNoteType] = useState("note");
  const [noteBody, setNoteBody] = useState("");
  const [remBiomarker, setRemBiomarker] = useState("hemoglobin");
  const [remDate, setRemDate] = useState(new Date().toISOString().slice(0, 10));
  const [remReason, setRemReason] = useState("");

  function loadAll() {
    fetchTimeline().then(setTimeline).catch(() => {});
    fetchReminders().then(setReminders).catch(() => {});
    fetchChronologicalReports({
      sort: sortOrder,
      year: yearFilter || undefined,
      month: monthFilter || undefined,
      lab_name: labFilter || undefined,
      report_type: typeFilter || undefined,
      status: statusFilter || undefined,
      biomarker: bioSearch || undefined,
    })
      .then(setChrono)
      .catch(() => {});
  }

  useEffect(() => {
    loadAll();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sortOrder, yearFilter, monthFilter, labFilter, typeFilter, statusFilter, bioSearch]);

  async function saveMetadataEdit(e: React.FormEvent) {
    e.preventDefault();
    if (!editingMeta) return;
    await updateReportMetadata(editingMeta.report_id, {
      selected_observation_date: editDate,
      lab_name: editLab,
      report_name: editName,
    });
    setEditingMeta(null);
    loadAll();
  }

  async function removeReport(reportId: number) {
    if (!window.confirm("Delete this laboratory report and all its extracted readings?")) return;
    await deleteReport(reportId);
    loadAll();
  }

  async function addNote(e: React.FormEvent) {
    e.preventDefault();
    if (!noteTitle.trim()) return;
    await createTimelineEvent({
      event_date: noteDate,
      event_type: noteType,
      title: noteTitle.trim(),
      notes: noteBody.trim(),
    });
    setNoteTitle("");
    setNoteBody("");
    loadAll();
  }

  async function addReminder(e: React.FormEvent) {
    e.preventDefault();
    await createReminder({
      canonical_name: remBiomarker,
      due_date: remDate,
      reason: remReason.trim(),
      suggested_by: "User",
    });
    setRemReason("");
    loadAll();
  }

  const filteredTimeline = timeline.filter(
    (ev) =>
      ev.title.toLowerCase().includes(filterText.toLowerCase()) ||
      ev.notes.toLowerCase().includes(filterText.toLowerCase()) ||
      ev.event_type.toLowerCase().includes(filterText.toLowerCase())
  );

  return (
    <div className="space-y-6">
      <EditorialHeader
        title="Health Timeline & Report History"
        subtitle="Chronological medical records organized by actual laboratory observation dates, plus private notes and follow-up reminders."
        actions={
          <a
            href={getChronologicalCsvUrl()}
            className="inline-flex items-center gap-1.5 rounded-full border border-[#D8D4C5] bg-white px-3.5 py-1.5 text-xs font-semibold text-[#244B43] hover:bg-[#F3F0E5]"
          >
            <Download className="h-3.5 w-3.5" />
            <span>Export History CSV</span>
          </a>
        }
      />

      {/* Chronological Overview KPIs */}
      {chrono && (
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
          <PastelKpiCard
            title="Total Reports"
            value={chrono.summary.total_reports}
            subtitle="Chronological vault"
            icon={<FileSearch className="h-4 w-4" />}
            tone="mint"
          />
          <PastelKpiCard
            title="Biomarkers"
            value={chrono.summary.tracked_biomarkers}
            subtitle={`${chrono.summary.multi_point_biomarkers} multi-visit`}
            icon={<Sparkles className="h-4 w-4" />}
            tone="aqua"
          />
          <PastelKpiCard
            title="Earliest Report"
            value={chrono.summary.earliest_date ?? "—"}
            subtitle="First observation"
            icon={<CalendarClock className="h-4 w-4" />}
            tone="blue"
          />
          <PastelKpiCard
            title="Latest Report"
            value={chrono.summary.latest_date ?? "—"}
            subtitle="Most recent test"
            icon={<CalendarClock className="h-4 w-4" />}
            tone="sand"
          />
          <PastelKpiCard
            title="Multi-Point"
            value={chrono.summary.multi_point_biomarkers}
            subtitle="Trendable analytes"
            icon={<CheckCircle2 className="h-4 w-4" />}
            tone="lavender"
          />
          <PastelKpiCard
            title="Needs Review"
            value={chrono.summary.reports_needing_review}
            subtitle="Date or data check"
            icon={<AlertTriangle className="h-4 w-4" />}
            tone="peach"
          />
        </div>
      )}

      {/* Chronological Report Directory & Filters */}
      <div className="med-card-outlined space-y-4 rounded-2xl p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="font-editorial text-lg font-bold text-[#244B43]">
              Chronological Laboratory Reports
            </h2>
            <p className="text-[11px] text-[#6E7F7A]">
              Ordered strictly by extracted observation date (not upload timestamp).
            </p>
          </div>
          <div className="flex items-center gap-1.5 text-xs">
            <button
              type="button"
              onClick={() => setViewMode("timeline")}
              className={`rounded-full px-3 py-1 font-semibold ${
                viewMode === "timeline"
                  ? "bg-[#244B43] text-white"
                  : "border border-[#D8D4C5] bg-white text-[#4A5D58]"
              }`}
            >
              Timeline View
            </button>
            <button
              type="button"
              onClick={() => setViewMode("table")}
              className={`rounded-full px-3 py-1 font-semibold ${
                viewMode === "table"
                  ? "bg-[#244B43] text-white"
                  : "border border-[#D8D4C5] bg-white text-[#4A5D58]"
              }`}
            >
              Compact Table
            </button>
          </div>
        </div>

        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 lg:grid-cols-7">
          <select
            aria-label="Sort order"
            value={sortOrder}
            onChange={(e) => setSortOrder(e.target.value as "asc" | "desc")}
            className="rounded-xl border border-[#D8D4C5] bg-[#FAF9F4] px-2.5 py-1.5 text-xs"
          >
            <option value="desc">Newest First</option>
            <option value="asc">Oldest First</option>
          </select>

          <select
            aria-label="Filter year"
            value={yearFilter}
            onChange={(e) => setYearFilter(e.target.value)}
            className="rounded-xl border border-[#D8D4C5] bg-[#FAF9F4] px-2.5 py-1.5 text-xs"
          >
            <option value="">All Years</option>
            {(chrono?.summary.available_years ?? []).map((y) => (
              <option key={y} value={y}>{y}</option>
            ))}
          </select>

          <select
            aria-label="Filter month"
            value={monthFilter}
            onChange={(e) => setMonthFilter(e.target.value)}
            className="rounded-xl border border-[#D8D4C5] bg-[#FAF9F4] px-2.5 py-1.5 text-xs"
          >
            <option value="">All Months</option>
            {["01","02","03","04","05","06","07","08","09","10","11","12"].map((m) => (
              <option key={m} value={m}>Month {m}</option>
            ))}
          </select>

          <select
            aria-label="Filter laboratory"
            value={labFilter}
            onChange={(e) => setLabFilter(e.target.value)}
            className="rounded-xl border border-[#D8D4C5] bg-[#FAF9F4] px-2.5 py-1.5 text-xs"
          >
            <option value="">All Labs</option>
            {(chrono?.summary.available_labs ?? []).map((lab) => (
              <option key={lab} value={lab}>{lab}</option>
            ))}
          </select>

          <select
            aria-label="Filter category"
            value={typeFilter}
            onChange={(e) => setTypeFilter(e.target.value)}
            className="rounded-xl border border-[#D8D4C5] bg-[#FAF9F4] px-2.5 py-1.5 text-xs"
          >
            <option value="">All Categories</option>
            {(chrono?.summary.available_report_types ?? []).map((t) => (
              <option key={t} value={t}>{t}</option>
            ))}
          </select>

          <select
            aria-label="Filter status"
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="rounded-xl border border-[#D8D4C5] bg-[#FAF9F4] px-2.5 py-1.5 text-xs"
          >
            <option value="">All Statuses</option>
            <option value="ATTENTION">Has Flagged</option>
            <option value="CRITICAL">Has Critical</option>
            <option value="NEEDS_REVIEW">Needs Date/Review</option>
          </select>

          <input
            type="search"
            value={bioSearch}
            onChange={(e) => setBioSearch(e.target.value)}
            placeholder="Filter biomarker…"
            className="rounded-xl border border-[#D8D4C5] bg-white px-2.5 py-1.5 text-xs"
          />
        </div>

        {editingMeta && (
          <form
            onSubmit={saveMetadataEdit}
            className="rounded-2xl border border-[#C4842D]/40 bg-[#E9DFC9]/60 p-4 text-xs space-y-3"
          >
            <p className="font-bold text-[#244B43]">
              Confirm Observation Date & Metadata (Report #{editingMeta.report_id})
            </p>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
              <label className="block">
                Observation Date
                <input
                  type="date"
                  required
                  value={editDate}
                  onChange={(e) => setEditDate(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-[#D8D4C5] bg-white px-2.5 py-1.5 font-mono"
                />
              </label>
              <label className="block">
                Laboratory Name
                <input
                  type="text"
                  required
                  value={editLab}
                  onChange={(e) => setEditLab(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-[#D8D4C5] bg-white px-2.5 py-1.5"
                />
              </label>
              <label className="block">
                Report Name
                <input
                  type="text"
                  required
                  value={editName}
                  onChange={(e) => setEditName(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-[#D8D4C5] bg-white px-2.5 py-1.5"
                />
              </label>
            </div>
            <div className="flex gap-2">
              <button
                type="submit"
                className="rounded-full bg-[#244B43] px-4 py-1.5 font-semibold text-white"
              >
                Confirm & Save
              </button>
              <button
                type="button"
                onClick={() => setEditingMeta(null)}
                className="rounded-full border border-[#D8D4C5] bg-white px-4 py-1.5"
              >
                Cancel
              </button>
            </div>
          </form>
        )}

        {(chrono?.reports ?? []).length === 0 ? (
          <p className="py-6 text-center text-xs text-[#6E7F7A]">
            No reports match the active timeline filters.
          </p>
        ) : viewMode === "timeline" ? (
          <div className="relative space-y-3 pl-6 before:absolute before:left-2.5 before:top-2 before:bottom-2 before:w-px before:bg-[#D8D4C5]">
            {(chrono?.reports ?? []).map((rep) => (
              <div
                key={rep.report_id}
                className="relative flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[#E4E0D3] bg-[#FAF9F4] p-4 text-xs"
              >
                <span className="absolute -left-[1.15rem] top-5 h-3 w-3 rounded-full border-2 border-white bg-[#244B43]" />
                <div className="space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-mono font-bold text-[#244B43]">
                      {rep.report_date}
                    </span>
                    <span className="rounded-full bg-[#DCEDEA] px-2 py-0.5 text-[10px] font-semibold text-[#244B43]">
                      {rep.report_type}
                    </span>
                    <span className="rounded-full bg-white px-2 py-0.5 text-[10px] text-[#6E7F7A]">
                      date: {rep.date_source}
                    </span>
                    {rep.requires_date_confirmation && (
                      <span className="rounded-full bg-[#F7EEDB] px-2 py-0.5 text-[10px] font-semibold text-[#8F5B14]">
                        Confirm Date
                      </span>
                    )}
                  </div>
                  <p className="font-semibold text-[#1A2E29]">
                    {rep.report_name} · {rep.lab_name}
                  </p>
                  <p className="text-[11px] text-[#6E7F7A]">
                    {rep.reading_count} biomarkers · {rep.flagged_count} flagged
                    {rep.critical_count > 0 ? ` · ${rep.critical_count} critical` : ""}
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-1.5">
                  {onOpenReport && (
                    <button
                      type="button"
                      onClick={() => onOpenReport(rep.report_id)}
                      className="rounded-full bg-[#244B43] px-3 py-1 text-[11px] font-semibold text-white"
                    >
                      Open Report
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      setEditingMeta(rep);
                      setEditDate(rep.report_date);
                      setEditLab(rep.lab_name);
                      setEditName(rep.report_name);
                    }}
                    className="rounded-full border border-[#D8D4C5] bg-white px-3 py-1 text-[11px] font-medium text-[#244B43]"
                  >
                    Edit Date/Meta
                  </button>
                  <button
                    type="button"
                    onClick={() => void removeReport(rep.report_id)}
                    className="rounded-lg p-1.5 text-[#6E7F7A] hover:bg-white hover:text-[#B94A48]"
                    aria-label={`Delete report ${rep.report_id}`}
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        ) : (
          <div className="overflow-x-auto rounded-xl border border-[#E4E0D3]">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-[#E4E0D3] bg-[#F3F0E5] text-[#4A5D58]">
                  <th className="px-3 py-2.5">Date</th>
                  <th className="px-3 py-2.5">Report & Lab</th>
                  <th className="px-3 py-2.5">Category</th>
                  <th className="px-3 py-2.5">Markers</th>
                  <th className="px-3 py-2.5">Flagged</th>
                  <th className="px-3 py-2.5 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E4E0D3] bg-white">
                {(chrono?.reports ?? []).map((rep) => (
                  <tr key={rep.report_id}>
                    <td className="px-3 py-2.5 font-mono font-semibold text-[#244B43]">
                      {rep.report_date}
                    </td>
                    <td className="px-3 py-2.5">
                      <p className="font-semibold text-[#1A2E29]">{rep.report_name}</p>
                      <p className="text-[11px] text-[#6E7F7A]">{rep.lab_name}</p>
                    </td>
                    <td className="px-3 py-2.5 text-[#4A5D58]">{rep.report_type}</td>
                    <td className="px-3 py-2.5 font-mono">{rep.reading_count}</td>
                    <td className="px-3 py-2.5 font-mono">
                      {rep.flagged_count}
                      {rep.critical_count > 0 ? ` (${rep.critical_count} crit)` : ""}
                    </td>
                    <td className="px-3 py-2.5 text-right">
                      <div className="inline-flex gap-1.5">
                        {onOpenReport && (
                          <button
                            type="button"
                            onClick={() => onOpenReport(rep.report_id)}
                            className="rounded-full bg-[#DCEDEA] px-2.5 py-1 font-semibold text-[#244B43]"
                          >
                            Open
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => {
                            setEditingMeta(rep);
                            setEditDate(rep.report_date);
                            setEditLab(rep.lab_name);
                            setEditName(rep.report_name);
                          }}
                          className="rounded-full border border-[#D8D4C5] px-2.5 py-1 text-[#4A5D58]"
                        >
                          Edit
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <div className="grid grid-cols-1 gap-8 lg:grid-cols-12">
        {/* Vertical Connector Timeline */}
        <div className="space-y-4 lg:col-span-7">
          <form
            onSubmit={addNote}
            className="med-card-outlined space-y-3 rounded-2xl p-4"
          >
            <p className="text-xs font-semibold text-[#244B43]">
              Add Private Timeline Event
            </p>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
              <input
                type="date"
                value={noteDate}
                onChange={(e) => setNoteDate(e.target.value)}
                className="rounded-lg border border-[#D8D4C5] bg-[#FAF9F4] px-3 py-1.5 text-xs"
              />
              <select
                value={noteType}
                onChange={(e) => setNoteType(e.target.value)}
                className="rounded-lg border border-[#D8D4C5] bg-[#FAF9F4] px-3 py-1.5 text-xs"
              >
                <option value="note">Lifestyle / Personal Note</option>
                <option value="consultation">Doctor Consultation</option>
                <option value="repeat_test">Repeat Lab Test</option>
              </select>
              <input
                type="text"
                required
                placeholder="Event title…"
                value={noteTitle}
                onChange={(e) => setNoteTitle(e.target.value)}
                className="rounded-lg border border-[#D8D4C5] bg-[#FAF9F4] px-3 py-1.5 text-xs"
              />
            </div>
            <div className="flex gap-2">
              <input
                type="text"
                placeholder="Optional private notes…"
                value={noteBody}
                onChange={(e) => setNoteBody(e.target.value)}
                className="flex-1 rounded-lg border border-[#D8D4C5] bg-[#FAF9F4] px-3 py-1.5 text-xs"
              />
              <button
                type="submit"
                className="rounded-lg bg-[#244B43] px-4 py-1.5 text-xs font-semibold text-white"
              >
                Add
              </button>
            </div>
          </form>

          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#6E7F7A]" />
            <input
              type="search"
              value={filterText}
              onChange={(e) => setFilterText(e.target.value)}
              placeholder="Filter timeline events…"
              className="w-full rounded-xl border border-[#D8D4C5] bg-white py-2 pl-9 pr-3 text-xs"
            />
          </div>

          <div className="relative space-y-4 pl-6 before:absolute before:left-2.5 before:top-2 before:bottom-2 before:w-px before:bg-[#D8D4C5]">
            {filteredTimeline.map((ev) => (
              <div
                key={ev.id}
                className="med-card relative rounded-2xl p-4 text-xs"
              >
                <span className="absolute -left-[1.15rem] top-5 h-3 w-3 rounded-full border-2 border-white bg-[#397F79]" />
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="font-mono text-[11px] text-[#6E7F7A] tabular-nums">
                        {ev.event_date}
                      </span>
                      <span
                        className={`rounded-full border px-2 py-0.5 text-[10px] font-medium ${
                          EVENT_TONE[ev.event_type] ?? EVENT_TONE.note
                        }`}
                      >
                        {ev.event_type}
                      </span>
                    </div>
                    <p className="mt-1 text-sm font-semibold text-[#1A2E29]">
                      {ev.title}
                    </p>
                    {ev.notes && (
                      <p className="mt-0.5 text-[#4A5D58]">{ev.notes}</p>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={() => deleteTimelineEvent(ev.id).then(loadAll)}
                    className="text-[#6E7F7A] hover:text-[#B94A48]"
                    aria-label="Delete timeline event"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            ))}
            {filteredTimeline.length === 0 && (
              <p className="text-xs text-[#6E7F7A]">No timeline events yet.</p>
            )}
          </div>
        </div>

        {/* Right: Repeat-Test Reminders */}
        <div className="space-y-4 lg:col-span-5">
          <form
            onSubmit={addReminder}
            className="med-card-outlined space-y-3 rounded-2xl p-4"
          >
            <p className="flex items-center gap-1.5 text-xs font-semibold text-[#244B43]">
              <CalendarClock className="h-4 w-4 text-[#397F79]" />
              Schedule Repeat-Test Reminder
            </p>
            <div className="grid grid-cols-2 gap-2">
              <select
                value={remBiomarker}
                onChange={(e) => setRemBiomarker(e.target.value)}
                className="rounded-lg border border-[#D8D4C5] bg-[#FAF9F4] px-3 py-1.5 text-xs"
              >
                {TREND_BIOMARKERS.map((b) => (
                  <option key={b.canonical_name} value={b.canonical_name}>
                    {b.label}
                  </option>
                ))}
              </select>
              <input
                type="date"
                value={remDate}
                onChange={(e) => setRemDate(e.target.value)}
                className="rounded-lg border border-[#D8D4C5] bg-[#FAF9F4] px-3 py-1.5 text-xs"
              />
            </div>
            <div className="flex gap-2">
              <input
                type="text"
                placeholder="Doctor recommendation / reason…"
                value={remReason}
                onChange={(e) => setRemReason(e.target.value)}
                className="flex-1 rounded-lg border border-[#D8D4C5] bg-[#FAF9F4] px-3 py-1.5 text-xs"
              />
              <button
                type="submit"
                className="rounded-lg bg-[#244B43] px-4 py-1.5 text-xs font-semibold text-white"
              >
                Save
              </button>
            </div>
          </form>

          <div className="space-y-2.5">
            {reminders.map((rem) => (
              <div
                key={rem.id}
                className="med-card flex items-center justify-between rounded-2xl p-3.5 text-xs"
              >
                <label className="flex items-start gap-2.5">
                  <input
                    type="checkbox"
                    checked={rem.completed}
                    onChange={(e) =>
                      toggleReminder(rem.id, e.target.checked).then(loadAll)
                    }
                    className="mt-0.5 accent-[#244B43]"
                  />
                  <div className={rem.completed ? "line-through opacity-60" : ""}>
                    <p className="font-semibold text-[#1A2E29]">
                      {rem.display_name} ·{" "}
                      <span className="font-mono text-[#397F79]">
                        {rem.due_date}
                      </span>
                    </p>
                    {rem.reason && (
                      <p className="text-[#4A5D58]">{rem.reason}</p>
                    )}
                  </div>
                </label>
                <button
                  type="button"
                  onClick={() => deleteReminder(rem.id).then(loadAll)}
                  className="text-[#6E7F7A] hover:text-[#B94A48]"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}

export function ConsultationView({ reports }: { reports: ReportSummary[] }) {
  const [reportId, setReportId] = useState<number>(reports[0]?.report_id ?? 0);
  const [summary, setSummary] = useState<ConsultationSummaryResponse | null>(
    null
  );
  const [personalNotes, setPersonalNotes] = useState("");

  useEffect(() => {
    if (reportId) {
      fetchConsultationSummary(reportId)
        .then(setSummary)
        .catch(() => setSummary(null));
    }
  }, [reportId]);

  if (!reports.length) {
    return (
      <div className="med-card rounded-2xl p-10 text-center text-sm text-[#4A5D58]">
        Upload a laboratory report to prepare a Doctor Consultation Summary.
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="no-print">
        <EditorialHeader
          title="Doctor Consultation Workspace"
          subtitle="Organizes flagged results, historical deltas, uncertainties, and suggested questions into a printable visit summary."
          actions={
            <>
              <select
                value={reportId}
                onChange={(e) => setReportId(Number(e.target.value))}
                className="rounded-lg border border-[#D8D4C5] bg-white px-3 py-1.5 text-xs"
              >
                {reports.map((r) => (
                  <option key={r.report_id} value={r.report_id}>
                    {r.report_date} · {r.lab_name}
                  </option>
                ))}
              </select>
              <button
                type="button"
                onClick={() => window.print()}
                className="inline-flex items-center gap-1.5 rounded-full bg-[#244B43] px-4 py-1.5 text-xs font-semibold text-white"
              >
                <Printer className="h-3.5 w-3.5" />
                <span>Print Consultation Sheet</span>
              </button>
            </>
          }
        />
      </div>

      {summary && (
        <div className="med-card-outlined space-y-6 rounded-2xl p-6">
          <div className="border-b border-[#E4E0D3] pb-4">
            <h2 className="font-editorial text-2xl font-bold text-[#244B43]">
              Consultation Summary — {summary.lab_name} ({summary.report_date})
            </h2>
            <p className="mt-1 text-xs text-[#6E7F7A]">
              Educational visit preparation document — not a substitute for
              professional medical consultation.
            </p>
          </div>

          {summary.flagged_findings.length > 0 ? (
            <div className="space-y-2.5">
              <h3 className="text-xs font-semibold uppercase tracking-wider text-[#6E7F7A]">
                Flagged Results ({summary.flagged_findings.length})
              </h3>
              {summary.flagged_findings.map((f) => (
                <div
                  key={f.canonical_name}
                  className="rounded-xl border border-[#E4E0D3] bg-[#FAF9F4] p-3.5 text-xs"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold text-[#1A2E29]">
                      {f.display_name}:{" "}
                      <span className="font-mono">
                        {formatNumericValue(f.value)} {f.unit}
                      </span>
                    </span>
                    <StatusBadge status={f.status} />
                  </div>
                  {f.explanation && (
                    <p className="mt-1.5 text-[#4A5D58]">{f.explanation}</p>
                  )}
                </div>
              ))}
            </div>
          ) : (
            <p className="text-sm font-medium text-[#244B43]">
              No flagged biomarkers in this report.
            </p>
          )}

          {summary.suggested_questions.length > 0 && (
            <div>
              <h3 className="text-xs font-semibold uppercase tracking-wider text-[#6E7F7A]">
                Questions to Discuss With Your Doctor
              </h3>
              <ul className="mt-2 list-disc space-y-1.5 pl-5 text-sm text-[#1A2E29]">
                {summary.suggested_questions.map((q, idx) => (
                  <li key={idx}>{q}</li>
                ))}
              </ul>
            </div>
          )}

          <div>
            <label className="block text-xs font-semibold uppercase tracking-wider text-[#6E7F7A]">
              Personal Visit Notes
              <textarea
                rows={3}
                value={personalNotes}
                onChange={(e) => setPersonalNotes(e.target.value)}
                placeholder="Add symptoms, medications, or questions you want to remember…"
                className="mt-1.5 w-full rounded-xl border border-[#D8D4C5] bg-[#FAF9F4] p-3 text-sm text-[#1A2E29]"
              />
            </label>
          </div>
        </div>
      )}
    </div>
  );
}

export function ExplorerSearchView() {
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<SearchResponse | null>(null);

  async function runSearch(e: React.FormEvent) {
    e.preventDefault();
    const res = await searchHealthData(query);
    setResults(res);
  }

  return (
    <div className="space-y-6">
      <EditorialHeader
        title="Health Data Explorer & Search"
        subtitle="Search across all local biomarkers, lab names, organ panels, statuses, and timeline notes."
      />

      <form onSubmit={runSearch} className="flex gap-2">
        <div className="relative flex-1">
          <FileSearch className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#6E7F7A]" />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search e.g. 'Vitamin D', 'HIGH', 'Lipid', 'Kaveri'…"
            className="w-full rounded-xl border border-[#D8D4C5] bg-white py-2.5 pl-9 pr-3 text-sm"
          />
        </div>
        <button
          type="submit"
          className="rounded-xl bg-[#244B43] px-5 py-2.5 text-xs font-semibold text-white"
        >
          Search
        </button>
      </form>

      {results && (
        <div className="space-y-4">
          <p className="text-xs text-[#4A5D58]">
            Found {results.readings.length} readings, {results.reports.length}{" "}
            reports, {results.timeline.length} timeline notes.
          </p>
          <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
            {results.readings.map((r, idx) => (
              <div
                key={`${r.report_id}-${r.canonical_name}-${idx}`}
                className="med-card flex items-center justify-between rounded-2xl p-4 text-xs"
              >
                <div>
                  <p className="font-semibold text-[#1A2E29]">
                    {r.display_name}
                  </p>
                  <p className="text-[#6E7F7A]">
                    {r.report_date} · {r.lab_name} · {r.panel}
                  </p>
                </div>
                <div className="text-right">
                  <p className="font-mono font-bold text-[#1A2E29]">
                    {formatNumericValue(r.value)} {r.unit}
                  </p>
                  <StatusBadge status={r.status} />
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

export function PrivacyCenterView({
  onDataCleared,
}: {
  onDataCleared: () => void;
}) {
  const [status, setStatus] = useState<PrivacyStatusResponse | null>(null);
  const [confirmClear, setConfirmClear] = useState(false);
  const [restoreMsg, setRestoreMsg] = useState<string | null>(null);

  function loadStatus() {
    fetchPrivacyStatus().then(setStatus).catch(() => {});
  }

  useEffect(() => {
    loadStatus();
  }, []);

  async function handleExportBackup() {
    const data = await fetchBackupJson();
    const blob = new Blob([JSON.stringify(data, null, 2)], {
      type: "application/json",
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `meditrack-backup-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
    loadStatus();
  }

  async function handleRestoreFile(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      const parsed = JSON.parse(text) as Record<string, unknown>;
      const res = await restoreBackupJson(parsed);
      setRestoreMsg(
        `Restored ${res.restored_reports ?? 0} reports and ${res.restored_readings ?? 0} readings.`
      );
      loadStatus();
      onDataCleared();
    } catch {
      setRestoreMsg("Invalid MediTrack JSON backup file.");
    }
  }

  async function handleClearAll() {
    await clearAllLocalData();
    setConfirmClear(false);
    loadStatus();
    onDataCleared();
  }

  return (
    <div className="space-y-6">
      <EditorialHeader
        title="Privacy, Portability & Settings"
        subtitle="Local-first storage controls, PII protection guarantees, portable JSON backups, and privacy-safe audit logs."
      />

      {status && (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
          <div className="med-card-outlined space-y-4 rounded-2xl p-5">
            <h2 className="flex items-center gap-2 font-editorial text-lg font-bold text-[#244B43]">
              <Shield className="h-4 w-4 text-[#397F79]" />
              Active Privacy Protections
            </h2>
            <ul className="space-y-2 text-xs text-[#4A5D58]">
              {status.pii_protections.map((p, idx) => (
                <li key={idx} className="flex items-start gap-2">
                  <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#244B43]" />
                  <span>{p}</span>
                </li>
              ))}
            </ul>
            <div className="border-t border-[#E4E0D3] pt-4">
              <p className="text-xs font-semibold text-[#1A2E29]">
                Local SQLite Storage
              </p>
              <p className="mt-1 font-mono text-xs text-[#4A5D58]">
                Reports: {status.local_storage.reports} · Readings:{" "}
                {status.local_storage.readings} · Timeline:{" "}
                {status.local_storage.timeline_events} · Reminders:{" "}
                {status.local_storage.reminders}
              </p>
            </div>
            <div className="flex flex-wrap gap-2 pt-2">
              <button
                type="button"
                onClick={handleExportBackup}
                className="inline-flex items-center gap-1.5 rounded-full bg-[#244B43] px-4 py-2 text-xs font-semibold text-white"
              >
                <Download className="h-3.5 w-3.5" />
                <span>Export JSON Backup</span>
              </button>
              <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-full border border-[#D8D4C5] bg-white px-4 py-2 text-xs font-semibold text-[#244B43] hover:bg-[#F3F0E5]">
                <span>Restore Backup</span>
                <input
                  type="file"
                  accept=".json"
                  onChange={handleRestoreFile}
                  className="sr-only"
                />
              </label>
              {!confirmClear ? (
                <button
                  type="button"
                  onClick={() => setConfirmClear(true)}
                  className="inline-flex items-center gap-1.5 rounded-full border border-[#B94A48]/40 bg-[#FBEAEA] px-4 py-2 text-xs font-semibold text-[#9A2F2E]"
                >
                  <AlertTriangle className="h-3.5 w-3.5" />
                  <span>Clear All Local Data</span>
                </button>
              ) : (
                <button
                  type="button"
                  onClick={handleClearAll}
                  className="rounded-full bg-[#B94A48] px-4 py-2 text-xs font-semibold text-white"
                >
                  Confirm Permanent Delete
                </button>
              )}
            </div>
            {restoreMsg && (
              <p className="text-xs font-medium text-[#244B43]">{restoreMsg}</p>
            )}
          </div>

          <div className="med-card-outlined rounded-2xl p-5">
            <h2 className="flex items-center gap-2 font-editorial text-lg font-bold text-[#244B43]">
              <Sparkles className="h-4 w-4 text-[#397F79]" />
              Privacy-Safe Audit Trail
            </h2>
            <p className="mt-0.5 text-xs text-[#6E7F7A]">
              Logs operational events without storing patient identifiers or raw
              report text.
            </p>
            <div className="mt-3 max-h-72 space-y-2 overflow-y-auto text-xs">
              {status.recent_audit_events.map((ev) => (
                <div
                  key={ev.id}
                  className="rounded-xl border border-[#E4E0D3] bg-[#FAF9F4] p-3"
                >
                  <p className="font-semibold text-[#1A2E29]">
                    {ev.event_type}
                  </p>
                  <p className="font-mono text-[11px] text-[#6E7F7A]">
                    {ev.detail}
                  </p>
                </div>
              ))}
              {status.recent_audit_events.length === 0 && (
                <p className="text-[#6E7F7A]">No audit events recorded yet.</p>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
