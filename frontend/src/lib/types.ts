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
  panel?: string;
  loinc_code?: string | null;
  explanation: string | null;
  doctor_questions: string[];
}

export interface ReportDetail {
  report_id: number;
  report_date: string;
  date_inferred: boolean;
  lab_name: string;
  provider_used?: string | null;
  disclaimer: string;
  critical_alerts: string[];
  clinical_summary?: string[];
  readings: Reading[];
}

export interface LlmHealthStatus {
  groq: boolean;
  gemini: boolean;
  openrouter: boolean;
  mock_ai: boolean;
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

export interface DeleteReportResponse {
  deleted: boolean;
  report_id: number;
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
  { canonical_name: "platelets", label: "Platelets" },
  { canonical_name: "potassium", label: "Potassium" },
  { canonical_name: "wbc", label: "Total WBC Count (TLC)" },
  { canonical_name: "rbc", label: "RBC Count" },
  { canonical_name: "pcv", label: "PCV (Hematocrit)" },
  { canonical_name: "mcv", label: "MCV" },
  { canonical_name: "creatinine", label: "Serum Creatinine" },
  { canonical_name: "uric_acid", label: "Uric Acid" },
  { canonical_name: "bilirubin_total", label: "Total Bilirubin" },
  { canonical_name: "alp", label: "Alkaline Phosphatase (ALP)" },
  { canonical_name: "vldl", label: "VLDL Cholesterol" },
  { canonical_name: "free_t3", label: "Free T3" },
  { canonical_name: "free_t4", label: "Free T4" },
];

export const FLAGGED_STATUS_SET: ReadonlySet<BiomarkerStatus> = new Set([
  "CRITICAL",
  "HIGH",
  "LOW",
  "BORDERLINE",
]);

export const ORGAN_PANELS: readonly string[] = [
  "Lipid Profile",
  "Thyroid Panel",
  "Complete Blood Count (CBC)",
  "Liver Function (LFT)",
  "Kidney Function (KFT)",
  "Glycemic & Metabolic",
  "Vitamins & Hormones",
  "Other / Ratios",
];
