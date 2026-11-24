"use client";

import type { BiomarkerStatus } from "@/lib/types";

const STATUS_STYLES: Record<BiomarkerStatus, string> = {
  CRITICAL: "bg-red-600 text-white border-red-700 font-semibold",
  HIGH: "bg-rose-50 text-rose-800 border-rose-300 font-semibold",
  LOW: "bg-sky-50 text-sky-800 border-sky-300 font-semibold",
  BORDERLINE: "bg-amber-50 text-amber-900 border-amber-300 font-semibold",
  NORMAL: "bg-emerald-50 text-emerald-800 border-emerald-300 font-medium",
  UNKNOWN: "bg-slate-100 text-slate-700 border-slate-300 font-medium",
};

export function StatusBadge({ status }: { status: BiomarkerStatus }) {
  const style = STATUS_STYLES[status] ?? STATUS_STYLES.UNKNOWN;
  return (
    <span
      className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs tracking-wide ${style}`}
    >
      {status}
    </span>
  );
}

export function formatNumericValue(value: number): string {
  if (!Number.isFinite(value)) return "—";
  if (Math.abs(value) >= 1000 && Number.isInteger(value)) {
    return value.toLocaleString("en-US");
  }
  const rounded = Number(value.toFixed(2));
  return Number.isInteger(rounded) ? rounded.toString() : rounded.toString();
}

export function formatReferenceRange(
  refMin: number | null,
  refMax: number | null,
  unit?: string
): string {
  const suffix = unit ? ` ${unit}` : "";
  if (refMin !== null && refMax !== null) {
    return `${formatNumericValue(refMin)} – ${formatNumericValue(refMax)}${suffix}`;
  }
  if (refMin !== null) {
    return `≥ ${formatNumericValue(refMin)}${suffix}`;
  }
  if (refMax !== null) {
    return `≤ ${formatNumericValue(refMax)}${suffix}`;
  }
  return "Not specified";
}
