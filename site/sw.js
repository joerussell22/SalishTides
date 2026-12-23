// Offline shell: cache the app files; always try the network first for data.
const SHELL = "st-shell-v25";
const FILES = ["./", "./index.html", "./app.css", "./app.js", "./time.js", "./depth.js", "./species.js", "./rigs.js", "./places.js", "./runs.js", "./weather.js", "./stocking.js", "./waters.js", "./reports.js", "./today.js", "./discover.js", "./discover.css", "./border.js", "./hotspots.js", "./data/border.geojson", "./data/border.json", "./manifest.webmanifest", "./icon.svg", "./conditions.js", "./overlays.js", "./affiliate.js", "./data/marine_areas.geojson"];

self.addEventListener("install", (e) => {
  e.waitUntil(caches.open(SHELL).then((c) => c.addAll(FILES)).then(() => self.skipWaiting()));
});

self.addEventListener("activate", (e) => {
  e.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== SHELL).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});

self.addEventListener("fetch", (e) => {
  const url = new URL(e.request.url);
  if (url.origin !== location.origin) return;
  if (url.pathname.includes("/data/")) {
    // Network first so readings stay fresh; fall back to the last copy offline.
    e.respondWith(fetch(e.request).then((r) => {
      const copy = r.clone();
      caches.open(SHELL).then((c) => c.put(e.request, copy));
      return r;
    }).catch(() => caches.match(e.request)));
    return;
  }
  e.respondWith(caches.match(e.request).then((hit) => hit || fetch(e.request)));
});
