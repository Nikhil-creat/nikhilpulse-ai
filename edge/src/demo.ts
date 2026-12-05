import type { Env } from "./types.ts";
import { audit } from "./db.ts";
import { BadInput } from "./rules.ts";

export async function seed(env: Env, user: string): Promise<void> {
  const count = await env.DB.prepare("SELECT (SELECT COUNT(*) FROM sessions WHERE user_id = ?1) + (SELECT COUNT(*) FROM breaks WHERE user_id = ?1) + (SELECT COUNT(*) FROM samples WHERE user_id = ?1) AS n").bind(user).first<{ n: number }>();
  if (count?.n) throw new BadInput("Demo data can only be loaded into an empty account. Purge telemetry first.");
  let state = 42;
  const rnd = () => (state = (state * 48271) % 2147483647) / 2147483647;
  const rows: D1PreparedStatement[] = [];
  const today = Math.floor(Date.now() / 86400_000) * 86400_000;
  // Kept small: every row counts against the D1 daily write allowance.
  for (let ago = 14; ago > 0; ago--) {
    for (let block = 0; block < 2 + Math.floor(rnd() * 2); block++) {
      const begin = today - ago * 86400_000 + (4 + block * 2) * 3600_000;
      const length = 30 + Math.floor(rnd() * 45);
      rows.push(env.DB.prepare("INSERT INTO sessions (user_id, mode, started_at, ended_at, active_seconds) VALUES (?, 'Deep Coding', ?, ?, ?)").bind(user, begin, begin + length * 60_000, length * 60));
      for (let m = 0; m < length; m += 5)
        rows.push(env.DB.prepare("INSERT INTO samples (user_id, at, continuous_seconds, blink_bpm, neck_pitch, distance_cm, strain) VALUES (?, ?, ?, ?, ?, 55, ?)")
          .bind(user, begin + m * 60_000, m * 60, Math.round((18 - m / 7 + rnd() * 2) * 10) / 10, Math.round((4 + m / 6 + rnd() * 2) * 10) / 10, Math.round(Math.min(100, 12 + m * 0.65 + rnd() * 4) * 10) / 10));
      rows.push(env.DB.prepare("INSERT INTO breaks (user_id, at, kind, outcome) VALUES (?, ?, 'micro', ?)").bind(user, begin + length * 60_000, rnd() < 0.82 ? "completed" : "snoozed"));
    }
  }
  rows.push(env.DB.prepare("UPDATE users SET demo = 1 WHERE id = ?").bind(user));
  await env.DB.batch(rows);
  await audit(env, user, "demo:seeded");
}
