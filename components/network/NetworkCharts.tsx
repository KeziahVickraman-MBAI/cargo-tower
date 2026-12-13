"use client";
/**
 * Charts for the network benchmark page. Colour carries one meaning only:
 * teal = best station (the benchmark), claret = largest gap / under-performer,
 * grey = everyone else. Station codes are always written next to the marks,
 * so identity never depends on colour.
 */
import {
  Bar, BarChart, CartesianGrid, Cell, LabelList, Line, LineChart, ReferenceLine,
  ResponsiveContainer, Scatter, ScatterChart, Tooltip, XAxis, YAxis, ZAxis,
} from "recharts";
import { C, axisProps, gridProps } from "@/lib/chartTheme";
import { METRICS } from "@/lib/network";
import type { MonthlyRow, NetworkMetric, Station } from "@/lib/types-network";
import { ChartTooltip } from "../ChartTooltip";

const colourFor = (code: string, best: string, worst: string) => (code === best ? C.teal : code === worst ? C.claret : C.gray);

/** Ranked horizontal bars for the selected metric, labelled with value and gap to best. */
export function RankedBars({ ranked, metric }: { ranked: Station[]; metric: NetworkMetric }) {
  const m = METRICS[metric];
  const best = ranked[0].code;
  const worst = ranked[ranked.length - 1].code;
  const data = ranked.map((s) => ({
    code: s.code,
    value: s[metric],
    label: s.code === best ? `${m.fmt(s[metric])} · best` : `${m.fmt(s[metric])} · ${s.gap[metric].pct.toFixed(0)}% gap`,
  }));
  // Dwell and SLA bars start at a sensible floor so differences are visible;
  // throughput starts at zero (it's a ratio scale).
  const domain: [number, number] =
    metric === "sla_pct" ? [80, 100] : [0, Math.ceil(Math.max(...data.map((d) => d.value)) * 1.35)];
  return (
    <div className="h-80">
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={data} layout="vertical" margin={{ top: 0, right: 8, bottom: 0, left: 0 }} barCategoryGap={6}>
          <CartesianGrid {...gridProps} horizontal={false} vertical />
          <XAxis type="number" {...axisProps} domain={domain} allowDataOverflow />
          <YAxis type="category" dataKey="code" {...axisProps} width={40} />
          <Tooltip cursor={{ fill: "#f1f5f9" }} content={<ChartTooltip format={(v) => m.fmt(v)} />} />
          <Bar dataKey="value" name={m.label} radius={[0, 4, 4, 0]} isAnimationActive={false}>
            {data.map((d) => (
              <Cell key={d.code} fill={colourFor(d.code, best, worst)} />
            ))}
            <LabelList dataKey="label" position="right" fontSize={11} fill={C.text} />
          </Bar>
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}

const monthLabel = (ts: string) =>
  ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"][Number(ts.slice(5, 7)) - 1];

/** Monthly trend: best and worst station emphasised, others as thin grey context lines. */
export function TrendChart({
  monthly,
  metric,
  best,
  worst,
  codes,
}: {
  monthly: MonthlyRow[];
  metric: NetworkMetric;
  best: string;
  worst: string;
  codes: string[];
}) {
  const m = METRICS[metric];
  // Pivot long rows (station, month) into one row per month with a key per station.
  const months = [...new Set(monthly.map((r) => r.month))];
  const data = months.map((mo) => {
    const row: Record<string, number | string> = { month: mo };
    monthly.filter((r) => r.month === mo).forEach((r) => (row[r.station] = r[metric]));
    return row;
  });
  // Draw context lines first so best/worst sit on top.
  const order = [...codes.filter((c) => c !== best && c !== worst), worst, best];
  return (
    <div className="h-64">
      <ResponsiveContainer width="100%" height="100%">
        <LineChart data={data} margin={{ top: 8, right: 40, bottom: 0, left: 0 }}>
          <CartesianGrid {...gridProps} />
          <XAxis dataKey="month" {...axisProps} tickFormatter={monthLabel} interval={1} />
          <YAxis {...axisProps} width={48} domain={["auto", "auto"]} tickFormatter={(v: number) => m.fmt(v)} />
          <Tooltip content={<ChartTooltip labelFormat={(l) => monthLabel(String(l))} format={(v) => m.fmt(v)} />} />
          {order.map((code) => {
            const emph = code === best || code === worst;
            return (
              <Line
                key={code}
                dataKey={code}
                name={code}
                stroke={colourFor(code, best, worst)}
                strokeWidth={emph ? 2.5 : 1}
                strokeOpacity={emph ? 1 : 0.6}
                dot={false}
                isAnimationActive={false}
                // Direct label at the line's last point for the two emphasised stations.
                label={emph ? (p: { index?: number; x?: number | string; y?: number | string }) =>
                  p.index === data.length - 1 ? (
                    <text key={code} x={Number(p.x ?? 0) + 6} y={Number(p.y ?? 0) + 4} fontSize={11} fill={C.text}>{code}</text>
                  ) : <g key={`${code}-${p.index}`} />
                : undefined}
              />
            );
          })}
        </LineChart>
      </ResponsiveContainer>
    </div>
  );
}

/**
 * Actual productivity vs what the station's mix predicts (OLS).
 * Points above the diagonal beat their mix; below it, they under-perform.
 */
export function MixScatter({ stations, under }: { stations: Station[]; under: string }) {
  const best = [...stations].sort((a, b) => b.residual_pct - a.residual_pct)[0].code;
  const data = stations.map((s) => ({ x: s.expected_productivity, y: s.productivity, code: s.code, resid: s.residual_pct }));
  const lo = Math.floor(Math.min(...data.flatMap((d) => [d.x, d.y])) * 10) / 10 - 0.1;
  const hi = Math.ceil(Math.max(...data.flatMap((d) => [d.x, d.y])) * 10) / 10 + 0.1;
  return (
    <div className="h-72">
      <ResponsiveContainer width="100%" height="100%">
        <ScatterChart margin={{ top: 8, right: 16, bottom: 16, left: 0 }}>
          <CartesianGrid {...gridProps} vertical />
          <XAxis type="number" dataKey="x" name="Expected from mix" domain={[lo, hi]} {...axisProps} tickFormatter={(v: number) => v.toFixed(1)}
            label={{ value: "Expected t/staff-hr (from mix)", position: "insideBottom", offset: -10, fontSize: 11, fill: C.text }} />
          <YAxis type="number" dataKey="y" name="Actual" domain={[lo, hi]} {...axisProps} width={48} tickFormatter={(v: number) => v.toFixed(1)} />
          <ZAxis range={[90, 90]} />
          <ReferenceLine segment={[{ x: lo, y: lo }, { x: hi, y: hi }]} stroke={C.gray} strokeDasharray="4 4" />
          <Tooltip
            cursor={{ strokeDasharray: "3 3" }}
            content={({ active, payload }) => {
              const p = payload?.[0]?.payload as (typeof data)[number] | undefined;
              if (!active || !p) return null;
              return (
                <div className="rounded-lg border border-line bg-surface px-3 py-2 text-xs shadow-md">
                  <div className="font-semibold">{p.code}</div>
                  <div className="text-muted">Actual {p.y.toFixed(2)} · expected {p.x.toFixed(2)} t/staff-hr</div>
                  <div className="text-ink">{p.resid >= 0 ? "+" : ""}{p.resid.toFixed(1)}% vs mix</div>
                </div>
              );
            }}
          />
          <Scatter data={data} isAnimationActive={false} stroke="#fff" strokeWidth={2}>
            {data.map((d) => (
              <Cell key={d.code} fill={colourFor(d.code, best, under)} />
            ))}
            <LabelList dataKey="code" position="top" fontSize={11} fill={C.text} />
          </Scatter>
        </ScatterChart>
      </ResponsiveContainer>
    </div>
  );
}
