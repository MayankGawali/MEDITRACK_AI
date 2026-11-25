"use client";

import type { BiomarkerStatus } from "@/lib/types";

interface StatusConfig {
  badge: string;
  dot: string | null;
}

const STATUS_STYLES: Record<BiomarkerStatus, StatusConfig> = {
  CRITICAL: {
    badge: "bg-[#FEF2F2] text-[#C8102E] border-[#F8B4BE] font-semibold",
    dot: "bg-[#C8102E]",
  },
  HIGH: {
    badge: "bg-[#FFF7ED] text-[#C2410C] border-[#FED7AA] font-semibold",
    dot: "bg-[#C2410C]",
  },
  LOW: {
    badge: "bg-[#EFF6FF] text-[#1D4ED8] border-[#BFDBFE] font-semibold",
    dot: "bg-[#1D4ED8]",
  },
  BORDERLINE: {
    badge: "bg-[#FFFBEB] text-[#B45309] border-[#FDE68A] font-semibold",
    dot: "bg-[#B45309]",
  },
  NORMAL: {
    badge: "bg-[#F0FDF4] text-[#15803D] border-[#BBF7D0] font-medium",
    dot: null,
  },
  UNKNOWN: {
    badge: "bg-[#FAFAFA] text-[#475569] border-[#E5E5E5] font-medium",
    dot: null,
  },
};

export function StatusBadge({ status }: { status: BiomarkerStatus }) {
  const config = STATUS_STYLES[status] ?? STATUS_STYLES.UNKNOWN;
  return (
    <span
      className={`status-badge inline-flex items-center gap-1.5 rounded-md border px-2 py-0.5 text-[11px] leading-4 tracking-wide ${config.badge}`}
    >
      {config.dot && (
        <span
          aria-hidden="true"
          className={`status-dot h-1.5 w-1.5 shrink-0 rounded-full ${config.dot}`}
        />
      )}
      <span>{status}</span>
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
