"use client";
import { useEffect, useRef, useState } from "react";
import { useStore } from "@/lib/store";

const DRILLS = {
  pursuit: { name: "Smooth pursuit", seconds: 30, hint: "Keep your head still and follow the dot smoothly." },
  saccade: { name: "Saccade jumps", seconds: 30, hint: "Jump your eyes to the dot each time it moves." },
  focus: { name: "Near–far focus", seconds: 40, hint: "Alternate: thumb at arm's length, then something across the room." },
  blink: { name: "Blink trainer", seconds: 30, hint: "Close gently and fully each time the circle closes." },
} as const;
type Drill = keyof typeof DRILLS;
const CORNERS = [[10, 15], [90, 85], [90, 15], [10, 85], [50, 50]];

export default function EyeLab() {
  const [drill, setDrill] = useState<Drill>("pursuit");
  const [left, setLeft] = useState(0);
  const [elapsed, setElapsed] = useState(0);
  const start = useRef(0);
  const vision = useStore((s) => s.vision);
  const total = DRILLS[drill].seconds;

  useEffect(() => {
    if (!left) return;
    const id = setInterval(() => {
      const t = (performance.now() - start.current) / 1000;
      setElapsed(t);
      setLeft(Math.max(0, Math.ceil(total - t)));
    }, 50);
    return () => clearInterval(id);
  }, [left > 0, total]); // eslint-disable-line react-hooks/exhaustive-deps

  const begin = () => { start.current = performance.now(); setElapsed(0); setLeft(total); };
  let x = 50, y = 50, size = 24, label = "";
  if (left) {
    if (drill === "pursuit") { x = 50 + 40 * Math.sin(elapsed * 1.1); y = 50 + 32 * Math.sin(elapsed * 2.2); }
    if (drill === "saccade") [x, y] = CORNERS[Math.floor(elapsed / 1.2) % CORNERS.length];
    if (drill === "focus") { const far = Math.floor(elapsed / 5) % 2 === 1; size = far ? 12 : 90; label = far ? "Look FAR" : "Look NEAR"; }
    if (drill === "blink") { const closed = elapsed % 4 > 2.5; size = closed ? 14 : 100; label = closed ? "Close" : "Open"; }
  }

  return (
    <div className="grid gap-4 lg:grid-cols-[18rem_1fr]">
      <section className="glass space-y-2">
        <h2 className="font-semibold">Drills</h2>
        {(Object.keys(DRILLS) as Drill[]).map((k) => <button key={k} aria-pressed={drill === k} className={`btn w-full text-left ${drill === k ? "!border-accent text-accent" : ""}`} onClick={() => { setDrill(k); setLeft(0); }}>{DRILLS[k].name} <span className="readout float-right">{DRILLS[k].seconds}s</span></button>)}
        <p className="text-sm text-slate-400">{DRILLS[drill].hint}</p>
        <p className="text-xs text-slate-500">Comfort exercises, not treatment. Stop if anything hurts or you feel dizzy.</p>
      </section>
      <section className="glass">
        <div className="relative h-[55vh] overflow-hidden rounded-xl bg-black/50">
          <div className="absolute rounded-full bg-accent shadow-[0_0_30px_var(--accent)]" style={{ left: `${x}%`, top: `${y}%`, width: size, height: size, transform: "translate(-50%,-50%)", transition: drill === "focus" || drill === "blink" ? "width .6s, height .6s" : "none" }} />
          {label && <p className="absolute inset-x-0 bottom-6 text-center text-xl">{label}</p>}
        </div>
        <div className="mt-3 flex flex-wrap items-center gap-3">
          <button className="btn-primary" onClick={left ? () => setLeft(0) : begin}>{left ? "Stop" : "Start drill"}</button>
          <span className="readout">{left ? `${left}s left` : elapsed >= total ? "Done. Nice work." : "Ready"}</span>
          {drill === "blink" && <span className="text-sm text-slate-400">{vision?.face ? `Camera: ${vision.blinks_total ?? 0} blinks in the last minute` : "Turn on the camera in Vision Lab to count blinks"}</span>}
        </div>
      </section>
    </div>
  );
}
