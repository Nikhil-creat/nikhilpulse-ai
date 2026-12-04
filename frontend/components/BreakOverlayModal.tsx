"use client";
import { useEffect, useState } from "react";
import { motion } from "framer-motion";
import { mmss, useStore } from "@/lib/store";

const SYMBOLS = ["▲", "●", "■", "◆"];
const PHASES = ["Inhale", "Hold", "Exhale"];

export default function BreakOverlayModal() {
  const { timer, act } = useStore();
  const [phase, setPhase] = useState(0);
  const [reason, setReason] = useState("");
  const [pattern, setPattern] = useState("");
  const on = !!timer?.on_break;
  const [voice, setVoice] = useState(false);
  useEffect(() => { try { setVoice(localStorage.getItem("np_voice_guide") === "1"); } catch {} }, []);
  useEffect(() => {
    if (!on || !voice || !("speechSynthesis" in window)) return;
    speechSynthesis.speak(new SpeechSynthesisUtterance("Break time. Look at something twenty feet away, blink slowly, and breathe."));
    return () => speechSynthesis.cancel();
  }, [on, voice]);
  useEffect(() => {
    if (!on) { setReason(""); setPattern(""); setPhase(0); return; }
    const id = setInterval(() => setPhase((p) => p + 1), 4000);
    return () => clearInterval(id);
  }, [on]);
  if (!timer || !on) return null;

  const done = timer.break_left === 0;
  const words = reason.trim().split(/\s+/).filter(Boolean).length;
  const strict = timer.tier >= 3;
  const finish = <button className="btn-primary" disabled={!done} onClick={() => act("complete_break")}>{done ? "Complete break" : mmss(timer.break_left)}</button>;

  if (!strict)
    return (
      <div className="glass fixed bottom-16 right-4 z-50 w-80 !bg-[#0a1020]" role="alert">
        <p className="mb-2 font-semibold text-accent">{timer.break_kind === "deep" ? "Recovery break" : "20-20-20 break"}</p>
        <p className="mb-3 text-sm">Look at something 20 feet away.</p>
        <div className="flex gap-2">{finish}<button className="btn" onClick={() => act("snooze")}>Snooze 5 min</button></div>
      </div>
    );

  const canSnooze = words >= 10 || pattern === timer.puzzle;
  return (
    <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} role="dialog" aria-modal="true" aria-label="Break lockout" className="fixed inset-0 z-50 flex flex-col items-center gap-5 overflow-y-auto bg-obsidian/90 p-6 backdrop-blur-2xl">
      <h2 className="text-2xl font-semibold text-accent">{timer.break_kind === "deep" ? "Deep recovery break" : "Rest your eyes"}</h2>
      <div className="readout text-6xl">{mmss(timer.break_left)}</div>
      <p className="text-slate-400">Follow the orb with your eyes, head still.</p>
      <div className="grid h-28 w-72 place-items-center"><div className="orb size-6 rounded-full bg-accent shadow-[0_0_30px_var(--accent)]" /></div>
      <motion.div animate={{ scale: phase % 3 === 2 ? 0.7 : 1.25 }} transition={{ duration: 4, ease: "linear" }} className="grid size-24 place-items-center rounded-full border border-accent text-sm">{PHASES[phase % 3]} 4s</motion.div>
      {finish}
      <label className="flex gap-2 text-sm text-slate-400"><input type="checkbox" checked={voice} onChange={(e) => { setVoice(e.target.checked); try { localStorage.setItem("np_voice_guide", e.target.checked ? "1" : "0"); } catch {} }} />Spoken guidance</label>
      <details className="glass w-full max-w-md">
        <summary className="cursor-pointer text-sm">I really must snooze{timer.snoozes > 0 && ` (${timer.snoozes} in a row)`}</summary>
        <label className="label mt-3" htmlFor="reason">Type 10+ words on why ({words}/10)</label>
        <textarea id="reason" className="field" rows={2} value={reason} onChange={(e) => setReason(e.target.value)} />
        <p className="my-2 text-sm">Or repeat this pattern: <span className="text-lg tracking-widest">{timer.puzzle}</span></p>
        <div className="flex items-center gap-2">
          {SYMBOLS.map((s) => <button key={s} className="btn" onClick={() => setPattern((p) => (p + s).slice(-5))}>{s}</button>)}
          <span className="readout">{pattern}</span>
        </div>
        <button className="btn mt-3" disabled={!canSnooze} onClick={() => act("snooze", { reason: reason.slice(0, 500), puzzle_answer: pattern })}>Snooze 5 minutes</button>
      </details>
    </motion.div>
  );
}
