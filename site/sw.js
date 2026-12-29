// Public app files only. The deployment pipeline stamps SHELL with the build SHA.
const SHELL = "st-shell-__BUILD__";
const FILES = ["./index.html", "./map.html", "./app.css", "./fetch.js", "./app.js"];
const OPTIONAL_SHELL = [
  "./chart.css", "./chart.js", "./recon-reader.css", "./recon-reader.js", "./public-share.js",
  "./read.html", "./reader.css", "./reader.js", "./assets/field/pier.webp",
  "./chart-land.js", "./trip-pair.js", "./trip-pair.css",
  "./my-water.html", "./frame-bust.js", "./theme.js", "./tokens.css", "./directory.css",
  "./nav.css", "./my-water.css", "./field-banner.css", "./nav.js", "./my-water.js",
  "./icon.svg", "./fonts/inter-var.woff2", "./fonts/fraunces-700.woff2",
  "./fonts/jetbrains-mono-var.woff2", "./assets/field/net.webp",
  "./community.html", "./community.css", "./community.js"
];
const WARM_TIMEOUT_MS = 1500;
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
async function warmOne(cache, f) {
  const ctl = new AbortController();
  let timer, timedOut = false, reader = null;
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(() => {
      timedOut = true;
      ctl.abort();
      if (reader) { try { Promise.resolve(reader.cancel()).catch(() => {}); } catch {} }
      reject(new Error("Timeout"));
    }, WARM_TIMEOUT_MS);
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
  await Promise.allSettled(OPTIONAL_SHELL.map(f => warmOne(cache, f)));
}
self.addEventListener("install", e => e.waitUntil((async () => {
  const cache = await caches.open(BUCKET);
  await Promise.all(FILES.map(async f => {
    const resp = await fetch(f, { cache: "reload" });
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
  const ctl = new AbortController(), timer = setTimeout(() => ctl.abort(), 3000);
  try {
    const init = { cache: fetchCache || "reload", signal: ctl.signal };
    if (req.credentials === "omit") init.credentials = "omit";
    const resp = await fetch(target || req, init);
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
      if (!reusable(js)) return new Response("", {status:503, statusText:"Offline"});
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
  const page = clean === root ? "./index.html" : clean === root + "map" ? "./map.html" : "";
  const shellPage = page || (clean === root + "index" ? "./index.html" : clean === root + "my-water" ? "./my-water.html" : clean === root + "read" ? "./read.html" : "");
  if (!shellPage && !/\.(?:html|css|js|webmanifest|svg|woff2?|webp|avif|png|jpe?g|geojson|json)$/i.test(url.pathname)) return;
  const allowCache = Boolean(shellPage) || !url.search;
  e.respondWith(networkFirst(e, req, shellPage || req, freshFeed(url.pathname) ? "no-store" : "reload", shellPage || req, allowCache));
});
