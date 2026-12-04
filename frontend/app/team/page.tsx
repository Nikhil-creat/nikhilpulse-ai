"use client";
import { useCallback, useEffect, useState } from "react";
import { api } from "@/lib/api";
import { useStore } from "@/lib/store";

type Member = { name: string; streak: number; xp: number; score: number | null; you: boolean };

export default function Team() {
  const [members, setMembers] = useState<Member[]>([]);
  const [name, setName] = useState("");
  const [share, setShare] = useState(false);
  const say = useStore((s) => s.say);
  const load = useCallback(() => void api.get<{ members: Member[] }>("/api/team").then((r) => setMembers(r.members)).catch(() => {}), []);
  useEffect(() => {
    load();
    void api.get<{ display_name: string; share_with_team: boolean }>("/api/auth/me").then((m) => { setName(m.display_name); setShare(m.share_with_team); }).catch(() => {});
  }, [load]);
  return (
    <div className="grid gap-4 lg:grid-cols-3">
      <form className="glass space-y-3" onSubmit={async (e) => { e.preventDefault(); try { await api.send("PUT", "/api/team/profile", { display_name: name, share_with_team: share }); say("Sharing preference saved"); load(); } catch (err) { say((err as Error).message); } }}>
        <h2 className="font-semibold">Your sharing</h2>
        <input aria-label="Display name" className="field" required maxLength={80} value={name} onChange={(e) => setName(e.target.value)} />
        <label className="flex gap-2 text-sm"><input type="checkbox" checked={share} onChange={(e) => setShare(e.target.checked)} />Share my score, streak and XP with this instance</label>
        <button className="btn-primary">Save</button>
      </form>
      <section className="glass lg:col-span-2">
        <h2 className="mb-2 font-semibold">Team wellness (7 days, opt-in only)</h2>
        {members.length ? <table className="w-full text-left text-sm"><thead className="text-slate-400"><tr><th>#</th><th>Name</th><th>Score</th><th>Streak</th><th>XP</th></tr></thead>
          <tbody>{members.map((m, i) => <tr key={i} className={`border-t border-white/5 ${m.you ? "text-accent" : ""}`}><td>{i + 1}</td><td>{m.name}</td><td>{m.score ?? "–"}</td><td>{m.streak}</td><td>{m.xp}</td></tr>)}</tbody></table>
          : <p className="text-sm text-slate-400">Nobody is sharing yet.</p>}
      </section>
    </div>
  );
}
