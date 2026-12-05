"use client";
import { useEffect, useState } from "react";
import { EDGE } from "@/lib/api";
import { useStore } from "@/lib/store";
import type { Rules } from "@/lib/types";

const MODES = ["Deep Coding", "AI/Data Engineering", "Design & Video", "Academic Reading", "Gaming", "Custom"];
const TIERS = ["1. HUD Toast", "2. Audio Chime", "3. Blur Lockout", "4. Agentic + Friction"];
const DAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

export default function RulesForm() {
  const { rules, saveRules } = useStore();
  const [f, setF] = useState<Rules | null>(rules);
  const [dirty, setDirty] = useState(false);
  useEffect(() => { if (!dirty) setF(rules); }, [rules, dirty]);
  if (!f) return <div className="glass">Waiting for the backend…</div>;
  const set = <K extends keyof Rules>(k: K, v: Rules[K]) => { setDirty(true); setF({ ...f, [k]: v }); };

  const num = (k: "work_minutes" | "micro_break_seconds" | "deep_every_cycles" | "deep_break_minutes" | "daily_budget_minutes", label: string, min: number, max: number) => (
    <label><span className="label">{label}</span><input type="number" required className="field" min={min} max={max} value={f[k] || ""} onChange={(e) => set(k, Number(e.target.value))} /></label>
  );
  const check = (k: "browser_push" | "os_notification" | "pause_on_fullscreen", label: string) => (
    <label className="flex gap-2 text-sm"><input type="checkbox" checked={f[k]} onChange={(e) => set(k, e.target.checked)} />{label}</label>
  );
  const zones = typeof Intl.supportedValuesOf === "function" ? Intl.supportedValuesOf("timeZone") : [];

  return (
    <form className="glass grid gap-3 md:grid-cols-2" onSubmit={async (e) => { e.preventDefault(); await saveRules(f); setDirty(false); }}>
      <h2 className="font-semibold md:col-span-2">Smart Reminder & Focus Rules</h2>
      <label><span className="label">Session mode</span><select className="field" value={f.session_mode} onChange={(e) => set("session_mode", e.target.value)}>{MODES.map((m) => <option key={m}>{m}</option>)}</select></label>
      <div>
        <span className="label">Work interval (minutes)</span>
        <div className="flex items-center gap-2">
          <input aria-label="Work interval slider" type="range" min={10} max={120} className="flex-1 accent-(--accent)" value={f.work_minutes} onChange={(e) => set("work_minutes", Number(e.target.value))} />
          <input aria-label="Work interval minutes" type="number" required min={10} max={120} className="field !w-20" value={f.work_minutes || ""} onChange={(e) => set("work_minutes", Number(e.target.value))} />
        </div>
      </div>
      {num("micro_break_seconds", "Micro-break (seconds)", 15, 120)}
      {num("deep_break_minutes", "Deep recovery (minutes)", 5, 30)}
      {num("deep_every_cycles", "Deep break every N cycles", 1, 12)}
      {num("daily_budget_minutes", "Daily screen budget (minutes)", 30, 1200)}
      <fieldset className="md:col-span-2">
        <legend className="label">Enforcement tier</legend>
        <div className="grid grid-cols-2 gap-1 md:grid-cols-4">{TIERS.map((t, i) => <button type="button" key={t} aria-pressed={f.enforcement_tier === i + 1} className={`btn ${f.enforcement_tier === i + 1 ? "!bg-accent !text-black" : ""}`} onClick={() => set("enforcement_tier", i + 1)}>{t}</button>)}</div>
      </fieldset>
      <label><span className="label">Window start</span><input type="time" required className="field" value={f.window_start} onChange={(e) => set("window_start", e.target.value)} /></label>
      <label><span className="label">Window end</span><input type="time" required className="field" value={f.window_end} onChange={(e) => set("window_end", e.target.value)} /></label>
      <label><span className="label">Timezone</span><input className="field" required list="zones" value={f.timezone} onChange={(e) => set("timezone", e.target.value)} /><datalist id="zones">{zones.map((z) => <option key={z} value={z} />)}</datalist></label>
      <fieldset>
        <legend className="label">Active days</legend>
        <div className="flex flex-wrap gap-2 text-sm">{DAYS.map((d, i) => <label key={d} className="flex gap-1"><input type="checkbox" checked={f.active_days.includes(i)} onChange={(e) => set("active_days", e.target.checked ? [...f.active_days, i].sort() : f.active_days.filter((x) => x !== i))} />{d}</label>)}</div>
      </fieldset>
      <label><span className="label">Smart light webhook URL</span><input type="url" className="field" placeholder={EDGE ? "https://… (public address)" : "http://homeassistant.local:8123/api/webhook/…"} value={f.smart_light_webhook} onChange={(e) => set("smart_light_webhook", e.target.value)} /></label>
      <label><span className="label">Discord / Slack webhook</span><input type="url" className="field" placeholder="https://…" value={f.status_webhook} onChange={(e) => set("status_webhook", e.target.value)} /></label>
      <div className="space-y-1 md:col-span-2">
        {check("browser_push", "Browser notification")}
        {!EDGE && check("os_notification", "OS native notification (needs daemon)")}
        {!EDGE && check("pause_on_fullscreen", "Auto-pause on fullscreen media (needs daemon, Windows/Linux)")}
      </div>
      <button className="btn-primary md:col-span-2" disabled={!f.active_days.length}>Save & Activate Protocol</button>
    </form>
  );
}
