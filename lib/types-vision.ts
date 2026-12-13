/** JSON contract for public/data/vision_eval.json (analytics/vision_eval.py). */

export type DamageClass = "none" | "dent" | "tear" | "crush" | "water";

export interface TestItem {
  id: string;
  damage: DamageClass;
  severity: "obvious" | "subtle" | "n/a";
  awb: string;
  pieces: string;
  dest: string;
  length_cm: number;
  height_cm: number;
  blurred: boolean;
  smudged_label: boolean;
}

export interface JudgeScores {
  accuracy: number;
  completeness: number;
  actionability: number;
}

export interface ItemResult {
  id: string;
  pred_damage: DamageClass;
  damage_conf: number;
  damage_correct: boolean;
  detect_correct: boolean;
  awb_pred: string;
  awb_correct: boolean;
  pieces_correct: boolean;
  dest_correct: boolean;
  read_conf: number;
  length_pred: number;
  height_pred: number;
  dim_abs_err: number;
  description: string;
  judge: JudgeScores;
}

export interface VisionMetrics {
  damage_precision: number;
  damage_recall: number;
  damage_f1: number;
  damage_type_accuracy: number;
  awb_accuracy: number;
  pieces_accuracy: number;
  dest_accuracy: number;
  dims_mae_cm: number;
  dims_within_3cm: number;
  judge_mean: number;
  judge_by_criterion: JudgeScores;
}

export type GateKey = "damage_recall" | "damage_precision" | "awb_accuracy" | "dims_mae_cm" | "judge_mean";

export interface GateRule {
  min?: number;
  max?: number;
  label: string;
  why: string;
}

export interface ModelResult {
  name: string;
  metrics: VisionMetrics;
  confusion: number[][]; // rows = truth, cols = prediction, order = classes
  gate: Record<GateKey, boolean>;
  items: ItemResult[];
}

export interface VisionEvalData {
  meta: { as_of: string; seed: number; synthetic: boolean };
  classes: DamageClass[];
  gate: Record<GateKey, GateRule>;
  prompt: string;
  test_set: TestItem[];
  models: ModelResult[];
  notes: { simulated: string };
}

/** Response of POST /api/vision-eval (live evaluation of one image). */
export interface LiveEvalResult {
  id: string;
  model: string;
  prediction: {
    damage: DamageClass;
    damage_confidence: number;
    description: string;
    awb: string;
    pieces: string;
    destination: string;
    length_cm: number;
    height_cm: number;
    read_confidence: number;
  };
  scores: {
    damage_correct: boolean;
    detect_correct: boolean;
    awb_correct: boolean;
    pieces_correct: boolean;
    dest_correct: boolean;
    dim_abs_err: number;
  };
  judge: JudgeScores & { rationale: string };
}
