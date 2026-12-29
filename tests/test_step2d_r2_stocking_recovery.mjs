import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import vm from "node:vm";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const readSite = (f) => fs.readFileSync(path.join(ROOT, "site", f), "utf8");

const FETCH_SRC = readSite("fetch.js");
const STOCKING_SRC = readSite("stocking.js");
const WATERS_SRC = readSite("waters.js");
const DISCOVER_SRC = readSite("discover.js");
const MODES_SRC = readSite("map-modes.js");

const NOW_ISO = "2026-12-28T18:00:00Z";
const NOW_MS = Date.parse(NOW_ISO);

function makeValidStocking(overrides = {}) {
  return Object.assign({
    generated_utc: "2026-12-28T12:00:00Z",
    status: "ok",
    days: 120,
    since: "2026-08-30",
    source_url: "https://data.wa.gov/d/6fex-3r7d",
    report_url: "https://wdfw.wa.gov/fishing/reports/stocking/trout-plants",
    plant_count: 2,
    waters: [
      {
        id: "w0",
        name: "Green Lake",
        wdfw_name: "GREEN LK (KING)",
        county: "King",
        kind: "lake",
        lat: 47.679,
        lon: -122.33,
        last_date: "2026-12-26",
        total_fish: 2500,
        plants: [
          { date: "2026-12-26", count: 1500, species: "Rainbow Trout", fish_per_lb: 2.5, lifestage: "Catchable" },
          { date: "2026-12-24", count: 1000, species: "Kokanee", fish_per_lb: 120, lifestage: "Fry" }
        ]
      }
    ]
  }, overrides);
}

function makeResponse(body, { ok = true, status = 200, fromCache = false } = {}) {
  return {
    ok,
    status,
    redirected: false,
    headers: {
      get(name) {
        if (String(name).toLowerCase() === "x-st-from-cache") return fromCache ? "1" : null;
        return null;
      }
    },
    async json() {
      return typeof body === "function" ? body() : JSON.parse(JSON.stringify(body));
    }
  };
}

class FakeEvent {
  constructor(type, opts = {}) {
    this.type = type;
    this.bubbles = !!opts.bubbles;
    this.isTrusted = !!opts.isTrusted;
  }
  preventDefault() {}
  stopPropagation() {}
  stopImmediatePropagation() {}
}

class FakeCustomEvent extends FakeEvent {
  constructor(type, opts = {}) {
    super(type, opts);
    this.detail = opts.detail;
  }
}

function makeFakeElement(tag, id = "") {
  const listeners = new Map();
  const attrs = new Map();
  const classes = new Set();
  const el = {
    tagName: tag.toUpperCase(),
    id,
    className: "",
    type: "",
    value: "",
    checked: false,
    disabled: false,
    hidden: false,
    tabIndex: 0,
    textContent: "",
    _innerHTML: "",
    children: [],
    parentNode: null,
    nextSibling: null,
    dataset: {},
    style: { setProperty() {}, removeProperty() {} },
    classList: {
      add(...cs) { cs.forEach((c) => classes.add(c)); },
      remove(...cs) { cs.forEach((c) => classes.delete(c)); },
      toggle(c, force) {
        const on = force === undefined ? !classes.has(c) : !!force;
        if (on) classes.add(c); else classes.delete(c);
        return on;
      },
      contains(c) { return classes.has(c); }
    },
    setAttribute(k, v) { attrs.set(k, String(v)); },
    getAttribute(k) { return attrs.has(k) ? attrs.get(k) : null; },
    removeAttribute(k) { attrs.delete(k); },
    hasAttribute(k) { return attrs.has(k); },
    addEventListener(type, fn) {
      if (!listeners.has(type)) listeners.set(type, []);
      listeners.get(type).push(fn);
    },
    dispatchEvent(evt) {
      const e = Object.assign({ target: el, currentTarget: el, preventDefault() {}, stopPropagation() {} }, evt);
      for (const fn of listeners.get(e.type) || []) fn(e);
      return true;
    },
    click() {
      this.dispatchEvent(new FakeEvent("click", { bubbles: true }));
    },
    appendChild(child) {
      child.parentNode = el;
      el.children.push(child);
      return child;
    },
    insertBefore(child, ref) {
      child.parentNode = el;
      const idx = el.children.indexOf(ref);
      if (idx >= 0) el.children.splice(idx, 0, child);
      else el.children.push(child);
      return child;
    },
    remove() {
      if (el.parentNode) {
        const i = el.parentNode.children.indexOf(el);
        if (i >= 0) el.parentNode.children.splice(i, 1);
        el.parentNode = null;
      }
    },
    contains(node) {
      if (node === el) return true;
      return el.children.some((c) => c === node || (c.contains && c.contains(node)));
    },
    focus() {},
    closest() { return null; },
    querySelector(sel) {
      if (sel === ".st-count" && el._countSpan) return el._countSpan;
      if (sel === ".w-count" && el._wCountSpan) return el._wCountSpan;
      if (sel === ".st-x" && el._closeBtn) return el._closeBtn;
      if (sel === ".st-sum" && el._sumEl) return el._sumEl;
      if (sel === ".st-rows" && el._rowsEl) return el._rowsEl;
      if (sel === "select" && el._selEl) return el._selEl;
      if (sel === ".st-seg" && el._segEl) return el._segEl;
      if (sel === "h2" && el._h2El) return el._h2El;
      if (sel === ".stm-l" && el._stmL) return el._stmL;
      if (sel === ".stm-s" && el._stmS) return el._stmS;
      if (sel === "button" && el._btnEl) return el._btnEl;
      if (sel === "span" && el._spanEl) return el._spanEl;
      if (sel === "input" && el._inputEl) return el._inputEl;
      return null;
    },
    querySelectorAll(sel) {
      if (sel === 'input[type="checkbox"]') {
        const out = [];
        const walk = (node) => {
          for (const c of node.children || []) {
            if (c.tagName === "INPUT" && c.type === "checkbox") out.push(c);
            if (c._stLayer) out.push(c._stLayer);
            walk(c);
          }
        };
        walk(el);
        return out;
      }
      return [];
    },
    get innerHTML() { return el._innerHTML; },
    set innerHTML(html) {
      el._innerHTML = String(html);
      if (el.className === "st-group") {
        const box = makeFakeElement("input", "stLayer");
        box.type = "checkbox";
        box.checked = /\bid="stLayer"[^>]*\bchecked\b/.test(html);
        box.disabled = /\bid="stLayer"[^>]*\bdisabled\b/.test(html);
        const btn = makeFakeElement("button", "stListBtn");
        btn.disabled = /\bid="stListBtn"[^>]*\bdisabled\b/.test(html);
        const span = makeFakeElement("span");
        const m = html.match(/<span class="st-count">([^<]*)<\/span>/);
        span.textContent = m ? m[1] : "";
        btn._countSpan = span;
        el._stLayer = box;
        el._stListBtn = btn;
      }
      if (el.className === "w-group") {
        const wBox = makeFakeElement("input", "wLayer");
        wBox.type = "checkbox";
        wBox.checked = true;
        const wBtn = makeFakeElement("button", "wListBtn");
        wBtn._wCountSpan = makeFakeElement("span");
        const wSub = makeFakeElement("small", "wSub");
        el._wLayer = wBox;
        el._wListBtn = wBtn;
        el._wSub = wSub;
      }
      if (el.className === "st-list") {
        el._closeBtn = makeFakeElement("button");
        el._sumEl = makeFakeElement("p");
        el._rowsEl = makeFakeElement("ol");
        el._selEl = makeFakeElement("select");
        el._segEl = makeFakeElement("div");
        el._h2El = makeFakeElement("h2");
      }
      if (el.className === "stm-pill") {
        el._stmL = makeFakeElement("span");
        el._stmS = makeFakeElement("span");
      }
      if (el.className === "st-offline-bar") {
        el._btnEl = makeFakeElement("button");
        el._spanEl = makeFakeElement("span");
      }
      if (el.className === "ly-row") {
        el._inputEl = makeFakeElement("input", "wpLayer");
        el._inputEl.type = "checkbox";
      }
    }
  };
  return el;
}

async function flush() {
  for (let i = 0; i < 6; i++) {
    await Promise.resolve();
    await new Promise((r) => setImmediate(r));
  }
}

function createStockingHarness({ fetchImpl, savedLayers = null, useRealFetchJs = false, search = "" } = {}) {
  const winListeners = new Map();
  const docListeners = new Map();
  const panel = makeFakeElement("div", "layers");
  const layersClear = makeFakeElement("button", "layersClear");
  const body = makeFakeElement("body");
  const docEl = makeFakeElement("html");
  let stLayer = null;
  let stListBtn = null;
  let wLayer = null;
  let wListBtn = null;
  let wSub = null;
  const origAppend = panel.appendChild.bind(panel);
  panel.appendChild = (wrap) => {
    origAppend(wrap);
    if (wrap._stLayer) stLayer = wrap._stLayer;
    if (wrap._stListBtn) stListBtn = wrap._stListBtn;
    if (wrap._wLayer) wLayer = wrap._wLayer;
    if (wrap._wListBtn) wListBtn = wrap._wListBtn;
    if (wrap._wSub) wSub = wrap._wSub;
    return wrap;
  };

  const mapLayers = new Map();
  const mapSources = new Map();
  const reconOpened = [];
  const stockingReadyEvents = [];

  const map = {
    addImage() {},
    addSource(id, cfg) { mapSources.set(id, cfg); },
    getSource(id) { return mapSources.get(id) || null; },
    addLayer(cfg) { mapLayers.set(cfg.id, Object.assign({}, cfg.layout || {})); },
    getLayer(id) { return mapLayers.has(id) ? { id } : null; },
    setLayoutProperty(id, prop, val) {
      if (!mapLayers.has(id)) mapLayers.set(id, {});
      mapLayers.get(id)[prop] = val;
    },
    on() {},
    isMoving() { return false; },
    getCanvas() { return { style: {} }; }
  };

  const storage = new Map();
  if (savedLayers != null) {
    storage.set("st-layers-v1", typeof savedLayers === "string" ? savedLayers : JSON.stringify(savedLayers));
  }

  const location = { href: "https://salish.test/map" + search, search, pathname: "/map", hash: "" };
  const navigator = { onLine: true };
  const history = {
    state: null,
    replaceState(s) { this.state = s; },
    pushState(s, _, url) { this.state = s; location.search = url.slice(location.pathname.length); }
  };

  const win = {
    URLSearchParams,
    location,
    navigator,
    history,
    SalishReady: true,
    SalishFirstPaint: true,
    SalishMap: map,
    SalishRecon: { open(spec, lngLat) { reconOpened.push({ spec, lngLat }); } },
    SalishTime: { now: () => NOW_MS, onChange() {}, live: () => true, set() {} },
    addEventListener(type, fn) {
      if (!winListeners.has(type)) winListeners.set(type, []);
      winListeners.get(type).push(fn);
    },
    dispatchEvent(evt) {
      for (const fn of (winListeners.get(evt.type) || []).slice()) fn(evt);
      return true;
    }
  };
  win.self = win.window = win;
  win.addEventListener("salish:stocking-ready", (e) => stockingReadyEvents.push(e.detail));

  const doc = {
    readyState: "complete",
    body,
    documentElement: docEl,
    activeElement: null,
    getElementById(id) {
      if (id === "layers") return panel;
      if (id === "layersClear") return layersClear;
      if (id === "stLayer") return stLayer;
      if (id === "stListBtn") return stListBtn;
      if (id === "wLayer") return wLayer;
      if (id === "wListBtn") return wListBtn;
      if (id === "wSub") return wSub;
      return null;
    },
    querySelector(sel) {
      if (sel === "#stListBtn .st-count") return stListBtn ? stListBtn._countSpan : null;
      return null;
    },
    querySelectorAll() { return []; },
    createElement(tag) {
      if (tag === "canvas") {
        return {
          width: 0,
          height: 0,
          getContext: () => ({
            beginPath() {}, arc() {}, fill() {}, stroke() {}, save() {}, restore() {},
            translate() {}, scale() {}, ellipse() {}, moveTo() {}, lineTo() {}, closePath() {},
            getImageData: () => ({ data: new Uint8ClampedArray(4) })
          })
        };
      }
      return makeFakeElement(tag);
    },
    addEventListener(type, fn) {
      if (!docListeners.has(type)) docListeners.set(type, []);
      docListeners.get(type).push(fn);
    }
  };
  win.document = doc;

  const ctx = vm.createContext({
    window: win,
    self: win,
    document: doc,
    location,
    navigator,
    history,
    URL,
    URLSearchParams,
    Event: FakeEvent,
    CustomEvent: FakeCustomEvent,
    AbortController,
    localStorage: {
      getItem: (k) => (storage.has(k) ? storage.get(k) : null),
      setItem: (k, v) => storage.set(k, String(v))
    },
    requestAnimationFrame: (fn) => fn(),
    setTimeout: (fn) => { fn(); return 0; },
    clearTimeout() {},
    fetch: fetchImpl
  });

  if (useRealFetchJs) vm.runInContext(FETCH_SRC, ctx);
  vm.runInContext(STOCKING_SRC, ctx);

  return {
    ctx,
    win,
    doc,
    body,
    panel,
    layersClear,
    mapLayers,
    mapSources,
    reconOpened,
    stockingReadyEvents,
    get stLayer() { return stLayer; },
    get stListBtn() { return stListBtn; },
    get stCountText() { return stListBtn && stListBtn._countSpan ? stListBtn._countSpan.textContent : ""; },
    findListEl() { return body.children.find((c) => c.className === "st-list") || null; }
  };
}

test("1. stocking.js recovers cleanly after initial __fromCache/unavailable failure: ready resolves data, #stListBtn click opens list, salish:stocking-ready fires", async () => {
  let attempt = 0;
  const calls = [];
  const h = createStockingHarness({
    useRealFetchJs: true,
    fetchImpl: async (url, init) => {
      calls.push({ url, init });
      if (String(url).includes("boot.json")) return makeResponse({ available_feeds: ["stocking.json"] });
      attempt++;
      if (attempt === 1) return makeResponse(makeValidStocking(), { fromCache: true });
      return makeResponse(makeValidStocking(), { fromCache: false });
    }
  });

  const initial = await h.win.SalishStocking.ready;
  await flush();
  assert.equal(initial, null, "initial __fromCache feed settles ready to null");
  assert.equal(h.win.SalishStocking.isAvailable(), false);
  assert.equal(h.stLayer.disabled, true);
  assert.equal(h.stLayer.checked, false);
  assert.equal(h.stListBtn.disabled, true);
  assert.equal(h.stCountText, "Unavailable");

  // Trigger online recovery
  h.win.dispatchEvent(new FakeEvent("online"));
  await flush();

  assert.equal(h.win.SalishStocking.isAvailable(), true, "isAvailable recovers to true");
  assert.equal(h.stLayer.disabled, false, "#stLayer enabled after recovery");
  assert.equal(h.stLayer.checked, true, "#stLayer checked per desired intent");
  assert.equal(h.stListBtn.disabled, false, "#stListBtn enabled after recovery");
  assert.equal(h.stCountText, "1 ▸", "#stListBtn shows recovered count");
  assert.equal(h.stockingReadyEvents.length, 1, "salish:stocking-ready event dispatched on recovery");

  const recoveredReady = await h.win.SalishStocking.ready;
  assert.ok(recoveredReady && Array.isArray(recoveredReady.waters) && recoveredReady.waters.length === 1,
    "SalishStocking.ready must not stay stuck at resolved null after recovery");

  // Clicking the newly enabled #stListBtn MUST open the stocking list
  h.stListBtn.click();
  await flush();
  const listEl = h.findListEl();
  assert.ok(listEl, "clicking #stListBtn after recovery must build and mount the stocking list");
  assert.equal(listEl.hidden, false, "stocking list must be visible after clicking #stListBtn");
});

test("2. stocking.js handles online arriving DURING an in-flight request without dropping retry or letting stale response clobber valid data", async () => {
  let resolveFirst;
  let resolveSecond;
  let callCount = 0;
  const h = createStockingHarness({
    fetchImpl: (url) => {
      callCount++;
      if (callCount === 1) return new Promise((r) => { resolveFirst = r; });
      return new Promise((r) => { resolveSecond = r; });
    }
  });

  assert.equal(callCount, 1, "initial request is in-flight");
  assert.equal(h.win.SalishStocking.getAvailability().state, "pending");

  // online fires WHILE request #1 is still in-flight!
  h.win.dispatchEvent(new FakeEvent("online"));
  await flush();
  assert.equal(callCount, 2, "online arriving mid-flight must immediately trigger a live retry");

  // Newer live request #2 resolves FIRST with valid data
  resolveSecond(makeResponse(makeValidStocking()));
  await flush();
  assert.equal(h.win.SalishStocking.isAvailable(), true, "newer live retry succeeds");
  assert.equal(h.stLayer.disabled, false);
  assert.equal(h.stLayer.checked, true);

  // Stale request #1 finishes LATE with __fromCache or HTTP 500 — must NOT clobber valid state!
  resolveFirst(makeResponse(makeValidStocking(), { fromCache: true }));
  await flush();
  assert.equal(h.win.SalishStocking.isAvailable(), true, "stale pre-online cached response must not clobber valid state");
  assert.equal(h.stLayer.disabled, false);
  assert.equal(h.stLayer.checked, true);
  const readyVal = await h.win.SalishStocking.ready;
  assert.ok(readyVal && readyVal.waters.length === 1, "ready resolves with valid live data");
});

test("3. stocking.js rejects all-malformed payloads and strips malformed rows/plants without crashing", async () => {
  // (a) All malformed rows -> must fail closed as unavailable, never masquerade as valid
  const badPayload = makeValidStocking({
    waters: [
      null,
      "not-an-object",
      { id: "bad1", name: "Bad Dates Lake", county: "King", kind: "lake", plants: [{ date: "not-a-date", count: 500, species: "Trout" }] },
      { id: "bad2", name: "Bad Count Lake", county: "King", kind: "lake", plants: [{ date: "2026-12-26", count: -10, species: "Trout" }] },
      { id: "bad3", name: "NaN Count Lake", county: "King", kind: "lake", plants: [{ date: "2026-12-26", count: "abc", species: "Trout" }] },
      { id: "", name: "No ID Lake", county: "King", kind: "lake", plants: [{ date: "2026-12-26", count: 100, species: "Trout" }] }
    ]
  });
  const hBad = createStockingHarness({ fetchImpl: async () => makeResponse(badPayload) });
  await hBad.win.SalishStocking.ready;
  await flush();
  assert.equal(hBad.win.SalishStocking.isAvailable(), false, "all-malformed waters must be rejected as unavailable");
  assert.notEqual(hBad.win.SalishStocking.getAvailability().reason, "network-error", "all-malformed payload must be rejected by validator, not crash into network-error");
  assert.equal(hBad.stLayer.disabled, true, "#stLayer must remain disabled for all-malformed payload");
  assert.equal(hBad.stLayer.checked, false);

  // (b) Mixed valid + malformed rows -> valid row survives, malformed rows stripped, no crash
  const mixedPayload = makeValidStocking({
    waters: [
      null,
      { id: "bad1", name: "Broken Lake", plants: null },
      {
        id: "w0",
        name: "Green Lake",
        county: "King",
        kind: "lake",
        lat: 47.679,
        lon: -122.33,
        last_date: "2026-12-26",
        total_fish: 1500,
        plants: [
          null,
          { date: "invalid", count: 999, species: "Trout" },
          { date: "2026-12-26", count: 1500, species: "Rainbow Trout", fish_per_lb: 2.5, lifestage: "Catchable" }
        ]
      }
    ]
  });
  const hMix = createStockingHarness({ fetchImpl: async () => makeResponse(mixedPayload) });
  await hMix.win.SalishStocking.ready;
  await flush();
  assert.equal(hMix.win.SalishStocking.isAvailable(), true, "valid water in mixed payload recovers");
  const rec = hMix.win.SalishStocking.recent(7);
  assert.equal(rec.length, 1);
  assert.equal(rec[0].name, "Green Lake");
  assert.equal(rec[0].fish, 1500);
});

test("4. fetch.js fetchOnce does not permanently pin unavailable or __fromCache responses and uses no-store on retry", async () => {
  const calls = [];
  let seq = 0;
  const responses = [
    // 1st: HTTP 200 unavailable JSON
    () => makeResponse({ status: "unavailable", waters: [] }),
    // 2nd: HTTP 200 cached response (x-st-from-cache: 1)
    () => makeResponse(makeValidStocking(), { fromCache: true }),
    // 3rd: HTTP 200 live valid response
    () => makeResponse(makeValidStocking(), { fromCache: false })
  ];
  const winListeners = new Map();
  const win = {
    addEventListener(t, fn) { if (!winListeners.has(t)) winListeners.set(t, []); winListeners.get(t).push(fn); },
    dispatchEvent(e) { for (const fn of winListeners.get(e.type) || []) fn(e); return true; }
  };
  const doc = { readyState: "complete", body: makeFakeElement("body"), addEventListener() {}, getElementById: () => null };
  const ctx = vm.createContext({
    window: win,
    document: doc,
    location: { href: "https://salish.test/map" },
    navigator: { onLine: true },
    URL,
    Event: FakeEvent,
    AbortController,
    setTimeout,
    clearTimeout,
    fetch: async (url, init) => {
      calls.push({ url, init });
      return responses[seq++]();
    }
  });
  vm.runInContext(FETCH_SRC, ctx);

  // Attempt 1: unavailable JSON must NOT be permanently pinned
  const r1 = await win.fetchOnce("./data/stocking.json");
  assert.equal(r1.status, "unavailable");
  win.dispatchEvent(new FakeEvent("salish:online"));

  // Attempt 2: cached response preserves __fromCache provenance, deduplicates within same offline session, and clears on salish:online
  const r2 = await win.fetchOnce("./data/stocking.json");
  assert.equal(r2.__fromCache, true, "x-st-from-cache provenance preserved");
  assert.equal(calls.length, 2, "unavailable response was not pinned; retry fetched fresh");
  assert.equal(calls[1].init.cache, "no-store", "retry after unavailable/online uses cache: no-store");
  const r2Dup = await win.fetchOnce("./data/stocking.json");
  assert.equal(r2Dup, r2, "same-session __fromCache response is deduplicated until online or no-store");
  assert.equal(calls.length, 2);

  // Attempt 3: online recovery clears __fromCache entry and fetches live valid response with no-store
  win.dispatchEvent(new FakeEvent("salish:online"));
  const r3 = await win.fetchOnce("./data/stocking.json");
  assert.equal(r3.__fromCache, false);
  assert.equal(r3.status, "ok");
  assert.equal(calls.length, 3, "__fromCache response was cleared on online; retry fetched fresh");
  assert.equal(calls[2].init.cache, "no-store", "retry after __fromCache uses cache: no-store");

  // Attempt 4: valid live response IS cached by fetchOnce
  const r4 = await win.fetchOnce("./data/stocking.json");
  assert.equal(r4, r3, "valid live response is reused by fetchOnce");
  assert.equal(calls.length, 3, "no extra network request for cached valid live response");
});

test("5. waters.js rejects __fromCache/stale/malformed stocking rows and recovers cleanly when stocking becomes available", async () => {
  const watersData = {
    waters: [
      {
        id: "green-lake",
        name: "Green Lake",
        type: "lake",
        region: "Seattle · King County",
        lat: 47.679,
        lon: -122.33,
        species: ["trout"],
        runs: [{ id: "r1", species: "trout", name: "Rainbow Trout", months: [{ m: 12, s: 2 }], sources: [] }],
        note: "Check WDFW rules."
      }
    ]
  };
  let stockAttempt = 0;
  const winListeners = new Map();
  const win = {
    SalishReady: false,
    SalishTime: { now: () => NOW_MS, onChange() {} },
    addEventListener(t, fn) { if (!winListeners.has(t)) winListeners.set(t, []); winListeners.get(t).push(fn); },
    dispatchEvent(e) { for (const fn of (winListeners.get(e.type) || []).slice()) fn(e); return true; }
  };
  const doc = {
    readyState: "complete",
    body: makeFakeElement("body"),
    addEventListener() {},
    getElementById: () => null,
    querySelector: () => null,
    querySelectorAll: () => [],
    createElement: (t) => makeFakeElement(t)
  };
  const ctx = vm.createContext({
    window: win,
    document: doc,
    location: { href: "https://salish.test/map" },
    navigator: { onLine: true },
    URL,
    Event: FakeEvent,
    CustomEvent: FakeCustomEvent,
    AbortController,
    requestAnimationFrame: (fn) => fn(),
    setTimeout: (fn) => { fn(); return 0; },
    clearTimeout() {},
    fetch: async (url) => {
      if (String(url).includes("waters.json")) return makeResponse(watersData);
      if (String(url).includes("stocking.json")) {
        stockAttempt++;
        if (stockAttempt === 1) return makeResponse(makeValidStocking(), { fromCache: true });
        return makeResponse(makeValidStocking(), { fromCache: false });
      }
      return makeResponse({}, { ok: false, status: 404 });
    }
  });

  vm.runInContext(FETCH_SRC, ctx);
  vm.runInContext(WATERS_SRC, ctx);
  win.SalishFetch.needDetails();
  await win.SalishWaters.ready;
  await flush();

  // Initial __fromCache stocking MUST NOT be trusted in water cards
  const htmlBefore = win.SalishWaters.calendarHTML("green-lake");
  assert.doesNotMatch(htmlBefore, /Recently stocked/, "waters.js must NOT trust __fromCache stocking payload");

  // Online recovery -> waters.js recovers cleanly
  win.dispatchEvent(new FakeEvent("online"));
  await flush();
  const htmlAfter = win.SalishWaters.calendarHTML("green-lake");
  assert.match(htmlAfter, /Recently stocked/, "waters.js must recover stocking strip after online retry");
  assert.match(htmlAfter, /Rainbow Trout/, "waters.js must render recovered stocking plant species");
});

test("6. discover.js Search omits rejected/cached rows and recovers stocking results + catchable/fry stock types after retry", async () => {
  const hook = "window.SalishSearch = {";
  assert.ok(DISCOVER_SRC.includes(hook));
  const discoverInstrumented = DISCOVER_SRC.replace(
    hook,
    "window.__loadLists = loadLists; window.__stockProvider = providers.find(p => p.rank === 35); " + hook
  );

  let attempt = 0;
  const h = createStockingHarness({
    useRealFetchJs: true,
    fetchImpl: async (url) => {
      if (String(url).includes("stocking.json")) {
        attempt++;
        if (attempt === 1) return makeResponse(makeValidStocking(), { fromCache: true });
        return makeResponse(makeValidStocking(), { fromCache: false });
      }
      return makeResponse({}, { ok: false, status: 404 });
    }
  });
  const opened = [];
  h.win.SalishReady = false;
  h.win.SalishStocking.openWater = (id) => { opened.push(id); return true; };

  vm.runInContext(discoverInstrumented, h.ctx);
  h.win.__loadLists();
  await h.win.SalishStocking.ready;
  await flush();

  // Initial cached/rejected feed -> search must return 0 results
  assert.equal(h.win.__stockProvider.search("green").length, 0, "must not index rejected/__fromCache stocking rows");

  // Online recovery delivers valid catchable + fry feed
  h.win.dispatchEvent(new FakeEvent("online"));
  await flush();

  const byName = h.win.__stockProvider.search("green");
  assert.equal(byName.length, 1, "Search must recover stocking results after online retry");
  assert.equal(byName[0].title, "Green Lake");

  const byCatchable = h.win.__stockProvider.search("catchable");
  assert.equal(byCatchable.length, 1, "Search must match catchable stock type after recovery");
  const byFry = h.win.__stockProvider.search("fry");
  assert.equal(byFry.length, 1, "Search must match fry stock type after recovery");

  byName[0].action();
  assert.deepEqual(opened, ["w0"]);
});

test("7. map-modes.js pending preset intent: ?activity=shore, rivers with saved off state, and Reset while pending (never checking disabled #stLayer)", async () => {
  // (a) ?activity=shore while stocking is pending (default desired=true)
  let resolveA;
  const hA = createStockingHarness({
    search: "?activity=shore",
    fetchImpl: () => new Promise((r) => { resolveA = r; })
  });
  vm.runInContext(MODES_SRC, hA.ctx);
  assert.equal(hA.stLayer.disabled, true, "shore pending: #stLayer stays disabled");
  assert.equal(hA.stLayer.checked, false, "shore pending: #stLayer stays unchecked");

  resolveA(makeResponse(makeValidStocking()));
  await hA.win.SalishStocking.ready;
  await flush();
  assert.equal(hA.stLayer.disabled, false, "shore resolved: #stLayer enabled");
  assert.equal(hA.stLayer.checked, false, "shore resolved: ?activity=shore intent honored (stLayer OFF)");

  // (b) ?activity=rivers with saved stLayer:false while stocking is pending
  let resolveB;
  const hB = createStockingHarness({
    search: "?activity=rivers",
    savedLayers: { stLayer: false },
    fetchImpl: () => new Promise((r) => { resolveB = r; })
  });
  vm.runInContext(MODES_SRC, hB.ctx);
  assert.equal(hB.stLayer.disabled, true, "rivers pending: #stLayer stays disabled before validation");
  assert.equal(hB.stLayer.checked, false, "rivers pending: #stLayer NEVER checked while disabled");

  resolveB(makeResponse(makeValidStocking()));
  await hB.win.SalishStocking.ready;
  await flush();
  assert.equal(hB.stLayer.disabled, false, "rivers resolved: #stLayer enabled");
  assert.equal(hB.stLayer.checked, true, "rivers resolved: ?activity=rivers intent overrides saved off once valid");

  // (c) Reset (#layersClear) while stocking is pending after ?activity=shore
  let resolveC;
  const hC = createStockingHarness({
    search: "?activity=shore",
    fetchImpl: () => new Promise((r) => { resolveC = r; })
  });
  vm.runInContext(MODES_SRC, hC.ctx);
  hC.layersClear.click();
  assert.equal(hC.stLayer.disabled, true, "Reset pending: #stLayer stays disabled before validation");
  assert.equal(hC.stLayer.checked, false, "Reset pending: #stLayer NEVER checked while disabled");

  resolveC(makeResponse(makeValidStocking()));
  await hC.win.SalishStocking.ready;
  await flush();
  assert.equal(hC.stLayer.disabled, false, "Reset resolved: #stLayer enabled");
  assert.equal(hC.stLayer.checked, true, "Reset resolved: All preset intent honored (stLayer ON)");
});

test("8. ONE shared stocking decision after reconnect: 500 + simultaneous second response MUST NOT split water card vs stocking controls/list/search", async () => {
  const watersData = {
    waters: [
      {
        id: "green-lake",
        name: "Green Lake",
        type: "lake",
        region: "Seattle · King County",
        lat: 47.679,
        lon: -122.33,
        species: ["trout"],
        runs: [{ id: "r1", species: "trout", name: "Rainbow Trout", months: [{ m: 12, s: 2 }], sources: [] }],
        note: "Check WDFW rules."
      }
    ]
  };
  const hook = "window.SalishSearch = {";
  const discoverInstrumented = DISCOVER_SRC.replace(
    hook,
    "window.__loadLists = loadLists; window.__stockProvider = providers.find(p => p.rank === 35); " + hook
  );

  let stockingCalls = 0;
  let phase = "initial"; // "initial" -> "reconnect_fail" -> "reconnect_ok"
  let failPhaseCalls = 0;

  const h = createStockingHarness({
    useRealFetchJs: true,
    fetchImpl: async (url) => {
      if (String(url).includes("waters.json")) return makeResponse(watersData);
      if (String(url).includes("stocking.json")) {
        stockingCalls++;
        if (phase === "initial") return makeResponse(makeValidStocking(), { fromCache: true });
        if (phase === "reconnect_fail") {
          failPhaseCalls++;
          // 1st request returns 500; if a 2nd simultaneous Waters request fires, it returns 200 valid!
          if (failPhaseCalls === 1) return makeResponse({}, { ok: false, status: 500 });
          return makeResponse(makeValidStocking(), { fromCache: false });
        }
        return makeResponse(makeValidStocking(), { fromCache: false });
      }
      return makeResponse({}, { ok: false, status: 404 });
    }
  });
  h.win.SalishReady = false;
  vm.runInContext(WATERS_SRC, h.ctx);
  vm.runInContext(discoverInstrumented, h.ctx);
  h.win.SalishFetch.needDetails();
  h.win.__loadLists();
  await h.win.SalishWaters.ready;
  await h.win.SalishStocking.ready;
  await flush();

  assert.equal(h.win.SalishStocking.isAvailable(), false);
  assert.doesNotMatch(h.win.SalishWaters.calendarHTML("green-lake"), /Recently stocked/);

  // Reconnect #1: stocking request gets 500. Waters must NOT issue a competing request that succeeds and splits card vs control!
  phase = "reconnect_fail";
  h.win.dispatchEvent(new FakeEvent("online"));
  await flush();

  assert.equal(failPhaseCalls, 1, "reconnect must issue ONE authoritative stocking request, not a second competing Waters request");
  assert.equal(h.win.SalishStocking.isAvailable(), false, "controls remain unavailable after 500");
  assert.equal(h.stLayer.disabled, true);
  assert.equal(h.stListBtn.disabled, true);
  assert.equal(h.win.__stockProvider.search("green").length, 0, "search remains empty after 500");
  assert.doesNotMatch(h.win.SalishWaters.calendarHTML("green-lake"), /Recently stocked/, "water card must NOT split from unavailable stocking controls");

  // Reconnect #2: authoritative stocking request succeeds -> controls, list, search, and water card all recover in lockstep
  phase = "reconnect_ok";
  h.win.dispatchEvent(new FakeEvent("online"));
  await flush();

  assert.equal(h.win.SalishStocking.isAvailable(), true);
  assert.equal(h.stLayer.disabled, false);
  assert.equal(h.stListBtn.disabled, false);
  assert.equal(h.win.__stockProvider.search("green").length, 1);
  assert.match(h.win.SalishWaters.calendarHTML("green-lake"), /Recently stocked/, "water card recovers in lockstep with authoritative stocking decision");
});

test("9. fetch.js preserves body.__fromCache provenance even without x-st-from-cache header and does not pin it", async () => {
  const calls = [];
  let seq = 0;
  const winListeners = new Map();
  const win = {
    addEventListener(t, fn) { if (!winListeners.has(t)) winListeners.set(t, []); winListeners.get(t).push(fn); },
    dispatchEvent(e) { for (const fn of winListeners.get(e.type) || []) fn(e); return true; }
  };
  const doc = { readyState: "complete", body: makeFakeElement("body"), addEventListener() {}, getElementById: () => null };
  const ctx = vm.createContext({
    window: win,
    document: doc,
    location: { href: "https://salish.test/map" },
    navigator: { onLine: true },
    URL,
    Event: FakeEvent,
    AbortController,
    setTimeout,
    clearTimeout,
    fetch: async (url, init) => {
      calls.push({ url, init });
      seq++;
      if (seq === 1) {
        // Body carries __fromCache: true without x-st-from-cache header
        return makeResponse(Object.assign(makeValidStocking(), { __fromCache: true }), { fromCache: false });
      }
      return makeResponse(makeValidStocking(), { fromCache: false });
    }
  });
  vm.runInContext(FETCH_SRC, ctx);

  const r1 = await win.fetchOnce("./data/stocking.json");
  assert.equal(r1.__fromCache, true, "fetchOnce must preserve body.__fromCache === true provenance");

  win.dispatchEvent(new FakeEvent("salish:online"));
  const r2 = await win.fetchOnce("./data/stocking.json");
  assert.equal(calls.length, 2, "body.__fromCache === true response must clear on online and not stay pinned");
  assert.equal(calls[1].init.cache, "no-store", "retry after body.__fromCache uses cache: no-store");
  assert.equal(r2.__fromCache, false);
});

test("10. malformed county (null/number/object/whitespace) and stale rows handled safely across stocking, waters, and discover + list click & catchable/fry lake search", async () => {
  const watersData = {
    waters: [
      {
        id: "green-lake",
        name: "Green Lake",
        type: "lake",
        region: "Seattle · King County",
        lat: 47.679,
        lon: -122.33,
        species: ["trout"],
        runs: [{ id: "r1", species: "trout", name: "Rainbow Trout", months: [{ m: 12, s: 2 }], sources: [] }],
        note: "Check WDFW rules."
      }
    ]
  };
  const payloadWithBadCountyAndStale = makeValidStocking({
    waters: [
      {
        id: "w-bad-county-num",
        name: "Green Lake",
        county: 12345,
        kind: "lake",
        lat: 47.679,
        lon: -122.33,
        last_date: "2026-12-26",
        total_fish: 1500,
        plants: [
          { date: "2026-12-26", count: 1500, species: "Rainbow Trout", fish_per_lb: 2.5, lifestage: "Catchable" },
          { date: "2025-01-01", count: 5000, species: "Stale Trout", fish_per_lb: 2.0, lifestage: "Catchable" }
        ]
      },
      {
        id: "w-bad-county-obj",
        name: "Pine Lake",
        county: { bad: true },
        kind: "lake",
        lat: 47.58,
        lon: -122.04,
        last_date: "2026-12-25",
        total_fish: 800,
        plants: [
          { date: "2026-12-25", count: 800, species: "Kokanee", fish_per_lb: 100, lifestage: "Fry" }
        ]
      },
      {
        id: "w-stale-only",
        name: "Ancient Lake",
        county: "   ",
        kind: "lake",
        last_date: "2025-01-01",
        total_fish: 500,
        plants: [
          { date: "2025-01-01", count: 500, species: "Old Trout", fish_per_lb: 2.0 }
        ]
      }
    ]
  });

  const hook = "window.SalishSearch = {";
  const discoverInstrumented = DISCOVER_SRC.replace(
    hook,
    "window.__loadLists = loadLists; window.__stockProvider = providers.find(p => p.rank === 35); " + hook
  );

  let attempt = 0;
  const h = createStockingHarness({
    useRealFetchJs: true,
    fetchImpl: async (url) => {
      if (String(url).includes("waters.json")) return makeResponse(watersData);
      if (String(url).includes("stocking.json")) {
        attempt++;
        if (attempt === 1) return makeResponse({}, { ok: false, status: 500 });
        return makeResponse(payloadWithBadCountyAndStale);
      }
      return makeResponse({}, { ok: false, status: 404 });
    }
  });
  h.win.SalishReady = false;
  vm.runInContext(WATERS_SRC, h.ctx);
  vm.runInContext(discoverInstrumented, h.ctx);
  h.win.SalishFetch.needDetails();
  h.win.__loadLists();
  await h.win.SalishWaters.ready;
  await h.win.SalishStocking.ready;
  await flush();

  // Recover via online retry
  h.win.dispatchEvent(new FakeEvent("online"));
  await flush();

  assert.equal(h.win.SalishStocking.isAvailable(), true);
  // Click #stListBtn -> opens cleanly without crashing on malformed county
  h.stListBtn.click();
  await flush();
  const listEl = h.findListEl();
  assert.ok(listEl && listEl.hidden === false, "clicking #stListBtn opens list cleanly with malformed counties");
  assert.doesNotMatch(listEl._rowsEl.innerHTML, /12345 County|\[object Object\] County/, "malformed non-string counties must not render as County text");

  // waters.js must not crash on numeric county and must exclude stale >120d plant rows
  const calHtml = h.win.SalishWaters.calendarHTML("green-lake");
  assert.match(calHtml, /Rainbow Trout/, "valid recent plant rendered on water card");
  assert.doesNotMatch(calHtml, /Stale Trout/, "stale >120d plant row excluded from water card");

  // discover.js: lake-type catchable & fry search, no malformed county text, stale-only water excluded
  const catchableHits = h.win.__stockProvider.search("catchable");
  assert.equal(catchableHits.length, 1);
  assert.equal(catchableHits[0].title, "Green Lake");
  assert.doesNotMatch(catchableHits[0].sub, /12345 County/);

  const fryHits = h.win.__stockProvider.search("fry");
  assert.equal(fryHits.length, 1);
  assert.equal(fryHits[0].title, "Pine Lake");
  assert.doesNotMatch(fryHits[0].sub, /\[object Object\] County/);

  assert.equal(h.win.__stockProvider.search("ancient").length, 0, "stale-only water excluded from search");
});

test("11. explicitIntent: saved stocking off + Reset/Shore during initial load cannot be overwritten by late restoreLayerToggles({ fromRestore: true })", async () => {
  let resolveFetch;
  const h = createStockingHarness({
    savedLayers: { stLayer: false },
    fetchImpl: () => new Promise((r) => { resolveFetch = r; })
  });

  assert.equal(typeof h.win.SalishStocking.hasExplicitIntent, "function", "SalishStocking.hasExplicitIntent must be exposed");
  assert.equal(h.win.SalishStocking.hasExplicitIntent(), false, "no explicit intent at boot");
  assert.equal(h.win.SalishStocking.getAvailability().desired, false);

  // User/Reset explicitly sets desired = true while pending
  h.win.SalishStocking.setDesired(true);
  assert.equal(h.win.SalishStocking.hasExplicitIntent(), true, "setDesired(true) records explicitIntent");
  assert.equal(h.win.SalishStocking.getAvailability().desired, true);

  // Late window.load restoreLayerToggles() tries to re-apply saved stLayer: false with { fromRestore: true }
  h.win.SalishStocking.setDesired(false, { fromRestore: true });
  assert.equal(h.win.SalishStocking.getAvailability().desired, true, "stale restoreLayerToggles must not overwrite explicit Reset intent");

  // Valid stocking feed resolves -> Reset (true) wins, not stale saved false
  resolveFetch(makeResponse(makeValidStocking()));
  await h.win.SalishStocking.ready;
  await flush();
  assert.equal(h.stLayer.disabled, false);
  assert.equal(h.stLayer.checked, true, "explicit Reset intent honored over stale window.load restore");

  // Also verify Shore preset (stLayer: false) cannot be overwritten by stale restoreLayerToggles(true, { fromRestore: true })
  const h2 = createStockingHarness({
    savedLayers: { stLayer: true },
    fetchImpl: async () => makeResponse(makeValidStocking())
  });
  h2.win.dispatchEvent(new FakeCustomEvent("salish:activity", { detail: { activity: "shore", layers: { stLayer: false } } }));
  assert.equal(h2.win.SalishStocking.hasExplicitIntent(), true, "salish:activity records explicitIntent");
  h2.win.SalishStocking.setDesired(true, { fromRestore: true });
  await h2.win.SalishStocking.ready;
  await flush();
  assert.equal(h2.stLayer.disabled, false);
  assert.equal(h2.stLayer.checked, false, "explicit Shore intent honored over stale window.load restore");
});

test("12. saved stocking off + switching to Rivers (salish:activity) or Reset (setDesired(true)) after first paint immediately fetches stocking.json without opening Layers", async () => {
  // Use real fetch.js so stocking.js defers initial fetch via whenDetails + afterFirstPaint (and skips start() because saved stLayer is false!)
  let stockingFetches = 0;
  let resolveStocking;
  const h = createStockingHarness({
    useRealFetchJs: true,
    savedLayers: { stLayer: false },
    fetchImpl: (url) => {
      if (String(url).includes("stocking.json")) {
        stockingFetches++;
        return new Promise((r) => { resolveStocking = r; });
      }
      return Promise.resolve(makeResponse({}, { ok: false, status: 404 }));
    }
  });
  await flush();

  // Because saved stLayer is false and Layers/details were never opened, stocking.json has NOT been fetched yet
  assert.equal(stockingFetches, 0, "saved off skips initial stocking.json fetch after first paint");
  assert.equal(h.win.SalishStocking.getAvailability().state, "pending");
  assert.equal(h.stLayer.disabled, true);
  assert.equal(h.stLayer.checked, false);

  // User switches to Rivers preset (salish:activity stLayer: true) WITHOUT opening Layers
  h.win.dispatchEvent(new FakeCustomEvent("salish:activity", { detail: { activity: "rivers", layers: { stLayer: true } } }));
  assert.equal(stockingFetches, 1, "switching to Rivers must immediately fetch stocking.json while pending");
  assert.equal(h.stLayer.disabled, true, "#stLayer stays disabled until validated");
  assert.equal(h.stLayer.checked, false, "#stLayer stays unchecked until validated");

  resolveStocking(makeResponse(makeValidStocking()));
  await h.win.SalishStocking.ready;
  await flush();
  assert.equal(h.win.SalishStocking.isAvailable(), true);
  assert.equal(h.stLayer.disabled, false);
  assert.equal(h.stLayer.checked, true, "#stLayer enables and checks once validated for Rivers");

  // Also test Reset (setDesired(true)) after first paint with saved stLayer: false
  let resetFetches = 0;
  const h2 = createStockingHarness({
    useRealFetchJs: true,
    savedLayers: { stLayer: false },
    fetchImpl: async (url) => {
      if (String(url).includes("stocking.json")) {
        resetFetches++;
        return makeResponse(makeValidStocking());
      }
      return makeResponse({}, { ok: false, status: 404 });
    }
  });
  await flush();
  assert.equal(resetFetches, 0, "saved off skips initial fetch before Reset");

  h2.win.SalishStocking.setDesired(true);
  assert.equal(resetFetches, 1, "Reset setDesired(true) must immediately fetch stocking.json while pending");
  await h2.win.SalishStocking.ready;
  await flush();
  assert.equal(h2.win.SalishStocking.isAvailable(), true);
  assert.equal(h2.stLayer.disabled, false);
  assert.equal(h2.stLayer.checked, true);
});
