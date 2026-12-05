import type { Env, Rules } from "./types.ts";
import { DEFAULT_RULES } from "./rules.ts";

export const SCHEMA = [
  "CREATE TABLE IF NOT EXISTS config (key TEXT PRIMARY KEY, value TEXT NOT NULL)",
  "CREATE TABLE IF NOT EXISTS users (id TEXT PRIMARY KEY, display_name TEXT NOT NULL, team_code TEXT NOT NULL DEFAULT '', xp INTEGER NOT NULL DEFAULT 0, shields INTEGER NOT NULL DEFAULT 1, demo INTEGER NOT NULL DEFAULT 0, created_at INTEGER NOT NULL, seen_at INTEGER NOT NULL)",
  "CREATE TABLE IF NOT EXISTS rules (user_id TEXT PRIMARY KEY, config TEXT NOT NULL)",
  "CREATE TABLE IF NOT EXISTS sessions (id INTEGER PRIMARY KEY AUTOINCREMENT, user_id TEXT NOT NULL, mode TEXT NOT NULL, started_at INTEGER NOT NULL, ended_at INTEGER, active_seconds INTEGER NOT NULL DEFAULT 0)",
  "CREATE TABLE IF NOT EXISTS breaks (id INTEGER PRIMARY KEY AUTOINCREMENT, user_id TEXT NOT NULL, at INTEGER NOT NULL, kind TEXT NOT NULL, outcome TEXT NOT NULL, reason TEXT NOT NULL DEFAULT '')",
  "CREATE TABLE IF NOT EXISTS samples (id INTEGER PRIMARY KEY AUTOINCREMENT, user_id TEXT NOT NULL, at INTEGER NOT NULL, continuous_seconds INTEGER NOT NULL, blink_bpm REAL, neck_pitch REAL, distance_cm REAL, strain REAL NOT NULL)",
  "CREATE TABLE IF NOT EXISTS audit (id INTEGER PRIMARY KEY AUTOINCREMENT, user_id TEXT NOT NULL, at INTEGER NOT NULL, action TEXT NOT NULL, detail TEXT NOT NULL)",
  "CREATE TABLE IF NOT EXISTS api_keys (user_id TEXT NOT NULL, provider TEXT NOT NULL, encrypted TEXT NOT NULL, model TEXT NOT NULL DEFAULT '', pinned INTEGER NOT NULL DEFAULT 0, PRIMARY KEY (user_id, provider))",
  "CREATE TABLE IF NOT EXISTS usage (key TEXT PRIMARY KEY, count INTEGER NOT NULL, day TEXT NOT NULL)",
  "CREATE INDEX IF NOT EXISTS ix_sessions ON sessions (user_id, started_at)",
  "CREATE INDEX IF NOT EXISTS ix_breaks ON breaks (user_id, at)",
  "CREATE INDEX IF NOT EXISTS ix_samples ON samples (user_id, at)",
  "CREATE INDEX IF NOT EXISTS ix_audit ON audit (user_id, id)",
];
export const DATA_TABLES = ["sessions", "breaks", "samples", "audit"] as const;

let ready: Promise<unknown> | null = null;
/** Idempotent, so a first deploy needs no separate migration step. */
export function ensureSchema(env: Env) {
  ready ??= env.DB.batch(SCHEMA.map((q) => env.DB.prepare(q))).catch((e) => { ready = null; throw e; });
  return ready;
}

export async function getRules(env: Env, user: string): Promise<Rules> {
  const row = await env.DB.prepare("SELECT config FROM rules WHERE user_id = ?").bind(user).first<{ config: string }>();
  return row ? { ...DEFAULT_RULES, ...JSON.parse(row.config) } : DEFAULT_RULES;
}

export const audit = (env: Env, user: string, action: string, detail: unknown = {}) =>
  env.DB.prepare("INSERT INTO audit (user_id, at, action, detail) VALUES (?, ?, ?, ?)").bind(user, Date.now(), action, JSON.stringify(detail)).run();

/** Fixed daily quota per key; protects the free Workers AI and D1 allowances on a public site. */
export async function underQuota(env: Env, key: string, limit: number): Promise<boolean> {
  const day = new Date().toISOString().slice(0, 10);
  const row = await env.DB.prepare(
    "INSERT INTO usage (key, count, day) VALUES (?1, 1, ?2) ON CONFLICT(key) DO UPDATE SET count = CASE WHEN day = ?2 THEN count + 1 ELSE 1 END, day = ?2 RETURNING count",
  ).bind(key, day).first<{ count: number }>();
  return (row?.count ?? 1) <= limit;
}
