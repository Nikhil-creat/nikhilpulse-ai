"use client";
import { EDGE } from "@/lib/api";
import NeuroCore from "@/components/NeuroCore";
import RulesForm from "@/components/RulesForm";
import DemoBanner from "@/components/DemoBanner";
import { useAnalytics } from "@/components/useAnalytics";
import { hms, useStore } from "@/lib/store";

export default function CommandCenter() {
  const timer = useStore((s) => s.timer);
  const data = useAnalytics();
  const today = data?.today;
  const rings = [
    { label: "Daily budget used", r: 90, value: today ? Math.min(1, today.minutes / today.budget_minutes) : 0, text: today ? `${today.minutes}/${today.budget_minutes} min` : "…", color: "var(--accent)" },
    { label: "Continuous session", r: 72, value: timer ? Math.min(1, timer.since_break / timer.work_seconds) : 0, text: hms(timer?.continuous ?? 0), color: "#8b7bff" },
    { label: "Break compliance", r: 54, value: (today?.compliance ?? 100) / 100, text: `${today?.compliance ?? 100}%`, color: "#2fd39a" },
  ];
  const stats = [["Health score today", today && (today.active ? today.score : "–")], ["Healthy days", data?.streak], ["Focus XP", data?.xp], ["Freeze shields", data?.shields]];
  return (
    <div className="space-y-4">
      {data && <DemoBanner demo={data.demo} empty={!data.calendar.some((d) => d.active)} />}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {stats.map(([k, v]) => <div key={String(k)} className="glass text-center"><div className="readout text-3xl text-accent">{v ?? "…"}</div><div className="label !mb-0 mt-1">{k}</div></div>)}
      </div>
      <div className="grid gap-4 lg:grid-cols-2">
        <section className="glass flex flex-col">
          <h2 className="font-semibold">Neural Core</h2>
          <NeuroCore />
          <p className="text-center text-xs text-slate-400">Motion intensifies as your strain index rises{timer?.away ? " · Away: timer auto-paused" : ""}{timer?.idle ? " · Idle or fullscreen media: paused" : ""}</p>
        </section>
        <section className="glass">
          <h2 className="font-semibold">Biometric Reactor</h2>
          <div className="flex flex-wrap items-center justify-center gap-6 pt-3">
            <svg viewBox="0 0 200 200" className="w-56 -rotate-90" role="img" aria-label={rings.map((r) => `${r.label}: ${r.text}`).join(", ")}>
              {rings.map((x) => <g key={x.label} fill="none" strokeWidth="12"><circle cx="100" cy="100" r={x.r} stroke="#ffffff14" />{x.value > 0 && <circle cx="100" cy="100" r={x.r} stroke={x.color} strokeLinecap="round" strokeDasharray={`${x.value * 2 * Math.PI * x.r} 9999`} />}</g>)}
            </svg>
            <ul className="min-w-56 flex-1 space-y-3 text-sm">{rings.map((r) => <li key={r.label} className="flex justify-between gap-3 border-b border-white/5 pb-2"><span><span style={{ color: r.color }}>● </span>{r.label}</span><span className="readout">{r.text}</span></li>)}</ul>
          </div>
        </section>
      </div>
      <div className="grid items-start gap-4 lg:grid-cols-2">
        <RulesForm />
        <section className="glass">
          <h2 className="mb-2 font-semibold">Live App & Cognitive Load Feed</h2>
          {data?.apps.length ? (
            <div className="max-h-[34rem] overflow-auto"><table className="w-full text-left text-sm">
              <thead className="text-slate-400"><tr><th>App</th><th>Window</th><th>Category</th><th className="text-right">Time</th></tr></thead>
              <tbody>{data.apps.map((a, i) => <tr key={i} className="border-t border-white/5"><td className="py-1 pr-2">{a.app}</td><td className="max-w-40 truncate pr-2">{a.title}</td><td className="pr-2 text-accent">{a.category}</td><td className="readout text-right">{hms(a.seconds)}</td></tr>)}</tbody>
            </table></div>
          ) : <p className="text-sm text-slate-400">{EDGE ? "App tracking needs the self-hosted version with the OS daemon." : "No activity yet. Run the OS daemon (footer link) to stream active windows."}</p>}
        </section>
      </div>
    </div>
  );
}
