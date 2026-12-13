"use client";
/**
 * Page 2: Forecasting and manpower planning.
 *
 * State: three what-if levers (productivity, absence, dwell days). Everything
 * downstream (staff needed, roster gap, warehouse days-to-congestion) is
 * recomputed in the browser from the exported Holt-Winters forecast.
 */
import { useMemo, useState } from "react";
import { planShifts, projectWarehouse, type Levers } from "@/lib/manpower";
import { fmtAsOf, fmtDate, fmtDayHour } from "@/lib/format";
import type { ManpowerData, ShiftName } from "@/lib/types-manpower";
import { Card, KpiRow, Note, PageHeader, TableWrap, WhyItMatters } from "../ui";
import { BacktestChart, StaffChart, WarehouseChart, WorkloadChart, type ShiftSummary } from "./ManpowerCharts";

function Slider({
  id, label, value, min, max, step, format, onChange,
}: {
  id: string; label: string; value: number; min: number; max: number; step: number;
  format: (v: number) => string; onChange: (v: number) => void;
}) {
  return (
    <div>
      <label htmlFor={id} className="flex items-center justify-between text-sm font-medium">
        {label} <span className="tabular-nums">{format(value)}</span>
      </label>
      <input
        id={id} type="range" min={min} max={max} step={step} value={value}
        onChange={(e) => onChange(Number(e.target.value))}
        className="mt-2 w-full accent-teal"
      />
    </div>
  );
}

export default function Manpower({ data }: { data: ManpowerData }) {
  const defaults: Levers = { productivity: data.planning.productivity, absence: data.planning.absence, dwell: data.warehouse.dwell_days };
  const [levers, setLevers] = useState<Levers>(defaults);
  const set = (k: keyof Levers) => (v: number) => setLevers((l) => ({ ...l, [k]: v }));

  const plan = useMemo(() => planShifts(data, levers), [data, levers]);
  const wh = useMemo(() => projectWarehouse(data, levers), [data, levers]);

  // ---- Summaries ----
  const order = data.planning.shift_order;
  const byShift: ShiftSummary[] = order.map((s) => {
    const rows = plan.filter((p) => p.shift === s);
    return {
      shift: s,
      avgNeeded: rows.reduce((a, r) => a + r.needed, 0) / rows.length,
      peakNeeded: Math.max(...rows.map((r) => r.needed)),
      available: rows[0].available,
      shortShifts: rows.filter((r) => r.gap > 0).length,
    };
  });
  const short = plan.filter((p) => p.gap > 0);
  const worst = plan.reduce((a, b) => (b.gap > a.gap ? b : a));
  const peakLoad = plan.reduce((a, b) => (b.workload > a.workload ? b : a));
  const shortStaffShifts = short.reduce((a, r) => a + r.gap * data.planning.shift_hours, 0); // staff-hours of overtime needed
  const worstShift = [...byShift].sort((a, b) => b.shortShifts - a.shortShifts)[0];
  // Shift with the highest average forecast workload (stated in the chart title).
  const heaviest = order
    .map((sh) => ({ sh, avg: plan.filter((p) => p.shift === sh).reduce((t, r) => t + r.workload, 0) / plan.filter((p) => p.shift === sh).length }))
    .sort((a, b) => b.avg - a.avg)[0];
  const bt = data.backtest;
  const imp = bt.metrics.mae_improvement_pct;
  const wHouse = data.warehouse;
  const changed = levers.productivity !== defaults.productivity || levers.absence !== defaults.absence || levers.dwell !== defaults.dwell;

  // Gap table: one row per shift-day (starts 06:00), columns Day/Evening/Night.
  const days: { day: string; cells: Partial<Record<ShiftName, (typeof plan)[number]>> }[] = [];
  plan.forEach((p) => {
    // A Night shift starting 22:00 belongs to the shift-day that began at 06:00 the same date.
    const key = p.start.slice(0, 10);
    let row = days.find((d) => d.day === key);
    if (!row) days.push((row = { day: key, cells: {} }));
    row.cells[p.shift] = p;
  });

  const staffTitle =
    worstShift.shortShifts > 0
      ? `${worstShift.shift} shift is short-staffed on ${worstShift.shortShifts} of 14 days, needing up to ${byShift.find((b) => b.shift === worstShift.shift)!.peakNeeded} staff vs ${worstShift.available} available`
      : "Every shift is covered at 90% target utilisation over the next 14 days";
  const whTitle =
    wh.daysToCongestion !== null
      ? `Import warehouse crosses ${wHouse.congestion_line * 100}% full in ${wh.daysToCongestion} day${wh.daysToCongestion > 1 ? "s" : ""} at a ${levers.dwell.toFixed(1)}-day dwell`
      : `Import warehouse stays below ${wHouse.congestion_line * 100}% for 14 days at a ${levers.dwell.toFixed(1)}-day dwell`;

  return (
    <div className="space-y-5">
      <PageHeader
        title="Forecasting & manpower planning"
        subtitle={`14-day shift-level workload forecast from ${fmtDate(data.meta.as_of)}, turned into staff needed at ${data.planning.target_util * 100}% target utilisation, the roster gap, and warehouse days-to-congestion.`}
      />
      <WhyItMatters section="why-this-matters-now" linkText="Why productivity is the margin lever">
        Margin targets depend on handling more cargo without adding people at the same rate. Turning a two-week workload forecast into a shift-by-shift staffing need shows where overtime and standby crews are really needed, and where they are not.
      </WhyItMatters>

      <KpiRow
        items={[
          { label: "Peak shift workload", value: `${peakLoad.workload.toFixed(0)} t`, sub: `${fmtDayHour(peakLoad.start)} ${peakLoad.shift}`, tone: "teal" },
          { label: "Short-staffed shifts", value: `${short.length} / ${plan.length}`, sub: `${shortStaffShifts} overtime staff-hours`, tone: short.length ? "claret" : "neutral" },
          { label: "Largest roster gap", value: worst.gap > 0 ? `+${worst.gap}` : "0", sub: worst.gap > 0 ? `${fmtDayHour(worst.start)} ${worst.shift}` : "No gap", tone: worst.gap > 0 ? "claret" : "neutral" },
          {
            label: "Days to congestion",
            value: wh.daysToCongestion !== null ? `${wh.daysToCongestion}` : "14+",
            sub: `Now ${((wHouse.stock_now_t / wHouse.capacity_t) * 100).toFixed(0)}% full`,
            tone: wh.daysToCongestion !== null ? "claret" : "neutral",
          },
          { label: "Forecast MAE vs naive", value: `${imp >= 0 ? "−" : "+"}${Math.abs(imp).toFixed(0)}%`, sub: `${bt.metrics.holt_winters.mae.toFixed(0)} vs ${bt.metrics.seasonal_naive.mae.toFixed(0)} t/shift`, tone: "teal" },
        ]}
      />

      {/* What-if levers: one row above the charts they control */}
      <section aria-label="Planning levers" className="rounded-xl border border-line bg-surface p-4">
        <div className="mb-3 flex items-baseline justify-between gap-2">
          <h2 className="text-sm font-semibold">What-if levers</h2>
          {changed && (
            <button type="button" className="text-xs font-medium text-teal underline" onClick={() => setLevers(defaults)}>
              Reset
            </button>
          )}
        </div>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
          <Slider id="prod" label="Productivity (t per staff-hour)" value={levers.productivity} min={0.7} max={1.3} step={0.05} format={(v) => v.toFixed(2)} onChange={set("productivity")} />
          <Slider id="abs" label="Unplanned absence" value={levers.absence} min={0} max={0.2} step={0.01} format={(v) => `${(v * 100).toFixed(0)}%`} onChange={set("absence")} />
          <Slider id="dwell" label="Import dwell time (days)" value={levers.dwell} min={2} max={5} step={0.1} format={(v) => v.toFixed(1)} onChange={set("dwell")} />
        </div>
      </section>

      <Card
        title={`Workload peaks at ${peakLoad.workload.toFixed(0)} t on the ${fmtDayHour(peakLoad.start)} ${peakLoad.shift} shift; ${heaviest.sh} shifts carry the heaviest load (avg ${heaviest.avg.toFixed(0)} t)`}
        subtitle="Tonnes handled per 8-hour shift: last 2 weeks actual, then the Holt-Winters forecast. Shaded: 80% band from backtest residuals."
      >
        <WorkloadChart d={data} />
      </Card>

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
        <Card
          className="min-w-0"
          title={staffTitle}
          subtitle={`Staff needed = workload ÷ (${data.planning.shift_hours}h × ${levers.productivity.toFixed(2)} t/staff-hour × ${data.planning.target_util * 100}%). Available = roster × (1 − ${(levers.absence * 100).toFixed(0)}% absence).`}
        >
          <StaffChart rows={byShift} />
        </Card>
        <Card
          className="min-w-0"
          title={whTitle}
          subtitle={`Stock tomorrow = stock today + import inflow (${(wHouse.import_share * 100).toFixed(0)}% of forecast tonnes) − stock ÷ dwell days. Capacity ${wHouse.capacity_t.toFixed(0)} t.`}
        >
          <WarehouseChart points={wh.points} line={wHouse.congestion_line} />
          <Note>
            If inflow held at the 14-day average, stock would settle near {wh.steadyState.toFixed(0)} t (
            {((wh.steadyState / wHouse.capacity_t) * 100).toFixed(0)}% of capacity): inflow × dwell. Cutting dwell time is the fastest lever,
            e.g. with consignee collection reminders or by moving cargo to off-airport storage.
          </Note>
        </Card>
      </div>

      <Card
        title={short.length ? `${short.length} shifts need cover: ${shortStaffShifts} overtime staff-hours over 14 days` : "No roster gaps over the next 14 days"}
        subtitle="Needed / available per shift. Shaded cells are short (gap shown in brackets). The P90 column shows staff needed if workload hits the top of the band."
      >
        <TableWrap>
          <table className="w-full min-w-[620px] text-sm">
            <thead>
              <tr className="border-b border-line text-left text-xs text-muted">
                <th className="py-2 pr-3 font-medium">Day</th>
                {order.map((s) => (
                  <th key={s} className="py-2 pr-3 text-right font-medium">
                    {s} <span className="font-normal">({s === "Day" ? "06–14" : s === "Evening" ? "14–22" : "22–06"})</span>
                  </th>
                ))}
                <th className="py-2 text-right font-medium">Peak P90 need</th>
              </tr>
            </thead>
            <tbody className="tabular-nums">
              {days.map((d) => (
                <tr key={d.day} className="border-b border-line last:border-0">
                  <td className="py-1.5 pr-3 whitespace-nowrap">{fmtDate(`${d.day}T00:00`)}</td>
                  {order.map((s) => {
                    const c = d.cells[s];
                    if (!c) return <td key={s} className="py-1.5 pr-3 text-right text-muted">–</td>;
                    return (
                      <td key={s} className={`py-1.5 pr-3 text-right ${c.gap > 0 ? "bg-claret-soft font-semibold text-claret" : ""}`}>
                        {c.needed} / {c.available}
                        {c.gap > 0 && <span className="ml-1">(+{c.gap})</span>}
                      </td>
                    );
                  })}
                  <td className="py-1.5 text-right text-muted">
                    {Math.max(...Object.values(d.cells).map((c) => c!.neededHi))}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </TableWrap>
        <Note>The first row is the night shift that started at 22:00 on the evening before the forecast date.</Note>
      </Card>

      <Card
        title={
          imp > 0
            ? `Holt-Winters cuts shift-level forecast error by ${imp.toFixed(0)}% vs repeating last week`
            : `Holt-Winters does not beat repeating last week (${imp.toFixed(0)}%)`
        }
        subtitle={`Rolling backtest: ${bt.n_origins} origins, 7 days apart, each forecasting ${bt.horizon_days} days (42 shifts). Chart: the newest window.`}
      >
        <div className="grid grid-cols-1 gap-5 lg:grid-cols-5">
          <div className="min-w-0 lg:col-span-3">
            <BacktestChart d={data} />
          </div>
          <div className="min-w-0 lg:col-span-2">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-line text-left text-xs text-muted">
                  <th className="py-1.5 font-medium">Model</th>
                  <th className="py-1.5 text-right font-medium">MAE (t/shift)</th>
                  <th className="py-1.5 text-right font-medium">MAPE</th>
                </tr>
              </thead>
              <tbody className="tabular-nums">
                {[
                  ["Holt-Winters (damped trend, weekly season)", bt.metrics.holt_winters],
                  ["Seasonal naive (last week)", bt.metrics.seasonal_naive],
                ].map(([name, m]) => {
                  const s = m as { mae: number; mape: number };
                  return (
                    <tr key={name as string} className="border-b border-line last:border-0">
                      <td className="py-1.5 pr-2">{name as string}</td>
                      <td className="py-1.5 text-right">{s.mae.toFixed(1)}</td>
                      <td className="py-1.5 text-right">{s.mape.toFixed(1)}%</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
            <Note>
              80% band: nominal {bt.band.nominal_pct}%, empirical coverage{" "}
              <strong className="text-ink">{bt.band.empirical_coverage_pct.toFixed(0)}%</strong> on {bt.band.n_eval_points} held-out shifts.{" "}
              {bt.band.method}
            </Note>
          </div>
        </div>
      </Card>

      <p className="text-xs text-muted">
        {fmtAsOf(data.meta.as_of)} · synthetic sample data, seed {data.meta.seed} · roster: Day {data.planning.roster.Day}, Evening{" "}
        {data.planning.roster.Evening}, Night {data.planning.roster.Night}.
      </p>
    </div>
  );
}
