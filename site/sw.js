// Public app files only. The deployment pipeline stamps SHELL with the build SHA.
const SHELL = "st-shell-__BUILD__";
const FILES = ["./index.html", "./map.html", "./app.css", "./fetch.js", "./app.js"];
const root = new URL("./", self.location).pathname, scope = root === "/" ? "" : ":" + encodeURIComponent(root);
const BUCKET = SHELL + scope;
const restricted = r => /\b(?:no-store|private)\b/i.test(r.headers.get("Cache-Control") || "");
const reusable = r => r && r.status === 200 && !r.redirected && !restricted(r) && !r.headers.has("Content-Range");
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
})()));
async function networkFirst(e, req, key) {
  const ctl = new AbortController(), timer = setTimeout(() => ctl.abort(), 3000);
  try {
    const resp = await fetch(req, { cache: "reload", signal: ctl.signal });
    const copy = reusable(resp) && !/\b(?:cookie|authorization)\b/i.test(resp.headers.get("Vary") || "") ? resp.clone() : null;
    e.waitUntil(caches.open(BUCKET).then(c => copy ? c.put(key, copy) : c.delete(key)).catch(() => {}));
    return resp;
  } catch (err) {
    if (req.signal.aborted) throw err;
    const hit = await caches.open(BUCKET).then(c => c.match(key)).catch(() => null);
    if (!reusable(hit)) return new Response("", {status:503, statusText:"Offline"});
    const headers = new Headers(hit.headers); headers.set("x-st-from-cache", "1");
    return new Response(hit.body, {headers});
  } finally { clearTimeout(timer); }
}
self.addEventListener("fetch", e => {
  const req = e.request, url = new URL(req.url), clean = url.pathname.replace(/\.html$/, "");
  if (req.method !== "GET" || url.origin !== location.origin || !url.pathname.startsWith(root) ||
      req.headers.has("Range") || req.headers.has("Authorization") || req.cache === "no-store" || restricted(req)) return;
  const page = clean === root ? "./index.html" : clean === root + "map" ? "./map.html" : "";
  if (!page && !/\.(?:html|css|js|webmanifest|svg|woff2?|webp|avif|png|jpe?g|geojson|json)$/i.test(url.pathname)) return;
  e.respondWith(networkFirst(e, req, page || req));
});
