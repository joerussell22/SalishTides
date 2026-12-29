// SalishTides EVOLVE R3 — H2 Recovery & Stocking Intent regression suite.
// Run: node --test tests/test_r3_h2_recovery_intent.mjs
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
const APP_SRC = readSite("app.js");

const NOW_ISO = "2026-12-28T18:00:00Z";
const NOW_MS = Date.parse(NOW_ISO);

function makePopulatedThisWeek() {
  return {
    generated_utc: "2026-12-28T12:00:00Z",
    status: "ok",
    days: 120,
    since: "2026-08-30",
    source_url: "https://data.wa.gov/d/6fex-3r7d",
    report_url: "https://wdfw.wa.gov/fishing/reports/stocking/trout-plants",
    plant_count: 3,
    waters: [
      {
        id: "w-green",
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
      },
      {
        id: "w-unmatched",
        name: "Hidden Pond",
        wdfw_name: "HIDDEN POND (PIERCE)",
        county: "Pierce",
        kind: "lake",
        lat: null,
        lon: null,
        last_date: "2026-12-25",
        total_fish: 400,
        plants: [
          { date: "2026-12-25", count: 400, species: "Rainbow Trout", fish_per_lb: 2.8, lifestage: "Catchable" }
        ]
      }
    ]
  };
}

function makePopulatedNoneThisWeek() {
  return {
    generated_utc: "2026-12-28T12:00:00Z",
    status: "ok",
    days: 120,
    since: "2026-08-30",
    source_url: "https://data.wa.gov/d/6fex-3r7d",
    report_url: "https://wdfw.wa.gov/fishing/reports/stocking/trout-plants",
    plant_count: 1,
    waters: [
      {
        id: "w-green",
        name: "Green Lake",
        wdfw_name: "GREEN LK (KING)",
        county: "King",
        kind: "lake",
        lat: 47.679,
        lon: -122.33,
        last_date: "2026-12-08",
        total_fish: 1200,
        plants: [
          { date: "2026-12-08", count: 1200, species: "Rainbow Trout", fish_per_lb: 2.4, lifestage: "Catchable" }
        ]
      }
    ]
  };
}

function makeWatersCatalog() {
  return {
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
}

function makeResponse(body, { ok = true, status = 200, redirected = false, headers = {}, exactHeaderCase = false } = {}) {
  return {
    ok,
    status,
    redirected,
    headers: {
      get(name) {
        if (Object.prototype.hasOwnProperty.call(headers, name)) return headers[name];
        if (!exactHeaderCase) {
          const low = String(name).toLowerCase();
          for (const k of Object.keys(headers)) {
            if (k.toLowerCase() === low) return headers[k];
          }
        }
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
      for (const fn of (listeners.get(e.type) || []).slice()) fn(e);
      return true;
    },
    click() {
      if (this.disabled) return;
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
    focus() { el._focused = true; },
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
      if (sel === "#stRetryBtn") return findById(el, "stRetryBtn");
      if (sel === "#stStatus") return findById(el, "stStatus");
      return null;
    },
    querySelectorAll(sel) {
      if (sel === 'input[type="checkbox"]') {
        const out = [];
        const walk = (node) => {
          for (const c of node.children || []) {
            if (c.tagName === "INPUT" && c.type === "checkbox") out.push(c);
            if (c._stLayer) out.push(c._stLayer);
            if (c._wLayer) out.push(c._wLayer);
            walk(c);
          }
        };
        walk(el);
        return out;
      }
      if (sel === ".st-seg button") return [];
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

function findById(root, id) {
  if (!root) return null;
  if (root.id === id) return root;
  if (root._stLayer && root._stLayer.id === id) return root._stLayer;
  if (root._stListBtn && root._stListBtn.id === id) return root._stListBtn;
  if (root._wLayer && root._wLayer.id === id) return root._wLayer;
  if (root._wListBtn && root._wListBtn.id === id) return root._wListBtn;
  if (root._wSub && root._wSub.id === id) return root._wSub;
  for (const c of root.children || []) {
    const hit = findById(c, id);
    if (hit) return hit;
  }
  return null;
}

async function flush() {
  for (let i = 0; i < 6; i++) {
    await Promise.resolve();
    await new Promise((r) => setImmediate(r));
  }
}

function createFetchEnv({ fetchImpl, online = true, hasMap = false } = {}) {
  const winListeners = new Map();
  const body = makeFakeElement("body");
  let offBar = null;
  const origAppend = body.appendChild.bind(body);
  body.appendChild = (el) => {
    origAppend(el);
    if (el.id === "stOfflineBar") offBar = el;
    return el;
  };
  const win = {
    location: { href: "https://salish.test/map", pathname: "/map", search: "", hash: "" },
    navigator: { onLine: online },
    addEventListener(t, fn) { if (!winListeners.has(t)) winListeners.set(t, []); winListeners.get(t).push(fn); },
    dispatchEvent(e) { for (const fn of (winListeners.get(e.type) || []).slice()) fn(e); return true; }
  };
  win.window = win.self = win;
  const doc = {
    readyState: "complete",
    body,
    addEventListener() {},
    getElementById(id) {
      if (hasMap && id === "map") return makeFakeElement("div", "map");
      return findById(body, id);
    },
    createElement(tag) { return makeFakeElement(tag); }
  };
  const ctx = vm.createContext({
    window: win,
    self: win,
    document: doc,
    location: win.location,
    navigator: win.navigator,
    URL,
    Event: FakeEvent,
    CustomEvent: FakeCustomEvent,
    AbortController,
    setTimeout,
    clearTimeout,
    fetch: fetchImpl
  });
  vm.runInContext(FETCH_SRC, ctx);
  return { win, doc, get offBar() { return offBar; } };
}

function createFullHarness({
  fetchImpl,
  storageBacking = new Map(),
  storageApi = null,
  throwOnLocalStorageAccess = false,
  withWaters = false,
  withDiscover = false,
  withModes = false,
  withAppLayerSync = false,
  search = "",
  salishReady = true,
  hasMap = false
} = {}) {
  const winListeners = new Map();
  const docListeners = new Map();
  const panel = makeFakeElement("div", "layers");
  const layersClear = makeFakeElement("button", "layersClear");
  const layersBtn = makeFakeElement("button", "layersBtn");
  const layersCount = makeFakeElement("span", "layersCount");
  const body = makeFakeElement("body");
  const docEl = makeFakeElement("html");
  const windBox = makeFakeElement("input");
  windBox.type = "checkbox";
  windBox.setAttribute("data-layer", "wind");
  windBox.checked = true;
  panel.appendChild(windBox);

  const mapLayers = new Map();
  const mapSources = new Map();
  const reconOpened = [];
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
    getCanvas() { return { style: {} }; },
    getContainer() { return makeFakeElement("div"); },
    getCanvasContainer() { return makeFakeElement("div"); },
    getBearing() { return 0; },
    getPitch() { return 0; },
    getZoom() { return 10; }
  };

  const location = { href: "https://salish.test/map" + search, search, pathname: "/map", hash: "" };
  const navigator = { onLine: true };
  const history = {
    state: null,
    replaceState(s) { this.state = s; },
    pushState(s, _, url) { this.state = s; location.search = url.slice(location.pathname.length); }
  };

  let setItemCount = 0;
  let getItemCount = 0;
  const defaultStorage = {
    getItem(k) { getItemCount++; return storageBacking.has(k) ? storageBacking.get(k) : null; },
    setItem(k, v) { setItemCount++; storageBacking.set(k, String(v)); },
    removeItem(k) { storageBacking.delete(k); }
  };

  const win = {
    URLSearchParams,
    location,
    navigator,
    history,
    SalishReady: salishReady,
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

  const doc = {
    readyState: "complete",
    body,
    documentElement: docEl,
    activeElement: null,
    getElementById(id) {
      if (hasMap && id === "map") return makeFakeElement("div", "map");
      if (id === "layers") return panel;
      if (id === "layersClear") return layersClear;
      if (id === "layersBtn") return layersBtn;
      if (id === "layersCount") return layersCount;
      return findById(panel, id) || findById(body, id);
    },
    querySelector(sel) {
      if (sel === "#stListBtn .st-count") {
        const b = findById(panel, "stListBtn");
        return b ? b._countSpan : null;
      }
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

  const sandbox = {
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
    requestAnimationFrame: (fn) => fn(),
    setTimeout: (fn) => { fn(); return 0; },
    clearTimeout() {},
    fetch: fetchImpl
  };
  if (throwOnLocalStorageAccess) {
    Object.defineProperty(sandbox, "localStorage", {
      get() { throw new Error("SecurityError: localStorage denied"); },
      enumerable: true
    });
  } else {
    sandbox.localStorage = storageApi || defaultStorage;
  }

  const ctx = vm.createContext(sandbox);
  vm.runInContext(FETCH_SRC, ctx);
  vm.runInContext(STOCKING_SRC, ctx);
  if (withWaters) vm.runInContext(WATERS_SRC, ctx);
  if (withDiscover) {
    const hook = "window.SalishSearch = {";
    const discoverInstrumented = DISCOVER_SRC.replace(
      hook,
      "window.__loadLists = loadLists; window.__stockProvider = providers.find(p => p.rank === 35); " + hook
    );
    vm.runInContext(discoverInstrumented, ctx);
  }
  if (withModes) vm.runInContext(MODES_SRC, ctx);

  // Optionally execute the EXACT layer save/restore/clear block from site/app.js (unmodified!)
  if (withAppLayerSync) {
    const start = APP_SRC.indexOf("  var LAYERS_OPEN_KEY =");
    const end = APP_SRC.indexOf("  function syncBelowWx()");
    assert.ok(start > 0 && end > start, "located app.js layer persistence block");
    const resetStart = APP_SRC.indexOf("  if (layersClear) layersClear.addEventListener");
    const resetEnd = APP_SRC.indexOf("  if (lyWxBtn) lyWxBtn.addEventListener");
    assert.ok(resetStart > 0 && resetEnd > resetStart, "located app.js layersClear block");
    const blockSrc =
      "var panel = document.getElementById('layers'), layersClear = document.getElementById('layersClear');\n" +
      "function updateLayersBadge() {}\n" +
      APP_SRC.slice(start, end) + "\n" +
      APP_SRC.slice(resetStart, resetEnd) + "\n" +
      "panel.addEventListener('change', function () { saveLayerToggles(); });\n" +
      "window.__appSaveLayerToggles = saveLayerToggles;\n" +
      "window.__appRestoreLayerToggles = restoreLayerToggles;\n";
    vm.runInContext(blockSrc, ctx);
  }

  return {
    ctx,
    win,
    doc,
    body,
    panel,
    windBox,
    layersClear,
    mapLayers,
    mapSources,
    reconOpened,
    storageBacking,
    get setItemCount() { return setItemCount; },
    get getItemCount() { return getItemCount; },
    resetStorageCounters() { setItemCount = 0; getItemCount = 0; },
    get stLayer() { return findById(panel, "stLayer"); },
    get stListBtn() { return findById(panel, "stListBtn"); },
    get stRetryBtn() { return findById(panel, "stRetryBtn"); },
    get stStatus() { return findById(panel, "stStatus"); },
    get stCountText() {
      const b = findById(panel, "stListBtn");
      return b && b._countSpan ? b._countSpan.textContent : "";
    },
    findListEl() { return body.children.find((c) => c.className === "st-list") || null; }
  };
}

test("1. fetch.js keeps coalesced pending requests & shared labeled snapshots, and bypasses cache with ONE no-store refresh on explicit retry without online event", async () => {
  let resolveFirst;
  const calls = [];
  let seq = 0;
  const env = createFetchEnv({
    fetchImpl: (url, init) => {
      calls.push({ url, cache: init && init.cache, hasSignal: !!(init && init.signal) });
      seq++;
      if (seq === 1) return new Promise((r) => { resolveFirst = r; });
      if (seq === 2) return Promise.resolve(makeResponse({ status: "ok", v: "live-1" }));
      if (seq === 3) return Promise.resolve(makeResponse({ status: "unavailable" }));
      return Promise.resolve(makeResponse({ status: "ok", v: "live-2" }));
    }
  });

  // Coalesced pending requests: 2 concurrent calls -> 1 fetch
  const pA = env.win.fetchOnce("./data/stocking.json");
  const pB = env.win.fetchOnce("./data/stocking.json");
  assert.equal(pA, pB, "pending requests coalesce to same promise");
  assert.equal(calls.length, 1);

  // Resolve as labeled cached snapshot via X-Salish-Cached: 1
  resolveFirst(makeResponse({ status: "ok", v: "cached" }, { headers: { "X-Salish-Cached": "1" }, exactHeaderCase: true }));
  const r1 = await pA;
  assert.equal(r1.__fromCache, true, "X-Salish-Cached: 1 sets __fromCache: true");

  // Shared labeled snapshot for same-session plain fetchOnce (Requirement 1)
  const r1Shared = await env.win.fetchOnce("./data/stocking.json");
  assert.equal(r1Shared, r1, "same-session plain fetchOnce reuses labeled snapshot");
  assert.equal(calls.length, 1);

  // Explicit retry WITHOUT online event bypasses cached fallback with ONE no-store refresh (Requirement 2)
  const r2 = await env.win.fetchOnce("./data/stocking.json", { retry: true });
  assert.equal(calls.length, 2, "explicit retry bypassed cached snapshot without online event");
  assert.equal(calls[1].cache, "no-store", "explicit retry uses cache: no-store");
  assert.equal(r2.__fromCache, false);
  assert.equal(r2.v, "live-1");

  // Unavailable sets forceLive[key]; subsequent call with custom opts (e.g. { signal }) MUST still enforce cache: no-store
  const r3 = await env.win.SalishFetch.retry("./data/stocking.json");
  assert.equal(r3.status, "unavailable");
  assert.equal(calls.length, 3);
  assert.equal(calls[2].cache, "no-store");

  const ctl = new AbortController();
  const r4 = await env.win.fetchOnce("./data/stocking.json", { signal: ctl.signal });
  assert.equal(calls.length, 4);
  assert.equal(calls[3].cache, "no-store", "forceLive[key] forces cache: no-store even when opts object is passed");
  assert.equal(calls[3].hasSignal, true, "caller signal preserved alongside forced no-store");
  assert.equal(r4.v, "live-2");
});

test("2. fetch.js on mapPage refreshes stale/cached/vetoing boot.json on explicit no-store retry without online event", async () => {
  let bootCalls = 0;
  let stockCalls = 0;
  const bootCaches = [];
  const env = createFetchEnv({
    hasMap: true,
    fetchImpl: async (url, init) => {
      if (String(url).includes("boot.json")) {
        bootCalls++;
        bootCaches.push(init && init.cache);
        if (bootCalls === 1) return makeResponse({ available_feeds: ["live_obs.json"] });
        return makeResponse({ available_feeds: ["live_obs.json", "stocking.json"] });
      }
      stockCalls++;
      assert.equal(init.cache, "no-store");
      return makeResponse(makePopulatedThisWeek());
    }
  });
  await flush();
  await assert.rejects(() => env.win.fetchOnce("./data/stocking.json"), /Feed not published/);
  assert.equal(stockCalls, 0);

  // Explicit retry without online event re-checks boot.json with no-store and recovers
  const d = await env.win.fetchOnce("./data/stocking.json", { cache: "no-store" });
  assert.equal(bootCalls, 2);
  assert.equal(bootCaches[1], "no-store");
  assert.equal(stockCalls, 1);
  assert.equal(d.status, "ok");
});

test("3. fetch.js honors x-st-from-cache, X-Salish-Cached, x-salish-cached, AND body __fromCache in retryConnection() and guards retryId in finally()", async () => {
  const rejectCases = [
    { name: "x-st-from-cache header", resp: () => makeResponse({ generated_utc: NOW_ISO }, { headers: { "x-st-from-cache": "1" }, exactHeaderCase: true }) },
    { name: "X-Salish-Cached header", resp: () => makeResponse({ generated_utc: NOW_ISO }, { headers: { "X-Salish-Cached": "1" }, exactHeaderCase: true }) },
    { name: "x-salish-cached lowercase header", resp: () => makeResponse({ generated_utc: NOW_ISO }, { headers: { "x-salish-cached": "1" }, exactHeaderCase: true }) },
    { name: "body __fromCache: true", resp: () => makeResponse({ generated_utc: NOW_ISO, __fromCache: true }) }
  ];

  for (const tc of rejectCases) {
    let onlineCount = 0;
    const env = createFetchEnv({ online: false, fetchImpl: async () => tc.resp() });
    env.win.addEventListener("salish:online", () => onlineCount++);
    env.offBar._btnEl.click();
    await flush();
    assert.equal(onlineCount, 0, `${tc.name}: must NOT emit salish:online`);
    assert.equal(env.offBar.hidden, false, `${tc.name}: offline bar stays visible`);
    assert.match(env.offBar._spanEl.textContent, /Still offline/);
    assert.equal(env.offBar._btnEl.disabled, false);
  }

  // Late retry #1 settlement must NOT overwrite active retry #2 button state
  let reject1, resolve2;
  let seq = 0;
  let onlineCount = 0;
  const env = createFetchEnv({
    online: false,
    fetchImpl: () => {
      seq++;
      if (seq === 1) return new Promise((_, rej) => { reject1 = rej; });
      return new Promise((res) => { resolve2 = res; });
    }
  });
  env.win.addEventListener("salish:online", () => onlineCount++);
  env.offBar._btnEl.click(); // Retry #1
  assert.equal(env.offBar._btnEl.disabled, true);
  env.win.dispatchEvent(new FakeEvent("offline")); // bumps retryId & resets button
  assert.equal(env.offBar._btnEl.disabled, false);
  env.offBar._btnEl.click(); // Retry #2 active
  assert.equal(env.offBar._btnEl.disabled, true);
  assert.equal(env.offBar._btnEl.textContent, "Checking…");

  // Retry #1 fails late -> MUST NOT re-enable button or overwrite label while Retry #2 is in-flight
  reject1(new Error("late timeout"));
  await flush();
  assert.equal(env.offBar._btnEl.disabled, true, "late retry #1 must not re-enable button during active retry #2");
  assert.equal(env.offBar._btnEl.textContent, "Checking…");

  // Retry #2 succeeds live -> recovers cleanly
  resolve2(makeResponse({ generated_utc: NOW_ISO }));
  await flush();
  assert.equal(onlineCount, 1);
  assert.equal(env.offBar.hidden, true);
  assert.equal(env.offBar._btnEl.disabled, false);
  assert.equal(env.offBar._btnEl.textContent, "Retry");
});

test("4. Guarded monotonic retry epochs: late errors AND late cached/unavailable outcomes never evict or overwrite fresher live state in fetch.js & stocking.js", async () => {
  // (a) fetch.js: stale Request #1 rejects late after fresher Request #2 succeeded live
  let reject1;
  let seq = 0;
  const calls = [];
  const env = createFetchEnv({
    fetchImpl: (url, init) => {
      calls.push({ url, cache: init && init.cache });
      seq++;
      if (seq === 1) return new Promise((_, rej) => { reject1 = rej; });
      return Promise.resolve(makeResponse({ status: "ok", version: 2 }));
    }
  });
  const p1 = env.win.fetchOnce("./data/stocking.json").catch((e) => ({ err: e.message }));
  const p2 = env.win.fetchOnce("./data/stocking.json", { cache: "no-store" });
  const r2 = await p2;
  assert.equal(r2.version, 2);

  reject1(new Error("late failure"));
  await p1;
  await flush();

  // Fresher live promise is still cached and NOT evicted by stale p1's error
  const rAfter = await env.win.fetchOnce("./data/stocking.json");
  assert.equal(rAfter.version, 2);
  assert.equal(calls.length, 2, "stale late error did not evict fresher live cache");

  // (b) stocking.js: stale Request #1 rejects late after Retry #2 succeeded live
  let rejectStock1;
  let stockSeq = 0;
  const h = createFullHarness({
    fetchImpl: (url) => {
      if (String(url).includes("stocking.json")) {
        stockSeq++;
        if (stockSeq === 1) return new Promise((_, rej) => { rejectStock1 = rej; });
        return Promise.resolve(makeResponse(makePopulatedThisWeek()));
      }
      return Promise.resolve(makeResponse({}, { ok: false, status: 404 }));
    }
  });
  assert.equal(stockSeq, 1);
  const retryP = h.win.SalishStocking.retry();
  await retryP;
  await flush();
  assert.equal(h.win.SalishStocking.isAvailable(), true);
  assert.equal(h.stLayer.disabled, false);
  assert.equal(h.stLayer.checked, true);

  // Stale Request #1 rejects LATE -> must NOT revert state to unavailable!
  rejectStock1(new Error("late network abort"));
  await flush();
  assert.equal(h.win.SalishStocking.isAvailable(), true, "late error must not overwrite fresher available stocking state");
  assert.equal(h.stLayer.disabled, false);
  assert.equal(h.stLayer.checked, true);
  assert.equal(h.stListBtn.disabled, false);
  assert.equal(h.stCountText, "2 ▸");
});

test("5. Three fixed-clock stocking fixtures (a) OK-empty unavailable, (b) valid populated within 7 days, (c) valid populated with none this week — exact pins/list/cards/search", async () => {
  // (a) OK-empty unavailable (both {status:'ok', waters:[]} and {status:'ok', entries:[], lakes:[]})
  for (const emptyPayload of [
    { generated_utc: "2026-12-28T12:00:00Z", status: "ok", waters: [] },
    { generated_utc: "2026-12-28T12:00:00Z", status: "ok", entries: [], lakes: [] }
  ]) {
    const hEmpty = createFullHarness({
      withWaters: true,
      withDiscover: true,
      salishReady: false,
      fetchImpl: async (url) => {
        if (String(url).includes("waters.json")) return makeResponse(makeWatersCatalog());
        if (String(url).includes("stocking.json")) return makeResponse(emptyPayload);
        return makeResponse({}, { ok: false, status: 404 });
      }
    });
    hEmpty.win.SalishFetch.needDetails();
    hEmpty.win.__loadLists();
    await hEmpty.win.SalishWaters.ready;
    await hEmpty.win.SalishStocking.ready;
    await flush();

    assert.equal(hEmpty.win.SalishStocking.isAvailable(), false, "OK-empty treated as unavailable");
    assert.equal(hEmpty.win.SalishStocking.getAvailability().reason, "empty-unavailable");
    assert.equal(hEmpty.stLayer.disabled, true);
    assert.equal(hEmpty.stLayer.checked, false);
    assert.equal(hEmpty.stListBtn.disabled, true);
    assert.equal(hEmpty.stCountText, "Unavailable");
    assert.equal(hEmpty.mapSources.has("st-lakes"), false, "zero false map pins on OK-empty");
    assert.equal(hEmpty.win.SalishStocking.open(), false, "list refuses to open on OK-empty");
    assert.doesNotMatch(hEmpty.win.SalishWaters.calendarHTML("green-lake"), /Recently stocked/, "no false card badge on OK-empty");
    assert.equal(hEmpty.win.__stockProvider.search("green").length, 0, "zero false search results on OK-empty");
    assert.equal(hEmpty.stRetryBtn.hidden, false, "retry button visible on OK-empty unavailable");
    assert.equal(hEmpty.stRetryBtn.disabled, false);
  }

  // (b) Valid populated within 7 days (2 waters: 1 geocoded + 1 list-only)
  {
    const hPop = createFullHarness({
      withWaters: true,
      withDiscover: true,
      salishReady: true,
      fetchImpl: async (url) => {
        if (String(url).includes("waters.json")) return makeResponse(makeWatersCatalog());
        if (String(url).includes("stocking.json")) return makeResponse(makePopulatedThisWeek());
        return makeResponse({}, { ok: false, status: 404 });
      }
    });
    hPop.win.SalishFetch.needDetails();
    hPop.win.__loadLists();
    await hPop.win.SalishWaters.ready;
    await hPop.win.SalishStocking.ready;
    await flush();

    assert.equal(hPop.win.SalishStocking.isAvailable(), true);
    assert.equal(hPop.stLayer.disabled, false);
    assert.equal(hPop.stLayer.checked, true);
    assert.equal(hPop.stListBtn.disabled, false);
    assert.equal(hPop.stCountText, "2 ▸", "exact 7-day water count");
    assert.equal(hPop.stRetryBtn.hidden, true, "retry button hidden when available");

    const src = hPop.mapSources.get("st-lakes");
    assert.ok(src, "st-lakes map source added");
    assert.equal(src.data.features.length, 1, "exact map pin count = 1 (only geocoded lake gets a pin)");
    assert.equal(src.data.features[0].properties.name, "Green Lake");
    assert.equal(hPop.mapLayers.get("st-pt").visibility, "visible");

    hPop.stListBtn.click();
    await flush();
    const listEl = hPop.findListEl();
    assert.ok(listEl && listEl.hidden === false, "actual stocking list opens");
    assert.match(listEl._sumEl.textContent, /2,900 fish · 2 waters · last 7 days/);
    assert.match(listEl._rowsEl.innerHTML, /Green Lake/);
    assert.match(listEl._rowsEl.innerHTML, /Hidden Pond/);

    assert.match(hPop.win.SalishWaters.calendarHTML("green-lake"), /Recently stocked/);
    assert.equal(hPop.win.__stockProvider.search("green").length, 1);
    assert.equal(hPop.win.__stockProvider.search("hidden").length, 1);
    assert.equal(hPop.win.__stockProvider.search("catchable").length, 2);
    assert.equal(hPop.win.__stockProvider.search("fry").length, 1);
  }

  // (c) Valid populated with none this week (planted 20 days ago, within 120-day window)
  {
    const hOlder = createFullHarness({
      withWaters: true,
      withDiscover: true,
      salishReady: true,
      fetchImpl: async (url) => {
        if (String(url).includes("waters.json")) return makeResponse(makeWatersCatalog());
        if (String(url).includes("stocking.json")) return makeResponse(makePopulatedNoneThisWeek());
        return makeResponse({}, { ok: false, status: 404 });
      }
    });
    hOlder.win.SalishFetch.needDetails();
    hOlder.win.__loadLists();
    await hOlder.win.SalishWaters.ready;
    await hOlder.win.SalishStocking.ready;
    await flush();

    assert.equal(hOlder.win.SalishStocking.isAvailable(), true, "valid populated >7d feed is available");
    assert.equal(hOlder.stLayer.disabled, false);
    assert.equal(hOlder.stLayer.checked, true);
    assert.equal(hOlder.stListBtn.disabled, false);
    assert.equal(hOlder.stCountText, "0 ▸", "exact 7-day count is 0 ▸ (not Unavailable)");
    assert.equal(hOlder.stRetryBtn.hidden, true);

    const src = hOlder.mapSources.get("st-lakes");
    assert.ok(src, "120-day map pin still rendered");
    assert.equal(src.data.features.length, 1);
    assert.equal(src.data.features[0].properties.ago, 20);

    hOlder.stListBtn.click();
    await flush();
    const listEl = hOlder.findListEl();
    assert.ok(listEl && listEl.hidden === false, "stocking list opens cleanly when 0 this week");
    assert.match(listEl._rowsEl.innerHTML, /No WDFW plants reported in the last 7 days/);
    assert.match(listEl._rowsEl.innerHTML, /Show last 120 days/);

    assert.match(hOlder.win.SalishWaters.calendarHTML("green-lake"), /Recently stocked/);
    assert.equal(hOlder.win.__stockProvider.search("green").length, 1);
  }
});

test("6. Accessible >=44px keyboard-focusable + aria-live retry recovers from unavailable to populated via no-store bypass WITHOUT an online event", async () => {
  const stockCalls = [];
  let attempt = 0;
  let resolveRetry;
  const h = createFullHarness({
    withWaters: true,
    withDiscover: true,
    salishReady: true,
    fetchImpl: (url, init) => {
      if (String(url).includes("waters.json")) return Promise.resolve(makeResponse(makeWatersCatalog()));
      if (String(url).includes("stocking.json")) {
        stockCalls.push({ cache: init && init.cache });
        attempt++;
        // Initial load returns X-Salish-Cached: 1 cached fallback while online (no online event will ever fire!)
        if (attempt === 1) {
          return Promise.resolve(makeResponse(makePopulatedThisWeek(), { headers: { "X-Salish-Cached": "1" }, exactHeaderCase: true }));
        }
        return new Promise((r) => { resolveRetry = r; });
      }
      return Promise.resolve(makeResponse({}, { ok: false, status: 404 }));
    }
  });
  h.win.SalishFetch.needDetails();
  h.win.__loadLists();
  await h.win.SalishWaters.ready;
  await h.win.SalishStocking.ready;
  await flush();

  // Verify unavailable state + accessible >=44px keyboard-focusable + aria-live retry control
  assert.equal(h.win.SalishStocking.isAvailable(), false);
  assert.equal(h.stLayer.disabled, true);
  assert.equal(h.stLayer.checked, false);
  assert.equal(h.stListBtn.disabled, true);
  assert.equal(h.stCountText, "Unavailable");
  assert.equal(h.mapSources.has("st-lakes"), false);
  assert.equal(h.win.__stockProvider.search("green").length, 0);
  assert.doesNotMatch(h.win.SalishWaters.calendarHTML("green-lake"), /Recently stocked/);

  const retryBtn = h.stRetryBtn;
  const statusEl = h.stStatus;
  assert.ok(retryBtn, "#stRetryBtn mounted in .st-group");
  assert.equal(retryBtn.tagName, "BUTTON");
  assert.equal(retryBtn.type, "button", "native button is keyboard focusable & activates on Enter/Space");
  assert.ok(retryBtn.tabIndex >= 0);
  assert.equal(retryBtn.getAttribute("data-st-retry"), "1");
  assert.ok(parseInt(retryBtn.style.minHeight, 10) >= 44, "retry button min-height >= 44px");
  assert.ok(parseInt(retryBtn.style.minWidth, 10) >= 44, "retry button min-width >= 44px");
  assert.equal(retryBtn.hidden, false);
  assert.equal(retryBtn.disabled, false);

  assert.ok(statusEl, "#stStatus aria-live region mounted in .st-group");
  assert.equal(statusEl.getAttribute("role"), "status");
  assert.equal(statusEl.getAttribute("aria-live"), "polite");
  assert.match(statusEl.textContent, /unavailable/i);

  // Focus and activate retry WITHOUT dispatching any online or salish:online event
  retryBtn.focus();
  assert.equal(retryBtn._focused, true);
  retryBtn.click();
  // Rapid second click while checking must NOT issue duplicate fetch
  retryBtn.click();
  assert.equal(stockCalls.length, 2, "ONE live retry issued (no duplicate)");
  assert.equal(stockCalls[1].cache, "no-store", "retry bypasses SW cache via cache: no-store");
  assert.equal(retryBtn.disabled, true);
  assert.equal(retryBtn.getAttribute("aria-busy"), "true");
  assert.match(statusEl.textContent, /Checking/i);

  // Resolve live populated payload -> full lockstep recovery across controls, pins, list, water cards, search
  resolveRetry(makeResponse(makePopulatedThisWeek()));
  await h.win.SalishStocking.ready;
  await flush();

  assert.equal(h.win.SalishStocking.isAvailable(), true);
  assert.equal(retryBtn.hidden, true, "retry button hides after recovery");
  assert.match(statusEl.textContent, /restored/i, "aria-live announces recovery");
  assert.equal(h.stLayer.disabled, false);
  assert.equal(h.stLayer.checked, true);
  assert.equal(h.stListBtn.disabled, false);
  assert.equal(h.stCountText, "2 ▸");
  assert.equal(h.mapSources.get("st-lakes").data.features.length, 1, "exact geocoded pin count after recovery");

  // Clicking #stListBtn actually opens the list after recovery
  h.stListBtn.click();
  await flush();
  const listEl = h.findListEl();
  assert.ok(listEl && listEl.hidden === false, "actual stocking list opens after retry recovery");
  assert.match(listEl._rowsEl.innerHTML, /Green Lake/);
  assert.match(h.win.SalishWaters.calendarHTML("green-lake"), /Recently stocked/);
  assert.equal(h.win.__stockProvider.search("green").length, 1);
});

test("7. Persist ONLY deliberate #stLayer intent (even when disabled), merge without clobbering other keys, reload both ways (ON & OFF) and Reset, restoreLayerToggles NEVER writes", async () => {
  const sharedStorage = new Map([
    ["st-layers-v1", JSON.stringify({ wind: false, depth: true, _base: "sat", stLayer: true })]
  ]);

  // --- Phase A: Reload ON -> OFF (deliberate Shore preset while #stLayer is disabled/unavailable) ---
  const h1 = createFullHarness({
    storageBacking: sharedStorage,
    withModes: true,
    withAppLayerSync: true,
    fetchImpl: async () => makeResponse({}, { ok: false, status: 500 })
  });
  await h1.win.SalishStocking.ready;
  await flush();
  assert.equal(h1.stLayer.disabled, true);
  assert.equal(h1.stLayer.checked, false);

  // User picks Shore preset (stLayer: false) while #stLayer is disabled
  h1.win.SalishModes.setActivity("shore");
  await flush();
  const savedAfterOff = JSON.parse(sharedStorage.get("st-layers-v1"));
  assert.equal(savedAfterOff.stLayer, false, "deliberate OFF intent persisted even while #stLayer is disabled");
  assert.equal(savedAfterOff.depth, true, "other saved keys preserved (never clobbered)");
  assert.equal(savedAfterOff._base, "sat", "_base key preserved (never clobbered)");

  // --- Phase B: Reload (boot #2) -> restoreLayerToggles MUST NEVER write to storage, and honors OFF on recovery ---
  const h2b = createFullHarness({
    storageBacking: sharedStorage,
    withAppLayerSync: true,
    fetchImpl: async () => makeResponse(makePopulatedThisWeek())
  });
  h2b.resetStorageCounters();
  h2b.win.__appRestoreLayerToggles();
  assert.equal(h2b.setItemCount, 0, "restoreLayerToggles MUST NEVER write to localStorage");
  assert.equal(h2b.win.SalishStocking.getAvailability().desired, false);
  h2b.win.SalishFetch.needDetails();
  await h2b.win.SalishStocking.ready;
  await flush();
  assert.equal(h2b.stLayer.disabled, false);
  assert.equal(h2b.stLayer.checked, false, "OFF intent survived reload");
  assert.equal(h2b.mapSources.has("st-lakes"), false, "no pins rendered while OFF");

  // --- Phase C: Reset (#layersClear) while #stLayer is disabled (unavailable) -> persists ON & merges ---
  const h3 = createFullHarness({
    storageBacking: sharedStorage,
    withAppLayerSync: true,
    fetchImpl: async () => makeResponse({}, { ok: false, status: 500 })
  });
  h3.win.SalishFetch.needDetails();
  await h3.win.SalishStocking.ready;
  await flush();
  assert.equal(h3.stLayer.disabled, true);
  assert.equal(h3.win.SalishStocking.getAvailability().desired, false);

  h3.layersClear.click();
  await flush();
  const savedAfterReset = JSON.parse(sharedStorage.get("st-layers-v1"));
  assert.equal(savedAfterReset.stLayer, true, "Reset persisted stLayer:true even while #stLayer is disabled");
  assert.equal(savedAfterReset.depth, true, "other saved keys still preserved after Reset");

  // --- Phase D: Reload (boot #4) -> restoreLayerToggles writes 0 times, feed fails then recovers -> ON! ---
  let attempt4 = 0;
  const h4 = createFullHarness({
    storageBacking: sharedStorage,
    withAppLayerSync: true,
    fetchImpl: async () => {
      attempt4++;
      if (attempt4 === 1) return makeResponse({ status: "unavailable", waters: [] });
      return makeResponse(makePopulatedThisWeek());
    }
  });
  await h4.win.SalishStocking.ready;
  await flush();
  h4.resetStorageCounters();
  h4.win.__appRestoreLayerToggles();
  assert.equal(h4.setItemCount, 0, "restoreLayerToggles MUST NEVER write to localStorage");
  assert.equal(h4.stLayer.disabled, true);
  assert.equal(h4.stLayer.checked, false);

  // Recover via accessible retry button without online event -> #stLayer checks ON per Reset intent!
  h4.stRetryBtn.click();
  await h4.win.SalishStocking.ready;
  await flush();
  assert.equal(h4.stLayer.disabled, false);
  assert.equal(h4.stLayer.checked, true, "ON intent from Reset survived reload & recovery");
  assert.equal(h4.mapSources.get("st-lakes").data.features.length, 1);
  assert.equal(h4.mapLayers.get("st-pt").visibility, "visible");
});

test("8. Tolerates corrupt JSON and denied/throwing localStorage without throwing on boot, restore, deliberate setDesired, or recovery", async () => {
  // (a) Corrupt JSON in st-layers-v1
  for (const badRaw of ["{corrupt json", "[1,2,3]", "null", "42"]) {
    const store = new Map([["st-layers-v1", badRaw]]);
    const h = createFullHarness({
      storageBacking: store,
      withAppLayerSync: true,
      fetchImpl: async () => makeResponse(makePopulatedThisWeek())
    });
    assert.doesNotThrow(() => h.win.__appRestoreLayerToggles());
    assert.doesNotThrow(() => h.win.SalishStocking.setDesired(false));
    const after = JSON.parse(store.get("st-layers-v1"));
    assert.equal(after.stLayer, false, `recovers cleanly from corrupt storage ${badRaw}`);
    await h.win.SalishStocking.ready;
    await flush();
    assert.equal(h.stLayer.checked, false);
  }

  // (b) localStorage methods throw SecurityError / QuotaExceededError
  {
    const throwingApi = {
      getItem() { throw new Error("SecurityError: denied"); },
      setItem() { throw new Error("QuotaExceededError: full"); }
    };
    const h = createFullHarness({
      storageApi: throwingApi,
      withAppLayerSync: true,
      fetchImpl: async () => makeResponse(makePopulatedThisWeek())
    });
    assert.doesNotThrow(() => h.win.__appRestoreLayerToggles());
    assert.doesNotThrow(() => h.win.SalishStocking.setDesired(false));
    assert.doesNotThrow(() => h.win.SalishStocking.setDesired(true, { fromRestore: true }));
    await h.win.SalishStocking.ready;
    await flush();
    assert.equal(h.win.SalishStocking.isAvailable(), true);
    assert.equal(h.stLayer.disabled, false);
    assert.equal(h.stLayer.checked, false, "in-memory deliberate intent still works when localStorage throws");
  }

  // (c) Accessing window.localStorage getter itself throws
  {
    const h = createFullHarness({
      throwOnLocalStorageAccess: true,
      fetchImpl: async () => makeResponse(makePopulatedThisWeek())
    });
    assert.doesNotThrow(() => h.win.SalishStocking.setDesired(false));
    await h.win.SalishStocking.ready;
    await flush();
    assert.equal(h.win.SalishStocking.isAvailable(), true);
    assert.equal(h.stLayer.checked, false);
  }
});

test("9. Shared busy live retry across reconnect & Retry button: disables Retry while live recovery is in flight, coalesces onto active recovery, supersedes ONLY older non-recovery requests", async () => {
  // (a) Cached fallback -> online reconnect starts live recovery -> Retry is disabled & coalesced (ZERO second request!)
  {
    const stockCalls = [];
    let seq = 0;
    let resolveReconnect;
    const h = createFullHarness({
      withWaters: true,
      withDiscover: true,
      salishReady: true,
      fetchImpl: (url, init) => {
        if (String(url).includes("waters.json")) return Promise.resolve(makeResponse(makeWatersCatalog()));
        if (String(url).includes("stocking.json")) {
          stockCalls.push({ cache: init && init.cache });
          seq++;
          if (seq === 1) {
            return Promise.resolve(makeResponse(makePopulatedThisWeek(), { headers: { "x-st-from-cache": "1" } }));
          }
          if (seq === 2) return new Promise((r) => { resolveReconnect = r; });
          // If a duplicate 3rd request ever fired, it would return 500 and poison recovery!
          return Promise.resolve(makeResponse({}, { ok: false, status: 500 }));
        }
        return Promise.resolve(makeResponse({}, { ok: false, status: 404 }));
      }
    });
    h.win.SalishFetch.needDetails();
    h.win.__loadLists();
    await h.win.SalishWaters.ready;
    await h.win.SalishStocking.ready;
    await flush();

    assert.equal(h.win.SalishStocking.isAvailable(), false);
    assert.equal(h.stRetryBtn.hidden, false);
    assert.equal(h.stRetryBtn.disabled, false);

    // Reconnect starts live recovery #2
    h.win.dispatchEvent(new FakeEvent("online"));
    assert.equal(stockCalls.length, 2, "reconnect starts ONE live no-store recovery");
    assert.equal(stockCalls[1].cache, "no-store");
    assert.equal(h.stRetryBtn.disabled, true, "Retry button disabled while reconnect live recovery is in flight");
    assert.equal(h.stRetryBtn.textContent, "Checking…");
    assert.equal(h.stRetryBtn.getAttribute("aria-busy"), "true");

    // Clicking Retry AND calling SalishStocking.retry() both coalesce onto active live recovery (ZERO 3rd request!)
    h.stRetryBtn.click();
    const pRetryA = h.win.SalishStocking.retry();
    const pRetryB = h.win.SalishStocking.retry();
    assert.equal(pRetryA, pRetryB, "SalishStocking.retry() returns shared active live recovery promise");
    assert.equal(stockCalls.length, 2, "NO duplicate no-store request started while reconnect recovery is in flight");

    // Reconnect #2 returns valid live data -> full recovery succeeds (not clobbered by any 500!)
    resolveReconnect(makeResponse(makePopulatedThisWeek()));
    await pRetryA;
    await flush();
    assert.equal(h.win.SalishStocking.isAvailable(), true);
    assert.equal(h.stLayer.disabled, false);
    assert.equal(h.stLayer.checked, true);
    assert.equal(h.stListBtn.disabled, false);
    assert.equal(h.stCountText, "2 ▸");
    assert.equal(h.stRetryBtn.hidden, true);
    assert.equal(h.mapSources.get("st-lakes").data.features.length, 1);
    assert.match(h.win.SalishWaters.calendarHTML("green-lake"), /Recently stocked/);
    assert.equal(h.win.__stockProvider.search("green").length, 1);
  }

  // (b) Manual Retry starts live recovery -> online/salish:online mid-flight coalesces (ZERO second request), and if recovery fails 500, Retry re-enables for next attempt
  {
    const stockCalls = [];
    let seq = 0;
    let resolveManual;
    const h = createFullHarness({
      fetchImpl: (url, init) => {
        if (String(url).includes("stocking.json")) {
          stockCalls.push({ cache: init && init.cache });
          seq++;
          if (seq === 1) return Promise.resolve(makeResponse({}, { ok: false, status: 500 }));
          if (seq === 2) return new Promise((r) => { resolveManual = r; });
          return Promise.resolve(makeResponse(makePopulatedThisWeek()));
        }
        return Promise.resolve(makeResponse({}, { ok: false, status: 404 }));
      }
    });
    await h.win.SalishStocking.ready;
    await flush();
    assert.equal(h.stRetryBtn.disabled, false);

    // Manual Retry #2 starts
    h.stRetryBtn.click();
    assert.equal(stockCalls.length, 2);
    assert.equal(h.stRetryBtn.disabled, true);

    // online + salish:online fire while manual live retry #2 is active -> coalesced (NO 3rd fetch!)
    h.win.dispatchEvent(new FakeEvent("online"));
    h.win.dispatchEvent(new FakeEvent("salish:online"));
    assert.equal(stockCalls.length, 2, "online/salish:online coalesce onto active manual live retry");

    // Manual Retry #2 fails 500 -> clears busy state and re-enables Retry
    resolveManual(makeResponse({}, { ok: false, status: 500 }));
    await flush();
    assert.equal(h.win.SalishStocking.isAvailable(), false);
    assert.equal(h.stRetryBtn.disabled, false, "Retry re-enables after failed live recovery");

    // Subsequent Retry #3 starts fresh and succeeds
    h.stRetryBtn.click();
    await h.win.SalishStocking.ready;
    await flush();
    assert.equal(stockCalls.length, 3);
    assert.equal(stockCalls[2].cache, "no-store");
    assert.equal(h.win.SalishStocking.isAvailable(), true);
  }

  // (c) Older non-recovery initial request in-flight IS superseded by online or retry(), and its late error is discarded
  {
    let rejectNonRecovery;
    let seq = 0;
    const h = createFullHarness({
      fetchImpl: (url) => {
        if (String(url).includes("stocking.json")) {
          seq++;
          if (seq === 1) return new Promise((_, rej) => { rejectNonRecovery = rej; });
          return Promise.resolve(makeResponse(makePopulatedThisWeek()));
        }
        return Promise.resolve(makeResponse({}, { ok: false, status: 404 }));
      }
    });
    assert.equal(seq, 1, "initial non-recovery fetch is in flight");
    h.win.dispatchEvent(new FakeEvent("online"));
    await flush();
    assert.equal(seq, 2, "live recovery supersedes older non-recovery request");
    assert.equal(h.win.SalishStocking.isAvailable(), true);
    rejectNonRecovery(new Error("late non-recovery timeout"));
    await flush();
    assert.equal(h.win.SalishStocking.isAvailable(), true, "superseded non-recovery late error discarded");
  }
});

test("10. Non-boolean stLayer values (null, 0, empty string, string, object) in st-layers-v1 do NOT coerce to false on app.js restoreLayerToggles; real booleans still restore truthfully", async () => {
  // Negative controls: non-boolean stLayer values must NOT coerce to false
  for (const badVal of [null, 0, "", "false", 1, {}]) {
    const store = new Map([["st-layers-v1", JSON.stringify({ stLayer: badVal, depth: true })]]);
    const h = createFullHarness({
      storageBacking: store,
      withAppLayerSync: true,
      fetchImpl: async () => makeResponse(makePopulatedThisWeek())
    });
    h.resetStorageCounters();
    h.win.__appRestoreLayerToggles();
    assert.equal(h.setItemCount, 0, `restoreLayerToggles writes 0 times for stLayer=${JSON.stringify(badVal)}`);
    assert.equal(h.win.SalishStocking.getAvailability().desired, true,
      `non-boolean stLayer=${JSON.stringify(badVal)} must NOT coerce desired to false`);
    await h.win.SalishStocking.ready;
    await flush();
    assert.equal(h.stLayer.disabled, false);
    assert.equal(h.stLayer.checked, true, `non-boolean stLayer=${JSON.stringify(badVal)} keeps default ON`);
    assert.equal(h.mapSources.get("st-lakes").data.features.length, 1);
  }

  // Positive controls: real boolean false and true still restore truthfully with 0 storage writes
  for (const boolVal of [false, true]) {
    const store = new Map([["st-layers-v1", JSON.stringify({ stLayer: boolVal, depth: true })]]);
    const h = createFullHarness({
      storageBacking: store,
      withAppLayerSync: true,
      fetchImpl: async () => makeResponse(makePopulatedThisWeek())
    });
    h.resetStorageCounters();
    h.win.__appRestoreLayerToggles();
    assert.equal(h.setItemCount, 0, `restoreLayerToggles writes 0 times for boolean stLayer=${boolVal}`);
    assert.equal(h.win.SalishStocking.getAvailability().desired, boolVal);
    h.win.SalishFetch.needDetails();
    await h.win.SalishStocking.ready;
    await flush();
    assert.equal(h.stLayer.disabled, false);
    assert.equal(h.stLayer.checked, boolVal, `boolean stLayer=${boolVal} restored truthfully`);
  }
});
