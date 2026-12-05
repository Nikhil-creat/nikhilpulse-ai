// Port of backend/app/ai/cnn_vision.py. The blink CNN runs from the same trained weights.
import model from "./model.json" with { type: "json" };

type T = { shape: number[]; data: number[] };
const W = model as unknown as Record<string, T>;
export const WINDOW = 16;

function conv(x: number[][], w: T, b: T): number[][] {
  const [out, inp, k] = w.shape;
  const len = x[0].length - k + 1;
  return Array.from({ length: out }, (_, o) => Array.from({ length: len }, (_, l) => {
    let sum = b.data[o];
    for (let c = 0; c < inp; c++) for (let j = 0; j < k; j++) sum += x[c][l + j] * w.data[(o * inp + c) * k + j];
    return Math.max(0, sum);
  }));
}

/** Forward pass on an already normalised window. */
export function forward(window: number[]): number {
  const flat = conv(conv([window], W.w1, W.b1), W.w2, W.b2).flat();
  const [inp, hidden] = W.w3.shape;
  const h = Array.from({ length: hidden }, (_, j) => {
    let sum = W.b3.data[j];
    for (let i = 0; i < inp; i++) sum += flat[i] * W.w3.data[i * hidden + j];
    return Math.max(0, sum);
  });
  const logit = h.reduce((acc, v, i) => acc + v * W.w4.data[i], W.b4.data[0]);
  return 1 / (1 + Math.exp(-logit));
}

export function blinkProbability(ears: number[]): number {
  const sorted = [...ears].sort((a, b) => a - b);
  const pos = 0.8 * (sorted.length - 1), lo = Math.floor(pos);
  const ref = Math.max(1e-6, sorted[lo] + (sorted[Math.min(lo + 1, sorted.length - 1)] - sorted[lo]) * (pos - lo));
  return forward(ears.map((e) => (e / ref - 1) * 3));
}

type P = number[];
const RIGHT = [33, 160, 158, 133, 153, 144], LEFT = [362, 385, 387, 263, 373, 380];
const REQUIRED = [...RIGHT, ...LEFT, 1, 152, 10];
const dist = (a: P, b: P) => Math.hypot(a[0] - b[0], a[1] - b[1]);
const ear = (p: P[]) => { const h = dist(p[0], p[3]); return h ? (dist(p[1], p[5]) + dist(p[2], p[4])) / (2 * h) : 0; };
const r1 = (v: number) => Math.round(v * 10) / 10;

export function strainIndex(bpm: number | null, neck: number, distance: number | null, continuous: number, glare = 0): number {
  let s = 10;
  if (bpm !== null) s += Math.max(0, 15 - bpm) * 2.2;
  s += Math.max(0, neck - 10) * 1.2;
  if (distance) s += Math.max(0, 55 - distance) * 0.8;
  s += Math.min(35, (continuous / 60) * 0.5) + glare * 10;
  return r1(Math.min(100, s));
}

export class VisionAnalyzer {
  sensitivity = 0.5;
  private baseline = 0;
  private lastPitch = 0;
  private blinks: number[] = [];
  private history: [number, number][] = [];
  private window: number[] = [];
  private firstSeen: number | null = null;
  private lastFace: number | null = null;
  private present = true;

  calibrate() { this.baseline = this.lastPitch; return this.baseline; }

  /** `now` is in seconds. */
  process(frame: { landmarks?: Record<string, P>; width?: number; luminance?: number; contrast?: number }, now: number, continuous: number) {
    const pts = frame.landmarks ?? {};
    const ok = REQUIRED.every((i) => Array.isArray(pts[i]) && pts[i].length === 3 && pts[i].every(Number.isFinite));
    if (!ok) {
      this.lastFace ??= now;
      if (now - this.lastFace >= 5) { this.present = false; this.firstSeen = null; this.blinks = []; this.window = []; }
      return { face: false as const, present: this.present };
    }
    if (this.lastFace !== null && now - this.lastFace > 0.5) { this.firstSeen = null; this.blinks = []; this.window = []; }
    this.present = true; this.lastFace = now; this.firstSeen ??= now;

    const e = (ear(RIGHT.map((i) => pts[i])) + ear(LEFT.map((i) => pts[i]))) / 2;
    this.window = [...this.window, e].slice(-WINDOW);
    if (this.window.length === WINDOW && blinkProbability(this.window) > 0.35 + 0.3 * (1 - this.sensitivity)) {
      const last = this.blinks.at(-1);
      if (last === undefined || now - last > 0.65) this.blinks.push(now);
    }
    this.blinks = this.blinks.filter((t) => now - t <= 60);
    const observed = now - this.firstSeen;
    const bpm = observed >= 20 ? r1((this.blinks.length * 60) / Math.min(60, observed)) : null;
    if (bpm !== null && (!this.history.length || now - this.history.at(-1)![0] >= 5)) this.history.push([now, bpm]);
    this.history = this.history.filter(([t]) => now - t <= 300);

    const top = pts[10], chin = pts[152], nose = pts[1], r = pts[33], l = pts[263];
    const deg = 180 / Math.PI;
    const pitch = Math.atan2(chin[2] - top[2], chin[1] - top[1] || 1e-6) * deg;
    const span = l[0] - r[0] || 1e-6;
    const yaw = Math.asin(Math.max(-1, Math.min(1, (2 * (nose[0] - (r[0] + l[0]) / 2)) / span))) * deg;
    const roll = Math.atan2(l[1] - r[1], span) * deg;
    this.lastPitch = pitch;
    const neck = Math.min(45, Math.abs(pitch - this.baseline));
    let distance: number | null = null;
    if (pts[468] && pts[473] && Math.abs(yaw) < 25) {
      const ipd = dist(pts[468], pts[473]);
      const focal = Number(frame.width ?? 640) / (2 * Math.tan(30 / deg));
      distance = ipd ? r1((6.3 * focal) / ipd) : null;
    }
    const lum = Number(frame.luminance ?? 0.5), contrast = Number(frame.contrast ?? 0.2);
    const glare = Math.min(1, Math.max(0, contrast - 0.28) * 3 + Math.max(0, lum - 0.75) * 2);
    const advice = lum < 0.25 ? "Room is dim: lower screen brightness and add soft ambient light." : glare > 0.3 ? "Harsh light on your face: reposition the lamp or reduce glare." : "";
    const warnings: string[] = [];
    if (bpm !== null && bpm < 10) warnings.push("Low blink rate: dry-eye risk");
    if (neck > 15) warnings.push("Head tilt: reset your posture");
    if (distance !== null && distance < 45) warnings.push("Too close to the screen");
    return {
      face: true as const, present: true, ear: Math.round(e * 1000) / 1000, detector: "temporal-cnn", blinks_total: this.blinks.length,
      blink_bpm: bpm, blink_avg_5m: this.history.length ? r1(this.history.reduce((a, [, v]) => a + v, 0) / this.history.length) : null,
      pitch: r1(pitch), yaw: r1(yaw), roll: r1(roll), neck_deg: r1(neck), distance_cm: distance,
      glare: Math.round(glare * 100) / 100, advice, warnings, strain: strainIndex(bpm, neck, distance, continuous, glare),
    };
  }
}
