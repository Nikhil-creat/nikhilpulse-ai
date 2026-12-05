import type { Env } from "./types.ts";
import { adaptive, collect, forecast, insights, offlineBriefing, samplesFor } from "./analytics.ts";
import { encrypt, sign, verify } from "./auth.ts";
import { CHUNKS, chooseModel, complete, discover, retrieve, runAgent, sanitize, userKeys, type Effect, type Obs, type Provider } from "./coach.ts";
import { DATA_TABLES, audit, ensureSchema, getRules, underQuota } from "./db.ts";
import { seed } from "./demo.ts";
import { csv, pdf } from "./export.ts";
import { BadInput, validateRules } from "./rules.ts";
export { UserSession } from "./user.ts";

const json = (body: unknown, status = 200) => Response.json(body, { status, headers: { "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" } });
const fail = (status: number, detail: string) => json({ detail }, status);
const file = (body: BodyInit, type: string, name: string) => new Response(body, { headers: { "Content-Type": type, "Content-Disposition": `attachment; filename=${name}`, "Cache-Control": "no-store" } });

function object(env: Env, user: string, path: string, init: RequestInit = {}) {
  const headers = new Headers(init.headers);
  headers.set("x-user", user);
  return env.USER.get(env.USER.idFromName(user)).fetch(`https://do${path}`, { ...init, headers });
}
const post = (body: unknown): RequestInit => ({ method: "POST", body: JSON.stringify(body) });
const timerState = async (env: Env, user: string) => (await object(env, user, "/timer")).json<Record<string, number & boolean>>();

async function applyEffects(env: Env, user: string, effects: Effect[]) {
  const rules = await getRules(env, user);
  for (const e of effects) {
    if (e.effect === "extend") await object(env, user, "/patch", post({ extra: (e.extend_minutes as number) * 60, extended: true }));
    else if (e.effect === "circadian") {
      await object(env, user, "/patch", post({ warmth: e.warmth }));
      if (rules.smart_light_webhook) await fetch(rules.smart_light_webhook, { ...post({ event: "circadian_shift", warmth: e.warmth }), redirect: "manual", signal: AbortSignal.timeout(5000) }).catch(() => {});
    } else if (e.effect === "lockout") await object(env, user, "/patch", post({ lockout: true }));
    await audit(env, user, `agent:${e.effect}`, e);
    await object(env, user, "/effect", post({ type: "agent_effect", ...e }));
  }
}

async function coach(env: Env, user: string, raw: unknown, step: (s: unknown) => void) {
  if (typeof raw !== "string" || !raw.trim() || raw.length > 2000) throw new BadInput("message: 1-2000 characters");
  const message = sanitize(raw);
  const [chunks, state, data, keys] = await Promise.all([retrieve(env, message), timerState(env, user), collect(env, user), userKeys(env, user)]);
  const obs: Obs = {
    today_minutes: data.today.minutes, compliance: data.today.compliance, strain: Number(state.strain), snoozes: Number(state.snoozes),
    continuous_minutes: Math.floor(Number(state.continuous) / 60), extended: Boolean(state.extended), streak: data.streak,
    flow_state: Boolean(state.running) && Number(state.continuous) >= 900 && Number(state.strain) < 60,
  };
  const trace: unknown[] = [];
  const result = await runAgent(env, message, obs, chunks, keys, (s) => { trace.push(s); step(s); });
  await applyEffects(env, user, result.effects);
  return { ...result, trace, citations: chunks };
}

async function handle(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
  const url = new URL(request.url), path = url.pathname, method = request.method;
  await ensureSchema(env);
  // Browsers always send Origin on cross-site requests and WebSockets; only this site may use the API.
  const origin = request.headers.get("origin");
  if (origin && new URL(origin).host !== url.host) return fail(403, "Cross-origin requests are not allowed");

  if (path === "/api/health") {
    await env.DB.prepare("SELECT 1").first();
    return json({ api: "healthy", db: "healthy (D1)", redis: "not used", celery: "Durable Object alarms", rag: env.AI ? "bm25+workers-ai" : "bm25", edge: true });
  }
  if (path === "/api/session" && method === "POST") {
    const ip = request.headers.get("cf-connecting-ip") ?? "local";
    if (!(await underQuota(env, `session:${ip}`, 20))) return fail(429, "Too many new sessions from this network today");
    const id = crypto.randomUUID(), now = Date.now();
    await env.DB.prepare("INSERT INTO users (id, display_name, created_at, seen_at) VALUES (?, ?, ?, ?)").bind(id, `Guest ${id.slice(0, 4)}`, now, now).run();
    return json({ access_token: await sign(env, id), refresh_token: "" }, 201);
  }

  const offered = request.headers.get("sec-websocket-protocol") ?? "";
  const bearer = request.headers.get("authorization")?.replace(/^Bearer /i, "") ?? (offered.startsWith("bearer,") ? offered.split(",")[1].trim() : null);
  const user = await verify(env, bearer);
  const me = user && (await env.DB.prepare("SELECT display_name, team_code FROM users WHERE id = ?").bind(user).first<{ display_name: string; team_code: string }>());
  if (!user || !me) return fail(401, "Session expired");

  if (path === "/ws/telemetry" || path === "/ws/alerts") {
    if (request.headers.get("upgrade") !== "websocket") return fail(426, "WebSocket expected");
    return object(env, user, path, { headers: request.headers });
  }

  const length = Number(request.headers.get("content-length") ?? 0);
  if (length > 20_000) return fail(413, "Request too large");
  const body = async <T = Record<string, unknown>>() => {
    try { const v = await request.json(); if (!v || typeof v !== "object") throw 0; return v as T; } catch { throw new BadInput("Invalid JSON body"); }
  };
  const route = `${method} ${path}`;

  switch (route) {
    case "GET /api/auth/me": return json({ id: user, email: "", display_name: me.display_name, share_with_team: Boolean(me.team_code), team_code: me.team_code });
    case "GET /api/rules": return json(await getRules(env, user));
    case "PUT /api/rules": {
      const rules = validateRules(await body());
      await env.DB.prepare("INSERT INTO rules (user_id, config) VALUES (?1, ?2) ON CONFLICT(user_id) DO UPDATE SET config = ?2").bind(user, JSON.stringify(rules)).run();
      await audit(env, user, "rules:saved", { mode: rules.session_mode });
      ctx.waitUntil(object(env, user, "/patch", post({})));
      return json(rules);
    }
    case "GET /api/timer": return object(env, user, "/timer");
    case "POST /api/timer": return object(env, user, "/timer", post(await body()));
    case "GET /api/analytics": return json(await collect(env, user));
    case "GET /api/insights": {
      const data = await collect(env, user), state = await timerState(env, user);
      return json({ ...(await insights(env, user, data)), demo: data.demo, forecast: forecast(await samplesFor(env, user, 1500), Number(state.strain)) });
    }
    case "GET /api/audit": {
      const rows = (await env.DB.prepare("SELECT at, action, detail FROM audit WHERE user_id = ? ORDER BY id DESC LIMIT 30").bind(user).all<{ at: number; action: string; detail: string }>()).results;
      return json(rows.map((r) => ({ at: new Date(r.at).toISOString(), action: r.action, detail: JSON.parse(r.detail) })));
    }
    case "GET /api/advisor": return json(adaptive(await samplesFor(env, user), (await getRules(env, user)).work_minutes));
    case "POST /api/briefing": {
      if (!(await underQuota(env, `ai:${user}`, 25)) ) return fail(429, "Daily AI limit reached for this account");
      const data = await collect(env, user), extra = await insights(env, user, data);
      const facts = { today: data.today, streak_days: data.streak, this_week: extra.this_week, last_week: extra.last_week, demo_data: data.demo };
      const written = (await underQuota(env, "ai:global", 300)) ? await complete(env, await userKeys(env, user), [
        { role: "system", content: "Write a daily screen-wellness briefing as at most 4 markdown bullets. Use only the numbers in the JSON. No medical diagnosis. If demo_data is true, say the figures are sample data." },
        { role: "user", content: JSON.stringify(facts) }]) : null;
      return json({ briefing: written?.text ?? offlineBriefing(data, extra), engine: written?.engine ?? "Offline • rules" });
    }
    case "POST /api/coach/stream":
    case "POST /api/coach/chat": {
      const input = await body<{ message: unknown }>();
      if (!(await underQuota(env, `ai:${user}`, 25)) || !(await underQuota(env, "ai:global", 300))) return fail(429, "Daily AI limit reached; try again tomorrow");
      if (path.endsWith("chat")) return json(await coach(env, user, input.message, () => {}));
      const stream = new TransformStream<Uint8Array, Uint8Array>();
      const writer = stream.writable.getWriter();
      const send = (o: unknown) => writer.write(new TextEncoder().encode(JSON.stringify(o) + "\n")).catch(() => {});
      ctx.waitUntil((async () => {
        try { send({ type: "final", ...(await coach(env, user, input.message, (s) => send({ type: "step", step: s }))) }); }
        catch (e) { console.error(e); send({ type: "error", message: e instanceof BadInput ? e.message : "The coach could not complete this request" }); }
        await writer.close().catch(() => {});
      })());
      return new Response(stream.readable, { headers: { "Content-Type": "application/x-ndjson", "Cache-Control": "no-store" } });
    }
    case "GET /api/knowledge": return json(CHUNKS);
    case "GET /api/keys": {
      const keys = await userKeys(env, user);
      const stored = Object.fromEntries(Object.entries(keys).map(([p, k]) => [p, { saved: true, model: k.model, pinned: k.pinned }]));
      const first = (Object.keys(keys) as Provider[]).sort((a, b) => Number(keys[b]!.pinned) - Number(keys[a]!.pinned))[0];
      return json({ stored, configured: Object.keys(keys), engine: first ? `${first === "groq" ? "Groq" : "Gemini"} • ${keys[first]!.model || "auto"}` : env.AI ? "Workers AI • llama-3.3" : "Offline • rules" });
    }
    case "POST /api/keys/test":
    case "PUT /api/keys": {
      const input = await body<{ provider: Provider; api_key?: string; model?: string; pinned?: boolean }>();
      if (input.provider !== "groq" && input.provider !== "gemini") throw new BadInput("Unknown provider");
      const given = String(input.api_key ?? "").slice(0, 200);
      const existing = (await userKeys(env, user))[input.provider];
      const key = given || existing?.key;
      if (!key) throw new BadInput("Enter an API key first");
      if (method === "POST") {
        if (!(await underQuota(env, `keytest:${user}`, 20))) return fail(429, "Too many key tests today");
        try { const models = await discover(input.provider, key); return json({ models, recommended: chooseModel(input.provider, models) }); }
        catch (e) { return fail(502, `${input.provider} rejected the request (${(e as Error).message})`); }
      }
      await env.DB.prepare("INSERT INTO api_keys (user_id, provider, encrypted, model, pinned) VALUES (?1, ?2, ?3, ?4, ?5) ON CONFLICT(user_id, provider) DO UPDATE SET encrypted = ?3, model = ?4, pinned = ?5")
        .bind(user, input.provider, await encrypt(env, key), String(input.model ?? "").slice(0, 100), input.pinned ? 1 : 0).run();
      return json({ saved: true });
    }
    case "DELETE /api/keys/groq":
    case "DELETE /api/keys/gemini":
      await env.DB.prepare("DELETE FROM api_keys WHERE user_id = ? AND provider = ?").bind(user, path.split("/").at(-1)).run();
      return json({ deleted: true });
    case "GET /api/export/csv": return file(csv(await samplesFor(env, user, 10000)), "text/csv", "nikhilpulse_telemetry.csv");
    case "GET /api/export/pdf": return file(pdf(me.display_name, await collect(env, user)) as BodyInit, "application/pdf", "nikhilpulse_report.pdf");
    case "GET /api/export/json": {
      const dump: Record<string, unknown> = { user: me, rules: await getRules(env, user) };
      for (const t of DATA_TABLES) dump[t] = (await env.DB.prepare(`SELECT * FROM ${t} WHERE user_id = ? LIMIT 10000`).bind(user).all()).results;
      return file(JSON.stringify(dump, null, 2), "application/json", "nikhilpulse_data.json");
    }
    case "DELETE /api/data":
      await env.DB.batch([...DATA_TABLES.map((t) => env.DB.prepare(`DELETE FROM ${t} WHERE user_id = ?`).bind(user)), env.DB.prepare("UPDATE users SET xp = 0, demo = 0 WHERE id = ?").bind(user)]);
      await object(env, user, "/reset", post({}));
      return json({ purged: true });
    case "POST /api/demo/seed":
      if (!(await underQuota(env, "demo:global", 60))) return fail(429, "Demo limit reached for today");
      await seed(env, user);
      return json({ seeded: true });
    case "PUT /api/team/profile": {
      const input = await body<{ display_name?: string; share_with_team?: boolean; team_code?: string }>();
      const name = String(input.display_name ?? "").replace(/[^\p{L}\p{N} ._-]/gu, "").trim().slice(0, 40);
      const code = input.share_with_team ? String(input.team_code ?? "").trim().toLowerCase() : "";
      if (!name) throw new BadInput("display_name: required");
      if (input.share_with_team && !/^[a-z0-9-]{6,32}$/.test(code)) throw new BadInput("Team code: 6-32 letters, digits or hyphens");
      await env.DB.prepare("UPDATE users SET display_name = ?, team_code = ? WHERE id = ?").bind(name, code, user).run();
      return json({ display_name: name, share_with_team: Boolean(code) });
    }
    case "GET /api/team": {
      if (!me.team_code) return json({ members: [] });
      const members = (await env.DB.prepare("SELECT id, display_name, xp FROM users WHERE team_code = ? LIMIT 8").bind(me.team_code).all<{ id: string; display_name: string; xp: number }>()).results;
      const board = await Promise.all(members.map(async (m) => {
        const d = await collect(env, m.id, 7), active = d.calendar.filter((x) => x.active);
        return { name: m.display_name, streak: d.streak, xp: m.xp, you: m.id === user, score: active.length ? Math.round(active.reduce((s, x) => s + x.score, 0) / active.length) : null };
      }));
      return json({ members: board.sort((a, b) => (b.score ?? 0) - (a.score ?? 0) || b.xp - a.xp) });
    }
    default: return fail(404, "Not found");
  }
}

export default {
  async fetch(request, env, ctx): Promise<Response> {
    const path = new URL(request.url).pathname;
    if (!path.startsWith("/api/") && !path.startsWith("/ws/")) return env.ASSETS.fetch(request);
    try {
      return await handle(request, env, ctx);
    } catch (e) {
      if (e instanceof BadInput) return fail(422, e.message);
      console.error(e);
      return fail(500, "Internal error");
    }
  },
  /** Cron Trigger: retention and abandoned guest cleanup. */
  async scheduled(_event, env): Promise<void> {
    await ensureSchema(env);
    const old = Date.now() - 90 * 86400_000, idle = Date.now() - 30 * 86400_000;
    await env.DB.batch([
      env.DB.prepare("DELETE FROM samples WHERE at < ?").bind(old),
      env.DB.prepare("DELETE FROM breaks WHERE at < ?").bind(old),
      env.DB.prepare("DELETE FROM sessions WHERE started_at < ?").bind(old),
      env.DB.prepare("DELETE FROM usage WHERE day < date('now', '-2 day')"),
      env.DB.prepare("DELETE FROM users WHERE created_at < ? AND NOT EXISTS (SELECT 1 FROM sessions s WHERE s.user_id = users.id AND s.started_at >= ?) AND NOT EXISTS (SELECT 1 FROM rules r WHERE r.user_id = users.id)").bind(idle, idle),
      ...["rules", "api_keys", "audit"].map((t) => env.DB.prepare(`DELETE FROM ${t} WHERE user_id NOT IN (SELECT id FROM users)`)),
    ]);
  },
} satisfies ExportedHandler<Env>;
