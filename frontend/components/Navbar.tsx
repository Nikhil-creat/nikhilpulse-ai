"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Activity, BarChart3, Bot, Command, Dumbbell, Eye, Gauge, Headphones, MoonStar, Pause, Play, ScanFace, Settings, ShieldHalf, Timer as TimerIcon, Users } from "lucide-react";
import { hms, mmss, strainLabel, useStore } from "@/lib/store";

const TABS = [
  ["/", "Command Center", Gauge], ["/vision", "Vision Lab (CNN)", ScanFace], ["/eyelab", "Eye Lab", Dumbbell], ["/coach", "AI Coach (RAG)", Bot],
  ["/insights", "Insights", Activity], ["/analytics", "Analytics", BarChart3], ["/rules", "Circadian & Rules", MoonStar], ["/team", "Team Wellness", Users],
] as const;

type Props = { shield: boolean; audio: boolean; onShield: () => void; onAudio: () => void; onSettings: () => void; onPalette: () => void };

export default function Navbar({ shield, audio, onShield, onAudio, onSettings, onPalette }: Props) {
  const path = usePathname();
  const { timer, act, cameraOn, daemon, engine, online } = useStore();
  const progress = timer ? 1 - timer.next_break_in / timer.work_seconds : 0;
  const strain = timer?.strain ?? 0;
  const icon = (label: string, on: boolean, click: () => void, Icon: typeof Eye) => (
    <button className={`btn grid size-9 place-items-center !p-0 ${on ? "!border-accent text-accent" : ""}`} aria-label={label} title={label} onClick={click}><Icon className="size-4" /></button>
  );
  return (
    <header className="top-0 z-30 border-b border-white/10 bg-obsidian/85 backdrop-blur-xl md:sticky">
      <div className="mx-auto grid max-w-7xl items-center gap-3 px-4 py-2 xl:grid-cols-[minmax(0,1fr)_auto_auto]">
        <div className="flex min-w-0 items-center gap-3">
          <span className="relative grid size-10 shrink-0 place-items-center rounded-full border-2 border-accent shadow-[0_0_16px_var(--accent)]">
            <Eye className="size-4 text-accent" />
            {timer?.running && <span className="absolute inset-0 animate-ping rounded-full border border-accent/50" />}
          </span>
          <div className="min-w-0">
            <div className="font-semibold tracking-[0.2em]">NIKHIL<span className="text-accent">PULSE</span></div>
            <div className="truncate text-[11px] text-slate-400">
              Vision {cameraOn ? "Active" : "Off"} · Agents {engine.startsWith("Offline") ? "Offline rules" : engine.split(" •")[0]} · {daemon ? "Daemon linked" : "Web-only"}{!online && " · Reconnecting"}
            </div>
          </div>
        </div>
        <div className="grid grid-cols-3 items-center gap-4 rounded-2xl border border-white/10 bg-white/[0.04] px-4 py-1.5">
          <div><div className="label !mb-0 whitespace-nowrap">Screen-on</div><div className="readout text-lg">{hms(timer?.continuous ?? 0)}</div></div>
          <div className="flex items-center justify-center gap-2">
            <svg viewBox="0 0 36 36" className="size-9 shrink-0 -rotate-90" aria-hidden><circle cx="18" cy="18" r="15" fill="none" stroke="#ffffff22" strokeWidth="4" /><circle cx="18" cy="18" r="15" fill="none" stroke="var(--accent)" strokeWidth="4" strokeDasharray={`${progress * 94.2} 94.2`} /></svg>
            <div><div className="label !mb-0 whitespace-nowrap">Next break</div><div className="readout">{mmss(timer?.next_break_in ?? 0)}</div></div>
          </div>
          <div className="justify-self-end whitespace-nowrap rounded-full border border-accent px-3 py-1 text-xs text-accent">{strainLabel(strain)} {Math.round(strain)}%</div>
        </div>
        <div className="flex items-center gap-1.5 xl:justify-end">
          <button className="btn flex h-9 items-center gap-1 whitespace-nowrap" onClick={() => act(timer?.running ? "pause" : "start")}>{timer?.running ? <Pause className="size-4" /> : <Play className="size-4" />}{timer?.running ? "Pause" : "Start"}<span className="hidden sm:inline">Sprint</span></button>
          <button className="btn flex h-9 items-center gap-1 whitespace-nowrap" onClick={() => act("break_now")}><TimerIcon className="size-4" />20-20-20</button>
          {icon("Blue-light shield", shield, onShield, ShieldHalf)}
          {icon("Binaural focus audio", audio, onAudio, Headphones)}
          {icon("Command palette (Ctrl+K)", false, onPalette, Command)}
          {icon("API and profile", false, onSettings, Settings)}
        </div>
      </div>
      <nav aria-label="Main" className="mx-auto flex max-w-7xl gap-1 overflow-x-auto px-4 pb-2 text-sm">
        {TABS.map(([href, name, Icon]) => <Link key={href} href={href} aria-current={path === href ? "page" : undefined} className={`flex items-center gap-1.5 whitespace-nowrap rounded-md border px-3 py-1 ${path === href ? "border-accent/40 bg-accent/10 text-accent" : "border-transparent text-slate-400 hover:text-white"}`}><Icon className="size-3.5" />{name}</Link>)}
      </nav>
    </header>
  );
}
