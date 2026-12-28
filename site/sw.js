// Low-signal ("Lie-Fi") service worker.
// Install precache is the app shell only (5 files: Home, the live map, 3 app files). No /data/* on install.
// /data/*.json: stale-while-revalidate with a 3 s network race.
// api.weather.gov is never cached here; weather.js keeps the last reading and its time.
const SHELL = "st-shell-__BUILD__";
const FILES = ["./index.html", "./map.html", "./app.css", "./fetch.js", "./app.js"];
const MAP_HOSTS = {
  "cdn.jsdelivr.net": 1,
  "tiles.openfreemap.org": 1,
  "gis.charttools.noaa.gov": 1,
  "basemap.nationalmap.gov": 1
};
const WX_HOST = "api.weather.gov";
const NET_TIMEOUT = 3000;
const MAP_CACHE_CAP = 240;
const TILE_CACHE_CAP = 160;

function isDataJson(url) {
  return url.pathname.includes("/data/") && /\.json$/i.test(url.pathname);
}

function isDataFile(url) {
  return url.pathname.includes("/data/");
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
  return cacheKey(url) + "?st-range=" + encodeURIComponent(range || "full");
}

async function putOk(cache, key, response) {
  if (response && response.ok && response.status === 200) {
    try { await cache.put(key, response.clone()); } catch (err) { /* quota */ }
  }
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
    // cache: "reload" skips the HTTP cache. Pages sends max-age=600, so a returning visitor's copy of a shell file can still be
    // fresh there after a deploy, and cache.addAll() would then precache the old file as the new one (index.html changed from the
    // map to Home in the route split).
    await Promise.all(FILES.map(async (f) => {
      const resp = await fetch(f, { cache: "reload" });
      if (!resp.ok) throw new Error(`precache ${f}: ${resp.status}`);
      await cache.put(f, resp);
    }));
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

async function cacheFirst(request, key, refreshShell) {
  const cache = await caches.open(SHELL);
  const hit = await cache.match(key || request);
  if (hit) return hit;
  // A new build must not seed its shell with the previous build's still-fresh HTTP response.
  const resp = await (refreshShell && !request.headers.has("Range") ? fetch(request, { cache: "reload" }) : fetch(request));
  await putOk(cache, key || request, resp);
  return resp;
}

function cachedFallback(hit) {
  const headers = new Headers(hit.headers);
  headers.set("x-st-from-cache", "1");
  return hit.blob().then((body) => new Response(body, { status: hit.status, statusText: hit.statusText, headers: headers }));
}

async function raceNetwork(request, ms) {
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), ms);
  try {
    return await fetch(request, { signal: ctl.signal, cache: "no-store" });
  } finally {
    clearTimeout(timer);
  }
}

// Stale-while-revalidate with a 3 s race: a cached copy is served at once while
// the network updates the cache in the background. A miss waits up to 3 s.
async function swrRace(event, request) {
  const cache = await caches.open(SHELL);
  const hit = await cache.match(request);
  const fetching = raceNetwork(request, NET_TIMEOUT).then(async (resp) => {
    if (resp && resp.ok) await putOk(cache, request, resp.clone());
    return resp;
  });
  if (hit) {
    event.waitUntil(fetching.then(() => {}, () => {}));
    return cachedFallback(hit);
  }
  try {
    const resp = await fetching;
    if (resp) return resp;
  } catch (err) { /* timeout or offline */ }
  return new Response("", { status: 503, statusText: "Offline" });
}

async function handlePmtiles(request, url) {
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
  // Pass NWS through. Never store api.weather.gov in Cache Storage.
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

  // Clean URLs (route split, master design 4.1): "/" is Home and "/map" the live map, the offline and PWA start. Each is served
  // its precached page by name, so an upgrading visitor is never handed the page that URL held before the split, from the HTTP
  // cache or from an old cache.
  const root = new URL("./", self.location).pathname, clean = url.pathname.replace(/\.html$/, "");
  const page = clean === root ? "./index.html" : clean === root + "map" ? "./map.html" : "";
  if (page) {
    e.respondWith(cacheFirst(request, page, true).catch(() => caches.match(page)));
    return;
  }
  if (isPmtiles(url)) {
    e.respondWith(handlePmtiles(request, url));
    return;
  }
  if (isDataJson(url) || isDataFile(url)) {
    e.respondWith(swrRace(e, request));
    return;
  }
  if (isRigSvg(url) || isShellPath(url)) {
    e.respondWith(cacheFirst(request, null, true).catch(() => caches.match(request).then((hit) => {
      if (hit) return hit;
      if (request.mode === "navigate") return caches.match("./index.html");
      return new Response("", { status: 503, statusText: "Offline" });
    })));
    return;
  }
  e.respondWith(cacheFirst(request).catch(() => caches.match(request)));
});
