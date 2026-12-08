import { Minus, TrendingDown, TrendingUp } from "lucide-react";
import { Tx } from "@/components/i18n/lang";
import { cn } from "cn";

const TONES = {
  blush: { bar: "bg-terracotta", icon: "bg-terracotta-soft text-terracotta" },
  teal: { bar: "bg-teal", icon: "bg-teal-soft text-teal" },
  amber: { bar: "bg-[#d97a1f]", icon: "bg-amber-soft text-amber-ink" },
  paper: { bar: "bg-border", icon: "bg-blush text-ink-soft" },
};

/** Percentage change against the period before. null = nothing to compare with. */
export type Change = { pct: number | null; goodWhen?: "up" | "down"; versus: string };

export function StatCard({
  label,
  value,
  hint,
  tone = "blush",
  icon,
  change,
  spark,
}: {
  label: string;
  value: React.ReactNode;
  hint?: string;
  tone?: keyof typeof TONES;
  icon?: React.ReactNode;
  change?: Change;
  spark?: number[];
}) {
  return (
    <div className="surface relative flex min-h-[8.25rem] min-w-0 flex-col gap-1 overflow-hidden p-5">
      <span aria-hidden className={cn("absolute inset-x-5 top-0 h-[3px] rounded-b-full", TONES[tone].bar)} />
      <div className="flex min-h-9 items-center justify-between gap-2 text-sm font-medium text-ink-soft">
        <Tx>{label}</Tx>
        {icon && <span className={cn("flex size-9 shrink-0 items-center justify-center rounded-xl", TONES[tone].icon)}>{icon}</span>}
      </div>
      <div className="flex items-end justify-between gap-3">
        <p className="font-display text-[1.6rem] leading-tight font-bold whitespace-nowrap text-plum tabular-nums">{value}</p>
        {spark && spark.some(Boolean) && <Sparkline values={spark} />}
      </div>
      {change && <ChangeLine {...change} />}
      {hint && <p className="text-sm text-ink-soft"><Tx>{hint}</Tx></p>}
    </div>
  );
}

function ChangeLine({ pct, goodWhen = "up", versus }: Change) {
  const flat = pct === null || Math.round(pct) === 0;
  const good = !flat && (pct! > 0) === (goodWhen === "up");
  const Icon = flat ? Minus : pct! > 0 ? TrendingUp : TrendingDown;
  return (
    <p className="flex flex-wrap items-center gap-x-1.5 text-sm text-ink-soft">
      {pct !== null && <span className={cn("inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-bold tabular-nums", flat ? "bg-blush text-ink-soft" : good ? "bg-teal-soft text-teal" : "bg-danger-soft text-danger")}>
        <Icon className="size-3.5" aria-hidden />
        <span dir="ltr">{`${pct > 0 ? "+" : ""}${Math.round(pct)}%`}</span>
      </span>}
      <span className="text-xs"><Tx>{pct === null ? "Nothing to compare with yet" : versus}</Tx></span>
    </p>
  );
}

/** Shape of the period, no scale: the number beside it is the value. */
function Sparkline({ values }: { values: number[] }) {
  const max = Math.max(...values);
  const step = 92 / Math.max(values.length - 1, 1);
  const pts = values.map((v, i) => `${(4 + i * step).toFixed(1)},${(30 - (v / (max || 1)) * 26).toFixed(1)}`);
  return (
    <svg aria-hidden viewBox="0 0 100 34" className="h-9 w-20 min-w-0 shrink">
      <polyline points={pts.join(" ")} fill="none" stroke="#1546b0" strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" />
    </svg>
  );
}
