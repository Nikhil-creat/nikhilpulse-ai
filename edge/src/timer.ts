// Port of backend/app/timer.py. Times are epoch milliseconds.
import type { Rules } from "./types.ts";
import { localParts } from "./rules.ts";

export type TimerState = {
  running: boolean; away: boolean; idle: boolean; on_break: boolean; break_kind: "micro" | "deep"; break_left: number;
  continuous: number; since_break: number; cycles: number; snoozes: number; extra: number; extended: boolean;
  lockout: boolean; strain: number; session_id: number | null; pending: number; last_tick: number | null; puzzle: string; warmth: string;
};

export const fresh = (): TimerState => ({
  running: false, away: false, idle: false, on_break: false, break_kind: "micro", break_left: 0, continuous: 0, since_break: 0,
  cycles: 0, snoozes: 0, extra: 0, extended: false, lockout: false, strain: 10, session_id: null, pending: 0, last_tick: null, puzzle: "", warmth: "neutral",
});

export const workSeconds = (s: TimerState, r: Rules) => r.work_minutes * 60 + s.extra;
export const nextBreakIn = (s: TimerState, r: Rules) => Math.max(0, workSeconds(s, r) - s.since_break);
export const ticking = (s: TimerState) => s.running && !s.on_break && !s.away && !s.idle;

export function inWindow(r: Rules, now: number): boolean {
  const { hm, weekday } = localParts(now, r.timezone);
  const inside = r.window_start <= r.window_end ? hm >= r.window_start && hm <= r.window_end : hm >= r.window_start || hm <= r.window_end;
  return r.active_days.includes(weekday) && inside;
}

export function startBreak(s: TimerState, r: Rules): void {
  const deep = (s.cycles + 1) % r.deep_every_cycles === 0;
  let length = deep ? r.deep_break_minutes * 60 : r.micro_break_seconds;
  if (s.extended) length += Math.floor(s.extra / 10);
  const symbols = "▲●■◆", bytes = crypto.getRandomValues(new Uint8Array(5));
  Object.assign(s, { on_break: true, break_kind: deep ? "deep" : "micro", break_left: length, puzzle: Array.from(bytes, (b) => symbols[b % 4]).join("") });
}

/**
 * Advance to `now`. Unlike the Python ticker this is event driven, so the gap between calls can be long.
 * `maxGap` caps it: with no open tab for that long, the time is not counted.
 */
export function advance(s: TimerState, r: Rules, now: number, maxGap = 120): { event: "break_due" | null; added: number } {
  const delta = s.last_tick === null ? 0 : Math.floor((now - s.last_tick) / 1000);
  if (s.last_tick === null || delta > maxGap) s.last_tick = now;
  else if (delta > 0) s.last_tick += delta * 1000;
  if (delta > maxGap) { s.continuous = 0; s.since_break = 0; return { event: null, added: 0 }; }
  if (s.on_break) { s.break_left = Math.max(0, s.break_left - delta); return { event: null, added: 0 }; }
  if (!ticking(s)) return { event: null, added: 0 };
  s.continuous += delta;
  s.since_break += delta;
  if (s.since_break >= workSeconds(s, r) && inWindow(r, now)) { startBreak(s, r); return { event: "break_due", added: delta }; }
  return { event: null, added: delta };
}

export function publicState(s: TimerState, r: Rules) {
  const { last_tick: _a, session_id: _b, pending: _c, ...rest } = s;
  return { ...rest, next_break_in: nextBreakIn(s, r), tier: s.lockout ? 4 : r.enforcement_tier, work_seconds: workSeconds(s, r) };
}
