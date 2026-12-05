"use client";
import { useEffect, useState } from "react";
import Modal from "./Modal";
import { API, EDGE, api } from "@/lib/api";
import { useStore } from "@/lib/store";

type Chunk = { id: string; source: string; title: string; text: string };
const KEYS = [["S", "Start / pause sprint"], ["B", "Instant 20-20-20 break"], ["L", "Blue-light shield"], ["F", "Focus audio"], ["Ctrl+K", "Command palette"], ["?", "This cheat sheet"], ["Esc", "Close dialogs"]];

export default function Footer({ help, setHelp }: { help: boolean; setHelp: (v: boolean) => void }) {
  const { online, rtt, engine, health } = useStore();
  const [guide, setGuide] = useState<Chunk[] | null>(null);
  useEffect(() => {
    const close = (e: KeyboardEvent) => { if (e.key === "Escape") setGuide(null); };
    addEventListener("keydown", close);
    return () => removeEventListener("keydown", close);
  }, []);
  return (
    <footer className="mt-8 border-t border-white/10 bg-black/30 px-4 py-4 text-xs text-slate-400">
      <div className="readout mx-auto grid max-w-7xl gap-2 sm:grid-cols-2 lg:grid-cols-4">
        <span>API: {online ? `Online ${rtt ?? "…"} ms` : "Offline"}</span>
        <span>AI Engine: {engine}</span>
        <span>{EDGE ? `DB: ${health?.db ?? "?"} | Timers: Durable Objects | Search: ${health?.rag ?? "?"}` : `DB: ${health?.db ?? "?"} | Redis: ${health?.redis ?? "?"} | Celery: ${health?.celery ?? "?"}`}</span>
        <span>Privacy Shield: Local CNN Edge Inference • Zero Video Cloud Upload</span>
      </div>
      <div className="mx-auto mt-3 flex max-w-7xl flex-wrap gap-4 border-t border-white/5 pt-3">
        <button className="cursor-pointer hover:text-accent" onClick={() => setHelp(true)}>Keyboard Shortcuts (?)</button>
        {!EDGE && <a className="hover:text-accent" href={`${API}/docs`} target="_blank" rel="noreferrer">Swagger API Docs</a>}
        <button className="cursor-pointer hover:text-accent" onClick={() => api.get<Chunk[]>("/api/knowledge").then(setGuide).catch(() => useStore.getState().say("Backend unreachable"))}>Clinical Ergonomic Guidelines</button>
        {!EDGE && <a className="hover:text-accent" href="/nikhilpulse_daemon.py" download>OS Daemon Download</a>}
        <span>System Version v4.2.0{EDGE && " • Cloudflare edge"}</span>
      </div>
      {help && <Modal title="Keyboard shortcuts" onClose={() => setHelp(false)}>{KEYS.map(([k, d]) => <div key={k} className="flex justify-between border-b border-white/5 py-1 text-sm"><kbd className="readout text-accent">{k}</kbd><span>{d}</span></div>)}</Modal>}
      {guide && <Modal title="Ergonomic guidelines" onClose={() => setGuide(null)}>
        <p className="mb-3 text-xs">Paraphrased summaries bundled with the app. Verify against the original publishers; not medical advice.</p>
        {guide.map((c) => <div key={c.id} className="mb-3 text-sm text-slate-200"><b>{c.title}</b> <span className="text-accent">[{c.source}]</span><p>{c.text}</p></div>)}
      </Modal>}
    </footer>
  );
}
