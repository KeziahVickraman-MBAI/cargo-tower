"""
Network intelligence: benchmark 8 (fictional) stations.

Interview talking points
------------------------
* Three operational KPIs per station and month: throughput per staff-hour
  (tonnes / staff-hours), average dwell time (hours cargo sits in the shed)
  and SLA attainment (% of shipments handled within the agreed time).
* "Gap to best": for each KPI, how far each station is from the best
  station, in absolute units and %. Best = highest for throughput and SLA,
  lowest for dwell.
* Raw rankings can mislead. A transhipment-heavy, highly automated hub
  will always move more tonnes per staff-hour than a small station handling
  lots of pharma and dangerous goods. So we fit an OLS regression
      productivity ~ transhipment share + automation level + special-cargo share
  (statsmodels) and compare each station with what its MIX predicts. The
  residual (actual - expected) is the fair, mix-adjusted performance gap.
* Opportunity sizing: if every station below the best quartile reached the
  best-quartile productivity, how many staff-hours a year would be freed
  for the same tonnage?
* Station codes are invented; all numbers are synthetic.
"""
import numpy as np
import pandas as pd
import statsmodels.formula.api as smf

from config import AS_OF, SEED, rng

# Fictional stations: (code, description, transhipment share, automation 1-5,
# special-cargo share, size in monthly tonnes, hidden "management quality"
# effect on productivity that the mix cannot explain).
STATIONS = [
    ("ALP", "Mega hub, transhipment-heavy", 0.62, 5, 0.10, 52000, 0.00),
    ("BRV", "Large hub, origin/destination", 0.35, 4, 0.14, 38000, 0.12),
    ("CYN", "Large hub, pharma gateway", 0.30, 4, 0.28, 30000, 0.05),
    ("DLT", "Mid-size hub, e-commerce", 0.45, 3, 0.08, 24000, -0.10),
    ("EKO", "Mid-size station, perishables", 0.20, 3, 0.25, 15000, 0.08),
    ("FXT", "Mid-size station, mixed", 0.25, 2, 0.12, 12000, -0.18),
    ("GLF", "Regional station", 0.15, 2, 0.18, 7000, 0.02),
    ("HTL", "Regional station, DG specialist", 0.10, 1, 0.32, 5000, -0.04),
]
# The 12 most recent COMPLETE months before AS_OF (a part-month would skew KPIs).
LAST_FULL_MONTH_END = AS_OF.normalize().replace(day=1) - pd.Timedelta(days=1)
MONTHS = pd.date_range(end=LAST_FULL_MONTH_END, periods=12, freq="MS")


def _orthogonal_quality() -> np.ndarray:
    """Make the hidden management-quality effect statistically independent of
    the mix variables (project out intercept + mix, rescale). With only 8
    stations, any correlation between quality and mix would be absorbed into
    the regression coefficients and hidden from the residual. Real data has
    that problem too: it's the main caveat of mix adjustment with few units."""
    raw = np.array([s[6] for s in STATIONS])
    X = np.column_stack([np.ones(len(STATIONS))] + [[s[i] for s in STATIONS] for i in (2, 3, 4)])
    resid = raw - X @ np.linalg.lstsq(X, raw, rcond=None)[0]
    return resid / np.abs(resid).max() * 0.15  # largest effect = +/-15% points


def generate() -> pd.DataFrame:
    """Monthly station data with a small seasonal pattern and noise."""
    g = rng(7)
    rows = []
    qualities = _orthogonal_quality()
    for (code, desc, ts, auto, special, size, _), quality in zip(STATIONS, qualities):
        for m in MONTHS:
            season = 1 + 0.08 * np.cos((m.month - 12) / 12 * 2 * np.pi)  # Q4 peak
            # True productivity process (tonnes per staff-hour).
            prod = (0.95 + 0.9 * ts + 0.11 * auto - 1.1 * special + quality) * g.lognormal(0, 0.03)
            tonnes = size * season * g.lognormal(0, 0.04)
            staff_hours = tonnes / prod
            # Dwell rises with special cargo and falls with automation;
            # SLA falls as dwell rises.
            dwell = (14 - 1.4 * auto + 18 * special - 6 * quality) * season ** 1.5 * g.lognormal(0, 0.05)
            sla = np.clip(99.5 - 0.55 * dwell + 8 * quality + g.normal(0, 0.6), 80, 99.8)
            rows.append({
                "station": code, "description": desc, "month": m,
                "tonnes": tonnes, "staff_hours": staff_hours, "productivity": tonnes / staff_hours,
                "dwell_h": dwell, "sla_pct": sla,
                "transship_share": ts, "automation": auto, "special_share": special,
            })
    return pd.DataFrame(rows)


def gap_to_best(series: pd.Series, higher_is_better: bool) -> pd.DataFrame:
    """Absolute and % gap between each station and the best station."""
    best = series.max() if higher_is_better else series.min()
    gap = (best - series) if higher_is_better else (series - best)
    return pd.DataFrame({"gap_abs": gap, "gap_pct": gap / best * 100})


def run() -> dict:
    df = generate()

    # ---- Annual station summary (tonnage-weighted where it matters) ----
    g = df.groupby("station")
    summ = pd.DataFrame({
        "description": g.description.first(),
        "tonnes": g.tonnes.sum(),
        "staff_hours": g.staff_hours.sum(),
        "dwell_h": g.apply(lambda d: np.average(d.dwell_h, weights=d.tonnes), include_groups=False),
        "sla_pct": g.apply(lambda d: np.average(d.sla_pct, weights=d.tonnes), include_groups=False),
        "transship_share": g.transship_share.first(),
        "automation": g.automation.first(),
        "special_share": g.special_share.first(),
    })
    summ["productivity"] = summ.tonnes / summ.staff_hours

    # ---- Mix-adjusted productivity (OLS on station-months) ----
    # 96 observations (8 stations x 12 months). With only 8 distinct mixes
    # the coefficients are indicative, not precise: we report standard errors.
    model = smf.ols("productivity ~ transship_share + automation + special_share", data=df).fit()
    # .to_numpy(): predict() returns a 0..7 index; we align by position.
    summ["expected_productivity"] = model.predict(summ.reset_index()).to_numpy()
    summ["residual"] = summ.productivity - summ.expected_productivity
    summ["residual_pct"] = summ.residual / summ.expected_productivity * 100

    # ---- Gap to best per KPI ----
    gaps = {
        "productivity": gap_to_best(summ.productivity, True),
        "dwell_h": gap_to_best(summ.dwell_h, False),
        "sla_pct": gap_to_best(summ.sla_pct, True),
    }

    # ---- Opportunity: lift everyone below the best quartile to it ----
    q75 = summ.productivity.quantile(0.75)
    below = summ[summ.productivity < q75]
    hours_needed = below.tonnes / q75
    freed_hours = float((below.staff_hours - hours_needed).sum())
    # Mix-fair version: lift under-performers only up to their EXPECTED
    # productivity (residual < 0), i.e. close the part the mix can't explain.
    under = summ[summ.residual < 0]
    freed_fair = float((under.staff_hours - under.tonnes / under.expected_productivity).sum())

    stations = []
    for code, r in summ.iterrows():
        stations.append({
            "code": code, "description": r.description,
            "tonnes": r.tonnes, "staff_hours": r.staff_hours,
            "productivity": r.productivity, "dwell_h": r.dwell_h, "sla_pct": r.sla_pct,
            "transship_share": r.transship_share, "automation": int(r.automation), "special_share": r.special_share,
            "expected_productivity": r.expected_productivity, "residual": r.residual, "residual_pct": r.residual_pct,
            "gap": {k: {"abs": v.loc[code, "gap_abs"], "pct": v.loc[code, "gap_pct"]} for k, v in gaps.items()},
        })

    monthly = [
        {"station": r.station, "month": r.month, "productivity": r.productivity, "dwell_h": r.dwell_h,
         "sla_pct": r.sla_pct, "tonnes": r.tonnes}
        for r in df.itertuples()
    ]

    coefs = [
        {"term": t, "coef": model.params[t], "se": model.bse[t], "p": model.pvalues[t]}
        for t in model.params.index
    ]

    print(f"  network: OLS R2 {model.rsquared:.2f}, best-quartile opportunity {freed_hours/1e3:.0f}k staff-hours/yr "
          f"(mix-fair {freed_fair/1e3:.0f}k)")

    return {
        "stations": stations,
        "monthly": monthly,
        "regression": {
            "formula": "productivity ~ transship_share + automation + special_share",
            "r2": model.rsquared, "adj_r2": model.rsquared_adj, "n_obs": int(model.nobs),
            "coefficients": coefs,
        },
        "opportunity": {
            "best_quartile_productivity": q75,
            "freed_staff_hours": freed_hours,
            "freed_staff_hours_mix_fair": freed_fair,
            "stations_below_best_quartile": below.index.tolist(),
            "network_tonnes": float(summ.tonnes.sum()),
            "network_staff_hours": float(summ.staff_hours.sum()),
        },
        "network_median": {
            "productivity": float(summ.productivity.median()),
            "dwell_h": float(summ.dwell_h.median()),
            "sla_pct": float(summ.sla_pct.median()),
        },
    }


if __name__ == "__main__":
    from common import write_json

    write_json("network.json", {"meta": {"as_of": AS_OF, "seed": SEED, "synthetic": True}, **run()})
