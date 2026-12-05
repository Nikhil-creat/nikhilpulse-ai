// Builds the Next.js frontend as static files for Workers Static Assets.
import { execSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, rmSync, writeFileSync } from "node:fs";

const web = new URL("../../frontend/", import.meta.url).pathname;
const dist = new URL("../dist/", import.meta.url).pathname;
const model = `${web}public/models/face_landmarker.task`;

if (!existsSync(model)) {
  try {
    const r = await fetch("https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task");
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    mkdirSync(`${web}public/models`, { recursive: true });
    writeFileSync(model, Buffer.from(await r.arrayBuffer()));
  } catch (e) { console.warn(`Face model not bundled (${e.message}); the browser will fetch it on first use.`); }
}
const env = { ...process.env, NEXT_PUBLIC_EDGE: "1", NEXT_PUBLIC_API_URL: "" };
execSync("npm ci --no-audit --no-fund && npm run build", { cwd: web, stdio: "inherit", env });
rmSync(dist, { recursive: true, force: true });
cpSync(`${web}out`, dist, { recursive: true });
writeFileSync(`${dist}_headers`, "/*\n  X-Content-Type-Options: nosniff\n  X-Frame-Options: DENY\n  Referrer-Policy: no-referrer\n  Permissions-Policy: camera=(self), microphone=(self), geolocation=()\n");
console.log("Static site ready in edge/dist");
