"use client";
/**
 * Page 5: Document and process AI.
 *
 * State: which validation rules are enabled (all on by default). Toggling a
 * rule recomputes recall / precision / hours avoided in the browser from the
 * exported per-shipment flags and hold outcomes (lib/documents.ts).
 */
import { useMemo, useState } from "react";
import { evaluateRules, issuesByRule } from "@/lib/documents";
import type { DocumentsData } from "@/lib/types-documents";
import { Card, KpiRow, Note, PageHeader, TableWrap, WhyItMatters } from "../ui";
import { ACCURACY_TARGET, FieldAccuracyChart, IssuesByRuleChart } from "./DocCharts";
import DocViewer from "./DocViewer";

export default function DocumentsPage({ data }: { data: DocumentsData }) {
  const [enabled, setEnabled] = useState<boolean[]>(() => data.rules.map(() => true));
  const [showAll, setShowAll] = useState(false);

  const ev = useMemo(() => evaluateRules(data, enabled), [data, enabled]);
  const byRule = useMemo(() => issuesByRule(data), [data]);

  const weakest = data.field_accuracy.reduce((a, b) => (b.accuracy < a.accuracy ? b : a));
  const belowTarget = data.field_accuracy.filter((f) => f.accuracy < ACCURACY_TARGET);
  const topRule = [...byRule].sort((a, b) => b.real + b.extractionError - (a.real + a.extractionError))[0];
  const totalFalse = byRule.reduce((s, r) => s + r.extractionError, 0);
  const totalFlags = byRule.reduce((s, r) => s + r.real + r.extractionError, 0);

  // Flagged shipments under the current rule set: held ones first, then most issues.
  const flaggedRows = useMemo(
    () =>
      data.shipments
        .map((s) => ({ ...s, active: s.flags.filter((r) => enabled[r]) }))
        .filter((s) => s.active.length)
        .sort((a, b) => b.hold - a.hold || b.active.length - a.active.length),
    [data, enabled],
  );
  const rows = showAll ? flaggedRows : flaggedRows.slice(0, 12);
  const missedHolds = data.holds - ev.tp;

  return (
    <div className="space-y-5">
      <PageHeader
        title="Document & process AI"
        subtitle={`${data.n_docs} synthetic air waybills read from noisy scan text, extracted into a fixed schema, scored field by field, then checked against pre-customs rules before the cargo arrives.`}
      />
      <WhyItMatters section="where-generative-ai-fits" linkText="Where document AI fits">
        Missing or inconsistent paperwork can put a shipment on customs hold and cost it its flight. Extracting air waybill fields into a fixed schema and checking them against the other documents flags problems while there is still time to fix them.
      </WhyItMatters>

      <KpiRow
        items={[
          { label: "AWBs fully correct", value: `${(data.doc_all_correct * 100).toFixed(0)}%`, sub: `all ${data.field_accuracy.length} fields right`, tone: "teal" },
          { label: "Weakest field", value: `${(weakest.accuracy * 100).toFixed(0)}%`, sub: weakest.label, tone: weakest.accuracy < ACCURACY_TARGET ? "claret" : "teal" },
          { label: "Holds flagged in advance", value: `${(ev.recall * 100).toFixed(0)}%`, sub: `${ev.tp} of ${data.holds} customs holds`, tone: "teal" },
          { label: "Flag precision", value: `${(ev.precision * 100).toFixed(0)}%`, sub: `${ev.flagged} shipments flagged`, tone: ev.precision < 0.5 ? "claret" : "neutral" },
          { label: "Hold hours avoidable", value: `${ev.hoursAvoided.toFixed(0)} h`, sub: `at ${data.assumptions.hold_hours}h/hold × ${data.assumptions.fix_rate * 100}% fixed` },
        ]}
      />

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
        <Card
          title={
            belowTarget.length
              ? `${weakest.label} is the weakest field at ${(weakest.accuracy * 100).toFixed(0)}%; ${belowTarget.length} of ${data.field_accuracy.length} fields miss the 95% target`
              : `Every field meets the 95% target; weakest is ${weakest.label} at ${(weakest.accuracy * 100).toFixed(0)}%`
          }
          subtitle={`Extractor: ${data.extractor}. Exact match after normalising case and spaces; weights within ±0.5 kg.`}
        >
          <FieldAccuracyChart items={data.field_accuracy} />
          <Note>
            Typical failures: a missing &quot;AWB No:&quot; label, shipper names wrapped over two lines, HS codes written as
            8542.31, decimal commas in weights. An LLM extractor would plug into the same interface and be scored by the
            same harness.
          </Note>
        </Card>

        <Card
          title={`${topRule.label} raises the most flags; ${totalFalse} of ${totalFlags} flags come from extraction errors, not real defects`}
          subtitle="Rules run on the extracted fields, so a misread AWB number or HS code shows up as a false flag."
        >
          <IssuesByRuleChart items={byRule} />
          <Note>Fixing extraction (e.g. a fallback for unlabelled AWB numbers) would remove most grey flags and lift precision without losing recall.</Note>
        </Card>
      </div>

      <Card
        title={`Enabled rules catch ${ev.tp} of ${data.holds} customs holds before arrival (${(ev.recall * 100).toFixed(0)}% recall) at ${(ev.precision * 100).toFixed(0)}% precision`}
        subtitle={`Turn rules off to see what each one contributes. ${missedHolds} hold${missedHolds === 1 ? "" : "s"} not flagged: random inspections or disabled rules.`}
      >
        <fieldset>
          <legend className="sr-only">Validation rules</legend>
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 xl:grid-cols-4">
            {data.rules.map((r, i) => (
              <label
                key={r.id}
                className={`flex cursor-pointer items-start gap-2 rounded-lg border p-2.5 text-sm ${enabled[i] ? "border-teal bg-teal-soft/50" : "border-line text-muted"}`}
              >
                <input
                  type="checkbox"
                  className="mt-0.5 accent-teal"
                  checked={enabled[i]}
                  onChange={() => setEnabled((e) => e.map((v, k) => (k === i ? !v : v)))}
                />
                <span>{r.label}</span>
              </label>
            ))}
          </div>
        </fieldset>
        <Note>
          Assumption for hours avoided: an average hold lasts {data.assumptions.hold_hours}h and {data.assumptions.fix_rate * 100}% of
          flagged holds are resolved if the document is fixed before arrival. Holds are a synthetic outcome: more likely when real
          defects exist, plus a 3% random-inspection rate no rule can predict.
        </Note>
      </Card>

      <Card
        title={`${flaggedRows.length} shipments need document action before customs lodgement`}
        subtitle="Held shipments first. The recommended action comes from the first rule that fired."
      >
        <TableWrap>
          <table className="w-full min-w-[720px] text-sm">
            <thead>
              <tr className="border-b border-line text-left text-xs text-muted">
                <th className="py-2 pr-3 font-medium">AWB</th>
                <th className="py-2 pr-3 font-medium">Route</th>
                <th className="py-2 pr-3 font-medium">Commodity</th>
                <th className="py-2 pr-3 font-medium">Issues found</th>
                <th className="py-2 pr-3 font-medium">Recommended action</th>
                <th className="py-2 font-medium">Outcome</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((s) => (
                <tr key={s.id} className="border-b border-line align-top last:border-0">
                  <td className="py-2 pr-3 font-mono text-xs whitespace-nowrap">{s.id}</td>
                  <td className="py-2 pr-3 whitespace-nowrap">{s.route}</td>
                  <td className="py-2 pr-3 text-xs">{s.commodity}</td>
                  <td className="py-2 pr-3">
                    <ul className="space-y-0.5 text-xs">
                      {s.active.map((r) => (
                        <li key={r}>
                          {data.rules[r].label}
                          {!s.issues.includes(r) && <span className="ml-1 text-muted">(false flag: extraction)</span>}
                        </li>
                      ))}
                    </ul>
                  </td>
                  <td className="py-2 pr-3 text-xs">{data.rules[s.active[0]].action}</td>
                  <td className="py-2 whitespace-nowrap">
                    {s.hold ? (
                      <span className="rounded-full bg-claret px-2 py-0.5 text-xs font-semibold text-white">■ Held</span>
                    ) : (
                      <span className="text-xs text-muted">Cleared</span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </TableWrap>
        {flaggedRows.length > 12 && (
          <button type="button" onClick={() => setShowAll((v) => !v)} className="mt-3 text-sm font-medium text-teal underline">
            {showAll ? "Show fewer" : `Show all ${flaggedRows.length}`}
          </button>
        )}
      </Card>

      <Card title="Example documents: raw scan text versus extracted fields" subtitle="Pick an AWB. Wrong fields show the ground truth underneath.">
        <DocViewer examples={data.examples} rules={data.rules} />
      </Card>

      <p className="text-xs text-muted">Synthetic sample data · seed {data.meta.seed}. Company names, AWB numbers and documents are invented.</p>
    </div>
  );
}
