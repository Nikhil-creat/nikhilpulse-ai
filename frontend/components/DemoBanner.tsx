"use client";
import { api } from "@/lib/api";
import { useStore } from "@/lib/store";

export default function DemoBanner({ demo, empty }: { demo: boolean; empty: boolean }) {
  const say = useStore((s) => s.say);
  if (demo) return <div className="rounded-xl border border-amber-400/60 bg-amber-400/10 px-4 py-2 text-sm text-amber-200">DEMO DATA: these numbers are generated samples, not your history. Use Settings → Purge All Telemetry to remove them.</div>;
  if (!empty) return null;
  return (
    <div className="glass flex flex-wrap items-center justify-between gap-2 text-sm">
      <span>No history yet. Load clearly labelled sample data to explore the charts.</span>
      <button className="btn" onClick={() => api.send("POST", "/api/demo/seed").then(() => location.reload()).catch((e) => say(e.message))}>Load demo data</button>
    </div>
  );
}
