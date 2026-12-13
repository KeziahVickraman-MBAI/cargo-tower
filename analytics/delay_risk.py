"""
Shipment-level delay-risk scoring.

"Delayed" = the shipment misses its planned outbound flight / delivery SLA.

Interview talking points
------------------------
* Synthetic shipments get realistic risk drivers: tight connection time,
  incomplete documents, arriving when the hub is congested, weather, late
  inbound flights, and commodity type.
* Time-based split: train on older weeks, test on the most recent 4 weeks.
  A random split would leak future patterns into training.
* We compare the model with a simple operational rule ("connection < 4h") so
  the value of ML over a rule of thumb is visible.
* We export each test shipment's score and true label, so the browser can
  recompute precision / recall live as the user moves the threshold slider.
"""
import numpy as np
import pandas as pd
from sklearn.ensemble import HistGradientBoostingClassifier
from sklearn.metrics import average_precision_score, precision_score, recall_score, roc_auc_score

from config import AS_OF, SEED, rng

PRODUCTS = ["General", "Perishable", "Pharma", "Dangerous goods", "Express", "E-commerce"]
PRODUCT_P = [0.42, 0.14, 0.08, 0.06, 0.12, 0.18]
PRODUCT_EFFECT = {"General": 0.0, "Perishable": 0.2, "Pharma": -0.4, "Dangerous goods": 0.6, "Express": -0.3, "E-commerce": 0.35}
FLOWS = ["Import", "Export", "Transhipment"]
FEATURES = ["connection_h", "docs_complete", "hub_util", "weather", "inbound_delay_min",
            "weight_kg", "pieces", "product_code", "flow_code"]


def _make_shipments(n: int, start: pd.Timestamp, hours: int, util_by_hour: np.ndarray,
                    weather_by_hour: np.ndarray, g: np.random.Generator) -> pd.DataFrame:
    """Draw `n` shipments arriving uniformly over `hours` hours from `start`."""
    hr = g.integers(0, hours, n)
    product = g.choice(PRODUCTS, n, p=PRODUCT_P)
    flow = g.choice(FLOWS, n, p=[0.35, 0.35, 0.30])
    # Connection time: transhipment cargo often has tight connections.
    conn = np.where(flow == "Transhipment", g.gamma(2.0, 2.5, n), g.gamma(3.0, 3.0, n)).round(1) + 0.5
    docs_complete = (g.random(n) > np.where(product == "Dangerous goods", 0.18, 0.08)).astype(int)
    inbound_delay = np.where(g.random(n) < 0.25, g.exponential(55, n), 0).clip(max=240).round()  # cap at 4h
    df = pd.DataFrame({
        "arrival": start + pd.to_timedelta(hr, unit="h"),
        "product": product,
        "flow": flow,
        "connection_h": conn,
        "docs_complete": docs_complete,
        "hub_util": util_by_hour[hr].round(3),
        "weather": weather_by_hour[hr],
        "inbound_delay_min": inbound_delay,
        "weight_kg": g.lognormal(5.5, 1.0, n).round(),
        "pieces": g.integers(1, 40, n),
    })
    df["product_code"] = df["product"].map({p: i for i, p in enumerate(PRODUCTS)})
    df["flow_code"] = df["flow"].map({f: i for i, f in enumerate(FLOWS)})
    return df


def _true_logit(df: pd.DataFrame) -> np.ndarray:
    """The hidden 'ground truth' process the model has to learn."""
    return (
        -3.1
        + 1.6 * (df.connection_h < 4)
        + 1.0 * (df.connection_h < 2)
        + 1.4 * (1 - df.docs_complete)
        + 4.0 * np.clip(df.hub_util - 0.85, 0, None)   # congestion bites above 85%
        + 0.9 * df.weather
        + 0.012 * df.inbound_delay_min
        + df["product"].map(PRODUCT_EFFECT)
    )


def drivers(row) -> list[str]:
    """Human-readable reasons, used in the alert table and shipment list."""
    out = []
    if row.connection_h < 4:
        out.append(f"Tight connection ({row.connection_h:.1f}h)")
    if not row.docs_complete:
        out.append("Documents incomplete")
    if row.hub_util >= 0.95:
        out.append(f"Hub at {row.hub_util*100:.0f}% utilisation")
    if row.inbound_delay_min >= 45:
        out.append(f"Inbound flight {row.inbound_delay_min:.0f} min late")
    if row.weather:
        out.append("Weather disruption")
    if row["product"] in ("Dangerous goods", "E-commerce"):
        out.append(f"{row['product']} handling")
    return out


def run(history: pd.DataFrame, future: pd.DataFrame, forecast_result: dict) -> dict:
    g = rng(2)

    # Use the last 16 weeks of history for shipments.
    hist = history.tail(24 * 7 * 16).reset_index(drop=True)
    util = (hist.volume / hist.capacity).to_numpy()
    ships = _make_shipments(9000, hist.ts.iloc[0], len(hist), util, hist.weather.to_numpy(), g)
    ships["delayed"] = (g.random(len(ships)) < 1 / (1 + np.exp(-_true_logit(ships)))).astype(int)
    ships = ships.sort_values("arrival").reset_index(drop=True)

    # ---- Time-based split ----
    split_ts = AS_OF - pd.Timedelta(weeks=4)
    train, test = ships[ships.arrival < split_ts], ships[ships.arrival >= split_ts]

    # Shallow, regularised trees: ~6,700 training rows and a noisy label, so
    # a bigger model overfits (it scored a lower AUC in testing).
    clf = HistGradientBoostingClassifier(max_iter=150, learning_rate=0.05, max_leaf_nodes=8,
                                         min_samples_leaf=40, l2_regularization=1.0,
                                         early_stopping=False, random_state=SEED)
    clf.fit(train[FEATURES], train.delayed)
    p = clf.predict_proba(test[FEATURES])[:, 1]

    rule = (test.connection_h < 4).astype(int)  # rule-of-thumb comparison
    rule_p, rule_r = precision_score(test.delayed, rule), recall_score(test.delayed, rule)

    # Like-for-like comparison: set the model's threshold so it catches at
    # least as many delays as the rule (same recall), then compare precision.
    # (Comparing at an arbitrary threshold would mix up the two effects.)
    matched_t = max(t for t in np.arange(0.01, 0.99, 0.005) if recall_score(test.delayed, p >= t) >= rule_r)
    matched_p = precision_score(test.delayed, p >= matched_t)
    matched_r = recall_score(test.delayed, p >= matched_t)
    # Where the model adds value: a tighter operating point the rule cannot
    # reach (one yes/no rule has exactly one precision/recall point).
    tight_t = max(t for t in np.arange(0.01, 0.99, 0.005) if recall_score(test.delayed, p >= t) >= 0.25)
    tight_p = precision_score(test.delayed, p >= tight_t)
    # Ceiling: precision at the rule's recall if we knew the TRUE probabilities
    # (possible only because the data is synthetic).
    true_p = 1 / (1 + np.exp(-_true_logit(test)))
    oracle_t = max(t for t in np.unique(true_p) if recall_score(test.delayed, true_p >= t) >= rule_r)
    oracle_p = precision_score(test.delayed, true_p >= oracle_t)

    # ---- Upcoming shipments (next 48h) scored with forecast utilisation ----
    fc = forecast_result["forecast"]
    util_f = np.array([r["forecast"] / (r["staff"] * r["productivity"]) for r in fc])
    up = _make_shipments(260, future.ts.iloc[0], len(fc), util_f, np.zeros(len(fc), dtype=int), g)
    up["risk"] = clf.predict_proba(up[FEATURES])[:, 1]
    up = up.sort_values("risk", ascending=False).reset_index(drop=True)
    up["id"] = [f"AWB SYN-{50000000 + i * 7919 % 9999999:08d}" for i in range(len(up))]

    print(f"  delay risk: test AUC {roc_auc_score(test.delayed, p):.3f}, prevalence {test.delayed.mean():.1%}")

    return {
        "split": {"train_until": split_ts, "n_train": len(train), "n_test": len(test),
                  "prevalence": float(test.delayed.mean())},
        "metrics": {
            "roc_auc": roc_auc_score(test.delayed, p),
            "pr_auc": average_precision_score(test.delayed, p),
            "rule_precision": rule_p,
            "rule_recall": rule_r,
            "matched_threshold": matched_t,
            "matched_precision": matched_p,
            "matched_recall": matched_r,
            "oracle_precision_at_rule_recall": oracle_p,
            "oracle_roc_auc": roc_auc_score(test.delayed, true_p),
            "tight_threshold": tight_t,
            "tight_precision": tight_p,
            "tight_recall": recall_score(test.delayed, p >= tight_t),
            "rule_name": "Flag if connection < 4h",
        },
        # Compact parallel arrays (the browser recomputes metrics from these).
        "test_scores": [round(float(x), 3) for x in p],
        "test_labels": test.delayed.astype(int).tolist(),
        "upcoming": [
            {"id": r.id, "arrival": r.arrival, "product": r["product"], "flow": r.flow,
             "connection_h": r.connection_h, "risk": r.risk, "drivers": drivers(r),
             "docs_complete": int(r.docs_complete)}  # replaced by docs_missing in agent_context
            for _, r in up.iterrows()
        ],
        "upcoming_count": len(up),
    }
