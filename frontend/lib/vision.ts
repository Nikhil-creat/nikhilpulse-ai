"use client";
// Runs MediaPipe Face Landmarker in the browser. Only numbers are sent to the backend.
import type { FaceLandmarker, NormalizedLandmark } from "@mediapipe/tasks-vision";
import { useStore } from "./store";

const WASM = process.env.NEXT_PUBLIC_MEDIAPIPE_WASM || "/mediapipe";
const LOCAL_MODEL = "/models/face_landmarker.task";
const MODEL = process.env.NEXT_PUBLIC_FACE_MODEL || "https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task";
const SEND = [33, 160, 158, 133, 153, 144, 362, 385, 387, 263, 373, 380, 1, 152, 10, 468, 473];

export const camera = {
  video: null as HTMLVideoElement | null,
  landmarks: null as NormalizedLandmark[] | null,
  fps: 0, latency: 0, bytesSent: 0,
};
let model: FaceLandmarker | null = null;
let stream: MediaStream | null = null;
let loop: ReturnType<typeof setInterval> | undefined;

export async function startCamera() {
  if (stream) return;
  const { FaceLandmarker, FilesetResolver } = await import("@mediapipe/tasks-vision");
  if (!model) {
    const local = await fetch(LOCAL_MODEL, { method: "HEAD" }).then((r) => r.ok).catch(() => false);
    model = await FaceLandmarker.createFromOptions(await FilesetResolver.forVisionTasks(WASM), { baseOptions: { modelAssetPath: local ? LOCAL_MODEL : MODEL }, runningMode: "VIDEO", numFaces: 1 });
  }
  stream = await navigator.mediaDevices.getUserMedia({ video: { width: 640, height: 480 }, audio: false });
  const video = Object.assign(document.createElement("video"), { muted: true, playsInline: true, srcObject: stream });
  await video.play();
  camera.video = video;

  const probe = Object.assign(document.createElement("canvas"), { width: 32, height: 24 }).getContext("2d", { willReadFrequently: true })!;
  let last = performance.now();
  loop = setInterval(() => {
    if (!model || !video.videoWidth) return;
    const t0 = performance.now();
    const face = model.detectForVideo(video, t0).faceLandmarks[0] ?? null;
    const t1 = performance.now();
    camera.latency = Math.round(t1 - t0);
    camera.fps = Math.round(1000 / Math.max(1, t1 - last));
    camera.landmarks = face;
    last = t1;

    probe.drawImage(video, 0, 0, 32, 24);
    const px = probe.getImageData(0, 0, 32, 24).data;
    const lum: number[] = [];
    for (let i = 0; i < px.length; i += 4) lum.push((0.299 * px[i] + 0.587 * px[i + 1] + 0.114 * px[i + 2]) / 255);
    const mean = lum.reduce((a, b) => a + b, 0) / lum.length;
    const contrast = Math.sqrt(lum.reduce((a, b) => a + (b - mean) ** 2, 0) / lum.length);

    const w = video.videoWidth, h = video.videoHeight;
    const landmarks: Record<number, number[]> = {};
    if (face) for (const i of SEND) if (face[i]) landmarks[i] = [+(face[i].x * w).toFixed(1), +(face[i].y * h).toFixed(1), +(face[i].z * w).toFixed(1)];
    camera.bytesSent += useStore.getState().send({ type: "vision", landmarks, width: w, luminance: +mean.toFixed(3), contrast: +contrast.toFixed(3), fps: camera.fps });
  }, 100);
  useStore.setState({ cameraOn: true });
}

export function stopCamera() {
  clearInterval(loop);
  stream?.getTracks().forEach((t) => t.stop());
  stream = null; camera.video = null; camera.landmarks = null;
  useStore.getState().send({ type: "camera_off" });
  useStore.setState({ cameraOn: false, vision: null });
}
