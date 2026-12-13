"use client";
/**
 * Example document viewer: the raw (noisy) AWB text next to what the
 * extractor pulled out, with each field marked correct or wrong against the
 * ground truth, plus the linked-document checklist and rules that fired.
 */
import { useState } from "react";
import type { DocExample, DocRule } from "@/lib/types-documents";

const show = (v: string | number) => (v === "" ? "—" : String(v));

export default function DocViewer({ examples, rules }: { examples: DocExample[]; rules: DocRule[] }) {
  const [i, setI] = useState(0);
  const ex = examples[i];
  const label = (id: string) => rules.find((r) => r.id === id)?.label ?? id;
  return (
    <div>
      <div role="tablist" aria-label="Example documents" className="mb-3 flex flex-wrap gap-2">
        {examples.map((e, k) => {
          const wrong = e.fields.filter((f) => !f.correct).length;
          return (
            <button
              key={e.id}
              role="tab"
              aria-selected={k === i}
              onClick={() => setI(k)}
              className={`rounded-md border px-2.5 py-1 font-mono text-xs ${k === i ? "border-teal bg-teal-soft text-ink" : "border-line text-muted hover:bg-canvas"}`}
            >
              {e.id}
              {wrong > 0 && <span className="ml-1 font-sans text-claret">· {wrong} wrong</span>}
            </button>
          );
        })}
      </div>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <div className="min-w-0">
          <h3 className="mb-1 text-xs font-medium text-muted">Raw scan text (OCR output)</h3>
          <pre className="max-h-96 overflow-auto whitespace-pre-wrap rounded-lg border border-line bg-canvas p-3 font-mono text-xs leading-relaxed">
            {ex.text}
          </pre>
        </div>
        <div className="min-w-0">
          <h3 className="mb-1 text-xs font-medium text-muted">Extracted into schema</h3>
          <table className="w-full text-sm">
            <tbody>
              {ex.fields.map((f) => (
                <tr key={f.field} className="border-b border-line align-top last:border-0">
                  <td className="py-1 pr-2 text-xs text-muted">{f.label}</td>
                  <td className="py-1 pr-2 font-mono text-xs break-all">
                    {show(f.extracted)}
                    {!f.correct && <div className="text-muted">truth: {show(f.truth)}</div>}
                  </td>
                  <td className="py-1 text-right text-xs font-semibold whitespace-nowrap">
                    {f.correct ? (
                      <span className="text-teal">✓ correct</span>
                    ) : (
                      <span className="text-claret">✗ wrong</span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>

          <h3 className="mt-4 mb-1 text-xs font-medium text-muted">Linked documents</h3>
          <ul className="flex flex-wrap gap-2 text-xs">
            {(
              [
                ["Commercial invoice", ex.docs.invoice],
                ["Packing list", ex.docs.packing_list],
                ["DG declaration", ex.docs.dg_declaration],
              ] as const
            ).map(([name, ok]) => (
              <li key={name} className={`rounded-full px-2 py-0.5 ${ok ? "bg-teal-soft text-teal" : "bg-canvas text-muted"}`}>
                {ok ? "✓" : "–"} {name}
              </li>
            ))}
          </ul>
          {ex.docs.packing_list && (
            <p className="mt-1 text-xs text-muted">
              Packing list: {ex.pl_pieces} pcs, {ex.pl_weight.toFixed(1)} kg
            </p>
          )}

          <h3 className="mt-4 mb-1 text-xs font-medium text-muted">Pre-customs checks</h3>
          {ex.flags.length ? (
            <ul className="space-y-1 text-sm">
              {ex.flags.map((f) => (
                <li key={f} className="flex gap-2">
                  <span className="text-claret" aria-hidden>■</span>
                  {label(f)}
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-sm text-teal">✓ All checks pass</p>
          )}
        </div>
      </div>
    </div>
  );
}
