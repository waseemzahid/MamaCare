import { T } from "@/components/i18n/lang";

export type CategoryRow = { id?: string; label: string; value: number; display: string; detail?: string };

/** Ranked list with one bar per category. Every value is written out, so no hover is needed. */
export function CategoryBars({ rows, empty }: { rows: CategoryRow[]; empty: string }) {
  const sorted = rows.filter((r) => r.value > 0).sort((a, b) => b.value - a.value);
  const max = sorted[0]?.value ?? 1;
  const total = sorted.reduce((s, r) => s + r.value, 0);
  if (!sorted.length) return <p className="rounded-xl bg-cream px-4 py-8 text-center text-sm text-ink-soft"><T>{empty}</T></p>;
  return (
    <ul className="flex flex-col gap-4">
      {sorted.map((r) => (
        <li key={r.id ?? r.label} className="flex flex-col gap-1.5">
          <div className="flex items-baseline justify-between gap-3 text-sm">
            <span className="min-w-0 truncate font-medium text-plum"><T>{r.label}</T></span>
            <span className="shrink-0 font-semibold text-plum tabular-nums">{r.display} <span className="ms-1 text-xs font-normal text-ink-soft" dir="ltr">{Math.round((r.value / total) * 100)}%</span></span>
          </div>
          {r.detail && <p className="-mt-1 text-xs text-ink-soft">{r.detail}</p>}
          <span aria-hidden className="h-2 rounded-full bg-blush"><span className="block h-full rounded-full bg-primary" style={{ width: `${Math.max(2, (r.value / max) * 100)}%` }} /></span>
        </li>
      ))}
    </ul>
  );
}
