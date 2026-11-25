"use client";

import type { BiomarkerStatus } from "@/lib/types";

interface StatusConfig {
  badge: string;
  dot: string | null;
}

const STATUS_STYLES: Record<BiomarkerStatus, StatusConfig> = {
  CRITICAL: {
    badge: "bg-[#3A0914] text-[#FECDD3] border-[#E11D48]/55 font-semibold",
    dot: "bg-[#FB7185]",
  },
  HIGH: {
    badge: "bg-[#351809] text-[#FED7AA] border-[#EA580C]/45 font-semibold",
    dot: "bg-[#FB923C]",
  },
  LOW: {
    badge: "bg-[#0F1E3A] text-[#BFDBFE] border-[#2563EB]/45 font-semibold",
    dot: "bg-[#60A5FA]",
  },
  BORDERLINE: {
    badge: "bg-[#2F2107] text-[#FEF08A] border-[#CA8A04]/45 font-semibold",
    dot: "bg-[#FACC15]",
  },
  NORMAL: {
    badge: "bg-[#0A291A] text-[#BBF7D0] border-[#16A34A]/45 font-medium",
    dot: null,
  },
  UNKNOWN: {
    badge: "bg-[#1E1216] text-[#C7B6BC] border-[#3C2730] font-medium",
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
