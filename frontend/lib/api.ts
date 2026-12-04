export const API = process.env.NEXT_PUBLIC_API_URL || "http://localhost:8000";
export const WS = API.replace(/^http/, "ws");

export function tokens(): { access_token: string; refresh_token: string } | null {
  try { return JSON.parse(localStorage.getItem("np_tokens") || "null"); } catch { return null; }
}
export function setTokens(t: object | null) {
  try { t ? localStorage.setItem("np_tokens", JSON.stringify(t)) : localStorage.removeItem("np_tokens"); } catch {}
}

export class ApiError extends Error {
  constructor(public status: number, message: string) { super(message); }
}

async function raw(path: string, init: RequestInit = {}, retry = true): Promise<Response> {
  const t = tokens();
  const headers: Record<string, string> = { ...(init.body ? { "Content-Type": "application/json" } : {}), ...(t ? { Authorization: `Bearer ${t.access_token}` } : {}) };
  const res = await fetch(API + path, { ...init, headers });
  if (res.status === 401 && retry && t) {
    const r = await fetch(API + "/api/auth/refresh", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ refresh_token: t.refresh_token }) });
    if (r.ok) { setTokens(await r.json()); return raw(path, init, false); }
    setTokens(null);
  }
  if (!res.ok) {
    const body = await res.json().catch(() => ({}));
    const d = body.detail ?? body.error;
    throw new ApiError(res.status, Array.isArray(d) ? d.map((x: { loc: string[]; msg: string }) => `${x.loc.at(-1)}: ${x.msg}`).join("; ") : d || res.statusText);
  }
  return res;
}

export const api = {
  get: <T,>(p: string) => raw(p).then((r) => r.json() as Promise<T>),
  send: <T,>(method: string, p: string, body?: unknown) => raw(p, { method, body: body ? JSON.stringify(body) : undefined }).then((r) => r.json() as Promise<T>),
  /** POST and read newline-delimited JSON events as they arrive. */
  async stream(p: string, body: unknown, onEvent: (e: Record<string, unknown>) => void) {
    const reader = (await raw(p, { method: "POST", body: JSON.stringify(body) })).body!.getReader();
    const decoder = new TextDecoder();
    let buffer = "";
    for (;;) {
      const { value, done } = await reader.read();
      buffer += decoder.decode(value, { stream: !done });
      const lines = buffer.split("\n");
      buffer = lines.pop() ?? "";
      for (const line of lines) if (line) onEvent(JSON.parse(line));
      if (done) return;
    }
  },
  async download(p: string, name: string) {
    const url = URL.createObjectURL(await (await raw(p)).blob());
    const a = Object.assign(document.createElement("a"), { href: url, download: name });
    a.click();
    URL.revokeObjectURL(url);
  },
};
