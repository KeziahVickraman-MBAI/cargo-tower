/** Sidebar navigation: the approach note first, then one entry per AI use case. */
export const NAV = [
  { href: "/approach", label: "Approach", short: "A", blurb: "From plots to decisions" },
  { href: "/", label: "Early warning", short: "1", blurb: "Disruption management" },
  { href: "/manpower", label: "Manpower planning", short: "2", blurb: "Forecast to roster" },
  { href: "/flow", label: "Flow optimisation", short: "3", blurb: "Slotting, ULD, docks" },
  { href: "/vision", label: "Vision AI evals", short: "4", blurb: "Damage, labels, dims" },
  { href: "/documents", label: "Document AI", short: "5", blurb: "AWB extraction" },
  { href: "/network", label: "Network intelligence", short: "6", blurb: "8-station benchmark" },
] as const;
