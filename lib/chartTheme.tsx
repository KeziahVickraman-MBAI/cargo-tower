/**
 * One place for chart colours and axis styling so every page reads as one
 * system. Hex values mirror the CSS tokens in app/globals.css (Recharts needs
 * raw colours, not Tailwind classes).
 */
export const C = {
  teal: "#0d9488", // forecast / model
  tealBand: "#99e6dc", // 80% prediction band fill
  claret: "#a3123a", // alerts, Act tier
  amber: "#d97706", // Watch / Warning
  amberSoft: "#f5c46b",
  slate: "#334155", // actuals
  gray: "#94a3b8", // baselines, reference
  grid: "#e2e8f0",
  text: "#64748b",
};

export const axisProps = {
  stroke: C.grid,
  tick: { fill: C.text, fontSize: 11 },
  tickLine: false,
} as const;

export const gridProps = { stroke: C.grid, strokeDasharray: "0", vertical: false } as const;

/** Legend labels in text ink (the legend icon carries the series colour). */
export const legendText = (value: string) => <span style={{ color: C.text }}>{value}</span>;
