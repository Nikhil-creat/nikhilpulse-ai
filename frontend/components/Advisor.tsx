"use client";
import { useEffect, useState } from "react";
import Markdown from "react-markdown";
import { api } from "@/lib/api";
import { useStore } from "@/lib/store";

type Advice = { ready: boolean; samples: number; needed?: number; work_minutes?: number; reason?: string };

export default function Advisor() {
  const [advice, setAdvice] = useState<Advice | null>(null);
  const [brief, setBrief] = useState<{ briefing: string; engine: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const { rules, saveRules, say } = useStore();
  useEffect(() => { void api.get<Advice>("/api/advisor").then(setAdvice).catch((e) => say(e.message)); }, [say]);

  const write = async () => {
    setBusy(true);
    try { setBrief(await api.send("POST", "/api/briefing")); } catch (e) { say((e as Error).message); }
    setBusy(false);
  };

  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <section className="glass">
        <h2 className="mb-2 font-semibold">AI daily briefing</h2>
        {brief ? <div className="text-sm [&_ul]:list-disc [&_ul]:pl-5"><Markdown>{brief.briefing}</Markdown><p className="label mt-2">{brief.engine}</p></div> : <p className="text-sm text-slate-400">A short summary of your own numbers. With an API key, those summary figures are sent to the model provider.</p>}
        <button className="btn-primary mt-3" disabled={busy} onClick={write}>{busy ? "Writing…" : "Generate briefing"}</button>
      </section>
      <section className="glass">
        <h2 className="mb-2 font-semibold">Adaptive break interval</h2>
        {!advice ? <p className="text-sm">Analysing…</p> : !advice.ready ? <p className="text-sm text-slate-400">Needs {advice.needed} camera samples; you have {advice.samples}.</p> : (
          <>
            <div className="readout text-4xl text-accent">{advice.work_minutes} min</div>
            <p className="my-2 text-sm">{advice.reason}</p>
            <button className="btn" disabled={!rules || rules.work_minutes === advice.work_minutes} onClick={() => rules && saveRules({ ...rules, work_minutes: advice.work_minutes! })}>{rules?.work_minutes === advice.work_minutes ? "Already in use" : "Approve & apply"}</button>
          </>
        )}
      </section>
    </div>
  );
}
