"use client";
/**
 * Charts for the document-AI page:
 *  - extraction accuracy by field (teal = meets the 95% target, claret = below)
 *  - flags per validation rule, split into real defects vs false flags that
 *    came from extraction errors
 */
import { Bar, BarChart, CartesianGrid, Cell, Legend, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { C, axisProps, gridProps, legendText } from "@/lib/chartTheme";
import { ChartTooltip } from "../ChartTooltip";

export const ACCURACY_TARGET = 0.95;

export function FieldAccuracyChart({ items }: { items: { label: string; accuracy: number }[] }) {
  const data = [...items].sort((a, b) => a.accuracy - b.accuracy).map((d) => ({ name: d.label, value: d.accuracy * 100 }));
  return (
    <div className="h-80">
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={data} layout="vertical" margin={{ top: 0, right: 16, bottom: 0, left: 8 }} barCategoryGap={3}>
          <CartesianGrid {...gridProps} horizontal={false} vertical />
          <XAxis type="number" {...axisProps} unit="%" domain={[50, 100]} allowDataOverflow />
          <YAxis type="category" dataKey="name" {...axisProps} width={112} />
          <Tooltip cursor={{ fill: "#f1f5f9" }} content={<ChartTooltip format={(v) => `${v.toFixed(1)}% correct`} />} />
          <ReferenceLine x={ACCURACY_TARGET * 100} stroke={C.slate} strokeDasharray="4 3" label={{ value: "Target 95%", position: "top", fontSize: 10, fill: C.text }} />
          <Bar dataKey="value" name="Accuracy" radius={[0, 3, 3, 0]} isAnimationActive={false}>
            {data.map((d) => (
              <Cell key={d.name} fill={d.value >= ACCURACY_TARGET * 100 ? C.teal : C.claret} />
            ))}
          </Bar>
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}

export function IssuesByRuleChart({ items }: { items: { label: string; real: number; extractionError: number }[] }) {
  const data = [...items].sort((a, b) => b.real + b.extractionError - (a.real + a.extractionError));
  return (
    <div className="h-80">
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={data} layout="vertical" margin={{ top: 0, right: 16, bottom: 0, left: 8 }} barCategoryGap={3}>
          <CartesianGrid {...gridProps} horizontal={false} vertical />
          <XAxis type="number" {...axisProps} allowDecimals={false} />
          <YAxis type="category" dataKey="label" {...axisProps} width={150} />
          <Tooltip cursor={{ fill: "#f1f5f9" }} content={<ChartTooltip format={(v) => `${v.toFixed(0)} shipments`} />} />
          <Legend verticalAlign="top" wrapperStyle={{ fontSize: 12 }} formatter={legendText} />
          {/* 2px white stroke = surface gap between stacked segments */}
          <Bar dataKey="real" name="Real defect" stackId="a" fill={C.claret} stroke="#fff" strokeWidth={2} isAnimationActive={false} />
          <Bar dataKey="extractionError" name="False flag (extraction error)" stackId="a" fill={C.gray} stroke="#fff" strokeWidth={2} radius={[0, 3, 3, 0]} isAnimationActive={false} />
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}
