// One Durable Object per user: serialises timer writes, owns the WebSockets and fires break alarms.
import type { Env, Rules } from "./types.ts";
import { getRules } from "./db.ts";
import { BadInput } from "./rules.ts";
import { advance, fresh, nextBreakIn, publicState, startBreak, ticking, type TimerState } from "./timer.ts";
import { VisionAnalyzer } from "./vision.ts";

type Action = { action: string; reason?: string; puzzle_answer?: string };

export class UserSession {
  private analyzer = new VisionAnalyzer();
  private lastSample = 0;
  private lastStrain = 0;

  constructor(private ctx: DurableObjectState, private env: Env) {}

  private async fetchUser() { return (await this.ctx.storage.get<string>("uid"))!; }

  private broadcast(channel: string, message: unknown) {
    for (const ws of this.ctx.getWebSockets(channel)) { try { ws.send(JSON.stringify(message)); } catch { /* closing */ } }
  }

  /** Advance the clock, persist, schedule the next alarm and report a due break. */
  private async sync(change?: (s: TimerState, rules: Rules) => void | Promise<void>) {
    const uid = await this.fetchUser();
    const rules = await getRules(this.env, uid);
    const state = { ...fresh(), ...(await this.ctx.storage.get<TimerState>("timer")) };
    // With a tab open, heartbeats arrive every few seconds; a backgrounded tab may be throttled to once a minute.
    const { event, added } = advance(state, rules, Date.now(), this.ctx.getWebSockets().length ? rules.work_minutes * 60 + state.extra + 120 : 120);
    if (state.session_id) state.pending += added;
    // Written at most about once a minute; pausing flushes the remainder.
    if (state.session_id && state.pending >= 60) {
      await this.env.DB.prepare("UPDATE sessions SET active_seconds = active_seconds + ? WHERE id = ?").bind(state.pending, state.session_id).run();
      state.pending = 0;
    }
    if (change) await change(state, rules);
    await this.ctx.storage.put("timer", state);
    if (ticking(state)) await this.ctx.storage.setAlarm(Date.now() + Math.max(1, nextBreakIn(state, rules)) * 1000);
    else await this.ctx.storage.deleteAlarm();
    const view = publicState(state, rules);
    if (event) this.broadcast("alerts", { type: event, timer: view });
    return view;
  }

  async alarm() {
    const view = await this.sync();
    this.broadcast("telemetry", { type: "timer", timer: view });
  }

  private act({ action, reason = "", puzzle_answer = "" }: Action) {
    return this.sync(async (s, rules) => {
      const uid = await this.fetchUser();
      const record = (outcome: string) => this.env.DB.prepare("INSERT INTO breaks (user_id, at, kind, outcome, reason) VALUES (?, ?, ?, ?, ?)").bind(uid, Date.now(), s.break_kind, outcome, reason.slice(0, 500)).run();
      if (action === "start") {
        if (!s.running) {
          const row = await this.env.DB.prepare("INSERT INTO sessions (user_id, mode, started_at) VALUES (?, ?, ?) RETURNING id").bind(uid, rules.session_mode, Date.now()).first<{ id: number }>();
          Object.assign(s, { running: true, session_id: row!.id });
        }
      } else if (action === "pause") {
        if (s.on_break) throw new BadInput("Finish or snooze the break first");
        if (s.session_id) await this.env.DB.prepare("UPDATE sessions SET ended_at = ?, active_seconds = active_seconds + ? WHERE id = ?").bind(Date.now(), s.pending, s.session_id).run();
        Object.assign(s, { running: false, session_id: null, pending: 0 });
      } else if (action === "break_now") {
        if (!s.on_break) startBreak(s, rules);
      } else if (action === "complete_break") {
        if (!s.on_break) throw new BadInput("No break in progress");
        if (s.break_left > 0) throw new BadInput(`${s.break_left} seconds of break remaining`);
        await record("completed");
        await this.env.DB.prepare("UPDATE users SET xp = xp + ? WHERE id = ?").bind(s.break_kind === "deep" ? 50 : 10, uid).run();
        Object.assign(s, { on_break: false, continuous: s.break_kind === "deep" ? 0 : s.continuous, since_break: 0, cycles: s.cycles + 1, snoozes: 0, extra: 0, extended: false, lockout: false });
      } else if (action === "snooze") {
        if (!s.on_break) throw new BadInput("No break in progress");
        if ((s.lockout ? 4 : rules.enforcement_tier) >= 3 && puzzle_answer !== s.puzzle && reason.trim().split(/\s+/).filter(Boolean).length < 10) throw new BadInput("Type at least 10 words or repeat the pattern");
        await record("snoozed");
        Object.assign(s, { on_break: false, snoozes: s.snoozes + 1, since_break: Math.max(0, rules.work_minutes * 60 + s.extra - 300) });
        if (s.snoozes >= 3 && s.strain >= 60) s.lockout = true;
      } else throw new BadInput("Unknown action");
    });
  }

  async fetch(request: Request): Promise<Response> {
    const url = new URL(request.url);
    await this.ctx.storage.put("uid", request.headers.get("x-user")!);
    if (url.pathname.startsWith("/ws/")) {
      const channel = url.pathname === "/ws/alerts" ? "alerts" : "telemetry";
      const { 0: client, 1: server } = new WebSocketPair();
      this.ctx.acceptWebSocket(server, [channel]);
      return new Response(null, { status: 101, webSocket: client, headers: { "Sec-WebSocket-Protocol": "bearer" } });
    }
    try {
      if (url.pathname === "/timer" && request.method === "GET") return Response.json(await this.sync());
      if (url.pathname === "/timer") {
        const body = (await request.json()) as Action;
        const view = await this.act(body);
        this.broadcast("telemetry", { type: "timer", timer: view });
        if (body.action === "break_now") this.broadcast("alerts", { type: "break_due", timer: view });
        return Response.json(view);
      }
      if (url.pathname === "/patch") {
        const changes = (await request.json()) as Partial<TimerState>;
        const view = await this.sync((s) => { Object.assign(s, changes); });
        this.broadcast("telemetry", { type: "timer", timer: view });
        return Response.json(view);
      }
      if (url.pathname === "/effect") { this.broadcast("alerts", await request.json()); return Response.json({ ok: true }); }
      if (url.pathname === "/reset") { await this.ctx.storage.delete("timer"); await this.ctx.storage.deleteAlarm(); return Response.json({ ok: true }); }
      return new Response("Not found", { status: 404 });
    } catch (e) {
      if (e instanceof BadInput) return Response.json({ detail: e.message }, { status: 409 });
      throw e;
    }
  }

  async webSocketMessage(ws: WebSocket, raw: string | ArrayBuffer) {
    const reply = (m: unknown) => ws.send(JSON.stringify(m));
    try {
      if (typeof raw !== "string" || raw.length > 4000) throw new BadInput("Malformed message");
      const msg = JSON.parse(raw);
      if (msg.type === "ping") {
        reply({ type: "pong", t: msg.t });
        reply({ type: "timer", timer: await this.sync(), daemon: false });
      } else if (msg.type === "calibrate") reply({ type: "calibrated", baseline: this.analyzer.calibrate() });
      else if (msg.type === "sensitivity") this.analyzer.sensitivity = Math.max(0, Math.min(1, Number(msg.value) || 0));
      else if (msg.type === "camera_off") {
        this.analyzer = new VisionAnalyzer();
        await this.sync((s) => { s.away = false; });
      } else if (msg.type === "vision") {
        const state = { ...fresh(), ...(await this.ctx.storage.get<TimerState>("timer")) };
        const now = Date.now();
        const result = this.analyzer.process(msg, now / 1000, state.continuous);
        const away = !result.present;
        if (away !== state.away || (result.face && now - this.lastStrain > 5000)) {
          this.lastStrain = now;
          const view = await this.sync((s) => { s.away = away; if (result.face) s.strain = result.strain; });
          this.broadcast("telemetry", { type: "timer", timer: view });
        }
        if (result.face && now - this.lastSample >= 30000) {
          this.lastSample = now;
          await this.env.DB.prepare("INSERT INTO samples (user_id, at, continuous_seconds, blink_bpm, neck_pitch, distance_cm, strain) VALUES (?, ?, ?, ?, ?, ?, ?)")
            .bind(await this.fetchUser(), now, state.continuous, result.blink_bpm, result.neck_deg, result.distance_cm, result.strain).run();
        }
        reply({ type: "vision_result", result });
      }
    } catch (e) {
      reply({ type: "error", message: e instanceof BadInput ? e.message : "Malformed message" });
    }
  }

  async webSocketClose(ws: WebSocket) {
    try { ws.close(); } catch { /* already closed */ }
    if (!this.ctx.getWebSockets("telemetry").some((o) => o !== ws)) await this.sync((s) => { s.away = false; });
  }
}
