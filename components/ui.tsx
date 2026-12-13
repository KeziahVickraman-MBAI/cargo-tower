/**
 * Shared presentational building blocks used on every page:
 * page header, KPI row, chart card, tier badge, data table wrapper.
 * No client-side state here, so these work in server and client components.
 */
import Link from "next/link";
import type { ReactNode } from "react";
import type { Tier } from "@/lib/types";

export function PageHeader({ title, subtitle, children }: { title: string; subtitle: string; children?: ReactNode }) {
  return (
    <header className="mb-5 flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
      <div>
        <h1 className="text-xl font-semibold tracking-tight sm:text-2xl">{title}</h1>
        <p className="mt-1 max-w-3xl text-sm text-muted">{subtitle}</p>
      </div>
      {children}
    </header>
  );
}

export interface KpiProps {
  label: string;
  value: string;
  sub?: string;
  tone?: "neutral" | "teal" | "claret" | "amber";
}

const TONE: Record<NonNullable<KpiProps["tone"]>, string> = {
  neutral: "border-line",
  teal: "border-l-teal",
  claret: "border-l-claret",
  amber: "border-l-amber",
};

/** One row of headline numbers at the top of each page (2 cols on phone). */
export function KpiRow({ items }: { items: KpiProps[] }) {
  return (
    <section aria-label="Key figures" className="mb-6 grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-5">
      {items.map((k) => (
        <div
          key={k.label}
          className={`rounded-xl border border-line bg-surface p-3 sm:p-4 ${k.tone && k.tone !== "neutral" ? `border-l-4 ${TONE[k.tone]}` : ""}`}
        >
          <div className="text-xs font-medium text-muted">{k.label}</div>
          <div className="mt-1 text-xl font-semibold tabular-nums sm:text-2xl">{k.value}</div>
          {k.sub && <div className="mt-0.5 text-xs text-muted">{k.sub}</div>}
        </div>
      ))}
    </section>
  );
}

/** Card whose title states the finding (not just the metric name). */
export function Card({
  title,
  subtitle,
  children,
  className = "",
  action,
}: {
  title: string;
  subtitle?: string;
  children: ReactNode;
  className?: string;
  action?: ReactNode;
}) {
  return (
    <section className={`min-w-0 rounded-xl border border-line bg-surface p-4 sm:p-5 ${className}`}>
      <div className="mb-3 flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <h2 className="text-base font-semibold leading-snug">{title}</h2>
          {subtitle && <p className="mt-0.5 text-xs text-muted">{subtitle}</p>}
        </div>
        {action && <div className="shrink-0 self-start">{action}</div>}
      </div>
      {children}
    </section>
  );
}

const TIER_STYLE: Record<Tier, { cls: string; label: string; icon: string }> = {
  ok: { cls: "bg-teal-soft text-teal", label: "Normal", icon: "●" },
  watch: { cls: "bg-amber-soft text-ink", label: "Watch", icon: "▲" },
  warning: { cls: "bg-amber text-white", label: "Warning", icon: "▲" },
  act: { cls: "bg-claret text-white", label: "Act", icon: "■" },
};

/** Tier badge: colour + icon + label, so meaning never relies on colour alone. */
export function TierBadge({ tier }: { tier: Tier }) {
  const t = TIER_STYLE[tier];
  return (
    <span className={`inline-flex items-center gap-1 whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-semibold ${t.cls}`}>
      <span aria-hidden>{t.icon}</span>
      {t.label}
    </span>
  );
}

/** Horizontal-scroll wrapper so wide tables stay usable on a phone. */
export function TableWrap({ children }: { children: ReactNode }) {
  return <div className="-mx-4 overflow-x-auto px-4 sm:mx-0 sm:px-0">{children}</div>;
}

export function Note({ children }: { children: ReactNode }) {
  return <p className="mt-3 text-xs leading-relaxed text-muted">{children}</p>;
}

/**
 * "Why this matters" intro under each page header: 2-3 sentences on the
 * business reason for the use case, linking to the matching Approach section.
 */
export function WhyItMatters({ children, section, linkText }: { children: ReactNode; section: string; linkText: string }) {
  return (
    <aside aria-label="Why this matters" className="max-w-3xl rounded-r-lg border-l-4 border-teal bg-surface py-2.5 pr-4 pl-4 text-sm leading-relaxed">
      <span className="font-semibold text-ink">Why this matters. </span>
      <span className="text-ink/80">{children}</span>{" "}
      <Link href={`/approach#${section}`} className="font-medium whitespace-nowrap text-teal-ink underline decoration-teal/40 underline-offset-2 hover:decoration-teal">
        {linkText} →
      </Link>
    </aside>
  );
}
