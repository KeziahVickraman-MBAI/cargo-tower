"use client";
/**
 * Charts for the flow-optimisation page. Convention: grey = before (current
 * practice), teal = after (heuristic), claret = alert threshold.
 */
import { Bar, BarChart, CartesianGrid, Legend, Line, LineChart, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { C, axisProps, gridProps, legendText } from "@/lib/chartTheme";
import type { DockHour, Packing, Slotting } from "@/lib/types-flow";
import { ChartTooltip } from "../ChartTooltip";

const hh = (h: number) => `${String(h).padStart(2, "0")}:00`;

/** Urgent shipments (< 6h to flight) by zone, before vs after. */
export function UrgentByZoneChart({ s }: { s: Slotting }) {
  const urgentBucket = s.matrix[0].bucket; // first bucket is the urgent one ("< 6h")
  const data = s.zones.map((z) => {
    const cell = s.matrix.find((m) => m.zone === z.zone && m.bucket === urgentBucket)!;
    return { zone: `Zone ${z.zone} (${z.dist_min}-${z.dist_max} m)`, before: cell.before, after: cell.after };
  });
  return (
    <div className="h-56">
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={data} margin={{ top: 8, right: 8, bottom: 0, left: 0 }} barGap={2}>
          <CartesianGrid {...gridProps} />
          <XAxis dataKey="zone" {...axisProps} interval={0} tick={{ fill: C.text, fontSize: 10 }} />
          <YAxis {...axisProps} width={48} allowDecimals={false} />
          <Tooltip cursor={{ fill: "#f1f5f9" }} content={<ChartTooltip format={(v) => `${v} shipments`} />} />
          <Legend verticalAlign="top" wrapperStyle={{ fontSize: 12 }} formatter={legendText} />
          <Bar dataKey="before" name="Before: put-away order" fill={C.gray} radius={[3, 3, 0, 0]} isAnimationActive={false} />
          <Bar dataKey="after" name="After: by next flight" fill={C.teal} radius={[3, 3, 0, 0]} isAnimationActive={false} />
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}

/** Volume fill of each ULD, before vs after. */
export function UldFillChart({ p }: { p: Packing }) {
  const n = Math.max(p.before.ulds, p.after.ulds);
  const data = Array.from({ length: n }, (_, k) => ({
    n: k + 1,
    before: p.before.per_uld[k]?.vol_pct,
    after: p.after.per_uld[k]?.vol_pct,
  }));
  return (
    <div className="h-56">
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={data} margin={{ top: 8, right: 8, bottom: 12, left: 0 }} barGap={1}>
          <CartesianGrid {...gridProps} />
          <XAxis dataKey="n" {...axisProps} label={{ value: "ULD number (in build order)", position: "insideBottom", offset: -6, fontSize: 11, fill: C.text }} />
          <YAxis {...axisProps} width={48} unit="%" domain={[0, 100]} />
          <Tooltip cursor={{ fill: "#f1f5f9" }} content={<ChartTooltip labelFormat={(l) => `ULD ${l}`} format={(v) => `${v.toFixed(0)}% full`} />} />
          <Legend verticalAlign="top" wrapperStyle={{ fontSize: 12 }} formatter={legendText} />
          <Bar dataKey="before" name="Before: arrival order" fill={C.gray} radius={[2, 2, 0, 0]} isAnimationActive={false} />
          <Bar dataKey="after" name="After: largest first" fill={C.teal} radius={[2, 2, 0, 0]} isAnimationActive={false} />
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}

/** Simulated P90 truck wait by hour, before vs after, with the 30-min alert line. */
export function DockWaitChart({ hours, alertMin }: { hours: DockHour[]; alertMin: number }) {
  const data = hours.map((h) => ({ hour: hh(h.hour), before: h.p90_before, after: h.p90_after }));
  return (
    <div className="h-60">
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={data} margin={{ top: 8, right: 8, bottom: 0, left: 0 }} barGap={1}>
          <CartesianGrid {...gridProps} />
          <XAxis dataKey="hour" {...axisProps} interval={1} />
          <YAxis {...axisProps} width={48} unit="m" />
          <Tooltip cursor={{ fill: "#f1f5f9" }} content={<ChartTooltip format={(v) => `${v.toFixed(0)} min`} />} />
          <Legend verticalAlign="top" wrapperStyle={{ fontSize: 12 }} formatter={legendText} />
          <ReferenceLine y={alertMin} stroke={C.claret} strokeDasharray="4 3" label={{ value: `Alert ${alertMin} min`, position: "insideTopRight", fontSize: 10, fill: C.claret }} />
          <Bar dataKey="before" name="P90 wait before (walk-in)" fill={C.gray} radius={[2, 2, 0, 0]} isAnimationActive={false} />
          <Bar dataKey="after" name="P90 wait after (appointments)" fill={C.teal} radius={[2, 2, 0, 0]} isAnimationActive={false} />
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}

/** Arrival profile: walk-in peaks vs smoothed appointments, against dock capacity. */
export function ArrivalsChart({ hours, capacity }: { hours: DockHour[]; capacity: number }) {
  const data = hours.map((h) => ({ hour: hh(h.hour), before: h.rate_before, after: h.rate_after }));
  return (
    <div className="h-48">
      <ResponsiveContainer width="100%" height="100%">
        <LineChart data={data} margin={{ top: 8, right: 8, bottom: 0, left: 0 }}>
          <CartesianGrid {...gridProps} />
          <XAxis dataKey="hour" {...axisProps} interval={1} />
          <YAxis {...axisProps} width={48} />
          <Tooltip content={<ChartTooltip format={(v) => `${v.toFixed(1)} trucks/h`} />} />
          <Legend verticalAlign="top" wrapperStyle={{ fontSize: 12 }} formatter={legendText} iconType="plainline" />
          <ReferenceLine y={capacity} stroke={C.slate} strokeDasharray="2 3" label={{ value: `Dock capacity ${capacity.toFixed(1)}/h`, position: "insideTopLeft", fontSize: 10, fill: C.text }} />
          <Line dataKey="before" name="Walk-in arrivals" stroke={C.gray} strokeWidth={2} dot={false} isAnimationActive={false} />
          <Line dataKey="after" name="Appointment slots" stroke={C.teal} strokeWidth={2} dot={false} isAnimationActive={false} />
        </LineChart>
      </ResponsiveContainer>
    </div>
  );
}

/** Erlang-C average wait by hour for the chosen dock count (unstable hours capped). */
export function ErlangChart({ data, cap }: { data: { hour: string; before: number | null; after: number | null }[]; cap: number }) {
  return (
    <div className="h-52">
      <ResponsiveContainer width="100%" height="100%">
        <LineChart data={data} margin={{ top: 8, right: 8, bottom: 0, left: 0 }}>
          <CartesianGrid {...gridProps} />
          <XAxis dataKey="hour" {...axisProps} interval={1} />
          <YAxis {...axisProps} width={48} unit="m" domain={[0, cap]} allowDataOverflow />
          <Tooltip content={<ChartTooltip format={(v) => (v >= cap ? `≥ ${cap} min (unstable)` : `${v.toFixed(1)} min`)} />} />
          <Legend verticalAlign="top" wrapperStyle={{ fontSize: 12 }} formatter={legendText} iconType="plainline" />
          <Line dataKey="before" name="Avg wait: walk-in" stroke={C.gray} strokeWidth={2} dot={false} isAnimationActive={false} />
          <Line dataKey="after" name="Avg wait: appointments" stroke={C.teal} strokeWidth={2} dot={false} isAnimationActive={false} />
        </LineChart>
      </ResponsiveContainer>
    </div>
  );
}
