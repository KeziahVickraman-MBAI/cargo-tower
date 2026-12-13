/**
 * Formatting helpers.
 *
 * Timestamps arrive as "YYYY-MM-DDTHH:MM" in terminal local time. We format
 * them by reading the string parts directly (never via the browser's local
 * timezone), so the server render and the browser render always match.
 */

const DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

function parts(ts: string) {
  const [d, t] = ts.split("T");
  const [y, m, day] = d.split("-").map(Number);
  // Date.UTC gives a timezone-independent weekday.
  const dow = new Date(Date.UTC(y, m - 1, day)).getUTCDay();
  return { y, m, day, dow, hhmm: t.slice(0, 5), hour: Number(t.slice(0, 2)) };
}

/** "Mon 21:00" */
export function fmtDayHour(ts: string): string {
  const p = parts(ts);
  return `${DAYS[p.dow]} ${p.hhmm}`;
}

/** "21:00" */
export function fmtHour(ts: string): string {
  return parts(ts).hhmm;
}

export function hourOf(ts: string): number {
  return parts(ts).hour;
}

/** "Mon 14 Dec" */
export function fmtDate(ts: string): string {
  const p = parts(ts);
  const months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  return `${DAYS[p.dow]} ${p.day} ${months[p.m - 1]}`;
}

/** "As of Mon 14 Dec 2026, 00:00" — the single as-of line used in page footers. */
export function fmtAsOf(ts: string): string {
  const p = parts(ts);
  return `As of ${fmtDate(ts)} ${p.y}, ${p.hhmm}`;
}

export const pct = (x: number, digits = 0) => `${(x * 100).toFixed(digits)}%`;
export const num = (x: number, digits = 1) => x.toFixed(digits);
export const int = (x: number) => Math.round(x).toLocaleString("en-US");
