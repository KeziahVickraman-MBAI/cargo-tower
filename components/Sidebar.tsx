"use client";
/**
 * Responsive navigation, rendered ONCE (one brand, one list) so screen readers
 * and text extraction never see the title twice.
 * - Desktop (lg and up): a fixed left sidebar with the list always visible.
 * - Phone/tablet: the same element becomes a sticky top bar; the list opens
 *   from a menu button.
 * Visually hidden separators (" – ") sit between each title and its blurb so
 * the text reads "Early warning – Disruption management", not run together.
 */
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState } from "react";
import { NAV } from "@/lib/nav";

function NavList({ onNavigate }: { onNavigate?: () => void }) {
  const pathname = usePathname();
  return (
    <ul className="space-y-1">
      {NAV.map((item) => {
        const active = item.href === "/" ? pathname === "/" : pathname.startsWith(item.href);
        return (
          <li key={item.href}>
            <Link
              href={item.href}
              onClick={onNavigate}
              aria-current={active ? "page" : undefined}
              className={`flex items-start gap-3 rounded-lg px-3 py-2 text-sm transition-colors ${
                active ? "bg-teal-soft text-ink" : "text-muted hover:bg-canvas hover:text-ink"
              }`}
            >
              <span
                aria-hidden
                className={`mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded text-xs font-semibold ${
                  active ? "bg-teal text-white" : "bg-line text-muted"
                }`}
              >
                {item.short}
              </span>
              <span>
                <span className="block font-medium">{item.label}</span>
                <span className="sr-only"> – </span>
                <span className="block text-xs text-muted">{item.blurb}</span>
              </span>
            </Link>
          </li>
        );
      })}
    </ul>
  );
}

export default function Sidebar() {
  const [open, setOpen] = useState(false);
  return (
    <aside className="sticky top-0 z-30 border-b border-line bg-surface lg:flex lg:h-screen lg:w-64 lg:shrink-0 lg:flex-col lg:gap-6 lg:border-r lg:border-b-0 lg:p-4">
      <div className="flex items-center justify-between px-4 py-3 lg:p-0">
        <Link href="/" className="block" onClick={() => setOpen(false)}>
          <span className="block text-base font-semibold tracking-tight">Cargo Control Tower</span>
          <span className="sr-only"> – </span>
          <span className="block text-xs text-muted">AI use-case prototypes</span>
        </Link>
        <button
          type="button"
          onClick={() => setOpen((o) => !o)}
          aria-expanded={open}
          aria-controls="site-nav"
          className="rounded-md border border-line px-3 py-2 text-sm font-medium lg:hidden"
        >
          {open ? "Close" : "Menu"}
        </button>
      </div>
      <nav
        id="site-nav"
        aria-label="Site"
        className={`${open ? "block" : "hidden"} max-h-[calc(100vh-61px)] overflow-y-auto border-t border-line p-3 shadow-sm lg:block lg:max-h-none lg:overflow-visible lg:border-0 lg:p-0 lg:shadow-none`}
      >
        <NavList onNavigate={() => setOpen(false)} />
      </nav>
      <p className="mt-auto hidden text-xs text-muted lg:block">
        All figures are synthetic. Models are trained offline in Python; what-if scenarios recalculate in your browser.
      </p>
    </aside>
  );
}
