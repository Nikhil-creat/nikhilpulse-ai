"use client";
import { useEffect, useState } from "react";
import Navbar from "./Navbar";
import Footer from "./Footer";
import BreakOverlayModal from "./BreakOverlayModal";
import SettingsModal from "./SettingsModal";
import Login from "./Login";
import CommandPalette from "./CommandPalette";
import { useStore } from "@/lib/store";
import { setBinaural } from "@/lib/audio";

export default function Shell({ children }: { children: React.ReactNode }) {
  const { connect, notice, needsLogin, timer } = useStore();
  const [shield, setShield] = useState(false);
  const [audio, setAudio] = useState(false);
  const [settings, setSettings] = useState(false);
  const [help, setHelp] = useState(false);
  const [palette, setPalette] = useState(false);

  useEffect(() => {
    if ("serviceWorker" in navigator && process.env.NODE_ENV === "production") void navigator.serviceWorker.register("/sw.js");
    return connect();
  }, [connect]);

  useEffect(() => setBinaural(audio), [audio]);

  // Circadian palette: cyan by day, amber in the evening, crimson at critical strain.
  const strain = timer?.strain ?? 0, warmth = timer?.warmth ?? "neutral";
  useEffect(() => {
    const paint = () => {
      const h = new Date().getHours();
      const color = strain >= 80 ? "#ff2a5f" : warmth !== "neutral" || h >= 18 || h < 6 ? "#ff9e00" : "#00f0ff";
      document.documentElement.style.setProperty("--accent", color);
    };
    paint();
    const id = setInterval(paint, 60000);
    return () => clearInterval(id);
  }, [strain, warmth]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") { setHelp(false); setSettings(false); setPalette(false); return; }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") { e.preventDefault(); setPalette((v) => !v); return; }
      if (e.ctrlKey || e.metaKey || e.altKey || (e.target as HTMLElement).closest("input,textarea,select")) return;
      const { timer, act } = useStore.getState();
      const k = e.key.toLowerCase();
      if (k === "s") void act(timer?.running ? "pause" : "start");
      else if (k === "b") void act("break_now");
      else if (k === "l") setShield((v) => !v);
      else if (k === "f") setAudio((v) => !v);
      else if (k === "?") setHelp(true);
    };
    addEventListener("keydown", onKey);
    return () => removeEventListener("keydown", onKey);
  }, []);

  if (needsLogin) return <Login />;
  return (
    <>
      <Navbar shield={shield} audio={audio} onShield={() => setShield(!shield)} onAudio={() => setAudio(!audio)} onSettings={() => setSettings(true)} onPalette={() => setPalette(true)} />
      <main className="mx-auto w-full max-w-7xl flex-1 px-4 py-5">{children}</main>
      <Footer help={help} setHelp={setHelp} />
      <BreakOverlayModal />
      {palette && <CommandPalette onClose={() => setPalette(false)} onShield={() => setShield((v) => !v)} onAudio={() => setAudio((v) => !v)} onSettings={() => setSettings(true)} />}
      {settings && <SettingsModal onClose={() => setSettings(false)} />}
      {(shield || warmth === "night") && <div aria-hidden className="pointer-events-none fixed inset-0 z-[60] bg-[#ff9e00] opacity-20 mix-blend-multiply" />}
      {notice && <div role="status" className="glass fixed bottom-4 left-4 z-[70] !bg-[#0a1020] text-sm text-accent">{notice}</div>}
    </>
  );
}
