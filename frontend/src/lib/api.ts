import type { ReportDetail, ReportSummary, TrendResponse } from "./types";

const API_BASE_URL =
  process.env.NEXT_PUBLIC_API_URL?.replace(/\/$/, "") ?? "http://localhost:8000";

async function parseErrorMessage(response: Response): Promise<string> {
  try {
    const body = (await response.json()) as { detail?: unknown };
    if (typeof body?.detail === "string" && body.detail.trim()) {
      return body.detail;
    }
  } catch {
    // Ignore non-JSON error responses and fall back to status text.
  }
  return `Request failed with status ${response.status}${response.statusText ? ` (${response.statusText})` : ""}`;
}

export async function uploadReport(
  file: File,
  consent: boolean
): Promise<ReportDetail> {
  const formData = new FormData();
  formData.append("file", file);
  formData.append("consent", consent ? "true" : "false");

  const response = await fetch(`${API_BASE_URL}/api/reports/upload`, {
    method: "POST",
    body: formData,
  });

  if (!response.ok) {
    throw new Error(await parseErrorMessage(response));
  }
  return (await response.json()) as ReportDetail;
}

export async function fetchReports(): Promise<ReportSummary[]> {
  const response = await fetch(`${API_BASE_URL}/api/reports`, {
    cache: "no-store",
  });

  if (!response.ok) {
    throw new Error(await parseErrorMessage(response));
  }
  return (await response.json()) as ReportSummary[];
}

export async function fetchReportDetail(
  reportId: number
): Promise<ReportDetail> {
  const response = await fetch(`${API_BASE_URL}/api/reports/${reportId}`, {
    cache: "no-store",
  });

  if (!response.ok) {
    throw new Error(await parseErrorMessage(response));
  }
  return (await response.json()) as ReportDetail;
}

export async function fetchTrend(
  canonicalName: string
): Promise<TrendResponse> {
  const response = await fetch(
    `${API_BASE_URL}/api/trends/${encodeURIComponent(canonicalName)}`,
    { cache: "no-store" }
  );

  if (!response.ok) {
    throw new Error(await parseErrorMessage(response));
  }
  return (await response.json()) as TrendResponse;
}
