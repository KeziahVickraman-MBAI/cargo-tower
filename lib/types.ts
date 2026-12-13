/**
 * JSON contract between the Python pipeline (analytics/) and the web app.
 * Each interface mirrors one file in public/data/. If you change an export
 * in Python, change the matching type here.
 */

export type Tier = "ok" | "watch" | "warning" | "act";

export interface Shift {
  name: string;
  start: number;
  end: number;
  staff: number;
}

export interface Meta {
  as_of: string;
  seed: number;
  synthetic: boolean;
  tiers: { watch: number; warning: number; act: number };
  shifts: Shift[];
  productivity: number;
  unit: string;
}

export interface HistoryRow {
  ts: string;
  actual: number;
  capacity: number;
  scheduled_flights: number;
}

export interface ForecastRow {
  ts: string;
  forecast: number;
  lo: number; // 10th percentile
  hi: number; // 90th percentile
  baseline: number; // seasonal naive (t-168)
  scheduled_flights: number;
  staff: number;
  productivity: number;
}

export interface ErrorScores {
  mae: number;
  mape: number;
  wape: number;
}

export interface Backtest {
  n_origins: number;
  horizon: number;
  metrics: { model: ErrorScores; baseline: ErrorScores; mae_improvement_pct: number };
  band: { nominal_pct: number; empirical_coverage_pct: number; miss_above_pct: number; miss_below_pct: number; method: string };
  by_horizon: { h: number; model_mae: number; baseline_mae: number }[];
  example: { h: number; actual: number; model: number; baseline: number }[];
  example_origin: string | null;
}

export interface UpcomingShipment {
  id: string;
  arrival: string;
  product: string;
  flow: string;
  connection_h: number;
  risk: number;
  drivers: string[];
  /** fictional forwarder and airline, used by the simulated agent workflow */
  forwarder: string;
  airline: string;
  /** documents still missing (empty when complete) */
  docs_missing: string[];
}

export interface StandbyStaff {
  id: string;
  shift: string;
  skills: string[];
  /** hours since the end of their last shift */
  rest_h: number;
}

export interface AgentContext {
  min_rest_h: number;
  standby: StandbyStaff[];
}

export interface DelayRisk {
  split: { train_until: string; n_train: number; n_test: number; prevalence: number };
  metrics: {
    roc_auc: number;
    pr_auc: number;
    rule_precision: number;
    rule_recall: number;
    rule_name: string;
    /** model threshold chosen so its recall matches the rule */
    matched_threshold: number;
    matched_precision: number;
    matched_recall: number;
    /** synthetic-only ceiling: precision at the rule's recall using the true probabilities */
    oracle_precision_at_rule_recall: number;
    oracle_roc_auc: number;
    /** a tighter operating point (~25% recall) that a single rule cannot reach */
    tight_threshold: number;
    tight_precision: number;
    tight_recall: number;
  };
  test_scores: number[];
  test_labels: number[];
  upcoming: UpcomingShipment[];
  upcoming_count: number;
}

export interface EarlyWarningData {
  meta: Meta;
  history: HistoryRow[];
  forecast: ForecastRow[];
  backtest: Backtest;
  feature_importance: { feature: string; importance: number }[];
  delay_risk: DelayRisk;
  agent: AgentContext;
}
