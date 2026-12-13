"use client";
/**
 * Generic tooltip for Recharts. Values use text colours (not series colours);
 * a small coloured swatch carries series identity.
 */
interface Item {
  name?: string | number;
  value?: number | string | (number | string)[];
  color?: string;
  dataKey?: unknown;
}

export function ChartTooltip({
  active,
  payload,
  label,
  format = (v: number) => v.toFixed(1),
  labelFormat = (l: string | number) => String(l),
}: {
  active?: boolean;
  payload?: Item[];
  label?: string | number;
  format?: (v: number, name: string) => string;
  labelFormat?: (l: string | number) => string;
}) {
  if (!active || !payload?.length) return null;
  return (
    <div className="rounded-lg border border-line bg-surface px-3 py-2 text-xs shadow-md">
      <div className="mb-1 font-semibold text-ink">{labelFormat(label ?? "")}</div>
      {payload
        .filter((p) => p.value !== undefined && p.value !== null)
        .map((p) => {
          const v = Array.isArray(p.value)
            ? p.value.map((x) => format(Number(x), String(p.name))).join(" – ")
            : format(Number(p.value), String(p.name));
          return (
            <div key={String(p.name)} className="flex items-center gap-2 text-ink">
              <span className="inline-block h-2 w-2 rounded-full" style={{ background: p.color }} aria-hidden />
              <span className="text-muted">{p.name}</span>
              <span className="ml-auto pl-3 font-medium tabular-nums">{v}</span>
            </div>
          );
        })}
    </div>
  );
}
