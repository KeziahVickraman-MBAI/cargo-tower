"use client";
/**
 * Page 1: Early warning and disruption management.
 *
 * State lives here: which scenarios are on, and the delay-risk threshold.
 * Every chart title is computed from the (scenario-adjusted) numbers, so the
 * headline always states the current finding.
 */
import Link from "next/link";
import { useMemo, useState } from "react";
import { ASSUMPTIONS, NO_SCENARIO, buildAlerts, simulate, type Scenario } from "@/lib/scenarios";
import { fmtAsOf, fmtDate } from "@/lib/format";
import type { EarlyWarningData } from "@/lib/types";
import { Card, KpiRow, Note, PageHeader, TierBadge, WhyItMatters } from "../ui";
import ForecastChart from "./ForecastChart";
import UtilisationChart from "./UtilisationChart";
import AlertTable from "./AlertTable";
import AgentWorkflow from "./AgentWorkflow";
import { FEATURE_LABELS, HorizonChart, ImportanceChart, MetricsTable } from "./BacktestPanel";
import { ThresholdChart, UpcomingTable, usePR } from "./DelayRiskPanel";

export default function EarlyWarning({ data }: { data: EarlyWarningData }) {
  const [scenario, setScenario] = useState<Scenario>(NO_SCENARIO);
  const [threshold, setThreshold] = useState(0.3);

  // 1-5: re-simulate the next 48h whenever a scenario toggles (cheap: 48 rows).
  const hours = useMemo(() => simulate(data.forecast, scenario, data.meta), [data, scenario]);
  // 6: alert windows.
  const alerts = useMemo(() => buildAlerts(hours, data.meta), [hours, data.meta]);
  const { curve, at } = usePR(data.delay_risk, threshold);
  // Lift = precision / base rate: how many times more often a flagged shipment
  // is really delayed than a randomly picked one. Undefined if nothing is flagged.
  const baseRate = data.delay_risk.split.prevalence;
  const lift = at.flagged > 0 ? at.precision / baseRate : null;

  // ---- Headline numbers ----
  const peak = hours.reduce((a, b) => (b.util > a.util ? b : a));
  const peakVol = hours.reduce((a, b) => (b.volume > a.volume ? b : a));
  const hoursWarnPlus = hours.filter((h) => h.tier === "warning" || h.tier === "act").length;
  // Same definition as the alert table: every hour at Watch or above belongs to
  // exactly one window, so these numbers always reconcile with the table rows.
  const flaggedHours = alerts.reduce((s, a) => s + a.hours, 0);
  const actWindows = alerts.filter((a) => a.tier === "act").length;
  const hoursAct = hours.filter((h) => h.tier === "act").length;
  const maxBacklog = hours.reduce((a, b) => (b.backlog > a.backlog ? b : a));
  const worstGap = alerts.length ? Math.max(...alerts.map((a) => a.staffGap)) : 0;
  const bt = data.backtest;
  const imp = bt.metrics.mae_improvement_pct;
  const activeCount = Object.values(scenario).filter(Boolean).length;
  const dr = data.delay_risk;

  const forecastTitle =
    peakVol.volume > peakVol.capacity
      ? `Volume peaks at ${peakVol.volume.toFixed(0)} t/h on ${peakVol.label}, ${((peakVol.volume / peakVol.capacity - 1) * 100).toFixed(0)}% above staffed capacity`
      : `Volume peaks at ${peakVol.volume.toFixed(0)} t/h on ${peakVol.label}, within staffed capacity`;
  const utilTitle =
    hoursAct > 0
      ? `${hoursAct} of 48 hours breach the Act line; backlog peaks at ${maxBacklog.backlog.toFixed(0)} t on ${maxBacklog.label}`
      : hoursWarnPlus > 0
        ? `${hoursWarnPlus} hours reach Warning or above; no hour needs the surge playbook`
        : "Utilisation stays below Warning for the next 48 hours";

  return (
    <div className="space-y-5">
      <PageHeader
        title="Early warning & disruption management"
        subtitle={`48-hour outlook from ${fmtDate(data.meta.as_of)} 00:00. Forecast volume against staffed capacity, alert tiers and the shipments most likely to miss their flight.`}
      >
        <Link
          href="/approach"
          className="inline-flex shrink-0 items-center gap-1 self-start rounded-lg border border-teal/40 bg-surface px-3 py-1.5 text-sm font-medium text-teal-ink hover:bg-teal-soft sm:self-end"
        >
          Read the approach →
        </Link>
      </PageHeader>
      <WhyItMatters section="my-decision-intelligence-method" linkText="How the forecast, detect, decide method works">
        A terminal that learns about tomorrow&apos;s capacity crunch today can call in standby staff and re-sequence cargo before backlog builds. This page forecasts the next 48 hours, tiers every hour against staffed capacity and turns each alert into an action sized to the gap.
      </WhyItMatters>

      <KpiRow
        items={[
          { label: "Peak utilisation (48h)", value: `${(peak.util * 100).toFixed(0)}%`, sub: `${peak.label} · P90 ${(peak.utilHi * 100).toFixed(0)}%`, tone: peak.tier === "act" ? "claret" : peak.tier === "ok" ? "teal" : "amber" },
          {
            label: "Hours flagged (Watch or above)",
            value: `${flaggedHours}`,
            sub: alerts.length
              ? `across ${alerts.length} window${alerts.length === 1 ? "" : "s"}; ${actWindows} window${actWindows === 1 ? "" : "s"} at Act`
              : "No alert windows",
            tone: actWindows ? "claret" : flaggedHours ? "amber" : "neutral",
          },
          { label: "Peak backlog", value: `${maxBacklog.backlog.toFixed(0)} t`, sub: maxBacklog.backlog > 0 ? maxBacklog.label : "No carry-over", tone: maxBacklog.backlog > 0 ? "claret" : "neutral" },
          { label: "Largest staff gap", value: worstGap ? `+${worstGap}` : "0", sub: "to get back under 85%" },
          { label: "Forecast MAE vs baseline", value: `${imp >= 0 ? "−" : "+"}${Math.abs(imp).toFixed(0)}%`, sub: `${bt.metrics.model.mae.toFixed(2)} vs ${bt.metrics.baseline.mae.toFixed(2)} t/h`, tone: "teal" },
        ]}
      />

      {/* Scenario toggles: one row above the charts they control */}
      <section aria-label="Scenarios" className="rounded-xl border border-line bg-surface p-4">
        <div className="mb-2 flex items-baseline justify-between gap-2">
          <h2 className="text-sm font-semibold">What-if scenarios</h2>
          {activeCount > 0 && (
            <button type="button" className="text-xs font-medium text-teal underline" onClick={() => setScenario(NO_SCENARIO)}>
              Reset
            </button>
          )}
        </div>
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 xl:grid-cols-4">
          {(Object.keys(ASSUMPTIONS) as (keyof Scenario)[]).map((k) => {
            const on = scenario[k];
            return (
              <button
                key={k}
                type="button"
                aria-pressed={on}
                onClick={() => setScenario((s) => ({ ...s, [k]: !s[k] }))}
                className={`flex items-start gap-3 rounded-lg border p-3 text-left transition-colors ${
                  on ? "border-claret bg-claret-soft" : "border-line hover:bg-canvas"
                }`}
              >
                <span
                  aria-hidden
                  className={`mt-0.5 flex h-5 w-9 shrink-0 items-center rounded-full p-0.5 transition-colors ${on ? "bg-claret" : "bg-line"}`}
                >
                  <span className={`h-4 w-4 rounded-full bg-white shadow transition-transform ${on ? "translate-x-4" : ""}`} />
                </span>
                <span>
                  <span className="block text-sm font-medium">{ASSUMPTIONS[k].label}</span>
                  <span className="sr-only"> – </span>
                  <span className="block text-xs text-muted">{ASSUMPTIONS[k].detail}</span>
                </span>
              </button>
            );
          })}
        </div>
      </section>

      <Card
        title={forecastTitle}
        subtitle={`Last 72h actuals, then the gradient-boosting forecast${activeCount ? " with active scenarios applied" : ""}. Shaded: 80% prediction band. Dashed grey: same hour last week.`}
      >
        <ForecastChart history={data.history} base={data.forecast} hours={hours} />
        <p className="mt-2 text-xs text-muted">
          Prediction band: nominal 80%, observed coverage{" "}
          <strong className="text-ink">{bt.band.empirical_coverage_pct.toFixed(0)}%</strong> in the out-of-sample backtest
          ({bt.band.miss_above_pct.toFixed(0)}% of actual hours landed above it, {bt.band.miss_below_pct.toFixed(0)}% below), so staff to the top of the band.
        </p>
      </Card>

      <Card title={utilTitle} subtitle="Utilisation = forecast volume ÷ (rostered staff × productivity). Backlog accumulates whenever volume exceeds capacity and clears when there is slack.">
        <UtilisationChart hours={hours} tiers={data.meta.tiers} />
      </Card>

      <Card
        title={alerts.length ? `${alerts.length} alert window${alerts.length > 1 ? "s" : ""}. Most severe: ${alerts[0].window}` : "No alerts in the next 48 hours"}
        subtitle="Consecutive hours at Watch or above are merged into one window. The action is sized to the extra staff needed at the window's worst hour (including backlog carried in)."
        action={alerts.length ? <TierBadge tier={alerts[0].tier} /> : undefined}
      >
        <AlertTable alerts={alerts} />
      </Card>

      <AgentWorkflow
        actAlerts={alerts.filter((a) => a.tier === "act")}
        upcoming={data.delay_risk.upcoming}
        agent={data.agent}
        meta={data.meta}
        threshold={threshold}
      />

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
        <Card
          title={
            imp > 0
              ? `Gradient boosting cuts 48h forecast error by ${imp.toFixed(0)}% vs same-hour-last-week`
              : `Gradient boosting does not beat the seasonal-naive baseline (${imp.toFixed(0)}%)`
          }
          subtitle={`Rolling backtest: ${bt.n_origins} daily origins, each retrained on data available then and forecast 48h recursively.`}
        >
          <HorizonChart bt={bt} />
          <MetricsTable bt={bt} />
          <Note>
            80% band: nominal {bt.band.nominal_pct}%, empirical coverage{" "}
            <strong className="text-ink">{bt.band.empirical_coverage_pct.toFixed(0)}%</strong>
            {" "}({bt.band.miss_above_pct.toFixed(0)}% of actuals above the band, {bt.band.miss_below_pct.toFixed(0)}% below)
            {bt.band.empirical_coverage_pct < bt.band.nominal_pct - 3
              ? ". The band is still too narrow, so treat P90 as optimistic rather than a worst case."
              : "."}{" "}
            {bt.band.method}
          </Note>
        </Card>

        <Card
          title={`${FEATURE_LABELS[data.feature_importance[0].feature]} and ${FEATURE_LABELS[data.feature_importance[1].feature].toLowerCase()} drive the forecast most`}
          subtitle="Top 6 features by permutation importance: how much one-step-ahead MAE rises when that feature is shuffled (last 4 weeks). Longer bar = the model leans on it more."
        >
          <ImportanceChart items={data.feature_importance} />
          <Note>
            Features: lags t-1, t-24, t-168; rolling means that end at t-1 (no look-ahead); hour and weekday; published
            flight schedule (known in advance, so not leakage); weather flags; days into peak season.
          </Note>
        </Card>
      </div>

      <Card
        title={
          lift !== null
            ? `At a ${threshold.toFixed(2)} threshold the model catches ${(at.recall * 100).toFixed(0)}% of delayed shipments at ${(at.precision * 100).toFixed(0)}% precision, ${lift.toFixed(1)}× the base rate`
            : `At a ${threshold.toFixed(2)} threshold no shipment is flagged; lower the threshold`
        }
        subtitle={`Test set: ${dr.split.n_test.toLocaleString("en-US")} shipments from the last 4 weeks (time-based split), ${(dr.split.prevalence * 100).toFixed(1)}% actually delayed (the base rate). ROC AUC ${dr.metrics.roc_auc.toFixed(2)}, PR AUC ${dr.metrics.pr_auc.toFixed(2)}.`}
      >
        <div className="grid grid-cols-1 gap-5 lg:grid-cols-5">
          <div className="min-w-0 lg:col-span-2">
            <label htmlFor="thr" className="flex items-center justify-between text-sm font-medium">
              Risk threshold <span className="tabular-nums">{threshold.toFixed(2)}</span>
            </label>
            <input
              id="thr"
              type="range"
              min={0.05}
              max={0.8}
              step={0.01}
              value={threshold}
              onChange={(e) => setThreshold(Number(e.target.value))}
              className="mt-2 w-full accent-teal"
            />
            <dl className="mt-3 grid grid-cols-2 gap-2 text-center sm:grid-cols-4">
              {[
                ["Precision", at.flagged ? `${(at.precision * 100).toFixed(0)}%` : "–"],
                ["Recall", `${(at.recall * 100).toFixed(0)}%`],
                ["Lift", lift !== null ? `${lift.toFixed(1)}×` : "–"],
                ["Flagged", `${at.flagged}`],
              ].map(([k, v]) => (
                <div key={k} className="rounded-lg bg-canvas p-2">
                  <dt className="text-xs text-muted">{k}</dt>
                  <dd className="text-lg font-semibold tabular-nums">{v}</dd>
                </div>
              ))}
            </dl>
            <p className="mt-2 text-sm" aria-live="polite">
              {lift !== null ? (
                <>
                  {/* One decimal on both inputs so the arithmetic visibly reconciles (44.1 / 13.8 = 3.2). */}
                  <strong className="tabular-nums">{(at.precision * 100).toFixed(1)}% precision</strong> vs{" "}
                  <span className="tabular-nums">{(baseRate * 100).toFixed(1)}%</span> base rate ={" "}
                  <strong className="text-teal-ink tabular-nums">{lift.toFixed(1)}× lift</strong>
                  <span className="text-muted">: a flagged shipment is {lift.toFixed(1)} times as likely to be delayed as a random one.</span>
                </>
              ) : (
                <span className="text-muted">No test shipment scores above this threshold, so precision and lift are undefined.</span>
              )}
            </p>
            <Note>
              <strong className="text-ink">Like-for-like versus the rule of thumb</strong> ({dr.metrics.rule_name}). At the rule&apos;s recall (
              {(dr.metrics.rule_recall * 100).toFixed(0)}%), the model is {(dr.metrics.matched_precision * 100).toFixed(0)}% precise and
              the rule is {(dr.metrics.rule_precision * 100).toFixed(0)}%, close to the{" "}
              {(dr.metrics.oracle_precision_at_rule_recall * 100).toFixed(0)}% ceiling you would get from knowing the true probabilities. So at that
              point the rule is already nearly as good as possible. The model&apos;s value is ranking: at a {dr.metrics.tight_threshold.toFixed(2)}{" "}
              threshold it catches {(dr.metrics.tight_recall * 100).toFixed(0)}% of delays at {(dr.metrics.tight_precision * 100).toFixed(0)}%
              precision, an operating point a single yes/no rule cannot reach.
            </Note>
            <ThresholdChart curve={curve} threshold={threshold} />
          </div>
          <div className="min-w-0 lg:col-span-3">
            <UpcomingTable dr={dr} threshold={threshold} />
          </div>
        </div>
      </Card>

      <p className="text-xs text-muted">
        {fmtAsOf(data.meta.as_of)} · synthetic sample data, seed {data.meta.seed} · capacity ={" "}
        staff × {data.meta.productivity} t per staff-hour.
      </p>
    </div>
  );
}
