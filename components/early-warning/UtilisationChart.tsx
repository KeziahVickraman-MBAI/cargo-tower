"use client";
/**
 * Hourly utilisation (forecast / capacity) coloured by alert tier, with the
 * three thresholds drawn as reference lines, plus the backlog that builds
 * whenever volume exceeds capacity. Two charts, one y-axis each.
 */
import { Area, AreaChart, Bar, BarChart, CartesianGrid, Cell, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { C, axisProps, gridProps } from "@/lib/chartTheme";
import { fmtDayHour, hourOf } from "@/lib/format";
import type { HourState } from "@/lib/scenarios";
import type { Meta, Tier } from "@/lib/types";
import { ChartTooltip } from "../ChartTooltip";

const TIER_COLOR: Record<Tier, string> = { ok: C.teal, watch: C.amberSoft, warning: C.amber, act: C.claret };

// Sparse ticks (day name at midnight, "12:00" at noon) so labels never collide on a phone.
const tick = (ts: string) => (hourOf(ts) === 0 ? fmtDayHour(ts).slice(0, 3) : hourOf(ts) === 12 ? "12:00" : "");

export default function UtilisationChart({ hours, tiers }: { hours: HourState[]; tiers: Meta["tiers"] }) {
  const data = hours.map((h) => ({ ts: h.ts, util: h.util * 100, backlog: h.backlog, tier: h.tier }));
  return (
    <div className="space-y-2">
      <div className="h-56">
        <ResponsiveContainer width="100%" height="100%">
          <BarChart data={data} margin={{ top: 8, right: 64, bottom: 0, left: 0 }} barCategoryGap={1}>
            <CartesianGrid {...gridProps} />
            <XAxis dataKey="ts" {...axisProps} interval={0} tickFormatter={tick} />
            <YAxis {...axisProps} width={48} unit="%" domain={[0, (max: number) => Math.max(120, Math.ceil(max / 10) * 10)]} />
            <Tooltip
              cursor={{ fill: "#f1f5f9" }}
              content={<ChartTooltip labelFormat={(l) => fmtDayHour(String(l))} format={(v) => `${v.toFixed(0)}%`} />}
            />
            {(["watch", "warning", "act"] as const).map((k) => (
              <ReferenceLine
                key={k}
                y={tiers[k] * 100}
                stroke={k === "act" ? C.claret : C.amber}
                strokeDasharray="4 3"
                label={{ value: `${k[0].toUpperCase() + k.slice(1)} ${tiers[k] * 100}%`, position: "right", fontSize: 10, fill: C.text }}
              />
            ))}
            <Bar dataKey="util" name="Utilisation" radius={[3, 3, 0, 0]} isAnimationActive={false}>
              {data.map((d) => (
                <Cell key={d.ts} fill={TIER_COLOR[d.tier]} />
              ))}
            </Bar>
          </BarChart>
        </ResponsiveContainer>
      </div>
      <div className="h-28">
        <ResponsiveContainer width="100%" height="100%">
          <AreaChart data={data} margin={{ top: 4, right: 64, bottom: 0, left: 0 }}>
            <CartesianGrid {...gridProps} />
            <XAxis dataKey="ts" {...axisProps} interval={0} tickFormatter={tick} />
            <YAxis {...axisProps} width={48} unit="t" allowDecimals={false} />
            <Tooltip content={<ChartTooltip labelFormat={(l) => fmtDayHour(String(l))} format={(v) => `${v.toFixed(1)} t`} />} />
            <Area dataKey="backlog" name="Backlog" type="stepAfter" stroke={C.claret} strokeWidth={2} fill={C.claret} fillOpacity={0.15} isAnimationActive={false} />
          </AreaChart>
        </ResponsiveContainer>
      </div>
      <ul className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted" aria-label="Tier legend">
        {(
          [
            ["ok", "Normal < 85%"],
            ["watch", "Watch ≥ 85%"],
            ["warning", "Warning ≥ 95%"],
            ["act", "Act ≥ 105%"],
          ] as const
        ).map(([t, label]) => (
          <li key={t} className="flex items-center gap-1.5">
            <span className="inline-block h-2.5 w-2.5 rounded-sm" style={{ background: TIER_COLOR[t] }} aria-hidden />
            {label}
          </li>
        ))}
        <li className="flex items-center gap-1.5">
          <span className="inline-block h-0.5 w-4" style={{ background: C.claret }} aria-hidden />
          Backlog (tonnes waiting)
        </li>
      </ul>
    </div>
  );
}
