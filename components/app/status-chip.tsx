import { Tx } from "@/components/i18n/lang";
import { cn } from "cn";

const TONES = {
  success: "bg-teal-soft text-teal",
  warning: "bg-amber-soft text-amber-ink",
  danger: "bg-terracotta-soft text-terracotta",
  neutral: "bg-muted text-muted-foreground",
  plum: "bg-plum text-cream",
} as const;

export type ChipTone = keyof typeof TONES;

export function StatusChip({
  tone = "neutral",
  children,
  className,
}: {
  tone?: ChipTone;
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs font-semibold whitespace-nowrap",
        TONES[tone],
        className,
      )}
    >
      <Tx>{children}</Tx>
    </span>
  );
}

export const CLINIC_STATUS_TONE: Record<string, ChipTone> = {
  active: "success",
  suspended: "danger",
  offboarded: "neutral",
};

export const SUBSCRIPTION_STATUS_TONE: Record<string, ChipTone> = {
  pilot: "warning",
  trial: "warning",
  active: "success",
  past_due: "danger",
  cancelled: "neutral",
};
