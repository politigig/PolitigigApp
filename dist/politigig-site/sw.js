/* Politigig offline support.
 * - Every file the app needs is saved on install, so the app opens and works with no connection.
 * - App files and election data: served from the saved copy right away, refreshed in the background
 *   when online ("stale-while-revalidate"), so a weak signal never makes the app hang.
 * - Page loads: try the network briefly, then fall back to the saved app.
 * - Map tiles for the gas calculator's route map: tiles you've already viewed are kept (up to a limit).
 * - Offline mode (switch in Account): when on, nothing is fetched from the network at all.
 * Bump CACHE whenever files change so installed apps pick up the new version.
 */
const CACHE = "politigig-v25";
const TILE_CACHE = "politigig-tiles";
const SETTINGS = "politigig-settings"; // stores the Offline mode switch (survives service worker restarts)
const OFFLINE_FLAG = "/__politigig/offline-mode";
const MAX_TILES = 400;
const ASSETS = [
  "./", "index.html", "styles.css", "manifest.webmanifest",
  "icons/mark-256.png", "icons/logo-wordmark.png", "icons/icon-192.png", "icons/icon-180.png", "icons/icon-512.png", "icons/favicon-64.png",
  "js/app.js", "js/elections-meta.js", "js/tools.js",
  "vendor/d3.min.js", "vendor/topojson-client.min.js", "vendor/chart.umd.min.js", "vendor/leaflet/leaflet.js", "vendor/leaflet/leaflet.css",
  "data/results.json", "data/counties-albers-10m.json", "data/governors.json", "data/oklahoma-2026.json",
  "data/oklahoma-history.json", "data/oklahoma-years.json", "data/oklahoma-local.json"
];

self.addEventListener("install", (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(ASSETS)).then(() => self.skipWaiting()));
});

self.addEventListener("activate", (e) => {
  e.waitUntil(caches.keys()
    .then((keys) => Promise.all(keys.filter((k) => ![CACHE, TILE_CACHE, SETTINGS].includes(k)).map((k) => caches.delete(k))))
    .then(() => self.clients.claim()));
});

function timeout(ms) { return new Promise((_, reject) => setTimeout(() => reject(new Error("timeout")), ms)); }

async function trimTiles() {
  const c = await caches.open(TILE_CACHE);
  const keys = await c.keys();
  for (let i = 0; i < keys.length - MAX_TILES; i++) await c.delete(keys[i]); // oldest first
}

async function offlineMode() {
  const c = await caches.open(SETTINGS);
  const r = await c.match(OFFLINE_FLAG);
  return r ? (await r.text()) === "1" : false;
}

// Messages from the app: switch Offline mode, or re-download every app file ("Update now").
self.addEventListener("message", (e) => {
  const msg = e.data || {};
  if (msg.type === "offline-mode") {
    e.waitUntil(caches.open(SETTINGS).then((c) => c.put(OFFLINE_FLAG, new Response(msg.on ? "1" : "0"))));
  }
  if (msg.type === "refresh") {
    e.waitUntil((async () => {
      const c = await caches.open(CACHE);
      let ok = 0;
      for (const a of ASSETS) {
        try { const res = await fetch(new Request(a, { cache: "reload" })); if (res.ok) { await c.put(a, res); ok++; } } catch (err) { /* keep the saved copy */ }
      }
      if (e.source) e.source.postMessage({ type: "refreshed", ok, total: ASSETS.length });
    })());
  }
});

self.addEventListener("fetch", (e) => {
  const req = e.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  if (url.pathname === OFFLINE_FLAG) return;

  // Offline mode: answer only from saved copies; never touch the network.
  if (url.origin === location.origin || url.hostname === "tile.openstreetmap.org") {
    e.respondWith((async () => {
      if (await offlineMode()) {
        if (url.hostname === "tile.openstreetmap.org") return (await caches.match(req)) || new Response("", { status: 504 });
        if (req.mode === "navigate") return (await caches.match("index.html")) || (await caches.match("./")) || Response.error();
        return (await caches.match(req, { ignoreSearch: true })) || new Response("", { status: 504, statusText: "Offline mode" });
      }
      return handle(e, req, url);
    })());
  }
});

function handle(e, req, url) {
  // Route-map tiles the person has already looked at (OpenStreetMap). Never prefetched.
  if (url.hostname === "tile.openstreetmap.org") {
    return caches.open(TILE_CACHE).then(async (c) => {
      const hit = await c.match(req);
      if (hit) return hit;
      const res = await fetch(req);
      if (res.ok) { c.put(req, res.clone()); trimTiles(); }
      return res;
    });
  }

  // Opening the app: brief network attempt, then the saved app.
  if (req.mode === "navigate") {
    return (async () => {
      try {
        const res = await Promise.race([fetch(req), timeout(3000)]);
        if (res.ok) { const c = await caches.open(CACHE); c.put("index.html", res.clone()); }
        return res;
      } catch (err) {
        return (await caches.match("index.html")) || (await caches.match("./")) || Response.error();
      }
    })();
  }

  // App files and data: saved copy first, refreshed in the background.
  return (async () => {
    const c = await caches.open(CACHE);
    const cached = await c.match(req, { ignoreSearch: true });
    const network = fetch(req).then((res) => { if (res.ok) c.put(req, res.clone()); return res; }).catch(() => null);
    if (cached) { e.waitUntil(network); return cached; }
    return (await network) || Response.error();
  })();
}
