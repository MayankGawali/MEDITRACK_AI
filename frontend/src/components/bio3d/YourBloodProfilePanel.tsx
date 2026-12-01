"use client";

import { ArrowRight, FileText } from "lucide-react";
import type { PassportSummaryItem, ReportDetail } from "@/lib/types";
import {
  StatusBadge,
  formatNumericValue,
  formatReferenceRange,
} from "../ui/DesignSystem";

interface ProfileRowDef {
  canonical: string;
  label: string;
}

const PROFILE_SECTIONS: Array<{
  title: string;
  tone: string;
  rows: ProfileRowDef[];
}> = [
  {
    title: "Red Blood Cell Profile",
    tone: "bg-[#F2DFD3]/60",
    rows: [
      { canonical: "rbc", label: "RBC Count" },
      { canonical: "hemoglobin", label: "Hemoglobin" },
      { canonical: "pcv", label: "Hematocrit / PCV" },
      { canonical: "mcv", label: "MCV" },
    ],
  },
  {
    title: "White Blood Cell Profile",
    tone: "bg-[#DCEDEA]/60",
    rows: [
      { canonical: "wbc", label: "Total WBC Count (TLC)" },
    ],
  },
  {
    title: "Platelet Profile",
    tone: "bg-[#E9DFC9]/60",
    rows: [{ canonical: "platelets", label: "Platelet Count" }],
  },
  {
    title: "Lipid Profile",
    tone: "bg-[#DCE7EF]/60",
    rows: [
      { canonical: "total_cholesterol", label: "Total Cholesterol" },
      { canonical: "ldl", label: "LDL Cholesterol" },
      { canonical: "hdl", label: "HDL Cholesterol" },
      { canonical: "triglycerides", label: "Triglycerides" },
      { canonical: "vldl", label: "VLDL Cholesterol" },
    ],
  },
  {
    title: "Plasma & Biochemistry",
    tone: "bg-[#E2EEE6]/60",
    rows: [
      { canonical: "albumin", label: "Serum Albumin" },
      { canonical: "total_protein", label: "Total Protein" },
      { canonical: "sodium", label: "Serum Sodium" },
      { canonical: "potassium", label: "Potassium" },
      { canonical: "calcium", label: "Serum Calcium" },
      { canonical: "fasting_glucose", label: "Fasting Glucose" },
      { canonical: "creatinine", label: "Serum Creatinine" },
    ],
  },
];

export function YourBloodProfilePanel({
  activeReport,
  passportItems,
  onOpenPassport,
  onOpenReport,
}: {
  activeReport: ReportDetail | null;
  passportItems: PassportSummaryItem[];
  onOpenPassport: () => void;
  onOpenReport: () => void;
}) {
  const readingByKey = new Map(
    (activeReport?.readings ?? []).map((r) => [r.canonical_name, r])
  );
  const passportByKey = new Map(
    passportItems.map((p) => [p.canonical_name, p])
  );

  return (
    <section className="med-card-outlined rounded-2xl p-6 space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#E4E0D3] pb-4">
        <div>
          <h2 className="font-editorial text-2xl font-bold text-[#244B43]">
            Your Blood Profile
          </h2>
          <p className="mt-1 text-xs text-[#4A5D58]">
            Actual measured laboratory values from your uploaded MediTrack
            reports. Missing markers are explicitly labeled and never fabricated.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          {activeReport && (
            <button
              type="button"
              onClick={onOpenReport}
              className="inline-flex items-center gap-1.5 rounded-full border border-[#D8D4C5] bg-white px-3.5 py-1.5 text-xs font-medium text-[#244B43] hover:bg-[#F3F0E5]"
            >
              <FileText className="h-3.5 w-3.5" />
              <span>View Full Report</span>
            </button>
          )}
          <button
            type="button"
            onClick={onOpenPassport}
            className="inline-flex items-center gap-1.5 rounded-full bg-[#244B43] px-4 py-1.5 text-xs font-semibold text-white hover:bg-[#1A3832]"
          >
            <span>Open Biomarker Passport</span>
            <ArrowRight className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
        {PROFILE_SECTIONS.map((sec) => (
          <div
            key={sec.title}
            className="overflow-hidden rounded-2xl border border-[#D8D4C5] bg-white"
          >
            <div className={`border-b border-[#E4E0D3] px-4 py-2.5 text-xs font-bold text-[#244B43] ${sec.tone}`}>
              {sec.title}
            </div>
            <div className="divide-y divide-[#E4E0D3] p-3 text-xs">
              {sec.rows.map((row) => {
                const live = readingByKey.get(row.canonical);
                const hist = passportByKey.get(row.canonical);
                return (
                  <div key={row.canonical} className="py-2 first:pt-0 last:pb-0">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold text-[#1A2E29]">
                        {row.label}
                      </span>
                      {live ? (
                        <StatusBadge status={live.status} />
                      ) : hist ? (
                        <StatusBadge status={hist.latest_status} />
                      ) : (
                        <span className="text-[11px] text-[#6E7F7A]">
                          Not available
                        </span>
                      )}
                    </div>
                    {live && activeReport ? (
                      <div className="mt-1 flex items-center justify-between text-[11px] text-[#4A5D58]">
                        <span className="font-mono font-bold text-[#244B43] tabular-nums">
                          {formatNumericValue(live.value)} {live.unit}
                        </span>
                        <span className="font-mono text-[#6E7F7A] tabular-nums">
                          Ref: {formatReferenceRange(live.ref_min, live.ref_max)} ·{" "}
                          {activeReport.report_date}
                        </span>
                      </div>
                    ) : hist ? (
                      <div className="mt-1 flex items-center justify-between text-[11px] text-[#4A5D58]">
                        <span className="font-mono font-bold text-[#244B43] tabular-nums">
                          {formatNumericValue(hist.latest_value)} {hist.unit}
                        </span>
                        <span className="font-mono text-[#6E7F7A] tabular-nums">
                          {hist.latest_lab} · {hist.latest_date}
                        </span>
                      </div>
                    ) : (
                      <p className="mt-0.5 text-[11px] italic text-[#6E7F7A]">
                        Not available in uploaded reports.
                      </p>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        ))}
      </div>
    </section>
  );
}
