// Anonymous per-browser accounts: each visitor gets a signed token, so data is isolated without a login wall.
import type { Env } from "./types.ts";

const enc = new TextEncoder();
const b64 = (b: ArrayBuffer | Uint8Array) => btoa(String.fromCharCode(...new Uint8Array(b))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const unb64 = (s: string) => Uint8Array.from(atob(s.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0));

let cached: string | null = null;
async function secret(env: Env): Promise<string> {
  if (env.SECRET) return env.SECRET;
  if (cached) return cached;
  const random = b64(crypto.getRandomValues(new Uint8Array(32)));
  await env.DB.prepare("INSERT OR IGNORE INTO config (key, value) VALUES ('secret', ?)").bind(random).run();
  cached = (await env.DB.prepare("SELECT value FROM config WHERE key = 'secret'").first<{ value: string }>())!.value;
  return cached;
}

const hmacKey = async (env: Env) => crypto.subtle.importKey("raw", enc.encode(await secret(env)), { name: "HMAC", hash: "SHA-256" }, false, ["sign", "verify"]);

export async function sign(env: Env, userId: string): Promise<string> {
  const body = b64(enc.encode(JSON.stringify({ uid: userId, exp: Date.now() + 180 * 86400_000 })));
  return `${body}.${b64(await crypto.subtle.sign("HMAC", await hmacKey(env), enc.encode(body)))}`;
}

export async function verify(env: Env, token: string | null): Promise<string | null> {
  const [body, mac] = (token ?? "").split(".");
  if (!body || !mac) return null;
  try {
    if (!(await crypto.subtle.verify("HMAC", await hmacKey(env), unb64(mac), enc.encode(body)))) return null;
    const data = JSON.parse(new TextDecoder().decode(unb64(body)));
    return data.exp > Date.now() ? data.uid : null;
  } catch { return null; }
}

const aesKey = async (env: Env) => crypto.subtle.importKey("raw", await crypto.subtle.digest("SHA-256", enc.encode("keys:" + (await secret(env)))), "AES-GCM", false, ["encrypt", "decrypt"]);

export async function encrypt(env: Env, value: string): Promise<string> {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  return `${b64(iv)}.${b64(await crypto.subtle.encrypt({ name: "AES-GCM", iv }, await aesKey(env), enc.encode(value)))}`;
}

export async function decrypt(env: Env, value: string): Promise<string> {
  const [iv, data] = value.split(".");
  return new TextDecoder().decode(await crypto.subtle.decrypt({ name: "AES-GCM", iv: unb64(iv) }, await aesKey(env), unb64(data)));
}
