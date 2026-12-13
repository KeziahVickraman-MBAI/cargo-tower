/** JSON contract for public/data/network.json (written by analytics/network.py). */

export type NetworkMetric = "productivity" | "dwell_h" | "sla_pct";

export interface Gap {
  abs: number;
  pct: number;
}

export interface Station {
  code: string;
  description: string;
  tonnes: number; // 12-month total
  staff_hours: number; // 12-month total
  productivity: number; // tonnes per staff-hour
  dwell_h: number; // tonnage-weighted average dwell
  sla_pct: number; // tonnage-weighted SLA attainment
  transship_share: number;
  automation: number; // 1-5
  special_share: number;
  expected_productivity: number; // OLS prediction from the station's mix
  residual: number; // actual - expected
  residual_pct: number;
  gap: Record<NetworkMetric, Gap>; // gap to best station
}

export interface MonthlyRow {
  station: string;
  month: string;
  productivity: number;
  dwell_h: number;
  sla_pct: number;
  tonnes: number;
}

export interface NetworkData {
  meta: { as_of: string; seed: number; synthetic: boolean };
  stations: Station[];
  monthly: MonthlyRow[];
  regression: {
    formula: string;
    r2: number;
    adj_r2: number;
    n_obs: number;
    coefficients: { term: string; coef: number; se: number; p: number }[];
  };
  opportunity: {
    best_quartile_productivity: number;
    freed_staff_hours: number;
    freed_staff_hours_mix_fair: number;
    stations_below_best_quartile: string[];
    network_tonnes: number;
    network_staff_hours: number;
  };
  network_median: Record<NetworkMetric, number>;
}
