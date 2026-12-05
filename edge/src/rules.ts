import type { Rules } from "./types.ts";

export const DEFAULT_RULES: Rules = {
  session_mode: "Deep Coding", work_minutes: 45, micro_break_seconds: 20, deep_every_cycles: 3, deep_break_minutes: 10,
  enforcement_tier: 2, window_start: "07:00", window_end: "23:00", timezone: "Asia/Kolkata", active_days: [0, 1, 2, 3, 4, 5, 6],
  daily_budget_minutes: 480, smart_light_webhook: "", status_webhook: "", browser_push: true, os_notification: false, pause_on_fullscreen: true,
};
const MODES = ["Deep Coding", "AI/Data Engineering", "Design & Video", "Academic Reading", "Gaming", "Custom"];
const LIMITS = { work_minutes: [10, 120], micro_break_seconds: [15, 120], deep_every_cycles: [1, 12], deep_break_minutes: [5, 30], enforcement_tier: [1, 4], daily_budget_minutes: [30, 1200] } as const;

export class BadInput extends Error {}

export function validateRules(input: unknown): Rules {
  if (!input || typeof input !== "object") throw new BadInput("Rules must be an object");
  const src = input as Record<string, unknown>;
  const r = { ...DEFAULT_RULES } as Record<string, unknown>;
  for (const key of Object.keys(DEFAULT_RULES)) if (key in src) r[key] = src[key];
  const out = r as unknown as Rules;
  for (const [k, [lo, hi]] of Object.entries(LIMITS)) {
    const v = r[k];
    if (!Number.isInteger(v) || (v as number) < lo || (v as number) > hi) throw new BadInput(`${k}: must be ${lo}-${hi}`);
  }
  if (!MODES.includes(out.session_mode)) throw new BadInput("session_mode: unknown");
  for (const k of ["window_start", "window_end"] as const) if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(String(out[k]))) throw new BadInput(`${k}: use HH:MM`);
  try { new Intl.DateTimeFormat("en", { timeZone: out.timezone }); } catch { throw new BadInput("timezone: unknown"); }
  if (!Array.isArray(out.active_days) || !out.active_days.length || out.active_days.some((d) => !Number.isInteger(d) || d < 0 || d > 6)) throw new BadInput("active_days: pick at least one");
  for (const k of ["smart_light_webhook", "status_webhook"] as const) {
    const url = String(out[k] ?? "");
    if (url && !(URL.canParse(url) && new URL(url).protocol === "https:")) throw new BadInput(`${k}: must be an https URL`);
  }
  for (const k of ["browser_push", "os_notification", "pause_on_fullscreen"] as const) out[k] = Boolean(out[k]);
  return out;
}

/** Local calendar parts of an instant in the user's timezone. */
export function localParts(at: number, timezone: string) {
  const p = Object.fromEntries(new Intl.DateTimeFormat("en-CA", { timeZone: timezone, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit", weekday: "short", hourCycle: "h23" })
    .formatToParts(at).map((x) => [x.type, x.value]));
  return { date: `${p.year}-${p.month}-${p.day}`, hour: Number(p.hour), minute: Number(p.minute), second: Number(p.second), hm: `${p.hour}:${p.minute}`, weekday: ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].indexOf(p.weekday) };
}
