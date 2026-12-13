"""
Use case 3: Flow optimisation inside the terminal.

Three classic operations-research heuristics, each compared with "current
practice" on the same synthetic inputs:

  1. Slotting   - put shipments that fly soonest in the slots nearest the
                  build-up area (sort by time-to-next-flight, nearest free slot).
  2. ULD build  - greedy bin-packing: first-fit DECREASING vs first-fit in
                  arrival order, measuring ULDs used and load factor.
  3. Truck docks - discrete-event simulation of the landside truck queue,
                  before (walk-in peaks) vs after (appointment smoothing).

Interview talking points
------------------------
* These are heuristics, not exact optimisers: they run in milliseconds, are
  easy to explain to a shift supervisor and are typically within a few % of
  optimal. We show a lower bound for bin-packing so the gap is visible.
* "Before" is a fair baseline: same shipments, same slots, same docks; only
  the decision rule changes.
* The queue is simulated over 30 seeded days so averages and P90 waits are
  stable; the browser adds an Erlang-C (M/M/c) approximation for a
  what-if on the number of docks.
"""
import math

import numpy as np

from config import AS_OF, SEED, rng

# ---------------------------------------------------------------------------
# 1. Slotting
# ---------------------------------------------------------------------------
# Zones by one-way walking/driving distance from the build-up (outbound) area.
ZONES = [
    {"zone": "A", "slots": 40, "dist_min": 15, "dist_max": 35},   # near
    {"zone": "B", "slots": 60, "dist_min": 40, "dist_max": 80},   # mid
    {"zone": "C", "slots": 80, "dist_min": 90, "dist_max": 150},  # far
]
N_STORED = 150
URGENT_H = 6  # shipments flying within 6h are "urgent" picks
BUCKETS = [("< 6h", 0, 6), ("6-24h", 6, 24), ("> 24h", 24, 1e9)]


def _bucket(h: float) -> str:
    return next(name for name, lo, hi in BUCKETS if lo <= h < hi)


def slotting(g: np.random.Generator) -> dict:
    # Slots: each has a zone and a distance; sorted nearest-first.
    slots = []
    for z in ZONES:
        for d in np.linspace(z["dist_min"], z["dist_max"], z["slots"]):
            slots.append((z["zone"], float(d)))
    slots.sort(key=lambda s: s[1])

    # Stored shipments in ARRIVAL order, each with hours to its next flight.
    ttnf = np.round(g.gamma(1.6, 9.0, N_STORED) + 0.5, 1)

    # BEFORE (current practice): each arriving shipment goes to whichever slot
    # is free when it is put away, which is effectively random w.r.t. urgency.
    before_idx = g.permutation(len(slots))[:N_STORED]
    # AFTER (heuristic): most urgent shipment gets the nearest slot, and so on.
    order = np.argsort(ttnf, kind="stable")
    after_idx = np.empty(N_STORED, dtype=int)
    after_idx[order] = np.arange(N_STORED)

    def evaluate(assign):
        dist = np.array([slots[i][1] for i in assign])
        zone = np.array([slots[i][0] for i in assign])
        travel = 2 * dist  # round trip per pick, metres
        urgent = ttnf < URGENT_H
        counts = {f"{z}|{b}": 0 for z in "ABC" for b, *_ in BUCKETS}
        for zz, h in zip(zone, ttnf):
            counts[f"{zz}|{_bucket(h)}"] += 1
        return {
            "travel_total_m": float(travel.sum()),
            "travel_avg_m": float(travel.mean()),
            "urgent_travel_total_m": float(travel[urgent].sum()),
            "urgent_travel_avg_m": float(travel[urgent].mean()),
            "urgent_in_A_pct": float((zone[urgent] == "A").mean() * 100),
            "counts": counts,
        }

    b, a = evaluate(before_idx), evaluate(after_idx)
    matrix = [
        {"zone": z, "bucket": bk, "before": b["counts"][f"{z}|{bk}"], "after": a["counts"][f"{z}|{bk}"]}
        for z in "ABC" for bk, *_ in BUCKETS
    ]
    for d in (a, b):
        d.pop("counts")
    return {
        "zones": ZONES,
        "n_stored": N_STORED,
        "n_urgent": int((ttnf < URGENT_H).sum()),
        "urgent_hours": URGENT_H,
        "before": b,
        "after": a,
        "matrix": matrix,
        "urgent_travel_reduction_pct": (1 - a["urgent_travel_total_m"] / b["urgent_travel_total_m"]) * 100,
        "total_travel_reduction_pct": (1 - a["travel_total_m"] / b["travel_total_m"]) * 100,
    }


# ---------------------------------------------------------------------------
# 2. ULD bin-packing
# ---------------------------------------------------------------------------
# Assumption: main-deck PMC pallet (96x125in), usable ~10.0 m3 and 4,600 kg
# after contour losses. Non-stackable pieces waste the space above them, so we
# count them at 1.5x their volume.
ULD = {"type": "PMC", "volume_m3": 10.0, "max_kg": 4600}
N_PIECES = 80
NONSTACK_FACTOR = 1.5


def packing(g: np.random.Generator) -> dict:
    vol = np.round(np.clip(g.lognormal(0.6, 0.7, N_PIECES), 0.15, 7.0), 2)  # median ~1.8 m3
    density = g.uniform(90, 420, N_PIECES)               # kg per m3
    kg = np.round(vol * density)
    nonstack = g.random(N_PIECES) < 0.12
    eff_vol = np.where(nonstack, vol * NONSTACK_FACTOR, vol)

    def first_fit(order):
        """Put each piece into the FIRST open ULD with room in BOTH volume and
        weight; open a new ULD if none fits."""
        ulds = []  # each: [used_vol, used_kg, pieces]
        for i in order:
            for u in ulds:
                if u[0] + eff_vol[i] <= ULD["volume_m3"] and u[1] + kg[i] <= ULD["max_kg"]:
                    u[0] += eff_vol[i]; u[1] += kg[i]; u[2] += 1
                    break
            else:
                ulds.append([eff_vol[i], kg[i], 1])
        return ulds

    before = first_fit(range(N_PIECES))  # arrival order (current practice)
    # First-fit decreasing on the "dominant" dimension: a piece's size is the
    # larger of its volume share and weight share of a ULD, so heavy-dense
    # and bulky-light pieces are both treated as big.
    key = np.maximum(eff_vol / ULD["volume_m3"], kg / ULD["max_kg"])
    after = first_fit(np.argsort(-key, kind="stable"))

    # Lower bound: no packing can use fewer ULDs than total volume / capacity
    # (or total weight / capacity), whichever is larger.
    lb = math.ceil(max(eff_vol.sum() / ULD["volume_m3"], kg.sum() / ULD["max_kg"]))

    def summary(ulds):
        v = np.array([u[0] for u in ulds]) / ULD["volume_m3"]
        w = np.array([u[1] for u in ulds]) / ULD["max_kg"]
        return {
            "ulds": len(ulds),
            "volume_lf_pct": float(eff_vol.sum() / (len(ulds) * ULD["volume_m3"]) * 100),
            "weight_lf_pct": float(kg.sum() / (len(ulds) * ULD["max_kg"]) * 100),
            "per_uld": [{"n": k + 1, "vol_pct": float(v[k] * 100), "kg_pct": float(w[k] * 100), "pieces": int(ulds[k][2])}
                        for k in range(len(ulds))],
        }

    return {
        "uld": ULD,
        "n_pieces": N_PIECES,
        "n_nonstack": int(nonstack.sum()),
        "nonstack_factor": NONSTACK_FACTOR,
        "total_volume_m3": float(eff_vol.sum()),
        "total_kg": float(kg.sum()),
        "lower_bound": lb,
        "before": summary(before),
        "after": summary(after),
    }


# ---------------------------------------------------------------------------
# 3. Truck dock queue
# ---------------------------------------------------------------------------
HOURS = list(range(6, 22))  # landside opening hours 06:00-21:59
# Walk-in arrival rate (trucks/hour): forwarders bunch around late morning and
# the afternoon cut-off for evening flights.
WALKIN = np.array([4, 6, 9, 13, 14, 11, 8, 7, 9, 12, 15, 14, 10, 7, 5, 3], dtype=float)
DOCKS = 6
SERVICE_MIN = 26.0      # mean unload/load time per truck, minutes
APPT_CAP = 11           # appointments per hour after smoothing
N_DAYS = 30             # simulated days for stable statistics
WAIT_ALERT_MIN = 30     # an hour is flagged if P90 wait exceeds 30 min


def smooth(rates: np.ndarray, cap: float) -> np.ndarray:
    """Appointment smoothing: cap each hour; push the excess to the nearest
    hour(s) with spare capacity (earlier first, then later). Total trucks
    are unchanged, only their timing moves."""
    r = rates.copy()
    for i in np.argsort(-rates, kind="stable"):
        excess = r[i] - cap
        for step in range(1, len(r)):
            for j in (i - step, i + step):
                if excess <= 0:
                    break
                if 0 <= j < len(r) and r[j] < cap:
                    move = min(excess, cap - r[j])
                    r[j] += move; r[i] -= move; excess -= move
            if excess <= 0:
                break
    return r


def simulate_docks(rates: np.ndarray, docks: int, g: np.random.Generator) -> dict:
    """FCFS multi-server queue. Arrivals: Poisson count per hour, uniform
    within the hour. Service: gamma (shape 3) with the given mean, which is
    less variable than exponential, like real dock operations."""
    waits_by_hour = [[] for _ in rates]
    for _ in range(N_DAYS):
        arr, hr = [], []
        for k, lam in enumerate(rates):
            n = g.poisson(lam)
            arr.extend(np.sort(g.uniform(k * 60, (k + 1) * 60, n)))
            hr.extend([k] * n)
        free_at = np.zeros(docks)  # minute each dock next becomes free
        for t, k in zip(arr, hr):
            d = int(np.argmin(free_at))
            start = max(t, free_at[d])
            waits_by_hour[k].append(start - t)
            free_at[d] = start + g.gamma(3.0, SERVICE_MIN / 3.0)
    all_w = np.concatenate([np.array(w) for w in waits_by_hour if w])
    return {
        "avg_wait_min": float(all_w.mean()),
        "p90_wait_min": float(np.percentile(all_w, 90)),
        "by_hour": [
            {"avg": float(np.mean(w)) if w else 0.0, "p90": float(np.percentile(w, 90)) if w else 0.0}
            for w in waits_by_hour
        ],
    }


def docks(g: np.random.Generator) -> dict:
    after_rates = smooth(WALKIN, APPT_CAP)
    before = simulate_docks(WALKIN, DOCKS, g)
    after = simulate_docks(after_rates, DOCKS, g)
    rows = [
        {
            "hour": h,
            "rate_before": WALKIN[k], "rate_after": after_rates[k],
            "avg_before": before["by_hour"][k]["avg"], "avg_after": after["by_hour"][k]["avg"],
            "p90_before": before["by_hour"][k]["p90"], "p90_after": after["by_hour"][k]["p90"],
        }
        for k, h in enumerate(HOURS)
    ]
    for d in (before, after):
        d.pop("by_hour")
        d["alert_hours"] = 0
    before["alert_hours"] = sum(r["p90_before"] > WAIT_ALERT_MIN for r in rows)
    after["alert_hours"] = sum(r["p90_after"] > WAIT_ALERT_MIN for r in rows)
    return {
        "docks": DOCKS,
        "service_min": SERVICE_MIN,
        "appt_cap": APPT_CAP,
        "n_days": N_DAYS,
        "wait_alert_min": WAIT_ALERT_MIN,
        "trucks_per_day": float(WALKIN.sum()),
        "before": before,
        "after": after,
        "hours": rows,
    }


def run() -> dict:
    g = rng(4)
    s, p, d = slotting(g), packing(g), docks(g)
    print(f"  flow: urgent travel -{s['urgent_travel_reduction_pct']:.0f}%, ULDs {p['before']['ulds']}->{p['after']['ulds']} "
          f"(LB {p['lower_bound']}), truck wait {d['before']['avg_wait_min']:.1f}->{d['after']['avg_wait_min']:.1f} min")
    return {"meta": {"as_of": AS_OF, "seed": SEED, "synthetic": True}, "slotting": s, "packing": p, "docks": d}


if __name__ == "__main__":
    from common import write_json
    write_json("flow.json", run())
