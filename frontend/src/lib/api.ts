import type {
  AssistantResponse,
  BatchUploadResponse,
  ChronologicalReportsResponse,
  ConsultationSummaryResponse,
  DataQualityResponse,
  DeleteReportResponse,
  DuplicateMatch,
  LlmHealthStatus,
  MissingBiomarkersResponse,
  MultiComparisonResponse,
  MultiSeriesResponse,
  OrganExplorerResponse,
  OverviewResponse,
  PassportDetailResponse,
  PassportSummaryItem,
  PrivacyStatusResponse,
  RelationshipsResponse,
  ReminderItem,
  ReportComparisonResponse,
  ReportDetail,
  ReportSummary,
  SearchResponse,
  TimelineItem,
  TrendResponse,
} from "./types";

const rawApiUrl = process.env.NEXT_PUBLIC_API_URL?.trim().replace(/\/$/, "");
export const API_BASE_URL = rawApiUrl || "http://localhost:8000";
const UPLOAD_TIMEOUT_MS = 180_000;

async function parseErrorMessage(response: Response): Promise<string> {
  try {
    const body = (await response.json()) as { error?: unknown; detail?: unknown };
    if (typeof body?.error === "string" && body.error.trim()) {
      return body.error;
    }
    if (typeof body?.detail === "string" && body.detail.trim()) {
      return body.detail;
    }
  } catch {
    // Ignore non-JSON error responses.
  }
  return `Request failed with status ${response.status}${response.statusText ? ` (${response.statusText})` : ""}`;
}

export function isAbortError(error: unknown): boolean {
  return error instanceof DOMException && error.name === "AbortError";
}

async function requestJson<T>(
  url: string,
  init?: RequestInit,
  timeoutMs?: number
): Promise<T> {
  const controller = new AbortController();
  let timedOut = false;
  const externalSignal = init?.signal;

  const forwardAbort = () => controller.abort();
  if (externalSignal) {
    if (externalSignal.aborted) {
      throw new DOMException("The operation was aborted.", "AbortError");
    }
    externalSignal.addEventListener("abort", forwardAbort, { once: true });
  }

  const timer =
    typeof timeoutMs === "number"
      ? setTimeout(() => {
          timedOut = true;
          controller.abort();
        }, timeoutMs)
      : undefined;

  let response: Response;
  try {
    response = await fetch(url, { ...init, signal: controller.signal });
  } catch (err) {
    if (isAbortError(err)) {
      if (externalSignal?.aborted && !timedOut) throw err;
      throw new Error("Gemini LLM busy or timed out, please try again in 1 min.");
    }
    throw new Error(
      `Unable to connect to MediTrack backend at ${API_BASE_URL}. Please ensure the API server is running.`
    );
  } finally {
    if (timer !== undefined) clearTimeout(timer);
    if (externalSignal) {
      externalSignal.removeEventListener("abort", forwardAbort);
    }
  }

  if (!response.ok) {
    throw new Error(await parseErrorMessage(response));
  }
  return (await response.json()) as T;
}

export interface AiModelOption {
  id: string;
  label: string;
  provider: string;
  configured: boolean;
}

export const DEFAULT_AI_MODELS: AiModelOption[] = [
  { id: "auto", label: "Auto (Automatic Fallback Chain)", provider: "auto", configured: true },
  { id: "free/gemini-4-hydrogen", label: "free/gemini-4-hydrogen", provider: "apinex", configured: true },
  { id: "free/glm-5.3", label: "free/glm-5.3", provider: "apinex", configured: true },
  { id: "free/glm-5.3-flashx", label: "free/glm-5.3-flashx", provider: "apinex", configured: true },
  { id: "free/gpt-6-luna", label: "free/gpt-6-luna", provider: "apinex", configured: true },
  { id: "free/deepseek-v4-flash-0731", label: "free/deepseek-v4-flash-0731", provider: "apinex", configured: true },
  { id: "free/deepseek-v4-pro-0813", label: "free/deepseek-v4-pro-0813", provider: "apinex", configured: true },
  { id: "free/deepseek-v4.1-flash", label: "free/deepseek-v4.1-flash", provider: "apinex", configured: true },
  { id: "gemini-3.8-flash", label: "gemini-3.8-flash (Gemini)", provider: "gemini", configured: true },
];

export async function fetchAiModels(signal?: AbortSignal): Promise<AiModelOption[]> {
  try {
    const res = await requestJson<{ models?: AiModelOption[] }>(
      `${API_BASE_URL}/api/ai/models`,
      { cache: "no-store", signal }
    );
    return res.models && res.models.length > 0 ? res.models : DEFAULT_AI_MODELS;
  } catch {
    return DEFAULT_AI_MODELS;
  }
}

export async function uploadReport(
  file: File,
  consent: boolean,
  duplicateAction: "allow" | "skip" | "replace" = "allow",
  model?: string
): Promise<ReportDetail> {
  const formData = new FormData();
  formData.append("file", file);
  formData.append("consent", consent ? "true" : "false");
  formData.append("duplicate_action", duplicateAction);
  if (model && model.trim()) {
    formData.append("model", model.trim());
  }
  return requestJson<ReportDetail>(
    `${API_BASE_URL}/api/reports/upload`,
    { method: "POST", body: formData },
    UPLOAD_TIMEOUT_MS
  );
}

export async function fetchLlmHealth(signal?: AbortSignal): Promise<LlmHealthStatus> {
  return requestJson<LlmHealthStatus>(`${API_BASE_URL}/api/llm-health`, {
    cache: "no-store",
    signal,
  });
}

export async function fetchReports(signal?: AbortSignal): Promise<ReportSummary[]> {
  return requestJson<ReportSummary[]>(`${API_BASE_URL}/api/reports`, {
    cache: "no-store",
    signal,
  });
}

export async function fetchReportDetail(
  reportId: number,
  signal?: AbortSignal
): Promise<ReportDetail> {
  return requestJson<ReportDetail>(`${API_BASE_URL}/api/reports/${reportId}`, {
    cache: "no-store",
    signal,
  });
}

export async function deleteReport(reportId: number): Promise<DeleteReportResponse> {
  return requestJson<DeleteReportResponse>(`${API_BASE_URL}/api/reports/${reportId}`, {
    method: "DELETE",
  });
}

export async function correctReportReading(
  reportId: number,
  readingId: number,
  payload: { value: number; unit: string; ref_min: number | null; ref_max: number | null }
): Promise<ReportDetail> {
  return requestJson<ReportDetail>(
    `${API_BASE_URL}/api/reports/${reportId}/readings/${readingId}`,
    {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    }
  );
}

export async function verifyReport(reportId: number): Promise<ReportDetail> {
  return requestJson<ReportDetail>(`${API_BASE_URL}/api/reports/${reportId}/verify`, {
    method: "POST",
  });
}

export async function fetchMissingBiomarkers(
  reportId: number
): Promise<MissingBiomarkersResponse> {
  return requestJson<MissingBiomarkersResponse>(
    `${API_BASE_URL}/api/reports/${reportId}/missing`,
    { cache: "no-store" }
  );
}

export async function fetchTrend(
  canonicalName: string,
  signal?: AbortSignal
): Promise<TrendResponse> {
  return requestJson<TrendResponse>(
    `${API_BASE_URL}/api/trends/${encodeURIComponent(canonicalName)}`,
    { cache: "no-store", signal }
  );
}

export async function fetchReportFhirBundle(
  reportId: number
): Promise<Record<string, unknown>> {
  return requestJson<Record<string, unknown>>(
    `${API_BASE_URL}/api/reports/${reportId}/fhir`,
    { cache: "no-store" }
  );
}

export async function fetchOverview(signal?: AbortSignal): Promise<OverviewResponse> {
  return requestJson<OverviewResponse>(`${API_BASE_URL}/api/overview`, {
    cache: "no-store",
    signal,
  });
}

export async function fetchComparison(
  baseId: number,
  targetId: number
): Promise<ReportComparisonResponse> {
  return requestJson<ReportComparisonResponse>(
    `${API_BASE_URL}/api/comparisons?base_id=${baseId}&target_id=${targetId}`,
    { cache: "no-store" }
  );
}

export async function fetchPassportList(): Promise<PassportSummaryItem[]> {
  return requestJson<PassportSummaryItem[]>(`${API_BASE_URL}/api/biomarkers/passport`, {
    cache: "no-store",
  });
}

export async function fetchPassportDetail(
  canonicalName: string
): Promise<PassportDetailResponse> {
  return requestJson<PassportDetailResponse>(
    `${API_BASE_URL}/api/biomarkers/passport/${encodeURIComponent(canonicalName)}`,
    { cache: "no-store" }
  );
}

export async function fetchRelationships(): Promise<RelationshipsResponse> {
  return requestJson<RelationshipsResponse>(`${API_BASE_URL}/api/relationships`, {
    cache: "no-store",
  });
}

export async function fetchConsultationSummary(
  reportId: number
): Promise<ConsultationSummaryResponse> {
  return requestJson<ConsultationSummaryResponse>(
    `${API_BASE_URL}/api/consultations/${reportId}`,
    { cache: "no-store" }
  );
}

export async function fetchTimeline(): Promise<TimelineItem[]> {
  return requestJson<TimelineItem[]>(`${API_BASE_URL}/api/timeline`, {
    cache: "no-store",
  });
}

export async function createTimelineEvent(payload: {
  event_date: string;
  event_type: string;
  title: string;
  notes: string;
}): Promise<TimelineItem> {
  return requestJson<TimelineItem>(`${API_BASE_URL}/api/timeline`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
}

export async function deleteTimelineEvent(eventId: number): Promise<void> {
  await requestJson(`${API_BASE_URL}/api/timeline/${eventId}`, { method: "DELETE" });
}

export async function fetchReminders(): Promise<ReminderItem[]> {
  return requestJson<ReminderItem[]>(`${API_BASE_URL}/api/reminders`, {
    cache: "no-store",
  });
}

export async function createReminder(payload: {
  canonical_name: string;
  due_date: string;
  reason: string;
  suggested_by: string;
}): Promise<ReminderItem> {
  return requestJson<ReminderItem>(`${API_BASE_URL}/api/reminders`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
}

export async function toggleReminder(
  reminderId: number,
  completed: boolean
): Promise<ReminderItem> {
  return requestJson<ReminderItem>(`${API_BASE_URL}/api/reminders/${reminderId}`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ completed }),
  });
}

export async function deleteReminder(reminderId: number): Promise<void> {
  await requestJson(`${API_BASE_URL}/api/reminders/${reminderId}`, { method: "DELETE" });
}

export async function searchHealthData(query: string): Promise<SearchResponse> {
  return requestJson<SearchResponse>(
    `${API_BASE_URL}/api/search?q=${encodeURIComponent(query)}`,
    { cache: "no-store" }
  );
}

export async function askAssistant(
  question: string,
  consent: boolean,
  model?: string
): Promise<AssistantResponse> {
  return requestJson<AssistantResponse>(`${API_BASE_URL}/api/assistant/ask`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ question, consent, ...(model ? { model } : {}) }),
  });
}

export async function fetchPrivacyStatus(): Promise<PrivacyStatusResponse> {
  return requestJson<PrivacyStatusResponse>(`${API_BASE_URL}/api/privacy/status`, {
    cache: "no-store",
  });
}

export async function fetchBackupJson(): Promise<Record<string, unknown>> {
  return requestJson<Record<string, unknown>>(`${API_BASE_URL}/api/exports/backup`, {
    cache: "no-store",
  });
}

export async function clearAllLocalData(): Promise<Record<string, number>> {
  return requestJson<Record<string, number>>(
    `${API_BASE_URL}/api/privacy/clear?confirm=true`,
    { method: "DELETE" }
  );
}

export async function fetchQualitySummary(): Promise<DataQualityResponse> {
  return requestJson<DataQualityResponse>(`${API_BASE_URL}/api/quality`, {
    cache: "no-store",
  });
}

export async function fetchOrganExplorer(): Promise<OrganExplorerResponse> {
  return requestJson<OrganExplorerResponse>(`${API_BASE_URL}/api/organs`, {
    cache: "no-store",
  });
}

export async function fetchFavorites(): Promise<string[]> {
  return requestJson<string[]>(`${API_BASE_URL}/api/biomarkers/favorites`, {
    cache: "no-store",
  });
}

export async function toggleFavorite(
  canonicalName: string
): Promise<{ canonical_name: string; is_favorite: boolean }> {
  return requestJson<{ canonical_name: string; is_favorite: boolean }>(
    `${API_BASE_URL}/api/biomarkers/favorites/${encodeURIComponent(canonicalName)}`,
    { method: "POST" }
  );
}

export async function updateReportTags(
  reportId: number,
  tags: string[]
): Promise<ReportDetail> {
  return requestJson<ReportDetail>(
    `${API_BASE_URL}/api/reports/${reportId}/tags`,
    {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ tags }),
    }
  );
}

export async function restoreBackupJson(
  payload: Record<string, unknown>
): Promise<Record<string, number>> {
  return requestJson<Record<string, number>>(
    `${API_BASE_URL}/api/privacy/restore`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    }
  );
}

export async function batchUploadReports(
  files: File[],
  consent: boolean,
  duplicateAction: "allow" | "skip" | "replace" = "allow"
): Promise<BatchUploadResponse> {
  const formData = new FormData();
  for (const file of files) {
    formData.append("files", file);
  }
  formData.append("consent", consent ? "true" : "false");
  formData.append("duplicate_action", duplicateAction);
  return requestJson<BatchUploadResponse>(
    `${API_BASE_URL}/api/reports/batch-upload`,
    { method: "POST", body: formData },
    180_000
  );
}

export async function checkDuplicateReport(
  file: File
): Promise<{ is_duplicate: boolean; match: DuplicateMatch | null }> {
  const formData = new FormData();
  formData.append("file", file);
  return requestJson<{ is_duplicate: boolean; match: DuplicateMatch | null }>(
    `${API_BASE_URL}/api/reports/check-duplicate`,
    { method: "POST", body: formData }
  );
}

export async function fetchChronologicalReports(params?: {
  sort?: "asc" | "desc";
  year?: string;
  month?: string;
  start_date?: string;
  end_date?: string;
  lab_name?: string;
  report_type?: string;
  biomarker?: string;
  status?: string;
  needs_date_confirmation?: boolean;
}): Promise<ChronologicalReportsResponse> {
  const qs = new URLSearchParams();
  if (params?.sort) qs.set("sort", params.sort);
  if (params?.year) qs.set("year", params.year);
  if (params?.month) qs.set("month", params.month);
  if (params?.start_date) qs.set("start_date", params.start_date);
  if (params?.end_date) qs.set("end_date", params.end_date);
  if (params?.lab_name) qs.set("lab_name", params.lab_name);
  if (params?.report_type) qs.set("report_type", params.report_type);
  if (params?.biomarker) qs.set("biomarker", params.biomarker);
  if (params?.status) qs.set("status", params.status);
  if (params?.needs_date_confirmation !== undefined) {
    qs.set("needs_date_confirmation", String(params.needs_date_confirmation));
  }
  const suffix = qs.toString() ? `?${qs.toString()}` : "";
  return requestJson<ChronologicalReportsResponse>(
    `${API_BASE_URL}/api/reports/chronological${suffix}`,
    { cache: "no-store" }
  );
}

export async function updateReportMetadata(
  reportId: number,
  payload: {
    selected_observation_date?: string;
    lab_name?: string;
    report_name?: string;
    report_type?: string;
  }
): Promise<ReportDetail> {
  return requestJson<ReportDetail>(
    `${API_BASE_URL}/api/reports/${reportId}/metadata`,
    {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    }
  );
}

export async function fetchMultiComparison(
  reportIds: number[]
): Promise<MultiComparisonResponse> {
  return requestJson<MultiComparisonResponse>(
    `${API_BASE_URL}/api/comparisons/multi?report_ids=${reportIds.join(",")}`,
    { cache: "no-store" }
  );
}

export async function fetchAnalyticsSeries(
  biomarkers: string[],
  startDate?: string,
  endDate?: string
): Promise<MultiSeriesResponse> {
  const qs = new URLSearchParams();
  qs.set("biomarkers", biomarkers.join(","));
  if (startDate) qs.set("start_date", startDate);
  if (endDate) qs.set("end_date", endDate);
  return requestJson<MultiSeriesResponse>(
    `${API_BASE_URL}/api/analytics/series?${qs.toString()}`,
    { cache: "no-store" }
  );
}

export function getChronologicalCsvUrl(): string {
  return `${API_BASE_URL}/api/reports/export/csv`;
}
