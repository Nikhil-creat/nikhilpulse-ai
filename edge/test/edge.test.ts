import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { forward, VisionAnalyzer } from "../src/vision.ts";
import { advance, fresh } from "../src/timer.ts";
import { DEFAULT_RULES, validateRules } from "../src/rules.ts";
import { bm25, CHUNKS, executeTool, parseProtocol } from "../src/coach.ts";

test("blink CNN matches ONNX Runtime output", () => {
  const { windows, probs } = JSON.parse(readFileSync(new URL("./parity.json", import.meta.url), "utf8"));
  windows.forEach((w: number[], i: number) => assert.ok(Math.abs(forward(w) - probs[i]) < 1e-4, `window ${i}`));
});

function face(open: boolean) {
  const h = open ? 6 : 1, lm: Record<string, number[]> = { "1": [320, 250, -20], "152": [320, 330, 0], "10": [320, 130, 0], "468": [275, 200, 0], "473": [365, 200, 0] };
  for (const [idx, x] of [[[33, 160, 158, 133, 153, 144], 260], [[362, 385, 387, 263, 373, 380], 350]] as const)
    [[x, 200], [x + 10, 200 - h], [x + 20, 200 - h], [x + 30, 200], [x + 20, 200 + h], [x + 10, 200 + h]].forEach(([px, py], i) => (lm[idx[i]] = [px, py, 0]));
  return { landmarks: lm, width: 640 };
}

test("blinks are counted and absence is detected", () => {
  const v = new VisionAnalyzer();
  let out: ReturnType<VisionAnalyzer["process"]> | undefined;
  for (let i = 0; i < 600; i++) out = v.process(face(i % 50 !== 10), i / 10, 0);
  assert.ok(out!.face && out!.blink_bpm! >= 10 && out!.blink_bpm! <= 13);
  assert.equal(v.process({}, 66, 0).present, false);
});

test("timer triggers a break and ignores long gaps", () => {
  const rules = { ...DEFAULT_RULES, work_minutes: 10, window_start: "00:00", window_end: "23:59" };
  const s = { ...fresh(), running: true, last_tick: 0 };
  let event = null;
  for (let i = 1; i <= 10; i++) event = advance(s, rules, i * 60_000).event;
  assert.equal(event, "break_due");
  s.on_break = false;
  assert.equal(advance(s, rules, 4 * 3600_000).added, 0);
});

test("validation, tool guardrails and retrieval", () => {
  assert.throws(() => validateRules({ work_minutes: 500 }));
  assert.throws(() => validateRules({ status_webhook: "http://insecure.test" }));
  const obs = { today_minutes: 0, compliance: 100, strain: 90, snoozes: 1, continuous_minutes: 0, extended: false, flow_state: false, streak: 0 };
  assert.equal(executeTool("enforce_friction_lockout", { reason: "x" }, obs).ok, false);
  assert.equal(executeTool("trigger_circadian_shift", "nope", obs).ok, false);
  assert.deepEqual(parseProtocol("25 minute focus and 45 second breaks"), { work_minutes: 25, micro_break_seconds: 45 });
  const scores = bm25("why does my left eye twitch");
  assert.equal(CHUNKS[scores.indexOf(Math.max(...scores))].title, "Eyelid twitching");
});
