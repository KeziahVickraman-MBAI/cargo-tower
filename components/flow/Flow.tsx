"use client";
/**
 * Page 3: Flow optimisation (slotting, ULD build-up, truck docks).
 *
 * All optimisation results come precomputed from analytics/flow.py. The only
 * browser-side maths is the Erlang-C dock what-if (lib/flow.ts), driven by
 * the dock-count slider. Every title is computed from the data.
 */
import { useMemo, useState } from "react";
import { erlangC } from "@/lib/flow";
import type { FlowData } from "@/lib/types-flow";
import { Card, KpiRow, Note, PageHeader, TableWrap, WhyItMatters } from "../ui";
import { ArrivalsChart, DockWaitChart, ErlangChart, UldFillChart, UrgentByZoneChart } from "./FlowCharts";

const WAIT_CAP = 60; // y-axis cap (minutes) for the Erlang chart; unstable hours plot at the cap

export default function Flow({ data }: { data: FlowData }) {
  const { slotting: s, packing: p, docks: d } = data;
  const [nDocks, setNDocks] = useState(d.docks);

  // ---- Erlang-C what-if (recomputed when the slider moves) ----
  const mu = 60 / d.service_min; // trucks per hour per dock
  const erlang = useMemo(() => {
    const rows = d.hours.map((h) => {
      const b = erlangC(h.rate_before, mu, nDocks);
      const a = erlangC(h.rate_after, mu, nDocks);
      return {
        hour: `${String(h.hour).padStart(2, "0")}:00`,
        before: Math.min(b.avgWaitMin, WAIT_CAP),
        after: Math.min(a.avgWaitMin, WAIT_CAP),
        bStable: b.stable,
        aStable: a.stable,
        bAlert: b.p90WaitMin > d.wait_alert_min,
        aAlert: a.p90WaitMin > d.wait_alert_min,
      };
    });
    // Truck-weighted daily average wait (only meaningful if every hour is stable).
    const wavg = (key: "rate_before" | "rate_after", w: "before" | "after", stableKey: "bStable" | "aStable") =>
      rows.every((r) => r[stableKey])
        ? rows.reduce((acc, r, i) => acc + r[w] * d.hours[i][key], 0) / d.hours.reduce((acc, h) => acc + h[key], 0)
        : Infinity;
    return {
      rows,
      avgBefore: wavg("rate_before", "before", "bStable"),
      avgAfter: wavg("rate_after", "after", "aStable"),
      unstableBefore: rows.filter((r) => !r.bStable).length,
      unstableAfter: rows.filter((r) => !r.aStable).length,
      alertBefore: rows.filter((r) => r.bAlert).length,
      alertAfter: rows.filter((r) => r.aAlert).length,
    };
  }, [d, mu, nDocks]);

  const uldSaved = p.before.ulds - p.after.ulds;
  const waitCut = (1 - d.after.avg_wait_min / d.before.avg_wait_min) * 100;
  const fmtWait = (m: number) => (Number.isFinite(m) ? `${m.toFixed(1)} min` : "unbounded");

  return (
    <div className="space-y-5">
      <PageHeader
        title="Flow optimisation"
        subtitle="Three simple, explainable heuristics against current practice on the same synthetic inputs: where to store cargo, how to build ULDs, and how to stop trucks queuing at the docks."
      />
      <WhyItMatters section="what-others-are-doing" linkText="How leading hubs rehearse changes">
        Space, ULD build-up and dock time are fixed in the short run, so better sequencing is the cheapest capacity a terminal can find. These what-ifs test slotting, bin-packing and truck appointments before anything changes on the floor.
      </WhyItMatters>

      <KpiRow
        items={[
          { label: "Urgent-pick travel", value: `−${s.urgent_travel_reduction_pct.toFixed(0)}%`, sub: `${s.before.urgent_travel_avg_m.toFixed(0)} → ${s.after.urgent_travel_avg_m.toFixed(0)} m per pick`, tone: "teal" },
          { label: "ULDs needed", value: `${p.before.ulds} → ${p.after.ulds}`, sub: `lower bound ${p.lower_bound}`, tone: uldSaved > 0 ? "teal" : "neutral" },
          { label: "ULD volume load factor", value: `${p.after.volume_lf_pct.toFixed(0)}%`, sub: `was ${p.before.volume_lf_pct.toFixed(0)}%` },
          { label: "Avg truck wait", value: `${d.before.avg_wait_min.toFixed(1)} → ${d.after.avg_wait_min.toFixed(1)} min`, sub: `P90 ${d.before.p90_wait_min.toFixed(0)} → ${d.after.p90_wait_min.toFixed(0)} min`, tone: "teal" },
          { label: `Hours with P90 wait > ${d.wait_alert_min} min`, value: `${d.before.alert_hours} → ${d.after.alert_hours}`, sub: `${d.docks} docks, simulated`, tone: d.after.alert_hours > 0 ? "claret" : "neutral" },
        ]}
      />

      {/* 1. Slotting */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
        <Card
          className="min-w-0"
          title={`Slotting by next flight cuts urgent-pick travel by ${s.urgent_travel_reduction_pct.toFixed(0)}%`}
          subtitle={`${s.n_stored} stored shipments, ${s.n_urgent} flying within ${s.urgent_hours}h. Sort by time to next flight, then give the most urgent the nearest free slot.`}
        >
          <UrgentByZoneChart s={s} />
          <Note>
            Urgent shipments in zone A: {s.before.urgent_in_A_pct.toFixed(0)}% → {s.after.urgent_in_A_pct.toFixed(0)}%. Travel = round trip from slot to the
            build-up area. Across all {s.n_stored} picks, travel falls {s.total_travel_reduction_pct.toFixed(0)}% ({(s.before.travel_total_m / 1000).toFixed(1)} →{" "}
            {(s.after.travel_total_m / 1000).toFixed(1)} km), since only a few far slots are freed.
          </Note>
        </Card>

        <Card className="min-w-0" title="Where each urgency band ends up" subtitle="Shipments per zone and time-to-flight band, before → after.">
          <TableWrap>
            <table className="w-full min-w-[420px] text-sm">
              <thead>
                <tr className="border-b border-line text-left text-xs text-muted">
                  <th className="py-1.5 pr-3 font-medium">Zone</th>
                  {[...new Set(s.matrix.map((m) => m.bucket))].map((b) => (
                    <th key={b} className="py-1.5 pr-3 text-right font-medium">{b} to flight</th>
                  ))}
                </tr>
              </thead>
              <tbody className="tabular-nums">
                {s.zones.map((z) => (
                  <tr key={z.zone} className="border-b border-line last:border-0">
                    <td className="py-1.5 pr-3">
                      <span className="font-medium">Zone {z.zone}</span>
                      <span className="sr-only"> – </span>
                      <span className="block text-xs text-muted">{z.slots} slots · {z.dist_min}–{z.dist_max} m</span>
                    </td>
                    {s.matrix.filter((m) => m.zone === z.zone).map((m) => (
                      <td key={m.bucket} className="py-1.5 pr-3 text-right">
                        <span className="text-muted">{m.before}</span> → <span className="font-semibold">{m.after}</span>
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </TableWrap>
          <Note>
            Before: shipments are put away in whichever slot is free when they arrive, so urgency and distance are unrelated. After: an O(n log n) sort,
            easy to run at every put-away. A fuller version would also re-slot cargo as flights change.
          </Note>
        </Card>
      </div>

      {/* 2. ULD packing */}
      <Card
        title={
          uldSaved > 0
            ? `Packing largest pieces first saves ${uldSaved} ULD${uldSaved > 1 ? "s" : ""} (${p.before.ulds} → ${p.after.ulds})${p.after.ulds === p.lower_bound ? ", matching the theoretical minimum" : ""}`
            : `Arrival-order packing already hits ${p.after.ulds} ULDs; sorting adds no saving on this mix`
        }
        subtitle={`${p.n_pieces} pieces (${p.total_volume_m3.toFixed(0)} m³, ${(p.total_kg / 1000).toFixed(1)} t) onto ${p.uld.type} pallets: ${p.uld.volume_m3} m³ usable, ${p.uld.max_kg.toLocaleString("en-US")} kg max.`}
      >
        <div className="grid grid-cols-1 gap-5 lg:grid-cols-3">
          <div className="min-w-0 lg:col-span-2">
            <UldFillChart p={p} />
          </div>
          <div className="min-w-0">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-line text-left text-xs text-muted">
                  <th className="py-1.5 font-medium" />
                  <th className="py-1.5 text-right font-medium">Before</th>
                  <th className="py-1.5 text-right font-medium">After</th>
                </tr>
              </thead>
              <tbody className="tabular-nums">
                {[
                  ["ULDs used", p.before.ulds, p.after.ulds, (x: number) => `${x}`],
                  ["Volume load factor", p.before.volume_lf_pct, p.after.volume_lf_pct, (x: number) => `${x.toFixed(0)}%`],
                  ["Weight load factor", p.before.weight_lf_pct, p.after.weight_lf_pct, (x: number) => `${x.toFixed(0)}%`],
                ].map(([k, b, a, f]) => (
                  <tr key={k as string} className="border-b border-line last:border-0">
                    <td className="py-1.5">{k as string}</td>
                    <td className="py-1.5 text-right text-muted">{(f as (x: number) => string)(b as number)}</td>
                    <td className="py-1.5 text-right font-semibold">{(f as (x: number) => string)(a as number)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <Note>
              Greedy first-fit: each piece goes into the first ULD with room in both volume and weight. &ldquo;After&rdquo; sorts pieces by their
              dominant size (the larger of their volume share and weight share of a ULD) so awkward big pieces are placed while there is still room, and
              small pieces fill the gaps. Lower bound = total volume ÷ ULD volume, rounded up ({p.lower_bound}). Volume binds here; weight load factor stays
              near 50% (typical of general cargo). {p.n_nonstack} non-stackable pieces count at {p.nonstack_factor}× volume for the wasted space above
              them.
            </Note>
          </div>
        </div>
      </Card>

      {/* 3. Truck docks */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
        <Card
          className="min-w-0"
          title={`Appointment slots cut average truck wait by ${waitCut.toFixed(0)}% and clear ${d.before.alert_hours - d.after.alert_hours} of ${d.before.alert_hours} alert hours`}
          subtitle={`Discrete-event simulation, ${d.n_days} days, ${d.docks} docks, ${d.service_min} min mean dock time, ~${d.trucks_per_day.toFixed(0)} trucks/day. Claret line: ${d.wait_alert_min}-minute P90 alert.`}
        >
          <DockWaitChart hours={d.hours} alertMin={d.wait_alert_min} />
        </Card>
        <Card
          className="min-w-0"
          title={`Smoothing caps arrivals at ${d.appt_cap} trucks/h, below the docks' ${(d.docks * mu).toFixed(1)}/h`}
          subtitle="Same trucks per day; the peaks are moved into nearby hours with spare capacity (earlier first)."
        >
          <ArrivalsChart hours={d.hours} capacity={d.docks * mu} />
          <Note>
            Before: forwarders arrive when it suits them, so late morning and the afternoon cut-off exceed dock capacity and queues build. After: an
            hourly appointment cap. Another option is adding a dock, which you can test below.
          </Note>
        </Card>
      </div>

      <Card
        title={
          erlang.unstableBefore > 0
            ? `With ${nDocks} docks, walk-in peaks exceed capacity in ${erlang.unstableBefore} hour${erlang.unstableBefore > 1 ? "s" : ""}; appointments ${
                erlang.unstableAfter
                  ? `still overload ${erlang.unstableAfter}`
                  : "remove the overload in every hour"
              }`
            : `With ${nDocks} docks, average wait is ${fmtWait(erlang.avgBefore)} walk-in vs ${fmtWait(erlang.avgAfter)} with appointments`
        }
        subtitle="What-if: Erlang C (M/M/c) analytic approximation per hour, recalculated in your browser. It assumes steady state and exponential dock times, so it reads more pessimistic than the simulation above."
      >
        <div className="grid grid-cols-1 gap-5 lg:grid-cols-3">
          <div className="min-w-0">
            <label htmlFor="docks" className="flex items-center justify-between text-sm font-medium">
              Docks open <span className="tabular-nums">{nDocks}</span>
            </label>
            <input
              id="docks"
              type="range"
              min={4}
              max={10}
              step={1}
              value={nDocks}
              onChange={(e) => setNDocks(Number(e.target.value))}
              className="mt-2 w-full accent-teal"
            />
            <dl className="mt-3 grid grid-cols-2 gap-2 text-center">
              {[
                ["Avg wait, walk-in", fmtWait(erlang.avgBefore)],
                ["Avg wait, appts", fmtWait(erlang.avgAfter)],
                [`P90 > ${d.wait_alert_min}m hrs, walk-in`, `${erlang.alertBefore}`],
                [`P90 > ${d.wait_alert_min}m hrs, appts`, `${erlang.alertAfter}`],
              ].map(([k, v]) => (
                <div key={k} className="rounded-lg bg-canvas p-2">
                  <dt className="text-xs text-muted">{k}</dt>
                  <dd className="text-base font-semibold tabular-nums">{v}</dd>
                </div>
              ))}
            </dl>
            {(erlang.unstableBefore > 0 || erlang.unstableAfter > 0) && (
              <p className="mt-3 rounded-lg bg-claret-soft p-2 text-xs text-ink">
                <span aria-hidden>■ </span>Unstable hours: arrivals ≥ dock capacity, so the queue grows all hour. These are plotted at the {WAIT_CAP}-minute cap.
              </p>
            )}
          </div>
          <div className="min-w-0 lg:col-span-2">
            <ErlangChart data={erlang.rows} cap={WAIT_CAP} />
          </div>
        </div>
      </Card>

      <p className="text-xs text-muted">Synthetic sample data · seed {data.meta.seed}. Distances, ULD limits and dock times are illustrative assumptions.</p>
    </div>
  );
}
