import type { Data, Sample } from "./analytics.ts";

export const csv = (rows: Sample[]) => ["timestamp_utc,continuous_seconds,blink_bpm,neck_deg,distance_cm,strain",
  ...rows.map((r) => [new Date(r.at).toISOString(), r.continuous_seconds, r.blink_bpm ?? "", r.neck_pitch ?? "", r.distance_cm ?? "", r.strain].join(","))].join("\r\n") + "\r\n";

/** Minimal one-page text PDF; no library needed. Non-ASCII characters are replaced. */
export function pdf(name: string, data: Data): Uint8Array {
  const active = data.calendar.filter((d) => d.active);
  const lines = ["NikhilPulse AI - Wellness Report", `Prepared for ${name}. Window: last ${data.calendar.length} days.`,
    `Active days: ${active.length}   Streak: ${data.streak} days${data.demo ? "   (DEMO DATA)" : ""}`, "",
    "Date          Screen min   Breaks   Snoozed   Strain %   Score",
    ...active.slice(-35).map((d) => `${d.date}    ${String(d.minutes).padEnd(13)}${String(d.completed).padEnd(9)}${String(d.snoozed).padEnd(10)}${String(d.strain).padEnd(11)}${d.score}`),
    "", "Self-monitoring summary from timer and webcam estimates. Not a medical diagnosis."];
  const safe = (s: string) => s.replace(/[^\x20-\x7e]/g, "?").replace(/([\\()])/g, "\\$1");
  const content = `BT /F1 10 Tf 14 TL 50 790 Td ${lines.map((l) => `(${safe(l)}) Tj T*`).join(" ")} ET`;
  const objects = ["<< /Type /Catalog /Pages 2 0 R >>", "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>",
    `<< /Length ${content.length} >>\nstream\n${content}\nendstream`, "<< /Type /Font /Subtype /Type1 /BaseFont /Courier >>"];
  let out = "%PDF-1.4\n";
  const offsets = objects.map((body, i) => { const at = out.length; out += `${i + 1} 0 obj\n${body}\nendobj\n`; return at; });
  const xref = out.length;
  out += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${offsets.map((o) => `${String(o).padStart(10, "0")} 00000 n \n`).join("")}`;
  out += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF`;
  return new TextEncoder().encode(out);
}
