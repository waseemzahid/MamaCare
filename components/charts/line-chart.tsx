"use client";

import { useId, useMemo, useRef, useState } from "react";

// Brand pair, validated (dataviz validate_palette.js, light, surface #ffffff): all checks pass.
export const SERIES_COLORS = ["#1546b0", "#0aa58f"] as const;

export type Series = { key: string; label: string; unit?: string };
export type Point = { x: string; label: string } & Record<string, number | string | null>;

/**
 * Small accessible line chart (no chart library): 2px lines, ringed end dots,
 * recessive hairline grid, crosshair + tooltip listing every series, legend for
 * 2+ series, end-value labels, optional reference lines, and a table view.
 */
export function LineChart({
  title,
  series,
  data,
  references = [],
  height = 220,
  yDomain,
}: {
  title: string;
  series: Series[];
  data: Point[];
  references?: { value: number; label: string }[];
  height?: number;
  yDomain?: [number, number];
}) {
  const id = useId();
  const ref = useRef<SVGSVGElement>(null);
  const [hover, setHover] = useState<number | null>(null);
  const width = 640;
  const pad = { top: 16, right: 64, bottom: 28, left: 40 };
  const innerW = width - pad.left - pad.right;
  const innerH = height - pad.top - pad.bottom;

  const { min, max, ticks } = useMemo(() => {
    const vals = data.flatMap((d) => series.map((s) => d[s.key])).filter((v): v is number => typeof v === "number");
    vals.push(...references.map((r) => r.value));
    let lo = yDomain?.[0] ?? Math.min(...vals);
    let hi = yDomain?.[1] ?? Math.max(...vals);
    if (!Number.isFinite(lo) || !Number.isFinite(hi)) { lo = 0; hi = 1; }
    if (lo === hi) { lo -= 1; hi += 1; }
    const raw = (hi - lo) / 4;
    const mag = 10 ** Math.floor(Math.log10(raw));
    const step = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((s) => s >= raw) ?? raw;
    const tlo = Math.floor(lo / step) * step;
    const thi = Math.ceil(hi / step) * step;
    const t: number[] = [];
    for (let v = tlo; v <= thi + step / 2; v += step) t.push(Number(v.toFixed(6)));
    return { min: tlo, max: thi, ticks: t };
  }, [data, series, references, yDomain]);

  const x = (i: number) => pad.left + (data.length <= 1 ? innerW / 2 : (i / (data.length - 1)) * innerW);
  const y = (v: number) => pad.top + innerH - ((v - min) / (max - min)) * innerH;
  const fmt = (v: number) => (Number.isInteger(v) ? String(v) : v.toFixed(1));

  function onMove(ev: React.PointerEvent<SVGSVGElement>) {
    const rect = ref.current!.getBoundingClientRect();
    const px = ((ev.clientX - rect.left) / rect.width) * width;
    let best = 0;
    for (let i = 1; i < data.length; i++) if (Math.abs(x(i) - px) < Math.abs(x(best) - px)) best = i;
    setHover(best);
  }

  if (data.length === 0) {
    return <p className="rounded-xl bg-cream px-4 py-6 text-center text-sm text-muted-foreground">No readings yet for {title.toLowerCase()}.</p>;
  }

  const last = data.length - 1;
  const tipLeft = hover !== null ? (x(hover) / width) * 100 : 0;

  return (
    <figure className="flex flex-col gap-2">
      <figcaption className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-sm font-semibold text-plum">{title}</span>
        {series.length > 1 && (
          <span className="flex flex-wrap gap-3 text-xs text-ink-soft">
            {series.map((s, i) => (
              <span key={s.key} className="flex items-center gap-1.5">
                <span className="inline-block h-0.5 w-4 rounded-full" style={{ background: SERIES_COLORS[i] }} />
                {s.label}
              </span>
            ))}
          </span>
        )}
      </figcaption>
      <div className="relative">
        <svg
          ref={ref}
          viewBox={`0 0 ${width} ${height}`}
          className="w-full touch-none select-none"
          role="img"
          aria-labelledby={`${id}-t`}
          onPointerMove={onMove}
          onPointerLeave={() => setHover(null)}
          tabIndex={0}
          onKeyDown={(ev) => {
            if (ev.key === "ArrowRight") setHover((h) => Math.min(last, (h ?? -1) + 1));
            if (ev.key === "ArrowLeft") setHover((h) => Math.max(0, (h ?? last + 1) - 1));
          }}
          onBlur={() => setHover(null)}
        >
          <title id={`${id}-t`}>{title}</title>
          {ticks.map((t) => (
            <g key={t}>
              <line x1={pad.left} x2={width - pad.right} y1={y(t)} y2={y(t)} stroke="#e6ecf4" strokeWidth={1} />
              <text x={pad.left - 8} y={y(t) + 4} textAnchor="end" fontSize={11} fill="#55647e">{fmt(t)}</text>
            </g>
          ))}
          {references.map((r) => (
            <g key={r.label}>
              <line x1={pad.left} x2={width - pad.right} y1={y(r.value)} y2={y(r.value)} stroke="#85570f" strokeWidth={1} opacity={0.6} />
              <text x={width - pad.right + 6} y={y(r.value) + 4} fontSize={10} fill="#85570f">{r.label}</text>
            </g>
          ))}
          {data.map((d, i) =>
            data.length <= 8 || i % Math.ceil(data.length / 8) === 0 || i === last ? (
              <text key={d.x + i} x={x(i)} y={height - 8} textAnchor="middle" fontSize={11} fill="#55647e">{d.label}</text>
            ) : null,
          )}
          {hover !== null && <line x1={x(hover)} x2={x(hover)} y1={pad.top} y2={pad.top + innerH} stroke="#55647e" strokeWidth={1} opacity={0.5} />}
          {series.map((s, si) => {
            const pts = data.map((d, i) => (typeof d[s.key] === "number" ? [x(i), y(d[s.key] as number)] : null)).filter(Boolean) as number[][];
            const lastIdx = [...data.keys()].reverse().find((i) => typeof data[i][s.key] === "number");
            return (
              <g key={s.key}>
                {pts.length > 1 && (
                  <polyline points={pts.map((p) => p.join(",")).join(" ")} fill="none" stroke={SERIES_COLORS[si]} strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />
                )}
                {data.map((d, i) =>
                  typeof d[s.key] === "number" && (i === lastIdx || i === hover || pts.length === 1) ? (
                    <circle key={i} cx={x(i)} cy={y(d[s.key] as number)} r={4.5} fill={SERIES_COLORS[si]} stroke="#ffffff" strokeWidth={2} />
                  ) : null,
                )}
                {lastIdx !== undefined && (
                  <text x={x(lastIdx) + 9} y={y(data[lastIdx][s.key] as number) + 4} fontSize={11} fontWeight={600} fill="#0b2a6f">
                    {fmt(data[lastIdx][s.key] as number)}
                  </text>
                )}
              </g>
            );
          })}
        </svg>
        {hover !== null && (
          <div
            className="pointer-events-none absolute top-1 z-10 min-w-32 -translate-x-1/2 rounded-xl bg-white px-3 py-2 text-xs shadow-lg ring-1 ring-border"
            style={{ left: `${Math.min(85, Math.max(15, tipLeft))}%` }}
          >
            <p className="mb-1 text-ink-soft">{data[hover].label}</p>
            {series.map((s, i) => (
              <p key={s.key} className="flex items-center gap-2">
                <span className="inline-block h-0.5 w-3 rounded-full" style={{ background: SERIES_COLORS[i] }} />
                <span className="font-semibold text-plum">{typeof data[hover][s.key] === "number" ? fmt(data[hover][s.key] as number) : "—"}{s.unit ? ` ${s.unit}` : ""}</span>
                <span className="text-ink-soft">{s.label}</span>
              </p>
            ))}
          </div>
        )}
      </div>
      <details className="text-xs text-ink-soft">
        <summary className="cursor-pointer select-none hover:text-plum">Show as table</summary>
        <table className="mt-2 w-full text-left">
          <thead><tr><th className="py-1 font-medium">Date</th>{series.map((s) => <th key={s.key} className="py-1 font-medium">{s.label}{s.unit ? ` (${s.unit})` : ""}</th>)}</tr></thead>
          <tbody>
            {data.map((d, i) => (
              <tr key={d.x + i} className="border-t border-border">
                <td className="py-1">{d.label}</td>
                {series.map((s) => <td key={s.key} className="py-1 text-plum">{typeof d[s.key] === "number" ? fmt(d[s.key] as number) : "—"}</td>)}
              </tr>
            ))}
          </tbody>
        </table>
      </details>
    </figure>
  );
}
