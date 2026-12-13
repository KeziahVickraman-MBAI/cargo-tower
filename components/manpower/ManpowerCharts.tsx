"use client";
/**
 * Charts for page 2. Each chart has a single y-axis; colours follow the app
 * convention (teal = forecast, slate = actual/available, claret = gaps/alerts).
 */
import {
  Area, Bar, BarChart, CartesianGrid, ComposedChart, Legend, Line, LineChart,
  ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis,
} from "recharts";
import { C, axisProps, gridProps, legendText } from "@/lib/chartTheme";
import { fmtDate, fmtDayHour, hourOf } from "@/lib/format";
import type { ShiftPlan, StockPoint } from "@/lib/manpower";
import type { ManpowerData } from "@/lib/types-manpower";
import { ChartTooltip } from "../ChartTooltip";

/** Label only the Day shift (06:00) of each Monday, so ticks never crowd. */
const mondayTick = (ts: string) => (hourOf(ts) === 6 && fmtDate(ts).startsWith("Mon") ? fmtDate(ts).slice(4) : "");

/** Last 2 weeks of actual shift workload, then the 14-day forecast + 80% band. */
export function WorkloadChart({ d }: { d: ManpowerData }) {
  const past = d.history.slice(-42);
  const data = [
    ...past.map((r, i) => ({
      start: r.start,
      shift: r.shift,
      actual: r.workload,
      // Start the forecast line at the last actual so the two lines join up.
      forecast: i === past.length - 1 ? r.workload : undefined,
    })),
    ...d.forecast.map((r) => ({ start: r.start, shift: r.shift, forecast: r.workload, band: [r.lo, r.hi] as [number, number] })),
  ];
  return (
    <div className="h-72">
      <ResponsiveContainer width="100%" height="100%">
        <ComposedChart data={data} margin={{ top: 8, right: 8, bottom: 0, left: 0 }}>
          <CartesianGrid {...gridProps} />
          <XAxis dataKey="start" {...axisProps} interval={0} tickFormatter={mondayTick} />
          <YAxis {...axisProps} width={48} unit="t" />
          <Tooltip content={<ChartTooltip labelFormat={(l) => `${fmtDayHour(String(l))} shift`} format={(v) => `${v.toFixed(0)} t`} />} />
          <Legend wrapperStyle={{ fontSize: 12 }} formatter={legendText} iconType="plainline" />
          <Area dataKey="band" name="80% band" stroke="none" fill={C.tealBand} fillOpacity={0.6} isAnimationActive={false} />
          <Line dataKey="actual" name="Actual" stroke={C.slate} strokeWidth={2} dot={false} isAnimationActive={false} />
          <Line dataKey="forecast" name="Holt-Winters forecast" stroke={C.teal} strokeWidth={2.5} dot={false} isAnimationActive={false} />
        </ComposedChart>
      </ResponsiveContainer>
    </div>
  );
}

export interface ShiftSummary {
  shift: string;
  avgNeeded: number;
  peakNeeded: number;
  available: number;
  shortShifts: number;
}

/** Average and peak staff needed per shift vs staff available after absence. */
export function StaffChart({ rows }: { rows: ShiftSummary[] }) {
  return (
    <div className="h-64">
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={rows} margin={{ top: 8, right: 8, bottom: 0, left: 0 }} barGap={2} barCategoryGap="22%">
          <CartesianGrid {...gridProps} />
          <XAxis dataKey="shift" {...axisProps} />
          <YAxis {...axisProps} width={48} allowDecimals={false} />
          <Tooltip cursor={{ fill: "#f1f5f9" }} content={<ChartTooltip format={(v) => `${v.toFixed(1)} staff`} />} />
          <Legend wrapperStyle={{ fontSize: 12 }} formatter={legendText} />
          <Bar dataKey="avgNeeded" name="Needed (avg)" fill={C.tealBand} radius={[3, 3, 0, 0]} isAnimationActive={false} />
          <Bar dataKey="peakNeeded" name="Needed (peak)" fill={C.teal} radius={[3, 3, 0, 0]} isAnimationActive={false} />
          <Bar dataKey="available" name="Available" fill={C.slate} radius={[3, 3, 0, 0]} isAnimationActive={false} />
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}

/** Projected warehouse fill (% of capacity) against the 85% congestion line. */
export function WarehouseChart({ points, line }: { points: StockPoint[]; line: number }) {
  const data = points.map((p) => ({ day: p.day, util: p.util * 100 }));
  const max = Math.max(100, ...data.map((p) => Math.ceil(p.util / 10) * 10));
  return (
    <div className="h-60">
      <ResponsiveContainer width="100%" height="100%">
        <LineChart data={data} margin={{ top: 8, right: 64, bottom: 0, left: 0 }}>
          <CartesianGrid {...gridProps} />
          <XAxis
            dataKey="day"
            {...axisProps}
            interval={0}
            tickFormatter={(v: string, i: number) => (v === "Now" ? "Now" : i % 3 === 0 ? fmtDate(v).slice(4) : "")}
          />
          <YAxis {...axisProps} width={48} unit="%" domain={[50, max]} />
          <Tooltip content={<ChartTooltip labelFormat={(l) => (l === "Now" ? "Now" : fmtDate(String(l)))} format={(v) => `${v.toFixed(0)}% full`} />} />
          <ReferenceLine
            y={line * 100}
            stroke={C.claret}
            strokeDasharray="4 3"
            label={{ value: `Congestion ${line * 100}%`, position: "right", fontSize: 10, fill: C.text }}
          />
          <Line dataKey="util" name="Warehouse fill" stroke={C.teal} strokeWidth={2.5} dot={{ r: 3, fill: C.teal }} isAnimationActive={false} />
        </LineChart>
      </ResponsiveContainer>
    </div>
  );
}

/** Newest backtest window: actual vs Holt-Winters vs seasonal naive. */
export function BacktestChart({ d }: { d: ManpowerData }) {
  return (
    <div className="h-56">
      <ResponsiveContainer width="100%" height="100%">
        <LineChart data={d.backtest.example} margin={{ top: 8, right: 8, bottom: 0, left: 0 }}>
          <CartesianGrid {...gridProps} />
          <XAxis dataKey="start" {...axisProps} interval={0} tickFormatter={mondayTick} />
          <YAxis {...axisProps} width={48} unit="t" domain={["auto", "auto"]} />
          <Tooltip content={<ChartTooltip labelFormat={(l) => `${fmtDayHour(String(l))} shift`} format={(v) => `${v.toFixed(0)} t`} />} />
          <Legend wrapperStyle={{ fontSize: 12 }} formatter={legendText} iconType="plainline" />
          <Line dataKey="naive" name="Seasonal naive" stroke={C.gray} strokeDasharray="5 4" strokeWidth={1.5} dot={false} isAnimationActive={false} />
          <Line dataKey="actual" name="Actual" stroke={C.slate} strokeWidth={2} dot={false} isAnimationActive={false} />
          <Line dataKey="hw" name="Holt-Winters" stroke={C.teal} strokeWidth={2} dot={false} isAnimationActive={false} />
        </LineChart>
      </ResponsiveContainer>
    </div>
  );
}

export type { ShiftPlan };
