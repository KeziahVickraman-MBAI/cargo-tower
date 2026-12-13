/** JSON contract for public/data/manpower.json (written by analytics/manpower.py). */

export type ShiftName = "Day" | "Evening" | "Night";

export interface ShiftHistoryRow {
  start: string; // shift start, terminal local time
  shift: ShiftName;
  workload: number; // tonnes handled in the 8h shift
}

export interface ShiftForecastRow {
  start: string;
  shift: ShiftName;
  workload: number; // Holt-Winters point forecast (tonnes/shift)
  lo: number; // 10th percentile
  hi: number; // 90th percentile
  rostered: number; // planned headcount for this shift
}

export interface ManpowerData {
  meta: { as_of: string; seed: number; synthetic: boolean; unit: string };
  history: ShiftHistoryRow[];
  forecast: ShiftForecastRow[];
  backtest: {
    n_origins: number;
    horizon_days: number;
    metrics: {
      holt_winters: { mae: number; mape: number };
      seasonal_naive: { mae: number; mape: number };
      mae_improvement_pct: number;
    };
    band: { nominal_pct: number; empirical_coverage_pct: number; n_eval_points: number; method: string };
    example: { start: string; actual: number; hw: number; naive: number }[];
  };
  planning: {
    shift_hours: number;
    target_util: number;
    productivity: number; // tonnes per staff-hour
    absence: number; // fraction, e.g. 0.08
    roster: Record<ShiftName, number>;
    shift_order: ShiftName[];
  };
  warehouse: {
    capacity_t: number;
    congestion_line: number; // fraction of capacity, e.g. 0.85
    stock_now_t: number;
    dwell_days: number;
    import_share: number;
    daily_inflow: { day: string; inflow: number }[];
  };
}
