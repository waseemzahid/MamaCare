"use client";

import { useState } from "react";
import dynamic from "next/dynamic";
import { cn } from "cn";
import { useT } from "@/components/i18n/lang";
import { formatRs } from "@/lib/billing";

// Checked with the dataviz palette validator (light, white surface): all pass.
export type ChartRow = { label: string; full?: string } & Record<string, string | number | undefined>;
export type ChartSeries = { key: string; label: string; color: string; type?: "bar" | "area" | "line"; stack?: string; dashed?: boolean };

const Plot = dynamic(() => import("./trend-chart-plot"), { ssr: false, loading: () => <div className="skeleton size-full rounded-xl" /> });

/** Interactive chart: hover details, legend that can hide a series, and the same numbers as a table. */
export function TrendChart({ data, series, caption, money = false, className }: {
  data: ChartRow[]; series: ChartSeries[]; caption: string; money?: boolean; className?: string;
}) {
  const t = useT();
  const [table, setTable] = useState(false);
  const [hidden, setHidden] = useState<string[]>([]);
  const format = (v: number) => (money ? formatRs(Math.round(v)) : v.toLocaleString("en-PK"));
  const named = series.map((s) => ({ ...s, label: t(s.label) }));
  const shown = named.filter((s) => !hidden.includes(s.key));
  const empty = data.every((d) => series.every((s) => !Number(d[s.key] ?? 0)));
  const toggle = (key: string) =>
    setHidden((h) => (h.includes(key) ? h.filter((k) => k !== key) : h.length + 1 < series.length ? [...h, key] : h));

  return (
    <figure className="flex flex-col gap-3">
      <div className="flex min-h-7 flex-wrap items-center justify-between gap-x-4 gap-y-2 text-sm">
        <div className="flex flex-wrap gap-x-4 gap-y-1">
          {named.length > 1 && named.map((s) => (
            <button key={s.key} type="button" aria-pressed={!hidden.includes(s.key)} onClick={() => toggle(s.key)}
              className={cn("flex items-center gap-2 rounded-md text-ink-soft transition-opacity hover:text-plum", hidden.includes(s.key) && "line-through opacity-50")}>
              <span aria-hidden className="size-3 rounded-sm" style={{ background: s.color }} />{s.label}
            </button>
          ))}
        </div>
        <button type="button" onClick={() => setTable((v) => !v)} className="font-medium text-teal underline-offset-2 hover:underline">
          {t(table ? "Show chart" : "Show as table")}
        </button>
      </div>
      <div className={cn("relative h-64", className)}>
        {table ? (
          <div className="h-full overflow-auto rounded-xl ring-1 ring-border">
            <table className="w-full text-sm">
              <caption className="sr-only">{caption}</caption>
              <thead className="sticky top-0 bg-blush text-ink-soft">
                <tr>
                  <th className="px-3 py-2 text-start font-medium">{t("Period")}</th>
                  {named.map((s) => <th key={s.key} className="px-3 py-2 text-end font-medium">{s.label}</th>)}
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {data.map((d, i) => (
                  <tr key={i}>
                    <td className="px-3 py-1.5 text-plum">{d.full ?? d.label}</td>
                    {named.map((s) => <td key={s.key} className="px-3 py-1.5 text-end tabular-nums">{format(Number(d[s.key] ?? 0))}</td>)}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : empty ? (
          <p className="flex h-full items-center justify-center rounded-xl bg-cream px-6 text-center text-sm text-ink-soft">{t("Nothing recorded in this period yet.")}</p>
        ) : (
          <div dir="ltr" lang="en" role="img" aria-label={caption} className="h-full"><Plot data={data} series={shown} format={format} /></div>
        )}
      </div>
    </figure>
  );
}
