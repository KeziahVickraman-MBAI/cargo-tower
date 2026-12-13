/**
 * Browser-side what-if engine for manpower planning (page 2).
 *
 *   staff needed  = ceil( workload / (shift hours x productivity x target utilisation) )
 *   available     = round( rostered x (1 - absence) )
 *   gap           = needed - available      (positive = short of people)
 *
 *   warehouse:  stock(d+1) = stock(d) + inflow(d) - stock(d) / dwell_days
 *   days-to-congestion = first day stock > 85% of capacity
 */
import type { ManpowerData, ShiftForecastRow } from "./types-manpower";

export interface Levers {
  productivity: number; // tonnes per staff-hour
  absence: number; // fraction 0..1
  dwell: number; // days
}

export interface ShiftPlan extends ShiftForecastRow {
  needed: number;
  neededHi: number; // staff needed if workload hits the 90th percentile
  available: number;
  gap: number;
}

export function planShifts(d: ManpowerData, l: Levers): ShiftPlan[] {
  const perStaff = d.planning.shift_hours * l.productivity * d.planning.target_util; // tonnes one person covers per shift
  return d.forecast.map((r) => {
    const needed = Math.ceil(r.workload / perStaff);
    const available = Math.round(r.rostered * (1 - l.absence));
    return { ...r, needed, neededHi: Math.ceil(r.hi / perStaff), available, gap: needed - available };
  });
}

export interface StockPoint {
  day: string;
  stock: number;
  util: number; // stock / capacity
}

export function projectWarehouse(d: ManpowerData, l: Levers) {
  const w = d.warehouse;
  let stock = w.stock_now_t;
  const points: StockPoint[] = [{ day: "Now", stock, util: stock / w.capacity_t }];
  let daysToCongestion: number | null = null;
  w.daily_inflow.forEach((x, i) => {
    stock = stock + x.inflow - stock / l.dwell; // inflow in, collections out
    points.push({ day: x.day, stock, util: stock / w.capacity_t });
    if (daysToCongestion === null && stock > w.congestion_line * w.capacity_t) daysToCongestion = i + 1;
  });
  // Long-run level if inflow stayed at the horizon average: inflow x dwell.
  const avgIn = w.daily_inflow.reduce((s, x) => s + x.inflow, 0) / w.daily_inflow.length;
  return { points, daysToCongestion: daysToCongestion as number | null, steadyState: avgIn * l.dwell };
}
