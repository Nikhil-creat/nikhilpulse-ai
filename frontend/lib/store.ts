"use client";
import { create } from "zustand";
import { api, ApiError, EDGE, tokens, wsBase } from "./api";
import { dequeue, enqueue, queued } from "./queue";
import { chime } from "./audio";
import type { Rules, Timer, Vision } from "./types";

type Health = { db: string; redis: string; celery: string; rag: string };
type State = {
  timer: Timer | null; receivedAt: number; rules: Rules | null; vision: Vision | null; online: boolean; rtt: number | null;
  daemon: boolean; engine: string; health: Health | null; notice: string; needsLogin: boolean; cameraOn: boolean;
  say: (m: string) => void;
  connect: () => () => void;
  send: (msg: object) => number;
  act: (action: string, extra?: object) => Promise<void>;
  saveRules: (r: Rules) => Promise<void>;
  refresh: () => Promise<void>;
};

let telemetry: WebSocket | null = null;
let alerts: WebSocket | null = null;

const socket = (path: string) => {
  const t = tokens();
  return new WebSocket(wsBase() + path, t ? ["bearer", t.access_token] : undefined);
};

function notify(title: string, body: string) {
  if (typeof Notification !== "undefined" && Notification.permission === "granted") new Notification(title, { body });
}

export const useStore = create<State>((set, get) => ({
  timer: null, receivedAt: 0, rules: null, vision: null, online: false, rtt: null, daemon: false,
  engine: "Offline • rules", health: null, notice: "", needsLogin: false, cameraOn: false,

  say: (notice) => { set({ notice }); if (notice) setTimeout(() => get().notice === notice && set({ notice: "" }), 5000); },

  refresh: async () => {
    try {
      const [rules, timer, keys, health] = await Promise.all([
        api.get<Rules>("/api/rules"), api.get<Timer>("/api/timer"), api.get<{ engine: string }>("/api/keys"), api.get<Health>("/api/health"),
      ]);
      set({ rules, timer, receivedAt: Date.now(), engine: keys.engine, health, needsLogin: false });
      try { localStorage.setItem("np_cache", JSON.stringify({ rules, timer })); } catch {}
    } catch (e) {
      if (e instanceof ApiError && e.status === 401) set({ needsLogin: true });
    }
  },

  connect: () => {
    let alive = true;
    try {
      const c = JSON.parse(localStorage.getItem("np_cache") || "null");
      if (c) set({ rules: c.rules, timer: c.timer, receivedAt: Date.now() });
    } catch {}

    const flush = async () => {
      for (const item of await queued()) {
        try { await api.send(item.method, item.path, item.body); }
        catch (e) { if (!(e instanceof ApiError)) return; get().say(`Offline change rejected: ${e.message}`); }
        await dequeue(item.id!);
      }
    };

    const onSync = (e: MessageEvent) => { if (e.data === "flush") void flush().then(get().refresh); };
    navigator.serviceWorker?.addEventListener("message", onSync);

    const openTelemetry = () => {
      if (!alive) return;
      const ws = (telemetry = socket("/ws/telemetry"));
      ws.onopen = () => { set({ online: true }); get().send({ type: "ping", t: performance.now() }); void flush().then(get().refresh); };
      ws.onmessage = (ev) => {
        const m = JSON.parse(ev.data);
        if (m.type === "timer") set({ timer: m.timer, receivedAt: Date.now(), ...("daemon" in m ? { daemon: m.daemon } : {}) });
        else if (m.type === "pong") set({ rtt: Math.round(performance.now() - m.t) });
        else if (m.type === "vision_result") set({ vision: m.result });
        else if (m.type === "rules") set({ rules: m.rules });
        else if (m.type === "calibrated") get().say("Neutral posture baseline saved");
        else if (m.type === "error") get().say(m.message);
      };
      ws.onclose = () => { set({ online: false, rtt: null }); if (alive) setTimeout(openTelemetry, 3000); };
    };
    const openAlerts = () => {
      if (!alive) return;
      const ws = (alerts = socket("/ws/alerts"));
      ws.onmessage = (ev) => {
        const m = JSON.parse(ev.data);
        const r = get().rules;
        if (m.type === "break_due" || m.type === "reminder") {
          if (m.timer) set({ timer: m.timer, receivedAt: Date.now() });
          if ((m.timer?.tier ?? r?.enforcement_tier ?? 1) >= 2) chime();
          if (r?.browser_push) notify("NikhilPulse break", "Look 20 feet away and relax your eyes.");
        } else if (m.type === "agent_effect") {
          get().say(m.effect === "extend" ? `Agent extended this sprint by ${m.extend_minutes} min` : `Agent action: ${m.effect}`);
          void get().refresh();
        }
      };
      ws.onclose = () => { if (alive) setTimeout(openAlerts, 3000); };
    };

    void get().refresh().then(() => { if (!get().needsLogin) { openTelemetry(); openAlerts(); } });
    const ping = setInterval(() => get().send({ type: "ping", t: performance.now() }), EDGE ? 15000 : 5000);
    const slow = setInterval(() => void get().refresh(), 30000);
    // Offline fallback: keep counting locally so reminders still fire without the backend.
    const local = setInterval(() => {
      const { online, timer } = get();
      if (!timer) return;
      if (online) {
        // The Python backend pushes every second. The edge syncs less often, so count between syncs here.
        if (!EDGE) return;
        if (timer.on_break) {
          if (timer.break_left > 1) set({ timer: { ...timer, break_left: timer.break_left - 1 }, receivedAt: Date.now() });
          else if (timer.break_left === 1) get().send({ type: "ping", t: performance.now() }); // the server decides when a break is over
        } else if (timer.running && !timer.away && !timer.idle) {
          set({ timer: { ...timer, continuous: timer.continuous + 1, next_break_in: Math.max(0, timer.next_break_in - 1) }, receivedAt: Date.now() });
        }
        return;
      }
      if (timer.on_break) set({ timer: { ...timer, break_left: Math.max(0, timer.break_left - 1) }, receivedAt: Date.now() });
      else if (timer.running) {
        const left = Math.max(0, timer.next_break_in - 1);
        const due = left === 0;
        set({ timer: { ...timer, continuous: timer.continuous + 1, next_break_in: left, on_break: due, break_left: due ? get().rules?.micro_break_seconds ?? 20 : 0 }, receivedAt: Date.now() });
        if (due) { chime(); notify("NikhilPulse break", "Backend offline, local reminder."); }
      }
    }, 1000);

    return () => { alive = false; navigator.serviceWorker?.removeEventListener("message", onSync); clearInterval(ping); clearInterval(slow); clearInterval(local); telemetry?.close(); alerts?.close(); };
  },

  send: (msg) => {
    if (telemetry?.readyState !== WebSocket.OPEN) return 0;
    const data = JSON.stringify(msg);
    telemetry.send(data);
    return data.length;
  },

  act: async (action, extra = {}) => {
    if (typeof Notification !== "undefined" && Notification.permission === "default") void Notification.requestPermission();
    const body = { action, ...extra };
    try {
      set({ timer: await api.send<Timer>("POST", "/api/timer", body), receivedAt: Date.now() });
    } catch (e) {
      if (e instanceof ApiError) return get().say(e.message);
      await enqueue({ method: "POST", path: "/api/timer", body });
      const t = get().timer;
      if (t) set({ timer: { ...t, running: action === "start" ? true : action === "pause" ? false : t.running, on_break: action === "break_now" ? true : action === "start" || action === "pause" ? t.on_break : false, break_left: action === "break_now" ? 20 : 0 } });
      get().say("Offline: action queued");
    }
  },

  saveRules: async (r) => {
    try {
      set({ rules: await api.send<Rules>("PUT", "/api/rules", r) });
      get().say("Protocol saved and synced");
    } catch (e) {
      if (e instanceof ApiError) return get().say(e.message);
      await enqueue({ method: "PUT", path: "/api/rules", body: r });
      set({ rules: r });
      get().say("Offline: protocol queued");
    }
  },
}));

export const hms = (s: number) => [Math.floor(s / 3600), Math.floor(s / 60) % 60, s % 60].map((v) => String(v).padStart(2, "0")).join(":");
export const mmss = (s: number) => `${String(Math.floor(s / 60)).padStart(2, "0")}:${String(s % 60).padStart(2, "0")}`;
export const strainLabel = (v: number) => (v >= 80 ? "Critical" : v >= 50 ? "Elevated" : "Optimal");
