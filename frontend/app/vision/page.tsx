"use client";
import { useEffect, useRef, useState } from "react";
import { camera, startCamera, stopCamera } from "@/lib/vision";
import { useStore } from "@/lib/store";

const EYES = [33, 160, 158, 133, 153, 144, 362, 385, 387, 263, 373, 380];

export default function VisionLab() {
  const { vision, cameraOn, online, send, say } = useStore();
  const canvas = useRef<HTMLCanvasElement>(null);
  const [loading, setLoading] = useState(false);
  const [sens, setSens] = useState(0.5);
  const [stats, setStats] = useState({ fps: 0, latency: 0, bytes: 0 });

  useEffect(() => {
    let frame = 0;
    const draw = () => {
      const c = canvas.current, v = camera.video, ctx = c?.getContext("2d");
      if (c && ctx) {
        ctx.clearRect(0, 0, c.width, c.height);
        if (v) {
          ctx.drawImage(v, 0, 0, c.width, c.height);
          const lm = camera.landmarks;
          if (lm) {
            const accent = getComputedStyle(document.documentElement).getPropertyValue("--accent");
            const dot = (i: number, r: number) => ctx.fillRect(lm[i].x * c.width - r / 2, lm[i].y * c.height - r / 2, r, r);
            ctx.fillStyle = accent; ctx.globalAlpha = 0.5;
            lm.forEach((_, i) => dot(i, 1.5));
            ctx.globalAlpha = 1; EYES.forEach((i) => dot(i, 4));
            ctx.strokeStyle = accent; ctx.lineWidth = 2; ctx.beginPath();
            [10, 1, 152].forEach((i, n) => (n ? ctx.lineTo : ctx.moveTo).call(ctx, lm[i].x * c.width, lm[i].y * c.height));
            ctx.moveTo(lm[33].x * c.width, lm[33].y * c.height); ctx.lineTo(lm[263].x * c.width, lm[263].y * c.height);
            ctx.stroke();
          }
        }
      }
      frame = requestAnimationFrame(draw);
    };
    draw();
    const id = setInterval(() => setStats({ fps: camera.fps, latency: camera.latency, bytes: camera.bytesSent }), 500);
    return () => { cancelAnimationFrame(frame); clearInterval(id); };
  }, []);

  const toggle = async () => {
    if (cameraOn) return stopCamera();
    setLoading(true);
    try { await startCamera(); } catch (e) { say(`Camera or model failed: ${(e as Error).message}`); }
    setLoading(false);
  };
  const v = vision;
  const card = (title: string, value: string, sub: string) => <div className="glass"><div className="label">{title}</div><div className="readout text-2xl text-accent">{value}</div><div className="text-xs text-slate-400">{sub}</div></div>;

  return (
    <div className="grid gap-4 lg:grid-cols-3">
      <section className="glass lg:col-span-2">
        <canvas ref={canvas} width={640} height={480} className="aspect-4/3 w-full -scale-x-100 rounded-xl bg-black/50" />
        <div className="mt-3 flex flex-wrap items-center gap-3">
          <button className="btn-primary" onClick={toggle} disabled={loading || (!cameraOn && !online)}>{loading ? "Loading model…" : cameraOn ? "Stop Camera" : "Start Camera"}</button>
          <button className="btn" disabled={!v?.face} onClick={() => send({ type: "calibrate" })}>Calibrate Neutral Posture Baseline</button>
          <label className="flex items-center gap-2 text-sm">Sensitivity<input type="range" min={0} max={1} step={0.05} value={sens} onChange={(e) => { setSens(+e.target.value); send({ type: "sensitivity", value: +e.target.value }); }} />{sens.toFixed(2)}</label>
          <span className="readout text-sm">{stats.fps} FPS · {stats.latency} ms · blink detector: {vision?.detector ?? "idle"}</span>
        </div>
        <p className="readout mt-3 rounded-lg border border-emerald-400/40 p-2 text-xs text-emerald-300">
          Video bytes sent: 0 KB · Numeric landmarks sent to your backend: {(stats.bytes / 1024).toFixed(1)} KB
        </p>
      </section>
      <div className="space-y-4">
        {card("Blink rate", v?.blink_bpm != null ? `${v.blink_bpm} BPM` : "—", v?.blink_avg_5m != null ? `5-min average ${v.blink_avg_5m}` : "Needs 20 s of face tracking")}
        {card("Posture angle", v?.neck_deg != null ? `${v.neck_deg}°` : "—", v?.distance_cm ? `~${v.distance_cm} cm · ${v.distance_cm < 45 ? "Too Close" : "Optimal"}` : "Distance estimate unavailable")}
        {card("Presence", !cameraOn ? "Camera off" : v?.present === false ? "Away" : "Focused at Desk", v?.present === false ? "Timer auto-paused" : "Pauses after 5 s away")}
        {v?.warnings?.map((w) => <div key={w} className="glass text-sm text-accent">⚠ {w}</div>)}
        {v?.advice && <div className="glass text-sm">{v.advice}</div>}
      </div>
    </div>
  );
}
