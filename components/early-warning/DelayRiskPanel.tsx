"use client";
/**
 * Delay-risk threshold explorer. Moving the slider recomputes precision and
 * recall from the exported test-set scores + labels, and re-filters the
 * upcoming shipments that would be flagged for the duty team.
 */
import { useMemo } from "react";
import { CartesianGrid, Legend, Line, LineChart, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { C, axisProps, gridProps, legendText } from "@/lib/chartTheme";
import { fmtDayHour } from "@/lib/format";
import { precisionRecall } from "@/lib/scenarios";
import type { DelayRisk } from "@/lib/types";
import { ChartTooltip } from "../ChartTooltip";
import { TableWrap } from "../ui";

export function usePR(dr: DelayRisk, threshold: number) {
  const curve = useMemo(() => {
    const out = [];
    for (let t = 0.05; t <= 0.8001; t += 0.025) {
      const r = precisionRecall(dr.test_scores, dr.test_labels, t);
      out.push({ t: Number(t.toFixed(3)), precision: r.precision * 100, recall: r.recall * 100 });
    }
    return out;
  }, [dr]);
  const at = useMemo(() => precisionRecall(dr.test_scores, dr.test_labels, threshold), [dr, threshold]);
  return { curve, at };
}

export function ThresholdChart({ curve, threshold }: { curve: { t: number; precision: number; recall: number }[]; threshold: number }) {
  return (
    <div className="h-52">
      <ResponsiveContainer width="100%" height="100%">
        <LineChart data={curve} margin={{ top: 8, right: 8, bottom: 12, left: 0 }}>
          <CartesianGrid {...gridProps} />
          <XAxis dataKey="t" type="number" domain={[0.05, 0.8]} {...axisProps} ticks={[0.1, 0.2, 0.3, 0.4, 0.5, 0.6, 0.7, 0.8]} label={{ value: "Risk threshold", position: "insideBottom", offset: -6, fontSize: 11, fill: C.text }} />
          <YAxis {...axisProps} width={48} unit="%" domain={[0, 100]} />
          <Tooltip content={<ChartTooltip labelFormat={(l) => `Threshold ${Number(l).toFixed(2)}`} format={(v) => `${v.toFixed(0)}%`} />} />
          <Legend verticalAlign="top" wrapperStyle={{ fontSize: 12 }} formatter={legendText} iconType="plainline" />
          <ReferenceLine x={threshold} stroke={C.slate} strokeDasharray="3 3" />
          <Line dataKey="precision" name="Precision" stroke={C.teal} strokeWidth={2} dot={false} isAnimationActive={false} />
          <Line dataKey="recall" name="Recall" stroke={C.slate} strokeWidth={2} dot={false} isAnimationActive={false} />
        </LineChart>
      </ResponsiveContainer>
    </div>
  );
}

export function UpcomingTable({ dr, threshold }: { dr: DelayRisk; threshold: number }) {
  const flagged = dr.upcoming.filter((s) => s.risk >= threshold);
  return (
    <div>
      <p className="mb-2 text-sm">
        <span className="font-semibold tabular-nums">{flagged.length}</span>
        <span className="text-muted"> of {dr.upcoming_count} shipments arriving in the next 48h would be flagged. Top 8 by risk:</span>
      </p>
      <TableWrap>
        <table className="w-full min-w-[560px] text-sm">
          <thead>
            <tr className="border-b border-line text-left text-xs text-muted">
              <th className="py-1.5 pr-3 font-medium">AWB</th>
              <th className="py-1.5 pr-3 font-medium">Arrives</th>
              <th className="py-1.5 font-medium">Product</th>
              <th className="py-1.5 text-right font-medium">Risk</th>
              <th className="py-1.5 pl-3 font-medium">Why</th>
            </tr>
          </thead>
          <tbody>
            {flagged.slice(0, 8).map((s) => (
              <tr key={s.id} className="border-b border-line align-top last:border-0">
                <td className="py-1.5 pr-3 font-mono text-xs whitespace-nowrap">{s.id}</td>
                <td className="py-1.5 pr-3 whitespace-nowrap">{fmtDayHour(s.arrival)}</td>
                <td className="py-1.5">{s.product} · {s.flow}</td>
                <td className="py-1.5 text-right font-semibold tabular-nums">{(s.risk * 100).toFixed(0)}%</td>
                <td className="py-1.5 pl-3 text-xs text-muted">{s.drivers.join("; ") || "Combination of moderate factors"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </TableWrap>
    </div>
  );
}
