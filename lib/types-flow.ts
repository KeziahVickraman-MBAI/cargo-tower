/** JSON contract for public/data/flow.json (written by analytics/flow.py). */

export interface SlottingScores {
  travel_total_m: number;
  travel_avg_m: number;
  urgent_travel_total_m: number;
  urgent_travel_avg_m: number;
  urgent_in_A_pct: number;
}

export interface Slotting {
  zones: { zone: string; slots: number; dist_min: number; dist_max: number }[];
  n_stored: number;
  n_urgent: number;
  urgent_hours: number;
  before: SlottingScores;
  after: SlottingScores;
  matrix: { zone: string; bucket: string; before: number; after: number }[];
  urgent_travel_reduction_pct: number;
  total_travel_reduction_pct: number;
}

export interface PackSummary {
  ulds: number;
  volume_lf_pct: number;
  weight_lf_pct: number;
  per_uld: { n: number; vol_pct: number; kg_pct: number; pieces: number }[];
}

export interface Packing {
  uld: { type: string; volume_m3: number; max_kg: number };
  n_pieces: number;
  n_nonstack: number;
  nonstack_factor: number;
  total_volume_m3: number;
  total_kg: number;
  lower_bound: number;
  before: PackSummary;
  after: PackSummary;
}

export interface DockSummary {
  avg_wait_min: number;
  p90_wait_min: number;
  alert_hours: number;
}

export interface DockHour {
  hour: number;
  rate_before: number;
  rate_after: number;
  avg_before: number;
  avg_after: number;
  p90_before: number;
  p90_after: number;
}

export interface Docks {
  docks: number;
  service_min: number;
  appt_cap: number;
  n_days: number;
  wait_alert_min: number;
  trucks_per_day: number;
  before: DockSummary;
  after: DockSummary;
  hours: DockHour[];
}

export interface FlowData {
  meta: { as_of: string; seed: number; synthetic: boolean };
  slotting: Slotting;
  packing: Packing;
  docks: Docks;
}
