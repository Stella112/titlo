// Keeps the 16.6 MB Fiber node file on the phone so it downloads once. Nothing else is cached.
const C = "titlo-fiber-0.10.1";
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (e) => e.waitUntil(caches.keys().then((k) => Promise.all(k.filter((x) => x.startsWith("titlo-fiber-") && x !== C).map((x) => caches.delete(x)))).then(() => self.clients.claim())));
self.addEventListener("fetch", (e) => {
  const u = new URL(e.request.url);
  if (e.request.method !== "GET" || u.origin !== location.origin || !u.pathname.startsWith("/fiber/")) return;
  e.respondWith(caches.open(C).then(async (c) => {
    const hit = await c.match(u.pathname);
    if (hit) return hit;
    const r = await fetch(e.request);
    if (r.ok && r.status === 200) await c.put(u.pathname, r.clone()).catch(() => undefined);
    return r;
  }));
});
