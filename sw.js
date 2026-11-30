// Appen startar alltid från telefonens cache (snabbt, även offline) och hämtar
// uppdateringar i bakgrunden. Nya versioner syns nästa gång appen öppnas,
// eller direkt via "Uppdatera" när appen märker att en ny version finns.
// Bumpa VERSION när du ändrar sw.js.
const VERSION = "recept-v6";
const SHELL = ["./", "./index.html", "./manifest.webmanifest", "./ica.json", "./icon-192.png", "./icon-512.png", "./icon-180.png", "./favicon.png"];
const IMG = "recept-bilder-v1", FONT = "recept-typsnitt-v1";
const MAX_IMG = 400;

self.addEventListener("install", e => {
  e.waitUntil(caches.open(VERSION).then(c => c.addAll(SHELL)).then(() => self.skipWaiting()));
});
self.addEventListener("activate", e => {
  e.waitUntil(caches.keys()
    .then(keys => Promise.all(keys.filter(k => ![VERSION, IMG, FONT].includes(k)).map(k => caches.delete(k))))
    .then(() => self.clients.claim()));
});

// index.html och ica.json: cachen svarar direkt. När appen öppnas ber den oss kolla
// efter nya versioner; då hämtar vi dem, sparar och säger till om något ändrats.
async function check(client) {
  const cache = await caches.open(VERSION);
  for (const [fil, url] of [["app", "./index.html"], ["recept", "./ica.json"]]) {
    try {
      const r = await fetch(url, { cache: "no-cache" });
      if (!r.ok) continue;
      const cached = await cache.match(url);
      const nytt = await r.clone().text();
      if (!cached || (await cached.text()) !== nytt) {
        await cache.put(url, r);
        if (cached && client) client.postMessage({ type: "uppdatering", fil });
      }
    } catch (e) {}
  }
}
self.addEventListener("message", e => {
  if (e.data === "kolla") e.waitUntil(check(e.source));
});
async function cacheThenNetwork(req, key) {
  const cache = await caches.open(VERSION);
  const cached = await cache.match(key, { ignoreSearch: true });
  if (cached) return cached;
  const r = await fetch(req);
  if (r.ok) await cache.put(key, r.clone());
  return r;
}
// Övriga egna filer: svara från cache, uppdatera i bakgrunden
async function staleWhileRevalidate(e, req) {
  const cache = await caches.open(VERSION);
  const cached = await cache.match(req, { ignoreSearch: true });
  const update = fetch(req).then(async r => { if (r.ok) await cache.put(req, r.clone()); return r; });
  e.waitUntil(update.catch(() => {}));
  return cached || update;
}
// Cache först (bilder och typsnitt ändras inte)
async function cacheFirst(e, req, name, max) {
  const cache = await caches.open(name);
  const cached = await cache.match(req);
  if (cached) return cached;
  const r = await fetch(req);
  if (r.ok || r.type === "opaque") {
    e.waitUntil(cache.put(req, r.clone()).then(async () => {
      if (!max) return;
      const keys = await cache.keys();
      for (const k of keys.slice(0, Math.max(0, keys.length - max))) await cache.delete(k);
    }));
  }
  return r;
}

self.addEventListener("fetch", e => {
  const req = e.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  if (req.mode === "navigate" && url.origin === location.origin) {
    e.respondWith(cacheThenNetwork(req, "./index.html"));
  } else if (url.origin === location.origin && url.pathname.endsWith("/ica.json")) {
    e.respondWith(cacheThenNetwork(req, "./ica.json"));
  } else if (url.origin === location.origin) {
    e.respondWith(staleWhileRevalidate(e, req));
  } else if (/fonts\.(googleapis|gstatic)\.com$/.test(url.hostname)) {
    e.respondWith(cacheFirst(e, req, FONT));
  } else if (req.destination === "image" || url.hostname === "assets.icanet.se") {
    e.respondWith(cacheFirst(e, req, IMG, MAX_IMG));
  }
});
