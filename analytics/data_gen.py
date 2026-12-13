"""
Synthetic hourly cargo-volume generator.

The goal is data that behaves like a real terminal *and* has learnable signal
beyond pure seasonality, so the forecasting comparison is meaningful:

  volume(t) = background(t)                  # trucks, export build-up (daily cycle)
            + sum of arriving flights' cargo  # spread over the next few hours
            x peak-season multiplier          # mid-Oct -> Dec ramp
            x noise                           # persistent (AR(1)) + random

Key design choice: the FLIGHT SCHEDULE is known in advance (airlines publish
it), so `scheduled_flights` is a legitimate future-known feature. Weather
disruption delays flights, bunching cargo into later hours; that is the kind
of shock a seasonal-naive baseline cannot anticipate.
"""
import numpy as np
import pandas as pd

from config import AS_OF, HISTORY_HOURS, PEAK_START, HORIZON, PRODUCTIVITY_T_PER_STAFF_HOUR, rng, shift_for_hour

# Weekly flight template: expected freighter arrivals per hour of day.
# Four "banks" (waves of arrivals), the night bank is the heaviest.
BANKS = {1: 2, 2: 3, 3: 2, 8: 1, 9: 2, 14: 2, 15: 1, 19: 1, 20: 2, 21: 2}
# Day-of-week multiplier on the template (Mon=0 ... Sun=6).
DOW_FACTOR = [1.0, 1.05, 1.05, 1.1, 1.15, 0.9, 0.75]

TONNES_PER_FLIGHT = 11.0
# Share of a flight's cargo that is handled in the arrival hour and the next 3.
HANDLING_PROFILE = np.array([0.35, 0.30, 0.20, 0.15])


def _background(hours: pd.DatetimeIndex) -> np.ndarray:
    """Non-flight work (truck acceptance, build-up). Busier during the day."""
    h = hours.hour.values
    return 20 + 6 * np.sin((h - 9) / 24 * 2 * np.pi)


def _peak_multiplier(hours: pd.DatetimeIndex) -> np.ndarray:
    """Seasonal ramp: flat until PEAK_START (mid-October), then rising ~1.5%
    per week into the December peak. AS_OF (14 Dec) is therefore mid-peak."""
    days_into_peak = (hours - PEAK_START).days.values.clip(min=0)
    return 1 + 0.0022 * days_into_peak


def build_schedule(hours: pd.DatetimeIndex, g: np.random.Generator) -> np.ndarray:
    """Published schedule = template x day-of-week factor, plus occasional
    ad-hoc charters (+1) or cancellations (-1). Integer flights per hour."""
    base = np.array([BANKS.get(h, 0) for h in hours.hour]) * np.array([DOW_FACTOR[d] for d in hours.day_of_week])
    adj = g.choice([-1, 0, 0, 0, 0, 0, 1], size=len(hours)) * (base > 0)
    return np.maximum(np.round(base) + adj, 0).astype(int)


def build_weather(hours: pd.DatetimeIndex, g: np.random.Generator) -> np.ndarray:
    """Weather disruption flags: ~1 event every 3 weeks, lasting 6-10 hours.
    Thunderstorms in the afternoon/evening are most likely."""
    flag = np.zeros(len(hours), dtype=int)
    n_events = len(hours) // (24 * 21)
    starts = g.choice(np.arange(24 * 7, len(hours) - 24), size=n_events, replace=False)
    for s in starts:
        s = s - (hours[s].hour) + int(g.integers(12, 19))  # snap to 12:00-18:00
        flag[s : s + int(g.integers(6, 11))] = 1
    return flag


def realised_arrivals(schedule: np.ndarray, weather: np.ndarray, g: np.random.Generator) -> np.ndarray:
    """During weather events, ~70% of flights are held and land 3-5 hours
    late. This moves cargo later in time (it is not lost)."""
    arrivals = np.zeros(len(schedule) + 8)
    for t, n in enumerate(schedule):
        for _ in range(n):
            if weather[t] and g.random() < 0.7:
                arrivals[t + int(g.integers(3, 6))] += 1
            else:
                arrivals[t] += 1
    return arrivals[: len(schedule)]


def generate():
    """Return (history_df, future_df).

    history_df: hourly rows before AS_OF with actual volume.
    future_df:  the next 48 hours with only *known-in-advance* information
                (schedule, roster). Its actual volume is never exported - in a
                real tower we would not know it yet.
    """
    g = rng(1)
    start = AS_OF - pd.Timedelta(hours=HISTORY_HOURS)
    hours = pd.date_range(start, periods=HISTORY_HOURS + HORIZON, freq="h")

    schedule = build_schedule(hours, g)
    weather = build_weather(hours, g)
    weather[HISTORY_HOURS:] = 0  # the base forecast assumes no disruption ahead
    arrivals = realised_arrivals(schedule, weather, g)

    # Spread each hour's arriving cargo across the handling profile.
    flight_cargo = np.convolve(arrivals * TONNES_PER_FLIGHT, HANDLING_PROFILE)[: len(hours)]

    # Persistent noise (AR(1), phi=0.8): busy hours tend to follow busy hours,
    # which is exactly what lag-1 features can exploit.
    ar = np.zeros(len(hours))
    eps = g.normal(0, 0.05, len(hours))
    for t in range(1, len(hours)):
        ar[t] = 0.8 * ar[t - 1] + eps[t]

    volume = (_background(hours) + flight_cargo) * _peak_multiplier(hours) * np.exp(ar + g.normal(0, 0.04, len(hours)))
    volume = np.maximum(volume, 8.0)  # floor keeps MAPE well-defined

    staff = np.array([shift_for_hour(h)["staff"] for h in hours.hour])

    df = pd.DataFrame(
        {
            "ts": hours,
            "volume": volume,
            "scheduled_flights": schedule,
            "weather": weather,
            "staff": staff,
            "productivity": PRODUCTIVITY_T_PER_STAFF_HOUR,
        }
    )
    df["capacity"] = df["staff"] * df["productivity"]
    history = df.iloc[:HISTORY_HOURS].reset_index(drop=True)
    future = df.iloc[HISTORY_HOURS:].drop(columns=["volume"]).reset_index(drop=True)
    return history, future


if __name__ == "__main__":
    h, f = generate()
    h["util"] = h["volume"] / h["capacity"]
    print(h.describe().T[["mean", "min", "max"]])
    last4 = h.tail(24 * 28)
    print("last 4 weeks util>0.85 share", (last4.util > 0.85).mean(), ">1.05", (last4.util > 1.05).mean())
    print(last4.groupby(last4.ts.dt.hour).util.mean().round(2).to_dict())
