// R3 S1 Service Worker clean-URL, canonical public shell, and hardening regression suite.
// Run: node --test tests/test_r3_s1_sw.mjs
import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync } from "node:fs";
import test from "node:test";
import vm from "node:vm";

const SW_SRC = readFileSync(new URL("../site/sw.js", import.meta.url), "utf8");
const REQUIRED = JSON.parse(SW_SRC.match(/const FILES = (\[[\s\S]*?\]);/)[1]);
const WARM = JSON.parse(SW_SRC.match(/const OPTIONAL_SHELL = (\[[\s\S]*?\]);/)[1]);
const PUBLIC_CATALOGS = ["book_topics.json","dock_directory.json","hotspots.json","marine_areas.geojson",
  "places.geojson","rigs.json","runs.json","species.json","troll_zones.geojson","waters.json"].map(f=>"./data/"+f);
const ROOTS = ["https://site.test/", "https://site.test/SalishTides/"];

const ESSENTIAL_MY_WATER_ASSETS = [
  "./chart.css", "./chart.js", "./recon-reader.css", "./recon-reader.js", "./public-share.js",
  "./read.html", "./reader.css", "./reader.js", "./assets/field/pier.webp",
  "./chart-land.js", "./trip-pair.js", "./trip-pair.css",
  "./my-water.html",
  "./frame-bust.js",
  "./theme.js",
  "./tokens.css",
  "./directory.css",
  "./nav.css",
  "./my-water.css",
  "./field-banner.css",
  "./nav.js",
  "./my-water.js",
  "./icon.svg",
  "./fonts/inter-var.woff2",
  "./fonts/fraunces-700.woff2",
  "./fonts/jetbrains-mono-var.woff2",
  "./assets/field/net.webp",
  "./community.html",
  "./community.css",
  "./community.js"
];

test("offline manifest matches the ten approved route dependency graphs and a bounded set of local public catalogs", () => {
  const site = new URL("../site/", import.meta.url);
  const deps = new Set([...PUBLIC_CATALOGS, "./assets/home-chart.svg", "./assets/plates/manifest.json",
    "./assets/plates/facts.json", "./field-banner.css", "./fonts/jetbrains-mono-var.woff2"]);
  for (const file of ["index.html","map.html","read.html","book.html","community.html","my-water.html","gear.html","charters.html","terms.html","privacy.html","loader.js","tokens.css"]) {
    const source = readFileSync(new URL(file,site), "utf8");
    deps.add("./"+file);
    for(const [,dep] of source.matchAll(/["'](\.\/[\w./-]+\.(?:css|js|woff2|png|svg|webp|avif|webmanifest))["']/g)) {
      if (!["./analytics.js","./config.js"].includes(dep)) deps.add(dep);
    }
  }
  for (const f of readdirSync(new URL("assets/relief/",site))) if(f.endsWith(".webp")) deps.add("./assets/relief/"+f);
  const optional = f => /^\.\/(?:assets|data|rigs)\//.test(f);
  assert.deepEqual([...REQUIRED].sort(), [...deps].filter(f => !optional(f)).sort());
  assert.deepEqual([...WARM].sort(), [...deps].filter(optional).sort());
  assert.equal(REQUIRED.includes("./data/guides.json") || WARM.includes("./data/guides.json"), false, "guides.json must stay out of SW shell");
  const size = files => files.reduce((sum,f) => sum+statSync(new URL(f,site)).size,0);
  assert.ok(size(REQUIRED)<5*1024*1024, "critical assets must stay under 5 MiB");
  assert.ok(size([...deps])<10*1024*1024, "full public shell must stay under 10 MiB");
});

function createSwHarness(base = "https://site.test/", opts = {}) {
  const location = new URL("sw.js", base);
  const handlers = {};
  const stores = new Map();
  const calls = [];
  const eventsLog = [];
  const key = k => new URL(typeof k === "string" ? k : k.url, location).href;

  let online = true;
  let responder = opts.responder || ((req) => new Response("fresh:" + key(req), {
    status: 200,
    headers: { "Content-Type": "text/html; charset=utf-8" }
  }));

  const caches = {
    keys: async () => Array.from(stores.keys()),
    delete: async name => stores.delete(name),
    open: async name => {
      if (!stores.has(name)) stores.set(name, new Map());
      const m = stores.get(name);
      return {
        keys: async () => Array.from(m.keys(), u => new Request(u)),
        match: async k => m.get(key(k))?.clone(),
        put: async (k, v) => {
          if (v.status === 206) throw new TypeError("Cache.put rejects 206");
          if (opts.onPut) await opts.onPut(key(k), v);
          m.set(key(k), v.clone());
        },
        delete: async k => m.delete(key(k))
      };
    }
  };

  let claimCount = 0;
  let skipWaitingCount = 0;
  const self = {
    location,
    addEventListener: (name, fn) => { handlers[name] = fn; },
    skipWaiting: async () => { skipWaitingCount++; eventsLog.push("skipWaiting"); },
    clients: {
      claim: async () => {
        claimCount++;
        eventsLog.push("clients.claim");
        if (opts.onClaim) opts.onClaim();
      }
    }
  };

  async function fetch(input, init) {
    const reqObj = typeof input === "string" ? new Request(key(input), init) : new Request(input, init);
    const resolved = reqObj.url;
    calls.push({
      url: resolved,
      cache: init?.cache,
      credentials: reqObj.credentials,
      initCredentials: init?.credentials,
      signal: init?.signal
    });
    eventsLog.push("fetch:" + new URL(resolved).pathname);
    if (!online) throw new Error("offline");
    return responder(reqObj, init);
  }

  // Optional custom timers for fast deterministic deadline tests
  const setTimeoutFn = opts.setTimeout || setTimeout;
  const clearTimeoutFn = opts.clearTimeout || clearTimeout;

  vm.runInNewContext(SW_SRC, {
    self,
    location,
    URL,
    caches,
    fetch,
    Request,
    Response,
    Headers,
    AbortController,
    setTimeout: setTimeoutFn,
    clearTimeout: clearTimeoutFn
  }, { filename: "site/sw.js" });

  async function dispatch(name, request) {
    let response;
    let responded = false;
    const waits = [];
    handlers[name]({
      request,
      respondWith(p) { responded = true; response = p; },
      waitUntil(p) { waits.push(p); }
    });
    const res = responded ? await response : undefined;
    await Promise.all(waits);
    return { responded, res };
  }

  const bucketName = () => {
    const root = new URL("./", location).pathname;
    const scope = root === "/" ? "" : ":" + encodeURIComponent(root);
    return "st-shell-__BUILD__" + scope;
  };

  return {
    location,
    caches,
    stores,
    calls,
    eventsLog,
    bucketName,
    get claimCount() { return claimCount; },
    get skipWaitingCount() { return skipWaitingCount; },
    setOnline(v) { online = v; },
    setResponder(fn) { responder = fn; },
    install: () => dispatch("install"),
    activate: () => dispatch("activate"),
    get: (pathOrUrl, reqOpts) => dispatch("fetch", new Request(new URL(pathOrUrl, base).href, reqOpts)),
    bucketKeys() {
      const m = stores.get(bucketName());
      return m ? Array.from(m.keys()).sort() : [];
    }
  };
}

test("1. Preserves deployment SHELL stamp, all mandatory install FILES, and isolated scope cleanup", async () => {
  assert.ok(SW_SRC.includes('const SHELL = "st-shell-__BUILD__";'));
  assert.ok(REQUIRED.includes("./map-modes.js"));

  for (const base of ROOTS) {
    const h = createSwHarness(base);
    await h.install();
    assert.equal(h.calls.length, REQUIRED.length, "install must fetch exactly the mandatory FILES");
    assert.equal(h.skipWaitingCount, 1);
    assert.deepEqual(
      h.calls.map(c => new URL(c.url).pathname.slice(new URL(base).pathname.length)).sort(),
      REQUIRED.map(f => f.slice(2)).sort()
    );
    assert.ok(h.calls.every(c => c.cache === "no-cache" && c.credentials === "omit"));

    const current = h.bucketName();
    const staleSameScope = current.replace("__BUILD__", "oldsha99");
    const otherScope = base.endsWith("/SalishTides/")
      ? "st-shell-oldsha99"
      : "st-shell-oldsha99:%2FSalishTides%2F";
    const neighborScope = "st-shell-oldsha99:%2Fneighbor%2F";
    const unrelated = "third-party-cache-v1";
    for (const k of [staleSameScope, otherScope, neighborScope, unrelated]) {
      await h.caches.open(k);
    }

    await h.activate();
    assert.equal(h.claimCount, 1);
    const remaining = (await h.caches.keys()).sort();
    assert.deepEqual(remaining, [current, neighborScope, otherScope, unrelated].sort());
  }
});

test("2. Exact scoped clean & .html aliases normalize to ONE canonical query-free key across BOTH roots", async () => {
  for (const base of ROOTS) {
    const h = createSwHarness(base);
    // Install alone must suffice, even if the user never visited the route.
    await h.install();

    h.setOnline(false);

    const groups = [
      {
        canonical: new URL("./index.html", base).href,
        variants: ["./", "./index", "./index.html", "./?x=1", "./index?x=1", "./index.html?x=1"]
      },
      {
        canonical: new URL("./map.html", base).href,
        variants: ["./map", "./map.html", "./map?area=edmonds", "./map.html?area=edmonds"]
      },
      {
        canonical: new URL("./my-water.html", base).href,
        variants: ["./my-water", "./my-water.html", "./my-water?x=1", "./my-water.html?x=1"]
      }
    ];

    for (const route of ["read", "book", "community", "gear", "charters", "terms", "privacy"]) {
      const variants = ["./"+route, "./"+route+".html", "./"+route+"?area=edmonds", "./"+route+".html?from_map=1#ch-lakes"];
      if (route === "community") variants.push("./dock", "./dock.html", "./dock?area=edmonds", "./dock.html?area=edmonds");
      groups.push({canonical: new URL("./"+route+".html", base).href, variants});
    }
    for (const g of groups) {
      for (const variant of g.variants) {
        const { responded, res } = await h.get(variant);
        assert.equal(responded, true, `${base} ${variant} must be intercepted`);
        assert.equal(res.status, 200, `${base} ${variant} must serve 200 offline`);
        assert.equal(res.headers.get("x-st-from-cache"), "1", `${variant} must carry x-st-from-cache`);
        assert.equal(res.headers.get("X-Salish-Cached"), "1", `${variant} must carry X-Salish-Cached`);
        assert.equal(await res.text(), "fresh:" + g.canonical, `${variant} must serve canonical body`);
      }
    }

    // Verify ONLY ONE canonical query-free key exists per page in cache storage
    const htmlKeys = h.bucketKeys().filter(k => k.endsWith(".html"));
    assert.deepEqual(htmlKeys, groups.map(g => g.canonical).sort());
  }
});

test("3. Optional activation warming populates my-water.html + bounded essential shell (no analytics, no live feeds) on BOTH roots", async () => {
  for (const base of ROOTS) {
    const h = createSwHarness(base);
    await h.install();
    await h.activate();

    // Verify zero analytics or live feed URLs were requested during install/activate
    assert.ok(h.calls.every(c => !/analytics\.js|config\.js/i.test(c.url)));
    assert.deepEqual(h.calls.filter(c=>c.url.includes("/data/")).map(c=>c.url).sort(),
      PUBLIC_CATALOGS.map(path=>new URL(path,base).href).sort(), "only public catalogs, never live feeds");
    assert.deepEqual(h.calls.slice(REQUIRED.length).map(c=>c.url).sort(), WARM.map(f=>new URL(f,base).href).sort());
    h.setOnline(false);

    // Cold offline navigation to clean /my-water and /my-water?x=1 works without prior user visit
    for (const nav of ["./my-water", "./my-water?x=1", "./my-water.html", "./read.html?from_map=1&date=2026-12-29#ch-lakes"]) {
      const { responded, res } = await h.get(nav);
      assert.equal(responded, true);
      assert.equal(res.status, 200, `${base} ${nav} must be ready offline after activate`);
      assert.equal(res.headers.get("x-st-from-cache"), "1");
      assert.equal(res.headers.get("X-Salish-Cached"), "1");
    }

    // All bounded essential local shell assets for my-water plus Alpha guides.js & troll_zones.geojson are present offline
    for (const asset of [...ESSENTIAL_MY_WATER_ASSETS, "./guides.js", "./data/troll_zones.geojson"]) {
      const { responded, res } = await h.get(asset);
      assert.equal(responded, true);
      assert.equal(res.status, 200, `${base} ${asset} should be warmed offline`);
      assert.equal(res.headers.get("x-st-from-cache"), "1");
      assert.equal(res.headers.get("X-Salish-Cached"), "1");
    }

    // Analytics & live feeds are NOT warmed offline (offline miss controls -> 503)
    for (const excluded of ["./analytics.js", "./config.js", "./data/boot.json", "./data/predictions.json"]) {
      const { responded, res } = await h.get(excluded);
      assert.equal(responded, true);
      assert.equal(res.status, 503, `${base} ${excluded} must NOT be warmed by activate`);
    }
  }
});

test("4. Offline miss controls, sibling pages, and out-of-scope paths", async () => {
  for (const base of ROOTS) {
    // Empty cache (neither installed nor warmed) -> offline misses return 503
    const hEmpty = createSwHarness(base);
    hEmpty.setOnline(false);
    for (const p of ["./", "./index", "./map", "./my-water", "./my-water?x=1", "./my-water.html", "./book.html", "./data/missing.json"]) {
      const { responded, res } = await hEmpty.get(p);
      assert.equal(responded, true, `${p} intercepted`);
      assert.equal(res.status, 503, `${p} must return 503 Offline when cache is empty`);
    }

    // Sibling clean URLs NOT in the exact alias list bypass SW cleanly
    const h = createSwHarness(base);
    await h.install();
    await h.activate();
    for (const nonAlias of ["./book-extra", "./charters-extra", "./derbies", "./my-water/sub", "./my-water-extra", "./map/sub", "./index/sub"]) {
      const { responded } = await h.get(nonAlias);
      assert.equal(responded, false, `${base} ${nonAlias} must bypass SW`);
    }

    // Sibling .html pages remain isolated from canonical aliases
    await h.get("./book.html");
    await h.get("./charters.html");
    h.setOnline(false);
    const { res: bookRes } = await h.get("./book.html");
    assert.equal(bookRes.status, 200);
    assert.equal(await bookRes.text(), "fresh:" + new URL("./book.html", base).href);
    const { res: mwRes } = await h.get("./my-water");
    assert.equal(await mwRes.text(), "fresh:" + new URL("./my-water.html", base).href);
  }

  // Root-scoped paths outside /SalishTides/ bypass the /SalishTides/ SW
  const hSub = createSwHarness("https://site.test/SalishTides/");
  for (const outside of ["https://site.test/my-water", "https://site.test/map", "https://site.test/other-app/my-water.html"]) {
    const { responded } = await hSub.get(outside);
    assert.equal(responded, false, `${outside} outside /SalishTides/ must bypass SW`);
  }
});

test("5. Network-first replacement on verified 200 and query-dependent responses never poison cache", async () => {
  for (const base of ROOTS) {
    let version = 1;
    const h = createSwHarness(base, {
      responder: (req) => {
        const u = new URL(req.url);
        if (u.search) return new Response("query-dependent:" + u.search, { status: 200 });
        return new Response(`shell-v${version}:${u.pathname}`, {
          status: 200,
          headers: { "Content-Type": "text/html", ETag: `v${version}` }
        });
      }
    });

    await h.install();
    await h.activate();

    // Online request to /my-water?x=1 fetches query-free canonical shell and updates cache to v2
    version = 2;
    const { res: live } = await h.get("./my-water?x=1");
    assert.equal(live.status, 200);
    assert.equal(live.headers.has("x-st-from-cache"), false, "live response must not have x-st-from-cache");
    assert.equal(live.headers.has("X-Salish-Cached"), false, "live response must not have X-Salish-Cached");
    assert.equal(await live.text(), `shell-v2:${new URL("./my-water.html", base).pathname}`);

    // Offline request to clean /my-water, /my-water.html, and /my-water?y=2 all get replaced v2 shell
    h.setOnline(false);
    for (const p of ["./my-water", "./my-water.html", "./my-water?y=2"]) {
      const { res: off } = await h.get(p);
      assert.equal(off.status, 200);
      assert.equal(off.headers.get("x-st-from-cache"), "1");
      assert.equal(off.headers.get("X-Salish-Cached"), "1");
      assert.equal(off.headers.get("etag"), "v2");
      assert.equal(await off.text(), `shell-v2:${new URL("./my-water.html", base).pathname}`);
    }

    // Approved privacy shell normalizes query-free offline (no query-keyed cache entry), while non-shell query requests (e.g. /derbies.html?q=secret, /data/boot.json?token=1) NEVER enter cache
    h.setOnline(true);
    const { res: okPrivacy } = await h.get("./privacy.html");
    assert.equal(okPrivacy.status, 200);
    assert.equal(await okPrivacy.text(), `shell-v2:${new URL("./privacy.html", base).pathname}`);
    const { res: qDerbies } = await h.get("./derbies.html?q=secret");
    assert.equal(qDerbies.status, 200);
    assert.equal(await qDerbies.text(), "query-dependent:?q=secret");
    const { res: qData } = await h.get("./data/boot.json?token=1");
    assert.equal(qData.status, 200);
    assert.equal(await qData.text(), "query-dependent:?token=1");
    assert.ok(h.bucketKeys().every(k => !k.includes("?")), "NO query-keyed entry may exist in cache");

    h.setOnline(false);
    for (const pPriv of ["./privacy.html", "./privacy.html?q=secret", "./privacy?q=secret"]) {
      const { res: offPriv } = await h.get(pPriv);
      assert.equal(offPriv.status, 200, `${pPriv} must serve canonical offline privacy shell`);
      assert.equal(offPriv.headers.get("x-st-from-cache"), "1");
      assert.equal(offPriv.headers.get("X-Salish-Cached"), "1");
      assert.equal(await offPriv.text(), `shell-v2:${new URL("./privacy.html", base).pathname}`);
    }
    assert.equal((await h.get("./derbies.html?q=secret")).res.status, 503);
    assert.equal((await h.get("./data/boot.json?token=1")).res.status, 503);
  }
});

test("6. Rejects personalized, credentialed/auth, private, no-store, Vary-incompatible, opaque, cross-origin, redirected, and non-200 responses", async () => {
  // Request-side bypasses (never call respondWith, fetch, or caches)
  const hBypass = createSwHarness("https://site.test/SalishTides/");
  const bypassed = [
    ["./my-water", { headers: { Range: "bytes=0-15" } }],
    ["./my-water.html", { headers: { Authorization: "Bearer tok" } }],
    ["./my-water", { headers: { Cookie: "session=abc" } }],
    ["./my-water", { cache: "no-store" }],
    ["./my-water", { headers: { "Cache-Control": "private" } }],
    ["./my-water", { headers: { "Cache-Control": "no-store" } }],
    ["./my-water", { method: "POST" }],
    ["./data/emergency.json", {}],
    ["./data/emergency_rules.json", {}],
    ["./data/emergency-rules.json", {}],
    ["./data/shellfish.json", {}],
    ["./data/shellfish_zones.geojson", {}],
    ["./tiles/depth_bands.pmtiles", { headers: { Range: "bytes=0-3" } }],
    ["https://evil.example/my-water", {}]
  ];
  for (const [p, opts] of bypassed) {
    const { responded } = await hBypass.get(p, opts);
    assert.equal(responded, false, `request ${p} (${JSON.stringify(opts)}) must bypass SW`);
  }
  assert.equal(hBypass.calls.length, 0);
  assert.equal(hBypass.stores.size, 0);

  // Response-side poisoning rejections: none of these may enter or survive in cache
  const badResponses = [
    ["HTTP 206 partial", () => new Response("part", { status: 206 })],
    ["Content-Range on 200", () => new Response("part", { status: 200, headers: { "Content-Range": "bytes 0-3/8" } })],
    ["Cache-Control: no-store", () => new Response("secret", { status: 200, headers: { "Cache-Control": "max-age=60, no-store" } })],
    ["Cache-Control: private", () => new Response("secret", { status: 200, headers: { "Cache-Control": 'private="Set-Cookie"' } })],
    ["Vary: Cookie", () => new Response("secret", { status: 200, headers: { Vary: "Accept-Encoding, Cookie" } })],
    ["Vary: Authorization", () => new Response("secret", { status: 200, headers: { Vary: "Authorization" } })],
    ["Vary: *", () => new Response("secret", { status: 200, headers: { Vary: "*" } })],
    ["Set-Cookie", () => new Response("secret", { status: 200, headers: { "Set-Cookie": "sid=1; Secure" } })],
    ["redirected response", () => {
      const r = new Response("redir", { status: 200 });
      Object.defineProperty(r, "redirected", { value: true });
      return r;
    }],
    ["opaque response", () => {
      const r = new Response("op", { status: 200 });
      Object.defineProperty(r, "type", { value: "opaque" });
      return r;
    }],
    ["opaqueredirect response", () => {
      const r = new Response("op", { status: 200 });
      Object.defineProperty(r, "type", { value: "opaqueredirect" });
      return r;
    }],
    ["cors response", () => {
      const r = new Response("cors", { status: 200 });
      Object.defineProperty(r, "type", { value: "cors" });
      return r;
    }],
    ["cross-origin resp.url", () => {
      const r = new Response("xorigin", { status: 200 });
      Object.defineProperty(r, "url", { value: "https://other.test/my-water.html" });
      return r;
    }],
    ["HTTP 404", () => new Response("missing", { status: 404 })],
    ["HTTP 500", () => new Response("err", { status: 500 })]
  ];

  for (const [label, makeResp] of badResponses) {
    const h = createSwHarness("https://site.test/");
    await h.get("./my-water"); // seed valid public shell first
    h.setResponder(makeResp);
    await h.get("./my-water");
    h.setOnline(false);
    const replay = await h.get("./my-water");
    assert.equal(replay.res.status, 503, `${label} must not enter or poison public cache`);
  }
});

test("7. Preserves explicit stocking.json no-store fetch mode with offline fallback provenance", async () => {
  const h = createSwHarness("https://site.test/SalishTides/", {
    responder: () => new Response('{"status":"ok","waters":[]}', {
      status: 200,
      headers: { "Content-Type": "application/json" }
    })
  });
  const live = await h.get("./data/stocking.json");
  assert.equal(live.responded, true);
  assert.equal(live.res.status, 200);
  assert.equal(h.calls.at(-1).cache, "no-store", "stocking.json must use explicit no-store fetch cache mode");
  assert.equal(live.res.headers.has("x-st-from-cache"), false);

  h.setOnline(false);
  const off = await h.get("./data/stocking.json");
  assert.equal(off.res.status, 200);
  assert.equal(off.res.headers.get("x-st-from-cache"), "1");
  assert.equal(off.res.headers.get("X-Salish-Cached"), "1");
});

test("8. Optional activation warming never delays clients.claim() and never fails activate on timeout or errors", async () => {
  // Case A: All optional warm fetches hang forever -> clients.claim() fires BEFORE any warm fetch,
  // per-fetch deadlines fire in parallel (with AbortController aborted), and activate resolves cleanly.
  let abortedCount = 0;
  let warmFetchesStarted = 0;
  let claimedBeforeAnyWarmFetch = false;
  const scheduledTimeouts = [];

  const hTimeout = createSwHarness("https://site.test/", {
    setTimeout(fn, ms) {
      scheduledTimeouts.push(ms);
      // Run deadlines fast (4ms) so unit test stays fast while exercising real async timeout path
      return setTimeout(fn, Math.min(ms, 4));
    },
    onClaim() {
      claimedBeforeAnyWarmFetch = (warmFetchesStarted === 0);
    },
    responder: (_req, init) => {
      warmFetchesStarted++;
      return new Promise((_resolve, reject) => {
        if (init?.signal) {
          init.signal.addEventListener("abort", () => {
            abortedCount++;
            reject(new Error("aborted"));
          }, { once: true });
        }
      });
    }
  });

  const t0 = Date.now();
  await hTimeout.activate();
  const elapsed = Date.now() - t0;

  assert.equal(hTimeout.claimCount, 1, "clients.claim() must execute during activate");
  assert.equal(claimedBeforeAnyWarmFetch, true, "optional warming must NEVER delay clients.claim()");
  assert.equal(warmFetchesStarted, WARM.length, "only bounded OPTIONAL_SHELL assets fetched");
  assert.equal(abortedCount, WARM.length, "every hung optional warm fetch must hit its per-fetch AbortController deadline");
  assert.ok(scheduledTimeouts.every(ms => ms > 0 && ms <= 2500), "per-fetch warm deadlines must be tightly bounded");
  assert.ok(elapsed < 500, `parallel per-fetch deadlines must resolve promptly (took ${elapsed}ms)`);

  // Case B: Optional warm fetches ignore signal AND return errors / 500 / private -> activate still succeeds cleanly and cache stays unpoisoned
  const hFail = createSwHarness("https://site.test/SalishTides/", {
    setTimeout(fn, ms) { return setTimeout(fn, Math.min(ms, 4)); },
    responder: (req) => {
      const p = new URL(req.url).pathname;
      if (p.endsWith("pier.webp")) return new Promise(() => {}); // ignores signal completely
      if (p.endsWith("net.webp")) return new Response("private", { status: 200, headers: { "Cache-Control": "private" } });
      if (p.endsWith("salmon.webp")) return new Response("err", { status: 500 });
      if (p.endsWith("tackle.webp")) throw new Error("network boom");
      return new Response("ok:" + p, { status: 200 });
    }
  });

  await assert.doesNotReject(() => hFail.activate(), "activate must never fail when optional warming errors or times out");
  assert.equal(hFail.claimCount, 1);

  hFail.setOnline(false);
  // Failed / timed-out / private items did not poison cache
  assert.equal((await hFail.get("./assets/field/pier.webp")).res.status, 503);
  assert.equal((await hFail.get("./assets/field/net.webp")).res.status, 503);
  assert.equal((await hFail.get("./assets/field/salmon.webp")).res.status, 503);
  assert.equal((await hFail.get("./assets/field/tackle.webp")).res.status, 503);
  // Healthy sibling assets that succeeded during the same activate ARE cached
  assert.equal((await hFail.get("./assets/field/seam.webp")).res.status, 200);
});

test("9. Atlas #1: offline my-water requires cached reusable my-water.js (returns 503 instead of broken HTML when absent)", async () => {
  for (const base of ROOTS) for (const script of ["./my-water.js","./trip-pair.js"]) {
    // Negative case A: required JS returns 503 during install while my-water.html returns 200
    let failJs = true;
    const h = createSwHarness(base, {
      responder: (req) => {
        const p = new URL(req.url).pathname;
        if (p.endsWith(script.slice(1)) && failJs) {
          return new Response("", { status: 503, statusText: "Service Unavailable" });
        }
        return new Response('<p id="mwEmpty">No waypoints yet.</p>', {
          status: 200,
          headers: { "Content-Type": p.endsWith(".js") ? "text/javascript" : "text/html" }
        });
      }
    });

    await assert.rejects(h.install(), /Invalid shell response/);
    assert.equal(h.skipWaitingCount, 0);
    failJs = false;
    await h.install();
    const cache = await h.caches.open(h.bucketName());
    await cache.delete(script);
    await h.activate();
    h.setOnline(false);

    for (const variant of ["./my-water", "./my-water.html", "./my-water?x=1", "./my-water.html?x=1"]) {
      const { responded, res } = await h.get(variant);
      assert.equal(responded, true);
      assert.equal(res.status, 503, `${base} ${variant} must return 503 Offline when my-water.js is missing from cache`);
      assert.equal(await res.text(), "", `${base} ${variant} must not serve broken "No waypoints yet" HTML`);
    }

    // Positive recovery: online load of my-water.js succeeds -> offline my-water works across all aliases
    failJs = false;
    h.setOnline(true);
    assert.equal((await h.get(script)).res.status, 200);
    h.setOnline(false);

    for (const variant of ["./my-water", "./my-water.html", "./my-water?x=1", "./my-water.html?x=1"]) {
      const { res } = await h.get(variant);
      assert.equal(res.status, 200, `${base} ${variant} must serve 200 offline once my-water.js is cached`);
      assert.equal(res.headers.get("x-st-from-cache"), "1");
      assert.equal(res.headers.get("X-Salish-Cached"), "1");
    }

    // Negative case B: evicted script replaced with a private response, then fetched online.
    await cache.put(script, new Response("private",{headers:{"Cache-Control":"private"}}));
    assert.equal((await h.get("./my-water")).res.status, 503);
    await cache.delete(script);
    h.setOnline(true);
    h.setResponder(() => new Response("private", {headers: {"Cache-Control": "private"}}));
    await h.get(script);
    h.setOnline(false);
    assert.equal((await h.get("./my-water")).res.status, 503, `${base} /my-water must return 503 after my-water.js eviction`);
    assert.equal((await h.get("./my-water.html")).res.status, 503, `${base} /my-water.html must return 503 after my-water.js eviction`);
  }
});

test("10. Atlas #2: optional warming 1500ms deadline bounds full body consumption + cache.put() and aborts controller on stall", async () => {
  for (const base of ROOTS) {
    let bodyStallAborted = false;
    let bodyStreamCancelled = false;
    let putStallAborted = false;
    let releaseLatePut = null;
    const deadlineMs = [];

    const h = createSwHarness(base, {
      setTimeout(fn, ms) {
        deadlineMs.push(ms);
        return setTimeout(fn, Math.min(ms, 20));
      },
      onPut: async (url) => {
        if (url.endsWith("/net.webp")) {
          // Simulate a stalled cache.put() write that only finishes AFTER deadline
          await new Promise((resolve) => { releaseLatePut = resolve; });
        }
      },
      responder: (req, init) => {
        const p = new URL(req.url).pathname;
        if (p.endsWith("/pier.webp")) {
          if (init?.signal) {
            init.signal.addEventListener("abort", () => { bodyStallAborted = true; }, { once: true });
          }
          // Headers resolve immediately with HTTP 200, body stream stalls indefinitely
          const stalled = new ReadableStream({
            start() {},
            cancel() { bodyStreamCancelled = true; }
          });
          return new Response(stalled, { status: 200, headers: { "Content-Type": "text/html" } });
        }
        if (p.endsWith("/net.webp")) {
          if (init?.signal) {
            init.signal.addEventListener("abort", () => { putStallAborted = true; }, { once: true });
          }
          return new Response("/* css */", { status: 200, headers: { "Content-Type": "text/css" } });
        }
        return new Response("ok:" + p, { status: 200 });
      }
    });

    const t0 = Date.now();
    await h.activate();
    const elapsed = Date.now() - t0;

    assert.equal(h.claimCount, 1);
    assert.ok(deadlineMs.every(ms => ms === 1500), "per-fetch optional warm deadline must be 1500ms");
    assert.ok(elapsed < 500, `${base} activate must not hang on stalled body or cache.put (took ${elapsed}ms)`);
    assert.equal(bodyStallAborted, true, `${base} stalled body must trigger controller.abort() at deadline`);
    assert.equal(bodyStreamCancelled, true, `${base} stalled body ReadableStream must be cancelled at deadline`);
    assert.equal(putStallAborted, true, `${base} stalled cache.put must trigger controller.abort() at deadline`);

    // Release late put if held, then verify stalled body asset never entered cache while healthy assets succeeded
    if (releaseLatePut) releaseLatePut();
    await new Promise(r => setTimeout(r, 10));

    h.setOnline(false);
    assert.equal((await h.get("./assets/field/pier.webp")).res.status, 503, `${base} timed-out pier.webp must not be cached`);
    assert.equal((await h.get("./assets/field/salmon.webp")).res.status, 200, `${base} healthy sibling assets/field/salmon.webp must still be warmed`);
    assert.equal((await h.get("./assets/field/tackle.webp")).res.status, 200, `${base} healthy sibling assets/field/tackle.webp must still be warmed`);
  }
});

test("11. Atlas #3: canonical public shell fetch preserves credentials 'omit' (never elevates omit -> same-origin)", async () => {
  for (const base of ROOTS) {
    const h = createSwHarness(base);

    // Negative / invariant check: credentials: "omit" on every canonical clean/.html/query alias stays "omit"
    const canonicalVariants = [
      "./", "./index", "./index.html", "./index?x=1",
      "./map", "./map.html", "./map?area=edmonds",
      "./my-water", "./my-water.html", "./my-water?x=1", "./my-water.html?x=1"
    ];
    for (const p of canonicalVariants) {
      const { responded, res } = await h.get(p, { credentials: "omit" });
      assert.equal(responded, true);
      assert.equal(res.status, 200);
      const call = h.calls.at(-1);
      assert.equal(call.credentials, "omit", `${base} ${p} must NEVER elevate credentials "omit" to "${call.credentials}"`);
      assert.equal(call.initCredentials, "omit", `${base} ${p} must explicitly pass credentials: "omit"`);
    }

    // Positive control: default same-origin requests remain "same-origin"
    for (const p of ["./", "./map", "./my-water"]) {
      await h.get(p, { credentials: "same-origin" });
      const call = h.calls.at(-1);
      assert.equal(call.credentials, "same-origin", `${base} ${p} same-origin request remains same-origin`);
    }

    // Optional activation warming also uses credentials: "omit"
    const beforeWarm = h.calls.length;
    await h.activate();
    const warmCalls = h.calls.slice(beforeWarm);
    assert.equal(warmCalls.length, WARM.length);
    assert.ok(warmCalls.every(c => c.credentials === "omit"), `${base} optional warming must use credentials: "omit"`);
  }
});

test("a cold static request has no artificial startup timer and the installed MapLibre file is served without network", async () => {
  const timers = [];
  const h = createSwHarness(ROOTS[1], {
    setTimeout(fn,ms) { timers.push(ms); return setTimeout(fn,ms); },
  });
  const asset = "./vendor/maplibre-gl.js";
  assert.equal((await h.get(asset)).res.status,200);
  assert.equal(h.calls.length,1);
  assert.equal(h.calls[0].signal,undefined);
  assert.deepEqual(timers,[]);
  assert.equal((await h.get(asset)).res.headers.get("X-Salish-Cached"),"1");
  assert.equal(h.calls.length,1);
  await h.get("./map");
  assert.ok(timers[0] >= 8000);
});
