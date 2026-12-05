"use client";
import { useEffect, useState } from "react";
import Modal from "./Modal";
import { api, ApiError, EDGE, setTokens, tokens } from "@/lib/api";
import { useStore } from "@/lib/store";

type Stored = Record<string, { saved: boolean; model: string; pinned: boolean }>;

function Provider({ id, label, stored, reload }: { id: "groq" | "gemini"; label: string; stored?: Stored[string]; reload: () => void }) {
  const [key, setKey] = useState("");
  const [models, setModels] = useState<string[]>([]);
  const [model, setModel] = useState(stored?.model ?? "");
  const [pinned, setPinned] = useState(stored?.pinned ?? false);
  const [status, setStatus] = useState("");
  useEffect(() => { setModel(stored?.model ?? ""); setPinned(stored?.pinned ?? false); }, [stored?.model, stored?.pinned]);

  const run = async (fn: () => Promise<void>) => { try { await fn(); } catch (e) { setStatus(e instanceof ApiError ? e.message : "Backend unreachable"); } };
  return (
    <form className="mb-5 space-y-2" onSubmit={(e) => { e.preventDefault(); void run(async () => { await api.send("PUT", "/api/keys", { provider: id, api_key: key, model, pinned }); setKey(""); setStatus("Saved (encrypted)"); reload(); }); }}>
      <label className="label" htmlFor={id}>{label} {stored?.saved && "· saved"}</label>
      <input id={id} type="password" autoComplete="off" className="field" placeholder={stored?.saved ? "Stored. Type to replace" : "Paste key"} value={key} onChange={(e) => setKey(e.target.value)} />
      <select aria-label={`${label} model`} className="field" value={model} onChange={(e) => setModel(e.target.value)}>
        <option value="">Auto-route (best available)</option>
        {[...new Set([...(model ? [model] : []), ...models])].map((m) => <option key={m}>{m}</option>)}
      </select>
      <label className="flex gap-2 text-sm"><input type="checkbox" checked={pinned} onChange={(e) => setPinned(e.target.checked)} />Prefer this provider</label>
      <div className="flex flex-wrap gap-2">
        <button type="button" className="btn" onClick={() => run(async () => { setStatus("Testing…"); const r = await api.send<{ models: string[]; recommended: string }>("POST", "/api/keys/test", { provider: id, api_key: key }); setModels(r.models); setStatus(`${r.models.length} models found. Recommended: ${r.recommended}`); })}>Test & Auto-Discover Models</button>
        <button className="btn-primary">Save</button>
        {stored?.saved && <button type="button" className="btn" onClick={() => run(async () => { await api.send("DELETE", `/api/keys/${id}`); setStatus("Removed"); reload(); })}>Remove</button>}
      </div>
      {status && <p className="text-xs text-slate-400" role="status">{status}</p>}
    </form>
  );
}

export default function SettingsModal({ onClose }: { onClose: () => void }) {
  const [stored, setStored] = useState<Stored>({});
  const [confirm, setConfirm] = useState(false);
  const { say, refresh } = useStore();
  const reload = () => { void api.get<{ stored: Stored }>("/api/keys").then((r) => setStored(r.stored)).then(refresh).catch(() => say("Backend unreachable")); };
  useEffect(reload, []); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <Modal title="API & Profile" onClose={onClose} side>
      {EDGE && <p className="mb-4 text-xs text-slate-400">The coach already works with built-in Workers AI. Keys are optional, stored encrypted, and only used for your own requests.</p>}
      <Provider id="groq" label="GROQ_API_KEY" stored={stored.groq} reload={reload} />
      <Provider id="gemini" label="GEMINI_API_KEY" stored={stored.gemini} reload={reload} />
      <h3 className="label mt-6">Data sovereignty</h3>
      <div className="flex flex-wrap gap-2">
        <button className="btn" onClick={() => api.download("/api/export/json", "nikhilpulse_data.json").catch((e) => say(e.message))}>Export All My Data (JSON)</button>
        <button className="btn !border-red-500/60 text-red-300" onClick={async () => { if (!confirm) return setConfirm(true); try { await api.send("DELETE", "/api/data"); say("Telemetry purged"); await refresh(); } catch (e) { say((e as Error).message); } setConfirm(false); }}>{confirm ? "Click again to purge" : "Purge All Telemetry"}</button>
        {!EDGE && tokens() && <button className="btn" onClick={() => { setTokens(null); location.reload(); }}>Log out</button>}
      </div>
    </Modal>
  );
}
