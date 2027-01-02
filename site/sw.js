// Public app files only. The deployment pipeline stamps SHELL with the build SHA.
const SHELL = "st-shell-__BUILD__";
// Pages packaging stamps a 64-hex tile revision to opt into clean HTML fetches.
const TILE_REVISION = '__ST_TILE_REVISION__';
const PAGES_CLEAN_HTML = /^[0-9a-f]{64}$/.test(TILE_REVISION);
const htmlFetchUrl = f => !PAGES_CLEAN_HTML || typeof f !== "string" || !/^\.\/[^/]+\.html$/i.test(f) ? f : f === "./index.html" ? "./" : f.slice(0, -5);
// Public dependencies of the six entry points, including loader.js providers.
const FILES = [
  "./affiliate.js", "./app.css", "./app.js", "./book-print.css",
  "./book-v22.css", "./book-v22.js",
  "./book.css", "./book.html", "./book.js", "./border.js",
  "./charters.html", "./chart-land.js", "./chart.css", "./chart.js", "./community.css",
  "./community.html", "./community.js", "./conditions.js", "./depth.js",
  "./directory.css", "./discover.css", "./discover.js", "./drive-screen.js",
  "./emergency.js", "./fetch.js", "./field-banner.css", "./field.css",
  "./field.js", "./finder-rules.js", "./finder.css", "./finder.js",
  "./fonts/fraunces-700.woff2", "./fonts/inter-var.woff2", "./fonts/jetbrains-mono-var.woff2", "./fonts/source-serif-4-var.woff2", "./frame-bust.js",
  "./gear.html", "./gps.css", "./gps.js", "./guides.js", "./home-trip.js", "./home.css",
  "./home.js", "./hotspots.js", "./icon.svg", "./index.html",
  "./lake-camping.js", "./lake-trips.css", "./lake-trips.js", "./loader.js", "./manifest.webmanifest", "./map-intent.js", "./map-modes.css",
  "./map-modes.js", "./map-preview.js", "./map-start.js", "./map.html",
  "./my-water.css", "./my-water.html", "./my-water.js", "./nav.css",
  "./nav.js", "./overlays.js", "./places.js", "./polish.css",
  "./privacy.html", "./public-share.js", "./read.html", "./reader.css", "./reader.js",
  "./recon-reader.css", "./recon-reader.js", "./recon.js", "./redirect.js",
  "./reports.js", "./rigs.js", "./runs.js", "./search-match.js",
  "./slack.js", "./soundings.js", "./species.js", "./statewide-places.js", "./station-affinity.js",
  "./stocking.js", "./support.js", "./tap.js", "./terms.html", "./theme.js",
  "./time.js", "./today.js", "./tokens.css", "./towns.js",
  "./travel_barriers.js", "./trip-pair.css", "./trip-pair.js", "./vendor/maplibre-gl.css",
  "./vendor/maplibre-gl.js", "./vendor/pmtiles.js", "./verdict.js", "./waters.js",
  "./weather.js"
];
const OPTIONAL_SHELL = [
  "./assets/field/charter.webp", "./assets/field/cover.webp", "./assets/field/lake.webp", "./assets/field/net.webp",
  "./assets/field/offshore.webp", "./assets/field/pier.webp", "./assets/field/salmon.webp", "./assets/field/seam.webp",
  "./assets/field/spoon.webp", "./assets/field/swivel.webp", "./assets/field/tackle.webp", "./assets/home-chart.svg",
  "./assets/home-shore.png", "./assets/plates/facts.json", "./assets/plates/manifest.json", "./assets/relief/sound-dark.webp",
  "./assets/relief/sound-light.webp", "./assets/relief/wa-dark.webp", "./assets/relief/wa-light.webp", "./data/book_topics.json",
  "./data/dock_directory.json", "./data/hotspots.json", "./data/marine_areas.geojson", "./data/places.geojson",
  "./data/rigs.json", "./data/runs.json", "./data/species.json", "./data/troll_zones.geojson", "./data/waters.json",
  "./rigs/print/albright-1.svg", "./rigs/print/albright-2.svg", "./rigs/print/albright-3.svg", "./rigs/print/albright-4.svg",
  "./rigs/print/albright.svg", "./rigs/print/back-trolling-plugs-1.svg", "./rigs/print/back-trolling-plugs-2.svg", "./rigs/print/back-trolling-plugs-3.svg",
  "./rigs/print/back-trolling-plugs-4.svg", "./rigs/print/back-trolling-plugs-5.svg", "./rigs/print/back-trolling-plugs.svg", "./rigs/print/casting-jig-beach-2.svg",
  "./rigs/print/casting-jig-beach.svg", "./rigs/print/cut-plug-herring-1.svg", "./rigs/print/cut-plug-herring-2.svg", "./rigs/print/cut-plug-herring-3.svg",
  "./rigs/print/cut-plug-herring-4.svg", "./rigs/print/cut-plug-herring-5.svg", "./rigs/print/cut-plug-herring-6.svg", "./rigs/print/cut-plug-herring.svg",
  "./rigs/print/diver-rig-1.svg", "./rigs/print/diver-rig-2.svg", "./rigs/print/diver-rig-3.svg", "./rigs/print/diver-rig.svg",
  "./rigs/print/double-uni-1.svg", "./rigs/print/double-uni-2.svg", "./rigs/print/double-uni-3.svg", "./rigs/print/double-uni-4.svg",
  "./rigs/print/double-uni.svg", "./rigs/print/downrigger-trolling-1.svg", "./rigs/print/drift-corky-yarn-1.svg", "./rigs/print/drift-corky-yarn-2.svg",
  "./rigs/print/drift-corky-yarn-3.svg", "./rigs/print/drift-corky-yarn-4.svg", "./rigs/print/drift-corky-yarn-5.svg", "./rigs/print/drift-corky-yarn.svg",
  "./rigs/print/dropper-loop-1.svg", "./rigs/print/dropper-loop-2.svg", "./rigs/print/dropper-loop-3.svg", "./rigs/print/dropper-loop-4.svg",
  "./rigs/print/dropper-loop.svg", "./rigs/print/egg-loop-1.svg", "./rigs/print/egg-loop-2.svg", "./rigs/print/egg-loop-3.svg",
  "./rigs/print/egg-loop-4.svg", "./rigs/print/egg-loop-5.svg", "./rigs/print/egg-loop.svg", "./rigs/print/fixed-float-river-1.svg",
  "./rigs/print/fixed-float-river-2.svg", "./rigs/print/fixed-float-river-3.svg", "./rigs/print/fixed-float-river-4.svg", "./rigs/print/fixed-float-river.svg",
  "./rigs/print/flasher-hoochie-leader-1.svg", "./rigs/print/flasher-hoochie-leader-2.svg", "./rigs/print/flasher-hoochie-leader-3.svg", "./rigs/print/flasher-hoochie-leader.svg",
  "./rigs/print/halibut-spreader-bar-1.svg", "./rigs/print/halibut-spreader-bar-2.svg", "./rigs/print/halibut-spreader-bar-3.svg", "./rigs/print/halibut-spreader-bar.svg",
  "./rigs/print/improved-clinch-1.svg", "./rigs/print/improved-clinch-2.svg", "./rigs/print/improved-clinch-3.svg", "./rigs/print/improved-clinch-4.svg",
  "./rigs/print/improved-clinch-5.svg", "./rigs/print/improved-clinch.svg", "./rigs/print/kokanee-dodger-1.svg", "./rigs/print/kokanee-dodger-2.svg",
  "./rigs/print/kokanee-dodger-3.svg", "./rigs/print/kokanee-dodger-4.svg", "./rigs/print/kokanee-dodger-5.svg", "./rigs/print/kokanee-dodger.svg",
  "./rigs/print/lake-troll-wedding-ring-1.svg", "./rigs/print/lake-troll-wedding-ring-2.svg", "./rigs/print/lake-troll-wedding-ring-3.svg", "./rigs/print/lake-troll-wedding-ring-4.svg",
  "./rigs/print/lake-troll-wedding-ring.svg", "./rigs/print/lingcod-jig-swimbait-1.svg", "./rigs/print/lingcod-jig-swimbait-2.svg", "./rigs/print/lingcod-jig-swimbait-3.svg",
  "./rigs/print/lingcod-jig-swimbait.svg", "./rigs/print/mooching-rig-1.svg", "./rigs/print/mooching-rig-2.svg", "./rigs/print/mooching-rig-3.svg",
  "./rigs/print/mooching-rig.svg", "./rigs/print/palomar-1.svg", "./rigs/print/palomar-2.svg", "./rigs/print/palomar-3.svg",
  "./rigs/print/palomar-4.svg", "./rigs/print/palomar.svg", "./rigs/print/pink-beach-rig-2.svg", "./rigs/print/pink-beach-rig.svg",
  "./rigs/print/plunking-winged-bobber-1.svg", "./rigs/print/plunking-winged-bobber-2.svg", "./rigs/print/plunking-winged-bobber-3.svg", "./rigs/print/plunking-winged-bobber-4.svg",
  "./rigs/print/plunking-winged-bobber.svg", "./rigs/print/sardine-wrapped-plug-1.svg", "./rigs/print/sardine-wrapped-plug-2.svg", "./rigs/print/sardine-wrapped-plug-3.svg",
  "./rigs/print/sardine-wrapped-plug-4.svg", "./rigs/print/sardine-wrapped-plug.svg", "./rigs/print/side-drifting-1.svg", "./rigs/print/side-drifting-2.svg",
  "./rigs/print/side-drifting-3.svg", "./rigs/print/side-drifting-4.svg", "./rigs/print/side-drifting.svg", "./rigs/print/slip-bobber-river-1.svg",
  "./rigs/print/slip-bobber-river-2.svg", "./rigs/print/slip-bobber-river-3.svg", "./rigs/print/slip-bobber-river-4.svg", "./rigs/print/slip-bobber-river-5.svg",
  "./rigs/print/slip-bobber-river-6.svg", "./rigs/print/slip-bobber-river-7.svg", "./rigs/print/slip-bobber-river.svg", "./rigs/print/slip-sinker-floating-bait-1.svg",
  "./rigs/print/slip-sinker-floating-bait-2.svg", "./rigs/print/slip-sinker-floating-bait-5.svg", "./rigs/print/snell-1.svg", "./rigs/print/snell-2.svg",
  "./rigs/print/snell-3.svg", "./rigs/print/snell-4.svg", "./rigs/print/snell-tandem-1.svg", "./rigs/print/snell-tandem-2.svg",
  "./rigs/print/snell-tandem-3.svg", "./rigs/print/snell-tandem-4.svg", "./rigs/print/snell-tandem.svg", "./rigs/print/snell.svg",
  "./rigs/print/sockeye-dodger-red-hook-1.svg", "./rigs/print/sockeye-dodger-red-hook-2.svg", "./rigs/print/sockeye-dodger-red-hook-3.svg", "./rigs/print/sockeye-dodger-red-hook-4.svg",
  "./rigs/print/sockeye-dodger-red-hook.svg", "./rigs/print/spinner-spoon-river-1.svg", "./rigs/print/spinner-spoon-river-2.svg", "./rigs/print/spinner-spoon-river-3.svg",
  "./rigs/print/spinner-spoon-river-4.svg", "./rigs/print/spinner-spoon-river.svg", "./rigs/print/surgeons-loop-1.svg", "./rigs/print/surgeons-loop-2.svg",
  "./rigs/print/surgeons-loop-3.svg", "./rigs/print/surgeons-loop-4.svg", "./rigs/print/surgeons-loop.svg", "./rigs/print/uni-1.svg",
  "./rigs/print/uni-2.svg", "./rigs/print/uni-3.svg", "./rigs/print/uni-4.svg", "./rigs/print/uni.svg",
  "./rigs/print/whole-herring-spin-1.svg", "./rigs/print/whole-herring-spin-2.svg", "./rigs/print/whole-herring-spin-3.svg", "./rigs/print/whole-herring-spin.svg",
  "./rigs/print/worm-and-bobber-1.svg", "./rigs/print/worm-and-bobber-2.svg", "./rigs/print/worm-and-bobber-3.svg", "./rigs/print/worm-and-bobber-4.svg",
  "./rigs/print/worm-and-bobber-5.svg", "./rigs/print/worm-and-bobber.svg"
];
const WARM_TIMEOUT_MS = 1500, WARM_BUDGET_MS = 8000;
const root = new URL("./", self.location).pathname, scope = root === "/" ? "" : ":" + encodeURIComponent(root);
const BUCKET = SHELL + scope;
const restricted = r => /\b(?:no-store|private)\b/i.test(r.headers.get("Cache-Control") || "");
const badVary = r => /(?:^|[,\s])(?:\*|cookie|authorization)(?:$|[,\s])/i.test(r.headers.get("Vary") || "");
const nonOpaque = r => !r.type || r.type === "basic" || r.type === "default";
const sameOriginResp = r => {
  if (!r.url) return true;
  try { return new URL(r.url, location).origin === location.origin; } catch { return false; }
};
const reusable = r => Boolean(
  r && r.status === 200 && !r.redirected && nonOpaque(r) && sameOriginResp(r) &&
  !restricted(r) && !badVary(r) && !r.headers.has("Content-Range") && !r.headers.has("Set-Cookie")
);
const noCacheFeed = p => /\/data\/(?:(?:emergency(?:[-_]?rules)?|shellfish)\.json|shellfish_zones\.geojson)$/i.test(p);
const freshFeed = p => /\/data\/stocking\.json$/i.test(p);
async function readBody(resp, onReader) {
  if (!resp.body || typeof resp.body.getReader !== "function") return resp.arrayBuffer();
  const reader = resp.body.getReader();
  onReader(reader);
  const chunks = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    if (value) { chunks.push(value); total += value.byteLength; }
  }
  const out = new Uint8Array(total);
  let off = 0;
  for (const c of chunks) { out.set(c, off); off += c.byteLength; }
  return out.buffer;
}
async function warmOne(cache, f, timeoutMs) {
  const ctl = new AbortController();
  let timer, timedOut = false, reader = null;
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(() => {
      timedOut = true;
      ctl.abort();
      if (reader) { try { Promise.resolve(reader.cancel()).catch(() => {}); } catch {} }
      reject(new Error("Timeout"));
    }, timeoutMs);
  });
  const work = (async () => {
    const resp = await fetch(f, { cache: "reload", credentials: "omit", signal: ctl.signal });
    if (timedOut || ctl.signal.aborted || !reusable(resp)) return;
    const body = await readBody(resp, r => { reader = r; });
    if (timedOut || ctl.signal.aborted) return;
    await cache.put(f, new Response(body, { status: resp.status, statusText: resp.statusText, headers: new Headers(resp.headers) }));
  })();
  work.catch(() => {});
  try {
    await Promise.race([work, timeout]);
  } catch {} finally {
    clearTimeout(timer);
  }
}
async function warmOptionalShell() {
  const cache = await caches.open(BUCKET).catch(() => null);
  if (!cache) return;
  // One activation budget, even if every optional transfer hangs.
  const deadline = Date.now() + WARM_BUDGET_MS;
  for (let i = 0; i < OPTIONAL_SHELL.length; i += 6) {
    const left = deadline - Date.now();
    if (left <= 0) break;
    await Promise.allSettled(OPTIONAL_SHELL.slice(i, i + 6).map(f => warmOne(cache, f, Math.min(left, WARM_TIMEOUT_MS))));
  }
}
self.addEventListener("install", e => e.waitUntil((async () => {
  const cache = await caches.open(BUCKET);
  for (let i = 0; i < FILES.length; i += 6) await Promise.all(FILES.slice(i, i + 6).map(async f => {
    const resp = await fetch(htmlFetchUrl(f), { cache: "no-cache", credentials: "omit" });
    if (reusable(resp)) await cache.put(f, resp);
    else throw new Error("Invalid shell response: " + f);
  }));
  await self.skipWaiting();
})()));
self.addEventListener("activate", e => e.waitUntil((async () => {
  const old = (await caches.keys()).filter(k => k !== BUCKET && /^st-shell-[^:]+/.test(k) && k.replace(/^st-shell-[^:]+/, "") === scope);
  await Promise.all(old.map(k => caches.delete(k)));
  await self.clients.claim();
  await warmOptionalShell();
})()));
async function networkFirst(e, req, key, fetchCache, target, allowCache = true) {
  const ctl = new AbortController(), timer = setTimeout(() => ctl.abort(), 12000);
  try {
    const init = { cache: fetchCache || "reload", signal: ctl.signal };
    if (req.credentials === "omit") init.credentials = "omit";
    const resp = await fetch(target ? htmlFetchUrl(target) : req, init);
    if (allowCache) {
      const copy = reusable(resp) ? resp.clone() : null;
      e.waitUntil(caches.open(BUCKET).then(c => copy ? c.put(key, copy) : c.delete(key)).catch(() => {}));
    }
    return resp;
  } catch (err) {
    if (req.signal && req.signal.aborted) throw err;
    if (!allowCache) return new Response("", {status:503, statusText:"Offline"});
    const cache = await caches.open(BUCKET).catch(() => null);
    const hit = cache ? await cache.match(key).catch(() => null) : null;
    if (!reusable(hit)) return new Response("", {status:503, statusText:"Offline"});
    if (key === "./my-water.html") {
      const js = await cache.match("./my-water.js").catch(() => null);
      if (!reusable(js) || !reusable(await cache.match("./trip-pair.js").catch(() => null))) return new Response("", {status:503, statusText:"Offline"});
    }
    const headers = new Headers(hit.headers);
    headers.set("x-st-from-cache", "1");
    headers.set("X-Salish-Cached", "1");
    return new Response(hit.body, {headers});
  } finally { clearTimeout(timer); }
}
self.addEventListener("fetch", e => {
  const req = e.request, url = new URL(req.url), clean = url.pathname.replace(/\.html$/, "");
  if (req.method !== "GET" || url.origin !== location.origin || !url.pathname.startsWith(root) ||
      req.headers.has("Range") || req.headers.has("Authorization") || req.headers.has("Cookie") ||
      req.cache === "no-store" || restricted(req) || noCacheFeed(url.pathname)) return;
  const slug = clean.slice(root.length);
  const shellPage = clean === root ? "./index.html" :
    slug === "dock" ? "./community.html" :
    /^(?:index|map|my-water|read|book|community|gear|charters|terms|privacy)$/.test(slug) ? "./" + slug + ".html" : "";
  if (!shellPage && !/\.(?:html|css|js|webmanifest|svg|woff2?|webp|avif|png|jpe?g|geojson|json)$/i.test(url.pathname)) return;
  const allowCache = Boolean(shellPage) || !url.search;
  if (!shellPage && !/\.(?:html|geojson|json)$/i.test(url.pathname)) {
    e.respondWith(staticAsset(e, req, allowCache));
    return;
  }
  e.respondWith(networkFirst(e, req, shellPage || req, freshFeed(url.pathname) ? "no-store" : "no-cache", shellPage || req, allowCache));
});

// Assets are versioned by the shell build. A slow cold fetch has no
// arbitrary deadline. Leave its cancellation to the browser.
function cachedAsset(hit) {
  const headers = new Headers(hit.headers);
  headers.set("x-st-from-cache", "1");
  headers.set("X-Salish-Cached", "1");
  return new Response(hit.body, {headers});
}
async function staticAsset(e, req, allowCache) {
  const cache = allowCache && await caches.open(BUCKET).catch(() => null);
  const hit = cache && await cache.match(req).catch(() => null);
  // Local editing uses a single unstamped build. Revalidate it while online
  // so a reload after a file change never mixes old scripts with new markup.
  const editing = SHELL.endsWith("__" + "BUILD__") &&
    ["localhost", "127.0.0.1", "[::1]"].includes(new URL(self.location).hostname);
  if (reusable(hit) && !editing) return cachedAsset(hit);
  try {
    const response = await fetch(req);
    if (cache && reusable(response)) e.waitUntil(cache.put(req, response.clone()).catch(() => {}));
    return response;
  } catch (err) {
    if (req.signal && req.signal.aborted) throw err;
    if (reusable(hit)) return cachedAsset(hit);
    return new Response("", {status:503, statusText:"Offline"});
  }
}
