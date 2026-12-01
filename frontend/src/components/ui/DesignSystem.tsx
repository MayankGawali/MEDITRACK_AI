"use client";

import type { ReactNode } from "react";
import {
  AlertCircle,
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  CheckCircle2,
  HelpCircle,
} from "lucide-react";
import type { BiomarkerStatus } from "@/lib/types";

export const CHART_COLORS = {
  forest: "#244B43",
  teal: "#397F79",
  sage: "#7FA98B",
  dustyBlue: "#5E86A4",
  amber: "#C4842D",
  coral: "#C86D51",
  alert: "#B94A48",
  grid: "#E4E0D3",
  band: "#A8C5AF",
} as const;

export type PastelTone = "mint" | "aqua" | "sand" | "peach" | "blue" | "lavender" | "ivory";

const PASTEL_BG: Record<PastelTone, string> = {
  mint: "bg-[#E2EEE6] border-[#2B3F39]/25",
  aqua: "bg-[#DCEDEA] border-[#2B3F39]/25",
  sand: "bg-[#E9DFC9] border-[#2B3F39]/25",
  peach: "bg-[#F2DFD3] border-[#2B3F39]/25",
  blue: "bg-[#DCE7EF] border-[#2B3F39]/25",
  lavender: "bg-[#E9E5F0] border-[#2B3F39]/25",
  ivory: "bg-[#FFFFFF] border-[#D8D4C5]",
};

export function PastelKpiCard({
  title,
  value,
  subtitle,
  icon,
  tone = "mint",
}: {
  title: string;
  value: string | number;
  subtitle?: string;
  icon: ReactNode;
  tone?: PastelTone;
}) {
  return (
    <div
      className={`rounded-2xl border p-4 transition-transform duration-200 hover:-translate-y-0.5 ${PASTEL_BG[tone]}`}
    >
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs font-medium text-[#4A5D58]">{title}</span>
        <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-white/75 text-[#244B43] border border-[#2B3F39]/15">
          {icon}
        </span>
      </div>
      <p className="mt-2.5 font-mono text-2xl font-bold text-[#1A2E29] tabular-nums">
        {value}
      </p>
      {subtitle && (
        <p className="mt-1 text-[11px] text-[#4A5D58] truncate">{subtitle}</p>
      )}
    </div>
  );
}

export function EditorialHeader({
  title,
  subtitle,
  actions,
}: {
  title: string;
  subtitle?: string;
  actions?: ReactNode;
}) {
  return (
    <div className="flex flex-wrap items-end justify-between gap-4 border-b border-[#D8D4C5] pb-5">
      <div>
        <h1 className="font-editorial text-3xl font-bold tracking-tight text-[#244B43]">
          {title}
        </h1>
        {subtitle && (
          <p className="mt-1.5 max-w-2xl text-sm text-[#4A5D58]">{subtitle}</p>
        )}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2.5">{actions}</div>}
    </div>
  );
}

const STATUS_BADGE_MAP: Record<
  BiomarkerStatus,
  { cls: string; icon: ReactNode }
> = {
  CRITICAL: {
    cls: "bg-[#FBEAEA] text-[#9A2F2E] border-[#B94A48]/40 font-semibold",
    icon: <AlertCircle className="h-3 w-3 shrink-0" />,
  },
  HIGH: {
    cls: "bg-[#F8E7DF] text-[#9E472A] border-[#C86D51]/40 font-semibold",
    icon: <ArrowUp className="h-3 w-3 shrink-0" />,
  },
  LOW: {
    cls: "bg-[#E4EEF5] text-[#2F5B7C] border-[#5E86A4]/40 font-semibold",
    icon: <ArrowDown className="h-3 w-3 shrink-0" />,
  },
  BORDERLINE: {
    cls: "bg-[#F7EEDB] text-[#8F5B14] border-[#C4842D]/40 font-semibold",
    icon: <AlertTriangle className="h-3 w-3 shrink-0" />,
  },
  NORMAL: {
    cls: "bg-[#E2EEE6] text-[#244B43] border-[#397F79]/30 font-medium",
    icon: <CheckCircle2 className="h-3 w-3 shrink-0" />,
  },
  UNKNOWN: {
    cls: "bg-[#EFECE4] text-[#4A5D58] border-[#D8D4C5] font-medium",
    icon: <HelpCircle className="h-3 w-3 shrink-0" />,
  },
};

export function StatusBadge({ status }: { status: BiomarkerStatus }) {
  const cfg = STATUS_BADGE_MAP[status] ?? STATUS_BADGE_MAP.UNKNOWN;
  return (
    <span
      className={`status-badge inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-[11px] leading-4 tracking-wide ${cfg.cls}`}
    >
      {cfg.icon}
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
