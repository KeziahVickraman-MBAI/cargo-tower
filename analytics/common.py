"""Small helpers shared by every analytics module."""
import json
import math

import numpy as np
import pandas as pd

from config import OUT_DIR


def _clean(obj):
    """Recursively convert numpy / pandas types into plain JSON types and round
    floats, so the JSON is small, diff-friendly and deterministic."""
    if isinstance(obj, dict):
        return {str(k): _clean(v) for k, v in obj.items()}
    if isinstance(obj, (list, tuple)):
        return [_clean(v) for v in obj]
    if isinstance(obj, (np.integer,)):
        return int(obj)
    if isinstance(obj, (float, np.floating)):
        f = float(obj)
        if math.isnan(f) or math.isinf(f):
            return None
        return round(f, 4)
    if isinstance(obj, (np.bool_,)):
        return bool(obj)
    if isinstance(obj, pd.Timestamp):
        # ISO string without timezone: the app treats all times as terminal
        # local time, which avoids server/browser timezone mismatches.
        return obj.strftime("%Y-%m-%dT%H:%M")
    return obj


def write_json(name: str, payload: dict) -> None:
    OUT_DIR.mkdir(parents=True, exist_ok=True)
    path = OUT_DIR / name
    with open(path, "w") as f:
        json.dump(_clean(payload), f, separators=(",", ":"))
    print(f"  wrote {path.relative_to(OUT_DIR.parent.parent)}  ({path.stat().st_size/1024:.0f} KB)")


def mae(y, yhat) -> float:
    return float(np.mean(np.abs(np.asarray(y) - np.asarray(yhat))))


def mape(y, yhat) -> float:
    """Mean absolute percentage error. Safe here because synthetic hourly
    volumes never get close to zero (the generator has a floor)."""
    y, yhat = np.asarray(y), np.asarray(yhat)
    return float(np.mean(np.abs(y - yhat) / y) * 100)


def wape(y, yhat) -> float:
    """Weighted APE = total absolute error / total volume. More robust than
    MAPE when some hours are quiet, so we report it alongside."""
    y, yhat = np.asarray(y), np.asarray(yhat)
    return float(np.sum(np.abs(y - yhat)) / np.sum(y) * 100)
