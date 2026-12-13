/**
 * Browser-side recalculation for the document-AI page.
 * Python exports, per shipment, which rules fired and whether a customs hold
 * happened. Turning rules on/off just re-counts those arrays:
 *   flagged   = shipments where at least one ENABLED rule fired
 *   recall    = holds that were flagged / all holds
 *   precision = flagged shipments that were held / all flagged shipments
 */
import type { DocumentsData } from "./types-documents";

export function evaluateRules(data: DocumentsData, enabled: boolean[]) {
  let flagged = 0, tp = 0, falseFlags = 0;
  for (const s of data.shipments) {
    const active = s.flags.filter((r) => enabled[r]);
    if (active.length) {
      flagged++;
      if (s.hold) tp++;
    }
    // A flag that does not match a real defect was caused by an extraction error.
    falseFlags += active.filter((r) => !s.issues.includes(r)).length;
  }
  const holds = data.holds;
  return {
    flagged,
    tp,
    falseFlags,
    recall: holds ? tp / holds : 0,
    precision: flagged ? tp / flagged : 0,
    hoursAvoided: tp * data.assumptions.hold_hours * data.assumptions.fix_rate,
  };
}

/** Count of shipments each rule flags (and how many of those were real). */
export function issuesByRule(data: DocumentsData) {
  return data.rules.map((r, i) => {
    const hits = data.shipments.filter((s) => s.flags.includes(i));
    const real = hits.filter((s) => s.issues.includes(i)).length;
    return { id: r.id, label: r.label, real, extractionError: hits.length - real };
  });
}
