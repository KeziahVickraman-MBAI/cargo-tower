"""
Computer vision with GenAI evals: an EVALUATION HARNESS, not a training job.

The question an operations team actually asks is not "can we train a model?"
but "is an off-the-shelf vision-language model (VLM) good enough to deploy,
and where do we still need a human?". This module answers that with:

  1. A small LABELLED TEST SET of synthetic package photos (public/vision/):
     each image has a known damage class, a known AWB label, and a box drawn
     to scale on a 10 cm reference grid, so dimensions are known exactly.
  2. A PLUGGABLE MODEL INTERFACE (`VisionModel.predict`). Any model that
     returns the same JSON fields can be evaluated: a vendor API, an open
     model, or a Claude model via the Next.js /api/vision-eval route.
  3. METRICS per task:
       damage detection  -> precision, recall, F1 + 5-class confusion matrix
       label / AWB read  -> field-level exact-match accuracy
       dimensions        -> mean absolute error (cm) and share within 3 cm
       free-text report  -> LLM-as-judge rubric (accuracy, completeness,
                            actionability, 1-5 each)
  4. A DEPLOYMENT GATE: thresholds per metric, plus per-item confidence so the
     browser can show "auto-accept above confidence c, human review below".

Interview talking points
------------------------
* No training: we evaluate before we buy/build. The test set is the asset.
* Precomputed results come from two SIMULATED model profiles (seeded error
  rates) so the page works with no API key. They stand in for "a strong
  frontier VLM" and "a cheaper small VLM"; the harness code path is the same
  one a real model would use. The live route evaluates a real Claude model on
  the same images and the same scoring functions.
* The simulated judge is a deterministic rubric (it checks the description
  against the ground truth). The live route uses a real LLM judge.
* Recall on damage matters more than precision: a missed damaged shipment is
  a claim; a false alarm is a 30-second human check.
"""
import json
from dataclasses import dataclass

import numpy as np
from PIL import Image, ImageDraw, ImageFilter, ImageFont

from config import AS_OF, ROOT, SEED, rng

IMG_DIR = ROOT / "public" / "vision"
PX_PER_CM = 4            # 10 cm grid square = 40 px
W, H = 640, 480
FLOOR_Y = 440            # box sits on this line
CLASSES = ["none", "dent", "tear", "crush", "water"]
DESTS = ["SIN", "HKG", "NRT", "SYD", "LHR", "FRA", "DXB", "BKK", "DEL", "ICN"]

# Deployment gate: what "good enough" means for each task (stated up front,
# agreed with operations before looking at results).
GATE = {
    "damage_recall": {"min": 0.95, "label": "Damage recall", "why": "Missed damage becomes a claim"},
    "damage_precision": {"min": 0.80, "label": "Damage precision", "why": "False alarms cost staff time"},
    "awb_accuracy": {"min": 0.98, "label": "AWB read accuracy", "why": "A wrong AWB misroutes cargo"},
    "dims_mae_cm": {"max": 3.0, "label": "Dimension MAE (cm)", "why": "Volumetric weight billing tolerance"},
    "judge_mean": {"min": 4.0, "label": "Judge score (1-5)", "why": "Report usable without rewriting"},
}


# ----------------------------------------------------------------------------
# 1. Synthetic labelled test set
# ----------------------------------------------------------------------------
def awb_with_check_digit(serial7: int) -> str:
    """AWB layout: prefix + 7-digit serial + check digit (serial mod 7).
    The prefix is "SYN" (synthetic) rather than a 3-digit airline code, so no
    label can be mistaken for a real carrier's waybill."""
    return f"SYN-{serial7:07d}{serial7 % 7}"


def _font(size: int):
    return ImageFont.load_default(size=size)


def _draw_item(item: dict, g: np.random.Generator) -> Image.Image:
    """Render one package photo: grid backdrop, box to scale, label, damage."""
    img = Image.new("RGB", (W, H), (214, 218, 222))
    d = ImageDraw.Draw(img)
    # 10 cm reference grid (the model needs this to estimate dimensions).
    for x in range(0, W, 10 * PX_PER_CM):
        d.line([(x, 0), (x, FLOOR_Y)], fill=(185, 190, 196), width=1)
    for y in range(FLOOR_Y, -1, -10 * PX_PER_CM):
        d.line([(0, y), (W, y)], fill=(185, 190, 196), width=1)
    d.rectangle([0, FLOOR_Y, W, H], fill=(120, 124, 128))
    d.text((8, FLOOR_Y + 12), "Grid: 10 cm squares", fill=(235, 235, 235), font=_font(14))

    L, Hh = item["length_cm"] * PX_PER_CM, item["height_cm"] * PX_PER_CM
    x0 = 40 + 10 * PX_PER_CM * int(g.integers(0, 3))   # left edge on a grid line
    box = [x0, FLOOR_Y - Hh, x0 + L, FLOOR_Y]
    tone = int(g.integers(160, 190))
    d.rectangle(box, fill=(tone, tone - 40, tone - 90), outline=(90, 60, 30), width=2)
    d.line([(x0, FLOOR_Y - Hh / 2), (x0 + L, FLOOR_Y - Hh / 2)], fill=(200, 180, 120), width=6)  # tape

    # Shipping label.
    lw, lh = 150, 64
    lx, ly = x0 + 12, FLOOR_Y - Hh + 12
    d.rectangle([lx, ly, lx + lw, ly + lh], fill=(250, 250, 248), outline=(60, 60, 60))
    f = _font(13)
    d.text((lx + 6, ly + 5), f"AWB {item['awb']}", fill=(20, 20, 20), font=f)
    d.text((lx + 6, ly + 24), f"PCS {item['pieces']}", fill=(20, 20, 20), font=f)
    d.text((lx + 6, ly + 43), f"DEST {item['dest']}", fill=(20, 20, 20), font=f)
    if item["smudged_label"]:
        d.ellipse([lx + 70, ly + 2, lx + 130, ly + 30], fill=(205, 200, 190))

    # Damage, drawn on the right half of the face so it doesn't hide the label.
    cx, cy = x0 + L * 0.7, FLOOR_Y - Hh * 0.45
    s = 1.0 if item["severity"] == "obvious" else 0.55
    r = min(L, Hh) * 0.18 * s
    dark = (int(tone * 0.55), int((tone - 40) * 0.55), int((tone - 90) * 0.55))
    if item["damage"] == "dent":
        for k in range(4, 0, -1):
            shade = tuple(int(c * (0.75 + 0.06 * k)) for c in (tone, tone - 40, tone - 90))
            d.ellipse([cx - r * k / 3, cy - r * k / 4, cx + r * k / 3, cy + r * k / 4], fill=shade)
    elif item["damage"] == "tear":
        pts = [(cx + r * np.cos(a) * (0.5 + 0.5 * (i % 2)), cy + r * np.sin(a) * (0.5 + 0.5 * (i % 2)))
               for i, a in enumerate(np.linspace(0, 2 * np.pi, 14, endpoint=False))]
        d.polygon(pts, fill=dark, outline=(40, 25, 10))
    elif item["damage"] == "crush":
        sag = Hh * 0.18 * s
        d.polygon([(x0 + L * 0.45, FLOOR_Y - Hh), (x0 + L, FLOOR_Y - Hh), (x0 + L, FLOOR_Y - Hh + sag),
                   (x0 + L * 0.72, FLOOR_Y - Hh + sag * 1.2)], fill=(214, 218, 222))
        for k in range(3):
            d.line([(x0 + L * (0.55 + 0.12 * k), FLOOR_Y - Hh + sag), (x0 + L * (0.6 + 0.12 * k), FLOOR_Y - Hh * 0.6)],
                   fill=dark, width=2)
    elif item["damage"] == "water":
        overlay = Image.new("RGBA", (W, H), (0, 0, 0, 0))
        od = ImageDraw.Draw(overlay)
        alpha = 110 if item["severity"] == "obvious" else 55
        for k in range(5):
            ox, oy = g.normal(0, r * 0.5, 2)
            od.ellipse([cx + ox - r, cy + oy - r * 0.7, cx + ox + r, cy + oy + r * 0.7], fill=(70, 90, 120, alpha))
        img = Image.alpha_composite(img.convert("RGBA"), overlay).convert("RGB")

    if item["blurred"]:
        img = img.filter(ImageFilter.GaussianBlur(1.6))
    return img


def build_test_set(n: int = 40) -> list[dict]:
    """40 labelled images: 16 undamaged + 6 of each damage type. Some are
    deliberately hard (subtle damage, blur, smudged label)."""
    g = rng(5)
    labels = ["none"] * 16 + ["dent", "tear", "crush", "water"] * 6
    items = []
    IMG_DIR.mkdir(parents=True, exist_ok=True)
    for i, dmg in enumerate(labels):
        item = {
            "id": f"img_{i + 1:02d}",
            "damage": dmg,
            "severity": "n/a" if dmg == "none" else str(g.choice(["obvious", "subtle"], p=[0.6, 0.4])),
            "awb": awb_with_check_digit(int(g.integers(1_000_000, 9_999_999))),
            "pieces": f"{int(g.integers(1, 4))}/{int(g.integers(4, 9))}",
            "dest": str(g.choice(DESTS)),
            "length_cm": int(g.integers(45, 111)),   # whole cm, box drawn to scale
            "height_cm": int(g.integers(35, 81)),
            "blurred": bool(g.random() < 0.2),
            "smudged_label": bool(g.random() < 0.12),
        }
        _draw_item(item, g).save(IMG_DIR / f"{item['id']}.png", optimize=True)
        items.append(item)
    return items


# ----------------------------------------------------------------------------
# 2. Pluggable model interface
# ----------------------------------------------------------------------------
@dataclass
class Prediction:
    damage: str               # one of CLASSES
    damage_confidence: float  # 0-1
    description: str          # free-text damage report (graded by the judge)
    awb: str
    pieces: str
    destination: str
    length_cm: float
    height_cm: float
    read_confidence: float    # 0-1, confidence in the label read


class VisionModel:
    """Interface every model under test implements. A real adapter would send
    the image + VISION_PROMPT to its API and parse JSON into a Prediction
    (see app/api/vision-eval/route.ts for the Claude adapter)."""
    name = "base"

    def predict(self, image_path, item_hint=None) -> Prediction:  # pragma: no cover
        raise NotImplementedError


class SimulatedVisionModel(VisionModel):
    """Stand-in model with seeded error rates. It peeks at ground truth ONLY to
    decide how to be wrong; difficulty (subtle damage, blur, smudge) raises the
    error rate, and confidence is lower (but overlapping) when it is wrong,
    like a real calibrated model."""

    def __init__(self, name, seed_offset, p_detect_obvious, p_detect_subtle, p_false_alarm,
                 p_type_confusion, p_read_clean, p_read_hard, dim_sigma_cm, dim_bias_cm):
        self.name = name
        self.g = rng(50 + seed_offset)
        self.p = dict(obvious=p_detect_obvious, subtle=p_detect_subtle)
        self.p_false_alarm, self.p_type_confusion = p_false_alarm, p_type_confusion
        self.p_read_clean, self.p_read_hard = p_read_clean, p_read_hard
        self.dim_sigma, self.dim_bias = dim_sigma_cm, dim_bias_cm

    def _conf(self, correct: bool) -> float:
        return float(self.g.beta(9, 2) if correct else self.g.beta(3, 3))

    def predict(self, image_path, item_hint=None) -> Prediction:
        t, g = item_hint, self.g
        # --- damage ---
        if t["damage"] == "none":
            dmg = str(g.choice(CLASSES[1:])) if g.random() < self.p_false_alarm else "none"
        else:
            p = self.p[t["severity"]] * (0.85 if t["blurred"] else 1.0)
            if g.random() > p:
                dmg = "none"
            elif g.random() < self.p_type_confusion:
                dmg = str(g.choice([c for c in CLASSES[1:] if c != t["damage"]]))
            else:
                dmg = t["damage"]
        # --- label read: each hard factor lowers accuracy ---
        hard = t["blurred"] or t["smudged_label"]
        p_read = self.p_read_hard if hard else self.p_read_clean
        awb = t["awb"]
        if g.random() > p_read:  # typical OCR confusion: swap one digit
            k = int(g.integers(4, len(awb)))
            awb = awb[:k] + str((int(awb[k]) + int(g.integers(1, 9))) % 10) + awb[k + 1:]
        pieces = t["pieces"] if g.random() < (p_read + 1) / 2 else t["pieces"][::-1]
        dest = t["dest"] if g.random() < (p_read + 1) / 2 else str(g.choice(DESTS))
        # --- dimensions ---
        L = t["length_cm"] + self.dim_bias + g.normal(0, self.dim_sigma)
        Hh = t["height_cm"] + self.dim_bias + g.normal(0, self.dim_sigma)
        # --- free-text report (what the judge grades) ---
        if dmg == "none":
            desc = "No visible damage. Box intact." if g.random() < 0.8 else "Looks fine."
        else:
            loc = "on the right side of the front face" if g.random() < 0.75 else ""
            action = " Photograph and hold for inspection before build-up." if g.random() < 0.7 else ""
            desc = f"{dmg.capitalize()} damage {loc}.{action}".replace(" .", ".")
        return Prediction(
            damage=dmg, damage_confidence=self._conf(dmg == t["damage"]), description=desc,
            awb=awb, pieces=pieces, destination=dest,
            length_cm=round(float(L), 1), height_cm=round(float(Hh), 1),
            read_confidence=self._conf(awb == t["awb"]),
        )


MODELS = [
    SimulatedVisionModel("Model A: frontier VLM (simulated)", 1, p_detect_obvious=0.99, p_detect_subtle=0.85,
                         p_false_alarm=0.06, p_type_confusion=0.08, p_read_clean=0.99, p_read_hard=0.85,
                         dim_sigma_cm=2.2, dim_bias_cm=0.5),
    SimulatedVisionModel("Model B: small VLM (simulated)", 2, p_detect_obvious=0.92, p_detect_subtle=0.55,
                         p_false_alarm=0.12, p_type_confusion=0.2, p_read_clean=0.95, p_read_hard=0.6,
                         dim_sigma_cm=5.0, dim_bias_cm=-2.0),
]


# ----------------------------------------------------------------------------
# 3. Scoring (the same rules the live route applies)
# ----------------------------------------------------------------------------
def judge_rubric(pred: Prediction, truth: dict) -> dict:
    """Deterministic stand-in for an LLM judge. Rubric, 1-5 each:
       accuracy      - does the report name the right damage (or none)?
       completeness  - does it say WHERE the damage is?
       actionability - does it say what the handler should do?"""
    right = pred.damage == truth["damage"]
    text = pred.description.lower()
    acc = 5 if right else (3 if (pred.damage != "none") == (truth["damage"] != "none") else 1)
    if truth["damage"] == "none":
        comp = 5 if right else 2
        act = 5 if right else 2
    else:
        comp = 5 if ("side" in text or "face" in text or "corner" in text) else 3
        act = 5 if ("hold" in text or "inspect" in text) else 2
    return {"accuracy": acc, "completeness": comp, "actionability": act}


def score_model(model: VisionModel, items: list[dict]) -> dict:
    rows = []
    for t in items:
        p = model.predict(IMG_DIR / f"{t['id']}.png", item_hint=t)
        j = judge_rubric(p, t)
        rows.append({
            "id": t["id"],
            "pred_damage": p.damage, "damage_conf": round(p.damage_confidence, 3),
            "damage_correct": p.damage == t["damage"],
            "detect_correct": (p.damage != "none") == (t["damage"] != "none"),
            "awb_pred": p.awb, "awb_correct": p.awb == t["awb"],
            "pieces_correct": p.pieces == t["pieces"], "dest_correct": p.destination == t["dest"],
            "read_conf": round(p.read_confidence, 3),
            "length_pred": p.length_cm, "height_pred": p.height_cm,
            "dim_abs_err": (abs(p.length_cm - t["length_cm"]) + abs(p.height_cm - t["height_cm"])) / 2,
            "description": p.description, "judge": j,
        })

    truth_dmg = np.array([t["damage"] != "none" for t in items])
    pred_dmg = np.array([r["pred_damage"] != "none" for r in rows])
    tp = int((truth_dmg & pred_dmg).sum()); fp = int((~truth_dmg & pred_dmg).sum()); fn = int((truth_dmg & ~pred_dmg).sum())
    precision = tp / (tp + fp) if tp + fp else 0.0
    recall = tp / (tp + fn) if tp + fn else 0.0
    f1 = 2 * precision * recall / (precision + recall) if precision + recall else 0.0

    # 5x5 confusion matrix: rows = truth, cols = prediction.
    idx = {c: i for i, c in enumerate(CLASSES)}
    cm = np.zeros((5, 5), dtype=int)
    for t, r in zip(items, rows):
        cm[idx[t["damage"]], idx[r["pred_damage"]]] += 1

    dims = np.array([r["dim_abs_err"] for r in rows])
    judge_mean = float(np.mean([np.mean(list(r["judge"].values())) for r in rows]))
    metrics = {
        "damage_precision": precision, "damage_recall": recall, "damage_f1": f1,
        "damage_type_accuracy": float(np.mean([r["damage_correct"] for r in rows])),
        "awb_accuracy": float(np.mean([r["awb_correct"] for r in rows])),
        "pieces_accuracy": float(np.mean([r["pieces_correct"] for r in rows])),
        "dest_accuracy": float(np.mean([r["dest_correct"] for r in rows])),
        "dims_mae_cm": float(dims.mean()), "dims_within_3cm": float((dims <= 3).mean()),
        "judge_mean": judge_mean,
        "judge_by_criterion": {k: float(np.mean([r["judge"][k] for r in rows])) for k in ["accuracy", "completeness", "actionability"]},
    }
    gate = {}
    for k, rule in GATE.items():
        v = metrics[k]
        gate[k] = bool(v >= rule["min"]) if "min" in rule else bool(v <= rule["max"])
    print(f"  vision: {model.name}: damage P {precision:.2f} R {recall:.2f}, AWB {metrics['awb_accuracy']:.2f}, "
          f"dims MAE {metrics['dims_mae_cm']:.1f} cm, gate {sum(gate.values())}/{len(gate)}")
    return {"name": model.name, "metrics": metrics, "confusion": cm.tolist(), "gate": gate, "items": rows}


VISION_PROMPT = (
    "You are inspecting an air cargo package photo for a terminal acceptance check. "
    "The backdrop is a grid of 10 cm squares; the box stands on the floor line. "
    "Return: the damage class (none, dent, tear, crush, water), your confidence 0-1, "
    "a one-sentence damage report saying what and where and what the handler should do, "
    "the AWB number, pieces (e.g. 2/5) and destination code exactly as printed on the label, "
    "the box's visible length and height in cm estimated from the grid, and your confidence 0-1 in the label read."
)


def run() -> dict:
    items = build_test_set()
    results = [score_model(m, items) for m in MODELS]
    return {
        "meta": {"as_of": AS_OF, "seed": SEED, "synthetic": True},
        "classes": CLASSES,
        "gate": GATE,
        "prompt": VISION_PROMPT,
        "test_set": items,
        "models": results,
        "notes": {
            "simulated": "Precomputed results come from two simulated model profiles with seeded error rates; "
                         "the judge here is a deterministic rubric. Set ANTHROPIC_API_KEY in Vercel to evaluate a "
                         "real Claude model with a real LLM judge on the same images.",
        },
    }


if __name__ == "__main__":
    from common import write_json
    write_json("vision_eval.json", run())
    print(json.dumps({"images": len(list(IMG_DIR.glob('*.png')))}))
