export type BiomarkerStatus =
  | "CRITICAL"
  | "HIGH"
  | "LOW"
  | "BORDERLINE"
  | "NORMAL"
  | "UNKNOWN";

export interface Reading {
  canonical_name: string;
  display_name: string;
  raw_name: string;
  value: number;
  unit: string;
  ref_min: number | null;
  ref_max: number | null;
  status: BiomarkerStatus;
  explanation: string | null;
  doctor_questions: string[];
}

export interface ReportDetail {
  report_id: number;
  report_date: string;
  date_inferred: boolean;
  lab_name: string;
  disclaimer: string;
  critical_alerts: string[];
  readings: Reading[];
}

export interface ReportSummary {
  report_id: number;
  report_date: string;
  lab_name: string;
  flagged_count: number;
  critical_count: number;
}

export interface TrendPoint {
  report_id: number;
  report_date: string;
  lab_name: string;
  value: number;
  ref_min: number | null;
  ref_max: number | null;
  status: BiomarkerStatus;
}

export interface TrendResponse {
  canonical_name: string;
  display_name: string;
  unit: string;
  points: TrendPoint[];
}

export interface BiomarkerOption {
  canonical_name: string;
  label: string;
}

export const TREND_BIOMARKERS: readonly BiomarkerOption[] = [
  { canonical_name: "hemoglobin", label: "Hemoglobin" },
  { canonical_name: "hba1c", label: "HbA1c" },
  { canonical_name: "vitamin_d", label: "Vitamin D (25-OH)" },
  { canonical_name: "vitamin_b12", label: "Vitamin B12" },
  { canonical_name: "total_cholesterol", label: "Total Cholesterol" },
  { canonical_name: "ldl", label: "LDL Cholesterol" },
  { canonical_name: "hdl", label: "HDL Cholesterol" },
  { canonical_name: "triglycerides", label: "Triglycerides" },
  { canonical_name: "tsh", label: "TSH" },
  { canonical_name: "alt", label: "ALT (SGPT)" },
  { canonical_name: "ast", label: "AST (SGOT)" },
  { canonical_name: "fasting_glucose", label: "Fasting Glucose" },
];

export const FLAGGED_STATUS_SET: ReadonlySet<BiomarkerStatus> = new Set([
  "CRITICAL",
  "HIGH",
  "LOW",
  "BORDERLINE",
]);
