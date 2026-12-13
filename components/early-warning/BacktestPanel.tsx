"use client";
/**
 * Rolling-origin backtest results: error by forecast horizon for the model vs
 * the baseline, headline metrics, band coverage and feature importance.
 */
import { Bar, BarChart, CartesianGrid, Legend, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { C, axisProps, gridProps, legendText } from "@/lib/chartTheme";
import type { Backtest } from "@/lib/types";
import { ChartTooltip } from "../ChartTooltip";

export const FEATURE_LABELS: Record<string, string> = {
  lag_1: "Volume t-1",
  lag_24: "Volume t-24",
  lag_168: "Volume t-168",
  roll_mean_24: "24h rolling mean",
  roll_mean_168: "7-day rolling mean",
  hour: "Hour of day",
  dow: "Day of week",
  sched_t: "Flights landing now",
  sched_t1: "Flights landed t-1",
  sched_t2: "Flights landed t-2",
  sched_t3: "Flights landed t-3",
  weather_t: "Weather flag",
  weather_6h: "Weather last 6h",
  peak_days: "Days into peak",
};

export function HorizonChart({ bt }: { bt: Backtest }) {
  return (
    <div className="h-56">
      <ResponsiveContainer width="100%" height="100%">
        <LineChart data={bt.by_horizon} margin={{ top: 8, right: 8, bottom: 12, left: 0 }}>
          <CartesianGrid {...gridProps} />
          <XAxis dataKey="h" {...axisProps} ticks={[1, 12, 24, 36, 48]} label={{ value: "Hours ahead", position: "insideBottom", offset: -6, fontSize: 11, fill: C.text }} />
          <YAxis {...axisProps} width={48} unit="t" />
          <Tooltip content={<ChartTooltip labelFormat={(l) => `${l}h ahead`} format={(v) => `${v.toFixed(2)} t`} />} />
          <Legend verticalAlign="top" wrapperStyle={{ fontSize: 12 }} formatter={legendText} iconType="plainline" />
          <Line dataKey="baseline_mae" name="Baseline MAE" stroke={C.gray} strokeDasharray="5 4" strokeWidth={2} dot={false} isAnimationActive={false} />
          <Line dataKey="model_mae" name="Gradient boosting MAE" stroke={C.teal} strokeWidth={2} dot={false} isAnimationActive={false} />
        </LineChart>
      </ResponsiveContainer>
    </div>
  );
}

export function MetricsTable({ bt }: { bt: Backtest }) {
  const m = bt.metrics;
  const rows = [
    { name: "Gradient boosting", s: m.model },
    { name: "Seasonal naive (t-168)", s: m.baseline },
  ];
  return (
    <table className="w-full text-sm">
      <thead>
        <tr className="border-b border-line text-left text-xs text-muted">
          <th className="py-1.5 font-medium">Model</th>
          <th className="py-1.5 text-right font-medium">MAE (t/h)</th>
          <th className="py-1.5 text-right font-medium">MAPE</th>
          <th className="py-1.5 text-right font-medium">WAPE</th>
        </tr>
      </thead>
      <tbody className="tabular-nums">
        {rows.map((r) => (
          <tr key={r.name} className="border-b border-line last:border-0">
            <td className="py-1.5">{r.name}</td>
            <td className="py-1.5 text-right">{r.s.mae.toFixed(2)}</td>
            <td className="py-1.5 text-right">{r.s.mape.toFixed(1)}%</td>
            <td className="py-1.5 text-right">{r.s.wape.toFixed(1)}%</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

export function ImportanceChart({ items }: { items: { feature: string; importance: number }[] }) {
  const data = items.slice(0, 6).map((d) => ({ name: FEATURE_LABELS[d.feature] ?? d.feature, value: Math.max(0, d.importance) }));
  return (
    <div className="h-52">
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={data} layout="vertical" margin={{ top: 0, right: 16, bottom: 0, left: 8 }} barCategoryGap={4}>
          <CartesianGrid {...gridProps} horizontal={false} vertical />
          <XAxis type="number" {...axisProps} tickFormatter={(v: number) => `${v.toFixed(1)} t`} />
          <YAxis type="category" dataKey="name" {...axisProps} width={128} />
          <Tooltip cursor={{ fill: "#f1f5f9" }} content={<ChartTooltip format={(v) => `+${v.toFixed(2)} t MAE`} />} />
          <Bar dataKey="value" name="MAE increase when shuffled" fill={C.teal} radius={[0, 3, 3, 0]} isAnimationActive={false} />
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}
