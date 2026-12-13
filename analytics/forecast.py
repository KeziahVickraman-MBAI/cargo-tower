"""
48-hour hourly volume forecast: seasonal-naive baseline vs gradient boosting.

Interview talking points
------------------------
* Baseline = "same hour last week" (t-168). We use t-168 rather than t-24
  because for hours 25-48 of the horizon, yesterday's value is not yet known.
* Gradient boosting uses lag features (t-1, t-24, t-168), rolling means that
  END at t-1 (no peeking at the hour being predicted), calendar features,
  and the published flight schedule (known in advance, so not leakage).
* Because t-1 is a feature, a 48-hour forecast must be RECURSIVE: predict
  hour 1, feed that prediction back in as the lag for hour 2, and so on.
* The backtest replays exactly that recursive process from 42 rolling
  forecast origins, retraining each time on data available at that origin.
  (A one-step-ahead backtest with true lags would overstate accuracy.)
* The 80% band comes from the backtest's own errors: per-horizon quantiles
  of actual/forecast ratios from the most recent week of origins. Each of
  the newest origins is checked against a band calibrated only on origins
  before it, so the "80%" claim is tested out-of-sample.
"""
import numpy as np
import pandas as pd
from sklearn.ensemble import HistGradientBoostingRegressor
from sklearn.inspection import permutation_importance

from common import mae, mape, wape
from config import HORIZON, SEED

FEATURES = [
    "lag_1", "lag_24", "lag_168", "roll_mean_24", "roll_mean_168",
    "hour", "dow", "sched_t", "sched_t1", "sched_t2", "sched_t3",
    "weather_t", "weather_6h", "peak_days",
]
N_ORIGINS = 42          # 42 daily origins = 6 weeks of backtest
N_EVAL = 14             # most recent origins used to check band coverage
CAL_WINDOW = 7          # band is calibrated on the 7 most recent origins (error spread drifts in peak season)
BUCKET_H = 12           # horizon-hours pooled per band bucket
BAND = (0.10, 0.90)     # 80% prediction interval


def make_features(y: np.ndarray, ex: dict, idx: np.ndarray) -> np.ndarray:
    """Build the feature matrix for positions `idx`.

    The SAME function is used for training (many rows at once, true history)
    and for recursive forecasting (one row at a time, history + predictions),
    which guarantees the model sees identical feature definitions in both.
    `y` must be filled (actual or predicted) for every position < max(idx).
    """
    end = idx.max()
    c = np.concatenate([[0.0], np.cumsum(y[:end])])  # prefix sums for fast rolling means
    w = np.concatenate([[0], np.cumsum(ex["weather"])])
    s = ex["sched"]
    cols = [
        y[idx - 1],
        y[idx - 24],
        y[idx - 168],
        (c[idx] - c[idx - 24]) / 24,     # mean of t-24 .. t-1
        (c[idx] - c[idx - 168]) / 168,   # mean of t-168 .. t-1
        ex["hour"][idx],
        ex["dow"][idx],
        s[idx], s[idx - 1], s[idx - 2], s[idx - 3],   # flights landing now and in the last 3h
        ex["weather"][idx],
        w[idx + 1] - w[idx - 5],          # weather-disrupted hours in t-5 .. t
        ex["peak_days"][idx],
    ]
    return np.column_stack(cols).astype(float)


def new_model() -> HistGradientBoostingRegressor:
    # early_stopping=False keeps training fully deterministic.
    return HistGradientBoostingRegressor(
        max_iter=300, learning_rate=0.05, max_leaf_nodes=31,
        l2_regularization=1.0, early_stopping=False, random_state=SEED,
    )


def fit(y, ex, train_end: int) -> HistGradientBoostingRegressor:
    """Train on every position from 168 (first with a full week of lags) to
    train_end (exclusive)."""
    idx = np.arange(168, train_end)
    m = new_model()
    m.fit(make_features(y, ex, idx), y[idx])
    return m


def recursive_forecast(model, y, ex, origin: int, horizon: int = HORIZON) -> np.ndarray:
    """Forecast positions origin .. origin+horizon-1, feeding each prediction
    back in as history for the next step."""
    work = y.copy()
    work[origin:] = np.nan  # make sure we cannot accidentally use the future
    preds = np.empty(horizon)
    for h in range(horizon):
        t = origin + h
        x = make_features(work, ex, np.array([t]))
        preds[h] = model.predict(x)[0]
        work[t] = preds[h]
    return preds


def seasonal_naive(y, origin: int, horizon: int = HORIZON) -> np.ndarray:
    """Same hour last week. Always observed for horizons up to 168h."""
    return y[origin - 168 : origin - 168 + horizon].copy()


def exog(df: pd.DataFrame) -> dict:
    return {
        "hour": df["ts"].dt.hour.to_numpy(),
        "dow": df["ts"].dt.day_of_week.to_numpy(),
        "sched": df["scheduled_flights"].to_numpy(),
        "weather": df["weather"].to_numpy(),
        "peak_days": ((df["ts"] - pd.Timestamp("2026-10-01")).dt.days.clip(lower=0)).to_numpy(),
    }


def run(history: pd.DataFrame, future: pd.DataFrame) -> dict:
    full = pd.concat([history, future], ignore_index=True)
    ex = exog(full)
    n_hist = len(history)
    y = np.concatenate([history["volume"].to_numpy(), np.full(len(future), np.nan)])

    # ---------------- Rolling-origin backtest ----------------
    # Origins every 24h, the latest one leaving exactly 48h of actuals.
    origins = [n_hist - HORIZON - 24 * j for j in range(N_ORIGINS)][::-1]
    rows = []
    for o in origins:
        m = fit(y, ex, o)                      # retrain with data up to origin only
        # Weather is not known in advance, so hide realised weather from the
        # origin onward (the live forecast also assumes no disruption ahead).
        ex_o = {**ex, "weather": np.where(np.arange(len(ex["weather"])) >= o, 0, ex["weather"])}
        pm = recursive_forecast(m, y, ex_o, o)
        pb = seasonal_naive(y, o)
        actual = y[o : o + HORIZON]
        for h in range(HORIZON):
            rows.append({"origin": o, "h": h + 1, "actual": actual[h], "model": pm[h], "baseline": pb[h]})
    bt = pd.DataFrame(rows)

    def scores(col):
        return {"mae": mae(bt.actual, bt[col]), "mape": mape(bt.actual, bt[col]), "wape": wape(bt.actual, bt[col])}

    metrics = {"model": scores("model"), "baseline": scores("baseline")}
    metrics["mae_improvement_pct"] = (1 - metrics["model"]["mae"] / metrics["baseline"]["mae"]) * 100

    # ---------------- Prediction band from backtest errors ----------------
    # Ratio actual/forecast (multiplicative errors: busier hours -> wider band).
    bt["ratio"] = bt.actual / bt.model
    bt["bucket"] = (bt.h - 1) // BUCKET_H  # pool horizon-hours into buckets for stable quantiles
    # Calibration uses a ROLLING window of the CAL_WINDOW most recent origins:
    # the error spread grows as peak season builds, so old errors understate
    # today's uncertainty (an expanding window covered only ~71%).
    # Honest coverage check: for each of the most recent N_EVAL origins,
    # calibrate only on the CAL_WINDOW origins BEFORE it, then count how often
    # its actuals fall inside the band (and on which side they miss).
    hits, above, below = [], [], []
    for i in range(N_ORIGINS - N_EVAL, N_ORIGINS):
        prev = origins[max(0, i - CAL_WINDOW) : i]
        cal = bt[bt.origin.isin(prev)].groupby("bucket").ratio.quantile(list(BAND)).unstack()
        ev = bt[bt.origin == origins[i]].join(cal, on="bucket")
        hits.append((ev.actual >= ev.model * ev[BAND[0]]) & (ev.actual <= ev.model * ev[BAND[1]]))
        above.append(ev.actual > ev.model * ev[BAND[1]])
        below.append(ev.actual < ev.model * ev[BAND[0]])
    coverage = float(pd.concat(hits).mean() * 100)
    miss_above = float(pd.concat(above).mean() * 100)
    miss_below = float(pd.concat(below).mean() * 100)
    # Final band for the live forecast: the CAL_WINDOW most recent origins.
    q_all = bt[bt.origin.isin(origins[-CAL_WINDOW:])].groupby("bucket").ratio.quantile(list(BAND)).unstack()

    by_h = bt.assign(em=(bt.actual - bt.model).abs(), eb=(bt.actual - bt.baseline).abs()).groupby("h")[["em", "eb"]].mean()

    # Example origin to plot: the most recent backtest window.
    last = bt[bt.origin == origins[-1]]

    # ---------------- Feature importance ----------------
    # Permutation importance on the final 4 weeks for a model trained before
    # them. Note: one-step-ahead (true lags), so it explains what the model
    # relies on, not the 48h accuracy.
    cut = n_hist - 24 * 28
    m_imp = fit(y, ex, cut)
    idx = np.arange(cut, n_hist)
    pi = permutation_importance(m_imp, make_features(y, ex, idx), y[idx], n_repeats=5,
                                random_state=SEED, scoring="neg_mean_absolute_error")
    importance = sorted(
        [{"feature": f, "importance": float(v)} for f, v in zip(FEATURES, pi.importances_mean)],
        key=lambda d: -d["importance"],
    )

    # ---------------- Live 48h forecast from AS_OF ----------------
    final = fit(y, ex, n_hist)
    fc = recursive_forecast(final, y, ex, n_hist)
    base = seasonal_naive(y, n_hist)
    bucket = np.arange(HORIZON) // BUCKET_H
    lo = fc * q_all[BAND[0]].to_numpy()[bucket]
    hi = fc * q_all[BAND[1]].to_numpy()[bucket]

    forecast_rows = [
        {
            "ts": future.ts[i],
            "forecast": fc[i], "lo": lo[i], "hi": hi[i], "baseline": base[i],
            "scheduled_flights": int(future.scheduled_flights[i]),
            "staff": int(future.staff[i]), "productivity": float(future.productivity[i]),
        }
        for i in range(HORIZON)
    ]
    hist_tail = history.tail(168)
    history_rows = [
        {"ts": r.ts, "actual": r.volume, "capacity": r.capacity, "scheduled_flights": int(r.scheduled_flights)}
        for r in hist_tail.itertuples()
    ]

    print(f"  forecast: model MAE {metrics['model']['mae']:.2f} vs baseline {metrics['baseline']['mae']:.2f} "
          f"({metrics['mae_improvement_pct']:.1f}% better), 80% band coverage {coverage:.1f}%")

    return {
        "history": history_rows,
        "forecast": forecast_rows,
        "backtest": {
            "n_origins": N_ORIGINS,
            "horizon": HORIZON,
            "metrics": metrics,
            "band": {"nominal_pct": 80, "empirical_coverage_pct": coverage,
                     "miss_above_pct": miss_above, "miss_below_pct": miss_below,
                     "method": "10th/90th percentiles of actual/forecast ratios from the 7 most recent backtest origins, per 12-hour horizon bucket. Coverage is out-of-sample: each of the 14 newest origins is scored against a band calibrated only on the 7 origins before it."},
            "by_horizon": [{"h": int(h), "model_mae": r.em, "baseline_mae": r.eb} for h, r in by_h.iterrows()],
            "example": [
                {"h": int(r.h), "actual": r.actual, "model": r.model, "baseline": r.baseline}
                for r in last.itertuples()
            ],
            "example_origin": history.ts[origins[-1]] if origins[-1] < n_hist else None,
        },
        "feature_importance": importance,
    }
