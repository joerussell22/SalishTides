// Plan W companion to scripts/test_book_map_camera.mjs + statewide overview & guard suite.
// Designed to run cleanly against the integrated Gemini-W/integration build (or via PLAN_W_SITE_DIR).
// Does NOT modify scripts/test_book_map_camera.mjs or any legacy test.
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import vm from "node:vm";
import { fileURLToPath } from "node:url";

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const SITE_DIR = process.env.PLAN_W_SITE_DIR
  ? path.resolve(process.env.PLAN_W_SITE_DIR)
  : path.join(REPO_ROOT, "site");

const readSite = (file) => fs.readFileSync(path.join(SITE_DIR, file), "utf8");
const hasSiteFile = (file) => fs.existsSync(path.join(SITE_DIR, file));

const LEGACY_PUGET_FALLBACK = [9.2, 47.78, -122.48];
const WA_BOUNDS = [[-124.85, 45.54], [-116.91, 49.00]];
const HOME = { lat: 47.51, lon: -122.34 };
const PRIVATE_PIN = { id: "private point", lat: 47.73, lon: -122.24, notes: "private" };

const appSrc = readSite("app.js");
const bookHtml = readSite("book.html");
const mapHtml = readSite("map.html");
const appCss = readSite("app.css");
const weatherSrc = readSite("weather.js");
const verdictSrc = readSite("verdict.js");
const intentSrc = readSite("map-intent.js");
const statewideSrc = hasSiteFile("statewide-places.js") ? readSite("statewide-places.js") : null;

const EXPECTED_REGIONS = [
  { id: "coast-range", name: "Coast Range" },
  { id: "puget-basin", name: "Puget Basin" },
  { id: "cascade-range", name: "Cascade Range" },
  { id: "columbia-plateau", name: "Columbia Plateau" },
  { id: "okanogan-highlands", name: "Okanogan Highlands" }
];

const BOOK_MAP_LINKS = [...bookHtml.matchAll(/href="\.\/map(#map=[^"]+)"/g)].map((m) => m[1]);

function loadStatewide(overrides = {}) {
  assert.ok(statewideSrc, "site/statewide-places.js must exist in integrated Plan W build");
  const win = Object.assign({}, overrides);
  win.window = win.self = win;
  const ctx = vm.createContext({
    window: win,
    self: win,
    Date,
    Math,
    Object,
    Array,
    Number,
    String,
    Boolean,
    JSON,
    URL,
    URLSearchParams
  });
  vm.runInContext(statewideSrc, ctx, { filename: "site/statewide-places.js" });
  assert.ok(win.SalishStatewide, "window.SalishStatewide must be exported");
  return win.SalishStatewide;
}

function loadIntent(search = "", opts = {}) {
  const ctx = vm.createContext({ URLSearchParams, Object, Array, Number, String, Boolean, JSON });
  const api = vm.runInContext(`(function(){ var module={exports:{}}; ${intentSrc}; return module.exports; })()`, ctx);
  const inst = api.create();
  inst.begin(search, opts);
  return inst;
}

function extractCameraInitSlice(src) {
  const start = src.indexOf("  function returnCamera(");
  const end = src.indexOf("  function keepCamera(", start);
  assert.ok(start >= 0 && end > start, "locate real map camera initialization in site/app.js");
  return new vm.Script(src.slice(start, end), { filename: "site/app.js" });
}

const cameraInitScript = extractCameraInitSlice(appSrc);

function openCameraInit(hash, {
  search = "",
  saved = HOME,
  camera = undefined,
  intent = undefined,
  theme = "light",
  innerWidth = 1440,
  innerHeight = 960,
  statewide = undefined
} = {}) {
  let options = null;
  let fitBoundsCalls = [];
  let jumpCalls = [];
  const writes = [];
  const record = () => writes.push(true);
  const location = new Proxy(
    { pathname: "/map", search, hash, replace: record, assign: record },
    { set() { record(); return true; } }
  );
  const history = {
    state: camera !== undefined ? { stMapCamera: camera } : null,
    pushState: record,
    replaceState: record
  };
  const localStorage = {
    getItem: (k) => {
      if (k === "st_home_water") return saved == null ? null : JSON.stringify(saved);
      if (k === "st-waypoints") return JSON.stringify([PRIVATE_PIN]);
      return null;
    },
    setItem: record
  };
  const winListeners = new Map();
  const win = {
    location,
    history,
    localStorage,
    innerWidth,
    innerHeight,
    SalishIntent: intent,
    SalishStatewide: statewide,
    addEventListener(t, fn) {
      if (!winListeners.has(t)) winListeners.set(t, []);
      winListeners.get(t).push(fn);
    },
    dispatchEvent(e) {
      for (const fn of winListeners.get(e.type) || []) fn(e);
      return true;
    }
  };
  win.window = win.self = win;
  const docEl = {
    dataset: { theme },
    getAttribute: (k) => (k === "data-theme" ? theme : null),
    setAttribute() {}
  };
  const doc = {
    documentElement: docEl,
    body: { classList: { add() {}, remove() {}, toggle() {} }, appendChild() {} },
    getElementById: () => null,
    querySelector: () => null,
    querySelectorAll: () => [],
    createElement: () => ({
      style: {},
      classList: { add() {}, remove() {}, toggle() {} },
      setAttribute() {},
      getAttribute: () => null,
      addEventListener() {},
      appendChild() {}
    }),
    addEventListener() {}
  };
  let mapInst = null;
  class FakeMap {
    constructor(o) {
      options = o;
      mapInst = this;
      this._center = Array.isArray(o.center) ? o.center.slice() : [-120.88, 47.27];
      this._zoom = Number.isFinite(o.zoom) ? o.zoom : 6.2;
      this._bounds = o.bounds || null;
      this._listeners = new Map();
      if (o.bounds) fitBoundsCalls.push({ bounds: o.bounds, opts: o.fitBoundsOptions || {} });
    }
    on(t, fn) { if (!this._listeners.has(t)) this._listeners.set(t, []); this._listeners.get(t).push(fn); }
    once(t, fn) { this.on(t, fn); }
    off() {}
    fitBounds(b, opts) { fitBoundsCalls.push({ bounds: b, opts: opts || {} }); this._bounds = b; }
    jumpTo(o) {
      jumpCalls.push(o);
      if (o && o.center) this._center = o.center;
      if (o && Number.isFinite(o.zoom)) this._zoom = o.zoom;
    }
    getCenter() { return { lng: this._center[0], lat: this._center[1], toArray: () => this._center.slice(), wrap: () => ({ lng: this._center[0], lat: this._center[1] }) }; }
    getZoom() { return this._zoom; }
    getBearing() { return options.bearing || 0; }
    getPitch() { return options.pitch || 0; }
    setMinZoom(z) { options.minZoom = z; }
    getContainer() { return { clientWidth: innerWidth, clientHeight: innerHeight }; }
    project([lon, lat]) {
      const x = ((lon - WA_BOUNDS[0][0]) / (WA_BOUNDS[1][0] - WA_BOUNDS[0][0])) * innerWidth;
      const y = ((WA_BOUNDS[1][1] - lat) / (WA_BOUNDS[1][1] - WA_BOUNDS[0][1])) * innerHeight;
      return { x, y };
    }
  }

  const sandbox = {
    window: win,
    self: win,
    document: doc,
    location,
    history,
    localStorage,
    URL,
    URLSearchParams,
    innerWidth,
    innerHeight,
    theme,
    buildBaseStyle(m) { return { name: "base-" + m }; },
    maplibregl: { Map: FakeMap }
  };
  cameraInitScript.runInNewContext(sandbox);
  assert.deepEqual(writes, [], "opening the map must not rewrite the URL, history or saved water");
  assert.ok(options, "MapLibre Map constructor must be invoked");
  assert.ok(!options.hash, "never mirror a private camera to a public URL");
  return {
    options,
    mapInst,
    fitBoundsCalls,
    jumpCalls,
    sandbox,
    win,
    tuple: [options.zoom, options.center[1], options.center[0]]
  };
}

function isLegacyPugetTuple(t) {
  return Math.abs(t[0] - LEGACY_PUGET_FALLBACK[0]) < 0.05 &&
    Math.abs(t[1] - LEGACY_PUGET_FALLBACK[1]) < 0.05 &&
    Math.abs(t[2] - LEGACY_PUGET_FALLBACK[2]) < 0.05;
}

function isStatewideWaOverviewInit(res) {
  const { options, fitBoundsCalls, sandbox, win } = res;
  const hasWaBounds =
    (Array.isArray(options.bounds) && options.bounds.length === 2) ||
    fitBoundsCalls.length > 0;
  const explicitFlag =
    sandbox.statewideOverview === true ||
    sandbox.initialOverview === true ||
    sandbox.startOverview === true ||
    (win.SalishOverview && typeof win.SalishOverview.isActive === "function" && win.SalishOverview.isActive() === true);
  const zoomBelowPuget = !Number.isFinite(options.zoom) || options.zoom < 9.0;
  const centerInWa = !Array.isArray(options.center) || (
    options.center[0] >= WA_BOUNDS[0][0] && options.center[0] <= WA_BOUNDS[1][0] &&
    options.center[1] >= WA_BOUNDS[0][1] && options.center[1] <= WA_BOUNDS[1][1]
  );
  return (hasWaBounds || explicitFlag || (zoomBelowPuget && !isLegacyPugetTuple(res.tuple))) && centerInWa;
}

// ============================================================================
// 1. Companion to scripts/test_book_map_camera.mjs: explicit old-centre mismatch
//    + verbatim preservation of all 4 Field Book #map= links, malformed fallback,
//    saved st_home_water, ?area=edmonds, #wp= private pin, SalishIntent, and Back.
// ============================================================================

test("1. Explicit old-centre mismatch: /map?overview=wa with saved:null enters WA statewide overview rather than legacy Puget [9.2, 47.78, -122.48]", () => {
  const sw = statewideSrc ? loadStatewide() : undefined;
  const core = openCameraInit("", { saved: null, statewide: sw });
  assert.deepEqual(core.tuple, [9.25,47.80,-122.46], "default Puget Sound chart");
  const res = openCameraInit("", { search: "?overview=wa", saved: null, statewide: sw });
  assert.ok(
    !isLegacyPugetTuple(res.tuple) || res.fitBoundsCalls.length > 0 || res.options.bounds,
    `Expected Plan W statewide WA overview on /map?overview=wa with saved:null, NOT legacy Puget fallback ${JSON.stringify(LEGACY_PUGET_FALLBACK)}; got tuple=${JSON.stringify(res.tuple)}, bounds=${JSON.stringify(res.options.bounds)}`
  );
  assert.ok(isStatewideWaOverviewInit(res), "/map?overview=wa with saved:null must initialize into statewide WA overview");
});

test("2. All 4 Field Book #map= links are present, distinct, and open their exact coordinates even with saved Home Water", () => {
  assert.equal(BOOK_MAP_LINKS.length, 4, "book.html must have all 4 public #map= links");
  assert.equal(new Set(BOOK_MAP_LINKS).size, 4, "all 4 Field Book #map= links must be distinct");
  const sw = statewideSrc ? loadStatewide() : undefined;
  for (const link of BOOK_MAP_LINKS) {
    const expected = link.slice("#map=".length).split("/").map(Number);
    assert.equal(expected.length, 3);
    assert.ok(expected.every(Number.isFinite));
    const res = openCameraInit(link, { saved: HOME, statewide: sw });
    assert.deepEqual(res.tuple, expected, `Field Book link ${link} must preserve exact [z, lat, lon]`);
    assert.equal(res.fitBoundsCalls.length, 0, `Field Book link ${link} must not enter statewide fitBounds`);
  }
});

test("3. Malformed or out-of-range #map= links never silently substitute saved Home Water", () => {
  const sw = statewideSrc ? loadStatewide() : undefined;
  const malformed = [
    "", "11//-122", "11/47/", "11/47", "x/47/-122", "11/47/-122extra",
    "11/47/-122/1", "5/47/-122", "18/47/-122", "11/91/-122", "11/47/-181", "11/NaN/-122"
  ];
  for (const xyz of malformed) {
    const res = openCameraInit("#map=" + xyz, { saved: HOME, statewide: sw });
    const matchedHome = Math.abs(res.tuple[1] - HOME.lat) < 0.001 && Math.abs(res.tuple[2] - HOME.lon) < 0.001;
    assert.equal(matchedHome, false, `malformed #map=${xyz} must NEVER silently substitute saved st_home_water`);
  }
});

test("4. Saved st_home_water, ?area=edmonds, #wp= private pin, SalishIntent defaults, and Back history.state.stMapCamera preserve their exact routes", () => {
  const sw = statewideSrc ? loadStatewide() : undefined;

  // Saved st_home_water (no #map=, no ?area=, no Back) -> opens Home Water directly, NOT overview
  const homeRes = openCameraInit("", { saved: HOME, statewide: sw });
  assert.deepEqual(homeRes.tuple, [9.2, HOME.lat, HOME.lon], "saved st_home_water must keep its exact [9.2, lat, lon] route");
  assert.equal(homeRes.fitBoundsCalls.length, 0, "saved st_home_water must not enter statewide overview");

  // Named ?area=edmonds -> must NOT silently substitute Home Water
  const areaIntent = loadIntent("?area=edmonds");
  const areaRes = openCameraInit("", { search: "?area=edmonds", saved: HOME, intent: areaIntent, statewide: sw });
  assert.equal(
    Math.abs(areaRes.tuple[1] - HOME.lat) < 0.001 && Math.abs(areaRes.tuple[2] - HOME.lon) < 0.001,
    false,
    "?area=edmonds must not substitute saved st_home_water"
  );

  // Explicit ?spot=... via SalishIntent -> must NOT substitute Home Water
  const spotIntent = loadIntent("?spot=hole:possession-point");
  const spotRes = openCameraInit("", { search: "?spot=hole:possession-point", saved: HOME, intent: spotIntent, statewide: sw });
  assert.equal(
    Math.abs(spotRes.tuple[1] - HOME.lat) < 0.001 && Math.abs(spotRes.tuple[2] - HOME.lon) < 0.001,
    false,
    "SalishIntent ?spot= must not substitute saved st_home_water"
  );

  // Private #wp= pin -> opens exact [12, pin.lat, pin.lon] without leaking URL/history
  const wpRes = openCameraInit("#wp=private%20point", { saved: HOME, statewide: sw });
  assert.deepEqual(wpRes.tuple, [12, PRIVATE_PIN.lat, PRIVATE_PIN.lon], "#wp= private pin must preserve [12, lat, lon]");
  assert.equal(wpRes.fitBoundsCalls.length, 0, "#wp= private pin must not enter statewide overview");

  // Missing #wp= -> must NOT substitute Home Water
  const wpMissRes = openCameraInit("#wp=missing", { saved: HOME, statewide: sw });
  assert.equal(
    Math.abs(wpMissRes.tuple[1] - HOME.lat) < 0.001 && Math.abs(wpMissRes.tuple[2] - HOME.lon) < 0.001,
    false,
    "#wp=missing must not substitute saved st_home_water"
  );

  // Back history.state.stMapCamera restores matching visit BEFORE public #map= link
  const backCam = { path: "/map", zoom: 13, lat: 47.6, lon: -122.3, pitch: 15, bearing: 30 };
  const backRes = openCameraInit(BOOK_MAP_LINKS[0], { camera: backCam, saved: HOME, statewide: sw });
  assert.deepEqual(backRes.tuple, [backCam.zoom, backCam.lat, backCam.lon], "Back stMapCamera takes precedence over #map=");
  assert.equal(backRes.options.pitch, 15);
  assert.equal(backRes.options.bearing, 30);
  assert.equal(backRes.fitBoundsCalls.length, 0);

  // Low-zoom Back history.state.stMapCamera (e.g., user panned/zoomed out to z=6.2 and pressed Back)
  const lowZoomBack = { path: "/map", zoom: 6.2, lat: 47.4, lon: -120.8, pitch: 0, bearing: 0 };
  const lowBackRes = openCameraInit("", { camera: lowZoomBack, saved: null, statewide: sw });
  assert.deepEqual(lowBackRes.tuple, [lowZoomBack.zoom, lowZoomBack.lat, lowZoomBack.lon], "low-zoom Back stMapCamera must restore exact camera");
  assert.equal(lowBackRes.fitBoundsCalls.length, 0, "low-zoom Back must restore stMapCamera without forced refit");
});

// ============================================================================
// 2. Viewport fit guards: 345px, 390px, 1440px, 5120px + short screens,
//    plus Light & Dark theme contract.
// ============================================================================

test("5. /map?overview=wa overview fits WA cleanly across 345px, 390px, 1440px, 5120px, and short screens in both Light & Dark themes", () => {
  const sw = loadStatewide();
  const viewports = [
    { name: "narrow-phone-345", innerWidth: 345, innerHeight: 700, theme: "light" },
    { name: "short-phone-375x568", innerWidth: 375, innerHeight: 568, theme: "dark" },
    { name: "short-phone-390x667", innerWidth: 390, innerHeight: 667, theme: "light" },
    { name: "desktop-1440x600-short", innerWidth: 1440, innerHeight: 600, theme: "dark" },
    { name: "ultrawide-5120x1440", innerWidth: 5120, innerHeight: 1440, theme: "light" },
    { name: "ultrawide-5120x1440-dark", innerWidth: 5120, innerHeight: 1440, theme: "dark" }
  ];
  for (const vp of viewports) {
    const res = openCameraInit("", {
      saved: null, search: "?overview=wa",
      statewide: sw,
      innerWidth: vp.innerWidth,
      innerHeight: vp.innerHeight,
      theme: vp.theme
    });
    assert.ok(isStatewideWaOverviewInit(res), `${vp.name}: must enter statewide WA overview`);
    assert.equal(res.options.style.name, "base-" + vp.theme, `${vp.name}: preserves ${vp.theme} base style`);
    if (vp.innerWidth <= 420) {
      assert.ok(
        Number.isFinite(res.options.minZoom) && res.options.minZoom <= 6,
        `${vp.name}: minZoom (${res.options.minZoom}) must allow fitting whole WA on narrow phones without clipping`
      );
    }
  }
});

// ============================================================================
// 3. W-Data (window.SalishStatewide): WA_BOUNDS, West/Central/East coverage,
//    age-checked subset, 345/390 clustering/cap, and validateBasinForPoint.
// ============================================================================

test("6. SalishStatewide enforces exact 5 REGIONS, 0 gaps/0 duplicates across PLACES, WA coverage (Olympics/San Juans/Blue Mtns), age/future cutoffs, and basin validation", () => {
  const sw = loadStatewide();
  assert.deepEqual(JSON.parse(JSON.stringify(sw.WA_BOUNDS)), WA_BOUNDS, "WA_BOUNDS must match [[-124.85, 45.54], [-116.91, 49.00]]");
  assert.ok(Array.isArray(sw.PLACES) && sw.PLACES.length >= 6, "PLACES must expose verified statewide anchors");

  // Exact 5 broad browsing regions (non-regulatory)
  assert.ok(Array.isArray(sw.REGIONS), "SalishStatewide.REGIONS must be exported");
  assert.equal(sw.REGIONS.length, 5, "REGIONS must contain EXACTLY 5 browsing regions");
  const expectedById = new Map(EXPECTED_REGIONS.map((r) => [r.id, r.name]));
  const seenRegionIds = new Set();
  for (const r of sw.REGIONS) {
    assert.ok(expectedById.has(r.id), `unexpected region id: ${r.id}`);
    assert.equal(r.name, expectedById.get(r.id), `region ${r.id} full label mismatch`);
    assert.ok(!seenRegionIds.has(r.id), `duplicate region id: ${r.id}`);
    seenRegionIds.add(r.id);
    assert.ok(Array.isArray(r.anchor) && r.anchor.length === 2 && r.anchor.every(Number.isFinite),
      `region ${r.id} must define numeric anchor [lon, lat]`);
    assert.ok(Array.isArray(r.fit_bounds) && r.fit_bounds.length === 2 &&
      r.fit_bounds[0].length === 2 && r.fit_bounds[1].length === 2 &&
      r.fit_bounds[0][0] < r.fit_bounds[1][0] && r.fit_bounds[0][1] < r.fit_bounds[1][1],
      `region ${r.id} must define valid fit_bounds [[w,s],[e,n]]`);
    assert.match(String(r.disclaimer || ""), /not a regulatory/i,
      `region ${r.id} must include explicit non-regulatory disclaimer`);
    assert.equal(sw.getRegionById(r.id).id, r.id, `getRegionById(${r.id}) must resolve`);
  }
  assert.equal(sw.getRegionById("__no_such_region__"), null);

  // Union of the 5 fit_bounds covers all of WA including Olympics, San Juans, and Blue Mountains
  const inBounds = (b, lat, lon) => lon >= b[0][0] && lon <= b[1][0] && lat >= b[0][1] && lat <= b[1][1];
  assert.ok(inBounds(sw.getRegionById("coast-range").fit_bounds, 47.8, -124.4),
    "coast-range fit_bounds must cover Olympic Peninsula (47.8, -124.4)");
  assert.ok(inBounds(sw.getRegionById("puget-basin").fit_bounds, 48.55, -123.0),
    "puget-basin fit_bounds must cover San Juan Islands (48.55, -123.0)");
  assert.ok(inBounds(sw.getRegionById("columbia-plateau").fit_bounds, 46.1, -117.7),
    "columbia-plateau fit_bounds must cover Blue Mountains SE WA (46.1, -117.7)");
  const unionW = Math.min(...sw.REGIONS.map((r) => r.fit_bounds[0][0]));
  const unionS = Math.min(...sw.REGIONS.map((r) => r.fit_bounds[0][1]));
  const unionE = Math.max(...sw.REGIONS.map((r) => r.fit_bounds[1][0]));
  const unionN = Math.max(...sw.REGIONS.map((r) => r.fit_bounds[1][1]));
  assert.ok(unionW <= WA_BOUNDS[0][0] + 0.05 && unionS <= WA_BOUNDS[0][1] + 0.05 &&
    unionE >= WA_BOUNDS[1][0] - 0.05 && unionN >= WA_BOUNDS[1][1] - 0.05,
    `union of 5 region fit_bounds must cover WA_BOUNDS; got [[${unionW},${unionS}],[${unionE},${unionN}]]`);

  // Every vetted starter in PLACES has browse_region in exact 5 regions (0 gaps, 0 duplicates), and all 5 regions nonempty
  const validNow = Date.parse("2026-12-28T18:00:00Z");
  const placeIdsAcrossRegions = [];
  for (const p of sw.PLACES) {
    assert.ok(typeof p.browse_region === "string" && seenRegionIds.has(p.browse_region),
      `place ${p.id} must have browse_region in exact 5 regions (got ${p.browse_region})`);
  }
  for (const r of sw.REGIONS) {
    const inRegion = sw.getPlacesByRegion(r.id, { nowMs: validNow });
    assert.ok(inRegion.length >= 1, `region ${r.id} must be nonempty (>= 1 vetted starter)`);
    for (const p of inRegion) {
      assert.equal(p.browse_region, r.id);
      placeIdsAcrossRegions.push(p.id);
    }
    // Age & future cutoff enforced by getPlacesByRegion too
    assert.equal(sw.getPlacesByRegion(r.id, { nowMs: Date.parse("2035-01-01T00:00:00Z") }).length, 0,
      `getPlacesByRegion(${r.id}) must exclude expired places`);
    assert.equal(sw.getPlacesByRegion(r.id, { nowMs: Date.parse("2020-01-01T00:00:00Z") }).length, 0,
      `getPlacesByRegion(${r.id}) must exclude future-dated places`);
  }
  assert.equal(new Set(placeIdsAcrossRegions).size, placeIdsAcrossRegions.length,
    "no vetted starter may appear in more than one region (0 duplicates)");
  assert.equal(placeIdsAcrossRegions.length, sw.PLACES.length,
    "every vetted starter in PLACES must belong to exactly one region (0 gaps)");

  // Verify key regional assignments (Columbia Plateau -> Moses Lake Shore, Puget Basin -> Edmonds Pier, Okanogan Highlands -> Newman Lake Pier)
  assert.ok(sw.getPlacesByRegion("columbia-plateau", { nowMs: validNow }).some((p) => /moses lake/i.test(p.name)),
    "columbia-plateau must contain Moses Lake Shore");
  assert.ok(sw.getPlacesByRegion("puget-basin", { nowMs: validNow }).some((p) => /edmonds/i.test(p.name)),
    "puget-basin must contain Edmonds Pier");
  assert.ok(sw.getPlacesByRegion("okanogan-highlands", { nowMs: validNow }).some((p) => /newman/i.test(p.name)),
    "okanogan-highlands must contain Newman Lake Pier");

  // Existing selectPlaces + West/Central/East + narrow-phone clustering/cap + age/future cutoffs preserved
  const desktopPlaces = sw.selectPlaces({ nowMs: validNow, viewportWidth: 1440 });
  const regionsDesktop = new Set(desktopPlaces.map((p) => p.region));
  assert.ok(regionsDesktop.has("west") && regionsDesktop.has("central") && regionsDesktop.has("east"),
    `Desktop statewide set must cover west, central, and east; got ${[...regionsDesktop]}`);
  assert.ok(desktopPlaces.some((p) => p.lon > -120.5), "must include verified eastern WA place east of -120.5");

  for (const w of [345, 390]) {
    const phonePlaces = sw.selectPlaces({ nowMs: validNow, viewportWidth: w });
    assert.ok(phonePlaces.length >= 3 && phonePlaces.length <= 6,
      `viewport ${w}px must cap statewide pins to 3..6 well-separated places (got ${phonePlaces.length})`);
    const regs = new Set(phonePlaces.map((p) => p.region));
    assert.ok(regs.has("west") && regs.has("central") && regs.has("east"),
      `viewport ${w}px must preserve West, Central, and East coverage (got ${[...regs]})`);
    for (let i = 0; i < phonePlaces.length; i++) {
      for (let j = i + 1; j < phonePlaces.length; j++) {
        const d = Math.hypot(phonePlaces[i].lat - phonePlaces[j].lat, phonePlaces[i].lon - phonePlaces[j].lon);
        assert.ok(d >= 0.35, `viewport ${w}px pins ${phonePlaces[i].id} & ${phonePlaces[j].id} too close (${d.toFixed(3)} deg)`);
      }
    }
  }

  const farFutureMs = Date.parse("2035-01-01T00:00:00Z");
  assert.equal(sw.selectPlaces({ nowMs: farFutureMs, viewportWidth: 1440 }).length, 0,
    "places past their age_cutoff_days must be excluded deterministically");
  const farPastMs = Date.parse("2020-01-01T00:00:00Z");
  assert.equal(sw.selectPlaces({ nowMs: farPastMs, viewportWidth: 1440 }).length, 0,
    "places with verified_date in the future relative to nowMs must be excluded");
  const tightExpired = sw.selectPlaces({ nowMs: validNow + 2 * 86400000, maxAgeDays: 1, viewportWidth: 1440 });
  assert.ok(tightExpired.length < desktopPlaces.length, "tight maxAgeDays must filter out older verified_date records");

  const sample = desktopPlaces[0];
  assert.equal(sw.getPlaceById(sample.id).id, sample.id);
  assert.equal(sw.getPlaceById("__no_such_place__"), null);

  const pugetValid = sw.validateBasinForPoint(47.60, -122.40);
  assert.ok(pugetValid && pugetValid.valid === true, "Puget Sound water point must validate");
  const eastAnchor = desktopPlaces.find((p) => p.region === "east");
  const eastValid = sw.validateBasinForPoint(eastAnchor.lat, eastAnchor.lon);
  assert.ok(eastValid && eastValid.valid === true && eastValid.region === "east",
    `Eastern WA anchor ${eastAnchor.name} must validate as east basin`);

  assert.equal(sw.validateBasinForPoint(47.27, -120.88), null, "blind WA geometric centre must fail closed (null)");
  assert.equal(sw.validateBasinForPoint(40.0, -110.0), null, "point outside WA must fail closed (null)");
  assert.equal(sw.validateBasinForPoint(NaN, -122.3), null, "NaN coordinate must fail closed (null)");
});

// ============================================================================
// 4. Static & CSS/HTML integration guards for Plan W (W-UI + W-Data wiring,
//    overview prompt, safety links, 44px markers, Light & Dark theme tokens,
//    delayed Western warning vs Eastern calm isolation, first-tap card wiring).
// ============================================================================

test("7. Integrated map.html, app.js, weather.js, and app.css expose Plan W wiring, SalishOverview API, prompt + safety links, and >=44px Light/Dark marker tokens", () => {
  // map.html loads statewide-places.js before app.js
  assert.match(mapHtml, /statewide-places\.js/, "map.html must include statewide-places.js");
  assert.ok(
    mapHtml.indexOf("statewide-places.js") < mapHtml.indexOf("./app.js"),
    "statewide-places.js must load before app.js in map.html"
  );

  // Explicit boolean overview state & inspection API (window.SalishOverview) + Atlas #143/#144 Level 1 vs Level 2 copy
  assert.match(appSrc, /window\.SalishOverview\s*=/, "app.js must expose window.SalishOverview inspection hook");
  assert.match(appSrc, /Pick a region/, "Level 1 statewide overview prompt 'Pick a region' must be present in app.js");
  assert.match(appSrc, /Pick a place or zoom in/, "Level 2 regional overview prompt 'Pick a place or zoom in' must be present in app.js");
  assert.match(mapHtml, /Pick a region/, "map.html statewide overview bar must say 'Pick a region' on initial Level 1 paint");
  assert.match(readSite("map-start.js"), /Pick a region/, "map-start.js Level 1 statewide badge must say 'Pick a region'");
  assert.match(appSrc, /statewideOverview/, "overview state must be an explicit boolean (never inferred from numeric zoom alone)");

  // Safety links (NWS / WA DOH / WDFW) reused in overview prompt/banner
  assert.match(appSrc + weatherSrc, /weather\.gov/i, "overview safety links must include NWS");
  assert.match(appSrc + weatherSrc, /fortress\.wa\.gov\/doh\/|doh\.wa\.gov/i, "overview safety links must include WA DOH");
  assert.match(appSrc + weatherSrc, /wdfw\.wa\.gov/i, "overview safety links must include WDFW");

  // 44px keyboard & touch 5-region buttons (Level 1), local place pins (Level 2), All regions button, and measured-box collision
  assert.match(appSrc, /st-wa-region-btn/, "app.js must render .st-wa-region-btn controls at Level 1 statewide overview");
  assert.match(appSrc, /st-wa-pin/, "app.js must render .st-wa-pin markers at Level 2 regional overview");
  assert.match(appSrc, /All regions/, "app.js must render accessible 'All regions' return button at Level 2");
  assert.match(appSrc, /getLevel|overviewLevel/, "app.js must track explicit two-step overviewLevel ('statewide' | 'region' | null)");
  assert.match(appSrc, /pickRegion/, "app.js must expose pickRegion on SalishOverview");
  assert.match(appSrc, /showAllRegions/, "app.js must expose showAllRegions on SalishOverview");
  assert.match(appSrc, /getVisibleRegions/, "app.js must expose getVisibleRegions on SalishOverview");
  assert.match(appSrc, /setPadding\s*\(\s*\{\s*top:\s*0/, "app.js must reset map.setPadding({top:0,right:0,bottom:0,left:0}) before fitBounds");
  assert.match(appSrc, /getBoundingClientRect/, "app.js must use measured getBoundingClientRect() boxes for collision filtering on 345/390");
  assert.match(appCss, /\.st-wa-region-btn/, "app.css must style .st-wa-region-btn");
  assert.match(appCss, /\.st-wa-pin/, "app.css must style .st-wa-pin");
  assert.match(appCss, /44px/, "app.css must enforce >=44px touch targets");
  assert.match(appCss, /--st-focus-ring/, "app.css must preserve --st-focus-ring token for keyboard focus");
  assert.match(appCss, /\[data-theme="light"\]|\[data-theme="dark"\]|prefers-color-scheme/,
    "app.css must support both light and dark themes");
});

test("8. Overview weather suppression & delayed Western warning vs Eastern calm isolation in weather.js", async () => {
  // Verify weather.js checks SalishOverview.isActive() to suppress centre/boot weather & alerts while in overview
  assert.match(weatherSrc, /SalishOverview/, "weather.js must check window.SalishOverview while statewide overview is active");

  // Verify weather.js enforces geographic isolation so a delayed Western marine warning
  // (Puget Sound PZZ135) CANNOT bleed into an Eastern WA destination when resolved late.
  let resolveWestAlerts;
  const westAlertsPromise = new Promise((r) => { resolveWestAlerts = r; });
  const winListeners = new Map();
  const docListeners = new Map();
  const makeEl = (tag, id = "") => {
    const attrs = new Map();
    const el = {
      tagName: tag.toUpperCase(),
      id,
      className: "",
      hidden: false,
      disabled: false,
      textContent: "",
      innerHTML: "",
      dataset: {},
      style: {},
      children: [],
      isConnected: true,
      classList: { add() {}, remove() {}, toggle() {}, contains: () => false },
      setAttribute(k, v) { attrs.set(k, String(v)); },
      getAttribute(k) { return attrs.has(k) ? attrs.get(k) : null; },
      removeAttribute(k) { attrs.delete(k); },
      addEventListener() {},
      appendChild(c) { el.children.push(c); return c; },
      querySelector: (sel) => (sel === ".wxp-x" ? makeEl("button") : null),
      querySelectorAll: () => [],
      closest: () => null
    };
    return el;
  };
  const wxStrip = makeEl("button", "wxStrip");
  const wxPanel = makeEl("div", "wxPanel");
  wxPanel.hidden = true;
  const body = makeEl("body");
  let overviewActive = true;
  let currentCenter = { lng: -120.88, lat: 47.27 };
  const mapHandlers = new Map();
  const fakeMap = {
    getCenter: () => ({ lng: currentCenter.lng, lat: currentCenter.lat, wrap: () => currentCenter }),
    getZoom: () => (overviewActive ? 6.0 : 10.5),
    on(t, fn) { if (!mapHandlers.has(t)) mapHandlers.set(t, []); mapHandlers.get(t).push(fn); }
  };

  const fetchCalls = [];
  const makeResp = (obj) => ({ ok: true, status: 200, headers: { get: () => null }, async json() { return obj; } });
  const fakeFetch = async (url) => {
    const u = String(url);
    fetchCalls.push(u);
    if (u.includes("live_obs.json")) return makeResp({ generated_utc: "2026-12-28T17:55:00Z", stations: {} });
    if (u.includes("/points/47.6")) {
      return makeResp({
        properties: {
          gridId: "SEW", gridX: 124, gridY: 67,
          forecast: "https://api.weather.gov/gridpoints/SEW/124,67/forecast",
          forecastGridData: "https://api.weather.gov/gridpoints/SEW/124,67"
        }
      });
    }
    if (u.includes("/points/47.85")) {
      return makeResp({
        properties: {
          gridId: "OTX", gridX: 80, gridY: 70,
          forecast: "https://api.weather.gov/gridpoints/OTX/80,70/forecast",
          forecastGridData: "https://api.weather.gov/gridpoints/OTX/80,70"
        }
      });
    }
    if (u.includes("/zones?type=marine&point=47.6")) {
      return makeResp({ features: [{ properties: { id: "PZZ135", name: "Puget Sound and Hood Canal" } }] });
    }
    if (u.includes("/zones?type=marine&point=47.85")) {
      return makeResp({ features: [] });
    }
    if (u.includes("/alerts/active") && (u.includes("47.6") || u.includes("PZZ135"))) {
      return westAlertsPromise;
    }
    if (u.includes("/alerts/active") && u.includes("47.85")) {
      return makeResp({ features: [] });
    }
    if (u.includes("/forecast")) {
      return makeResp({
        properties: {
          periods: [{
            name: "Today", isDaytime: true, temperature: 45, windSpeed: "5 mph", windDirection: "NE",
            shortForecast: "Calm", probabilityOfPrecipitation: { value: 10 },
            startTime: "2026-12-28T16:00:00Z", endTime: "2026-12-29T04:00:00Z"
          }]
        }
      });
    }
    if (u.includes("/gridpoints/")) {
      return makeResp({ properties: { updateTime: "2026-12-28T17:00:00Z", windSpeed: { values: [] }, windGust: { values: [] }, probabilityOfPrecipitation: { values: [] } } });
    }
    return makeResp({});
  };

  const win = {
    SalishReady: true,
    SalishMap: fakeMap,
    SalishOverview: {
      isActive: () => overviewActive
    },
    navigator: { onLine: true },
    location: { href: "https://salish.test/map", pathname: "/map", search: "", hash: "" },
    addEventListener(t, fn) { if (!winListeners.has(t)) winListeners.set(t, []); winListeners.get(t).push(fn); },
    dispatchEvent(e) { for (const fn of (winListeners.get(e.type) || []).slice()) fn(e); return true; }
  };
  win.window = win.self = win;
  const doc = {
    hidden: false,
    readyState: "complete",
    head: makeEl("head"),
    body,
    documentElement: makeEl("html"),
    getElementById(id) {
      if (id === "wxStrip") return wxStrip;
      if (id === "wxPanel") return wxPanel;
      return null;
    },
    querySelector: () => null,
    querySelectorAll: () => [],
    createElement: (t) => makeEl(t),
    addEventListener(t, fn) { if (!docListeners.has(t)) docListeners.set(t, []); docListeners.get(t).push(fn); }
  };
  const timers = [];
  const ctx = vm.createContext({
    window: win,
    self: win,
    document: doc,
    navigator: win.navigator,
    location: win.location,
    fetch: fakeFetch,
    AbortController,
    URL,
    URLSearchParams,
    Event: class { constructor(t) { this.type = t; } },
    CustomEvent: class { constructor(t, o = {}) { this.type = t; this.detail = o.detail; } },
    localStorage: { getItem: () => null, setItem() {} },
    setTimeout(fn) { timers.push(fn); return timers.length; },
    clearTimeout() {},
    setInterval() { return 0; },
    clearInterval() {},
    requestAnimationFrame: (fn) => fn()
  });

  vm.runInContext(weatherSrc, ctx, { filename: "site/weather.js" });
  await new Promise((r) => setImmediate(r));

  // While statewide overview is active: ZERO centre NWS weather fetches, and NO Puget warning or statewide all-clear
  const nwsWhileOverview = fetchCalls.filter((u) => u.includes("api.weather.gov"));
  assert.equal(nwsWhileOverview.length, 0,
    `While SalishOverview.isActive() === true, weather.js must suppress centre NWS fetches; got ${JSON.stringify(nwsWhileOverview)}`);
  assert.doesNotMatch(wxStrip.innerHTML + " " + wxStrip.textContent, /Small Craft Advisory|All clear|Puget Sound/i,
    "Overview strip must never show Puget advisory or statewide all-clear");

  // Atlas 18:59 (Grok): panning / navigating east while in overview MUST keep centre & Puget Sound
  // boot readings (alerts/weather/wind/tide/slack/advice) strictly suppressed until local selection.
  for (const eastPt of [{ lng: -120.50, lat: 46.60 }, { lng: -119.17, lat: 47.85 }, { lng: -117.42, lat: 47.66 }]) {
    currentCenter = eastPt;
    for (const fn of mapHandlers.get("move") || []) fn();
    for (const fn of mapHandlers.get("moveend") || []) fn();
    for (const fn of timers.splice(0)) fn();
    await new Promise((r) => setImmediate(r));
    const nwsAfterEastPan = fetchCalls.filter((u) => u.includes("api.weather.gov"));
    assert.equal(nwsAfterEastPan.length, 0,
      `Panning east to ${eastPt.lat},${eastPt.lng} in overview must NOT trigger centre weather fetches; got ${JSON.stringify(nwsAfterEastPan)}`);
    const overviewStrip = (wxStrip.innerHTML || "") + " " + (wxStrip.textContent || "");
    assert.doesNotMatch(overviewStrip, /Small Craft Advisory|Gale Warning|Puget Sound|All clear|\bkt\b|slack/i,
      `Panning east in overview must NEVER flash stale Puget boot alerts/wind/tide/slack/advice; strip=${overviewStrip}`);
  }

  // Atlas #89/#91: during eastern selection animation (while map is still moving away from WA overview
  // toward an eastern target), centre suppression remains active -> ZERO Puget Sound readings even for 1 frame!
  currentCenter = { lng: -122.40, lat: 47.60 }; // simulated intermediate Puget/west coordinate during easeTo
  for (const fn of mapHandlers.get("move") || []) fn();
  await new Promise((r) => setImmediate(r));
  assert.equal(fetchCalls.filter((u) => u.includes("api.weather.gov")).length, 0,
    "During eastern selection animation while overview/transition suppression holds, zero Puget NWS fetches may fire");
  assert.doesNotMatch((wxStrip.innerHTML || "") + " " + (wxStrip.textContent || ""),
    /Small Craft Advisory|Puget Sound|All clear/i,
    "Zero Puget Sound readings may flash during eastern selection animation");

  // Exit overview to Western WA (Puget Sound 47.60, -122.40) -> West alerts fetch starts and hangs
  overviewActive = false;
  currentCenter = { lng: -122.40, lat: 47.60 };
  win.SalishWeather.refresh();
  await new Promise((r) => setImmediate(r));

  // Before West warning resolves, move to Eastern WA calm destination (Banks Lake 47.85, -119.17)
  currentCenter = { lng: -119.17, lat: 47.85 };
  win.SalishWeather.refresh();
  for (let i = 0; i < 6; i++) await new Promise((r) => setImmediate(r));

  // Now delayed Western Small Craft Advisory arrives LATE!
  resolveWestAlerts(makeResp({
    features: [{
      properties: {
        id: "urn:oid:west-sca-late",
        event: "Small Craft Advisory",
        headline: "Small Craft Advisory for Puget Sound",
        severity: "Moderate",
        expires: "2026-12-29T12:00:00Z"
      }
    }]
  }));
  for (let i = 0; i < 6; i++) await new Promise((r) => setImmediate(r));

  // Eastern calm destination MUST NOT be overwritten by the delayed Western marine warning!
  const stripCombined = (wxStrip.innerHTML || "") + " " + (wxStrip.textContent || "") + " " + (wxStrip.getAttribute("aria-label") || "");
  assert.doesNotMatch(stripCombined, /Small Craft Advisory|Puget Sound/i,
    `Delayed Western warning must NEVER overwrite Eastern calm destination; strip=${stripCombined}`);
});

test("9. Statewide places provenance & first-tap card payload safety: real agency/URL/date/caveat/is_marine, valid open_action, zero inferred openings", () => {
  const sw = loadStatewide();
  const validNow = Date.parse("2026-12-28T18:00:00Z");
  const places = sw.selectPlaces({ nowMs: validNow, viewportWidth: 1440 });
  assert.ok(places.length >= 6, "desktop statewide anchors must be populated");

  const forbiddenOpeningRe = /\b(currently open|open for (salmon|trout|fishing)|season is open|all clear|guaranteed bite)\b/i;
  const forbiddenAccessRe = /\b(closed|boat[- ]only|separate permit|discover pass|vehicle access pass|uncertain|approximate)\b/i;
  const allowedActions = new Set(["hotspot", "place", "water", "recon_spot"]);

  for (const p of places) {
    assert.ok(typeof p.id === "string" && p.id.length > 0, "place id required");
    assert.ok(typeof p.name === "string" && p.name.length > 0, `place ${p.id} name required`);
    assert.ok(["west", "central", "east"].includes(p.region), `place ${p.id} region invalid: ${p.region}`);
    assert.ok(typeof p.is_marine === "boolean", `place ${p.id} must declare explicit boolean is_marine`);
    if (p.region === "west" && /river/i.test(p.name)) {
      assert.equal(p.is_marine, false, `inland west river ${p.name} must have is_marine === false (no marine shellfish link)`);
    }
    if (p.region === "east") {
      assert.equal(p.is_marine, false, `eastern WA anchor ${p.name} must have is_marine === false`);
    }
    assert.ok(Number.isFinite(p.lat) && p.lat >= WA_BOUNDS[0][1] && p.lat <= WA_BOUNDS[1][1], `place ${p.id} lat out of WA bounds`);
    assert.ok(Number.isFinite(p.lon) && p.lon >= WA_BOUNDS[0][0] && p.lon <= WA_BOUNDS[1][0], `place ${p.id} lon out of WA bounds`);
    assert.ok(typeof p.source_agency === "string" && p.source_agency.trim().length > 0, `place ${p.id} must declare real source_agency`);
    assert.ok(typeof p.source_url === "string" && /^https?:\/\//i.test(p.source_url), `place ${p.id} must declare real source_url`);
    assert.ok(typeof p.access_note === "string", `place ${p.id} must expose access_note string for verbatim caveats`);
    assert.ok(typeof p.summary === "string" && p.summary.trim().length > 0, `place ${p.id} must have factual summary for first-tap card`);
    assert.doesNotMatch(p.summary, forbiddenOpeningRe, `place ${p.id} summary must NEVER infer fishing openings: ${p.summary}`);
    assert.ok(typeof p.access_type === "string" && p.access_type.trim().length > 0, `place ${p.id} must record verified access_type`);
    assert.doesNotMatch(p.access_type, forbiddenAccessRe, `place ${p.id} must exclude forbidden access_type: ${p.access_type}`);
    assert.ok(p.open_action && allowedActions.has(p.open_action.type) && typeof p.open_action.id === "string" && p.open_action.id.length > 0,
      `place ${p.id} must define valid first-tap open_action (no empty zoom): ${JSON.stringify(p.open_action)}`);
    assert.ok(/^\d{4}-\d{2}-\d{2}/.test(String(p.verified_date || "")) && Number.isFinite(Date.parse(p.verified_date)),
      `place ${p.id} must have exact ISO verified_date`);
  }

  // Verify app.js wires first-tap pickPlace / marker click to openCard / SalishRecon / SalishHotspots / SalishWaters (no empty zoom)
  assert.match(appSrc, /pickPlace/, "app.js must implement pickPlace for first-tap marker selection");
  assert.match(appSrc, /validateBasinForPoint/, "app.js must enforce basin-validated local zoom via validateBasinForPoint");
  assert.match(appSrc, /source_agency/, "app.js must render visible source_agency on statewide cards");
  assert.match(appSrc, /source_url/, "app.js must render clickable source_url on statewide cards");
  assert.match(appSrc, /verified_date/, "app.js must render exact ISO verified_date on statewide cards (not just 'Verified')");
  assert.match(appSrc, /access_note/, "app.js must render verbatim access_note caveats on statewide cards");
  assert.match(appSrc, /is_marine/, "app.js must gate WA DOH marine shellfish links on is_marine === true");
});

test("10. Atlas #92/#93/#94 tap addendum: Edmonds cold async openById, GNIS river geographic-reference single surface, and eastern tap isolation", () => {
  const sw = loadStatewide();
  const validNow = Date.parse("2026-12-28T18:00:00Z");
  const places = sw.selectPlaces({ nowMs: validNow, viewportWidth: 1440 });

  // 1. Edmonds Pier cold-tap anchor contract
  const edmonds = places.find((p) => /edmonds/i.test(p.name) || p.open_action?.type === "place");
  assert.ok(edmonds, "statewide anchors must include Edmonds Pier / verified saltwater place");
  assert.equal(edmonds.open_action.type, "place", "Edmonds Pier must route through SalishPlaces.openById");
  assert.equal(edmonds.is_marine, true, "Edmonds Pier is saltwater marine (is_marine === true)");
  assert.match(appSrc, /openById\([^)]*\)[\s\S]{0,120}Promise\.resolve\([^)]*\)\.then/,
    "app.js must await async SalishPlaces.openById Promise rather than firing a premature canceling fallback");
  assert.match(appSrc, /overviewSelectionToken/,
    "app.js must guard async statewide opens with overviewSelectionToken");

  // 2. GNIS river anchor contract: geographic-reference only, is_marine === false, no dual-surface openWater call
  const riverAnchors = places.filter((p) => p.source_file === "site/data/waters.json" || /river/i.test(p.name));
  assert.ok(riverAnchors.length >= 1, "statewide anchors must include at least one WA river anchor");
  for (const r of riverAnchors) {
    assert.equal(r.is_marine, false, `river ${r.name} must have is_marine === false (no marine shellfish link)`);
    if (r.source_file === "site/data/waters.json") {
      assert.equal(r.access_type, "geographic-reference",
        `GNIS waters.json river ${r.name} must use access_type="geographic-reference"`);
      assert.match(r.access_note, /geographic reference/i,
        `GNIS waters.json river ${r.name} must carry explicit geographic-reference access_note`);
    }
  }
  // Ensure statewide tap handler in app.js does NOT call SalishWaters.openWater (which opens a second calendar sheet)
  const overviewSliceStart = appSrc.indexOf("SalishOverview");
  const overviewContext = overviewSliceStart >= 0
    ? appSrc.slice(Math.max(0, overviewSliceStart - 6000), overviewSliceStart + 4000)
    : appSrc;
  assert.doesNotMatch(overviewContext, /SalishWaters\.openWater\s*\(/,
    "statewide river tap must NOT call SalishWaters.openWater (avoids dual calendar sheet + #card surfaces)");

  // 3. Eastern WA anchor contract: east of -120.5, no marine links, full provenance, no pass/permit exclusions
  const eastPlaces = places.filter((p) => p.region === "east");
  assert.ok(eastPlaces.length >= 1, "must include verified eastern WA anchor(s)");
  for (const e of eastPlaces) {
    assert.ok(e.lon > -120.5, `eastern anchor ${e.name} must lie east of -120.5`);
    assert.equal(e.is_marine, false, `eastern anchor ${e.name} must have is_marine === false`);
    assert.ok(e.source_agency && /^https?:\/\//i.test(e.source_url) && /^\d{4}-\d{2}-\d{2}/.test(e.verified_date),
      `eastern anchor ${e.name} must carry real source_agency, source_url, and ISO verified_date`);
  }
});

test("11. Atlas Regions two-step journey contract (Columbia Plateau -> Moses Lake -> Show Washington -> Puget Basin -> Edmonds Pier), Level 2 suppression, freshwater verdict.js, and keyboard Escape", async () => {
  const sw = loadStatewide();
  const validNow = Date.parse("2026-12-28T18:00:00Z");

  // 11a. Two-step journey data invariants: Columbia Plateau -> Moses Lake Shore (freshwater), Puget Basin -> Edmonds Pier (marine)
  const plateau = sw.getRegionById("columbia-plateau");
  const plateauPlaces = sw.getPlacesByRegion("columbia-plateau", { nowMs: validNow });
  const moses = plateauPlaces.find((p) => /moses lake/i.test(p.name));
  assert.ok(plateau && moses, "Columbia Plateau must contain Moses Lake Shore");
  assert.equal(moses.is_marine, false, "Moses Lake Shore must be freshwater (is_marine === false)");

  const puget = sw.getRegionById("puget-basin");
  const pugetPlaces = sw.getPlacesByRegion("puget-basin", { nowMs: validNow });
  const edmonds = pugetPlaces.find((p) => /edmonds/i.test(p.name));
  assert.ok(puget && edmonds, "Puget Basin must contain Edmonds Pier");
  assert.equal(edmonds.is_marine, true, "Edmonds Pier must be marine (is_marine === true)");

  // 11b. Level 2 ("region") keeps overview suppression active in weather.js (ZERO centre NWS fetches while browsing a region)
  const fetchCalls = [];
  const win = {
    SalishReady: true,
    SalishMap: {
      getCenter: () => ({ lng: plateau.anchor[0], lat: plateau.anchor[1], wrap: () => ({ lng: plateau.anchor[0], lat: plateau.anchor[1] }) }),
      getZoom: () => 8.0,
      on() {}
    },
    SalishOverview: {
      isActive: () => true,
      getLevel: () => "region",
      getActiveRegion: () => "columbia-plateau"
    },
    navigator: { onLine: true },
    location: { href: "https://salish.test/map", pathname: "/map", search: "", hash: "" },
    addEventListener() {},
    dispatchEvent() { return true; }
  };
  win.window = win.self = win;
  const makeStub = (id = "") => ({
    id, hidden: false, innerHTML: "", textContent: "", dataset: {}, style: {}, children: [],
    classList: { add() {}, remove() {}, toggle() {} },
    setAttribute() {}, getAttribute: () => "", removeAttribute() {}, addEventListener() {},
    appendChild(c) { this.children.push(c); return c; },
    querySelector: () => null, querySelectorAll: () => [], closest: () => null
  });
  const wxStrip = makeStub("wxStrip");
  const doc = {
    hidden: false, readyState: "complete", head: makeStub("head"), body: makeStub("body"),
    documentElement: makeStub("html"),
    getElementById: (id) => (id === "wxStrip" ? wxStrip : null),
    querySelector: () => null, querySelectorAll: () => [], createElement: () => makeStub(), addEventListener() {}
  };
  vm.runInContext(weatherSrc, vm.createContext({
    window: win, self: win, document: doc, navigator: win.navigator, location: win.location,
    fetch: async (u) => { fetchCalls.push(String(u)); return { ok: true, status: 200, headers: { get: () => null }, async json() { return {}; } }; },
    AbortController, URL, URLSearchParams,
    Event: class { constructor(t) { this.type = t; } },
    CustomEvent: class { constructor(t, o = {}) { this.type = t; this.detail = o.detail; } },
    localStorage: { getItem: () => null, setItem() {} },
    setTimeout: () => 0, clearTimeout() {}, setInterval: () => 0, clearInterval() {}, requestAnimationFrame: (fn) => fn()
  }), { filename: "site/weather.js" });
  await new Promise((r) => setImmediate(r));
  assert.equal(fetchCalls.filter((u) => u.includes("api.weather.gov")).length, 0,
    "Level 2 regional browse MUST keep overview suppression active (0 centre NWS fetches)");
  assert.equal(wxStrip.hidden, true, "#wxStrip must stay hidden during Level 2 regional browse");

  // 11c. verdict.js preserves overview, freshwater (Moses Lake), and saltwater return (Edmonds Pier)
  const vWin = {
    addEventListener() {},
    dispatchEvent() { return true; },
    SalishTime: { now: () => validNow, live: () => true, onChange() {} }
  };
  vWin.window = vWin.self = vWin;
  const vDoc = {
    readyState: "complete",
    getElementById: () => null,
    querySelector: () => null,
    addEventListener() {}
  };
  vm.runInContext(verdictSrc, vm.createContext({
    window: vWin, self: vWin, document: vDoc, navigator: { onLine: true },
    Event: class {}, CustomEvent: class {}, setInterval: () => 0, clearInterval() {}, setTimeout: () => 0, clearTimeout() {}
  }), { filename: "site/verdict.js" });
  assert.ok(vWin.SalishVerdict && typeof vWin.SalishVerdict.build === "function", "SalishVerdict.build must be exported");

  const ovLine = vWin.SalishVerdict.build({ slack: "overview", now: validNow, live: true });
  assert.match(ovLine.when, /Pick a region|Pick a place or zoom in/, "overview verdict must prompt user to pick a region or place");

  const fwLine = vWin.SalishVerdict.build({
    slack: "freshwater",
    home: { name: moses.name },
    windText: "6 kt NE",
    windUpdated: validNow - 600000,
    now: validNow,
    live: true
  });
  assert.match(fwLine.when, /Moses Lake.*freshwater/i, "freshwater destination renders freshwater verdict");
  assert.match(fwLine.text, /no tide or current slack/i, "freshwater destination omits Puget tide/current slack");

  const saltLine = vWin.SalishVerdict.build({
    slack: { ev: { type: "slack", time_utc: new Date(validNow + 3600000).toISOString(), label: "before ebb" } },
    home: { name: "Admiralty Inlet" },
    windText: "8 kt S",
    windUpdated: validNow - 300000,
    now: validNow,
    live: true
  });
  assert.match(saltLine.when, /Next slack|Slack now/i, "saltwater return restores tidal slack verdict cleanly");

  // 11d. Keyboard Escape / rapid region switch / Show Washington -> all 5 regions wiring in app.js
  assert.match(appSrc, /Escape[\s\S]{0,400}showAllRegions|showAllRegions[\s\S]{0,400}Escape/i,
    "app.js must wire Escape key from Level 2 region back to Level 1 All regions");
  assert.match(appSrc, /showWashington/,
    "app.js must expose showWashington returning to Level 1 all 5 regions");
});
