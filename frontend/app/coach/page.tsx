"use client";
import { useRef, useState } from "react";
import Markdown from "react-markdown";
import { api } from "@/lib/api";
import { useStore } from "@/lib/store";

type Trace = { agent: string; action: string; result: unknown };
type Cite = { id: string; source: string; title: string; text: string; score: number };
type Proposal = { effect: string; work_minutes: number; micro_break_seconds: number; rationale: string };
type Reply = { answer: string; engine: string; trace: Trace[]; citations: Cite[]; effects: Proposal[] };
const CHIPS = ["Audit Today's Screen Fatigue", "Optimize Schedule for Coding", "Prescribe 2-Min Desk Stretch", "Why does my left eye twitch after 2 hours?"];

export default function Coach() {
  const [log, setLog] = useState<{ me: boolean; text: string }[]>([]);
  const [last, setLast] = useState<Reply | null>(null);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [live, setLive] = useState<Trace[]>([]);
  const [proposal, setProposal] = useState<Proposal | null>(null);
  const end = useRef<HTMLDivElement>(null);

  const approve = async () => {
    const { rules, saveRules } = useStore.getState();
    if (rules && proposal) await saveRules({ ...rules, work_minutes: proposal.work_minutes, micro_break_seconds: proposal.micro_break_seconds });
    setProposal(null);
  };

  const ask = async (message: string) => {
    if (!message.trim() || busy) return;
    setBusy(true); setText("");
    setLog((l) => [...l, { me: true, text: message }]);
    try {
      let reply: Reply | null = null;
      let failure = "No reply from the coach";
      setLive([]); setLast(null);
      await api.stream("/api/coach/stream", { message }, (e) => {
        if (e.type === "step") setLive((s) => [...s, e.step as Trace]);
        else if (e.type === "final") reply = e as unknown as Reply;
        else failure = String(e.message);
      });
      if (!reply) throw new Error(failure);
      const r = reply as Reply;
      setLast(r);
      setProposal(r.effects.find((x) => x.effect === "proposal") ?? null);
      setLog((l) => [...l, { me: false, text: r.answer }]);
      void useStore.getState().refresh();
    } catch (e) {
      setLog((l) => [...l, { me: false, text: `Request failed: ${(e as Error).message}` }]);
    }
    setBusy(false);
    setTimeout(() => end.current?.scrollIntoView({ block: "nearest" }), 50);
  };

  return (
    <div className="grid gap-4 lg:grid-cols-3">
      <section className="glass flex h-[70vh] min-w-0 flex-col lg:col-span-2">
        <div className="mb-2 flex flex-wrap gap-2">{CHIPS.map((c) => <button key={c} className="btn" disabled={busy} onClick={() => ask(c)}>{c}</button>)}</div>
        <div className="flex-1 space-y-3 overflow-y-auto" aria-live="polite">
          {!log.length && <p className="text-sm text-slate-400">Ask about eye strain, schedules or posture. This is wellness guidance, not medical advice.</p>}
          {log.map((m, i) => <div key={i} className={`space-y-2 rounded-xl p-3 text-sm [&_ol]:list-decimal [&_ol]:pl-5 [&_ul]:list-disc [&_ul]:pl-5 ${m.me ? "ml-12 bg-accent/10" : "mr-12 border border-white/10"}`}><Markdown>{m.text}</Markdown></div>)}
          {busy && <p className="animate-pulse text-sm text-accent">Agents working…</p>}
          {proposal && (
            <div className="rounded-xl border border-accent p-3 text-sm">
              <p className="mb-2">Agent proposes <b>{proposal.work_minutes} min</b> work and <b>{proposal.micro_break_seconds} s</b> micro-breaks. {proposal.rationale}</p>
              <div className="flex gap-2"><button className="btn-primary" onClick={approve}>Approve & apply</button><button className="btn" onClick={() => setProposal(null)}>Dismiss</button></div>
            </div>
          )}
          <div ref={end} />
        </div>
        <form className="mt-2 flex gap-2" onSubmit={(e) => { e.preventDefault(); void ask(text); }}>
          <input aria-label="Message" className="field" maxLength={2000} value={text} onChange={(e) => setText(e.target.value)} placeholder="Build me an evening exam-prep schedule with eye breaks" />
          <button className="btn-primary" disabled={busy || !text.trim()}>Send</button>
        </form>
      </section>
      <section className="glass h-[70vh] overflow-y-auto text-sm">
        <h2 className="font-semibold">Agent & RAG Trace</h2>
        {last && <span className="my-2 inline-block rounded-full border border-accent px-2 text-xs text-accent">{last.engine}</span>}
        {(last?.trace ?? live).map((t, i) => <div key={i} className="mb-2 border-l-2 border-accent pl-2"><b>{t.agent}</b> · {t.action}<pre className="readout whitespace-pre-wrap text-[11px] text-slate-400">{JSON.stringify(t.result, null, 1)}</pre></div>)}
        {last?.citations.map((c) => <details key={c.id} className="mb-2 rounded-lg border border-white/10 p-2"><summary className="cursor-pointer">{c.title} <span className="text-accent">[{c.source}]</span> <span className="readout text-xs">{c.score}</span></summary><p className="mt-1">{c.text}</p></details>)}
        {!last && !live.length && <p className="text-slate-400">Tool calls and citations appear here.</p>}
      </section>
    </div>
  );
}
