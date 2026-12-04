"""Train a small temporal CNN that recognises a blink in a window of eye-aspect-ratio samples.

The training data is SYNTHETIC (see synth()). Reported metrics describe synthetic data only.
Run:  pip install numpy onnx && python ml/train_blink_cnn.py
"""
import json
from pathlib import Path
import numpy as np
import onnx
from onnx import TensorProto, helper, numpy_helper

WINDOW = 16  # 1.6 s at 10 frames per second
OUT = Path(__file__).resolve().parent.parent / "app" / "ai" / "models"


def normalise(x: np.ndarray) -> np.ndarray:
    ref = np.percentile(x, 80, axis=-1, keepdims=True)
    return (x / np.maximum(ref, 1e-6) - 1.0) * 3.0


def synth(n: int, rng: np.random.Generator):
    """Half blinks (short dip near the centre); half open eyes, squints, drift and off-centre dips."""
    x = np.zeros((n, WINDOW), np.float32)
    y = np.zeros(n, np.float32)
    t = np.arange(WINDOW)
    for i in range(n):
        base = rng.uniform(0.2, 0.36)
        sig = base * (1 + rng.normal(0, rng.uniform(0.02, 0.13), WINDOW) + rng.uniform(-0.01, 0.01) * (t - 8))
        kind = rng.integers(0, 2)
        if kind == 1:
            width = rng.integers(1, 5)
            start = rng.integers(6, 10) - width // 2
            sig[start:start + width] = base * rng.uniform(0.2, 0.78, width)
            y[i] = 1
        else:
            neg = rng.integers(0, 5)
            if neg == 1:  # sustained squint or closed eyes
                start = rng.integers(0, 7)
                sig[start:] *= rng.uniform(0.35, 0.7)
            elif neg == 2:  # blink that is not centred, so it is counted by another window
                width = rng.integers(1, 3)
                start = rng.choice([0, 1, WINDOW - 3, WINDOW - 2])
                sig[start:start + width] *= rng.uniform(0.15, 0.5)
            elif neg == 3:  # slow lid movement
                sig *= 1 - rng.uniform(0.1, 0.35) * np.sin(np.pi * t / (WINDOW - 1))
            elif neg == 4:  # shallow single-frame tracking glitch
                sig[rng.integers(6, 10)] *= rng.uniform(0.75, 0.92)
        x[i] = sig
    return normalise(x).astype(np.float32), y


def conv(x, w, b):
    windows = np.lib.stride_tricks.sliding_window_view(x, w.shape[2], axis=2)  # N,C,L,K
    return np.einsum("nclk,ock->nol", windows, w, optimize=True) + b[None, :, None], windows


def conv_backward(grad, windows, w, in_len):
    gw = np.einsum("nol,nclk->ock", grad, windows, optimize=True)
    k = w.shape[2]
    gx = np.zeros((grad.shape[0], w.shape[1], in_len), np.float32)
    for j in range(k):
        gx[:, :, j:j + grad.shape[2]] += np.einsum("nol,oc->ncl", grad, w[:, :, j], optimize=True)
    return gw, grad.sum((0, 2)), gx


def forward(p, x):
    a1, v1 = conv(x[:, None, :], p["w1"], p["b1"])
    h1 = np.maximum(a1, 0)
    a2, v2 = conv(h1, p["w2"], p["b2"])
    h2 = np.maximum(a2, 0)
    flat = h2.reshape(len(x), -1)
    h3 = np.maximum(flat @ p["w3"] + p["b3"], 0)
    logit = h3 @ p["w4"] + p["b4"]
    prob = 1 / (1 + np.exp(-np.clip(logit[:, 0], -30, 30)))
    return prob, (v1, a1, h1, v2, a2, h2, flat, h3)


def backward(p, prob, y, cache):
    v1, a1, h1, v2, a2, h2, flat, h3 = cache
    g = ((prob - y) / len(y))[:, None].astype(np.float32)
    grads = {"w4": h3.T @ g, "b4": g.sum(0)}
    g3 = (g @ p["w4"].T) * (h3 > 0)
    grads |= {"w3": flat.T @ g3, "b3": g3.sum(0)}
    g2 = (g3 @ p["w3"].T).reshape(h2.shape) * (a2 > 0)
    grads["w2"], grads["b2"], g1 = conv_backward(g2, v2, p["w2"], h1.shape[2])
    grads["w1"], grads["b1"], _ = conv_backward(g1 * (a1 > 0), v1, p["w1"], WINDOW)
    return grads


def export(p, path: Path):
    inits = [numpy_helper.from_array(v.astype(np.float32), k) for k, v in p.items()]
    inits.append(numpy_helper.from_array(np.array([1], np.int64), "axis"))
    nodes = [
        helper.make_node("Unsqueeze", ["window", "axis"], ["x"]),
        helper.make_node("Conv", ["x", "w1", "b1"], ["a1"]), helper.make_node("Relu", ["a1"], ["h1"]),
        helper.make_node("Conv", ["h1", "w2", "b2"], ["a2"]), helper.make_node("Relu", ["a2"], ["h2"]),
        helper.make_node("Flatten", ["h2"], ["flat"]),
        helper.make_node("Gemm", ["flat", "w3", "b3"], ["a3"]), helper.make_node("Relu", ["a3"], ["h3"]),
        helper.make_node("Gemm", ["h3", "w4", "b4"], ["logit"]), helper.make_node("Sigmoid", ["logit"], ["prob"]),
    ]
    graph = helper.make_graph(
        nodes, "blink_cnn",
        [helper.make_tensor_value_info("window", TensorProto.FLOAT, ["n", WINDOW])],
        [helper.make_tensor_value_info("prob", TensorProto.FLOAT, ["n", 1])], inits)
    model = helper.make_model(graph, opset_imports=[helper.make_opsetid("", 17)])
    model.ir_version = 9
    onnx.checker.check_model(model)
    onnx.save(model, path)


def main():
    rng = np.random.default_rng(7)
    x, y = synth(20000, rng)
    xt, yt = synth(4000, np.random.default_rng(99))
    init = lambda *s, fan: (rng.normal(0, np.sqrt(2 / fan), s)).astype(np.float32)
    p = {"w1": init(8, 1, 5, fan=5), "b1": np.zeros(8, np.float32),
         "w2": init(16, 8, 5, fan=40), "b2": np.zeros(16, np.float32),
         "w3": init(128, 24, fan=128), "b3": np.zeros(24, np.float32),
         "w4": init(24, 1, fan=24), "b4": np.zeros(1, np.float32)}
    m = {k: np.zeros_like(v) for k, v in p.items()}
    v = {k: np.zeros_like(a) for k, a in p.items()}
    step = 0
    for epoch in range(14):
        order = rng.permutation(len(x))
        for s in range(0, len(x), 128):
            idx = order[s:s + 128]
            prob, cache = forward(p, x[idx])
            grads = backward(p, prob, y[idx], cache)
            step += 1
            for k in p:  # Adam
                m[k] = 0.9 * m[k] + 0.1 * grads[k]
                v[k] = 0.999 * v[k] + 0.001 * grads[k] ** 2
                p[k] -= (0.004 * (m[k] / (1 - 0.9 ** step)) / (np.sqrt(v[k] / (1 - 0.999 ** step)) + 1e-8)).astype(np.float32)
        acc = ((forward(p, xt)[0] > 0.5) == yt).mean()
        print(f"epoch {epoch + 1:2d} synthetic holdout accuracy {acc:.4f}")
    pred = forward(p, xt)[0] > 0.5
    tp = int((pred & (yt == 1)).sum())
    metrics = {"data": "synthetic", "holdout_samples": len(yt), "accuracy": round(float((pred == yt).mean()), 4),
               "precision": round(tp / max(1, int(pred.sum())), 4), "recall": round(tp / max(1, int(yt.sum())), 4)}
    # Baseline for comparison: a fixed ratio rule on the same holdout windows.
    rule = (xt[:, 5:11].min(1) < -0.25 * 3) & (xt[:, :4].mean(1) > -0.6) & (xt[:, -4:].mean(1) > -0.6)
    metrics["threshold_rule_accuracy"] = round(float((rule == yt).mean()), 4)
    OUT.mkdir(parents=True, exist_ok=True)
    export(p, OUT / "blink_cnn.onnx")
    (OUT / "blink_cnn.metrics.json").write_text(json.dumps(metrics, indent=2))
    print(metrics)


if __name__ == "__main__":
    main()
