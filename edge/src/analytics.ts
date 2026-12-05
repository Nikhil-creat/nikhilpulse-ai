// Port of analytics.py, insights.py, forecast.py and advisor.py.
import type { Env } from "./types.ts";
import { getRules } from "./db.ts";
import { localParts } from "./rules.ts";

type Session = { mode: string; started_at: number; active_seconds: number };
type Break = { at: number; outcome: "completed" | "snoozed" };
export type Sample = { at: number; continuous_seconds: number; blink_bpm: number | null; neck_pitch: number | null; distance_cm: number | null; strain: number };

const r1 = (v: number) => Math.round(v * 10) / 10;
const avg = (v: number[]) => (v.length ? r1(v.reduce((a, b) => a + b, 0) / v.length) : null);
const median = (v: number[]) => { const s = [...v].sort((a, b) => a - b), m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };

export const samplesFor = async (env: Env, user: string, limit = 3000) =>
  (await env.DB.prepare("SELECT * FROM (SELECT * FROM samples WHERE user_id = ? ORDER BY at DESC LIMIT ?) ORDER BY at").bind(user, limit).all<Sample>()).results;

export async function collect(env: Env, user: string, days = 30) {
  const rules = await getRules(env, user);
  const since = Date.now() - days * 86400_000;
  const q = async <T>(sql: string) => (await env.DB.prepare(sql).bind(user, since).all<T>()).results;
  const sessions = await q<Session>("SELECT mode, started_at, active_seconds FROM sessions WHERE user_id = ? AND started_at >= ?");
  const breaks = await q<Break>("SELECT at, outcome FROM breaks WHERE user_id = ? AND at >= ?");
  const samples = await q<Sample>("SELECT * FROM samples WHERE user_id = ? AND at >= ? ORDER BY at DESC LIMIT 4000");
  const info = await env.DB.prepare("SELECT xp, shields, demo FROM users WHERE id = ?").bind(user).first<{ xp: number; shields: number; demo: number }>();

  // One formatter call per distinct 15 minutes keeps CPU time low.
  const memo = new Map<number, ReturnType<typeof localParts>>();
  const local = (at: number) => {
    const key = Math.floor(at / 900_000);
    if (!memo.has(key)) memo.set(key, localParts(key * 900_000, rules.timezone));
    return memo.get(key)!;
  };
  const daily = new Map<string, { seconds: number; completed: number; snoozed: number; strain: number; n: number }>();
  const day = (k: string) => { if (!daily.has(k)) daily.set(k, { seconds: 0, completed: 0, snoozed: 0, strain: 0, n: 0 }); return daily.get(k)!; };
  const hourly = Array.from({ length: 24 }, (_, hour) => ({ hour, screen_minutes: 0, completed: 0, snoozed: 0 }));

  for (const s of sessions) {
    const p = local(s.started_at);
    day(p.date).seconds += s.active_seconds;
    let remaining = s.active_seconds, hour = p.hour, room = 3600 - p.minute * 60;
    while (remaining > 0) {
      const chunk = Math.min(remaining, room);
      hourly[hour].screen_minutes += chunk / 60;
      remaining -= chunk; hour = (hour + 1) % 24; room = 3600;
    }
  }
  for (const b of breaks) { const p = local(b.at); day(p.date)[b.outcome]++; hourly[p.hour][b.outcome]++; }
  const curve = new Map<number, { blink: number[]; neck: number[] }>();
  for (const t of samples) {
    const d = day(local(t.at).date);
    d.strain += t.strain; d.n++;
    const k = Math.min(8, Math.floor(t.continuous_seconds / 900)) * 0.25;
    if (!curve.has(k)) curve.set(k, { blink: [], neck: [] });
    if (t.blink_bpm !== null) curve.get(k)!.blink.push(t.blink_bpm);
    if (t.neck_pitch !== null) curve.get(k)!.neck.push(t.neck_pitch);
  }

  const calendar = Array.from({ length: days }, (_, i) => {
    const date = localParts(Date.now() - (days - 1 - i) * 86400_000, rules.timezone).date;
    const d = daily.get(date) ?? { seconds: 0, completed: 0, snoozed: 0, strain: 0, n: 0 };
    const total = d.completed + d.snoozed;
    const compliance = total ? Math.round((100 * d.completed) / total) : 100;
    const strain = d.n ? r1(d.strain / d.n) : 0;
    const minutes = Math.round(d.seconds / 60);
    const score = Math.max(0, Math.min(100, Math.round(100 - (100 - compliance) * 0.5 - strain * 0.25 - Math.max(0, minutes - rules.daily_budget_minutes) / 10)));
    return { date, minutes, completed: d.completed, snoozed: d.snoozed, compliance, strain, score, active: Boolean(d.seconds || total || d.n) };
  });

  let streak = 0, shields = info?.shields ?? 1;
  for (let i = 0; i < calendar.length; i++) {
    const d = calendar[calendar.length - 1 - i];
    if (d.active && d.score >= 70) streak++;
    else if (i === 0) continue;
    else if (d.active && shields) shields--;
    else break;
  }
  // The browser tracker is the only activity source at the edge: sessions grouped by mode.
  const apps = (await env.DB.prepare("SELECT mode, started_at, active_seconds FROM sessions WHERE user_id = ? AND active_seconds > 0 ORDER BY id DESC LIMIT 25").bind(user).all<Session>()).results
    .map((s) => ({ at: new Date(s.started_at).toISOString(), app: "Browser sprint", title: s.mode, category: s.mode === "Gaming" ? "Passive Consumption" : "High Cognitive Load", seconds: s.active_seconds }));

  return {
    demo: Boolean(info?.demo),
    today: { ...calendar[calendar.length - 1], budget_minutes: rules.daily_budget_minutes },
    calendar,
    hourly: hourly.map((h) => ({ ...h, screen_minutes: r1(h.screen_minutes) })),
    curve: [...curve].sort((a, b) => a[0] - b[0]).map(([hours, v]) => ({ hours, blink_bpm: avg(v.blink), neck_deg: avg(v.neck) })),
    streak, xp: info?.xp ?? 0, shields: info?.shields ?? 1, apps,
  };
}
export type Data = Awaited<ReturnType<typeof collect>>;

function week(days: Data["calendar"]) {
  const a = days.filter((d) => d.active);
  const m = (k: "minutes" | "compliance" | "strain" | "score") => avg(a.map((d) => d[k]));
  return { active_days: a.length, minutes: m("minutes"), compliance: m("compliance"), strain: m("strain"), score: m("score") };
}

export function anomalies(calendar: Data["calendar"]) {
  const active = calendar.filter((d) => d.active);
  const found: { date: string; metric: string; value: number; typical: number }[] = [];
  if (active.length < 7) return found;
  for (const [key, metric] of [["minutes", "screen time"], ["strain", "eye strain"]] as const) {
    const mid = median(active.map((d) => d[key])), mad = median(active.map((d) => Math.abs(d[key] - mid)));
    if (mad) for (const d of active) if ((0.6745 * (d[key] - mid)) / mad > 3) found.push({ date: d.date, metric, value: d[key], typical: mid });
  }
  return found;
}

export async function insights(env: Env, user: string, data: Data) {
  const done = await env.DB.prepare("SELECT COUNT(*) AS n FROM breaks WHERE user_id = ? AND outcome = 'completed'").bind(user).first<{ n: number }>();
  const n = done?.n ?? 0;
  const badges: [string, string, string, number, number][] = [
    ["first_break", "First Rest", "Complete one break", n, 1], ["ten_breaks", "Rhythm Keeper", "Complete 10 breaks", n, 10],
    ["century", "Century Club", "Complete 100 breaks", n, 100], ["streak3", "Three-Day Pulse", "3 healthy days in a row", data.streak, 3],
    ["streak14", "Fortnight Focus", "14 healthy days in a row", data.streak, 14], ["xp500", "Focus Adept", "Earn 500 XP", data.xp, 500],
  ];
  const cats = new Map<string, number>();
  for (const a of data.apps) cats.set(a.category, (cats.get(a.category) ?? 0) + a.seconds);
  return {
    this_week: week(data.calendar.slice(-7)), last_week: week(data.calendar.slice(-14, -7)), anomalies: anomalies(data.calendar),
    achievements: badges.map(([id, title, goal, v, target]) => ({ id, title, goal, progress: Math.min(v, target), target, earned: v >= target })),
    categories: [...cats].map(([category, s]) => ({ category, minutes: r1(s / 60) })),
  };
}

function solve(a: number[][], b: number[]): number[] {
  const n = b.length;
  for (let c = 0; c < n; c++) {
    let p = c;
    for (let r = c + 1; r < n; r++) if (Math.abs(a[r][c]) > Math.abs(a[p][c])) p = r;
    [a[c], a[p]] = [a[p], a[c]]; [b[c], b[p]] = [b[p], b[c]];
    for (let r = c + 1; r < n; r++) {
      const f = a[r][c] / (a[c][c] || 1e-12);
      for (let k = c; k < n; k++) a[r][k] -= f * a[c][k];
      b[r] -= f * b[c];
    }
  }
  const x = new Array(n).fill(0);
  for (let r = n - 1; r >= 0; r--) x[r] = (b[r] - a[r].reduce((s, v, k) => (k > r ? s + v * x[k] : s), 0)) / (a[r][r] || 1e-12);
  return x;
}

function ridge(x: number[][], y: number[]): number[] {
  const n = x[0].length;
  const a = Array.from({ length: n }, (_, i) => Array.from({ length: n }, (_, j) => x.reduce((s, row) => s + row[i] * row[j], i === j && i ? 1 : 0)));
  return solve(a, Array.from({ length: n }, (_, i) => x.reduce((s, row, k) => s + row[i] * y[k], 0)));
}
const dot = (a: number[], b: number[]) => a.reduce((s, v, i) => s + v * b[i], 0);
const clip = (v: number) => Math.max(0, Math.min(100, v));

export function forecast(samples: Sample[], current: number, now = Date.now()) {
  const features = (s: Sample) => {
    const hour = new Date(s.at).getUTCHours() + new Date(s.at).getUTCMinutes() / 60;
    return [1, s.strain / 100, s.continuous_seconds / 3600, (s.blink_bpm ?? 15) / 30, (s.neck_pitch ?? 0) / 45, Math.sin((hour / 24) * 2 * Math.PI), Math.cos((hour / 24) * 2 * Math.PI)];
  };
  const x: number[][] = [], y: number[] = [], was: number[] = [];
  let j = 0;
  samples.forEach((s, i) => {
    j = Math.max(j, i + 1);
    while (j < samples.length && samples[j].at - s.at < 15 * 60_000) j++;
    if (j < samples.length && samples[j].at - s.at <= 20 * 60_000) { x.push(features(s)); y.push(samples[j].strain); was.push(s.strain); }
  });
  const base = { horizon_minutes: 15, pairs: y.length, needed: 60, current: r1(current) };
  if (y.length < 60) return { ...base, model: "baseline", predicted: r1(Math.min(100, current + 7.5)), note: "Not enough history yet; assumes 0.5 points of strain per continuous minute." };
  const cut = Math.floor(y.length * 0.8);
  const w = ridge(x.slice(0, cut), y.slice(0, cut));
  const test = x.slice(cut);
  const mae = test.reduce((s, row, i) => s + Math.abs(clip(dot(row, w)) - y[cut + i]), 0) / test.length;
  const persistence = test.reduce((s, _, i) => s + Math.abs(was[cut + i] - y[cut + i]), 0) / test.length;
  const last = samples[samples.length - 1];
  const live = now - last.at <= 30 * 60_000;
  let note = mae < persistence ? "Beats the no-change guess on recent data." : "Not yet better than assuming no change; treat with caution.";
  if (!live) note += " No camera reading in the last 30 minutes, so there is nothing to predict from.";
  return { ...base, model: "ridge", predicted: live ? r1(clip(dot(features(last), ridge(x, y)))) : null, mae: Math.round(mae * 100) / 100, persistence_mae: Math.round(persistence * 100) / 100, note };
}

export function adaptive(samples: Sample[], currentWork: number) {
  if (samples.length < 60) return { ready: false, samples: samples.length, needed: 60 };
  const buckets = new Map<number, number[]>();
  for (const s of samples) { const k = Math.floor(s.continuous_seconds / 300) * 5; if (!buckets.has(k)) buckets.set(k, []); buckets.get(k)!.push(s.strain); }
  const crossing = [...buckets].sort((a, b) => a[0] - b[0]).filter(([, v]) => v.length >= 3).find(([, v]) => median(v) >= 40)?.[0];
  if (crossing === undefined) return { ready: true, samples: samples.length, work_minutes: currentWork, reason: "Median strain stayed under 40% in your recorded sessions, so keep the current interval." };
  return { ready: true, samples: samples.length, work_minutes: Math.max(10, Math.min(120, crossing)), reason: `Your median strain reaches 40% after about ${crossing} continuous minutes.` };
}

export function offlineBriefing(data: Data, extra: Awaited<ReturnType<typeof insights>>): string {
  const w = extra.this_week, last = extra.last_week, t = data.today;
  if (!w.active_days) return "No activity recorded this week yet. Start a sprint to build your first briefing.";
  const lines = [`- Today: ${t.minutes} of ${t.budget_minutes} budget minutes, ${t.completed} breaks completed, ${t.snoozed} snoozed.`,
    `- This week: ${w.minutes} screen minutes a day on average, ${w.compliance}% break compliance.`];
  if (last.active_days) { const c = r1(w.compliance! - last.compliance!); lines.push(`- Compliance ${c >= 0 ? "rose" : "fell"} ${Math.abs(c)} points against last week.`); }
  lines.push(w.compliance! < 80 ? "- Focus next: finish the next break instead of snoozing it." : "- Focus next: keep the rhythm and check monitor distance and lighting.");
  return lines.join("\n");
}
