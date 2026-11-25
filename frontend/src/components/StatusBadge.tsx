"use client";

import type { BiomarkerStatus } from "@/lib/types";

const STATUS_STYLES: Record<BiomarkerStatus, string> = {
  CRITICAL:
    "bg-[#450A0A]/85 text-[#FCA5A5] border-[#991B1B] font-semibold print:bg-[#FEF2F2] print:text-[#DC2626] print:border-[#FECACA]",
  HIGH:
    "bg-[#451A03]/80 text-[#FCD34D] border-[#92400E] font-semibold print:bg-[#FFFBEB] print:text-[#D97706] print:border-[#FDE68A]",
  LOW:
    "bg-[#172554]/80 text-[#93C5FD] border-[#1E40AF] font-semibold print:bg-[#EFF6FF] print:text-[#2563EB] print:border-[#BFDBFE]",
  BORDERLINE:
    "bg-[#422006]/80 text-[#FDE68A] border-[#854D0E] font-semibold print:bg-[#FFFBEB] print:text-[#B45309] print:border-[#FDE68A]",
  NORMAL:
    "bg-[#052E16]/80 text-[#86EFAC] border-[#166534] font-medium print:bg-[#F0FDF4] print:text-[#16A34A] print:border-[#BBF7D0]",
  UNKNOWN:
    "bg-white/5 text-[#D4D4D8] border-white/15 font-medium print:bg-[#F9FAFB] print:text-[#6B7280] print:border-[#E5E5E5]",
};

export function StatusBadge({ status }: { status: BiomarkerStatus }) {
  const style = STATUS_STYLES[status] ?? STATUS_STYLES.UNKNOWN;
  return (
    <span
      className={`inline-flex items-center rounded-md border px-2 py-0.5 text-[11px] leading-4 tracking-wide ${style}`}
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
