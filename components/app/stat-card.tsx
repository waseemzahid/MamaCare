import { Tx } from "@/components/i18n/lang";
import { cn } from "cn";

export function StatCard({
  label,
  value,
  hint,
  tone = "blush",
  icon,
}: {
  label: string;
  value: React.ReactNode;
  hint?: string;
  tone?: "blush" | "teal" | "amber" | "paper";
  icon?: React.ReactNode;
}) {
  const tones = {
    blush: "bg-blush",
    teal: "bg-teal-soft",
    amber: "bg-amber-soft",
    paper: "bg-paper ring-1 ring-border",
  };
  return (
    <div className={cn("flex flex-col gap-1 rounded-2xl p-5", tones[tone])}>
      <div className="flex items-center justify-between text-sm font-medium text-ink-soft">
        <Tx>{label}</Tx>
        {icon && <span className="text-plum/60">{icon}</span>}
      </div>
      <p className="font-display text-4xl font-semibold text-plum">{value}</p>
      {hint && <p className="text-sm text-ink-soft"><Tx>{hint}</Tx></p>}
    </div>
  );
}
