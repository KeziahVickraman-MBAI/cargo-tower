/**
 * Simulated agent workflow: from an Act alert to a draft response.
 *
 * This is NOT a live AI agent. It is a deterministic walk through the steps in
 * the Approach note, computed from the synthetic data, to show what each agent
 * would hand the duty manager:
 *
 *   1. Roster agent    - who on standby can cover the staff gap (skills + rest rule)
 *   2. Documents agent - which affected shipments are missing documents, and a
 *                        draft request to each forwarder
 *   3. Airline agent   - a pre-alert to each airline with cargo at risk
 *   4. Duty manager    - one summary to approve; nothing is "sent" without it
 *
 * Same inputs -> same drafts, so the demo is explainable line by line.
 */
import type { Meta, StandbyStaff, UpcomingShipment } from "./types";
import type { Alert } from "./scenarios";
import { fmtDayHour, hourOf } from "./format";

/** Shipments that land this many hours before a window still need handling inside it. */
export const LEAD_HOURS = 2;

export interface RosterDraft {
  shift: string;
  gap: number;
  neededSkills: string[];
  poolSize: number; // standby staff rostered for this shift
  eligibleCount: number; // of those, callable under the rest rule
  selected: (StandbyStaff & { why: string })[];
  excluded: { id: string; reason: string }[];
  shortfall: number;
  message: string;
}

export interface DocRequest {
  forwarder: string;
  items: { id: string; docs: string[]; arrival: string }[];
  message: string;
}

export interface PreAlert {
  airline: string;
  items: UpcomingShipment[];
  message: string;
}

export interface DraftResponse {
  window: string;
  affected: UpcomingShipment[];
  roster: RosterDraft;
  docRequests: DocRequest[];
  preAlerts: PreAlert[];
  atRiskThreshold: number;
}

function shiftName(ts: string, meta: Meta): string {
  const h = hourOf(ts);
  const s = meta.shifts.find((x) => (x.start < x.end ? h >= x.start && h < x.end : h >= x.start || h < x.end));
  return s?.name ?? "Day";
}

/** ISO "YYYY-MM-DDTHH:MM" minus n hours (string arithmetic, timezone-free). */
function minusHours(ts: string, n: number): string {
  const [d, t] = ts.split("T");
  const [y, m, day] = d.split("-").map(Number);
  const ms = Date.UTC(y, m - 1, day, Number(t.slice(0, 2))) - n * 3_600_000;
  return new Date(ms).toISOString().slice(0, 16);
}

export function draftResponse(
  alert: Alert,
  upcoming: UpcomingShipment[],
  standby: StandbyStaff[],
  minRest: number,
  meta: Meta,
  threshold: number,
): DraftResponse {
  // ---- Affected shipments: landing from LEAD_HOURS before the window to its last hour.
  const from = minusHours(alert.start, LEAD_HOURS);
  const affected = upcoming
    .filter((s) => s.arrival >= from && s.arrival <= alert.end)
    .sort((a, b) => b.risk - a.risk);

  // ---- 1. Roster: cover the gap at the worst hour from that shift's standby list.
  const shift = shiftName(alert.worstTs, meta);
  const needed = new Set<string>();
  if (affected.some((s) => s.product === "Dangerous goods")) needed.add("DG-certified");
  if (affected.some((s) => s.product === "Pharma" || s.product === "Perishable")) needed.add("Cold chain");
  const neededSkills = [...needed];

  const pool = standby.filter((p) => p.shift === shift);
  const excluded = pool
    .filter((p) => p.rest_h < minRest)
    .map((p) => ({ id: p.id, reason: `Only ${p.rest_h}h since last shift (rest rule: ${minRest}h)` }));
  const eligible = pool
    .filter((p) => p.rest_h >= minRest)
    .map((p) => ({ ...p, match: p.skills.filter((k) => needed.has(k)).length }))
    // Priority: skills this window needs, then the best-rested, then ID (stable).
    .sort((a, b) => b.match - a.match || b.rest_h - a.rest_h || a.id.localeCompare(b.id));
  const selected = eligible.slice(0, alert.staffGap).map(({ match, ...p }) => ({
    ...p,
    why: match ? `Has ${p.skills.filter((k) => needed.has(k)).join(", ")}` : p.skills.length ? p.skills.join(", ") : "General handling",
  }));
  const shortfall = Math.max(0, alert.staffGap - selected.length);
  const rosterMsg =
    `Standby call-in, ${shift} shift, for ${alert.window}: please confirm availability within 30 minutes. ` +
    `Report to the import breakdown supervisor. Reason: forecast utilisation ${(alert.peakUtil * 100).toFixed(0)}% (Act).`;

  // ---- 2. Documents: missing paperwork on affected shipments, grouped by forwarder.
  const byForwarder = new Map<string, DocRequest["items"]>();
  affected
    .filter((s) => s.docs_missing.length)
    .forEach((s) => {
      const list = byForwarder.get(s.forwarder) ?? [];
      list.push({ id: s.id, docs: s.docs_missing, arrival: s.arrival });
      byForwarder.set(s.forwarder, list);
    });
  const docRequests: DocRequest[] = [...byForwarder.entries()]
    .sort((a, b) => b[1].length - a[1].length || a[0].localeCompare(b[0]))
    .map(([forwarder, items]) => ({
      forwarder,
      items,
      message:
        `Dear ${forwarder}, ${items.length === 1 ? "one shipment" : `${items.length} shipments`} landing during a peak window ` +
        `(${alert.window}) ${items.length === 1 ? "is" : "are"} missing documents: ` +
        items.map((i) => `${i.id.replace("AWB ", "")} (${i.docs.join(", ")})`).join("; ") +
        `. Please send them before ${fmtDayHour(items.map((i) => i.arrival).sort()[0])} so the cargo is not held.`,
    }));

  // ---- 3. Airline pre-alerts: shipments at or above the risk threshold, grouped by airline.
  const atRisk = affected.filter((s) => s.risk >= threshold);
  const byAirline = new Map<string, UpcomingShipment[]>();
  atRisk.forEach((s) => byAirline.set(s.airline, [...(byAirline.get(s.airline) ?? []), s]));
  const preAlerts: PreAlert[] = [...byAirline.entries()]
    .sort((a, b) => b[1].length - a[1].length || a[0].localeCompare(b[0]))
    .map(([airline, items]) => ({
      airline,
      items,
      message:
        `Pre-alert to ${airline}: the terminal expects congestion during ${alert.window} (forecast ${(alert.peakUtil * 100).toFixed(0)}% of capacity). ` +
        `${items.length === 1 ? "One of your shipments is" : `${items.length} of your shipments are`} at elevated delay risk: ` +
        items.map((s) => `${s.id.replace("AWB ", "")} (${(s.risk * 100).toFixed(0)}%)`).join(", ") +
        `. We are adding staff and will prioritise time-critical cargo; next update one hour before the window.`,
    }));

  return {
    window: alert.window,
    affected,
    roster: { shift, gap: alert.staffGap, neededSkills, poolSize: pool.length, eligibleCount: eligible.length, selected, excluded, shortfall, message: rosterMsg },
    docRequests,
    preAlerts,
    atRiskThreshold: threshold,
  };
}
