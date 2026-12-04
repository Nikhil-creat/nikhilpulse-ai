let ctx: AudioContext | null = null;
let binaural: OscillatorNode[] = [];
const audio = () => { ctx ??= new AudioContext(); void ctx.resume(); return ctx; };

export function chime() {
  const c = audio();
  [523.25, 659.25, 783.99].forEach((f, i) => {
    const o = c.createOscillator(), g = c.createGain(), p = c.createStereoPanner();
    const t = c.currentTime + i * 0.18;
    o.frequency.value = f; p.pan.value = i - 1;
    g.gain.setValueAtTime(0.15, t); g.gain.exponentialRampToValueAtTime(0.001, t + 0.9);
    o.connect(g).connect(p).connect(c.destination); o.start(t); o.stop(t + 1);
  });
}

export function setBinaural(on: boolean) {
  binaural.forEach((o) => o.stop());
  binaural = [];
  if (!on) return;
  const c = audio();
  binaural = [[200, -1], [214, 1]].map(([f, pan]) => {
    const o = c.createOscillator(), g = c.createGain(), p = c.createStereoPanner();
    o.frequency.value = f; g.gain.value = 0.04; p.pan.value = pan;
    o.connect(g).connect(p).connect(c.destination); o.start();
    return o;
  });
}
