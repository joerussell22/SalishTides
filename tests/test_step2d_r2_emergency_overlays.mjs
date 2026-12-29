import test from "node:test";
import assert from "node:assert/strict";
import vm from "node:vm";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(__dirname, "..");

const EMERGENCY_SRC = readFileSync(resolve(ROOT, "site/emergency.js"), "utf8");
const OVERLAYS_SRC = readFileSync(resolve(ROOT, "site/overlays.js"), "utf8");

const START_MS = Date.parse("2026-12-28T18:00:00Z");
const HASH = "sha256:" + "a".repeat(64);
const MINUTE = 60 * 1000;
const UNAVAILABLE_COPY = "Emergency status unavailable \u2014 check WDFW Emergency Rules \u2197 now";
const SHELL_UNKNOWN = "Status unknown \u00b7 Check WA DOH today";
const SHELL_OPEN = "No biotoxin closure listed";

function makeEmitter() {
  const map = Object.create(null);
  return {
    addEventListener(type, fn) {
      (map[type] = map[type] || []).push(fn);
    },
    dispatch(type, evt = { type }) {
      for (const fn of map[type] || []) fn(evt);
    }
  };
}

function deferred() {
  let resolveFn, rejectFn;
  const promise = new Promise((res, rej) => {
    resolveFn = res;
    rejectFn = rej;
  });
  return { promise, resolve: resolveFn, reject: rejectFn };
}

function makeOkResponse(payload) {
  return {
    status: 200,
    ok: true,
    redirected: false,
    headers: new Map(),
    json: async () => JSON.parse(JSON.stringify(payload))
  };
}

function makeFailResponse(status = 500) {
  return {
    status,
    ok: false,
    redirected: false,
    headers: new Map(),
    json: async () => ({ error: "server error" })
  };
}

function makeFeed(notices, nowMs, overrides = {}) {
  const iso = new Date(nowMs).toISOString().replace(/\.\d+Z$/, "Z");
  return {
    status: "ok",
    coverage: "advisory_only",
    feed_url: "https://wdfw.wa.gov/fishing/regulations/emergency-rules/rss",
    fetched_ok_at: iso,
    snapshot_hash: HASH,
    notices,
    ...overrides
  };
}

function makeNotice(overrides = {}) {
  return {
    guid: "ma10-emergency-1",
    title: "Marine Area 10 emergency salmon closure",
    link: "https://wdfw.wa.gov/fishing/regulations/emergency-rules/ma10-emergency-1",
    pub_date: "2026-12-28T18:00:00Z",
    hash: "sha256:" + "b".repeat(64),
    effective_start: "2026-12-01",
    effective_end: "2026-12-31",
    scope: {
      unit_ids: ["ma:10"],
      water_ids: [],
      reach_ids: [],
      sub_area_ids: [],
      marine_area_codes: ["10"],
      wsr_numbers: [],
      scope_level: "marine_area",
      unresolved: false
    },
    flags: { units: ["ma:10"], species: ["chinook"] },
    ...overrides
  };
}

function makeUnrelatedNotice() {
  return makeNotice({
    guid: "ma13-unrelated-1",
    title: "Marine Area 13 routine rule notice",
    link: "https://wdfw.wa.gov/fishing/regulations/emergency-rules/ma13-unrelated-1",
    scope: {
      unit_ids: ["ma:13"],
      water_ids: [],
      reach_ids: [],
      sub_area_ids: [],
      marine_area_codes: ["13"],
      wsr_numbers: [],
      scope_level: "marine_area",
      unresolved: false
    },
    flags: { units: ["ma:13"], species: ["coho"] }
  });
}

function makeFakeCard({ answerText = "Open for coho", connected = true } = {}) {
  const host = { innerHTML: "" };
  const classes = new Set();
  const ans = {
    textContent: answerText,
    classList: {
      toggle(name, force) {
        if (force) classes.add(name);
        else classes.delete(name);
      },
      contains(name) { return classes.has(name); }
    }
  };
  const rootEl = {
    isConnected: connected,
    querySelector(sel) {
      if (sel === "[data-rb-emergency-host]") return host;
      if (sel === "[data-rb-answer]") return ans;
      return null;
    }
  };
  return { rootEl, host, ans };
}

function createFakeTimers() {
  let nextId = 1;
  const timeouts = new Map();
  const intervals = new Map();
  let nowOffset = 0;

  function setTimeoutFn(fn, ms = 0) {
    const id = nextId++;
    timeouts.set(id, { fn, at: nowOffset + Math.max(0, Number(ms) || 0) });
    return id;
  }
  function clearTimeoutFn(id) {
    timeouts.delete(id);
  }
  function setIntervalFn(fn, ms = 0) {
    const id = nextId++;
    intervals.set(id, { fn, ms });
    return id;
  }
  function clearIntervalFn(id) {
    intervals.delete(id);
  }
  function advanceTimeouts(ms) {
    nowOffset += ms;
    const due = [];
    for (const [id, entry] of timeouts.entries()) {
      if (entry.at <= nowOffset) due.push([id, entry]);
    }
    due.sort((a, b) => a[1].at - b[1].at);
    for (const [id, entry] of due) {
      if (timeouts.has(id)) {
        timeouts.delete(id);
        entry.fn();
      }
    }
  }
  return {
    timeouts,
    intervals,
    setTimeout: setTimeoutFn,
    clearTimeout: clearTimeoutFn,
    setInterval: setIntervalFn,
    clearInterval: clearIntervalFn,
    advanceTimeouts
  };
}

function createEmergencyHarness({ initialOnline = true, fetchImpl } = {}) {
  let nowMs = START_MS;
  const RealDate = Date;
  class FakeDate extends RealDate {
    constructor(...args) {
      super(...(args.length ? args : [nowMs]));
    }
    static now() { return nowMs; }
  }

  const timers = createFakeTimers();
  const winEvents = makeEmitter();
  const docEvents = makeEmitter();
  const navigator = { onLine: initialOnline };
  const doc = {
    visibilityState: "visible",
    get hidden() { return this.visibilityState === "hidden"; },
    addEventListener: docEvents.addEventListener
  };

  let abortCount = 0;
  class SpyAbortController {
    constructor() {
      this.signal = { aborted: false, listeners: [], addEventListener(t, fn) { this.listeners.push(fn); } };
    }
    abort() {
      if (!this.signal.aborted) {
        this.signal.aborted = true;
        abortCount++;
        for (const fn of this.signal.listeners) fn();
      }
    }
  }

  const windowObj = {
    document: doc,
    navigator,
    addEventListener: winEvents.addEventListener,
    setTimeout: timers.setTimeout,
    clearTimeout: timers.clearTimeout,
    setInterval: timers.setInterval,
    clearInterval: timers.clearInterval,
    AbortController: SpyAbortController
  };

  const ctx = {
    window: windowObj,
    globalThis: windowObj,
    document: doc,
    navigator,
    fetch: fetchImpl,
    URL,
    Intl,
    Date: FakeDate,
    Promise,
    console,
    setTimeout: timers.setTimeout,
    clearTimeout: timers.clearTimeout,
    setInterval: timers.setInterval,
    clearInterval: timers.clearInterval,
    AbortController: SpyAbortController
  };
  vm.runInNewContext(EMERGENCY_SRC, ctx, { filename: "site/emergency.js" });

  async function flush(n = 8) {
    for (let i = 0; i < n; i++) await new Promise((r) => setImmediate(r));
  }

  return {
    api: windowObj.SalishEmergency,
    window: windowObj,
    navigator,
    timers,
    getAbortCount: () => abortCount,
    now: () => nowMs,
    async advanceMs(ms) {
      nowMs += ms;
      timers.advanceTimeouts(ms);
      await flush();
    },
    flush,
    goOffline() {
      navigator.onLine = false;
      winEvents.dispatch("offline");
    },
    async reconnect({ dualEvent = true } = {}) {
      navigator.onLine = true;
      winEvents.dispatch("online");
      if (dualEvent) winEvents.dispatch("salish:online");
      await flush();
    }
  };
}

function createOverlaysHarness({ initialZones, initialMeta, fetchImpl } = {}) {
  let nowMs = START_MS;
  const RealDate = Date;
  class FakeDate extends RealDate {
    constructor(...args) {
      super(...(args.length ? args : [nowMs]));
    }
    static now() { return nowMs; }
  }

  const timers = createFakeTimers();
  const win = makeEmitter();
  const doc = makeEmitter();
  const navigator = { onLine: true };
  let abortCount = 0;
  class SpyAbortController {
    constructor() {
      this.signal = { aborted: false, listeners: [], addEventListener(t, fn) { this.listeners.push(fn); } };
    }
    abort() {
      if (!this.signal.aborted) {
        this.signal.aborted = true;
        abortCount++;
        for (const fn of this.signal.listeners) fn();
      }
    }
  }

  const scroll = { innerHTML: "", scrollTop: 0, querySelectorAll: () => [] };
  const cardEl = {
    hidden: true,
    scrollTop: 0,
    querySelectorAll: () => [],
    querySelector(sel) {
      if (sel === ".card-scroll") return scroll;
      if (sel === "[data-sh-zone]") {
        const tagMatch = scroll.innerHTML.match(/<div\b[^>]*data-sh-zone="[^"]*"[^>]*>/);
        if (!tagMatch) return null;
        const tag = tagMatch[0];
        return {
          getAttribute(attr) {
            const m = tag.match(new RegExp(attr + '="([^"]*)"'));
            return m ? m[1] : null;
          }
        };
      }
      return null;
    }
  };

  let clickHandler = null;
  let tapIndex = 0;
  const sources = {};
  const layers = {};
  const setDataLog = [];
  const el = () => ({ style: {}, appendChild() {}, querySelector: () => null, querySelectorAll: () => [], addEventListener() {} });
  const map = {
    on(t, a) { if (t === "click" && typeof a === "function") clickHandler = a; },
    getSource: (id) => sources[id],
    addSource(id, s) {
      sources[id] = {
        setData(d) {
          setDataLog.push({
            status: d && d.status,
            states: (d && Array.isArray(d.features) ? d.features : []).map((f) => f.properties && f.properties._state),
            count: d && Array.isArray(d.features) ? d.features.length : 0
          });
        },
        data: s.data
      };
    },
    addLayer(l) { layers[l.id] = { vis: l.layout && l.layout.visibility }; },
    getLayer: (id) => layers[id],
    setLayoutProperty(id, k, v) { layers[id].vis = v; },
    getLayoutProperty: (id) => layers[id].vis,
    setPaintProperty() {},
    getCanvas: () => ({ style: {} }),
    queryRenderedFeatures: (pt, o) => (o.layers.includes("sh-hit") ? [{ layer: { id: "sh-hit" }, properties: { _i: tapIndex } }] : [])
  };

  const initialFiles = {
    "./data/shellfish_zones.geojson": initialZones,
    "./data/shellfish.json": initialMeta
  };

  const ctx = {
    navigator,
    Date: FakeDate,
    Promise,
    console,
    setTimeout: timers.setTimeout,
    clearTimeout: timers.clearTimeout,
    AbortController: SpyAbortController,
    document: {
      head: el(),
      documentElement: { dataset: {} },
      visibilityState: "visible",
      createElement: el,
      getElementById: (id) => (id === "card" ? cardEl : null),
      addEventListener: doc.addEventListener
    },
    addEventListener: win.addEventListener,
    fetchOnce: (u) => Promise.resolve(JSON.parse(JSON.stringify(initialFiles[u]))),
    fetch: fetchImpl,
    SalishReady: true,
    SalishMap: map,
    SalishFetch: { afterFirstPaint() {} },
    SalishOpenCard: (html) => { scroll.innerHTML = html; cardEl.hidden = false; }
  };
  ctx.window = ctx;
  vm.createContext(ctx);
  vm.runInContext(OVERLAYS_SRC, ctx, { filename: "site/overlays.js" });

  async function flush(n = 8) {
    for (let i = 0; i < n; i++) await new Promise((r) => setImmediate(r));
  }

  return {
    ctx,
    navigator,
    scroll,
    cardEl,
    setDataLog,
    timers,
    getAbortCount: () => abortCount,
    async enableShellfish() {
      ctx.SalishOverlays.setShellfish(true);
      await flush();
    },
    tapZone(index = 0) {
      tapIndex = index;
      clickHandler({ point: { x: 1, y: 1 } });
      return scroll.innerHTML;
    },
    goOffline() {
      navigator.onLine = false;
      win.dispatch("offline");
    },
    async reconnect({ dualEvent = true } = {}) {
      navigator.onLine = true;
      win.dispatch("online");
      if (dualEvent) win.dispatch("salish:online");
      await flush();
    },
    async advanceMs(ms) {
      nowMs += ms;
      timers.advanceTimeouts(ms);
      await flush();
    },
    flush
  };
}

// ============================================================================
// 1. site/emergency.js: Pre-offline "clear" settling AFTER reconnect
// ============================================================================
test("1. emergency.js: pre-offline 'clear' request settling AFTER reconnect must NOT cancel reconnect refresh or overwrite active rule", async () => {
  const preOfflineRules = deferred();
  let emergencyFetchCount = 0;

  const h = createEmergencyHarness({
    fetchImpl: (url) => {
      if (url.endsWith("boot.json")) return Promise.resolve(makeOkResponse({ available_feeds: ["emergency_rules.json"] }));
      if (url.endsWith("emergency_rules.json")) {
        emergencyFetchCount++;
        if (emergencyFetchCount === 1) {
          // Pre-offline request that hangs until after reconnect
          return preOfflineRules.promise;
        }
        // Post-reconnect request returns active MA 10 closure immediately
        return Promise.resolve(makeOkResponse(makeFeed([makeNotice()], h.now())));
      }
      throw new Error("Unexpected URL: " + url);
    }
  });

  const card = makeFakeCard({ answerText: "Open for coho" });
  // Triggers initial (pre-offline) loadFeed(), which stalls on emergency_rules.json
  h.api.hydrateReconCard(card.rootEl, { kind: "pier", id: "pier:seattle", marineArea: "10", answer: "Open for coho" });
  await h.flush();
  assert.equal(emergencyFetchCount, 1, "pre-offline fetch started");

  // Go offline while pre-offline fetch is still in flight, then reconnect
  h.goOffline();
  await h.reconnect({ dualEvent: true });

  // Reconnect MUST issue a brand-new fetch (gen incremented), NOT reuse pre-offline inflightFeed!
  assert.equal(emergencyFetchCount, 2, "reconnect must NOT reuse pre-offline in-flight request");
  assert.match(card.host.innerHTML, /data-rb-emergency="active"/, "reconnect immediately renders active emergency rule");
  assert.equal(card.ans.textContent, "Emergency rule active \u2014 check WDFW \u2197");

  // Now the late pre-offline "clear" response finally settles
  preOfflineRules.resolve(makeOkResponse(makeFeed([makeUnrelatedNotice()], h.now() - 2 * MINUTE)));
  await h.flush();

  // Late pre-offline "clear" MUST be discarded: active rule and feed remain intact!
  assert.match(card.host.innerHTML, /data-rb-emergency="active"/, "late pre-offline clear must NOT overwrite active rule");
  assert.equal(card.ans.textContent, "Emergency rule active \u2014 check WDFW \u2197");
  assert.equal(h.api.getFeed().notices[0].guid, "ma10-emergency-1", "cachedFeed must stay on post-reconnect active feed");
});

test("2. emergency.js: pre-offline 'clear' settling AFTER failed reconnect must NOT overwrite unavailable fail-closed state", async () => {
  const preOfflineRules = deferred();
  let emergencyFetchCount = 0;

  const h = createEmergencyHarness({
    fetchImpl: (url) => {
      if (url.endsWith("boot.json")) return Promise.resolve(makeOkResponse({ available_feeds: ["emergency_rules.json"] }));
      if (url.endsWith("emergency_rules.json")) {
        emergencyFetchCount++;
        if (emergencyFetchCount === 1) return preOfflineRules.promise;
        return Promise.resolve(makeFailResponse(500));
      }
      throw new Error("Unexpected URL: " + url);
    }
  });

  const card = makeFakeCard({ answerText: "Open for coho" });
  h.api.hydrateReconCard(card.rootEl, { kind: "pier", id: "pier:seattle", marineArea: "10", answer: "Open for coho" });
  await h.flush();

  h.goOffline();
  await h.reconnect();
  assert.equal(emergencyFetchCount, 2, "reconnect issued fresh fetch");
  assert.match(card.host.innerHTML, /data-rb-emergency="unavailable"/, "failed reconnect fails closed as unavailable");
  assert.equal(card.ans.textContent, UNAVAILABLE_COPY);

  // Late pre-offline clear settles after failed reconnect
  preOfflineRules.resolve(makeOkResponse(makeFeed([makeUnrelatedNotice()], h.now())));
  await h.flush();

  assert.equal(h.api.getFeed(), null, "late pre-offline clear must NOT repopulate cachedFeed after failed reconnect");
  assert.match(card.host.innerHTML, /data-rb-emergency="unavailable"/, "card stays unavailable");
  assert.equal(card.ans.textContent, UNAVAILABLE_COPY);
});

// ============================================================================
// 2. site/emergency.js: Hanging fetch bounded timeout + no wedged inflightFeed
// ============================================================================
test("3. emergency.js: hanging fetch times out with AbortController, cleans up timers, fails closed, and does not wedge inflightFeed", async () => {
  let emergencyFetchCount = 0;
  let lastSignal = null;

  const h = createEmergencyHarness({
    fetchImpl: (url, init) => {
      if (url.endsWith("boot.json")) return Promise.resolve(makeOkResponse({ available_feeds: ["emergency_rules.json"] }));
      if (url.endsWith("emergency_rules.json")) {
        emergencyFetchCount++;
        lastSignal = init && init.signal;
        if (emergencyFetchCount === 1) {
          // Hang forever
          return new Promise(() => {});
        }
        return Promise.resolve(makeOkResponse(makeFeed([makeNotice()], h.now())));
      }
      throw new Error("Unexpected URL: " + url);
    }
  });

  const card = makeFakeCard({ answerText: "Open for coho" });
  h.api.hydrateReconCard(card.rootEl, { kind: "pier", id: "pier:seattle", marineArea: "10", answer: "Open for coho" });
  await h.flush();

  assert.equal(emergencyFetchCount, 1);
  assert.ok(lastSignal, "fetch must receive an AbortSignal");
  assert.equal(lastSignal.aborted, false, "not aborted yet");

  // Advance past FEED_TIMEOUT_MS (10s)
  await h.advanceMs(10500);

  assert.equal(lastSignal.aborted, true, "hanging fetch must be aborted on timeout");
  assert.equal(h.timers.timeouts.size, 0, "timeout timers must be cleaned up");
  assert.equal(h.api.getFeed(), null, "timed-out fetch fails closed with null feed");
  assert.match(card.host.innerHTML, /data-rb-emergency="(?:unverified|unavailable)"/, "card fails closed on timeout");

  // Subsequent loadFeed MUST NOT be wedged — succeeds immediately!
  const feed = await h.api.loadFeed();
  assert.ok(feed && feed.notices[0].guid === "ma10-emergency-1", "subsequent fetch succeeds (inflightFeed not wedged)");
  assert.equal(emergencyFetchCount, 2);
});

// ============================================================================
// 3. site/overlays.js: HTTP 200 {status: "unavailable", features: []} fails closed on open sheet
// ============================================================================
test("4. overlays.js: HTTP 200 {status: 'unavailable', features: []} or empty features on reconnect fails closed on open shellfish sheet", async () => {
  const iso = new Date(START_MS - 30 * MINUTE).toISOString();
  const initialZones = {
    type: "FeatureCollection",
    status: "ok",
    generated_utc: iso,
    features: [
      { type: "Feature", properties: { zone_id: "Z1", name: "Hood Canal North", biotoxin_closure: false }, geometry: null }
    ]
  };
  const initialMeta = {
    status: "ok",
    generated_utc: iso,
    source_url: "https://fortress.wa.gov/doh/biotoxin/biotoxin.html",
    layer_last_edit_utc: "2026-12-28T12:00:00Z"
  };

  let nextZones = { type: "FeatureCollection", status: "unavailable", features: [] };
  let nextMeta = { status: "unavailable", generated_utc: iso, source_url: initialMeta.source_url };

  const h = createOverlaysHarness({
    initialZones,
    initialMeta,
    fetchImpl: async (u) => {
      if (u.endsWith("shellfish_zones.geojson")) return makeOkResponse(nextZones);
      return makeOkResponse(nextMeta);
    }
  });

  await h.enableShellfish();
  h.tapZone(0);
  assert.match(h.scroll.innerHTML, new RegExp(SHELL_OPEN), "initially shows open");

  // Reconnect returns HTTP 200 {status: "unavailable", features: []}
  await h.reconnect();

  assert.ok(!h.scroll.innerHTML.includes(SHELL_OPEN), "open sheet must NOT keep prior reassuring text on unavailable/empty payload");
  assert.match(h.scroll.innerHTML, new RegExp(SHELL_UNKNOWN), "open sheet immediately fails closed to Status unknown");
  assert.match(h.scroll.innerHTML, /Hood Canal North/, "open sheet preserves beach name");
  const lastSetData = h.setDataLog.at(-1);
  assert.ok(lastSetData.count === 0 || lastSetData.states.every((s) => s === "unknown"), "map layer has no open/closed zones");

  // Also test HTTP 200 {status: "ok", features: []} (empty features) -> still fails closed!
  nextZones = { type: "FeatureCollection", status: "ok", generated_utc: iso, features: [] };
  nextMeta = initialMeta;
  await h.reconnect();
  assert.ok(!h.scroll.innerHTML.includes(SHELL_OPEN), "empty features array must NOT show open");
  assert.match(h.scroll.innerHTML, new RegExp(SHELL_UNKNOWN), "empty features array fails closed on open sheet");
});

// ============================================================================
// 4. site/overlays.js: Feature array reordering must NOT silently switch beaches
// ============================================================================
test("5. overlays.js: feature array reordering on reconnect tracks stable zone identity and fails closed if missing or ambiguous", async () => {
  const iso = new Date(START_MS - 30 * MINUTE).toISOString();
  const z1Open = { type: "Feature", properties: { zone_id: "Z1", name: "Hood Canal North", biotoxin_closure: false }, geometry: null };
  const z2Closed = { type: "Feature", properties: { zone_id: "Z2", name: "Dabob Bay", biotoxin_closure: true, closed_species: "All species" }, geometry: null };
  const z1Closed = { type: "Feature", properties: { zone_id: "Z1", name: "Hood Canal North", biotoxin_closure: true, closed_species: "Butter clams" }, geometry: null };

  const initialZones = { type: "FeatureCollection", status: "ok", generated_utc: iso, features: [z1Open, z2Closed] };
  const initialMeta = { status: "ok", generated_utc: iso, source_url: "https://fortress.wa.gov/doh/biotoxin/biotoxin.html", layer_last_edit_utc: "2026-12-28T12:00:00Z" };

  let serverZones = initialZones;

  const h = createOverlaysHarness({
    initialZones,
    initialMeta,
    fetchImpl: async (u) => {
      if (u.endsWith("shellfish_zones.geojson")) return makeOkResponse(serverZones);
      return makeOkResponse(initialMeta);
    }
  });

  await h.enableShellfish();
  // User taps index 0: Hood Canal North (Z1)
  h.tapZone(0);
  assert.match(h.scroll.innerHTML, /Hood Canal North/);
  assert.match(h.scroll.innerHTML, new RegExp(SHELL_OPEN));

  // Reconnect returns REORDERED features: [Dabob Bay (Z2), Hood Canal North (Z1, now closed)]
  serverZones = { type: "FeatureCollection", status: "ok", generated_utc: iso, features: [z2Closed, z1Closed] };
  await h.reconnect();

  assert.match(h.scroll.innerHTML, /Hood Canal North/, "open sheet must stay on Hood Canal North after array reordering");
  assert.ok(!h.scroll.innerHTML.includes("Dabob Bay"), "open sheet must NOT silently switch to Dabob Bay");
  assert.match(h.scroll.innerHTML, /Biotoxin closure/, "Hood Canal North updates to its new closed status");
  assert.match(h.scroll.innerHTML, /Butter clams/, "shows Hood Canal North species, not Dabob Bay");

  // Reconnect returns features WITHOUT Z1 (missing zone) -> must fail closed, NOT switch to Dabob Bay!
  serverZones = { type: "FeatureCollection", status: "ok", generated_utc: iso, features: [z2Closed] };
  await h.reconnect();

  assert.ok(!h.scroll.innerHTML.includes("Dabob Bay"), "missing zone must NOT switch to Dabob Bay");
  assert.match(h.scroll.innerHTML, /Hood Canal North/, "retains Hood Canal North identity while failing closed");
  assert.match(h.scroll.innerHTML, new RegExp(SHELL_UNKNOWN), "missing zone fails closed to Status unknown");

  // Reconnect returns AMBIGUOUS duplicate Z1 entries -> must fail closed!
  serverZones = { type: "FeatureCollection", status: "ok", generated_utc: iso, features: [z1Open, z1Closed] };
  await h.reconnect();
  assert.match(h.scroll.innerHTML, new RegExp(SHELL_UNKNOWN), "ambiguous duplicate zone identity fails closed");
});

// ============================================================================
// 5. site/overlays.js: reloadShell() monotonic generation + bounded timeout
// ============================================================================
test("6. overlays.js: pre-offline reloadShell() settling AFTER reconnect must NOT overwrite post-reconnect closure, and hanging fetch times out", async () => {
  const iso = new Date(START_MS - 30 * MINUTE).toISOString();
  const zOpen = { type: "Feature", properties: { zone_id: "Z1", name: "Hood Canal North", biotoxin_closure: false }, geometry: null };
  const zClosed = { type: "Feature", properties: { zone_id: "Z1", name: "Hood Canal North", biotoxin_closure: true, closed_species: "All species" }, geometry: null };
  const initialZones = { type: "FeatureCollection", status: "ok", generated_utc: iso, features: [zOpen] };
  const closedZones = { type: "FeatureCollection", status: "ok", generated_utc: iso, features: [zClosed] };
  const meta = { status: "ok", generated_utc: iso, source_url: "https://fortress.wa.gov/doh/biotoxin/biotoxin.html", layer_last_edit_utc: "2026-12-28T12:00:00Z" };

  const preOfflineZonesDef = deferred();
  let zoneFetchCount = 0;
  let hangNext = false;
  let lastSignal = null;

  const h = createOverlaysHarness({
    initialZones,
    initialMeta: meta,
    fetchImpl: (u, init) => {
      if (u.endsWith("shellfish_zones.geojson")) {
        zoneFetchCount++;
        lastSignal = init && init.signal;
        if (zoneFetchCount === 1) return preOfflineZonesDef.promise;
        if (hangNext) return new Promise(() => {});
        return Promise.resolve(makeOkResponse(closedZones));
      }
      return Promise.resolve(makeOkResponse(meta));
    }
  });

  await h.enableShellfish();
  h.tapZone(0);
  assert.match(h.scroll.innerHTML, new RegExp(SHELL_OPEN));

  // Trigger a pre-offline reloadShell() that stalls
  h.ctx.SalishOverlays.reloadShell();
  await h.flush();
  assert.equal(zoneFetchCount, 1);

  // Go offline, then reconnect -> server now reports closure
  h.goOffline();
  await h.reconnect({ dualEvent: true });

  assert.equal(zoneFetchCount, 2, "reconnect must NOT reuse pre-offline reloadShell()");
  assert.match(h.scroll.innerHTML, /Biotoxin closure/, "reconnect updates open sheet to closure");
  assert.deepEqual(h.setDataLog.at(-1).states, ["closed"], "map updates to closed");

  // Late pre-offline "open" response finally resolves -> MUST be discarded!
  preOfflineZonesDef.resolve(makeOkResponse(initialZones));
  await h.flush();

  assert.match(h.scroll.innerHTML, /Biotoxin closure/, "late pre-offline open response must NOT overwrite closure");
  assert.deepEqual(h.setDataLog.at(-1).states, ["closed"], "map stays closed");

  // Hanging reloadShell() must time out cleanly, abort, fail closed, and not wedge future reloads
  hangNext = true;
  h.ctx.SalishOverlays.reloadShell();
  await h.flush();
  assert.ok(lastSignal, "reloadShell fetch must receive AbortSignal");
  assert.equal(lastSignal.aborted, false);

  await h.advanceMs(10500);
  assert.equal(lastSignal.aborted, true, "hanging reloadShell fetch must be aborted on timeout");
  assert.match(h.scroll.innerHTML, new RegExp(SHELL_UNKNOWN), "timed-out reloadShell fails closed on open sheet");
  assert.deepEqual(h.setDataLog.at(-1).states, ["unknown"], "timed-out reloadShell fails closed on map");

  // Subsequent reload succeeds (not wedged!)
  hangNext = false;
  await h.reconnect();
  assert.match(h.scroll.innerHTML, /Biotoxin closure/, "subsequent reload succeeds after timeout");
});

// ============================================================================
// 6. Atlas pre-integration findings: initial loadShell() race, pending revalidation fail-closed, body.__fromCache rejection
// ============================================================================
test("7. overlays.js: stale initial loadShell() settling AFTER offline->online reloadShell() must NOT overwrite newer closed state", async () => {
  const iso = new Date(START_MS - 30 * MINUTE).toISOString();
  const zOpen = { type: "Feature", properties: { zone_id: "Z1", name: "Hood Canal North", biotoxin_closure: false }, geometry: null };
  const zClosed = { type: "Feature", properties: { zone_id: "Z1", name: "Hood Canal North", biotoxin_closure: true, closed_species: "All species" }, geometry: null };
  const openZones = { type: "FeatureCollection", status: "ok", generated_utc: iso, features: [zOpen] };
  const closedZones = { type: "FeatureCollection", status: "ok", generated_utc: iso, features: [zClosed] };
  const meta = { status: "ok", generated_utc: iso, source_url: "https://fortress.wa.gov/doh/biotoxin/biotoxin.html", layer_last_edit_utc: "2026-12-28T12:00:00Z" };

  const initialZonesDef = deferred();
  const initialMetaDef = deferred();

  const h = createOverlaysHarness({
    initialZones: openZones,
    initialMeta: meta,
    fetchImpl: async (u) => {
      if (u.endsWith("shellfish_zones.geojson")) return makeOkResponse(closedZones);
      return makeOkResponse(meta);
    }
  });
  // Override fetchOnce so initial loadShell() holds open response until released
  h.ctx.fetchOnce = (u) => (u.endsWith("shellfish_zones.geojson") ? initialZonesDef.promise : initialMetaDef.promise);

  // 1. Start initial loadShell() (held)
  h.ctx.SalishOverlays.setShellfish(true);
  await h.flush();

  // 2. Disconnect (offline) -> reconnect (online) receives newer Z1 closed response
  h.goOffline();
  await h.reconnect({ dualEvent: true });

  // 3. Now release old initial loadShell() open response
  initialZonesDef.resolve(JSON.parse(JSON.stringify(openZones)));
  initialMetaDef.resolve(JSON.parse(JSON.stringify(meta)));
  await h.flush();

  // 4. First tap MUST show newer Biotoxin closure, NEVER stale "No biotoxin closure listed"!
  const html = h.tapZone(0);
  assert.ok(!html.includes(SHELL_OPEN), "stale initial loadShell() open response must NOT overwrite newer closed state");
  assert.match(html, /Biotoxin closure/, "first tap must show newer Z1 closed state");
  assert.deepEqual(h.setDataLog.at(-1).states, ["closed"], "map stays closed");

  // Also verify stale initial loadShell() REJECTING after newer reloadShell() succeeded does NOT wipe shell!
  const rejZonesDef = deferred();
  const rejMetaDef = deferred();
  const h2 = createOverlaysHarness({
    initialZones: openZones,
    initialMeta: meta,
    fetchImpl: async (u) => {
      if (u.endsWith("shellfish_zones.geojson")) return makeOkResponse(closedZones);
      return makeOkResponse(meta);
    }
  });
  h2.ctx.fetchOnce = (u) => (u.endsWith("shellfish_zones.geojson") ? rejZonesDef.promise : rejMetaDef.promise);
  h2.ctx.SalishOverlays.setShellfish(true);
  await h2.flush();
  h2.goOffline();
  await h2.reconnect({ dualEvent: true });
  rejZonesDef.reject(new Error("late initial network error"));
  rejMetaDef.reject(new Error("late initial meta error"));
  await h2.flush();
  const html2 = h2.tapZone(0);
  assert.match(html2, /Biotoxin closure/, "late rejected initial loadShell() must NOT wipe newer closed state");
});

test("8. emergency.js + overlays.js: open cards and shellfish sheet/map stay fail-closed while reconnect revalidation is pending", async () => {
  // ---- A. site/overlays.js ----
  const iso = new Date(START_MS - 30 * MINUTE).toISOString();
  const zOpen = { type: "Feature", properties: { zone_id: "Z1", name: "Hood Canal North", biotoxin_closure: false }, geometry: null };
  const zClosed = { type: "Feature", properties: { zone_id: "Z1", name: "Hood Canal North", biotoxin_closure: true, closed_species: "All species" }, geometry: null };
  const openZones = { type: "FeatureCollection", status: "ok", generated_utc: iso, features: [zOpen] };
  const closedZones = { type: "FeatureCollection", status: "ok", generated_utc: iso, features: [zClosed] };
  const meta = { status: "ok", generated_utc: iso, source_url: "https://fortress.wa.gov/doh/biotoxin/biotoxin.html", layer_last_edit_utc: "2026-12-28T12:00:00Z" };

  const pendingShellDef = deferred();
  const ov = createOverlaysHarness({
    initialZones: openZones,
    initialMeta: meta,
    fetchImpl: (u) => {
      if (u.endsWith("shellfish_zones.geojson")) return pendingShellDef.promise;
      return Promise.resolve(makeOkResponse(meta));
    }
  });

  await ov.enableShellfish();
  ov.tapZone(0);
  assert.match(ov.scroll.innerHTML, new RegExp(SHELL_OPEN));

  ov.goOffline();
  assert.match(ov.scroll.innerHTML, new RegExp(SHELL_UNKNOWN));

  // Reconnect starts revalidation fetch, which is STILL PENDING
  await ov.reconnect({ dualEvent: true });

  // Must STAY fail-closed while revalidation is in flight (never flash prior "No biotoxin closure listed"!)
  assert.ok(!ov.scroll.innerHTML.includes(SHELL_OPEN), "shellfish sheet must NOT flash open while revalidation is pending");
  assert.match(ov.scroll.innerHTML, new RegExp(SHELL_UNKNOWN), "shellfish sheet stays unknown while revalidation is pending");
  assert.deepEqual(ov.setDataLog.at(-1).states, ["unknown"], "shellfish map stays unknown while revalidation is pending");

  // Once revalidation settles with closed -> updates to closed
  pendingShellDef.resolve(makeOkResponse(closedZones));
  await ov.flush();
  assert.match(ov.scroll.innerHTML, /Biotoxin closure/);

  // ---- B. site/emergency.js ----
  const pendingEmDef = deferred();
  const em = createEmergencyHarness({
    fetchImpl: (url) => {
      if (url.endsWith("boot.json")) return Promise.resolve(makeOkResponse({ available_feeds: ["emergency_rules.json"] }));
      if (url.endsWith("emergency_rules.json")) return pendingEmDef.promise;
      throw new Error("Unexpected URL: " + url);
    }
  });

  em.api.setFeed(makeFeed([makeUnrelatedNotice()], em.now()));
  const card = makeFakeCard({ answerText: "Open for coho" });
  em.api.hydrateReconCard(card.rootEl, { kind: "pier", id: "pier:seattle", marineArea: "10", answer: "Open for coho" });
  await em.flush();
  assert.equal(card.ans.textContent, "Open for coho");

  // Go offline -> must fail closed immediately (no reassuring "Open for coho")
  em.goOffline();
  assert.match(card.host.innerHTML, /data-rb-emergency="unverified"/, "offline emergency card fails closed as unverified");
  assert.ok(!/Open for coho/.test(card.ans.textContent), "offline emergency card suppresses prior Open text");

  // Reconnect starts revalidation fetch (STILL PENDING) -> must STAY fail-closed!
  await em.reconnect({ dualEvent: true });
  assert.match(card.host.innerHTML, /data-rb-emergency="unverified"/, "emergency card stays unverified while reconnect revalidation is pending");
  assert.ok(!/Open for coho/.test(card.ans.textContent), "emergency card must NOT flash Open while revalidation is pending");

  // Once revalidation settles with clear -> restores Open
  pendingEmDef.resolve(makeOkResponse(makeFeed([makeUnrelatedNotice()], em.now())));
  await em.flush();
  assert.equal(card.host.innerHTML, "");
  assert.equal(card.ans.textContent, "Open for coho");
});

test("9. emergency.js + overlays.js: reject body.__fromCache === true even without x-st-from-cache / X-Salish-Cached headers", async () => {
  // ---- A. site/emergency.js ----
  const cachedEmFeed = Object.assign(makeFeed([makeUnrelatedNotice()], START_MS), { __fromCache: true });
  const em = createEmergencyHarness({
    fetchImpl: async (url) => {
      if (url.endsWith("boot.json")) return makeOkResponse({ available_feeds: ["emergency_rules.json"] });
      if (url.endsWith("emergency_rules.json")) {
        // HTTP 200 with EMPTY headers (no x-st-from-cache / X-Salish-Cached), only body.__fromCache === true
        return makeOkResponse(cachedEmFeed);
      }
      throw new Error("Unexpected URL: " + url);
    }
  });

  em.api.setFeed(makeFeed([makeUnrelatedNotice()], em.now()));
  const card = makeFakeCard({ answerText: "Open for coho" });
  em.api.hydrateReconCard(card.rootEl, { kind: "pier", id: "pier:seattle", marineArea: "10", answer: "Open for coho" });
  await em.flush();

  em.goOffline();
  await em.reconnect();
  assert.equal(em.api.getFeed(), null, "emergency.js must reject body.__fromCache === true");
  assert.match(card.host.innerHTML, /data-rb-emergency="unavailable"/, "emergency card fails closed on body.__fromCache === true");

  // ---- B. site/overlays.js ----
  const iso = new Date(START_MS - 30 * MINUTE).toISOString();
  const zOpen = { type: "Feature", properties: { zone_id: "Z1", name: "Hood Canal North", biotoxin_closure: false }, geometry: null };
  const freshZones = { type: "FeatureCollection", status: "ok", generated_utc: iso, features: [zOpen] };
  const cachedZones = Object.assign(JSON.parse(JSON.stringify(freshZones)), { __fromCache: true });
  const meta = { status: "ok", generated_utc: iso, source_url: "https://fortress.wa.gov/doh/biotoxin/biotoxin.html", layer_last_edit_utc: "2026-12-28T12:00:00Z" };

  const ov = createOverlaysHarness({
    initialZones: freshZones,
    initialMeta: meta,
    fetchImpl: async (u) => {
      // HTTP 200 with EMPTY headers, only body.__fromCache === true
      if (u.endsWith("shellfish_zones.geojson")) return makeOkResponse(cachedZones);
      return makeOkResponse(meta);
    }
  });

  await ov.enableShellfish();
  ov.tapZone(0);
  assert.match(ov.scroll.innerHTML, new RegExp(SHELL_OPEN));

  ov.goOffline();
  await ov.reconnect();
  assert.ok(!ov.scroll.innerHTML.includes(SHELL_OPEN), "overlays.js must reject body.__fromCache === true");
  assert.match(ov.scroll.innerHTML, new RegExp(SHELL_UNKNOWN), "shellfish sheet fails closed on body.__fromCache === true");
  assert.deepEqual(ov.setDataLog.at(-1).states, ["unknown"], "shellfish map fails closed on body.__fromCache === true");
});
