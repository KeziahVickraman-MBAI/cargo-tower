/**
 * Browser-side what-if engine for the early-warning page.
 *
 * Python exports the base 48h forecast (point + 80% band) and the planned
 * roster. Everything here is simple arithmetic on those numbers, so it runs
 * instantly in the browser and needs no Python on the server:
 *
 *   1. apply scenario multipliers to volume and/or staff
 *   2. capacity     = staff x productivity            (tonnes/hour)
 *   3. utilisation  = volume / capacity
 *   4. backlog(t)   = max(0, backlog(t-1) + volume(t) - capacity(t))
 *   5. tier         = Watch >= 85%, Warning >= 95%, Act >= 105%
 *   6. alerts       = consecutive hours at Watch or above, merged into windows,
 *                     each with drivers and a playbook action sized to the gap
 */
import type { ForecastRow, Meta, Tier } from "./types";
import { fmtDayHour, fmtHour, hourOf } from "./format";

export interface Scenario {
  lateSurge: boolean; // late-arriving flights pile into the evening/night bank
  peak: boolean; // peak-season uplift on all volume
  absenteeism: boolean; // unplanned absence reduces staff on the floor
  weather: boolean; // afternoon storm holds flights, cargo arrives later in a burst
}

export const NO_SCENARIO: Scenario = { lateSurge: false, peak: false, absenteeism: false, weather: false };

/** Scenario assumptions, kept in one place so they are easy to explain/tune. */
export const ASSUMPTIONS = {
  lateSurge: { label: "Late-flight surge", detail: "+25% volume 19:00-02:59 (delayed flights land in the night bank)", factor: 1.25 },
  peak: { label: "Peak season", detail: "+10% volume on every hour", factor: 1.1 },
  absenteeism: { label: "Absenteeism", detail: "-12% staff on every shift", factor: 0.88 },
  weather: { label: "Weather disruption", detail: "Day 1 13:00-17:59 volume -45%, held cargo lands 18:00-22:59", factor: 0.55 },
} as const;

/** Day-1 storm window and the release window that follows it (hour offsets
 *  from the forecast start, which is 00:00). */
const STORM = { from: 13, to: 18 }; // [13, 18)
const RELEASE = { from: 18, to: 23 }; // [18, 23)

export interface HourState {
  ts: string;
  label: string;
  volume: number;
  lo: number;
  hi: number;
  staff: number;
  capacity: number;
  util: number;
  utilHi: number; // utilisation at the 90th percentile volume
  backlog: number; // tonnes carried into the next hour
  tier: Tier;
  flights: number;
  drivers: string[]; // scenario drivers that touched this hour
}

export function tierFor(util: number, t: Meta["tiers"]): Tier {
  if (util >= t.act) return "act";
  if (util >= t.warning) return "warning";
  if (util >= t.watch) return "watch";
  return "ok";
}

const TIER_RANK: Record<Tier, number> = { ok: 0, watch: 1, warning: 2, act: 3 };

/** Step 1-5: recompute hourly volume, capacity, utilisation, backlog, tier. */
export function simulate(rows: ForecastRow[], s: Scenario, meta: Meta): HourState[] {
  // Volume multiplier per hour (applied to point forecast AND band, since
  // scenarios scale the whole distribution).
  const mult = rows.map(() => 1);
  const drivers: string[][] = rows.map(() => []);

  rows.forEach((r, i) => {
    const h = hourOf(r.ts);
    if (s.peak) {
      mult[i] *= ASSUMPTIONS.peak.factor;
      drivers[i].push("Peak season +10%");
    }
    if (s.lateSurge && (h >= 19 || h < 3)) {
      mult[i] *= ASSUMPTIONS.lateSurge.factor;
      drivers[i].push("Late-flight surge +25%");
    }
  });

  if (s.weather) {
    // Volume is MOVED, not lost: what the storm holds back is released later.
    let held = 0;
    for (let i = STORM.from; i < STORM.to; i++) {
      held += rows[i].forecast * mult[i] * (1 - ASSUMPTIONS.weather.factor);
      mult[i] *= ASSUMPTIONS.weather.factor;
      drivers[i].push("Storm: flights held");
    }
    const span = RELEASE.to - RELEASE.from;
    for (let i = RELEASE.from; i < RELEASE.to; i++) {
      const extra = held / span; // tonnes added this hour
      mult[i] = (rows[i].forecast * mult[i] + extra) / rows[i].forecast;
      drivers[i].push("Held weather cargo arriving");
    }
  }

  let backlog = 0;
  return rows.map((r, i) => {
    const volume = r.forecast * mult[i];
    const staff = s.absenteeism ? Math.round(r.staff * ASSUMPTIONS.absenteeism.factor) : r.staff;
    if (s.absenteeism) drivers[i].push("Absenteeism -12% staff");
    const capacity = staff * r.productivity;
    const util = volume / capacity;
    backlog = Math.max(0, backlog + volume - capacity);
    return {
      ts: r.ts,
      label: fmtDayHour(r.ts),
      volume,
      lo: r.lo * mult[i],
      hi: r.hi * mult[i],
      staff,
      capacity,
      util,
      utilHi: (r.hi * mult[i]) / capacity,
      backlog,
      tier: tierFor(util, meta.tiers),
      flights: r.scheduled_flights,
      drivers: drivers[i],
    };
  });
}

export interface Alert {
  start: string;
  end: string; // last hour in window (inclusive)
  window: string; // human label
  hours: number;
  worstTs: string; // the hour with the highest utilisation (the gap is sized here)
  tier: Tier;
  peakUtil: number;
  peakUtilHi: number;
  overTonnes: number; // volume above capacity inside the window
  backlogEnd: number;
  staffGap: number; // extra staff needed at the worst hour to get back under Watch
  drivers: string[];
  action: string;
}

/** Step 6: merge consecutive at-risk hours into alert windows and size the
 *  playbook action to the gap. */
export function buildAlerts(hours: HourState[], meta: Meta): Alert[] {
  const alerts: Alert[] = [];
  let i = 0;
  while (i < hours.length) {
    if (hours[i].tier === "ok") {
      i++;
      continue;
    }
    let j = i;
    while (j + 1 < hours.length && hours[j + 1].tier !== "ok") j++;
    const win = hours.slice(i, j + 1);
    const worst = win.reduce((a, b) => (b.util > a.util ? b : a));
    const tier = win.reduce<Tier>((t, h) => (TIER_RANK[h.tier] > TIER_RANK[t] ? h.tier : t), "ok");
    const carriedIn = i > 0 ? hours[i - 1].backlog : 0;

    // Staff needed at the worst hour so utilisation falls to the Watch line
    // (85%), counting backlog carried in as extra work for that hour.
    const prod = worst.capacity / worst.staff;
    const staffGap = Math.max(1, Math.ceil((worst.volume + carriedIn) / (meta.tiers.watch * prod) - worst.staff));

    const drivers = new Set<string>();
    const maxFlights = Math.max(...win.map((h) => h.flights));
    if (maxFlights >= 2) drivers.add(`Flight bank: ${maxFlights} freighters/hour`);
    win.forEach((h) => h.drivers.forEach((d) => drivers.add(d)));
    if (carriedIn > 0.5) drivers.add(`Backlog carried in: ${carriedIn.toFixed(0)} t`);
    if (worst.utilHi >= meta.tiers.act && tier !== "act") drivers.add(`P90 volume would reach ${(worst.utilHi * 100).toFixed(0)}%`);

    const hrs = win.length;
    const action =
      tier === "act"
        ? `Activate surge playbook: +${staffGap} staff (overtime + redeploy from export build-up) for ${hrs}h, defer non-priority build-up, ask ramp control to re-sequence arrivals`
        : tier === "warning"
          ? `Call in ${staffGap} overtime staff for ${hrs}h; prioritise express & pharma breakdown`
          : `Pre-alert duty manager; put ${staffGap} staff on standby list`;

    alerts.push({
      start: win[0].ts,
      end: win[win.length - 1].ts,
      window: `${fmtDayHour(win[0].ts)}–${fmtHour(nextHour(win[win.length - 1].ts))}`,
      hours: hrs,
      worstTs: worst.ts,
      tier,
      peakUtil: worst.util,
      peakUtilHi: worst.utilHi,
      overTonnes: win.reduce((s, h) => s + Math.max(0, h.volume - h.capacity), 0),
      backlogEnd: win[win.length - 1].backlog,
      staffGap,
      drivers: [...drivers],
      action,
    });
    i = j + 1;
  }
  // Most severe first: highest tier, then highest peak utilisation.
  return alerts.sort((a, b) => TIER_RANK[b.tier] - TIER_RANK[a.tier] || b.peakUtil - a.peakUtil);
}

function nextHour(ts: string): string {
  const h = (hourOf(ts) + 1) % 24;
  return `${ts.slice(0, 11)}${String(h).padStart(2, "0")}:00`;
}

/** Precision / recall of the delay-risk model at a given score threshold,
 *  recomputed from the exported test-set scores and true labels. */
export function precisionRecall(scores: number[], labels: number[], threshold: number) {
  let tp = 0, fp = 0, fn = 0;
  for (let k = 0; k < scores.length; k++) {
    const flagged = scores[k] >= threshold;
    if (flagged && labels[k] === 1) tp++;
    else if (flagged) fp++;
    else if (labels[k] === 1) fn++;
  }
  return {
    tp, fp, fn,
    flagged: tp + fp,
    precision: tp + fp === 0 ? 0 : tp / (tp + fp),
    recall: tp + fn === 0 ? 0 : tp / (tp + fn),
  };
}
