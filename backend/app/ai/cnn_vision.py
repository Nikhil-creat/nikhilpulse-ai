"""Ergonomic analysis over face-mesh landmarks.

The CNN is MediaPipe Face Landmarker, which runs in the browser. Only landmark
coordinates and a few scalars reach this module; no image data ever does.
Blink, posture, distance, glare and presence are computed geometrically here.
"""
import math
import time
from collections import deque
from . import blink_cnn

# MediaPipe Face Mesh indices the client sends.
RIGHT_EYE = (33, 160, 158, 133, 153, 144)
LEFT_EYE = (362, 385, 387, 263, 373, 380)
NOSE, CHIN, FOREHEAD = 1, 152, 10
IRIS_R, IRIS_L = 468, 473
REQUIRED = (*RIGHT_EYE, *LEFT_EYE, NOSE, CHIN, FOREHEAD)
AVG_IPD_CM = 6.3


def _dist(a, b) -> float:
    return math.hypot(a[0] - b[0], a[1] - b[1])


def eye_aspect_ratio(p: list) -> float:
    horizontal = _dist(p[0], p[3])
    return (_dist(p[1], p[5]) + _dist(p[2], p[4])) / (2 * horizontal) if horizontal else 0.0


def head_angles(pts: dict) -> tuple[float, float, float]:
    """Approximate (pitch, yaw, roll) in degrees. Points are [x, y, z] in pixels."""
    top, chin, nose = pts[FOREHEAD], pts[CHIN], pts[NOSE]
    r, l = pts[RIGHT_EYE[0]], pts[LEFT_EYE[3]]
    pitch = math.degrees(math.atan2(chin[2] - top[2], chin[1] - top[1] or 1e-6))
    span = l[0] - r[0] or 1e-6
    yaw = math.degrees(math.asin(max(-1, min(1, 2 * (nose[0] - (r[0] + l[0]) / 2) / span))))
    roll = math.degrees(math.atan2(l[1] - r[1], span))
    return pitch, yaw, roll


def distance_cm(ipd_px: float, frame_width: int, hfov_deg: float = 60.0) -> float:
    """Pinhole estimate from inter-pupillary distance; a proxy, not a measurement."""
    focal = frame_width / (2 * math.tan(math.radians(hfov_deg / 2)))
    return AVG_IPD_CM * focal / ipd_px if ipd_px else 0.0


def strain_index(blink_bpm: float | None, neck_deg: float, dist: float | None, continuous_s: int, glare: float = 0) -> float:
    score = 10.0
    if blink_bpm is not None:
        score += max(0.0, 15 - blink_bpm) * 2.2
    score += max(0.0, neck_deg - 10) * 1.2
    if dist:
        score += max(0.0, 55 - dist) * 0.8
    score += min(35.0, continuous_s / 60 * 0.5) + glare * 10
    return round(min(100.0, score), 1)


class VisionAnalyzer:
    def __init__(self, sensitivity: float = 0.5, away_after: float = 5.0) -> None:
        self.sensitivity = sensitivity
        self.away_after = away_after
        self.baseline_pitch = 0.0
        self.last_pitch = 0.0
        self.blinks: deque[float] = deque()
        self.bpm_history: deque[tuple[float, float]] = deque()
        self.open_ear = 0.28
        self.closed_since: float | None = None
        self.first_seen: float | None = None
        self.last_face: float | None = None
        self.present = True
        self.window: deque[float] = deque(maxlen=blink_cnn.WINDOW)
        self.use_cnn = blink_cnn.session() is not None

    def _count_blink(self, ear: float, now: float) -> None:
        """Temporal CNN over the last 1.6 s; falls back to a ratio rule without the model."""
        if self.use_cnn:
            self.window.append(ear)
            if len(self.window) == blink_cnn.WINDOW and blink_cnn.blink_probability(list(self.window)) > 0.35 + 0.3 * (1 - self.sensitivity):
                if not self.blinks or now - self.blinks[-1] > 0.65:  # one blink spans several windows
                    self.blinks.append(now)
            return
        if ear < self.open_ear * (0.6 + 0.3 * self.sensitivity):
            self.closed_since = self.closed_since if self.closed_since is not None else now
            return
        if self.closed_since is not None and now - self.closed_since <= 0.8:
            self.blinks.append(now)
        self.closed_since = None
        self.open_ear = 0.98 * self.open_ear + 0.02 * ear

    def calibrate(self) -> float:
        self.baseline_pitch = self.last_pitch
        return self.baseline_pitch

    def process(self, frame: dict, now: float | None = None, continuous_s: int = 0) -> dict:
        now = time.monotonic() if now is None else now
        raw = frame.get("landmarks") or {}
        pts = {int(k): v for k, v in raw.items()}
        if not all(i in pts and len(pts[i]) == 3 for i in REQUIRED):
            if self.last_face is None:
                self.last_face = now
            if now - self.last_face >= self.away_after:
                self.present = False
                self.first_seen = None
                self.blinks.clear()
                self.closed_since = None
            return {"face": False, "present": self.present}

        # Blinks cannot be counted from sparse frames (e.g. a throttled background tab).
        if self.last_face is not None and now - self.last_face > 0.5:
            self.first_seen, self.closed_since = None, None
            self.blinks.clear()
            self.window.clear()
        self.present, self.last_face = True, now
        self.first_seen = self.first_seen if self.first_seen is not None else now
        ear = (eye_aspect_ratio([pts[i] for i in RIGHT_EYE]) + eye_aspect_ratio([pts[i] for i in LEFT_EYE])) / 2
        self._count_blink(ear, now)
        while self.blinks and now - self.blinks[0] > 60:
            self.blinks.popleft()

        observed = now - self.first_seen
        bpm = round(len(self.blinks) * 60 / min(60, observed), 1) if observed >= 20 else None
        if bpm is not None and (not self.bpm_history or now - self.bpm_history[-1][0] >= 5):
            self.bpm_history.append((now, bpm))
        while self.bpm_history and now - self.bpm_history[0][0] > 300:
            self.bpm_history.popleft()

        pitch, yaw, roll = head_angles(pts)
        self.last_pitch = pitch
        neck = min(45.0, abs(pitch - self.baseline_pitch))
        dist = None
        if IRIS_R in pts and IRIS_L in pts and abs(yaw) < 25:
            dist = round(distance_cm(_dist(pts[IRIS_R], pts[IRIS_L]), int(frame.get("width", 640))), 1)
        lum = float(frame.get("luminance", 0.5))
        contrast = float(frame.get("contrast", 0.2))
        glare = min(1.0, max(0.0, contrast - 0.28) * 3 + max(0.0, lum - 0.75) * 2)
        advice = ""
        if lum < 0.25:
            advice = "Room is dim: lower screen brightness and add soft ambient light."
        elif glare > 0.3:
            advice = "Harsh light on your face: reposition the lamp or reduce glare."

        warnings = []
        if bpm is not None and bpm < 10:
            warnings.append("Low blink rate: dry-eye risk")
        if neck > 15:
            warnings.append("Head tilt: reset your posture")
        if dist is not None and dist < 45:
            warnings.append("Too close to the screen")
        return {
            "face": True,
            "present": True,
            "ear": round(ear, 3),
            "detector": "temporal-cnn" if self.use_cnn else "ratio-rule",
            "blinks_total": len(self.blinks),
            "blink_bpm": bpm,
            "blink_avg_5m": round(sum(v for _, v in self.bpm_history) / len(self.bpm_history), 1) if self.bpm_history else None,
            "pitch": round(pitch, 1),
            "yaw": round(yaw, 1),
            "roll": round(roll, 1),
            "neck_deg": round(neck, 1),
            "distance_cm": dist,
            "glare": round(glare, 2),
            "advice": advice,
            "warnings": warnings,
            "strain": strain_index(bpm, neck, dist, continuous_s, glare),
        }
