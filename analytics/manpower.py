"""
Use case 2: Forecasting and manpower planning.

From an hourly volume history we plan people by SHIFT (the unit rosters are
built in) and check whether the import warehouse will congest.

Interview talking points
------------------------
* Aggregation: hourly tonnes -> shift workload (Day 06-14, Evening 14-22,
  Night 22-06). 3 shifts x 7 days gives a weekly season of 21 periods.
* Model: Holt-Winters exponential smoothing (statsmodels) with a damped
  additive trend (peak season is ramping, but we don't want the trend to run
  away over 14 days) and additive weekly seasonality (period 21).
* Baseline: seasonal naive = "repeat the last observed week". For a 14-day
  horizon the second week is also last week's value, because the first
  forecast week is not observed yet.
* Backtest: 6 rolling origins, one every 7 days, each forecasting 14 days.
  The 80% band comes from the residuals of the 5 older origins and is checked
  on the newest one, so its coverage is out-of-sample (and only 42 points, so
  treat it as indicative).
* Staffing: staff needed = workload / (8h x productivity x 90% target
  utilisation), rounded up. Gap = needed - (rostered x (1 - absence)).
* Warehouse: a stock-flow model. Each day stock grows by import inflow and
  shrinks by stock / dwell-days (cargo collected). We count days until stock
  passes 85% of capacity.
* All three what-if levers (productivity, absence, dwell) are recomputed in
  the browser from the exported forecast, so no Python runs on the server.
"""
import numpy as np
import pandas as pd
from statsmodels.tsa.holtwinters import ExponentialSmoothing

from common import mae, mape
from config import AS_OF, PRODUCTIVITY_T_PER_STAFF_HOUR, SEED, SHIFTS, rng

SEASON = 21              # 7 days x 3 shifts
HORIZON_BLOCKS = 42      # 14 days x 3 shifts
N_ORIGINS = 6            # rolling backtest origins, 7 days apart
TARGET_UTIL = 0.90       # plan staff so that each shift runs at 90%
SHIFT_HOURS = 8
DEFAULT_ABSENCE = 0.08   # expected unplanned absence

# Warehouse (import storage) assumptions.
IMPORT_SHARE = 0.35      # share of handled tonnes that goes into import storage
WAREHOUSE_CAPACITY_T = 1030.0
DEFAULT_DWELL_DAYS = 3.2  # average days before consignee collects
CONGESTION_LINE = 0.85

# Order of shifts inside a "shift day" that starts at 06:00.
SHIFT_ORDER = ["Day", "Evening", "Night"]


def to_shifts(history: pd.DataFrame) -> pd.DataFrame:
    """Sum hourly volume into 8-hour shift blocks that start at 06, 14, 22.
    Partial blocks at either end are dropped (a shift total needs 8 hours)."""
    df = history[["ts", "volume"]].copy()
    # Shift the clock back 6h so every block starts on a multiple of 8h.
    df["block"] = ((df.ts - pd.Timestamp("2000-01-01 06:00")) // pd.Timedelta(hours=8)).astype(int)
    g = df.groupby("block").agg(start=("ts", "min"), workload=("volume", "sum"), hours=("volume", "size"))
    g = g[g.hours == SHIFT_HOURS].reset_index(drop=True)
    g["shift"] = g.start.dt.hour.map({6: "Day", 14: "Evening", 22: "Night"})
    return g[["start", "shift", "workload"]]


def fit_forecast(y: np.ndarray, steps: int) -> np.ndarray:
    """Holt-Winters with damped additive trend + additive weekly seasonality."""
    model = ExponentialSmoothing(
        y, trend="add", damped_trend=True, seasonal="add", seasonal_periods=SEASON,
        initialization_method="estimated",
    ).fit()
    return np.asarray(model.forecast(steps))


def seasonal_naive(y: np.ndarray, steps: int) -> np.ndarray:
    """Repeat the last observed week for the whole horizon."""
    last_week = y[-SEASON:]
    return np.array([last_week[i % SEASON] for i in range(steps)])


def warehouse_history(history: pd.DataFrame, g: np.random.Generator) -> float:
    """Run the stock-flow model over the history to get today's stock level.
    Collections are noisy (consignees don't collect like clockwork)."""
    daily = history.set_index("ts").volume.resample("D").sum().to_numpy()
    stock = WAREHOUSE_CAPACITY_T * 0.5
    for v in daily[-60:]:  # 60 days is plenty to forget the starting value
        collected = stock / DEFAULT_DWELL_DAYS * g.normal(1.0, 0.08)
        stock = max(0.0, stock + IMPORT_SHARE * v - collected)
    return stock


def run(history: pd.DataFrame, future: pd.DataFrame) -> dict:
    g = rng(3)
    shifts = to_shifts(history)
    y = shifts.workload.to_numpy()
    n = len(y)

    # ---------------- Rolling backtest ----------------
    origins = [n - HORIZON_BLOCKS - 7 * 3 * k for k in range(N_ORIGINS)][::-1]
    rows = []
    for o in origins:
        hw = fit_forecast(y[:o], HORIZON_BLOCKS)
        sn = seasonal_naive(y[:o], HORIZON_BLOCKS)
        for h in range(HORIZON_BLOCKS):
            rows.append({"origin": o, "h": h + 1, "actual": y[o + h], "hw": hw[h], "naive": sn[h]})
    bt = pd.DataFrame(rows)
    metrics = {
        "holt_winters": {"mae": mae(bt.actual, bt.hw), "mape": mape(bt.actual, bt.hw)},
        "seasonal_naive": {"mae": mae(bt.actual, bt.naive), "mape": mape(bt.actual, bt.naive)},
    }
    metrics["mae_improvement_pct"] = (1 - metrics["holt_winters"]["mae"] / metrics["seasonal_naive"]["mae"]) * 100

    # 80% band from additive residuals: calibrate on older origins, check on newest.
    bt["resid"] = bt.actual - bt.hw
    cal = bt[bt.origin != origins[-1]]
    q_lo, q_hi = cal.resid.quantile([0.10, 0.90])
    newest = bt[bt.origin == origins[-1]]
    coverage = float(((newest.resid >= q_lo) & (newest.resid <= q_hi)).mean() * 100)
    # Final band: all origins.
    f_lo, f_hi = bt.resid.quantile([0.10, 0.90])

    # Example window to plot: newest backtest origin.
    example = [
        {"start": shifts.start[o + h], "actual": y[o + h], "hw": float(newest.hw.iloc[h]), "naive": float(newest.naive.iloc[h])}
        for h, o in ((h, origins[-1]) for h in range(HORIZON_BLOCKS))
    ]

    # ---------------- Live 14-day forecast ----------------
    fc = fit_forecast(y, HORIZON_BLOCKS)
    last_start = shifts.start.iloc[-1]
    starts = [last_start + pd.Timedelta(hours=8 * (i + 1)) for i in range(HORIZON_BLOCKS)]
    roster = {s["name"]: s["staff"] for s in SHIFTS}
    forecast_rows = []
    for i, st in enumerate(starts):
        shift = {6: "Day", 14: "Evening", 22: "Night"}[st.hour]
        forecast_rows.append({
            "start": st, "shift": shift,
            "workload": fc[i], "lo": max(0.0, fc[i] + f_lo), "hi": fc[i] + f_hi,
            "rostered": roster[shift],
        })

    # ---------------- Warehouse inputs ----------------
    # Daily import inflow forecast = share of the forecast tonnes per calendar
    # "shift day" (Day+Evening+Night that starts at 06:00).
    fdf = pd.DataFrame(forecast_rows)
    fdf["day"] = (fdf.start - pd.Timedelta(hours=6)).dt.normalize()
    daily = fdf.groupby("day").workload.agg(["sum", "size"]).reset_index()
    daily = daily[daily["size"] == 3]  # whole days only
    inflow = [{"day": r.day, "inflow": r["sum"] * IMPORT_SHARE} for _, r in daily.iterrows()]
    stock_now = warehouse_history(history, g)

    history_rows = [{"start": r.start, "shift": r.shift, "workload": r.workload} for r in shifts.tail(SEASON * 4).itertuples()]

    print(f"  manpower: HW MAE {metrics['holt_winters']['mae']:.1f} t/shift vs naive "
          f"{metrics['seasonal_naive']['mae']:.1f} ({metrics['mae_improvement_pct']:.1f}% better), "
          f"band coverage {coverage:.0f}% on newest origin; stock now {stock_now:.0f} t")

    return {
        "history": history_rows,
        "forecast": forecast_rows,
        "backtest": {
            "n_origins": N_ORIGINS, "horizon_days": HORIZON_BLOCKS // 3,
            "metrics": metrics,
            "band": {"nominal_pct": 80, "empirical_coverage_pct": coverage, "n_eval_points": int(len(newest)),
                     "method": "10th/90th percentiles of Holt-Winters residuals from the 5 older origins; coverage checked on the newest origin's 42 shifts (small sample)."},
            "example": example,
        },
        "planning": {
            "shift_hours": SHIFT_HOURS, "target_util": TARGET_UTIL,
            "productivity": PRODUCTIVITY_T_PER_STAFF_HOUR, "absence": DEFAULT_ABSENCE,
            "roster": roster, "shift_order": SHIFT_ORDER,
        },
        "warehouse": {
            "capacity_t": WAREHOUSE_CAPACITY_T, "congestion_line": CONGESTION_LINE,
            "stock_now_t": stock_now, "dwell_days": DEFAULT_DWELL_DAYS,
            "import_share": IMPORT_SHARE, "daily_inflow": inflow,
        },
    }


if __name__ == "__main__":
    import data_gen
    from common import write_json

    h, f = data_gen.generate()
    out = run(h, f)
    write_json("manpower.json", {"meta": {"as_of": AS_OF, "seed": SEED, "synthetic": True, "unit": "tonnes/shift"}, **out})
