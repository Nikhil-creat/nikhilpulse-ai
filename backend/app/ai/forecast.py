"""Per-user strain forecast: ridge regression trained on that user's own telemetry."""
import math
from datetime import datetime, timezone
import numpy as np

HORIZON_MIN = 15
MIN_PAIRS = 60


def _features(s) -> list[float]:
    at = s.at if s.at.tzinfo else s.at.replace(tzinfo=timezone.utc)
    hour = at.hour + at.minute / 60
    return [1.0, s.strain / 100, s.continuous_seconds / 3600, (s.blink_bpm if s.blink_bpm is not None else 15) / 30,
            (s.neck_pitch or 0) / 45, math.sin(hour / 24 * 2 * math.pi), math.cos(hour / 24 * 2 * math.pi)]


def _pairs(samples):
    x, y, now = [], [], []
    j = 0
    for i, s in enumerate(samples):
        j = max(j, i + 1)
        while j < len(samples) and (samples[j].at - s.at).total_seconds() < HORIZON_MIN * 60:
            j += 1
        if j < len(samples) and (samples[j].at - s.at).total_seconds() <= (HORIZON_MIN + 5) * 60:
            x.append(_features(s))
            y.append(samples[j].strain)
            now.append(s.strain)
    return np.array(x), np.array(y), np.array(now)


def _fit(x, y, lam=1.0):
    reg = lam * np.eye(x.shape[1])
    reg[0, 0] = 0
    return np.linalg.solve(x.T @ x + reg, x.T @ y)


def _is_recent(sample, minutes: int = 30) -> bool:
    at = sample.at if sample.at.tzinfo else sample.at.replace(tzinfo=timezone.utc)
    return (datetime.now(timezone.utc) - at).total_seconds() <= minutes * 60


def forecast(samples: list, current_strain: float) -> dict:
    x, y, now = _pairs(samples)
    base = {"horizon_minutes": HORIZON_MIN, "pairs": len(y), "needed": MIN_PAIRS, "current": round(current_strain, 1)}
    if len(y) < MIN_PAIRS:
        return {**base, "model": "baseline", "predicted": round(min(100, current_strain + HORIZON_MIN * 0.5), 1),
                "note": "Not enough history yet; assumes 0.5 points of strain per continuous minute."}
    cut = int(len(y) * 0.8)  # chronological split
    w = _fit(x[:cut], y[:cut])
    mae = float(np.abs(np.clip(x[cut:] @ w, 0, 100) - y[cut:]).mean())
    persistence = float(np.abs(now[cut:] - y[cut:]).mean())
    pred = float(np.clip(np.array(_features(samples[-1])) @ _fit(x, y), 0, 100))
    note = "Beats the no-change guess on recent data." if mae < persistence else "Not yet better than assuming no change; treat with caution."
    live = _is_recent(samples[-1])
    if not live:
        note += " No camera reading in the last 30 minutes, so there is nothing to predict from."
    return {**base, "model": "ridge", "predicted": round(pred, 1) if live else None, "mae": round(mae, 2), "persistence_mae": round(persistence, 2), "note": note}
