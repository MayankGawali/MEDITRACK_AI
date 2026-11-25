"use client";

import type { BiomarkerStatus } from "@/lib/types";

const STATUS_STYLES: Record<BiomarkerStatus, string> = {
  CRITICAL: "bg-[#FEF2F2] text-[#DC2626] border-[#FECACA] font-semibold",
  HIGH: "bg-[#FFFBEB] text-[#D97706] border-[#FDE68A] font-semibold",
  LOW: "bg-[#EFF6FF] text-[#2563EB] border-[#BFDBFE] font-semibold",
  BORDERLINE: "bg-[#FFFBEB] text-[#B45309] border-[#FDE68A] font-semibold",
  NORMAL: "bg-[#F0FDF4] text-[#16A34A] border-[#BBF7D0] font-medium",
  UNKNOWN: "bg-[#F9FAFB] text-[#6B7280] border-[#E5E5E5] font-medium",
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
