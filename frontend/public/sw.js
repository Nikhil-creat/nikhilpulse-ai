const CACHE = "np-v5";
const SHELL = ["/", "/vision", "/coach", "/rules", "/analytics", "/team", "/insights", "/eyelab", "/manifest.json", "/icon.svg"];
self.addEventListener("install", (e) => { e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL))); self.skipWaiting(); });
self.addEventListener("activate", (e) => e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim())));
// Network first for same-origin GETs, cache as fallback. API calls are never cached.
self.addEventListener("fetch", (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== "GET" || url.origin !== location.origin || url.pathname.startsWith("/api/")) return;
  e.respondWith(fetch(e.request).then((r) => { if (r.ok) { const copy = r.clone(); caches.open(CACHE).then((c) => c.put(e.request, copy)); } return r; }).catch(() => caches.match(e.request)));
});
// Background sync: ask open tabs to reconnect and flush their IndexedDB queue.
self.addEventListener("sync", (e) => e.waitUntil(self.clients.matchAll().then((cs) => cs.forEach((c) => c.postMessage("flush")))));
