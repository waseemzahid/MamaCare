"use client";

import { useState } from "react";
import { useT } from "@/components/i18n/lang";
import { formatRs } from "@/lib/billing";
import type { IncomeBar } from "@/lib/reports";

// Validated pair (CVD ΔE ≥ 12, chroma and lightness in band). Orange is below 3:1
// on paper, so the chart always has a legend, a hover readout and a table view.
const SERIES = [
  { key: "billing", label: "Billing", color: "#008571" },
  { key: "dispensary", label: "Dispensary", color: "#e98a3c" },
] as const;

const H = 180; // plot height
const TOP = 8;
const AXIS = 22;

function niceMax(v: number): number {
  if (v <= 0) return 1000;
  const p = 10 ** Math.floor(Math.log10(v));
  const n = v / p;
  return (n <= 1 ? 1 : n <= 2 ? 2 : n <= 5 ? 5 : 10) * p;
}

function short(v: number): string {
  if (v >= 1_000_000) return `${+(v / 1_000_000).toFixed(1)}M`;
  if (v >= 1000) return `${+(v / 1000).toFixed(1)}k`;
  return String(v);
}

/** Stacked income bars (billing + dispensary) with hover readout and a table view. */
export function IncomeChart({ bars, caption, labelEvery = 1 }: { bars: IncomeBar[]; caption: string; labelEvery?: number }) {
  const t = useT();
  const [hover, setHover] = useState<number | null>(null);
  const [table, setTable] = useState(false);
  const max = niceMax(Math.max(...bars.map((b) => b.billing + b.dispensary), 0));
  const slot = 100 / Math.max(bars.length, 1);
  const barW = Math.min(slot * 0.7, 6);
  const y = (v: number) => (v / max) * H;
  const active = hover === null ? null : bars[hover];

  return (
    <figure className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center justify-between gap-3 text-sm">
        <ul className="flex flex-wrap gap-4" aria-label="Legend">
          {SERIES.map((s) => (
            <li key={s.key} className="flex items-center gap-2 text-ink-soft">
              <span className="size-3 rounded-sm" style={{ background: s.color }} aria-hidden />
              {t(s.label)}
            </li>
          ))}
        </ul>
        <button type="button" onClick={() => setTable((t) => !t)} className="text-sm font-medium text-teal underline-offset-2 hover:underline">
          {t(table ? "Show chart" : "Show as table")}
        </button>
      </div>

      {table ? (
        <div className="max-h-80 overflow-auto rounded-xl ring-1 ring-border">
          <table className="w-full text-sm">
            <caption className="sr-only">{caption}</caption>
            <thead className="sticky top-0 bg-blush text-left text-ink-soft">
              <tr><th className="px-3 py-2 text-start font-medium">{t("Period")}</th><th className="px-3 py-2 text-end font-medium">{t("Billing")}</th><th className="px-3 py-2 text-end font-medium">{t("Dispensary")}</th><th className="px-3 py-2 text-end font-medium">{t("Total")}</th></tr>
            </thead>
            <tbody className="divide-y divide-border">
              {bars.map((b) => (
                <tr key={b.key}>
                  <td className="px-3 py-1.5 text-plum">{b.key}</td>
                  <td className="px-3 py-1.5 text-end tabular-nums">{formatRs(b.billing)}</td>
                  <td className="px-3 py-1.5 text-end tabular-nums">{formatRs(b.dispensary)}</td>
                  <td className="px-3 py-1.5 text-end font-semibold tabular-nums text-plum">{formatRs(b.billing + b.dispensary)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <div className="relative" dir="ltr">
          <div className="pointer-events-none absolute top-0 right-0 min-h-10 text-right text-sm" aria-live="polite">
            {active && (
              <div className="rounded-lg bg-plum px-3 py-1.5 text-cream shadow">
                <p className="font-semibold">{active.key} · {formatRs(active.billing + active.dispensary)}</p>
                <p className="text-xs text-cream/80">{t("Billing")} {formatRs(active.billing)} · {t("Dispensary")} {formatRs(active.dispensary)}</p>
              </div>
            )}
          </div>
          <svg viewBox={`0 0 100 ${H + TOP + AXIS}`} preserveAspectRatio="none" className="h-56 w-full overflow-visible" role="img" aria-label={caption}>
            {[0, 0.5, 1].map((f) => (
              <line key={f} x1="0" x2="100" y1={TOP + H - f * H} y2={TOP + H - f * H} stroke="#e7dcd5" strokeWidth="1" vectorEffect="non-scaling-stroke" />
            ))}
            {bars.map((b, i) => {
              const cx = i * slot + slot / 2;
              const hb = y(b.billing);
              const hd = y(b.dispensary);
              const gap = hb > 0 && hd > 0 ? 0.8 : 0;
              return (
                <g key={b.key} opacity={hover === null || hover === i ? 1 : 0.45}>
                  {hb > 0 && <rect x={cx - barW / 2} y={TOP + H - hb} width={barW} height={hb} fill={SERIES[0].color} rx={hd > 0 ? 0 : 0.8} />}
                  {hd > 0 && <rect x={cx - barW / 2} y={TOP + H - hb - hd - gap} width={barW} height={Math.max(hd - 0, 0.5)} fill={SERIES[1].color} rx="0.8" />}
                  <rect
                    x={i * slot} y={0} width={slot} height={H + TOP + AXIS} fill="transparent"
                    onMouseEnter={() => setHover(i)} onMouseLeave={() => setHover(null)} onTouchStart={() => setHover(i)}
                  >
                    <title>{`${b.key}: ${formatRs(b.billing + b.dispensary)}`}</title>
                  </rect>
                </g>
              );
            })}
          </svg>
          <div className="pointer-events-none absolute inset-x-0 bottom-0 flex text-[11px] text-ink-soft">
            {bars.map((b, i) => (
              <span key={b.key} className="overflow-visible text-center whitespace-nowrap" style={{ width: `${slot}%` }}>{i % labelEvery === 0 ? b.label : ""}</span>
            ))}
          </div>
          <span className="pointer-events-none absolute top-0 left-0 text-[11px] text-ink-soft">Rs {short(max)}</span>
        </div>
      )}
      <figcaption className="sr-only">{caption}</figcaption>
    </figure>
  );
}
