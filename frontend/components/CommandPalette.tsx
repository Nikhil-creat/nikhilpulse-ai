"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { Mic } from "lucide-react";
import Modal from "./Modal";
import { useStore } from "@/lib/store";
import { listenOnce } from "@/lib/voice";

type Props = { onClose: () => void; onShield: () => void; onAudio: () => void; onSettings: () => void };

export default function CommandPalette({ onClose, onShield, onAudio, onSettings }: Props) {
  const router = useRouter();
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(0);
  const [listening, setListening] = useState(false);
  const { act, say } = useStore();
  const go = (path: string) => () => router.push(path);
  const commands: [string, string[], () => void][] = [
    ["Start focus sprint", ["start"], () => void act("start")],
    ["Pause sprint", ["pause", "stop"], () => void act("pause")],
    ["Take a break now", ["break", "rest"], () => void act("break_now")],
    ["Toggle blue-light shield", ["shield"], onShield],
    ["Toggle focus audio", ["audio", "music"], onAudio],
    ["Open API & profile", ["settings", "profile"], onSettings],
    ["Go to Command Center", ["home", "command"], go("/")],
    ["Go to Vision Lab", ["vision", "camera"], go("/vision")],
    ["Go to Eye Lab", ["exercise", "eye lab"], go("/eyelab")],
    ["Go to AI Coach", ["coach"], go("/coach")],
    ["Go to Insights", ["insight", "forecast"], go("/insights")],
    ["Go to Analytics", ["analytics", "report"], go("/analytics")],
    ["Go to Circadian & Rules", ["rules", "circadian"], go("/rules")],
    ["Go to Team Wellness", ["team"], go("/team")],
  ];
  const matches = commands.filter(([name]) => name.toLowerCase().includes(query.toLowerCase()));
  const run = (fn?: () => void) => { if (fn) { onClose(); fn(); } };

  const voice = () => {
    setListening(true);
    listenOnce((text) => {
      const hit = commands.find(([, words]) => words.some((w) => text.includes(w)));
      hit ? run(hit[2]) : say(`No command for "${text}"`);
    }, say, () => setListening(false));
  };

  return (
    <Modal title="Command palette" onClose={onClose}>
      <div className="flex gap-2">
        <input autoFocus aria-label="Search commands" className="field" placeholder="Type a command…" value={query}
          onChange={(e) => { setQuery(e.target.value); setActive(0); }}
          onKeyDown={(e) => {
            if (e.key === "ArrowDown") { e.preventDefault(); setActive((a) => Math.min(a + 1, matches.length - 1)); }
            else if (e.key === "ArrowUp") { e.preventDefault(); setActive((a) => Math.max(a - 1, 0)); }
            else if (e.key === "Enter") run(matches[active]?.[2]);
            else if (e.key === "Escape") onClose();
          }} />
        <button className={`btn ${listening ? "animate-pulse text-accent" : ""}`} aria-label="Voice command" onClick={voice}><Mic className="size-4" /></button>
      </div>
      <p className="mt-1 text-xs text-slate-500">Voice uses your browser&apos;s speech service, which may send audio to its vendor.</p>
      <ul className="mt-2">
        {matches.map(([name, , fn], i) => <li key={name}><button className={`w-full cursor-pointer rounded-lg px-3 py-2 text-left text-sm ${i === active ? "bg-accent/15 text-accent" : ""}`} onMouseEnter={() => setActive(i)} onClick={() => run(fn)}>{name}</button></li>)}
        {!matches.length && <li className="px-3 py-2 text-sm text-slate-400">No matching command</li>}
      </ul>
    </Modal>
  );
}
