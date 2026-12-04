// Opt-in voice commands via the Web Speech API (the browser vendor may process audio on its servers).
type Recognition = { lang: string; onresult: (e: { results: { 0: { 0: { transcript: string } } } }) => void; onerror: (e: { error: string }) => void; onend: () => void; start(): void };

export function listenOnce(onText: (t: string) => void, onFail: (why: string) => void, onEnd: () => void) {
  const w = window as unknown as { SpeechRecognition?: new () => Recognition; webkitSpeechRecognition?: new () => Recognition };
  const Ctor = w.SpeechRecognition ?? w.webkitSpeechRecognition;
  if (!Ctor) { onFail("Voice commands are not supported in this browser"); onEnd(); return; }
  const r = new Ctor();
  r.lang = "en-IN";
  r.onresult = (e) => onText(e.results[0][0].transcript.toLowerCase());
  r.onerror = (e) => onFail(`Voice error: ${e.error}`);
  r.onend = onEnd;
  r.start();
}
