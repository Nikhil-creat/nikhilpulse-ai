"use client";
// 3D "neural core": point cloud and orbit rings whose speed and turbulence follow the strain index.
import { useEffect, useRef, useState } from "react";
import * as THREE from "three";
import { useStore } from "@/lib/store";

export default function NeuroCore() {
  const host = useRef<HTMLDivElement>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    const el = host.current!;
    let renderer: THREE.WebGLRenderer;
    try { renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true }); } catch { setFailed(true); return; }
    renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
    el.appendChild(renderer.domElement);
    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(45, 1, 0.1, 50);
    camera.position.z = 6.2;

    const count = 1800;
    const base = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) { // Fibonacci sphere
      const y = 1 - (i / (count - 1)) * 2, r = Math.sqrt(1 - y * y), a = i * Math.PI * (3 - Math.sqrt(5));
      base.set([Math.cos(a) * r * 1.6, y * 1.6, Math.sin(a) * r * 1.6], i * 3);
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute("position", new THREE.BufferAttribute(base.slice(), 3));
    const material = new THREE.PointsMaterial({ size: 0.028, transparent: true, opacity: 0.9 });
    const cloud = new THREE.Points(geometry, material);
    const ringMaterial = new THREE.MeshBasicMaterial({ transparent: true, opacity: 0.45 });
    const rings = [2.0, 2.25].map((radius, i) => {
      const ring = new THREE.Mesh(new THREE.TorusGeometry(radius, 0.008, 8, 160), ringMaterial);
      ring.rotation.x = 1.2 + i * 0.7;
      return ring;
    });
    scene.add(cloud, ...rings);

    const resize = () => {
      const { clientWidth: w, clientHeight: h } = el;
      renderer.setSize(w, h);
      camera.aspect = w / Math.max(1, h);
      camera.updateProjectionMatrix();
    };
    const observer = new ResizeObserver(resize);
    observer.observe(el);
    const still = matchMedia("(prefers-reduced-motion: reduce)").matches;
    let frame = 0;
    const animate = (time: number) => {
      const strain = (useStore.getState().timer?.strain ?? 10) / 100;
      const color = getComputedStyle(document.documentElement).getPropertyValue("--accent").trim();
      material.color.set(color); ringMaterial.color.set(color);
      const t = still ? 0 : time / 1000;
      const pos = geometry.attributes.position as THREE.BufferAttribute;
      for (let i = 0; i < count; i++) {
        const k = 1 + Math.sin(t * (1.5 + strain * 4) + base[i * 3 + 1] * 4 + base[i * 3] * 2) * (0.03 + strain * 0.12);
        pos.setXYZ(i, base[i * 3] * k, base[i * 3 + 1] * k, base[i * 3 + 2] * k);
      }
      pos.needsUpdate = true;
      cloud.rotation.y = t * (0.15 + strain * 0.5);
      rings[0].rotation.z = t * 0.4; rings[1].rotation.z = -t * 0.25;
      renderer.render(scene, camera);
      frame = requestAnimationFrame(animate);
    };
    frame = requestAnimationFrame(animate);

    return () => {
      cancelAnimationFrame(frame); observer.disconnect();
      geometry.dispose(); material.dispose(); ringMaterial.dispose(); rings.forEach((r) => r.geometry.dispose());
      renderer.dispose(); renderer.domElement.remove();
    };
  }, []);

  return <div ref={host} aria-hidden className="h-64 w-full">{failed && <p className="pt-28 text-center text-sm text-slate-400">3D view needs WebGL</p>}</div>;
}
