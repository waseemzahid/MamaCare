import { AlertTriangle, Info, ShieldAlert } from "lucide-react";
import { T } from "@/components/i18n/lang";
import { StatusChip } from "@/components/app/status-chip";
import type { Flag, ThalCheck } from "@/lib/risk";

/** Compact chips for lists. High flags first; the rest summarised as "+n". */
export function FlagChips({ flags, max = 3 }: { flags: Flag[]; max?: number }) {
  if (!flags.length) return <span className="text-sm text-muted-foreground">—</span>;
  const shown = flags.slice(0, max);
  return (
    <span className="flex flex-wrap gap-1.5">
      {shown.map((f) => (
        <StatusChip key={f.key} tone={f.level === "high" ? "danger" : "warning"}>{f.label}</StatusChip>
      ))}
      {flags.length > max && <StatusChip tone="neutral">{`+${flags.length - max}`}</StatusChip>}
    </span>
  );
}

/** Full list with details, for the pregnancy record. */
export function FlagList({ flags }: { flags: Flag[] }) {
  if (!flags.length) return <p className="text-sm text-muted-foreground"><T>No risk flags from the records so far.</T></p>;
  return (
    <ul className="flex flex-col gap-2">
      {flags.map((f) => (
        <li key={f.key} className={`flex items-start gap-3 rounded-xl px-3.5 py-2.5 ring-1 ${f.level === "high" ? "bg-danger-soft/60 ring-danger/20" : "bg-amber-soft/60 ring-amber-ink/15"}`}>
          {f.level === "high"
            ? <ShieldAlert className="mt-0.5 size-4 shrink-0 text-danger" aria-hidden />
            : <AlertTriangle className="mt-0.5 size-4 shrink-0 text-amber-ink" aria-hidden />}
          <div className="min-w-0">
            <p className={`text-sm font-semibold ${f.level === "high" ? "text-danger" : "text-amber-ink"}`}><T>{f.label}</T></p>
            {f.detail && <p className="text-sm text-ink-soft"><T>{f.detail}</T></p>}
          </div>
          <span className="ms-auto shrink-0 text-xs font-medium text-ink-soft"><T>{f.level === "high" ? "High" : "Watch"}</T></span>
        </li>
      ))}
    </ul>
  );
}

/** Banner for a thalassemia couple result (patient, family and pregnancy pages). */
export function ThalassemiaBanner({ check }: { check: ThalCheck }) {
  if (!check) return null;
  const high = check.level === "high";
  return (
    <div role={high ? "alert" : "status"} className={`flex items-start gap-3 rounded-2xl px-5 py-4 ring-1 ${high ? "bg-danger-soft text-danger ring-danger/25" : "bg-amber-soft text-amber-ink ring-amber-ink/20"}`}>
      {high ? <ShieldAlert className="mt-0.5 size-5 shrink-0" aria-hidden /> : <Info className="mt-0.5 size-5 shrink-0" aria-hidden />}
      <div>
        <p className="font-semibold"><T>{check.label}</T></p>
        <p className="text-sm opacity-90"><T>{check.detail}</T></p>
      </div>
    </div>
  );
}
