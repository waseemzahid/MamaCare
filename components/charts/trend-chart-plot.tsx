"use client";

import { Area, Bar, CartesianGrid, ComposedChart, Line, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import type { ChartSeries, ChartRow } from "./trend-chart";

const AXIS = { fontSize: 11, fill: "#55647e" };

const short = (v: number) => {
  const a = Math.abs(v);
  return a >= 1_000_000 ? `${+(v / 1_000_000).toFixed(1)}M` : a >= 1000 ? `${+(v / 1000).toFixed(1)}k` : String(v);
};

/** The Recharts part, loaded only on screens that show a chart. */
export default function TrendChartPlot({ data, series, format }: { data: ChartRow[]; series: ChartSeries[]; format: (v: number) => string }) {
  const stackTop = [...series].reverse().find((s) => s.stack)?.key;
  return (
    <ResponsiveContainer width="100%" height="100%">
      <ComposedChart data={data} margin={{ top: 8, right: 8, bottom: 0, left: 0 }} barGap={2} accessibilityLayer>
        <defs>
          {series.filter((s) => s.type === "area").map((s) => (
            <linearGradient key={s.key} id={`fill-${s.key}`} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor={s.color} stopOpacity={0.22} />
              <stop offset="100%" stopColor={s.color} stopOpacity={0} />
            </linearGradient>
          ))}
        </defs>
        <CartesianGrid vertical={false} stroke="#e6ecf4" />
        <XAxis dataKey="label" tick={AXIS} tickLine={false} axisLine={{ stroke: "#d3dcea" }} minTickGap={18} tickMargin={8} />
        <YAxis tick={AXIS} tickLine={false} axisLine={false} width={44} tickFormatter={short} allowDecimals={false} />
        <Tooltip
          cursor={{ fill: "#e8eff8", fillOpacity: 0.6, stroke: "#b9c7de" }}
          isAnimationActive={false}
          content={({ active, payload }) => {
            const row = active ? (payload?.[0]?.payload as ChartRow | undefined) : undefined;
            if (!row) return null;
            return (
              <div className="rounded-xl bg-white px-3.5 py-2.5 text-xs shadow-lg ring-1 ring-border">
                <p className="mb-1.5 font-semibold text-plum">{row.full ?? row.label}</p>
                {series.map((s) => (
                  <p key={s.key} className="flex items-center gap-2 py-0.5 text-ink-soft">
                    <span className="size-2.5 rounded-sm" style={{ background: s.color }} />
                    <span className="flex-1 pe-4">{s.label}</span>
                    <span className="font-semibold text-plum tabular-nums">{format(Number(row[s.key] ?? 0))}</span>
                  </p>
                ))}
              </div>
            );
          }}
        />
        {series.map((s) =>
          s.type === "area" ? (
            <Area key={s.key} dataKey={s.key} type="linear" stroke={s.color} strokeWidth={2} fill={`url(#fill-${s.key})`} dot={false} activeDot={{ r: 4.5, stroke: "#fff", strokeWidth: 2 }} animationDuration={450} />
          ) : s.type === "line" ? (
            <Line key={s.key} dataKey={s.key} type="linear" stroke={s.color} strokeWidth={2} strokeDasharray={s.dashed ? "5 4" : undefined} dot={false} activeDot={{ r: 4.5, stroke: "#fff", strokeWidth: 2 }} animationDuration={450} />
          ) : (
            <Bar key={s.key} dataKey={s.key} stackId={s.stack} fill={s.color} maxBarSize={22} stroke={s.stack ? "#fff" : undefined} strokeWidth={s.stack ? 1 : 0}
              radius={!s.stack || s.key === stackTop ? [4, 4, 0, 0] : 0} animationDuration={450} />
          ),
        )}
      </ComposedChart>
    </ResponsiveContainer>
  );
}
