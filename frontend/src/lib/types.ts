export type BiomarkerStatus =
  | "CRITICAL"
  | "HIGH"
  | "LOW"
  | "BORDERLINE"
  | "NORMAL"
  | "UNKNOWN";

export interface Reading {
  id?: number | null;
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
  extraction_confidence?: number;
  is_user_corrected?: boolean;
  original_value?: number | null;
  original_unit?: string | null;
  rule_version?: string;
  status_reason?: string;
}

export interface QualityIssue {
  code: string;
  severity: "warning" | "info" | string;
  message: string;
  canonical_name?: string | null;
  raw_name?: string | null;
}

export interface CalculatedIndex {
  canonical_name: string;
  display_name: string;
  value: number;
  unit: string;
  panel: string;
  loinc_code?: string | null;
  formula: string;
  inputs: Record<string, number>;
  is_calculated: boolean;
  rule_version?: string;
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
  source_type?: string;
  quality_score?: number;
  quality_issues?: QualityIssue[];
  verification_status?: string;
  calculated_indices?: CalculatedIndex[];
  tags?: string[];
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

export interface OverviewResponse {
  total_reports: number;
  total_biomarkers_tracked: number;
  current_critical_count: number;
  current_flagged_count: number;
  days_since_last_report: number | null;
  latest_report: {
    report_id: number;
    report_date: string;
    lab_name: string;
    total_readings: number;
    flagged_count: number;
    critical_count: number;
    quality_score: number;
    verification_status: string;
    critical_alerts: string[];
  } | null;
  recent_changes: ComparisonMarker[];
  upcoming_reminders: Array<{
    id: number;
    canonical_name: string;
    display_name: string;
    due_date: string;
    reason: string;
    suggested_by: string;
    overdue: boolean;
  }>;
  recent_timeline: TimelineItem[];
  disclaimer: string;
}

export interface ComparisonMarker {
  canonical_name: string;
  display_name: string;
  panel: string;
  base_value: number;
  base_unit: string;
  base_status: BiomarkerStatus;
  base_ref_min: number | null;
  base_ref_max: number | null;
  target_value: number;
  target_unit: string;
  target_status: BiomarkerStatus;
  target_ref_min: number | null;
  target_ref_max: number | null;
  abs_delta: number | null;
  pct_delta: number | null;
  direction: string;
  unit_comparable: boolean;
}

export interface ReportComparisonResponse {
  base_report: { report_id: number; report_date: string; lab_name: string };
  target_report: { report_id: number; report_date: string; lab_name: string };
  lab_changed: boolean;
  newly_abnormal: ComparisonMarker[];
  resolved_to_normal: ComparisonMarker[];
  changed_markers: ComparisonMarker[];
  stable_markers: ComparisonMarker[];
  newly_introduced: Array<{
    canonical_name: string;
    display_name: string;
    value: number;
    unit: string;
    status: BiomarkerStatus;
  }>;
  removed_markers: Array<{
    canonical_name: string;
    display_name: string;
    last_value: number;
    unit: string;
    last_status: BiomarkerStatus;
  }>;
  reference_differences: Array<{
    canonical_name: string;
    display_name: string;
    unit: string;
    base_range: [number | null, number | null];
    target_range: [number | null, number | null];
  }>;
  disclaimer: string;
}

export interface PassportSummaryItem {
  canonical_name: string;
  display_name: string;
  panel: string;
  loinc_code: string | null;
  latest_value: number;
  unit: string;
  latest_status: BiomarkerStatus;
  latest_date: string;
  latest_lab: string;
  previous_value: number | null;
  abs_delta: number | null;
  pct_delta: number | null;
  direction: string;
  observation_count: number;
}

export interface PassportDetailResponse {
  metadata: {
    canonical_name: string;
    display_name: string;
    canonical_unit: string;
    panel: string;
    loinc_code: string | null;
    ucum_unit: string;
    aliases: string[];
    description: string;
    specimen: string;
    limitations: string;
    rule_version: string;
    rule_source: string;
  };
  statistics: {
    observation_count: number;
    historical_min: number | null;
    historical_max: number | null;
    first_value: number | null;
    latest_value: number | null;
    abs_change_since_first: number | null;
    pct_change_since_first: number | null;
    direction_since_previous: string;
  };
  history: Array<{
    reading_id: number;
    report_id: number;
    report_date: string;
    lab_name: string;
    raw_name: string;
    value: number;
    unit: string;
    ref_min: number | null;
    ref_max: number | null;
    status: BiomarkerStatus;
    explanation: string | null;
    is_user_corrected: boolean;
    extraction_confidence: number;
  }>;
  disclaimer: string;
}

export interface TimelineItem {
  id: number;
  event_date: string;
  event_type: string;
  title: string;
  notes: string;
  report_id?: number | null;
  canonical_name?: string | null;
}

export interface ReminderItem {
  id: number;
  canonical_name: string;
  display_name: string;
  due_date: string;
  reason: string;
  suggested_by: string;
  completed: boolean;
}

export interface ConsultationSummaryResponse {
  report_id: number;
  report_date: string;
  lab_name: string;
  prior_report_date: string | null;
  critical_alerts: string[];
  clinical_summary: string[];
  flagged_findings: Array<{
    canonical_name: string;
    display_name: string;
    panel: string;
    value: number;
    unit: string;
    ref_min: number | null;
    ref_max: number | null;
    status: BiomarkerStatus;
    previous_value: number | null;
    delta: number | null;
    explanation: string | null;
    doctor_questions: string[];
  }>;
  calculated_indices: Array<{
    canonical_name: string;
    display_name: string;
    value: number;
    unit: string;
    formula: string;
    inputs: Record<string, number>;
  }>;
  uncertainties: QualityIssue[];
  suggested_questions: string[];
  disclaimer: string;
}

export interface MissingBiomarkersResponse {
  report_id: number;
  missing_count: number;
  missing_biomarkers: Array<{
    canonical_name: string;
    display_name: string;
    panel: string;
    last_report_id: number;
    last_report_date: string;
    last_lab_name: string;
    last_value: number;
    unit: string;
    last_status: BiomarkerStatus;
    note: string;
  }>;
}

export interface RelationshipsResponse {
  note: string;
  relationships: Array<{
    title: string;
    biomarker_a: string;
    display_a: string;
    biomarker_b: string;
    display_b: string;
    paired_observations: number;
    pearson_r: number | null;
    points: Array<{
      report_id: number;
      report_date: string;
      lab_name: string;
      a_value: number;
      a_unit: string;
      a_status: BiomarkerStatus;
      b_value: number;
      b_unit: string;
      b_status: BiomarkerStatus;
    }>;
  }>;
}

export interface SearchResponse {
  query: string;
  reports: Array<{
    report_id: number;
    report_date: string;
    lab_name: string;
    reading_count: number;
  }>;
  readings: Array<{
    report_id: number;
    report_date: string;
    lab_name: string;
    canonical_name: string;
    display_name: string;
    value: number;
    unit: string;
    status: BiomarkerStatus;
    panel: string;
  }>;
  timeline: TimelineItem[];
  reminders: Array<{
    id: number;
    display_name: string;
    due_date: string;
    reason: string;
    completed: boolean;
  }>;
}

export interface AssistantResponse {
  answer: string;
  sources: Array<{ report_id: number; report_date: string; lab_name: string }>;
  used_cloud_ai: boolean;
  model_used?: string | null;
  disclaimer: string;
}

export interface PrivacyStatusResponse {
  llm_health: LlmHealthStatus;
  local_storage: {
    reports: number;
    readings: number;
    timeline_events: number;
    reminders: number;
  };
  pii_protections: string[];
  recent_audit_events: Array<{
    id: number;
    event_type: string;
    detail: string;
    created_at: string;
  }>;
}

export interface DataQualityResponse {
  total_reports: number;
  average_quality_score: number;
  unverified_reports: number;
  total_readings: number;
  missing_unit_count: number;
  missing_bounds_count: number;
  unrecognized_count: number;
  user_corrected_count: number;
  low_confidence_readings: Array<{
    report_id: number;
    report_date: string;
    lab_name: string;
    reading_id: number;
    display_name: string;
    value: number;
    unit: string;
    extraction_confidence: number;
    status: BiomarkerStatus;
  }>;
  report_quality_list: Array<{
    report_id: number;
    report_date: string;
    lab_name: string;
    source_type: string;
    quality_score: number;
    verification_status: string;
    issues: QualityIssue[];
    reading_count: number;
  }>;
}

export interface OrganExplorerResponse {
  note: string;
  systems: Array<{
    panel: string;
    tracked_count: number;
    flagged_count: number;
    biomarkers: Array<{
      canonical_name: string;
      display_name: string;
      latest_value: number;
      unit: string;
      ref_min: number | null;
      ref_max: number | null;
      status: BiomarkerStatus;
      latest_date: string;
      lab_name: string;
      loinc_code: string | null;
      observations: number;
    }>;
  }>;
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

export interface DetectedDateCandidate {
  role: string;
  date: string;
  raw_text: string;
}

export interface DuplicateMatch {
  report_id: number;
  report_date: string;
  lab_name: string;
  report_name: string;
  match_reason: string;
}

export interface BatchUploadItemResult {
  index: number;
  filename: string;
  status: "succeeded" | "failed" | "duplicate_skipped";
  duplicate_match: DuplicateMatch | null;
  error: string | null;
  report: (ReportDetail & {
    collection_date?: string | null;
    test_date?: string | null;
    verification_date?: string | null;
    date_source?: string;
    date_confidence?: number;
    requires_date_confirmation?: boolean;
    detected_dates?: DetectedDateCandidate[];
    report_name?: string;
    report_type?: string;
  }) | null;
}

export interface BatchUploadResponse {
  total: number;
  succeeded: number;
  failed: number;
  skipped: number;
  results: BatchUploadItemResult[];
}

export interface ChronologicalReportEntry {
  report_id: number;
  report_name: string;
  report_type: string;
  report_date: string;
  selected_observation_date: string;
  collection_date: string | null;
  test_date: string | null;
  verification_date: string | null;
  date_source: string;
  date_confidence: number;
  requires_date_confirmation: boolean;
  date_inferred: boolean;
  detected_dates: DetectedDateCandidate[];
  lab_name: string;
  reading_count: number;
  flagged_count: number;
  critical_count: number;
  verification_status: string;
  quality_score: number;
  source_type: string;
}

export interface ChronologicalReportsResponse {
  summary: {
    total_reports: number;
    tracked_biomarkers: number;
    multi_point_biomarkers: number;
    earliest_date: string | null;
    latest_date: string | null;
    reports_needing_review: number;
    available_labs: string[];
    available_years: string[];
    available_report_types: string[];
  };
  reports: ChronologicalReportEntry[];
}

export interface MultiComparisonResponse {
  reports: Array<{
    report_id: number;
    report_name: string;
    report_date: string;
    lab_name: string;
  }>;
  rows: Array<{
    canonical_name: string;
    display_name: string;
    panel: string;
    observations: Array<{
      report_id: number;
      report_date: string;
      lab_name: string;
      value: number;
      unit: string;
      ref_min: number | null;
      ref_max: number | null;
      status: BiomarkerStatus;
    } | null>;
    abs_delta: number | null;
    pct_delta: number | null;
    direction: string;
    unit_comparable: boolean;
    ref_range_changed: boolean;
    missing_in_count: number;
  }>;
  disclaimer: string;
}

export interface MultiSeriesResponse {
  series: Array<{
    canonical_name: string;
    display_name: string;
    unit: string;
    panel: string;
    points: Array<{
      report_id: number;
      report_date: string;
      lab_name: string;
      value: number;
      unit: string;
      ref_min: number | null;
      ref_max: number | null;
      status: BiomarkerStatus;
    }>;
  }>;
}
