"use client";
/**
 * Responsive navigation.
 * - Desktop (lg and up): fixed left sidebar.
 * - Phone/tablet: a top bar with a menu button that opens the same list.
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
                className={`mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded text-xs font-semibold ${
                  active ? "bg-teal text-white" : "bg-line text-muted"
                }`}
              >
                {item.short}
              </span>
              <span>
                <span className="block font-medium">{item.label}</span>
                <span className="block text-xs text-muted">{item.blurb}</span>
              </span>
            </Link>
          </li>
        );
      })}
    </ul>
  );
}

function Brand() {
  return (
    <div>
      <div className="text-base font-semibold tracking-tight">Cargo Control Tower</div>
      <div className="text-xs text-muted">AI use-case prototypes</div>
    </div>
  );
}

export default function Sidebar() {
  const [open, setOpen] = useState(false);
  return (
    <>
      {/* Desktop sidebar */}
      <aside className="sticky top-0 hidden h-screen w-64 shrink-0 flex-col gap-6 border-r border-line bg-surface p-4 lg:flex">
        <Brand />
        <nav aria-label="Use cases">
          <NavList />
        </nav>
        <p className="mt-auto text-xs text-muted">
          All figures are synthetic. Models are trained offline in Python; what-if scenarios recalculate in your browser.
        </p>
      </aside>

      {/* Mobile top bar */}
      <header className="sticky top-0 z-30 flex items-center justify-between border-b border-line bg-surface px-4 py-3 lg:hidden">
        <Brand />
        <button
          type="button"
          onClick={() => setOpen((o) => !o)}
          aria-expanded={open}
          aria-controls="mobile-nav"
          className="rounded-md border border-line px-3 py-2 text-sm font-medium"
        >
          {open ? "Close" : "Menu"}
        </button>
      </header>
      {open && (
        <nav id="mobile-nav" aria-label="Use cases" className="sticky top-[61px] z-20 border-b border-line bg-surface p-3 shadow-sm lg:hidden">
          <NavList onNavigate={() => setOpen(false)} />
        </nav>
      )}
    </>
  );
}
