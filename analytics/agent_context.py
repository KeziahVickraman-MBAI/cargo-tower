"""
Context data for the simulated agent workflow on the Early warning page.

When an alert reaches Act, the browser walks through a deterministic "draft
response": standby call-in list, forwarder document requests and airline
pre-alerts, ending with a duty-manager approval step. Those drafts need
facts the forecast does not have, so this module adds them:

* a standby roster: who could be called in, for which shift, with which
  skills, and how long since their last shift (rest rule);
* for each upcoming shipment: a fictional forwarder and airline, and which
  documents are missing (only for shipments the delay-risk data already
  marks as documents-incomplete, so the two views always agree).

It uses its OWN random stream (rng(8)), so adding it does not move any number
in the forecast, delay-risk model or other pages. All names are fictional.
"""
from config import SHIFTS, rng

STANDBY_PER_SHIFT = 6
MIN_REST_H = 11  # rest rule: no call-in within 11h of the end of a previous shift
SKILLS = ["DG-certified", "Cold chain", "Forklift", "ULD build-up"]
SKILL_P = [0.30, 0.30, 0.55, 0.45]

# Fictional companies (no real forwarder or airline names).
FORWARDERS = ["Lumen Logistics", "Bluewater Forwarding", "Orchid Freight Services",
              "Kestrel Global Logistics", "Tidewater Cargo Agents", "Summit Express Forwarding"]
AIRLINES = ["Northwind Cargo", "Lumora Air Cargo", "Coral Sky Cargo",
            "Harbourline Air Freight", "Equinox Air Cargo"]

# Which document is most likely missing, by product.
DOCS_BY_PRODUCT = {
    "Dangerous goods": ["Shipper's Declaration for Dangerous Goods", "Commercial invoice"],
    "Pharma": ["Temperature log", "Commercial invoice"],
    "Perishable": ["Health certificate", "Packing list"],
    "Express": ["Commercial invoice", "Packing list"],
    "E-commerce": ["Commercial invoice", "Packing list"],
    "General": ["Commercial invoice", "Packing list"],
}


def standby_roster() -> list[dict]:
    g = rng(8)
    out = []
    n = 0
    for s in SHIFTS:
        for _ in range(STANDBY_PER_SHIFT):
            n += 1
            skills = [k for k, p in zip(SKILLS, SKILL_P) if g.random() < p]
            out.append({
                "id": f"STB-{n:02d}",
                "shift": s["name"],
                "skills": skills,
                # Hours since the end of their last shift; under MIN_REST_H means not callable.
                "rest_h": int(g.choice([6, 9, 12, 14, 16, 20, 24, 36, 48])),
            })
    return out


def enrich_shipments(upcoming: list[dict]) -> None:
    """Add forwarder, airline and missing documents to each upcoming shipment (in place)."""
    g = rng(9)
    for s in upcoming:
        s["forwarder"] = str(g.choice(FORWARDERS))
        s["airline"] = str(g.choice(AIRLINES))
        if s.get("docs_complete", 1):
            s["docs_missing"] = []
        else:
            options = DOCS_BY_PRODUCT[s["product"]]
            k = 1 + int(g.random() < 0.25)  # usually one document, sometimes two
            s["docs_missing"] = options[:k]
        s.pop("docs_complete", None)


def run(delay_risk_result: dict) -> dict:
    enrich_shipments(delay_risk_result["upcoming"])
    return {"min_rest_h": MIN_REST_H, "standby": standby_roster()}
