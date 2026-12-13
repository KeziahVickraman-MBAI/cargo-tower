"use client";
/** Alert windows with tier, drivers and a playbook action sized to the gap. */
import type { Alert } from "@/lib/scenarios";
import { TableWrap, TierBadge } from "../ui";

export default function AlertTable({ alerts }: { alerts: Alert[] }) {
  if (!alerts.length) {
    return <p className="text-sm text-muted">No hour reaches the Watch threshold (85%) in the next 48 hours.</p>;
  }
  return (
    <TableWrap>
      <table className="w-full min-w-[760px] text-sm">
        <thead>
          <tr className="border-b border-line text-left text-xs text-muted">
            <th className="py-2 pr-3 font-medium">Window</th>
            <th className="py-2 pr-3 font-medium">Tier</th>
            <th className="py-2 pr-3 text-right font-medium">Peak util.</th>
            <th className="py-2 pr-3 text-right font-medium">Over cap.</th>
            <th className="py-2 pr-3 font-medium">Drivers</th>
            <th className="py-2 font-medium">Recommended playbook action</th>
          </tr>
        </thead>
        <tbody>
          {alerts.map((a) => (
            <tr key={a.start} className={`border-b border-line align-top last:border-0 ${a.tier === "act" ? "bg-claret-soft/60" : ""}`}>
              <td className="py-2 pr-3 whitespace-nowrap">
                <div className="font-medium">{a.window}</div>
                <div className="text-xs text-muted">{a.hours}h</div>
              </td>
              <td className="py-2 pr-3"><TierBadge tier={a.tier} /></td>
              <td className="py-2 pr-3 text-right tabular-nums">
                <div className="font-semibold">{(a.peakUtil * 100).toFixed(0)}%</div>
                <div className="text-xs text-muted">P90 {(a.peakUtilHi * 100).toFixed(0)}%</div>
              </td>
              <td className="py-2 pr-3 text-right tabular-nums whitespace-nowrap">
                {a.overTonnes > 0.05 ? `${a.overTonnes.toFixed(0)} t` : "–"}
              </td>
              <td className="py-2 pr-3">
                <ul className="space-y-0.5 text-xs text-muted">
                  {a.drivers.map((d) => <li key={d}>{d}</li>)}
                </ul>
              </td>
              <td className="py-2">
                <div className="text-sm">{a.action}</div>
                <div className="mt-0.5 text-xs text-muted">Gap at worst hour: {a.staffGap} staff to get back under 85%</div>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </TableWrap>
  );
}
