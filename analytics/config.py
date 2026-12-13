"""
Shared configuration for the whole analytics pipeline.

Two things make every run reproducible (same JSON byte-for-byte):
  1. SEED   - every random generator is created from this one number.
  2. AS_OF  - a fixed "now". We never call datetime.now(), so the forecast
              always starts at the same hour no matter when you run it.
"""
from pathlib import Path

import numpy as np
import pandas as pd

SEED = 42

# The moment the control tower "looks forward" from. History ends just before
# this hour; the 48-hour forecast starts at this hour.
AS_OF = pd.Timestamp("2026-12-14 00:00")  # a Monday

# 26 weeks of hourly history is enough for weekly seasonality (lag-168) plus a
# rolling backtest, while staying small enough to train in seconds.
HISTORY_HOURS = 26 * 7 * 24

# Peak season starts ramping 60 days before AS_OF (mid-October). Defining it
# relative to AS_OF means moving AS_OF by whole weeks shifts the calendar
# without changing the simulated series or any model metric.
PEAK_START = AS_OF - pd.Timedelta(days=60)
HORIZON = 48

# Where the Next.js app reads its data from.
ROOT = Path(__file__).resolve().parent.parent
OUT_DIR = ROOT / "public" / "data"

# --- Capacity model -------------------------------------------------------
# Capacity (tonnes/hour) = rostered staff on shift x productivity.
PRODUCTIVITY_T_PER_STAFF_HOUR = 1.0  # tonnes processed per staff-hour
# Three shifts. Staff numbers are the planned roster per hour on the floor.
SHIFTS = [
    {"name": "Night", "start": 22, "end": 6, "staff": 42},
    {"name": "Day", "start": 6, "end": 14, "staff": 38},
    {"name": "Evening", "start": 14, "end": 22, "staff": 40},
]

# Utilisation tiers used for early-warning alerts.
TIERS = {"watch": 0.85, "warning": 0.95, "act": 1.05}


def rng(offset: int = 0) -> np.random.Generator:
    """A fresh, seeded random generator. `offset` gives each module its own
    independent stream so adding draws in one module doesn't shift another."""
    return np.random.default_rng(SEED + offset)


def shift_for_hour(hour: int) -> dict:
    """Return the shift dict that covers a given hour of the day (0-23)."""
    for s in SHIFTS:
        if s["start"] < s["end"]:
            if s["start"] <= hour < s["end"]:
                return s
        elif hour >= s["start"] or hour < s["end"]:  # wraps midnight
            return s
    raise ValueError(hour)
