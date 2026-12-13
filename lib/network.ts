/** Metric definitions for the network benchmark page (labels, units, direction). */
import type { NetworkMetric, Station } from "./types-network";

export const METRICS: Record<
  NetworkMetric,
  { label: string; short: string; unit: string; higherIsBetter: boolean; fmt: (v: number) => string }
> = {
  productivity: { label: "Throughput per staff-hour", short: "t/staff-hr", unit: "t", higherIsBetter: true, fmt: (v) => v.toFixed(2) },
  dwell_h: { label: "Average dwell time", short: "dwell", unit: "h", higherIsBetter: false, fmt: (v) => `${v.toFixed(1)}h` },
  sla_pct: { label: "SLA attainment", short: "SLA", unit: "%", higherIsBetter: true, fmt: (v) => `${v.toFixed(1)}%` },
};

/** Stations sorted best-first for a metric. */
export function rank(stations: Station[], m: NetworkMetric): Station[] {
  const dir = METRICS[m].higherIsBetter ? -1 : 1;
  return [...stations].sort((a, b) => dir * (a[m] - b[m]));
}
