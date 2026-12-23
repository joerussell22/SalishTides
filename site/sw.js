// Low-signal ("Lie-Fi") service worker.
// Cache-first: app shell and rig SVGs.
// Network-first (3 s) with cache fallback: predictions and every pages.yml refresh.
// Stale-while-revalidate: slow-changing dossiers, guides, places, borders.
// PMTiles: cache viewed Range slices only; never download the 36 MB file up front.
// api.weather.gov is not cached here; weather.js keeps the last reading and its time.
const SHELL = "st-shell-__BUILD__";
const FILES = [
  "./",
  "./affiliate.js",
  "./app.css",
  "./app.js",
  "./border.js",
  "./conditions.js",
  "./data/border.geojson",
  "./data/border.json",
  "./data/marine_areas.geojson",
  "./depth.js",
  "./discover.css",
  "./discover.js",
  "./hotspots.js",
  "./icon.svg",
  "./index.html",
  "./manifest.webmanifest",
  "./overlays.js",
  "./places.js",
  "./reports.js",
  "./rigs.js",
  "./runs.js",
  "./soundings.js",
  "./species.js",
  "./stocking.js",
  "./time.js",
  "./today.js",
  "./waters.js",
  "./weather.js",
];
const NET_FIRST = {
  "predictions.json": 1,
  "live_obs.json": 1,
  "launch_details.json": 1,
  "shellfish.json": 1,
  "shellfish_zones.geojson": 1,
  "rivers.json": 1,
  "counts.json": 1,
  "water_temp.json": 1,
  "stocking.json": 1,
  "creel.json": 1
};
const SWR_DATA = {
  "hotspots.json": 1,
  "species.json": 1,
  "rigs.json": 1,
  "runs.json": 1,
  "waters.json": 1,
  "places.geojson": 1,
  "marine_areas.geojson": 1,
  "border.geojson": 1,
  "border.json": 1
};
const MAP_HOSTS = {
  "cdn.jsdelivr.net": 1,
  "tiles.openfreemap.org": 1,
  "gis.charttools.noaa.gov": 1,
  "basemap.nationalmap.gov": 1
};
const WX_HOST = "api.weather.gov";
const MAP_LIBS = [
  "https://cdn.jsdelivr.net/npm/maplibre-gl@4.7.1/dist/maplibre-gl.css",
  "https://cdn.jsdelivr.net/npm/maplibre-gl@4.7.1/dist/maplibre-gl.js",
  "https://cdn.jsdelivr.net/npm/pmtiles@3/dist/pmtiles.js",
  "https://tiles.openfreemap.org/styles/liberty"
];
const NET_TIMEOUT = 3000;
const MAP_CACHE_CAP = 240;
const TILE_CACHE_CAP = 160;

function fileName(url) {
  const p = url.pathname.replace(/\/+$/, "") || "/";
  const i = p.lastIndexOf("/");
  return i >= 0 ? p.slice(i + 1) : p;
}

function isNetFirst(url) {
  return url.pathname.includes("/data/") && NET_FIRST[fileName(url)];
}

function isSwrData(url) {
  if (!url.pathname.includes("/data/")) return false;
  const name = fileName(url);
  return !!SWR_DATA[name] || /^waters.*\.json$/i.test(name);
}

function isRigSvg(url) {
  return /\/rigs\/.+\.svg$/i.test(url.pathname);
}

function isPmtiles(url) {
  return /\/tiles\/.+\.pmtiles$/i.test(url.pathname);
}

function isShellPath(url) {
  const p = url.pathname;
  if (p.endsWith("/") || p.endsWith("/index.html")) return true;
  return /\.(?:html|css|js|webmanifest|svg)$/i.test(p) && !p.includes("/data/") && !p.includes("/tiles/");
}

function cacheKey(url) {
  return url.origin + url.pathname;
}

function rangeKey(url, range) {
  // Cache Storage ignores URL fragments, so the Range lives in a query key.
  return cacheKey(url) + "?st-range=" + encodeURIComponent(range || "full");
}

async function putOk(cache, key, response) {
  if (response && response.ok && response.status === 200) {
    try { await cache.put(key, response.clone()); } catch (err) { /* quota */ }
  }
}

async function precacheOne(cache, path) {
  try {
    const resp = await fetch(path, { cache: "reload" });
    await putOk(cache, path, resp);
  } catch (err) { /* missing gitignored data is fine at install */ }
}

function pinnedTileKey(url) {
  return /st-range=bytes%3D0-/.test(url) || /st-range=full/.test(url);
}

async function trimPrefixed(cache, pred, cap) {
  const keys = await cache.keys();
  const hit = keys.filter((req) => pred(req) && !pinnedTileKey(req.url));
  if (hit.length <= cap) return;
  const extra = hit.length - cap;
  for (let i = 0; i < extra; i++) await cache.delete(hit[i]);
}

async function trimMapCache(cache) {
  const keys = await cache.keys();
  const mapKeys = keys.filter((req) => {
    try { return MAP_HOSTS[new URL(req.url).hostname]; } catch (err) { return false; }
  });
  if (mapKeys.length <= MAP_CACHE_CAP) return;
  const extra = mapKeys.length - MAP_CACHE_CAP;
  for (let i = 0; i < extra; i++) await cache.delete(mapKeys[i]);
}

self.addEventListener("install", (e) => {
  e.waitUntil((async () => {
    const cache = await caches.open(SHELL);
    await cache.addAll(FILES);
    await Promise.all(Object.keys(NET_FIRST).concat(Object.keys(SWR_DATA)).map((name) => precacheOne(cache, "./data/" + name)));
    await Promise.all(MAP_LIBS.map((p) => precacheOne(cache, p)));
    await self.skipWaiting();
  })());
});

self.addEventListener("activate", (e) => {
  e.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== SHELL).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

async function cacheFirst(request, key) {
  const cache = await caches.open(SHELL);
  const hit = await cache.match(key || request);
  if (hit) return hit;
  const resp = await fetch(request);
  await putOk(cache, key || request, resp);
  return resp;
}

function cachedFallback(hit) {
  const headers = new Headers(hit.headers);
  headers.set("x-st-from-cache", "1");
  return hit.blob().then((body) => new Response(body, { status: hit.status, statusText: hit.statusText, headers: headers }));
}

async function networkFirst(event, request) {
  // 3 s applies to response headers only. A slow body must not abort a good download.
  const cache = await caches.open(SHELL);
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), NET_TIMEOUT);
  let resp;
  try {
    resp = await fetch(request, { signal: ctl.signal, cache: "no-store" });
  } catch (err) {
    const hit = await cache.match(request);
    if (hit) return cachedFallback(hit);
    return new Response("", { status: 503, statusText: "Offline" });
  } finally {
    clearTimeout(timer);
  }
  if (resp && resp.ok) {
    event.waitUntil(putOk(cache, request, resp.clone()));
    return resp;
  }
  const hit = await cache.match(request);
  if (hit) return cachedFallback(hit);
  return resp;
}

async function staleWhileRevalidate(event, request) {
  const cache = await caches.open(SHELL);
  const hit = await cache.match(request);
  const fetching = fetch(request).then(async (resp) => {
    await putOk(cache, request, resp);
    return resp;
  }).catch(() => hit);
  if (hit) {
    event.waitUntil(fetching.then(() => {}, () => {}));
    return hit;
  }
  const resp = await fetching;
  if (resp) return resp;
  return new Response("Offline", { status: 503, statusText: "Offline" });
}

async function handlePmtiles(request, url) {
  // Cache each viewed Range under url#Range. A miss goes to the network.
  // 206 bodies are stored as 200 with Content-Range kept in a header.
  const cache = await caches.open(SHELL);
  const range = request.headers.get("Range") || "";
  const key = rangeKey(url, range);
  const hit = await cache.match(key);
  if (hit) {
    if (pinnedTileKey(key)) {
      try { await cache.put(key, hit.clone()); } catch (err) { /* keep the header slice warm */ }
    }
    if (!range) return hit;
    const body = await hit.blob();
    const cr = hit.headers.get("Content-Range") || hit.headers.get("X-ST-Content-Range") || "";
    return new Response(body, {
      status: 206,
      statusText: "Partial Content",
      headers: {
        "Content-Type": hit.headers.get("Content-Type") || "application/octet-stream",
        "Content-Length": String(body.size),
        "Content-Range": cr,
        "Accept-Ranges": "bytes"
      }
    });
  }
  try {
    const resp = await fetch(request);
    if (resp && (resp.status === 200 || resp.status === 206)) {
      const body = await resp.clone().blob();
      const headers = new Headers();
      headers.set("Content-Type", resp.headers.get("Content-Type") || "application/octet-stream");
      const cr = resp.headers.get("Content-Range");
      if (cr) {
        headers.set("Content-Range", cr);
        headers.set("X-ST-Content-Range", cr);
      }
      try {
        await cache.put(key, new Response(body, { status: 200, headers: headers }));
        await trimPrefixed(cache, (req) => req.url.includes("st-range="), TILE_CACHE_CAP);
      } catch (err) { /* quota */ }
    }
    return resp;
  } catch (err) {
    if (err && err.name === "AbortError") throw err;
    return new Response("", { status: 503, statusText: "Offline" });
  }
}

async function handleWeather(request) {
  // Pass NWS through. weather.js owns the 3 s abort and the saved reading.
  try {
    return await fetch(request);
  } catch (err) {
    return new Response("{}", {
      status: 200,
      headers: { "Content-Type": "application/geo+json" }
    });
  }
}

function isLibraryOrStyle(url) {
  return /maplibre-gl|pmtiles@|\/styles\/|\/fonts\/|\/sprites?\//i.test(url.href) || /\.(?:js|css|json)$/i.test(url.pathname);
}

async function handleMapAsset(request) {
  const cache = await caches.open(SHELL);
  const hit = await cache.match(request);
  if (hit) return hit;
  try {
    const resp = await fetch(request);
    if (resp && (resp.ok || resp.type === "opaque")) {
      try {
        await cache.put(request, resp.clone());
        await trimMapCache(cache);
      } catch (err) { /* quota */ }
    }
    return resp;
  } catch (err) {
    if (err && err.name === "AbortError") throw err;
    const fallback = await cache.match(request);
    if (fallback) return fallback;
    const url = new URL(request.url);
    if (isLibraryOrStyle(url)) {
      return new Response("", { status: 504, statusText: "Offline" });
    }
    return new Response(new Uint8Array(), {
      status: 200,
      headers: { "Content-Type": "application/octet-stream" }
    });
  }
}

self.addEventListener("fetch", (e) => {
  const request = e.request;
  if (request.method !== "GET") return;
  const url = new URL(request.url);

  if (url.origin !== location.origin) {
    // Pass NOAA ENC Direct soundings & datum-area queries straight through so outages fail closed.
    if (/\/encdirect\//i.test(url.pathname)) return;
    if (MAP_HOSTS[url.hostname]) e.respondWith(handleMapAsset(request));
    else if (url.hostname === WX_HOST) e.respondWith(handleWeather(request));
    return;
  }

  if (isPmtiles(url)) {
    e.respondWith(handlePmtiles(request, url));
    return;
  }
  if (url.pathname.includes("/data/")) {
    if (isSwrData(url)) e.respondWith(staleWhileRevalidate(e, request));
    else e.respondWith(networkFirst(e, request));
    return;
  }
  if (isRigSvg(url) || isShellPath(url)) {
    e.respondWith(cacheFirst(request).catch(() => caches.match(request).then((hit) => {
      if (hit) return hit;
      if (request.mode === "navigate") return caches.match("./index.html");
      return new Response("", { status: 503, statusText: "Offline" });
    })));
    return;
  }
  e.respondWith(cacheFirst(request).catch(() => caches.match(request)));
});
