"use client";
import { EDGE } from "@/lib/api";
import { useEffect, useState } from "react";
import { Award, Lock } from "lucide-react";
import DemoBanner from "@/components/DemoBanner";
import Advisor from "@/components/Advisor";
import { api } from "@/lib/api";

type Week = { active_days: number; minutes: number | null; compliance: number | null; strain: number | null; score: number | null };
type Insights = {
  demo: boolean; this_week: Week; last_week: Week;
  anomalies: { date: string; metric: string; value: number; typical: number }[];
  achievements: { id: string; title: string; goal: string; progress: number; target: number; earned: boolean }[];
  categories: { category: string; minutes: number }[];
  forecast: { model: string; predicted: number | null; current: number; horizon_minutes: number; pairs: number; needed: number; mae?: number; persistence_mae?: number; note: string };
};
type Audit = { at: string; action: string; detail: Record<string, unknown> };

export default function InsightsPage() {
  const [data, setData] = useState<Insights | null>(null);
  const [audit, setAudit] = useState<Audit[]>([]);
  const [error, setError] = useState("");
  useEffect(() => {
    Promise.all([api.get<Insights>("/api/insights"), api.get<Audit[]>("/api/audit")])
      .then(([i, a]) => { setData(i); setAudit(a); }).catch((e) => setError(e.message));
  }, []);
  if (error) return <div className="glass text-red-300">Could not load insights: {error}</div>;
  if (!data) return <div className="glass">Analysing telemetry…</div>;
  const f = data.forecast;
  const max = Math.max(1, ...data.categories.map((c) => c.minutes));
  const rows = [["Active days", "active_days"], ["Avg screen min", "minutes"], ["Compliance %", "compliance"], ["Strain %", "strain"], ["Health score", "score"]] as const;
  return (
    <div className="space-y-4">
      <DemoBanner demo={data.demo} empty={!data.this_week.active_days && !data.last_week.active_days} />
      <Advisor />
      <div className="grid gap-4 lg:grid-cols-2">
        <section className="glass">
          <h2 className="font-semibold">Strain forecast (+{f.horizon_minutes} min)</h2>
          <div className="my-3 flex items-end gap-6">
            <div><div className="label">Now</div><div className="readout text-3xl">{f.current}%</div></div>
            <div><div className="label">Predicted</div><div className="readout text-5xl text-accent">{f.predicted === null ? "—" : `${f.predicted}%`}</div></div>
          </div>
          <p className="text-sm">Model: <b>{f.model === "ridge" ? "ridge regression on your history" : "baseline rule"}</b></p>
          {f.mae !== undefined && <p className="readout text-xs text-slate-400">Holdout error {f.mae} vs {f.persistence_mae} for a no-change guess</p>}
          <p className="mt-1 text-xs text-slate-400">{f.note} ({f.pairs}/{f.needed} training pairs)</p>
        </section>
        <section className="glass">
          <h2 className="mb-2 font-semibold">This week vs last week</h2>
          <table className="w-full text-sm"><thead className="text-slate-400"><tr><th className="text-left">Metric</th><th className="text-right">This</th><th className="text-right">Last</th></tr></thead>
            <tbody>{rows.map(([label, k]) => <tr key={k} className="border-t border-white/5"><td className="py-1.5">{label}</td><td className="readout text-right text-accent">{data.this_week[k] ?? "–"}</td><td className="readout text-right">{data.last_week[k] ?? "–"}</td></tr>)}</tbody></table>
        </section>
      </div>
      <section className="glass">
        <h2 className="mb-3 font-semibold">Achievements</h2>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {data.achievements.map((a) => (
            <div key={a.id} className={`rounded-xl border p-3 ${a.earned ? "border-accent" : "border-white/10 opacity-70"}`}>
              <div className="flex items-center gap-2 font-medium">{a.earned ? <Award className="size-4 text-accent" /> : <Lock className="size-4" />}{a.title}</div>
              <p className="text-xs text-slate-400">{a.goal}</p>
              <div className="mt-2 h-1.5 overflow-hidden rounded bg-white/10"><div className="h-full bg-accent" style={{ width: `${(a.progress / a.target) * 100}%` }} /></div>
              <div className="readout mt-1 text-right text-xs">{a.progress}/{a.target}</div>
            </div>
          ))}
        </div>
      </section>
      <div className="grid gap-4 lg:grid-cols-3">
        <section className="glass">
          <h2 className="mb-2 font-semibold">Where the time went</h2>
          {data.categories.length ? data.categories.map((c) => <div key={c.category} className="mb-2 text-sm"><div className="flex justify-between"><span>{c.category}</span><span className="readout">{c.minutes} min</span></div><div className="h-1.5 rounded bg-white/10"><div className="h-full rounded bg-accent" style={{ width: `${(c.minutes / max) * 100}%` }} /></div></div>) : <p className="text-sm text-slate-400">{EDGE ? "Needs the self-hosted version with the OS daemon." : "Run the OS daemon to collect this."}</p>}
        </section>
        <section className="glass">
          <h2 className="mb-2 font-semibold">Unusual days</h2>
          {data.anomalies.length ? data.anomalies.map((a, i) => <p key={i} className="text-sm">{a.date}: {a.metric} {a.value} (typical {a.typical})</p>) : <p className="text-sm text-slate-400">Nothing unusual so far. Checks start after 7 active days.</p>}
        </section>
        <section className="glass max-h-72 overflow-auto">
          <h2 className="mb-2 font-semibold">Agent & audit timeline</h2>
          {audit.map((a, i) => <div key={i} className="border-l-2 border-accent/60 py-1 pl-2 text-xs"><b>{a.action}</b><div className="text-slate-400">{new Date(a.at.endsWith("Z") || a.at.includes("+") ? a.at : a.at + "Z").toLocaleString()}</div></div>)}
          {!audit.length && <p className="text-sm text-slate-400">No events yet.</p>}
        </section>
      </div>
    </div>
  );
}
