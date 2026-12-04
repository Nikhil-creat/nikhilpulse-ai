"use client";
import { useState } from "react";
import { api, setTokens } from "@/lib/api";

export default function Login() {
  const [register, setRegister] = useState(false);
  const [error, setError] = useState("");
  return (
    <form className="glass mx-auto mt-24 max-w-sm space-y-3" onSubmit={async (e) => {
      e.preventDefault();
      const body = Object.fromEntries(new FormData(e.currentTarget));
      try { setTokens(await api.send("POST", `/api/auth/${register ? "register" : "login"}`, body)); location.reload(); }
      catch (err) { setError((err as Error).message); }
    }}>
      <h1 className="text-xl font-semibold text-accent">NikhilPulse AI</h1>
      {register && <input name="display_name" className="field" placeholder="Name" required maxLength={80} />}
      <input name="email" type="email" className="field" placeholder="Email" required />
      <input name="password" type="password" className="field" placeholder="Password (8+ characters)" required minLength={8} maxLength={72} />
      {error && <p role="alert" className="text-sm text-red-300">{error}</p>}
      <button className="btn-primary w-full">{register ? "Create account" : "Log in"}</button>
      <button type="button" className="w-full cursor-pointer text-sm text-slate-400" onClick={() => setRegister(!register)}>{register ? "I have an account" : "Create an account"}</button>
    </form>
  );
}
