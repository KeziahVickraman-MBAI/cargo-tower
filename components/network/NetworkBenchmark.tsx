"use client";
/**
 * Page 6: Network intelligence — benchmark 8 stations.
 *
 * The metric selector drives the ranked bars and the monthly trend. The
 * mix-adjusted view (actual vs expected from the OLS regression) shows which
 * stations are genuinely under-performing once cargo mix is accounted for.
 * All titles are computed from the data.
 */
import { useState } from "react";
import { METRICS, rank } from "@/lib/network";
import type { NetworkData, NetworkMetric } from "@/lib/types-network";
import { Card, KpiRow, Note, PageHeader, TableWrap, WhyItMatters } from "../ui";
import { MixScatter, RankedBars, TrendChart } from "./NetworkCharts";

const TERM_LABEL: Record<string, string> = {
  Intercept: "Intercept",
  transship_share: "Transhipment share (0–1)",
  automation: "Automation level (per step, 1–5)",
  special_share: "Special-cargo share (0–1)",
};

export default function NetworkBenchmark({ data }: { data: NetworkData }) {
  const [metric, setMetric] = useState<NetworkMetric>("productivity");
  const m = METRICS[metric];
  const { stations, opportunity: opp, regression: reg } = data;

  const ranked = rank(stations, metric);
  const best = ranked[0];
  const worst = ranked[ranked.length - 1];
  const median = data.network_median[metric];

  // Mix-adjusted extremes.
  const byResid = [...stations].sort((a, b) => a.residual_pct - b.residual_pct);
  const under = byResid[0];
  const over = byResid[byResid.length - 1];
  const rawLast = rank(stations, "productivity").at(-1)!;

  const netProd = opp.network_tonnes / opp.network_staff_hours;
  const netSla = stations.reduce((s, x) => s + x.sla_pct * x.tonnes, 0) / opp.network_tonnes;
  const bestProd = rank(stations, "productivity")[0];

  // Title for the ranked chart: best vs median, direction-aware.
  const vsMedian = m.higherIsBetter ? (best[metric] / median - 1) * 100 : (1 - best[metric] / median) * 100;
  const rankTitle =
    metric === "productivity"
      ? `${best.code} handles ${best.productivity.toFixed(2)} t per staff-hour, ${vsMedian.toFixed(0)}% above the network median; ${worst.code} trails by ${worst.gap.productivity.pct.toFixed(0)}%`
      : metric === "dwell_h"
        ? `${best.code} clears cargo in ${best.dwell_h.toFixed(1)}h, ${vsMedian.toFixed(0)}% faster than the median; ${worst.code} takes ${worst.gap.dwell_h.abs.toFixed(1)}h longer`
        : `${best.code} meets SLA on ${best.sla_pct.toFixed(1)}% of shipments; ${worst.code} is ${worst.gap.sla_pct.abs.toFixed(1)} points behind`;

  return (
    <div className="space-y-5">
      <PageHeader
        title="Network intelligence"
        subtitle="Benchmark of 8 fictional stations over the last 12 months: throughput per staff-hour, dwell time and SLA, with a mix-adjusted view so stations are compared fairly."
      />
      <WhyItMatters section="what-i-would-validate-with-real-data" linkText="Pilot first, then scale">
        A ranking by raw productivity rewards the stations with the easiest cargo mix. Adjusting for mix and automation shows which stations are genuinely ahead, so their practices can be piloted with one team and then scaled across the network.
      </WhyItMatters>

      <KpiRow
        items={[
          { label: "Network throughput", value: `${netProd.toFixed(2)} t/h`, sub: "per staff-hour, 12 months" },
          { label: "Best station", value: bestProd.code, sub: `${bestProd.productivity.toFixed(2)} t/staff-hr`, tone: "teal" },
          { label: "Largest mix-adjusted gap", value: `${under.residual_pct.toFixed(0)}%`, sub: `${under.code} vs what its mix predicts`, tone: "claret" },
          {
            label: "Best-quartile opportunity",
            value: `${(opp.freed_staff_hours / 1000).toFixed(0)}k h`,
            sub: `staff-hours/yr · ${(opp.freed_staff_hours_mix_fair / 1000).toFixed(0)}k if mix-fair`,
            tone: "amber",
          },
          { label: "Network SLA", value: `${netSla.toFixed(1)}%`, sub: `best ${rank(stations, "sla_pct")[0].code} ${rank(stations, "sla_pct")[0].sla_pct.toFixed(1)}%` },
        ]}
      />

      {/* Metric selector: one row above the charts it controls */}
      <div role="group" aria-label="Benchmark metric" className="flex flex-wrap gap-2">
        {(Object.keys(METRICS) as NetworkMetric[]).map((k) => (
          <button
            key={k}
            type="button"
            aria-pressed={metric === k}
            onClick={() => setMetric(k)}
            className={`rounded-full border px-3 py-1.5 text-sm font-medium transition-colors ${
              metric === k ? "border-teal bg-teal text-white" : "border-line bg-surface text-ink hover:bg-canvas"
            }`}
          >
            {METRICS[k].label}
          </button>
        ))}
      </div>

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
        <Card title={rankTitle} subtitle={`Ranked best to worst. Labels show the gap to the best station (${m.higherIsBetter ? "higher" : "lower"} is better). Teal = best, claret = largest gap.`}>
          <RankedBars ranked={ranked} metric={metric} />
        </Card>
        <Card
          title={`${best.code} vs ${worst.code}: the gap in ${m.label.toLowerCase()} holds all year`}
          subtitle="Monthly values. Grey lines are the other six stations; all stations peak in Q4."
        >
          <TrendChart monthly={data.monthly} metric={metric} best={best.code} worst={worst.code} codes={stations.map((s) => s.code)} />
        </Card>
      </div>

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-5">
        <Card
          className="lg:col-span-3"
          title={`After adjusting for cargo mix, ${under.code} under-performs by ${Math.abs(under.residual_pct).toFixed(0)}%, while last-ranked ${rawLast.code} ${rawLast.residual_pct >= 0 ? `beats its mix by ${rawLast.residual_pct.toFixed(0)}%` : `is ${Math.abs(rawLast.residual_pct).toFixed(0)}% below its mix`}`}
          subtitle="Each point: actual throughput vs what the station's mix predicts. Above the dashed line = better than its mix allows; below = a genuine improvement gap."
        >
          <MixScatter stations={stations} under={under.code} />
        </Card>
        <Card className="lg:col-span-2" title={`Mix explains ${(reg.r2 * 100).toFixed(0)}% of productivity differences`} subtitle={`OLS on ${reg.n_obs} station-months (statsmodels).`}>
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-line text-left text-xs text-muted">
                <th className="py-1.5 font-medium">Term</th>
                <th className="py-1.5 text-right font-medium">Effect (t/h)</th>
                <th className="py-1.5 text-right font-medium">± SE</th>
              </tr>
            </thead>
            <tbody className="tabular-nums">
              {reg.coefficients.map((c) => (
                <tr key={c.term} className="border-b border-line last:border-0">
                  <td className="py-1.5">{TERM_LABEL[c.term] ?? c.term}</td>
                  <td className="py-1.5 text-right">{c.coef >= 0 ? "+" : ""}{c.coef.toFixed(2)}</td>
                  <td className="py-1.5 text-right text-muted">{c.se.toFixed(2)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <Note>
            Why adjust: a transhipment-heavy, automated hub naturally moves more tonnes per staff-hour than a small station handling
            pharma and dangerous goods. Ranking raw throughput would blame {rawLast.code} for its cargo mix. With only 8 stations the
            coefficients are indicative; {over.code} is the strongest performer relative to its mix (+{over.residual_pct.toFixed(0)}%).
          </Note>
        </Card>
      </div>

      <Card
        title={`Lifting ${opp.stations_below_best_quartile.length} stations to best-quartile throughput would free ${(opp.freed_staff_hours / 1000).toFixed(0)}k staff-hours a year`}
        subtitle={`Best quartile = ${opp.best_quartile_productivity.toFixed(2)} t/staff-hr. The mix-fair target (each station closes only its own negative residual) is ${(opp.freed_staff_hours_mix_fair / 1000).toFixed(0)}k hours, the more realistic number to commit to.`}
      >
        <TableWrap>
          <table className="w-full min-w-[820px] text-sm">
            <thead>
              <tr className="border-b border-line text-left text-xs text-muted">
                <th className="py-2 pr-3 font-medium">Station</th>
                <th className="py-2 pr-3 text-right font-medium">Tonnes</th>
                <th className="py-2 pr-3 text-right font-medium">t/staff-hr</th>
                <th className="py-2 pr-3 text-right font-medium">Gap to best</th>
                <th className="py-2 pr-3 text-right font-medium">Dwell</th>
                <th className="py-2 pr-3 text-right font-medium">SLA</th>
                <th className="py-2 pr-3 text-right font-medium">Tranship / auto / special</th>
                <th className="py-2 text-right font-medium">vs mix</th>
              </tr>
            </thead>
            <tbody className="tabular-nums">
              {rank(stations, "productivity").map((s) => (
                <tr key={s.code} className={`border-b border-line last:border-0 ${s.code === under.code ? "bg-claret-soft/60" : ""}`}>
                  <td className="py-2 pr-3">
                    <div className="font-semibold">{s.code}</div>
                    <div className="text-xs text-muted">{s.description}</div>
                  </td>
                  <td className="py-2 pr-3 text-right">{Math.round(s.tonnes / 1000).toLocaleString("en-US")}k</td>
                  <td className="py-2 pr-3 text-right">{s.productivity.toFixed(2)}</td>
                  <td className="py-2 pr-3 text-right">{s.gap.productivity.pct < 0.05 ? "best" : `−${s.gap.productivity.pct.toFixed(0)}%`}</td>
                  <td className="py-2 pr-3 text-right">{s.dwell_h.toFixed(1)}h</td>
                  <td className="py-2 pr-3 text-right">{s.sla_pct.toFixed(1)}%</td>
                  <td className="py-2 pr-3 text-right text-muted">
                    {(s.transship_share * 100).toFixed(0)}% / {s.automation} / {(s.special_share * 100).toFixed(0)}%
                  </td>
                  <td className={`py-2 text-right font-semibold ${s.residual_pct < 0 ? "text-claret" : "text-teal"}`}>
                    {s.residual_pct >= 0 ? "+" : "−"}{Math.abs(s.residual_pct).toFixed(1)}%
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </TableWrap>
        <Note>Synthetic sample data. Station codes are invented and do not represent any real airport or operator.</Note>
      </Card>
    </div>
  );
}
