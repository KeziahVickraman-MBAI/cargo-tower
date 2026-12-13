/** JSON contract for public/data/documents.json (analytics/documents.py). */

export interface DocRule {
  id: string;
  label: string;
  action: string;
}

export interface DocShipment {
  id: string;
  flags: number[]; // indices into rules[] raised on the EXTRACTED data
  issues: number[]; // indices into rules[] that are real defects (ground truth)
  hold: number; // 1 = customs hold happened (synthetic outcome)
  route: string;
  commodity: string;
  n_wrong: number; // extracted fields that were wrong
}

export interface DocField {
  field: string;
  label: string;
  extracted: string | number;
  truth: string | number;
  correct: boolean;
}

export interface DocExample {
  id: string;
  text: string;
  flags: string[];
  docs: { invoice: boolean; packing_list: boolean; dg_declaration: boolean };
  pl_weight: number;
  pl_pieces: number;
  fields: DocField[];
}

export interface DocumentsData {
  meta: { as_of: string; seed: number; synthetic: boolean };
  extractor: string;
  n_docs: number;
  field_accuracy: { field: string; label: string; accuracy: number }[];
  doc_all_correct: number;
  rules: DocRule[];
  shipments: DocShipment[];
  holds: number;
  flagged: number;
  recall: number;
  precision: number;
  assumptions: { hold_hours: number; fix_rate: number };
  hold_hours_avoided: number;
  examples: DocExample[];
}
