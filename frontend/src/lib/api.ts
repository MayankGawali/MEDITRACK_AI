import type {
  DeleteReportResponse,
  LlmHealthStatus,
  ReportDetail,
  ReportSummary,
  TrendResponse,
} from "./types";

const API_BASE_URL =
  process.env.NEXT_PUBLIC_API_URL?.replace(/\/$/, "") ?? "http://localhost:8000";
const UPLOAD_TIMEOUT_MS = 95_000;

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
    // Ignore non-JSON error responses and fall back to status text.
  }
  return `Request failed with status ${response.status}${response.statusText ? ` (${response.statusText})` : ""}`;
}

async function requestJson<T>(
  url: string,
  init?: RequestInit,
  timeoutMs?: number
): Promise<T> {
  const controller = new AbortController();
  const timer =
    typeof timeoutMs === "number"
      ? setTimeout(() => controller.abort(), timeoutMs)
      : undefined;

  let response: Response;
  try {
    response = await fetch(url, {
      ...init,
      signal: init?.signal ?? controller.signal,
    });
  } catch (err) {
    if (err instanceof DOMException && err.name === "AbortError") {
      throw new Error("All 3 LLMs busy or timed out, please try again in 1 min.");
    }
    throw new Error(
      `Unable to connect to MediTrack backend at ${API_BASE_URL}. Please ensure the API server is running.`
    );
  } finally {
    if (timer !== undefined) clearTimeout(timer);
  }

  if (!response.ok) {
    throw new Error(await parseErrorMessage(response));
  }
  return (await response.json()) as T;
}

export async function uploadReport(
  file: File,
  consent: boolean
): Promise<ReportDetail> {
  const formData = new FormData();
  formData.append("file", file);
  formData.append("consent", consent ? "true" : "false");

  return requestJson<ReportDetail>(
    `${API_BASE_URL}/api/reports/upload`,
    {
      method: "POST",
      body: formData,
    },
    UPLOAD_TIMEOUT_MS
  );
}

export async function fetchLlmHealth(): Promise<LlmHealthStatus> {
  return requestJson<LlmHealthStatus>(`${API_BASE_URL}/api/llm-health`, {
    cache: "no-store",
  });
}

export async function fetchReports(): Promise<ReportSummary[]> {
  return requestJson<ReportSummary[]>(`${API_BASE_URL}/api/reports`, {
    cache: "no-store",
  });
}

export async function fetchReportDetail(
  reportId: number
): Promise<ReportDetail> {
  return requestJson<ReportDetail>(`${API_BASE_URL}/api/reports/${reportId}`, {
    cache: "no-store",
  });
}

export async function deleteReport(
  reportId: number
): Promise<DeleteReportResponse> {
  return requestJson<DeleteReportResponse>(
    `${API_BASE_URL}/api/reports/${reportId}`,
    {
      method: "DELETE",
    }
  );
}

export async function fetchTrend(
  canonicalName: string
): Promise<TrendResponse> {
  return requestJson<TrendResponse>(
    `${API_BASE_URL}/api/trends/${encodeURIComponent(canonicalName)}`,
    { cache: "no-store" }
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
