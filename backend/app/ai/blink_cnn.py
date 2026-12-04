"""ONNX inference for the temporal blink CNN (see ml/train_blink_cnn.py and docs/ML.md)."""
import logging
from functools import lru_cache
from pathlib import Path
import numpy as np

WINDOW = 16
MODEL = Path(__file__).parent / "models" / "blink_cnn.onnx"
log = logging.getLogger("blink_cnn")


@lru_cache
def session():
    try:
        import onnxruntime as ort
        opts = ort.SessionOptions()
        opts.intra_op_num_threads = 1
        return ort.InferenceSession(str(MODEL), opts, providers=["CPUExecutionProvider"])
    except Exception as exc:
        log.warning("Blink CNN unavailable, using the ratio rule: %s", type(exc).__name__)
        return None


def blink_probability(ears: list[float]) -> float:
    x = np.asarray(ears[-WINDOW:], np.float32)[None, :]
    x = (x / max(float(np.percentile(x, 80)), 1e-6) - 1.0) * 3.0
    return float(session().run(None, {"window": x.astype(np.float32)})[0][0, 0])
