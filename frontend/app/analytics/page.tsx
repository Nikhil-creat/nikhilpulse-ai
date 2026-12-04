"use client";
import { Bar, BarChart, CartesianGrid, Legend, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { useAnalytics } from "@/components/useAnalytics";
import { api } from "@/lib/api";
import { useStore } from "@/lib/store";

const tip = { contentStyle: { background: "#0a1020", border: "1px solid #ffffff22", fontSize: 12 } };

export default function AnalyticsPage() {
  const data = useAnalytics(30000);
  const say = useStore((s) => s.say);
  if (!data) return <div className="glass">Loading telemetry…</div>;
  const dl = (path: string, name: string) => api.download(path, name).catch((e) => say(e.message));
  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <div className="flex gap-2 lg:col-span-2">
        <button className="btn-primary" onClick={() => dl("/api/export/csv", "nikhilpulse_telemetry.csv")}>CSV Telemetry Dump</button>
        <button className="btn-primary" onClick={() => dl("/api/export/pdf", "nikhilpulse_report.pdf")}>PDF Wellness Report</button>
      </div>
      <section className="glass">
        <h2 className="mb-2 font-semibold">Hourly screen-on vs breaks (30 days)</h2>
        <p className="label">Screen minutes</p>
        <ResponsiveContainer width="100%" height={150}><BarChart data={data.hourly} syncId="h"><CartesianGrid stroke="#ffffff11" /><XAxis dataKey="hour" fontSize={11} /><YAxis fontSize={11} width={35} /><Tooltip {...tip} /><Bar dataKey="screen_minutes" name="Screen min" fill="#3987e5" /></BarChart></ResponsiveContainer>
        <p className="label mt-2">Breaks</p>
        <ResponsiveContainer width="100%" height={150}><BarChart data={data.hourly} syncId="h"><CartesianGrid stroke="#ffffff11" /><XAxis dataKey="hour" fontSize={11} /><YAxis fontSize={11} width={35} allowDecimals={false} /><Tooltip {...tip} /><Legend /><Bar stackId="b" dataKey="completed" name="Completed" fill="#199e70" /><Bar stackId="b" dataKey="snoozed" name="Snoozed" fill="#c98500" /></BarChart></ResponsiveContainer>
      </section>
      <section className="glass">
        <h2 className="mb-2 font-semibold">Blink rate & posture vs continuous hours</h2>
        {data.curve.length ? (["blink_bpm", "neck_deg"] as const).map((k) => (
          <div key={k}><p className="label">{k === "blink_bpm" ? "Blinks per minute" : "Neck tilt (degrees)"}</p>
            <ResponsiveContainer width="100%" height={150}><LineChart data={data.curve} syncId="c"><CartesianGrid stroke="#ffffff11" /><XAxis dataKey="hours" fontSize={11} unit="h" /><YAxis fontSize={11} width={35} /><Tooltip {...tip} /><Line dataKey={k} stroke={k === "blink_bpm" ? "#3987e5" : "#d95926"} strokeWidth={2} /></LineChart></ResponsiveContainer></div>
        )) : <p className="text-sm text-slate-400">Turn on the camera in Vision Lab to record this curve.</p>}
      </section>
      <section className="glass lg:col-span-2">
        <h2 className="mb-2 font-semibold">30-day fatigue heatmap</h2>
        <div className="grid grid-cols-6 gap-1 sm:grid-cols-10">
          {data.calendar.map((d) => <div key={d.date} title={d.active ? `${d.date}: strain ${d.strain}%, ${d.minutes} min, score ${d.score}` : `${d.date}: no data`} className="rounded-md border border-white/10 p-2 text-center text-xs" style={{ background: d.active ? `rgba(255,42,95,${0.1 + d.strain / 130})` : "transparent" }}><div>{d.date.slice(5)}</div><div className="readout">{d.active ? Math.round(d.strain) : "–"}</div></div>)}
        </div>
        <p className="mt-2 text-xs text-slate-400">Number = average strain %. Deeper red = more fatigue.</p>
      </section>
    </div>
  );
}
