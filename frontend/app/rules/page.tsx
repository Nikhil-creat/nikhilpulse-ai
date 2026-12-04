"use client";
import RulesForm from "@/components/RulesForm";
import { useStore } from "@/lib/store";

export default function RulesPage() {
  const { timer, rules } = useStore();
  return (
    <div className="grid gap-4 lg:grid-cols-3">
      <div className="lg:col-span-2"><RulesForm /></div>
      <section className="glass space-y-3 text-sm">
        <h2 className="font-semibold">Circadian state</h2>
        <div className="flex h-8 overflow-hidden rounded-lg" role="img" aria-label="Daylight cyan 06:00 to 18:00, amber otherwise">
          {Array.from({ length: 24 }, (_, h) => <div key={h} className="flex-1" style={{ background: h >= 6 && h < 18 ? "#00f0ff" : "#ff9e00", opacity: h === new Date().getHours() ? 1 : 0.35 }} />)}
        </div>
        <p>Agent warmth: <b className="text-accent">{timer?.warmth ?? "neutral"}</b></p>
        <p>Reminders are active {rules?.window_start}–{rules?.window_end} ({rules?.timezone}).</p>
        <p className="text-slate-400">Ask the AI Coach to &quot;shift to evening mode&quot; to warm the UI and call your smart-light webhook.</p>
      </section>
    </div>
  );
}
