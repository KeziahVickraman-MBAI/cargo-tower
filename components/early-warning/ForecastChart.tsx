"use client";
/**
 * Last 72h of actual volume followed by the 48h forecast (scenario-adjusted),
 * with the 80% band, the seasonal-naive baseline and staffed capacity.
 */
import { Area, CartesianGrid, ComposedChart, Legend, Line, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { C, axisProps, gridProps, legendText } from "@/lib/chartTheme";
import { fmtDayHour, hourOf } from "@/lib/format";
import type { HistoryRow, ForecastRow } from "@/lib/types";
import type { HourState } from "@/lib/scenarios";
import { ChartTooltip } from "../ChartTooltip";

export default function ForecastChart({
  history,
  base,
  hours,
}: {
  history: HistoryRow[];
  base: ForecastRow[];
  hours: HourState[];
}) {
  const past = history.slice(-72);
  const data = [
    ...past.map((r, i) => ({
      ts: r.ts,
      actual: r.actual,
      capacity: r.capacity,
      // Repeat the last actual as the forecast's starting point so the
      // teal line visually continues from the actuals.
      forecast: i === past.length - 1 ? r.actual : undefined,
    })),
    ...hours.map((h, i) => ({
      ts: h.ts,
      forecast: h.volume,
      band: [h.lo, h.hi] as [number, number],
      baseline: base[i].baseline,
      capacity: h.capacity,
    })),
  ];

  return (
    <div className="h-72 sm:h-80">
      <ResponsiveContainer width="100%" height="100%">
        <ComposedChart data={data} margin={{ top: 8, right: 8, bottom: 0, left: 0 }}>
          <CartesianGrid {...gridProps} />
          <XAxis
            dataKey="ts"
            {...axisProps}
            interval={0}
            tickFormatter={(ts: string) => (hourOf(ts) === 0 ? fmtDayHour(ts).slice(0, 3) : "")}
            minTickGap={4}
          />
          <YAxis {...axisProps} width={48} unit="t" />
          <Tooltip
            content={<ChartTooltip labelFormat={(l) => fmtDayHour(String(l))} format={(v) => `${v.toFixed(1)} t`} />}
          />
          <Legend wrapperStyle={{ fontSize: 12 }} formatter={legendText} iconType="plainline" />
          <Area dataKey="band" name="80% band" stroke="none" fill={C.tealBand} fillOpacity={0.6} isAnimationActive={false} />
          <Line dataKey="capacity" name="Capacity" type="stepAfter" stroke={C.slate} strokeDasharray="2 3" strokeWidth={1.5} dot={false} isAnimationActive={false} />
          <Line dataKey="baseline" name="Baseline (t-168)" stroke={C.gray} strokeDasharray="5 4" strokeWidth={1.5} dot={false} isAnimationActive={false} />
          <Line dataKey="actual" name="Actual" stroke={C.slate} strokeWidth={2} dot={false} isAnimationActive={false} />
          <Line dataKey="forecast" name="Forecast" stroke={C.teal} strokeWidth={2.5} dot={false} isAnimationActive={false} />
        </ComposedChart>
      </ResponsiveContainer>
    </div>
  );
}
