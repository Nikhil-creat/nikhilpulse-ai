// Offline action queue in IndexedDB; flushed when the backend is reachable again.
export type Queued = { id?: number; method: string; path: string; body: unknown };

function db(): Promise<IDBDatabase> {
  return new Promise((ok, fail) => {
    const req = indexedDB.open("nikhilpulse", 1);
    req.onupgradeneeded = () => req.result.createObjectStore("queue", { keyPath: "id", autoIncrement: true });
    req.onsuccess = () => ok(req.result);
    req.onerror = () => fail(req.error);
  });
}
async function run<T>(mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const d = await db();
  return new Promise((ok, fail) => {
    const req = fn(d.transaction("queue", mode).objectStore("queue"));
    req.onsuccess = () => ok(req.result);
    req.onerror = () => fail(req.error);
  });
}
export async function enqueue(item: Queued) {
  await run("readwrite", (s) => s.add(item));
  // Background Sync (Chromium): wake the app to flush once connectivity returns.
  if (process.env.NODE_ENV === "production" && "serviceWorker" in navigator) {
    const reg = (await navigator.serviceWorker.ready) as ServiceWorkerRegistration & { sync?: { register(tag: string): Promise<void> } };
    await reg.sync?.register("np-flush").catch(() => {});
  }
}
export const queued = () => run<Queued[]>("readonly", (s) => s.getAll() as IDBRequest<Queued[]>);
export const dequeue = (id: number) => run("readwrite", (s) => s.delete(id));
