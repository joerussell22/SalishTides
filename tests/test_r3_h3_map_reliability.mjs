// SalishTides EVOLVE R3 — H3 Map Reliability tests
// Covers:
// 1. Shellfish (#shLayer) & Marine (#maLayer) recovery after transient failure via fresh no-store retry
//    without reintroducing stale/cached closure advice (stays explicitly "unknown" until valid live/fresh payload).
// 2. Guarded missing, throwing, rejected, false-resolving, and undefined-resolving hotspot opens in BOTH
//    site/overlays.js (chooseSpot) and site/map-start.js (H.open): zero unhandled rejections, truthful fallback
//    status (never stuck on "Spot details loading"), and clean keyboard focus restoration.
// 3. Guarded dereferences in site/overlays.js: mountAreaPill salish:card e.detail.lon/lat and onClick
//    marine.features / shell.features bounds & properties.
// 4. Token-gated timers and requestAnimationFrame callbacks in site/app.js openCard()/closeCard():
//    A->close->A, A->close->B, A->close before double-rAF, and uncancelled-callback token rejection.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const OVERLAYS_SRC = fs.readFileSync(path.join(ROOT, "site/overlays.js"), "utf8");
const FETCH_SRC = fs.readFileSync(path.join(ROOT, "site/fetch.js"), "utf8");
const MAP_START_SRC = fs.readFileSync(path.join(ROOT, "site/map-start.js"), "utf8");
const APP_SRC = fs.readFileSync(path.join(ROOT, "site/app.js"), "utf8");

const START_MS = Date.parse("2026-12-29T18:00:00Z");
const MINUTE = 60 * 1000;
const HOUR = 60 * MINUTE;
const SHELL_UNKNOWN = "Status unknown \u00b7 Check WA DOH today";
const SHELL_OPEN = "No biotoxin closure listed";

async function flush(n = 8) {
  for (let i = 0; i < n; i++) await new Promise((r) => setImmediate(r));
}

function makeEmitter() {
  const map = Object.create(null);
  return {
    addEventListener(type, fn) { (map[type] = map[type] || []).push(fn); },
    removeEventListener(type, fn) { if (map[type]) map[type] = map[type].filter((f) => f !== fn); },
    dispatch(type, evt = { type }) { for (const fn of (map[type] || []).slice()) fn(evt); }
  };
}

function makeClassList(initial = []) {
  const set = new Set(initial);
  return {
    add(...c) { c.forEach((x) => set.add(x)); },
    remove(...c) { c.forEach((x) => set.delete(x)); },
    contains(x) { return set.has(x); },
    toggle(x, force) {
      if (force === undefined) return set.has(x) ? (set.delete(x), false) : (set.add(x), true);
      if (force) { set.add(x); return true; }
      set.delete(x); return false;
    }
  };
}

function makeOkResponse(payload, headersMap = new Map()) {
  return {
    status: 200,
    ok: true,
    redirected: false,
    headers: headersMap,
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

function makeShellZones(iso, biotoxinClosure = false, overrides = {}) {
  return {
    type: "FeatureCollection",
    status: "ok",
    generated_utc: iso,
    features: [
      {
        type: "Feature",
        properties: { zone_id: "Z1", name: "Hood Canal North", biotoxin_closure: biotoxinClosure, closed_species: biotoxinClosure ? "Butter clams" : "" },
        geometry: { type: "Polygon", coordinates: [[[-122.9, 47.7], [-122.8, 47.7], [-122.8, 47.8], [-122.9, 47.7]]] }
      }
    ],
    ...overrides
  };
}

function makeShellMeta(iso, overrides = {}) {
  return {
    status: "ok",
    generated_utc: iso,
    source_url: "https://fortress.wa.gov/doh/biotoxin/biotoxin.html",
    layer_last_edit_utc: iso,
    ...overrides
  };
}

function createOverlaysHarness({
  initialOnline = true,
  nowMs = START_MS,
  fetchOnceImpl,
  fetchImpl,
  hotspots,
  mapOverrides = {},
  includeMapStatus = false
} = {}) {
  let currentNow = nowMs;
  const RealDate = Date;
  class FakeDate extends RealDate {
    constructor(...args) { super(...(args.length ? args : [currentNow])); }
    static now() { return currentNow; }
  }

  const winEm = makeEmitter();
  const docEm = makeEmitter();
  const navigator = { onLine: initialOnline };

  const shParent = { title: "" };
  const maParent = { title: "" };
  const shBox = { id: "shLayer", checked: false, disabled: false, parentNode: shParent, addEventListener() {} };
  const maBox = { id: "maLayer", checked: false, disabled: false, parentNode: maParent, addEventListener() {} };
  const hsBox = { id: "hsLayer", checked: true };
  const layersEl = { addEventListener() {}, querySelector: () => null, appendChild() {} };
  const searchBtn = { id: "searchBtn", isConnected: true, hidden: false, disabled: false, focused: 0, focus() { this.focused++; doc.activeElement = this; } };
  const layersBtn = { id: "layersBtn", isConnected: true, hidden: false, disabled: false, focused: 0, focus() { this.focused++; doc.activeElement = this; } };
  const cardCloseBtn = { className: "x", isConnected: true, hidden: false, disabled: false, focused: 0, focus() { this.focused++; doc.activeElement = this; } };
  let mapStatusEl = includeMapStatus ? { id: "mapStatus", hidden: true, textContent: "", setAttribute() {} } : null;
  let ovSpotStatusEl = null;
  let pillEl = null;

  const cardScroll = { innerHTML: "", scrollTop: 0, querySelectorAll: () => [] };
  const cardEl = {
    id: "card",
    hidden: true,
    scrollTop: 0,
    _maSpotsEl: null,
    querySelector(sel) {
      if (sel === ".card-scroll") return cardScroll;
      if (sel === ".x") return cardCloseBtn;
      if (sel === "[data-ma-spots]") return this._maSpotsEl;
      if (sel === "[data-sh-zone]") {
        const tagMatch = cardScroll.innerHTML.match(/<div\b[^>]*data-sh-zone="[^"]*"[^>]*>/);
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
    },
    querySelectorAll: () => [],
    getAttribute: () => null
  };

  const body = {
    appendChild(el) {
      if (el.id === "stAreaPill") pillEl = el;
      if (el.id === "ovSpotStatus") ovSpotStatusEl = el;
      return el;
    }
  };

  const mapHandlers = Object.create(null);
  const sources = {};
  const layers = {};
  const setDataLog = [];
  const easeToCalls = [];
  const map = {
    on(type, a) {
      if (typeof a === "function") (mapHandlers[type] = mapHandlers[type] || []).push(a);
    },
    getSource: (id) => sources[id] || null,
    addSource(id, spec) {
      sources[id] = {
        data: spec.data,
        setData(d) {
          this.data = d;
          setDataLog.push({
            id,
            status: d && d.status,
            states: (d && Array.isArray(d.features) ? d.features : []).map((f) => f.properties && f.properties._state)
          });
        }
      };
    },
    getLayer: (id) => layers[id] || null,
    addLayer(spec) { layers[spec.id] = { layout: { ...(spec.layout || {}) }, paint: { ...(spec.paint || {}) } }; },
    setLayoutProperty(id, k, v) { if (layers[id]) layers[id].layout[k] = v; },
    getLayoutProperty(id, k) { return layers[id] && layers[id].layout[k]; },
    setPaintProperty() {},
    getStyle: () => ({ layers: Object.keys(layers).map((id) => ({ id })) }),
    moveLayer() {},
    getCanvas: () => ({ style: {} }),
    getCenter: () => ({ lng: -122.4, lat: 47.6, distanceTo: () => 500 }),
    getZoom: () => 12,
    isMoving: () => false,
    project: (ll) => {
      if (!ll || !Number.isFinite(ll.lng) || !Number.isFinite(ll.lat)) {
        throw new Error("Invalid LngLat passed to map.project");
      }
      return { x: 100, y: 100 };
    },
    easeTo(args) { easeToCalls.push(args); },
    queryRenderedFeatures: () => [],
    ...mapOverrides
  };

  let createdTimers = [];
  let nextTimer = 1;
  function fakeSetTimeout(fn, ms) {
    const id = nextTimer++;
    createdTimers.push({ id, fn, ms, cleared: false });
    return id;
  }
  function fakeClearTimeout(id) {
    const t = createdTimers.find((x) => x.id === id);
    if (t) t.cleared = true;
  }

  const doc = {
    head: { appendChild() {} },
    body,
    activeElement: body,
    documentElement: { dataset: { theme: "dark" } },
    visibilityState: "visible",
    createElement(tag) {
      const listeners = Object.create(null);
      const attrs = Object.create(null);
      const el = {
        tagName: tag.toUpperCase(),
        id: "",
        type: "",
        className: "",
        innerHTML: "",
        textContent: "",
        title: "",
        hidden: false,
        disabled: false,
        style: {},
        dataset: {},
        isConnected: true,
        children: [],
        setAttribute(k, v) { attrs[k] = String(v); },
        getAttribute(k) { return attrs[k] ?? null; },
        addEventListener(t, fn) { (listeners[t] = listeners[t] || []).push(fn); },
        click() { for (const fn of (listeners.click || []).slice()) fn({}); },
        focus() { doc.activeElement = el; },
        appendChild(ch) { this.children.push(ch); return ch; },
        querySelector: () => null,
        querySelectorAll: () => []
      };
      return el;
    },
    getElementById(id) {
      if (id === "shLayer") return shBox;
      if (id === "maLayer") return maBox;
      if (id === "hsLayer") return hsBox;
      if (id === "card") return cardEl;
      if (id === "layers") return layersEl;
      if (id === "stAreaPill") return pillEl;
      if (id === "mapStatus") return mapStatusEl;
      if (id === "ovSpotStatus") return ovSpotStatusEl;
      if (id === "searchBtn") return searchBtn;
      if (id === "layersBtn") return layersBtn;
      return null;
    },
    querySelector(sel) {
      if (sel === '#card [data-recon-brief="hole"]') return cardEl._holeBrief || null;
      return null;
    },
    addEventListener: docEm.addEventListener
  };

  const ctx = {
    navigator,
    document: doc,
    Date: FakeDate,
    Promise,
    console,
    setTimeout: fakeSetTimeout,
    clearTimeout: fakeClearTimeout,
    AbortController: class {
      constructor() { this.signal = { aborted: false, listeners: [], addEventListener(t, fn) { this.listeners.push(fn); } }; }
      abort() { if (!this.signal.aborted) { this.signal.aborted = true; for (const fn of this.signal.listeners) fn(); } }
    },
    addEventListener: winEm.addEventListener,
    dispatchEvent(ev) { winEm.dispatch(ev.type, ev); },
    matchMedia: () => ({ matches: false }),
    fetchOnce: fetchOnceImpl,
    fetch: fetchImpl,
    SalishReady: true,
    SalishMap: map,
    SalishHotspots: hotspots,
    SalishFetch: { afterFirstPaint() {} },
    SalishOpenCard(html) { cardScroll.innerHTML = html; cardEl.hidden = false; }
  };
  ctx.window = ctx;
  vm.runInNewContext(OVERLAYS_SRC, ctx, { filename: "site/overlays.js" });

  return {
    ctx,
    navigator,
    shBox,
    maBox,
    shParent,
    maParent,
    cardEl,
    cardScroll,
    cardCloseBtn,
    searchBtn,
    layersBtn,
    map,
    mapHandlers,
    sources,
    layers,
    setDataLog,
    easeToCalls,
    winEm,
    docEm,
    doc,
    getPill: () => pillEl,
    getStatusEl: () => mapStatusEl || ovSpotStatusEl,
    setNow(ms) { currentNow = ms; }
  };
}

// ============================================================================
// 1. Shellfish (#shLayer) recovery after transient failure without stale advice
// ============================================================================
test("1. overlays.js: #shLayer recovers after transient offline/error tap via fresh no-store retry WITHOUT reintroducing stale/cached closure advice", async () => {
  const freshIso = new Date(START_MS - 30 * MINUTE).toISOString();
  const staleIso = new Date(START_MS - 30 * HOUR).toISOString();
  let mode = "offline_err"; // -> "cached_header" -> "cached_body" -> "stale" -> "valid_closed"
  const liveFetchInits = [];

  const h = createOverlaysHarness({
    initialOnline: false,
    // Stale fetchOnce cache would falsely claim open if accidentally reused on retry
    fetchOnceImpl: async (u) => {
      if (mode === "offline_err") throw new Error("network offline");
      if (u.endsWith("shellfish_zones.geojson")) return makeShellZones(freshIso, false);
      return makeShellMeta(freshIso);
    },
    fetchImpl: async (u, init) => {
      liveFetchInits.push({ url: u, cache: init && init.cache });
      if (mode === "offline_err") return makeFailResponse(503);
      if (mode === "cached_header") {
        const hdrs = new Map([["x-st-from-cache", "1"]]);
        return makeOkResponse(u.endsWith("shellfish_zones.geojson") ? makeShellZones(freshIso, false) : makeShellMeta(freshIso), hdrs);
      }
      if (mode === "cached_body") {
        const body = u.endsWith("shellfish_zones.geojson")
          ? makeShellZones(freshIso, false, { __fromCache: true })
          : makeShellMeta(freshIso, { __fromCache: true });
        return makeOkResponse(body);
      }
      if (mode === "stale") {
        return makeOkResponse(u.endsWith("shellfish_zones.geojson") ? makeShellZones(staleIso, false) : makeShellMeta(staleIso));
      }
      if (mode === "valid_closed") {
        return makeOkResponse(u.endsWith("shellfish_zones.geojson") ? makeShellZones(freshIso, true) : makeShellMeta(freshIso));
      }
      throw new Error("unexpected mode " + mode);
    },
    mapOverrides: {
      queryRenderedFeatures: (pt, opts) => (opts && opts.layers && opts.layers.includes("sh-hit") ? [{ layer: { id: "sh-hit" }, properties: { _i: 0 } }] : [])
    }
  });

  // Step A: Transient offline error tap on #shLayer -> MUST NOT stay permanently disabled!
  h.ctx.SalishOverlays.setShellfish(true);
  await flush();
  assert.equal(h.shBox.checked, false, "unchecked on failure");
  assert.equal(h.shBox.disabled, false, "#shLayer must NEVER be permanently stuck disabled after transient failure");

  // Step B: Come online; retry gets cached header response -> rejected, stays enabled, NO stale open advice
  h.navigator.onLine = true;
  h.winEm.dispatch("online");
  h.winEm.dispatch("salish:online");
  await flush();
  mode = "cached_header";
  h.ctx.SalishOverlays.setShellfish(true);
  await flush();
  assert.equal(h.shBox.disabled, false, "#shLayer remains enabled after cached-header rejection");
  assert.equal(h.shBox.checked, false, "cached-header retry does not claim success");
  assert.ok(liveFetchInits.every((x) => x.cache === "no-store"), "every shellfish retry uses cache: no-store");

  // Step C: Retry gets body.__fromCache === true -> rejected, NO stale open advice
  mode = "cached_body";
  h.ctx.SalishOverlays.setShellfish(true);
  await flush();
  assert.equal(h.shBox.disabled, false, "#shLayer remains enabled after __fromCache rejection");
  assert.equal(h.shBox.checked, false);

  // Step D: Retry gets HTTP 200 STALE (>24h) payload -> closure advice stays explicitly "unknown", NEVER "open"!
  mode = "stale";
  h.ctx.SalishOverlays.setShellfish(true);
  await flush();
  assert.equal(h.shBox.disabled, false);
  assert.equal(h.sources.shellfish.data.features[0].properties._state, "unknown", "stale retry renders explicitly unknown, never open");
  for (const fn of h.mapHandlers.click || []) fn({ point: { x: 5, y: 5 } });
  assert.match(h.cardScroll.innerHTML, new RegExp(SHELL_UNKNOWN), "stale retry sheet shows Status unknown");
  assert.ok(!h.cardScroll.innerHTML.includes(SHELL_OPEN), "stale retry must NEVER reintroduce open advice");

  // Step E: Independently valid live/fresh payload arrives on next toggle -> recovers cleanly with closure!
  mode = "valid_closed";
  h.ctx.SalishOverlays.setShellfish(false);
  h.ctx.SalishOverlays.setShellfish(true);
  await flush();
  assert.equal(h.shBox.checked, true, "#shLayer recovers and stays checked");
  assert.equal(h.shBox.disabled, false, "#shLayer remains enabled");
  assert.equal(h.sources.shellfish.data.features[0].properties._state, "closed", "valid live payload sets truthful closed state");
  assert.match(h.cardScroll.innerHTML, /Biotoxin closure/, "open shellfish sheet updates to truthful Biotoxin closure");
  assert.match(h.cardScroll.innerHTML, /Butter clams/);
  assert.ok(liveFetchInits.length >= 4 && liveFetchInits.every((x) => x.cache === "no-store"), "all retries used cache: no-store");
});

// ============================================================================
// 1b. Shellfish open-card zone_id matching, vanished zone fail-closed, NO mixed timestamps
// ============================================================================
test("1b. overlays.js: open Shellfish zone card matches by zone_id on refresh, handles vanished zone safely, and NEVER mixes old vs new timestamps", async () => {
  const t1Iso = "2026-12-29T16:15:00Z"; // 8:15 AM PT
  const t1Edit = "2026-12-29T15:05:00Z"; // 7:05 AM PT
  const t2Iso = "2026-12-29T17:42:00Z"; // 9:42 AM PT
  const t2Edit = "2026-12-29T17:20:00Z"; // 9:20 AM PT

  const snap1Zones = {
    type: "FeatureCollection",
    status: "ok",
    generated_utc: t1Iso,
    features: [
      { type: "Feature", properties: { zone_id: "Z1", name: "Hood Canal North", biotoxin_closure: false }, geometry: null },
      { type: "Feature", properties: { zone_id: "Z2", name: "Dabob Bay", biotoxin_closure: true, closed_species: "Oysters" }, geometry: null }
    ]
  };
  const snap1Meta = {
    status: "ok",
    generated_utc: t1Iso,
    layer_last_edit_utc: t1Edit,
    source_url: "https://fortress.wa.gov/doh/biotoxin/biotoxin.html"
  };

  let serverZones = snap1Zones;
  let serverMeta = snap1Meta;
  const h = createOverlaysHarness({
    nowMs: START_MS,
    fetchOnceImpl: async (u) => (u.endsWith("shellfish_zones.geojson") ? snap1Zones : snap1Meta),
    fetchImpl: async (u) => makeOkResponse(u.endsWith("shellfish_zones.geojson") ? serverZones : serverMeta),
    mapOverrides: {
      queryRenderedFeatures: (pt, opts) => (opts && opts.layers && opts.layers.includes("sh-hit") ? [{ layer: { id: "sh-hit" }, properties: { _i: 0 } }] : [])
    }
  });

  h.ctx.SalishOverlays.setShellfish(true);
  await flush();
  for (const fn of h.mapHandlers.click || []) fn({ point: { x: 5, y: 5 } });
  assert.match(h.cardScroll.innerHTML, /Hood Canal North/);
  assert.match(h.cardScroll.innerHTML, /8:15 AM PT/, "initial snapshot shows T1 read timestamp");
  assert.match(h.cardScroll.innerHTML, /7:05 AM PT/, "initial snapshot shows T1 DOH edit timestamp");

  // Case A: Mismatched timestamps across zones (T2) vs meta (T1) -> fail closed with NO mixed old/new timestamps!
  serverZones = {
    type: "FeatureCollection",
    status: "ok",
    generated_utc: t2Iso,
    features: [
      { type: "Feature", properties: { zone_id: "Z2", name: "Dabob Bay", biotoxin_closure: true, closed_species: "Oysters" }, geometry: null },
      { type: "Feature", properties: { zone_id: "Z1", name: "Hood Canal North", biotoxin_closure: false }, geometry: null }
    ]
  };
  serverMeta = snap1Meta; // stale T1 meta paired with T2 zones!
  h.winEm.dispatch("online");
  h.winEm.dispatch("salish:online");
  await flush();
  assert.match(h.cardScroll.innerHTML, new RegExp(SHELL_UNKNOWN), "mismatched zones/meta fails closed to unknown");
  assert.ok(!h.cardScroll.innerHTML.includes("8:15 AM PT") && !h.cardScroll.innerHTML.includes("7:05 AM PT"), "old T1 timestamps must NOT leak into mismatched snapshot");
  assert.ok(!h.cardScroll.innerHTML.includes("9:42 AM PT"), "unpaired T2 timestamp must NOT appear when meta mismatched");

  // Case B: Consistent T2 snapshot with REORDERED features -> matches open card by zone_id Z1 and shows ONLY T2 timestamps!
  serverZones = {
    type: "FeatureCollection",
    status: "ok",
    generated_utc: t2Iso,
    features: [
      { type: "Feature", properties: { zone_id: "Z2", name: "Dabob Bay", biotoxin_closure: true, closed_species: "Oysters" }, geometry: null },
      { type: "Feature", properties: { zone_id: "Z1", name: "Hood Canal North", biotoxin_closure: true, closed_species: "Butter clams" }, geometry: null }
    ]
  };
  serverMeta = {
    status: "ok",
    generated_utc: t2Iso,
    layer_last_edit_utc: t2Edit,
    source_url: "https://fortress.wa.gov/doh/biotoxin/biotoxin.html"
  };
  h.winEm.dispatch("online");
  h.winEm.dispatch("salish:online");
  await flush();
  assert.match(h.cardScroll.innerHTML, /Hood Canal North/, "matched by zone_id Z1 despite array reordering");
  assert.ok(!h.cardScroll.innerHTML.includes("Dabob Bay"), "never silently switches to Dabob Bay");
  assert.match(h.cardScroll.innerHTML, /Biotoxin closure/, "reflects Z1 updated closure status");
  assert.match(h.cardScroll.innerHTML, /9:42 AM PT/, "shows T2 read timestamp");
  assert.match(h.cardScroll.innerHTML, /9:20 AM PT/, "shows T2 DOH edit timestamp");
  assert.ok(!h.cardScroll.innerHTML.includes("8:15 AM PT") && !h.cardScroll.innerHTML.includes("7:05 AM PT"), "zero T1 timestamps remain after T2 recovery");

  // Case C: Z1 vanishes from T2 snapshot -> fails closed to unknown without switching beaches or stamping T2 timestamps onto vanished Z1
  serverZones = {
    type: "FeatureCollection",
    status: "ok",
    generated_utc: t2Iso,
    features: [
      { type: "Feature", properties: { zone_id: "Z2", name: "Dabob Bay", biotoxin_closure: true, closed_species: "Oysters" }, geometry: null }
    ]
  };
  h.winEm.dispatch("online");
  h.winEm.dispatch("salish:online");
  await flush();
  assert.match(h.cardScroll.innerHTML, /Hood Canal North/);
  assert.ok(!h.cardScroll.innerHTML.includes("Dabob Bay"), "vanished zone never switches to another beach");
  assert.match(h.cardScroll.innerHTML, new RegExp(SHELL_UNKNOWN), "vanished zone fails closed to Status unknown");
  assert.ok(!h.cardScroll.innerHTML.includes("9:42 AM PT") && !h.cardScroll.innerHTML.includes("9:20 AM PT"), "vanished zone does not stamp new snapshot timestamps onto absent zone");
});

// ============================================================================
// 2. Marine (#maLayer) recovery after transient failure via fresh no-store retry
// ============================================================================
test("2. overlays.js: #maLayer recovers after transient offline/error tap via fresh no-store retry", async () => {
  let failOnce = true;
  const freshCalls = [];
  const marineFC = {
    type: "FeatureCollection",
    features: [{ type: "Feature", properties: { area: "10", name: "Seattle/Bremerton" }, geometry: { type: "Polygon", coordinates: [] } }]
  };
  const marineLinesFC = {
    type: "FeatureCollection",
    features: [{ type: "Feature", properties: { area: "10" }, geometry: { type: "LineString", coordinates: [[-122.4, 47.6], [-122.5, 47.7]] } }]
  };

  const h = createOverlaysHarness({
    fetchOnceImpl: async () => {
      if (failOnce) throw new Error("transient offline failure");
      throw new Error("stale fetchOnce should NOT be used on post-failure no-store retry");
    },
    fetchImpl: async (u, init) => {
      freshCalls.push({ url: u, cache: init && init.cache });
      if (u.endsWith("marine_areas.geojson")) return makeOkResponse(marineFC);
      if (u.endsWith("marine_area_lines.geojson")) return makeOkResponse(marineLinesFC);
      return makeFailResponse(404);
    }
  });

  // Transient error on initial toggle
  h.ctx.SalishOverlays.setMarine(true);
  await flush();
  assert.equal(h.maBox.checked, false, "maLayer unchecked on transient failure");
  assert.equal(h.maBox.disabled, false, "#maLayer must NEVER be permanently stuck disabled after transient failure");

  // Reconnect + retry -> must use fresh cache: no-store fetch and mount layers!
  failOnce = false;
  h.winEm.dispatch("online");
  h.winEm.dispatch("salish:online");
  h.ctx.SalishOverlays.setMarine(true);
  await flush();

  assert.equal(h.maBox.checked, true, "#maLayer recovers to checked");
  assert.equal(h.maBox.disabled, false, "#maLayer stays enabled");
  assert.ok(h.sources["marine-areas"], "marine-areas source mounted after retry");
  assert.ok(h.sources["marine-area-lines"], "marine-area-lines source mounted after retry");
  assert.equal(h.layers["ma-line"].layout.visibility, "visible", "marine lines visible after retry");
  assert.equal(freshCalls.length, 2, "retried both marine_areas.geojson and marine_area_lines.geojson via fresh fetch");
  assert.ok(freshCalls.every((c) => c.cache === "no-store"), "marine retries used cache: no-store");
});

// ============================================================================
// 3. overlays.js chooseSpot: missing, throwing, rejected, false/undefined-resolving
// ============================================================================
test("3. overlays.js: chooseSpot guards missing, throwing, rejected, false, and undefined hotspot open with zero unhandled rejections, truthful fallback, and clean focus management", async () => {
  const unhandled = [];
  const onUnh = (reason) => unhandled.push(reason);
  process.on("unhandledRejection", onUnh);

  try {
    const spot = { spot_id: "shipwreck", name: "Shipwreck", lat: 47.8, lon: -122.3, marine_area: "10" };
    const failureModes = [
      { label: "missing SalishHotspots.open", hotspots: { list: () => [spot], open: null } },
      { label: "sync throw in SalishHotspots.open", hotspots: { list: () => [spot], open: () => { throw new Error("boom"); } } },
      { label: "rejected Promise from SalishHotspots.open", hotspots: { list: () => [spot], open: () => Promise.reject(new Error("fetch failed")) } },
      { label: "false-resolving SalishHotspots.open", hotspots: { list: () => [spot], open: () => Promise.resolve(false) } },
      { label: "undefined-resolving SalishHotspots.open", hotspots: { list: () => [spot], open: () => Promise.resolve(undefined) } }
    ];

    for (const mode of failureModes) {
      const h = createOverlaysHarness({
        hotspots: mode.hotspots,
        includeMapStatus: true,
        mapOverrides: {
          getLayer: (id) => (id === "ma-hit" ? { layout: { visibility: "visible" } } : null),
          queryRenderedFeatures: () => [{ properties: { area: "10" } }]
        }
      });

      // Trigger area pill offer -> focus pill -> click pill (which hides pill before calling chooseSpot)
      for (const fn of h.mapHandlers.idle || []) fn();
      const pill = h.getPill();
      assert.equal(pill.hidden, false, `${mode.label}: pill offered`);
      pill.focus();
      assert.doesNotThrow(() => pill.click(), `${mode.label}: clicking pill never throws`);
      await flush();

      assert.equal(pill.hidden, true, `${mode.label}: pill hidden`);
      const st = h.getStatusEl();
      assert.equal(st.hidden, false, `${mode.label}: truthful fallback status visible`);
      assert.match(st.textContent, /unavailable/i, `${mode.label}: truthful unavailable message shown`);
      assert.equal(h.doc.activeElement, h.searchBtn, `${mode.label}: focus cleanly restored off hidden pill to #searchBtn`);
      assert.equal(h.easeToCalls.length, 0, `${mode.label}: map does not easeTo on failed open`);
    }

    // Also verify focus returns to #card .x when card is open and pill fails
    {
      const h = createOverlaysHarness({
        hotspots: { list: () => [spot], open: () => Promise.resolve(false) },
        mapOverrides: {
          getLayer: (id) => (id === "ma-hit" ? { layout: { visibility: "visible" } } : null),
          queryRenderedFeatures: () => [{ properties: { area: "10" } }]
        }
      });
      for (const fn of h.mapHandlers.idle || []) fn();
      h.cardEl.hidden = false;
      const pill = h.getPill();
      pill.focus();
      pill.click();
      await flush();
      assert.equal(h.doc.activeElement, h.cardCloseBtn, "when card is open and pill open fails, focus restores cleanly to card close button");
      const st = h.getStatusEl();
      assert.ok(st && !st.hidden && /unavailable/i.test(st.textContent), "creates #ovSpotStatus fallback when #mapStatus is absent");
    }

    // Positive case: resolves true with matching hole card -> eases map, no error message
    {
      const h = createOverlaysHarness({
        hotspots: {
          list: () => [spot],
          open: async () => {
            h.cardEl.hidden = false;
            h.cardEl._holeBrief = { getAttribute: (a) => (a === "data-rb-place-id" ? "hole:shipwreck" : null) };
            return true;
          }
        },
        includeMapStatus: true,
        mapOverrides: {
          getLayer: (id) => (id === "ma-hit" ? { layout: { visibility: "visible" } } : null),
          queryRenderedFeatures: () => [{ properties: { area: "10" } }]
        }
      });
      for (const fn of h.mapHandlers.idle || []) fn();
      const pill = h.getPill();
      pill.click();
      await flush();
      assert.equal(h.easeToCalls.length, 1, "valid open eases map to spot");
      assert.equal(h.getStatusEl().hidden, true, "no fallback error shown on successful open");
    }

    assert.equal(unhandled.length, 0, "zero unhandled promise rejections across all chooseSpot modes");
  } finally {
    process.off("unhandledRejection", onUnh);
  }
});

// ============================================================================
// 4. map-start.js H.open: missing, throwing, rejected, false/undefined-resolving, Escape dismiss
// ============================================================================
function createMapStartHarness({ hotspots, nowMs = START_MS } = {}) {
  let currentNow = nowMs;
  const RealDate = Date;
  class FakeDate extends RealDate {
    constructor(...args) { super(...(args.length ? args : [currentNow])); }
    static now() { return currentNow; }
  }

  const winEm = makeEmitter();
  const docEm = makeEmitter();
  let popoverOpen = false;
  const searchBtn = { id: "searchBtn", isConnected: true, hidden: false, disabled: false, focused: 0, focus() { this.focused++; doc.activeElement = this; } };
  const input = { value: "", isConnected: true, addEventListener() {} };
  const waitEl = {
    id: "searchWait",
    isConnected: true,
    showPopover() { popoverOpen = true; doc.activeElement = input; },
    hidePopover() { popoverOpen = false; doc.activeElement = doc.body; },
    matches(sel) { return sel === ":popover-open" ? popoverOpen : false; },
    contains(el) { return el === input || el === waitEl; },
    querySelector: () => input,
    insertBefore() {},
    addEventListener() {}
  };
  const statusEl = { id: "searchStatus", textContent: "" };
  const layersEl = { addEventListener() {} };
  let badgeEl = null;
  const body = {
    classList: makeClassList(),
    appendChild(el) { if (el.id === "mapStatus") badgeEl = el; return el; }
  };
  const doc = {
    readyState: "complete",
    documentElement: { dataset: { theme: "dark" } },
    body,
    activeElement: body,
    createElement(tag) {
      const attrs = Object.create(null);
      return {
        tagName: tag.toUpperCase(),
        id: "",
        style: {},
        hidden: false,
        textContent: "",
        setAttribute(k, v) { attrs[k] = String(v); },
        getAttribute(k) { return attrs[k] ?? null; },
        addEventListener() {},
        remove() {},
        getContext: () => null
      };
    },
    getElementById(id) {
      if (id === "searchWait") return waitEl;
      if (id === "searchStatus") return statusEl;
      if (id === "searchBtn") return searchBtn;
      if (id === "layers") return layersEl;
      return null;
    },
    querySelector: () => null,
    addEventListener: docEm.addEventListener,
    removeEventListener: docEm.removeEventListener
  };

  let nextTimer = 1;
  const timers = new Map();
  function fakeSetTimeout(fn, ms) {
    const id = nextTimer++;
    timers.set(id, { fn, ms });
    return id;
  }
  function fakeClearTimeout(id) { timers.delete(id); }

  const row = ["hole_1", "Possession Bar", "hole", null, "hole", 47.9, -122.4];
  const ctx = {
    innerWidth: 1200,
    innerHeight: 800,
    location: { hash: "", pathname: "/", search: "" },
    history: { state: null, replaceState() {} },
    document: doc,
    Date: FakeDate,
    Promise,
    console,
    setTimeout: fakeSetTimeout,
    clearTimeout: fakeClearTimeout,
    CustomEvent: class { constructor(t, o) { this.type = t; this.detail = o && o.detail; } },
    Event: class { constructor(t) { this.type = t; } },
    MutationObserver: class { observe() {} disconnect() {} },
    addEventListener: winEm.addEventListener,
    removeEventListener: winEm.removeEventListener,
    dispatchEvent(e) { winEm.dispatch(e.type, e); },
    SalishPreview: [[row], [], []],
    SalishTowns: [],
    SalishHotspots: hotspots
  };
  ctx.window = ctx;
  vm.runInNewContext(MAP_START_SRC, ctx, { filename: "site/map-start.js" });
  ctx.SalishStart.engine({
    on() {},
    getCanvasContainer: () => ({}),
    getLayer: () => null,
    getSource: () => null
  });

  return {
    ctx,
    row,
    doc,
    waitEl,
    searchBtn,
    winEm,
    timers,
    getBadge: () => badgeEl,
    advanceNow(ms) { currentNow += ms; }
  };
}

test("4. map-start.js: H.open guards missing, throwing, rejected, false, undefined, and Escape dismiss with zero stuck loading status and clean focus restore", async () => {
  const unhandled = [];
  const onUnh = (reason) => unhandled.push(reason);
  process.on("unhandledRejection", onUnh);

  try {
    const cases = [
      { label: "H.open missing (not a function)", hotspots: {} },
      { label: "H.open throws synchronously", hotspots: { open: () => { throw new Error("sync boom"); } } },
      { label: "H.open rejects", hotspots: { open: () => Promise.reject(new Error("network fail")) } },
      { label: "H.open resolves false", hotspots: { open: () => Promise.resolve(false) } },
      { label: "H.open resolves undefined", hotspots: { open: () => Promise.resolve(undefined) } }
    ];

    for (const c of cases) {
      const h = createMapStartHarness({ hotspots: c.hotspots });
      h.waitEl.showPopover();
      assert.doesNotThrow(() => h.ctx.SalishStart.open(h.row), `${c.label}: never throws synchronously`);
      await flush();

      const badge = h.getBadge();
      assert.ok(!badge.textContent.includes("Spot details loading"), `${c.label}: must NOT stay stuck on Spot details loading`);
      assert.equal(badge.hidden, false, `${c.label}: shows truthful fallback badge`);
      assert.match(badge.textContent, /Details unavailable/i, `${c.label}: truthful unavailable message`);
      assert.equal(h.doc.activeElement, h.searchBtn, `${c.label}: keyboard focus restored cleanly to #searchBtn`);
    }

    // Success case: H.open resolves true -> clears loading badge cleanly without error
    {
      const h = createMapStartHarness({ hotspots: { open: () => Promise.resolve(true) } });
      h.waitEl.showPopover();
      h.ctx.SalishStart.open(h.row);
      await flush();
      assert.equal(h.getBadge().hidden, true, "successful H.open clears loading badge");
      assert.equal(h.getBadge().textContent, "");
    }

    // Escape dismiss while pending -> clears loading badge and restores focus to #searchBtn
    {
      const h = createMapStartHarness({ hotspots: { open: () => new Promise(() => {}) } });
      h.waitEl.showPopover();
      h.ctx.SalishStart.open(h.row);
      assert.match(h.getBadge().textContent, /Spot details loading/);
      h.winEm.dispatch("keydown", { key: "Escape" });
      assert.equal(h.getBadge().hidden, true, "Escape dismiss clears loading badge");
      assert.equal(h.doc.activeElement, h.searchBtn, "Escape dismiss restores focus cleanly to #searchBtn");
    }

    assert.equal(unhandled.length, 0, "zero unhandled promise rejections across all map-start H.open cases");
  } finally {
    process.off("unhandledRejection", onUnh);
  }
});

// ============================================================================
// 5. overlays.js unguarded dereferences: mountAreaPill e.detail + onClick bounds
// ============================================================================
test("5. overlays.js: guards mountAreaPill salish:card missing/non-finite detail AND onClick marine/shell features bounds", async () => {
  const freshIso = new Date(START_MS - 30 * MINUTE).toISOString();
  let hitFeature = null;
  const openedSheets = [];
  const h = createOverlaysHarness({
    fetchOnceImpl: async (u) => {
      if (u.endsWith("marine_areas.geojson")) {
        return {
          type: "FeatureCollection",
          features: [{ type: "Feature", properties: { area: "10", name: "Seattle/Bremerton" }, geometry: null }]
        };
      }
      if (u.endsWith("marine_area_lines.geojson")) return { type: "FeatureCollection", features: [] };
      if (u.endsWith("shellfish_zones.geojson")) return makeShellZones(freshIso, false);
      return makeShellMeta(freshIso);
    },
    mapOverrides: {
      queryRenderedFeatures: (pt, opts) => {
        if (!hitFeature) return [];
        if (opts && opts.layers && opts.layers.includes(hitFeature.layer.id)) return [hitFeature];
        return [];
      }
    }
  });
  h.ctx.SalishOpenCard = (html) => { openedSheets.push(html); h.cardScroll.innerHTML = html; h.cardEl.hidden = false; };

  h.ctx.SalishOverlays.setMarine(true);
  h.ctx.SalishOverlays.setShellfish(true);
  await flush();

  // mountAreaPill salish:card malformed events -> zero throws
  assert.doesNotThrow(() => h.winEm.dispatch("salish:card", null));
  assert.doesNotThrow(() => h.winEm.dispatch("salish:card", {}));
  assert.doesNotThrow(() => h.winEm.dispatch("salish:card", { detail: null }));
  assert.doesNotThrow(() => h.winEm.dispatch("salish:card", { detail: {} }));
  assert.doesNotThrow(() => h.winEm.dispatch("salish:card", { detail: { lon: NaN, lat: 47.6 } }));
  assert.doesNotThrow(() => h.winEm.dispatch("salish:card", { detail: { lon: -122.4, lat: Infinity } }));

  // onClick out-of-bounds / missing properties for ma-hit and sh-hit -> zero throws, no broken sheet
  const badHits = [
    { layer: { id: "ma-hit" }, properties: { _i: 99 } },
    { layer: { id: "ma-hit" }, properties: { _i: -1 } },
    { layer: { id: "ma-hit" }, properties: {} },
    { layer: { id: "ma-hit" }, properties: null },
    { layer: { id: "sh-hit" }, properties: { _i: 99 } },
    { layer: { id: "sh-hit" }, properties: null }
  ];
  for (const bad of badHits) {
    hitFeature = bad;
    assert.doesNotThrow(() => {
      for (const fn of h.mapHandlers.click || []) fn({ point: { x: 10, y: 10 } });
    });
  }
  assert.equal(openedSheets.length, 0, "out-of-bounds/malformed clicks never open a broken sheet");

  // Valid ma-hit click still opens Marine Area 10 sheet cleanly
  hitFeature = { layer: { id: "ma-hit" }, properties: { _i: 0 } };
  for (const fn of h.mapHandlers.click || []) fn({ point: { x: 10, y: 10 } });
  assert.equal(openedSheets.length, 1, "valid ma-hit click opens sheet");
  assert.match(openedSheets[0], /Marine Area 10/);
});

// ============================================================================
// 6. site/app.js openCard()/closeCard(): token-gated timers AND double-rAF
// ============================================================================
function createAppCardHarness({ honorCancel = true } = {}) {
  const lines = APP_SRC.split(/\r?\n/);
  const startIdx = lines.findIndex((l) => l.includes("var cardTrigger = null"));
  const endIdx = lines.findIndex((l, i) => i > startIdx && l.includes('document.addEventListener("keydown"'));
  assert.ok(startIdx > 0 && endIdx > startIdx, "located openCard/closeCard block in site/app.js");
  const snippet = lines.slice(startIdx, endIdx).join("\n");

  let rafId = 0;
  const rafs = new Map();
  const cancelledRafs = [];
  let timerId = 0;
  const timers = new Map();
  const clearedTimers = [];
  let phonePeekSyncs = 0;

  const card = {
    hidden: true,
    classList: makeClassList(),
    contains: () => false,
    querySelector: () => null,
    _html: ""
  };
  const body = {
    classList: makeClassList(),
    removeAttribute() {}
  };
  const sheet = { classList: makeClassList() };

  const ctx = {
    pendingCard: null,
    opening: null,
    activeCardRef: null,
    panel: null,
    deskHotOpen: false,
    openCurrent: null,
    openWind: null,
    cardLngLat: null,
    placeArea: null,
    cardSnap: "half",
    layersReturnAfterCard: false,
    card,
    sheet,
    document: { body, activeElement: body },
    window: { dispatchEvent() {} },
    map: { setPadding() {}, easeTo() {}, getZoom: () => 10 },
    maplibregl: { LngLat: { convert: (x) => ({ lng: x[0], lat: x[1] }) } },
    CustomEvent: class { constructor(t, o) { this.type = t; this.detail = o && o.detail; } },
    phone: () => false,
    writeCardState() {},
    setLayersOpen() {},
    bothPanelsUnder60: () => false,
    activeCardW: () => 360,
    setDeskHot() {},
    syncBelowWx() {},
    setSheet() {},
    paintHome() {},
    mountCardChrome(html) { card._html = html; },
    cardMapPadding: () => ({}),
    animMs: (ms) => ms,
    syncPhonePeek() { phonePeekSyncs++; },
    requestAnimationFrame(fn) {
      const id = ++rafId;
      rafs.set(id, fn);
      return id;
    },
    cancelAnimationFrame(id) {
      cancelledRafs.push(id);
      if (honorCancel) rafs.delete(id);
    },
    setTimeout(fn, ms) {
      const id = ++timerId;
      timers.set(id, { fn, ms });
      return id;
    },
    clearTimeout(id) {
      clearedTimers.push(id);
      if (honorCancel) timers.delete(id);
    }
  };

  vm.runInNewContext(snippet + "\nthis.__api = { openCard, closeCard };", ctx, { filename: "site/app.js#openCard-closeCard" });

  return {
    openCard: ctx.__api.openCard,
    closeCard: ctx.__api.closeCard,
    card,
    body,
    sheet,
    rafs,
    timers,
    cancelledRafs,
    clearedTimers,
    getPhonePeekSyncs: () => phonePeekSyncs,
    runRafStep() {
      const batch = Array.from(rafs.entries());
      rafs.clear();
      for (const [, fn] of batch) fn();
    },
    runAllTimers() {
      const batch = Array.from(timers.entries());
      timers.clear();
      for (const [, t] of batch) t.fn();
    }
  };
}

test("6. app.js: openCard/closeCard token-gates & cancels timers and double-rAF for BOTH A->close->A and A->close->B sequences", () => {
  // Test with BOTH real cancellation (honorCancel=true) AND adversarial late-callback delivery (honorCancel=false)
  for (const honorCancel of [true, false]) {
    for (const [label, secondHtml] of [["A->close->A", "<div>Card A</div>"], ["A->close->B", "<div>Card B</div>"]]) {
      const h = createAppCardHarness({ honorCancel });

      // Open A completely
      h.openCard("<div>Card A</div>");
      h.runRafStep();
      h.runRafStep();
      assert.equal(h.card.hidden, false);
      assert.equal(h.card.classList.contains("open"), true);
      assert.equal(h.body.classList.contains("card-open"), true);

      // Close A (schedules 260ms hide timer), then immediately re-open A or B before 260ms
      h.closeCard();
      assert.equal(h.body.classList.contains("card-open"), false);
      h.openCard(secondHtml);

      assert.ok(h.clearedTimers.length >= 1, `${label} (honorCancel=${honorCancel}): stale close timer cleared on reopen`);
      // Even if the stale timer fires before double-rAF completes, it MUST NOT hide the new card!
      h.runAllTimers();
      assert.equal(h.card.hidden, false, `${label} (honorCancel=${honorCancel}): newly opened card stays visible after stale close timer`);
      assert.equal(h.body.classList.contains("card-open"), true, `${label} (honorCancel=${honorCancel}): body.card-open remains true`);
      assert.equal(h.card._html, secondHtml);

      // New double-rAF completes cleanly
      h.runRafStep();
      h.runRafStep();
      assert.equal(h.card.hidden, false);
      assert.equal(h.card.classList.contains("open"), true);
      assert.equal(h.body.classList.contains("card-open"), true);
    }

    // Open A -> close BEFORE double-rAF finishes -> stale rAFs must NOT re-add "open"; 260ms timer hides card cleanly
    {
      const h = createAppCardHarness({ honorCancel });
      h.openCard("<div>Card A</div>");
      h.closeCard();
      assert.ok(h.cancelledRafs.length >= 1, `A->close before rAF (honorCancel=${honorCancel}): stale rAF cancelled`);

      // Stale rAFs (if delivered) must be rejected by token guard
      h.runRafStep();
      h.runRafStep();
      assert.equal(h.card.classList.contains("open"), false, `A->close before rAF (honorCancel=${honorCancel}): stale rAF never re-adds open`);
      assert.equal(h.body.classList.contains("card-open"), false, `A->close before rAF (honorCancel=${honorCancel}): body.card-open stays false`);

      // 260ms close timer hides card cleanly
      h.runAllTimers();
      assert.equal(h.card.hidden, true, `A->close before rAF (honorCancel=${honorCancel}): card hides cleanly at 260ms`);
      assert.equal(h.getPhonePeekSyncs(), 1, `A->close before rAF (honorCancel=${honorCancel}): syncPhonePeek runs once`);
    }

    // Open A -> 1st rAF runs -> close BEFORE 2nd rAF -> stale 2nd rAF rejected, card hides cleanly
    {
      const h = createAppCardHarness({ honorCancel });
      h.openCard("<div>Card A</div>");
      h.runRafStep(); // schedules inner rAF2
      h.closeCard();
      assert.ok(h.cancelledRafs.length >= 1, `A->rAF1->close (honorCancel=${honorCancel}): inner rAF2 cancelled`);
      h.runRafStep();
      assert.equal(h.card.classList.contains("open"), false, `A->rAF1->close (honorCancel=${honorCancel}): stale inner rAF2 never adds open`);
      h.runAllTimers();
      assert.equal(h.card.hidden, true);
      assert.equal(h.body.classList.contains("card-open"), false);
    }
  }
});

// ============================================================================
// 7. Atlas #38(a): Stale rendered sh-hit click resolution by stable zone identity
// ============================================================================
test("7. overlays.js: sh-hit clicks resolve by rendered stable zone identity (reorder, removal, ambiguous, disagreeing/missing IDs, and normal fresh hit)", async () => {
  const t1 = "2026-12-29T16:15:00Z";
  const t2 = "2026-12-29T17:45:00Z";
  const t3 = "2026-12-29T17:50:00Z";
  const t4 = "2026-12-29T17:55:00Z";
  const z1Closed = { type: "Feature", properties: { zone_id: "Z1", name: "Hood Canal North", biotoxin_closure: true, closed_species: "Butter clams" }, geometry: null };
  const z2Open = { type: "Feature", properties: { zone_id: "Z2", name: "Dabob Bay", biotoxin_closure: false }, geometry: null };

  let serverZones = { type: "FeatureCollection", status: "ok", generated_utc: t1, features: [z1Closed, z2Open] };
  let serverMeta = { status: "ok", generated_utc: t1, layer_last_edit_utc: t1, source_url: "https://fortress.wa.gov/doh/biotoxin/biotoxin.html" };
  let currentHit = null;

  const h = createOverlaysHarness({
    nowMs: START_MS,
    fetchOnceImpl: async (u) => (u.endsWith("shellfish_zones.geojson") ? serverZones : serverMeta),
    fetchImpl: async (u) => makeOkResponse(u.endsWith("shellfish_zones.geojson") ? serverZones : serverMeta),
    mapOverrides: {
      queryRenderedFeatures: (pt, opts) => (currentHit && opts && opts.layers && opts.layers.includes("sh-hit") ? [currentHit] : [])
    }
  });

  h.ctx.SalishOverlays.setShellfish(true);
  await flush();

  // 1) Normal fresh hit: _i=0 matches Z1 -> opens Hood Canal North (Biotoxin closure)
  currentHit = { layer: { id: "sh-hit" }, properties: { _i: 0, _zoneKey: "id:z1", zone_id: "Z1", name: "Hood Canal North" } };
  for (const fn of h.mapHandlers.click || []) fn({ point: { x: 5, y: 5 } });
  assert.match(h.cardScroll.innerHTML, /Hood Canal North/);
  assert.match(h.cardScroll.innerHTML, /Biotoxin closure/);
  assert.match(h.cardScroll.innerHTML, /Butter clams/);

  // 2) Refresh reorders [Z1, Z2] -> [Z2, Z1]; click STALE rendered hit (_i:0, _zoneKey:"id:z1", zone_id:"Z1")
  serverZones = { type: "FeatureCollection", status: "ok", generated_utc: t2, features: [z2Open, z1Closed] };
  serverMeta = { status: "ok", generated_utc: t2, layer_last_edit_utc: t2, source_url: "https://fortress.wa.gov/doh/biotoxin/biotoxin.html" };
  h.winEm.dispatch("online");
  await flush();
  h.cardEl.hidden = true;
  h.cardScroll.innerHTML = "";
  for (const fn of h.mapHandlers.click || []) fn({ point: { x: 5, y: 5 } });
  assert.match(h.cardScroll.innerHTML, /Hood Canal North/, "stale rendered hit resolves via stable zone key after reorder");
  assert.match(h.cardScroll.innerHTML, /Biotoxin closure/, "stale rendered hit shows Hood Canal North closure, not Dabob Bay");
  assert.ok(!h.cardScroll.innerHTML.includes("Dabob Bay"), "stale rendered hit must NEVER open Dabob Bay");
  assert.ok(!h.cardScroll.innerHTML.includes(SHELL_OPEN), "stale rendered hit must NEVER show Dabob Bay open status");

  // 3) Refresh REMOVES Z1 ([Z2] only); click STALE rendered hit for Z1 -> MUST fail closed, NEVER open Dabob Bay!
  serverZones = { type: "FeatureCollection", status: "ok", generated_utc: t3, features: [z2Open] };
  serverMeta = { status: "ok", generated_utc: t3, layer_last_edit_utc: t3, source_url: "https://fortress.wa.gov/doh/biotoxin/biotoxin.html" };
  h.winEm.dispatch("online");
  await flush();
  h.cardEl.hidden = true;
  h.cardScroll.innerHTML = "";
  for (const fn of h.mapHandlers.click || []) fn({ point: { x: 5, y: 5 } });
  assert.ok(!h.cardScroll.innerHTML.includes("Dabob Bay"), "removed zone click must NEVER open Dabob Bay");
  assert.ok(!h.cardScroll.innerHTML.includes(SHELL_OPEN), "removed zone click must NEVER claim open");
  assert.match(h.cardScroll.innerHTML, new RegExp(SHELL_UNKNOWN), "removed zone click fails closed to Status unknown");

  // 4) Ambiguous duplicate zone_id in dataset -> fails closed to Status unknown
  serverZones = { type: "FeatureCollection", status: "ok", generated_utc: t4, features: [z2Open, z1Closed, { ...z1Closed, properties: { ...z1Closed.properties, biotoxin_closure: false } }] };
  serverMeta = { status: "ok", generated_utc: t4, layer_last_edit_utc: t4, source_url: "https://fortress.wa.gov/doh/biotoxin/biotoxin.html" };
  h.winEm.dispatch("online");
  await flush();
  h.cardScroll.innerHTML = "";
  for (const fn of h.mapHandlers.click || []) fn({ point: { x: 5, y: 5 } });
  assert.match(h.cardScroll.innerHTML, new RegExp(SHELL_UNKNOWN), "ambiguous duplicate zone_id fails closed");
  assert.ok(!h.cardScroll.innerHTML.includes(SHELL_OPEN));

  // 5) Disagreeing IDs on rendered hit -> fails closed to Status unknown
  serverZones = { type: "FeatureCollection", status: "ok", generated_utc: t4, features: [z2Open, z1Closed] };
  h.winEm.dispatch("online");
  await flush();
  for (const badHit of [
    { layer: { id: "sh-hit" }, properties: { _i: 0, _zoneKey: "id:z1", zone_id: "Z2", name: "Hood Canal North" } },
    { layer: { id: "sh-hit" }, properties: { _i: 0, zone_id: "Z1", objectid: "Z2" } },
    { layer: { id: "sh-hit" }, properties: { _i: 0, _zoneKey: "", zone_id: "", name: "" } }
  ]) {
    currentHit = badHit;
    h.cardScroll.innerHTML = "";
    for (const fn of h.mapHandlers.click || []) fn({ point: { x: 5, y: 5 } });
    assert.match(h.cardScroll.innerHTML, new RegExp(SHELL_UNKNOWN), "disagreeing/empty identity fails closed");
    assert.ok(!h.cardScroll.innerHTML.includes(SHELL_OPEN), "disagreeing/empty identity never opens clear beach");
  }
});

// ============================================================================
// 8. Atlas #38(b): REAL site/fetch.js + site/overlays.js toggle off/on NEVER rolls back to stale T1
// ============================================================================
test("8. fetch.js + overlays.js (REAL integration): shellfish toggle off/on NEVER rolls back T2 closed or HTTP-500 unknown to stale T1 clear via shared fetchOnce cache", async () => {
  const t1 = "2026-12-29T16:15:00Z"; // 8:15 AM PT
  const t2 = "2026-12-29T17:45:00Z"; // 9:45 AM PT
  const t3 = "2026-12-29T17:55:00Z"; // 9:55 AM PT
  const z1Clear = { type: "Feature", properties: { zone_id: "Z1", name: "Hood Canal North", biotoxin_closure: false }, geometry: null };
  const z1Closed = { type: "Feature", properties: { zone_id: "Z1", name: "Hood Canal North", biotoxin_closure: true, closed_species: "Butter clams" }, geometry: null };

  const RealDate = Date;
  class FakeDate extends RealDate {
    constructor(...args) { super(...(args.length ? args : [START_MS])); }
    static now() { return START_MS; }
  }

  let mode = "t1_clear";
  const fetchLog = [];
  const winEm = makeEmitter();
  const docEm = makeEmitter();
  const shBox = { id: "shLayer", checked: false, disabled: false, parentNode: { title: "" }, addEventListener() {} };
  const maBox = { id: "maLayer", checked: false, disabled: false, parentNode: { title: "" }, addEventListener() {} };
  const cardScroll = { innerHTML: "", scrollTop: 0, querySelectorAll: () => [] };
  const cardEl = {
    id: "card",
    hidden: true,
    scrollTop: 0,
    querySelector(sel) {
      if (sel === ".card-scroll") return cardScroll;
      if (sel === "[data-sh-zone]") {
        const m = cardScroll.innerHTML.match(/<div\b[^>]*data-sh-zone="[^"]*"[^>]*>/);
        if (!m) return null;
        return {
          getAttribute(attr) {
            const am = m[0].match(new RegExp(attr + '="([^"]*)"'));
            return am ? am[1] : null;
          }
        };
      }
      return null;
    },
    querySelectorAll: () => []
  };
  const mapHandlers = Object.create(null);
  const sources = {};
  const layers = {};
  const map = {
    on(t, a) { if (typeof a === "function") (mapHandlers[t] = mapHandlers[t] || []).push(a); },
    getSource: (id) => sources[id] || null,
    addSource(id, s) { sources[id] = { data: s.data, setData(d) { this.data = d; } }; },
    getLayer: (id) => layers[id] || null,
    addLayer(l) { layers[l.id] = { layout: { ...(l.layout || {}) }, paint: { ...(l.paint || {}) } }; },
    setLayoutProperty(id, k, v) { if (layers[id]) layers[id].layout[k] = v; },
    getLayoutProperty(id, k) { return layers[id] && layers[id].layout[k]; },
    setPaintProperty() {},
    getStyle: () => ({ layers: Object.keys(layers).map((id) => ({ id })) }),
    moveLayer() {},
    getCanvas: () => ({ style: {} }),
    queryRenderedFeatures: (pt, opts) => (opts && opts.layers && opts.layers.includes("sh-hit")
      ? [{ layer: { id: "sh-hit" }, properties: { _i: 0, _zoneKey: "id:z1", zone_id: "Z1", name: "Hood Canal North" } }]
      : [])
  };
  const doc = {
    readyState: "complete",
    head: { appendChild() {} },
    body: { appendChild() {} },
    documentElement: { dataset: { theme: "dark" } },
    visibilityState: "visible",
    createElement: () => ({ style: {}, appendChild() {}, querySelector: () => null, querySelectorAll: () => [], addEventListener() {}, setAttribute() {} }),
    getElementById(id) {
      if (id === "shLayer") return shBox;
      if (id === "maLayer") return maBox;
      if (id === "card") return cardEl;
      return null;
    },
    querySelector: () => null,
    addEventListener: docEm.addEventListener
  };
  const ctx = {
    navigator: { onLine: true },
    location: { href: "https://example.test/map.html" },
    URL,
    Event: class { constructor(t) { this.type = t; } },
    AbortController: class {
      constructor() { this.signal = { aborted: false, listeners: [], addEventListener(t, fn) { this.listeners.push(fn); } }; }
      abort() { if (!this.signal.aborted) { this.signal.aborted = true; for (const fn of this.signal.listeners) fn(); } }
    },
    Date: FakeDate,
    Promise,
    console,
    setTimeout: () => 1,
    clearTimeout: () => {},
    document: doc,
    addEventListener: winEm.addEventListener,
    dispatchEvent(e) { winEm.dispatch(e.type, e); },
    fetch: async (u, init) => {
      fetchLog.push({ url: u, cache: init && init.cache, mode });
      if (mode === "t1_clear") {
        return makeOkResponse(u.endsWith("shellfish_zones.geojson")
          ? { type: "FeatureCollection", status: "ok", generated_utc: t1, features: [z1Clear] }
          : { status: "ok", generated_utc: t1, layer_last_edit_utc: t1, source_url: "https://fortress.wa.gov/doh/biotoxin/biotoxin.html" });
      }
      if (mode === "t2_closed") {
        return makeOkResponse(u.endsWith("shellfish_zones.geojson")
          ? { type: "FeatureCollection", status: "ok", generated_utc: t2, features: [z1Closed] }
          : { status: "ok", generated_utc: t2, layer_last_edit_utc: t2, source_url: "https://fortress.wa.gov/doh/biotoxin/biotoxin.html" });
      }
      if (mode === "t3_closed") {
        return makeOkResponse(u.endsWith("shellfish_zones.geojson")
          ? { type: "FeatureCollection", status: "ok", generated_utc: t3, features: [z1Closed] }
          : { status: "ok", generated_utc: t3, layer_last_edit_utc: t3, source_url: "https://fortress.wa.gov/doh/biotoxin/biotoxin.html" });
      }
      return makeFailResponse(500);
    },
    SalishReady: true,
    SalishMap: map,
    SalishOpenCard(html) { cardScroll.innerHTML = html; cardEl.hidden = false; }
  };
  ctx.window = ctx;
  vm.createContext(ctx);
  // Load REAL site/fetch.js followed by REAL site/overlays.js
  vm.runInContext(FETCH_SRC, ctx, { filename: "site/fetch.js" });
  ctx.SalishFetch.afterFirstPaint = () => {};
  vm.runInContext(OVERLAYS_SRC, ctx, { filename: "site/overlays.js" });

  // Scenario 1: T1 16:15 Z1 clear (cached in real fetchOnce) -> T2 17:45 online reconnect Z1 closed -> toggle off/on
  ctx.SalishOverlays.setShellfish(true);
  await flush();
  for (const fn of mapHandlers.click || []) fn({ point: { x: 5, y: 5 } });
  assert.match(cardScroll.innerHTML, new RegExp(SHELL_OPEN), "initial T1 clear");
  assert.match(cardScroll.innerHTML, /8:15 AM PT/);

  mode = "t2_closed";
  winEm.dispatch("online");
  await flush();
  assert.equal(sources.shellfish.data.features[0].properties._state, "closed", "T2 reconnect sets Z1 closed");
  assert.match(cardScroll.innerHTML, /Biotoxin closure/);
  assert.match(cardScroll.innerHTML, /9:45 AM PT/);

  // Toggle shellfish off/on -> MUST stay T2 closed (NEVER silently roll back to T1 clear!)
  ctx.SalishOverlays.setShellfish(false);
  ctx.SalishOverlays.setShellfish(true);
  await flush();
  assert.equal(shBox.checked, true);
  assert.equal(shBox.disabled, false);
  assert.equal(sources.shellfish.data.features[0].properties._state, "closed", "toggle off/on keeps authoritative T2 closed on map");
  assert.match(cardScroll.innerHTML, /Biotoxin closure/, "toggle off/on keeps T2 Biotoxin closure on card");
  assert.ok(!cardScroll.innerHTML.includes(SHELL_OPEN), "toggle off/on must NEVER restore T1 clear");
  assert.ok(!cardScroll.innerHTML.includes("8:15 AM PT"), "T1 timestamp must NEVER return");

  // Scenario 2: HTTP 500 reconnect makes unknown -> toggle off/on while still failing MUST stay unknown (NEVER T1 clear!)
  mode = "err500";
  winEm.dispatch("online");
  await flush();
  assert.equal(sources.shellfish.data.features[0].properties._state, "unknown", "HTTP 500 fails closed to unknown");
  assert.match(cardScroll.innerHTML, new RegExp(SHELL_UNKNOWN));

  const reqsBeforeErrToggle = fetchLog.length;
  ctx.SalishOverlays.setShellfish(false);
  ctx.SalishOverlays.setShellfish(true);
  await flush();
  assert.ok(fetchLog.length > reqsBeforeErrToggle, "post-500 toggle issues fresh network retry instead of reusing fetchOnce T1 cache");
  assert.ok(fetchLog.slice(reqsBeforeErrToggle).every((x) => x.cache === "no-store"), "post-500 toggle retry uses cache: no-store");
  assert.equal(shBox.disabled, false, "#shLayer stays enabled for subsequent retry");
  assert.equal(sources.shellfish.data.features[0].properties._state, "unknown", "post-500 toggle remains unknown on map");
  assert.match(cardScroll.innerHTML, new RegExp(SHELL_UNKNOWN), "post-500 toggle remains unknown on card");
  assert.ok(!cardScroll.innerHTML.includes(SHELL_OPEN), "post-500 toggle must NEVER roll back to T1 clear");

  // Scenario 3: Stale older T1 server response on toggle retry is rejected by monotonic timestamp guard -> stays unknown!
  mode = "t1_clear";
  ctx.SalishOverlays.setShellfish(true);
  await flush();
  assert.equal(sources.shellfish.data.features[0].properties._state, "unknown", "older T1 clear response rejected by rollback guard");
  assert.match(cardScroll.innerHTML, new RegExp(SHELL_UNKNOWN));
  assert.ok(!cardScroll.innerHTML.includes(SHELL_OPEN));

  // Scenario 4: Independently valid fresh T3 arrives -> recovers cleanly to T3 closed!
  mode = "t3_closed";
  ctx.SalishOverlays.setShellfish(true);
  await flush();
  assert.equal(shBox.checked, true);
  assert.equal(shBox.disabled, false);
  assert.equal(sources.shellfish.data.features[0].properties._state, "closed", "valid T3 recovers cleanly to closed");
  assert.match(cardScroll.innerHTML, /Biotoxin closure/);
  assert.match(cardScroll.innerHTML, /9:55 AM PT/);
  assert.ok(!cardScroll.innerHTML.includes("8:15 AM PT"), "no T1 timestamp after T3 recovery");
});

// Helper for REAL site/fetch.js + site/overlays.js harness (no network)
function createRealFetchOverlaysHarness({ fetchImpl, hitProvider, nowMs = START_MS } = {}) {
  const RealDate = Date;
  class FakeDate extends RealDate {
    constructor(...args) { super(...(args.length ? args : [nowMs])); }
    static now() { return nowMs; }
  }
  const winEm = makeEmitter();
  const docEm = makeEmitter();
  const shBox = { id: "shLayer", checked: false, disabled: false, parentNode: { title: "" }, addEventListener() {} };
  const maBox = { id: "maLayer", checked: false, disabled: false, parentNode: { title: "" }, addEventListener() {} };
  const cardScroll = { innerHTML: "", scrollTop: 0, querySelectorAll: () => [] };
  const cardEl = {
    id: "card",
    hidden: true,
    scrollTop: 0,
    querySelector(sel) {
      if (sel === ".card-scroll") return cardScroll;
      if (sel === "[data-sh-zone]") {
        const m = cardScroll.innerHTML.match(/<div\b[^>]*data-sh-zone="[^"]*"[^>]*>/);
        if (!m) return null;
        return {
          getAttribute(attr) {
            const am = m[0].match(new RegExp(attr + '="([^"]*)"'));
            return am ? am[1] : null;
          }
        };
      }
      return null;
    },
    querySelectorAll: () => []
  };
  const mapHandlers = Object.create(null);
  const sources = {};
  const layers = {};
  const setDataLog = [];
  const map = {
    on(t, a) { if (typeof a === "function") (mapHandlers[t] = mapHandlers[t] || []).push(a); },
    getSource: (id) => sources[id] || null,
    addSource(id, s) {
      sources[id] = {
        data: s.data,
        setData(d) {
          this.data = d;
          setDataLog.push({
            id,
            status: d && d.status,
            states: (d && Array.isArray(d.features) ? d.features : []).map((f) => f && f.properties && f.properties._state)
          });
        }
      };
    },
    getLayer: (id) => layers[id] || null,
    addLayer(l) { layers[l.id] = { layout: { ...(l.layout || {}) }, paint: { ...(l.paint || {}) } }; },
    setLayoutProperty(id, k, v) { if (layers[id]) layers[id].layout[k] = v; },
    getLayoutProperty(id, k) { return layers[id] && layers[id].layout[k]; },
    setPaintProperty() {},
    getStyle: () => ({ layers: Object.keys(layers).map((id) => ({ id })) }),
    moveLayer() {},
    getCanvas: () => ({ style: {} }),
    queryRenderedFeatures: (pt, opts) => (hitProvider ? hitProvider(pt, opts) : [])
  };
  const doc = {
    readyState: "complete",
    head: { appendChild() {} },
    body: { appendChild() {} },
    documentElement: { dataset: { theme: "dark" } },
    visibilityState: "visible",
    createElement: () => ({ style: {}, appendChild() {}, querySelector: () => null, querySelectorAll: () => [], addEventListener() {}, setAttribute() {} }),
    getElementById(id) {
      if (id === "shLayer") return shBox;
      if (id === "maLayer") return maBox;
      if (id === "card") return cardEl;
      return null;
    },
    querySelector: () => null,
    addEventListener: docEm.addEventListener
  };
  const ctx = {
    navigator: { onLine: true },
    location: { href: "https://example.test/map.html" },
    URL,
    Event: class { constructor(t) { this.type = t; } },
    AbortController: class {
      constructor() { this.signal = { aborted: false, listeners: [], addEventListener(t, fn) { this.listeners.push(fn); } }; }
      abort() { if (!this.signal.aborted) { this.signal.aborted = true; for (const fn of this.signal.listeners) fn(); } }
    },
    Date: FakeDate,
    Promise,
    console,
    setTimeout: () => 1,
    clearTimeout: () => {},
    document: doc,
    addEventListener: winEm.addEventListener,
    dispatchEvent(e) { winEm.dispatch(e.type, e); },
    fetch: fetchImpl,
    SalishReady: true,
    SalishMap: map,
    SalishOpenCard(html) { cardScroll.innerHTML = html; cardEl.hidden = false; }
  };
  ctx.window = ctx;
  vm.createContext(ctx);
  vm.runInContext(FETCH_SRC, ctx, { filename: "site/fetch.js" });
  ctx.SalishFetch.afterFirstPaint = () => {};
  vm.runInContext(OVERLAYS_SRC, ctx, { filename: "site/overlays.js" });
  return { ctx, shBox, cardEl, cardScroll, sources, setDataLog, mapHandlers, winEm };
}

// ============================================================================
// 9. Atlas #49(1): Reject equal-timestamp closed->clear, stale:true, and error payloads
// ============================================================================
test("9. fetch.js + overlays.js (REAL): rejects equal-timestamp closed->clear contradiction, stale:true, and error payloads; allows strictly newer valid clear", async () => {
  const t1 = "2026-12-29T17:00:00Z";
  const t2 = "2026-12-29T17:20:00Z";
  const t3 = "2026-12-29T17:35:00Z";
  const t4 = "2026-12-29T17:50:00Z";
  const zClosed = { type: "Feature", properties: { zone_id: "Z1", name: "Hood Canal North", biotoxin_closure: true, closed_species: "Butter clams" }, geometry: null };
  const zClear = { type: "Feature", properties: { zone_id: "Z1", name: "Hood Canal North", biotoxin_closure: false }, geometry: null };

  let zones = { type: "FeatureCollection", status: "ok", generated_utc: t1, features: [zClosed] };
  let meta = { status: "ok", generated_utc: t1, layer_last_edit_utc: t1, source_url: "https://fortress.wa.gov/doh/biotoxin/biotoxin.html" };

  const h = createRealFetchOverlaysHarness({
    fetchImpl: async (u) => makeOkResponse(u.endsWith("shellfish_zones.geojson") ? zones : meta),
    hitProvider: (pt, opts) => (opts && opts.layers && opts.layers.includes("sh-hit")
      ? [{ layer: { id: "sh-hit" }, properties: { _i: 0, _zoneKey: "id:z1", zone_id: "Z1", name: "Hood Canal North" } }] : [])
  });

  h.ctx.SalishOverlays.setShellfish(true);
  await flush();
  for (const fn of h.mapHandlers.click || []) fn({ point: { x: 5, y: 5 } });
  assert.equal(h.sources.shellfish.data.features[0].properties._state, "closed");
  assert.match(h.cardScroll.innerHTML, /Biotoxin closure/);

  // (a) Equal-timestamp contradictory clear after closed -> MUST fail closed to unknown, NEVER clear!
  zones = { type: "FeatureCollection", status: "ok", generated_utc: t1, features: [zClear] };
  meta = { status: "ok", generated_utc: t1, layer_last_edit_utc: t1, source_url: "https://fortress.wa.gov/doh/biotoxin/biotoxin.html" };
  h.winEm.dispatch("online");
  await flush();
  assert.equal(h.sources.shellfish.data.features[0].properties._state, "unknown", "equal-timestamp closed->clear fails closed on map");
  assert.match(h.cardScroll.innerHTML, new RegExp(SHELL_UNKNOWN), "equal-timestamp closed->clear fails closed on card");
  assert.ok(!h.cardScroll.innerHTML.includes(SHELL_OPEN), "never relaxes closed->clear at equal timestamp");

  // (b) Newer payload with stale:true -> MUST fail closed to unknown, NEVER clear!
  zones = { type: "FeatureCollection", status: "ok", stale: true, generated_utc: t2, features: [zClear] };
  meta = { status: "ok", stale: true, generated_utc: t2, layer_last_edit_utc: t2 };
  h.winEm.dispatch("online");
  await flush();
  assert.equal(h.sources.shellfish.data.features[0].properties._state, "unknown", "stale:true payload fails closed on map");
  assert.match(h.cardScroll.innerHTML, new RegExp(SHELL_UNKNOWN), "stale:true payload fails closed on card");
  assert.ok(!h.cardScroll.innerHTML.includes(SHELL_OPEN));

  // (c) Newer payload with error field -> MUST fail closed to unknown, NEVER clear!
  zones = { type: "FeatureCollection", status: "ok", error: "upstream error", generated_utc: t3, features: [zClear] };
  meta = { status: "ok", error: "upstream error", generated_utc: t3, layer_last_edit_utc: t3 };
  h.winEm.dispatch("online");
  await flush();
  assert.equal(h.sources.shellfish.data.features[0].properties._state, "unknown", "error payload fails closed on map");
  assert.match(h.cardScroll.innerHTML, new RegExp(SHELL_UNKNOWN), "error payload fails closed on card");
  assert.ok(!h.cardScroll.innerHTML.includes(SHELL_OPEN));

  // (d) Strictly newer, valid, non-stale, error-free matching pair -> legitimately clears!
  zones = { type: "FeatureCollection", status: "ok", generated_utc: t4, features: [zClear] };
  meta = { status: "ok", generated_utc: t4, layer_last_edit_utc: t4, source_url: "https://fortress.wa.gov/doh/biotoxin/biotoxin.html" };
  h.winEm.dispatch("online");
  await flush();
  assert.equal(h.sources.shellfish.data.features[0].properties._state, "open", "strictly newer valid matching pair can clear");
  assert.match(h.cardScroll.innerHTML, new RegExp(SHELL_OPEN));
});

// ============================================================================
// 10. Atlas #49(2): Validate ALL features BEFORE mutating map layers or cards
// ============================================================================
test("10. fetch.js + overlays.js (REAL): validates feature collection before rendering layers/cards (conflicting IDs, duplicate IDs, null feature)", async () => {
  const unhandled = [];
  const onUnh = (r) => unhandled.push(r);
  process.on("unhandledRejection", onUnh);

  try {
    const t1 = "2026-12-29T17:00:00Z";
    const t2 = "2026-12-29T17:15:00Z";
    const t3 = "2026-12-29T17:30:00Z";
    const t4 = "2026-12-29T17:45:00Z";
    const z1Open = { type: "Feature", properties: { zone_id: "Z1", name: "Hood Canal North", biotoxin_closure: false }, geometry: null };
    let zones = { type: "FeatureCollection", status: "ok", generated_utc: t1, features: [z1Open] };
    let meta = { status: "ok", generated_utc: t1, layer_last_edit_utc: t1 };

    const h = createRealFetchOverlaysHarness({
      fetchImpl: async (u) => makeOkResponse(u.endsWith("shellfish_zones.geojson") ? zones : meta),
      hitProvider: (pt, opts) => (opts && opts.layers && opts.layers.includes("sh-hit")
        ? [{ layer: { id: "sh-hit" }, properties: { _i: 0, _zoneKey: "id:z1", zone_id: "Z1", name: "Hood Canal North" } }] : [])
    });

    h.ctx.SalishOverlays.setShellfish(true);
    await flush();
    for (const fn of h.mapHandlers.click || []) fn({ point: { x: 5, y: 5 } });
    assert.match(h.cardScroll.innerHTML, /Hood Canal North/);
    assert.match(h.cardScroll.innerHTML, new RegExp(SHELL_OPEN));

    // (a) Conflicting row {zone_id:'Z1', objectid:'Z2', name:'Z2 name'} must NEVER show Z2 clear on Z1's sheet
    zones = { type: "FeatureCollection", status: "ok", generated_utc: t2, features: [{ type: "Feature", properties: { zone_id: "Z1", objectid: "Z2", name: "Z2 name", biotoxin_closure: false }, geometry: null }] };
    meta = { status: "ok", generated_utc: t2, layer_last_edit_utc: t2 };
    await h.ctx.SalishOverlays.reloadShell({ force: true });
    await flush();
    assert.ok(!h.cardScroll.innerHTML.includes("Z2 name"), "conflicting row must NEVER display Z2 name in Z1 sheet");
    assert.ok(!h.cardScroll.innerHTML.includes(SHELL_OPEN), "conflicting row must NEVER display clear");
    assert.match(h.cardScroll.innerHTML, /Hood Canal North/, "preserves Z1 identity while failing closed");
    assert.match(h.cardScroll.innerHTML, new RegExp(SHELL_UNKNOWN), "conflicting row fails closed to Status unknown");
    assert.ok(h.setDataLog.at(-1).states.every((s) => s === "unknown"), "map layer fails closed to unknown on conflicting identity");

    // (b) Duplicate normalized IDs (Z1 / z1) must NEVER paint contradictory closed + open polygons
    zones = {
      type: "FeatureCollection", status: "ok", generated_utc: t3,
      features: [
        { type: "Feature", properties: { zone_id: "Z1", name: "Hood Canal North", biotoxin_closure: true }, geometry: null },
        { type: "Feature", properties: { zone_id: "z1", name: "Hood Canal North", biotoxin_closure: false }, geometry: null }
      ]
    };
    meta = { status: "ok", generated_utc: t3, layer_last_edit_utc: t3 };
    await h.ctx.SalishOverlays.reloadShell({ force: true });
    await flush();
    assert.ok(h.setDataLog.at(-1).states.every((s) => s === "unknown"), "duplicate normalized IDs paint only unknown, never contradictory states");
    assert.match(h.cardScroll.innerHTML, new RegExp(SHELL_UNKNOWN), "duplicate normalized IDs fail closed on open card");

    // (c) Restore clean valid open snapshot, then deliver a null feature -> MUST NOT throw AND MUST flip prior clear to unknown!
    zones = { type: "FeatureCollection", status: "ok", generated_utc: t3, features: [z1Open] };
    meta = { status: "ok", generated_utc: t3, layer_last_edit_utc: t3 };
    await h.ctx.SalishOverlays.reloadShell({ force: true });
    await flush();
    assert.match(h.cardScroll.innerHTML, new RegExp(SHELL_OPEN), "clean snapshot open before null test");

    zones = { type: "FeatureCollection", status: "ok", generated_utc: t4, features: [null, z1Open] };
    meta = { status: "ok", generated_utc: t4, layer_last_edit_utc: t4 };
    await h.ctx.SalishOverlays.reloadShell({ force: true });
    await flush();
    assert.equal(unhandled.length, 0, "null feature never causes uncaught/unhandled error");
    assert.ok(!h.cardScroll.innerHTML.includes(SHELL_OPEN), "null feature never leaves prior clear visible");
    assert.match(h.cardScroll.innerHTML, new RegExp(SHELL_UNKNOWN), "null feature fails closed to Status unknown");
    assert.ok(h.setDataLog.at(-1).states.every((s) => s === "unknown"), "map layer fails closed to unknown on null feature");
  } finally {
    process.off("unhandledRejection", onUnh);
  }
});

// ============================================================================
// 11. Atlas #49(3): Toggle off/on during outstanding reconnect recovers cleanly
// ============================================================================
test("11. fetch.js + overlays.js (REAL): toggle off/on during outstanding reconnect clears superseded shReload and recovers without needing a second reconnect, while ignoring late stale reconnect", async () => {
  const t1 = "2026-12-29T17:00:00Z";
  const t2 = "2026-12-29T17:30:00Z";
  const z1Open = { type: "Feature", properties: { zone_id: "Z1", name: "Hood Canal North", biotoxin_closure: false }, geometry: null };
  const z1Closed = { type: "Feature", properties: { zone_id: "Z1", name: "Hood Canal North", biotoxin_closure: true, closed_species: "Butter clams" }, geometry: null };

  let resolvePendingReconnect;
  const pendingReconnectZ = new Promise((res) => { resolvePendingReconnect = res; });
  let zoneReq = 0;

  const h = createRealFetchOverlaysHarness({
    fetchImpl: (u) => {
      if (u.endsWith("shellfish_zones.geojson")) {
        zoneReq++;
        if (zoneReq === 1) return Promise.resolve(makeOkResponse({ type: "FeatureCollection", status: "ok", generated_utc: t1, features: [z1Open] }));
        if (zoneReq === 2) return pendingReconnectZ; // outstanding reconnect
        return Promise.resolve(makeOkResponse({ type: "FeatureCollection", status: "ok", generated_utc: t2, features: [z1Closed] }));
      }
      const iso = zoneReq <= 1 ? t1 : t2;
      return Promise.resolve(makeOkResponse({ status: "ok", generated_utc: iso, layer_last_edit_utc: iso }));
    },
    hitProvider: (pt, opts) => (opts && opts.layers && opts.layers.includes("sh-hit")
      ? [{ layer: { id: "sh-hit" }, properties: { _i: 0, _zoneKey: "id:z1", zone_id: "Z1", name: "Hood Canal North" } }] : [])
  });

  // 1. Initial load (T1 open) and open sheet
  h.ctx.SalishOverlays.setShellfish(true);
  await flush();
  for (const fn of h.mapHandlers.click || []) fn({ point: { x: 5, y: 5 } });
  assert.match(h.cardScroll.innerHTML, new RegExp(SHELL_OPEN));

  // 2. Start outstanding reconnect (sets shReload; sheet/map fail closed while pending)
  h.winEm.dispatch("online");
  await flush();
  assert.equal(zoneReq, 2, "reconnect request in flight");
  assert.match(h.cardScroll.innerHTML, new RegExp(SHELL_UNKNOWN), "fail closed while reconnect is pending");

  // 3. Toggle #shLayer off/on DURING outstanding reconnect -> recovers immediately to T2 closed without a second reconnect!
  h.ctx.SalishOverlays.setShellfish(false);
  h.ctx.SalishOverlays.setShellfish(true);
  await flush();
  assert.equal(h.shBox.checked, true);
  assert.equal(h.shBox.disabled, false);
  assert.equal(h.sources.shellfish.data.features[0].properties._state, "closed", "toggle off/on during reconnect recovers to closed (not stuck unknown)");
  assert.match(h.cardScroll.innerHTML, /Biotoxin closure/, "open card recovers to Biotoxin closure without second reconnect");

  // 4. Late stale reconnect (T1 open) finally resolves AFTER toggle succeeded -> MUST be ignored!
  resolvePendingReconnect(makeOkResponse({ type: "FeatureCollection", status: "ok", generated_utc: t1, features: [z1Open] }));
  await flush();
  assert.equal(h.sources.shellfish.data.features[0].properties._state, "closed", "late stale reconnect must NOT overwrite recovered closed state");
  assert.match(h.cardScroll.innerHTML, /Biotoxin closure/);
  assert.ok(!h.cardScroll.innerHTML.includes(SHELL_OPEN));
});

// ============================================================================
// 12. Atlas #61(1): Unavailable polygon status with good summary renders fail-closed badge & DOH link
// ============================================================================
test("12. fetch.js + overlays.js (REAL): polygon status 'unavailable' with good summary renders fail-closed unknown badge and WA DOH link on tap", async () => {
  const iso = "2026-12-29T17:00:00Z";
  const zUnavail = {
    type: "FeatureCollection",
    status: "unavailable",
    generated_utc: iso,
    features: [{ type: "Feature", properties: { zone_id: "Z1", name: "Test Beach", biotoxin_closure: false }, geometry: null }]
  };
  const metaGood = {
    status: "ok",
    generated_utc: iso,
    layer_last_edit_utc: iso,
    source_url: "https://fortress.wa.gov/doh/biotoxin/biotoxin.html"
  };

  const h = createRealFetchOverlaysHarness({
    fetchImpl: async (u) => makeOkResponse(u.endsWith("shellfish_zones.geojson") ? zUnavail : metaGood),
    hitProvider: (pt, opts) => (opts && opts.layers && opts.layers.includes("sh-hit") ? [{ layer: { id: "sh-hit" }, properties: { _i: 0 } }] : [])
  });

  h.ctx.SalishOverlays.setShellfish(true);
  await flush();
  assert.equal(h.sources.shellfish.data.features[0].properties._state, "unknown", "map layer marks unavailable zone as unknown");

  for (const fn of h.mapHandlers.click || []) fn({ point: { x: 5, y: 5 } });
  const m = h.cardScroll.innerHTML.match(/<span class="ov-stat (\w+)"><i><\/i>([^<]*)<\/span>/);
  assert.ok(m, "sheet has a status badge");
  assert.equal(m[1], "unknown");
  assert.equal(m[2], SHELL_UNKNOWN);
  assert.ok(!h.cardScroll.innerHTML.includes(SHELL_OPEN), "never says No biotoxin closure listed");
  assert.ok(h.cardScroll.innerHTML.includes("https://fortress.wa.gov/doh/biotoxin/biotoxin.html"), "keeps WA DOH link");
});

// ============================================================================
// 13. Atlas #61(2): Reassigned ZONEID across versions (different name + polygon) fails closed
// ============================================================================
test("13. fetch.js + overlays.js (REAL): ZONEID reassigned to different name + polygon across versions fails closed on open card and stale tap, while fresh tap works", async () => {
  const t1 = "2026-12-29T17:00:00Z";
  const t2 = "2026-12-29T17:30:00Z";
  const hoodPoly = { type: "Polygon", coordinates: [[[-122.9, 47.7], [-122.85, 47.7], [-122.85, 47.75], [-122.9, 47.7]]] };
  const dabobPoly = { type: "Polygon", coordinates: [[[-122.82, 47.82], [-122.78, 47.82], [-122.78, 47.86], [-122.82, 47.82]]] };
  const z1HoodClosed = { type: "Feature", properties: { zone_id: "Z1", name: "Hood Canal North", biotoxin_closure: true, closed_species: "Butter clams" }, geometry: hoodPoly };
  const z1DabobClear = { type: "Feature", properties: { zone_id: "Z1", name: "Dabob Bay", biotoxin_closure: false }, geometry: dabobPoly };

  let zones = { type: "FeatureCollection", status: "ok", generated_utc: t1, features: [z1HoodClosed] };
  let meta = { status: "ok", generated_utc: t1, layer_last_edit_utc: t1, source_url: "https://fortress.wa.gov/doh/biotoxin/biotoxin.html" };
  let currentHit = { layer: { id: "sh-hit" }, properties: { _i: 0, _zoneKey: "id:z1", zone_id: "Z1", name: "Hood Canal North" }, geometry: hoodPoly };

  const h = createRealFetchOverlaysHarness({
    fetchImpl: async (u) => makeOkResponse(u.endsWith("shellfish_zones.geojson") ? zones : meta),
    hitProvider: (pt, opts) => (opts && opts.layers && opts.layers.includes("sh-hit") ? [currentHit] : [])
  });

  // 1) Open Hood Canal North (Z1, closed, hoodPoly)
  h.ctx.SalishOverlays.setShellfish(true);
  await flush();
  for (const fn of h.mapHandlers.click || []) fn({ point: { x: 5, y: 5 } });
  assert.match(h.cardScroll.innerHTML, /Hood Canal North/);
  assert.match(h.cardScroll.innerHTML, /Biotoxin closure/);

  // 2) Upstream reassigns Z1 to Dabob Bay (clear, dabobPoly) at T2 -> open Hood Canal card MUST fail closed to unknown, NEVER show Dabob clear!
  zones = { type: "FeatureCollection", status: "ok", generated_utc: t2, features: [z1DabobClear] };
  meta = { status: "ok", generated_utc: t2, layer_last_edit_utc: t2, source_url: "https://fortress.wa.gov/doh/biotoxin/biotoxin.html" };
  h.winEm.dispatch("online");
  await flush();
  assert.match(h.cardScroll.innerHTML, /Hood Canal North/, "open card retains Hood Canal North identity");
  assert.match(h.cardScroll.innerHTML, new RegExp(SHELL_UNKNOWN), "reassigned Z1 fails closed to Status unknown on open card");
  assert.ok(!h.cardScroll.innerHTML.includes("Dabob Bay"), "open Hood Canal card must NEVER switch to Dabob Bay");
  assert.ok(!h.cardScroll.innerHTML.includes(SHELL_OPEN), "open Hood Canal card must NEVER show Dabob Bay clear");

  // 3) Stale rendered hit for Hood Canal North -> MUST fail closed to unknown, NEVER show Dabob clear!
  h.cardEl.hidden = true;
  h.cardScroll.innerHTML = "";
  for (const fn of h.mapHandlers.click || []) fn({ point: { x: 5, y: 5 } });
  assert.match(h.cardScroll.innerHTML, /Hood Canal North/);
  assert.match(h.cardScroll.innerHTML, new RegExp(SHELL_UNKNOWN), "stale Hood Canal tap fails closed on reassigned Z1");
  assert.ok(!h.cardScroll.innerHTML.includes("Dabob Bay"));
  assert.ok(!h.cardScroll.innerHTML.includes(SHELL_OPEN));

  // 4) Fresh rendered hit for the actual T2 Dabob Bay tile -> works normally!
  currentHit = { layer: { id: "sh-hit" }, properties: { _i: 0, _zoneKey: "id:z1", zone_id: "Z1", name: "Dabob Bay", _zoneFp: h.sources.shellfish.data.features[0].properties._zoneFp }, geometry: dabobPoly };
  h.cardScroll.innerHTML = "";
  for (const fn of h.mapHandlers.click || []) fn({ point: { x: 5, y: 5 } });
  assert.match(h.cardScroll.innerHTML, /Dabob Bay/, "fresh T2 Dabob Bay tap opens Dabob Bay");
  assert.match(h.cardScroll.innerHTML, new RegExp(SHELL_OPEN));
});
