"""
Use case 5: Document and process AI.

Pipeline:  synthetic shipments -> AWB rendered as noisy semi-structured text
           -> extractor (pluggable) -> schema -> per-field accuracy
           -> pre-customs validation rules -> compare with customs-hold outcome

Interview talking points
------------------------
* Ground truth first: we generate the true field values, THEN render them as
  OCR-like text (O/0 swaps, missing labels, shuffled field order, wrapped
  lines). Because we keep the truth, extraction accuracy can be scored
  exactly, field by field.
* Pluggable extractor: anything with `.extract(text) -> dict` in the AWB
  schema can be evaluated by the same harness. The baseline here is a
  deterministic regex extractor; an LLM extractor would be another class
  with the same method (see `LLMExtractor` stub) - no harness changes.
* Validation rules run on the EXTRACTED values plus the linked-document
  inventory, exactly as they would in production, so extraction errors flow
  through into false alarms or missed issues.
* Customs holds are a synthetic outcome that is more likely when real issues
  exist, plus random inspections that no rule can predict. We report how many
  holds the rules would have flagged before arrival (recall), how many flags
  were real (precision), and the hold-hours avoided under a stated assumption.
"""
import re

import numpy as np

from config import AS_OF, SEED, rng

N_SHIPMENTS = 200
FIELDS = ["awb", "shipper", "consignee", "origin", "destination", "pieces",
          "gross_kg", "chargeable_kg", "commodity", "hs_code", "handling"]
FIELD_LABELS = {
    "awb": "AWB number", "shipper": "Shipper", "consignee": "Consignee", "origin": "Origin",
    "destination": "Destination", "pieces": "Pieces", "gross_kg": "Gross weight",
    "chargeable_kg": "Chargeable weight", "commodity": "Commodity", "hs_code": "HS code",
    "handling": "Handling codes",
}

# Pre-customs validation rules (id, label, recommended action).
RULES = [
    ("missing_invoice", "Commercial invoice missing", "Request invoice from shipper/forwarder before arrival"),
    ("missing_packing_list", "Packing list missing", "Request packing list; hold build-up until received"),
    ("dgr_no_dgd", "DGR without DG declaration", "Stop: obtain Shipper's Declaration for Dangerous Goods"),
    ("weight_mismatch", "AWB vs packing-list weight > 5%", "Re-weigh on acceptance; amend AWB if confirmed"),
    ("pieces_mismatch", "Pieces mismatch AWB vs packing list", "Piece-count check at acceptance; amend manifest"),
    ("hs_invalid", "HS code missing or invalid", "Ask broker for 6-digit HS code before lodgement"),
    ("awb_check_digit", "AWB check digit invalid", "Verify AWB number with airline; correct the record"),
    ("consignee_missing", "Consignee missing", "Obtain consignee name/address from forwarder"),
]
HOLD_HOURS = 18          # assumed average customs-hold duration (hours)
FIX_RATE = 0.7           # assumed share of flagged holds resolved if fixed pre-arrival

SHIPPERS = ["Shenzhen Brightway Electronics", "Penang Precision Parts Sdn Bhd", "Kerala Spice Exporters",
            "Bangkok Orchid Farms", "Hanoi Garment Co", "Pune Pharma Labs Pvt Ltd", "Osaka Robotics KK",
            "Jakarta Seafood Trading", "Melbourne Fresh Produce", "Busan Auto Components"]
CONSIGNEES = ["Rotterdam Logistics BV", "Frankfurt Medical Supplies GmbH", "Chicago Retail Imports LLC",
              "Dubai Gold Souk Traders", "London Fashion House Ltd", "Sydney Tech Distributors",
              "Singapore Cold Chain Pte Ltd", "Paris Gourmet SARL", "Nairobi Agro Imports"]
AIRPORTS = ["SIN", "HKG", "PVG", "BKK", "BOM", "SYD", "FRA", "AMS", "LHR", "ORD", "DXB", "NRT", "ICN", "CGK"]
COMMODITIES = [  # (description, hs6, handling codes)
    ("ELECTRONIC COMPONENTS", "854231", ["EAP"]),
    ("LITHIUM ION BATTERIES", "850760", ["DGR", "ELI"]),
    ("FRESH ORCHIDS", "060313", ["PER", "PEF"]),
    ("PHARMACEUTICALS", "300490", ["PIL", "COL"]),
    ("FROZEN SEAFOOD", "030617", ["PER", "PES"]),
    ("GARMENTS", "620462", []),
    ("MACHINE PARTS", "847990", []),
    ("PAINT (FLAMMABLE)", "320890", ["DGR", "RFL"]),
    ("SPICES", "090441", ["PER"]),
    ("AUTO PARTS", "870899", []),
]


def check_digit(serial7: int) -> int:
    """IATA AWB check digit: the 8th digit is the first 7 serial digits mod 7."""
    return serial7 % 7


def make_truth(g: np.random.Generator) -> list[dict]:
    """True field values + linked-document inventory + deliberate defects."""
    ships = []
    for i in range(N_SHIPMENTS):
        desc, hs, handling = COMMODITIES[int(g.integers(len(COMMODITIES)))]
        serial = int(g.integers(1_000_000, 9_999_999))
        cd = check_digit(serial)
        bad_cd = g.random() < 0.04
        if bad_cd:
            cd = (cd + int(g.integers(1, 6))) % 7  # deliberate typo in the number
        pieces = int(g.integers(1, 60))
        gross = float(round(pieces * g.uniform(4, 45), 1))
        volumetric = gross * g.uniform(0.7, 1.8)
        orig, dest = g.choice(AIRPORTS, 2, replace=False)
        hs_bad = g.random() < 0.06
        t = {
            "awb": f"SYN-{serial}{cd}",  # SYN- = synthetic; never a real airline prefix
            "shipper": str(g.choice(SHIPPERS)),
            "consignee": "" if g.random() < 0.03 else str(g.choice(CONSIGNEES)),
            "origin": str(orig), "destination": str(dest),
            "pieces": pieces, "gross_kg": gross,
            "chargeable_kg": float(round(max(gross, volumetric) * 2) / 2),  # rounded up to 0.5 kg
            "commodity": desc,
            "hs_code": (str(g.choice(["", "99", "1234"])) if hs_bad else hs),
            "handling": " ".join(sorted(handling)),
        }
        is_dgr = "DGR" in handling
        # Linked documents (some deliberately missing or inconsistent).
        docs = {
            "invoice": g.random() > 0.05,
            "packing_list": g.random() > 0.05,
            "dg_declaration": is_dgr and g.random() > 0.3,
        }
        pl_weight = gross * (g.uniform(1.07, 1.25) if g.random() < 0.06 else g.uniform(0.99, 1.01))
        pl_pieces = pieces + (int(g.choice([-2, -1, 1, 3])) if g.random() < 0.05 else 0)
        ships.append({"id": t["awb"], "truth": t, "docs": docs, "is_dgr": is_dgr,
                      "pl_weight": round(pl_weight, 1), "pl_pieces": pl_pieces, "bad_cd": bad_cd})
    return ships


# ---------------------------------------------------------------- rendering
def _ocr_noise(s: str, g: np.random.Generator, p: float) -> str:
    """Simulate OCR confusions on digits: 0<->O, 1<->I, 5<->S."""
    swap = {"0": "O", "1": "I", "5": "S"}
    return "".join(swap[c] if c in swap and g.random() < p else c for c in s)


def render_awb(t: dict, g: np.random.Generator) -> str:
    """Render the truth as one of three semi-structured layouts with noise."""
    noise = 0.08
    drop_label = lambda: g.random() < 0.08  # noqa: E731  (label missing on the scan)
    lines = {
        "awb": f"AWB No: {_ocr_noise(t['awb'], g, noise)}" if not drop_label() else _ocr_noise(t["awb"], g, noise),
        "shipper": f"Shipper's Name and Address\n{t['shipper']}",
        "consignee": f"Consignee's Name and Address\n{t['consignee'] or ' '}",
        "route": f"Airport of Departure: {t['origin']}   Airport of Destination: {t['destination']}",
        "pieces": f"No. of Pieces: {_ocr_noise(str(t['pieces']), g, noise)}",
        "gross": f"Gross Weight (kg): {_ocr_noise(f'{t['gross_kg']:.1f}', g, noise)}",
        "charge": f"Chargeable Weight: {_ocr_noise(f'{t['chargeable_kg']:.1f}', g, noise)} K",
        "goods": f"Nature and Quantity of Goods: {t['commodity']}",
        "hs": f"HS Code: {_ocr_noise(t['hs_code'], g, noise)}" if t["hs_code"] else "HS Code:",
        "handling": f"Handling Information: SHC {t['handling']}" if t["handling"] else "Handling Information: NIL",
    }
    # Realistic scan/format variants the baseline only partly handles:
    if g.random() < 0.06:  # European decimal comma in the weight
        lines["gross"] = f"Gross Weight (kg): {t['gross_kg']:.1f}".replace(".", ",")
    if g.random() < 0.05:
        lines["charge"] = f"Chargeable Weight: {t['chargeable_kg']:.1f} K".replace(".", ",")
    if t["hs_code"] and len(t["hs_code"]) == 6 and g.random() < 0.08:  # HS written as 8542.31
        lines["hs"] = f"HS Code: {t['hs_code'][:4]}.{t['hs_code'][4:]}"
    if " " in t["commodity"] and g.random() < 0.08:  # description wraps
        a, b = t["commodity"].rsplit(" ", 1)
        lines["goods"] = f"Nature and Quantity of Goods: {a}\n{b}"
    if t["handling"] and g.random() < 0.10:  # SHC prefix missing
        lines["handling"] = f"Handling Information: {t['handling']}"
    if t["consignee"] and g.random() < 0.05:  # OCR swap inside a name
        lines["consignee"] = "Consignee's Name and Address\n" + t["consignee"].replace("o", "0", 1)
    if g.random() < 0.04:  # alternative label
        lines["pieces"] = f"Pcs: {t['pieces']}"
    # Long names occasionally wrap onto a second line on the scan.
    if g.random() < 0.15 and " " in t["shipper"]:
        a, b = t["shipper"].rsplit(" ", 1)
        lines["shipper"] = f"Shipper's Name and Address\n{a}\n{b}"
    layout = int(g.integers(3))
    order = [
        ["awb", "shipper", "consignee", "route", "pieces", "gross", "charge", "goods", "hs", "handling"],
        ["awb", "route", "shipper", "consignee", "goods", "hs", "pieces", "gross", "charge", "handling"],
        ["shipper", "consignee", "awb", "route", "handling", "goods", "pieces", "gross", "charge", "hs"],
    ][layout]
    header = "AIR WAYBILL  -  NOT NEGOTIABLE\n"
    return header + "\n".join(lines[k] for k in order)


# ---------------------------------------------------------------- extractors
class Extractor:
    """Pluggable interface. Any extractor returns a dict with keys FIELDS."""
    name = "base"

    def extract(self, text: str) -> dict:  # pragma: no cover
        raise NotImplementedError


class RegexExtractor(Extractor):
    """Deterministic baseline: label-anchored regexes + light normalisation.
    Fails where real scans fail: missing labels, wrapped lines, OCR swaps it
    can't safely undo (e.g. in names)."""
    name = "Regex baseline"

    @staticmethod
    def _digits(s: str) -> str:
        # Undo OCR swaps inside fields that MUST be numeric.
        return s.translate(str.maketrans({"O": "0", "o": "0", "I": "1", "l": "1", "S": "5"}))

    def _after_label(self, text: str, label: str) -> str:
        m = re.search(label + r"\n([^\n]*)", text)
        return m.group(1).strip() if m else ""

    def extract(self, text: str) -> dict:
        out = {f: "" for f in FIELDS}
        m = re.search(r"AWB No:\s*SYN-([0-9OIS]{8})", text)
        if m:
            # Only the serial is numeric; the "SYN" prefix must not be "fixed" to 5YN.
            out["awb"] = "SYN-" + self._digits(m.group(1))
        # (No fallback when the "AWB No:" label is missing: a known baseline gap.)
        out["shipper"] = self._after_label(text, r"Shipper's Name and Address")
        out["consignee"] = self._after_label(text, r"Consignee's Name and Address")
        m = re.search(r"Departure:\s*([A-Z]{3}).*?Destination:\s*([A-Z]{3})", text)
        if m:
            out["origin"], out["destination"] = m.group(1), m.group(2)
        m = re.search(r"No\. of Pieces:\s*([0-9OIS]+)", text)
        if m:
            out["pieces"] = int(self._digits(m.group(1)))
        m = re.search(r"Gross Weight \(kg\):\s*([0-9OIS.]+)", text)
        if m:
            out["gross_kg"] = float(self._digits(m.group(1)))
        m = re.search(r"Chargeable Weight:\s*([0-9OIS.]+)", text)
        if m:
            out["chargeable_kg"] = float(self._digits(m.group(1)))
        m = re.search(r"Nature and Quantity of Goods:\s*([^\n]+)", text)
        if m:
            out["commodity"] = m.group(1).strip()
        m = re.search(r"HS Code:[ \t]*([0-9OIS]*)", text)
        if m:
            out["hs_code"] = self._digits(m.group(1))
        m = re.search(r"SHC ([A-Z ]+)", text)
        out["handling"] = " ".join(sorted(m.group(1).split())) if m else ""
        return out


class LLMExtractor(Extractor):
    """Where a language-model extractor plugs in: send `text` with the JSON
    schema of FIELDS, parse the JSON reply, return the same dict. It is NOT
    called here (no network in the offline pipeline); the harness would score
    it with exactly the same `score_fields` function."""
    name = "LLM (not run offline)"


# ---------------------------------------------------------------- scoring
def field_correct(field: str, pred, truth) -> bool:
    """Exact match after normalisation; weights within 0.5 kg."""
    if field in ("gross_kg", "chargeable_kg"):
        return pred != "" and abs(float(pred) - float(truth)) <= 0.5
    if field == "pieces":
        return pred != "" and int(pred) == int(truth)
    norm = lambda s: re.sub(r"\s+", " ", str(s)).strip().upper()  # noqa: E731
    return norm(pred) == norm(truth)


def awb_valid(awb: str) -> bool:
    m = re.fullmatch(r"SYN-(\d{7})(\d)", awb or "")
    return bool(m) and check_digit(int(m.group(1))) == int(m.group(2))


def validate(ex: dict, s: dict) -> list[str]:
    """Run every pre-customs rule on the extracted fields + document inventory."""
    flags = []
    if not s["docs"]["invoice"]:
        flags.append("missing_invoice")
    if not s["docs"]["packing_list"]:
        flags.append("missing_packing_list")
    if "DGR" in ex["handling"].split() and not s["docs"]["dg_declaration"]:
        flags.append("dgr_no_dgd")
    if s["docs"]["packing_list"] and ex["gross_kg"] != "" and abs(s["pl_weight"] - ex["gross_kg"]) / s["pl_weight"] > 0.05:
        flags.append("weight_mismatch")
    if s["docs"]["packing_list"] and ex["pieces"] != "" and s["pl_pieces"] != ex["pieces"]:
        flags.append("pieces_mismatch")
    if not re.fullmatch(r"\d{6}", ex["hs_code"] or ""):
        flags.append("hs_invalid")
    if not awb_valid(ex["awb"]):
        flags.append("awb_check_digit")
    if not ex["consignee"].strip():
        flags.append("consignee_missing")
    return flags


def true_issues(s: dict) -> list[str]:
    """The real defects (from the truth), used to generate hold outcomes."""
    t = s["truth"]
    out = []
    if not s["docs"]["invoice"]:
        out.append("missing_invoice")
    if not s["docs"]["packing_list"]:
        out.append("missing_packing_list")
    if s["is_dgr"] and not s["docs"]["dg_declaration"]:
        out.append("dgr_no_dgd")
    if s["docs"]["packing_list"] and abs(s["pl_weight"] - t["gross_kg"]) / s["pl_weight"] > 0.05:
        out.append("weight_mismatch")
    if s["docs"]["packing_list"] and s["pl_pieces"] != t["pieces"]:
        out.append("pieces_mismatch")
    if not re.fullmatch(r"\d{6}", t["hs_code"]):
        out.append("hs_invalid")
    if s["bad_cd"]:
        out.append("awb_check_digit")
    if not t["consignee"]:
        out.append("consignee_missing")
    return out


# How strongly each real issue raises the chance of a customs hold.
HOLD_WEIGHT = {"missing_invoice": 0.7, "missing_packing_list": 0.45, "dgr_no_dgd": 0.85, "weight_mismatch": 0.4,
               "pieces_mismatch": 0.35, "hs_invalid": 0.6, "awb_check_digit": 0.3, "consignee_missing": 0.55}


def run() -> dict:
    g = rng(6)
    ships = make_truth(g)
    extractor: Extractor = RegexExtractor()

    rule_ids = [r[0] for r in RULES]
    per_field = {f: 0 for f in FIELDS}
    all_correct = 0
    records, examples = [], []
    for k, s in enumerate(ships):
        text = render_awb(s["truth"], g)
        ex = extractor.extract(text)
        correct = {f: field_correct(f, ex[f], s["truth"][f]) for f in FIELDS}
        for f in FIELDS:
            per_field[f] += correct[f]
        all_correct += all(correct.values())

        flags = validate(ex, s)
        issues = true_issues(s)
        # Hold probability: 3% random inspection + noisy-OR of real issues.
        p_clear = 0.97 * np.prod([1 - HOLD_WEIGHT[i] for i in issues])
        hold = int(g.random() > p_clear)
        records.append({"id": s["id"], "flags": [rule_ids.index(f) for f in flags], "hold": hold,
                        # real defects (from the truth): lets the page separate genuine
                        # issues from false flags caused by extraction errors
                        "issues": [rule_ids.index(i) for i in issues],
                        "route": f"{s['truth']['origin']}-{s['truth']['destination']}",
                        "commodity": s["truth"]["commodity"], "n_wrong": sum(not v for v in correct.values())})
        # Keep a handful of varied examples with full text for the viewer.
        if len(examples) < 6 and (k % 9 == 0 or (flags and len(examples) < 3)):
            examples.append({
                "id": s["id"], "text": text, "flags": flags,
                "docs": s["docs"], "pl_weight": s["pl_weight"], "pl_pieces": s["pl_pieces"],
                "fields": [{"field": f, "label": FIELD_LABELS[f], "extracted": ex[f], "truth": s["truth"][f],
                            "correct": correct[f]} for f in FIELDS],
            })

    holds = sum(r["hold"] for r in records)
    flagged = [r for r in records if r["flags"]]
    tp = sum(r["hold"] for r in flagged)
    recall = tp / holds if holds else 0.0
    precision = tp / len(flagged) if flagged else 0.0
    acc = {f: per_field[f] / N_SHIPMENTS for f in FIELDS}

    print(f"  documents: doc-level all-correct {all_correct / N_SHIPMENTS:.0%}, weakest field "
          f"{min(acc, key=acc.get)} {min(acc.values()):.0%}, rules recall {recall:.0%} precision {precision:.0%}")

    return {
        "extractor": extractor.name,
        "n_docs": N_SHIPMENTS,
        "field_accuracy": [{"field": f, "label": FIELD_LABELS[f], "accuracy": acc[f]} for f in FIELDS],
        "doc_all_correct": all_correct / N_SHIPMENTS,
        "rules": [{"id": r[0], "label": r[1], "action": r[2]} for r in RULES],
        "shipments": records,  # compact: rule indices + hold label per shipment
        "holds": holds,
        "flagged": len(flagged),
        "recall": recall,
        "precision": precision,
        "assumptions": {"hold_hours": HOLD_HOURS, "fix_rate": FIX_RATE},
        "hold_hours_avoided": tp * HOLD_HOURS * FIX_RATE,
        "examples": examples,
    }


if __name__ == "__main__":
    from common import write_json

    write_json("documents.json", {"meta": {"as_of": AS_OF, "seed": SEED, "synthetic": True}, **run()})
