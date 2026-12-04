// Self-host the MediaPipe WASM runtime so the camera page needs no CDN.
import { cpSync } from "node:fs";
cpSync("node_modules/@mediapipe/tasks-vision/wasm", "public/mediapipe", { recursive: true });
