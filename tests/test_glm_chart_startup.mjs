// GLM Field Guide chart-motion startup, markers, layers, raster fallback, drag stability, and hooks tests.
// Run: node --test tests/test_glm_chart_startup.mjs
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";

const ROOT = path.resolve(import.meta.dirname, "..");
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), "utf8");

const appJs = read("site/app.js");
const appCss = read("site/app.css");
const polishCss = read("site/polish.css");
const mapStartJs = read("site/map-start.js");
const mapModesJs = read("site/map-modes.js");
const mapModesCss = read("site/map-modes.css");

function runCameraPrecedence({ search = "", hash = "", historyState = null, storage = {}, vw = 1440, vh = 900 } = {}) {
  const setup = appJs.slice(appJs.indexOf("  function returnCamera("), appJs.indexOf("  var themeBtn = null;"));
  const listeners = {};
  const location = { pathname: "/SalishTides/map.html", search, hash };
  const ls = {
    getItem: (k) => (Object.prototype.hasOwnProperty.call(storage, k) ? storage[k] : null),
    setItem: (k, v) => { storage[k] = String(v); },
  };
  const history = {
    state: historyState,
    replaceState(s) { history.state = structuredClone(s); },
  };
  class FakeMap {
    constructor(opts) { Object.assign(this, opts); }
    on(t, fn) { (listeners[t] = listeners[t] || []).push(fn); }
    getCenter() { return { wrap: () => ({ lng: this.center[0], lat: this.center[1] }) }; }
    getZoom() { return this.zoom; }
    getBearing() { return this.bearing; }
    getPitch() { return this.pitch; }
    jumpTo(o) { Object.assign(this, o); }
  }
  const ctx = {
    URLSearchParams, location, history, localStorage: ls, theme: "dark",
    innerWidth: vw, innerHeight: vh,
    buildBaseStyle: () => ({}),
    maplibregl: { Map: FakeMap, Marker: class { setLngLat() { return this; } addTo() {} } },
    addEventListener: () => {},
    document: { addEventListener: () => {}, createElement: () => ({ setAttribute() {} }) },
    fetchOnce: () => new Promise(() => {}),
  };
  ctx.window = ctx;
  vm.runInNewContext(setup, ctx);
  return {
    map: ctx.map,
    statewideOverview: ctx.statewideOverview,
    startView: ctx.startView,
    corePugetBounds: Array.from(ctx.CORE_PUGET_BOUNDS, (pt) => Array.from(pt)),
    storage,
    listeners,
  };
}

test("First visit fits core Puget Sound holes with zoom in [8.0, 9.5] and no WA blocking overview", () => {
  for (const [vw, vh] of [[390, 844], [1440, 900], [1920, 1080]]) {
    const res = runCameraPrecedence({ vw, vh });
    assert.equal(res.statewideOverview, false, `No blocking WA overview at ${vw}x${vh}`);
    assert.deepEqual(res.corePugetBounds, [[-122.98, 47.20], [-122.33, 48.64]]);
    assert.ok(res.map.zoom >= 8 && res.map.zoom <= 9.5, `Zoom ${res.map.zoom} at ${vw}x${vh} must be in [8, 9.5]`);
    assert.deepEqual(Array.from(res.map.center), [-122.46, 47.80]);
    assert.equal(res.map.zoom, vw < 900 ? 8.6 : 9.25);
    const [lon, lat] = res.map.center;
    assert.ok(lon >= -122.98 && lon <= -122.33, `Center lon ${lon} inside Puget Sound`);
    assert.ok(lat >= 47.20 && lat <= 48.64, `Center lat ${lat} inside Puget Sound`);
    assert.equal(res.map.fadeDuration, 0, "Immediate first paint with fadeDuration: 0");
  }
  assert.match(mapStartJs, /CORE_PUGET_BOUNDS\s*=\s*\[\[-122\.98,\s*47\.20\],\s*\[-122\.33,\s*48\.64\]\]/);
  assert.doesNotMatch(mapStartJs, /Washington overview · Pick a region"\s*:\s*"WDFW/);
});

test("Camera precedence: deep link > home water > last view (duration: 0) > core Puget Sound", () => {
  const hw = JSON.stringify({ lat: 47.61, lon: -122.39 });
  const lv = JSON.stringify({ lat: 48.15, lon: -122.62, zoom: 11.4, bearing: 10, pitch: 5 });

  // 1. Deep link #map= beats home water & last view
  const deep = runCameraPrecedence({ hash: "#map=12.5/47.81/-122.38", storage: { st_home_water: hw, st_last_view_v1: lv } });
  assert.equal(deep.map.zoom, 12.5);
  assert.deepEqual(Array.from(deep.map.center), [-122.38, 47.81]);

  // 2. Explicit history return beats deep link & storage
  const hist = runCameraPrecedence({
    hash: "#map=12.5/47.81/-122.38",
    historyState: { stMapCamera: { path: "/SalishTides/map.html", lon: -122.51, lat: 47.32, zoom: 13.1, bearing: 0, pitch: 0 } },
    storage: { st_home_water: hw, st_last_view_v1: lv },
  });
  assert.equal(hist.map.zoom, 13.1);
  assert.deepEqual(Array.from(hist.map.center), [-122.51, 47.32]);

  // 3. Saved home water beats last view, restored with duration: 0
  const home = runCameraPrecedence({ storage: { st_home_water: hw, st_last_view_v1: lv } });
  assert.equal(home.startView.duration, 0);
  assert.deepEqual(Array.from(home.map.center), [-122.39, 47.61]);
  assert.equal(home.startView.source, "home-water");

  // 4. Last view restores with duration: 0 when no home water or deep link
  const last = runCameraPrecedence({ storage: { st_last_view_v1: lv } });
  assert.equal(last.startView.duration, 0);
  assert.equal(last.map.zoom, 11.4);
  assert.equal(last.map.bearing, 10);
  assert.equal(last.map.pitch, 5);
  assert.deepEqual(Array.from(last.map.center), [-122.62, 48.15]);

  // 5. Explicit ?overview=wa still enters Washington overview
  const ov = runCameraPrecedence({ search: "?overview=wa" });
  assert.equal(ov.statewideOverview, true);
});

test("1-tap regions and freshwater jump control replaces blocking banner", () => {
  assert.ok(appJs.includes('id = "stRegionJump"') || appJs.includes('wrap.id = "stRegionJump"'));
  assert.ok(appJs.includes('data-rj="freshwater"'));
  assert.ok(appJs.includes('data-rj="wa"'));
  assert.ok(appJs.includes('data-rj="core"'));
  assert.ok(appJs.includes("data-rj-region="));
  assert.ok(polishCss.includes(".st-region-jump"));
  assert.ok(polishCss.includes(".st-region-btn"));
  assert.ok(polishCss.includes("min-height:44px"));
});

test("Unified 3-shape markers (brass hole ring, tide-teal station ring, grey shore dot) and zoom < 9 clustering", () => {
  // Fishing holes: brass ring 6px / 2.2px stroke; selected 8px brass fill + halo
  assert.match(appJs, /"circle-radius",\s*6/);
  assert.match(appJs, /"circle-stroke-width",\s*2\.2/);
  assert.match(appJs, /#C9A441/);
  assert.match(appJs, /#D9B44A/);
  assert.match(appJs, /id:\s*"st-hole-sel-halo"[\s\S]*?"circle-radius":\s*15/);
  assert.match(appJs, /id:\s*"st-hole-sel"[\s\S]*?"circle-radius":\s*8/);
  // Tide & current stations: hollow tide-teal ring
  assert.match(appCss, /\.mk\{[^}]*border:2\.5px solid var\(--st-tide,#1F7F78\)/);
  // Shore access: small muted grey dot
  assert.match(appJs, /"circle-radius":\s*4,\s*"circle-color":\s*shore/);
  // Clustering tighter below zoom 9
  assert.match(appJs, /var clRadius = z < 9 \? 64 : CL_PX;/);
  // Legend swatches match 3 shapes
  assert.ok(polishCss.includes(".lg-hole"));
  assert.ok(polishCss.includes(".lg-stn"));
  assert.ok(polishCss.includes(".lg-shore"));
});

test("6 plain-English layer groups wired with expandable Advanced layers and NOAA ENC off by default", () => {
  for (const key of ["depth", "currents", "hsLayer", "maLayer", "placeNames", "shoreAccess"]) {
    assert.match(appJs, new RegExp(`\\b${key}:\\s*1\\b`), `DEFAULT_ON includes ${key}`);
  }
  assert.doesNotMatch(appJs, /DEFAULT_ON\s*=\s*\{[^}]*\bchart:\s*1/);
  assert.doesNotMatch(appJs, /DEFAULT_ON\s*=\s*\{[^}]*\brasterBase:\s*1/);
  assert.ok(appJs.includes('if (id === "placeNames")'));
  assert.ok(appJs.includes('if (id === "shoreAccess")'));
  assert.ok(appJs.includes("PLACE_NAME_LAYERS"));
  assert.ok(appJs.includes('aliasMap = { map: "advanced", depth: "water", places: "access", water: "conditions" }'));
  assert.ok(mapModesJs.includes("shoreAccess:true") && mapModesJs.includes("placeNames:true"));
  assert.ok(polishCss.includes("details.ly-advanced"));
});

test("Reversible raster-first basemap option uses only CSP-allowed origins with attribution and offline fallback", () => {
  assert.ok(appJs.includes("window.SalishBasemap ="));
  assert.ok(appJs.includes('get("raster") === "1"'));
  assert.ok(appJs.includes('if (id === "rasterBase")'));
  assert.ok(appJs.includes("https://basemap.nationalmap.gov/arcgis/rest/services/USGSImageryOnly/MapServer/tile/{z}/{y}/{x}"));
  assert.ok(appJs.includes("https://gis.charttools.noaa.gov/arcgis/rest/services/MCS/NOAAChartDisplay/MapServer/exts/MaritimeChartService/MapServer/export"));
  assert.doesNotMatch(appJs, /server\.arcgisonline\.com|unpkg\.com|leaflet/i);
  assert.ok(appJs.includes("USGS The National Map"));
  assert.ok(appJs.includes("NOAA Office of Coast Survey"));
});

test("Drag/pan/zoom stability and cross-worker SalishDepth + SalishTimeScrubber hooks", () => {
  assert.ok(appJs.includes("var isDragging = false;"));
  assert.ok(appJs.includes("if (!isDragging) invalidateMovedAlerts();"));
  assert.ok(appJs.includes('window.SalishDepth.setTargetBand === "function"'));
  assert.ok(appJs.includes('window.SalishDepth.clearTargetBand === "function"'));
  assert.ok(appJs.includes('window.SalishDepth.getLegend === "function"'));
  assert.ok(appJs.includes('typeof window.SalishTimeScrubber.mount !== "function"'));
  assert.ok(appJs.includes('window.SalishTimeScrubber.mount(host);'));
  assert.ok(appJs.includes('addEventListener("salish:timechange"'));
  assert.match(appJs, /if \(typeof setSelectedHole === "function" && typeof selectedHoleId !== "undefined" && selectedHoleId\) setSelectedHole\(null, null\);/);
});

test("Phone sheet peek 112px / half 56vh (>=60% map at rest), desktop 392px panel, and CSS invariant kept", () => {
  assert.match(appCss, /--peek:112px;--sheet-half:56vh;/);
  assert.match(appCss, /--drawer-w:392px;--layers-w:392px;--card-w:392px;/);
  assert.match(appJs, /Math\.min\(112,\s*Math\.max\(88,\s*maxPeekFor60\)\)/);
  assert.match(appJs, /Math\.round\(H \* 0\.56\)/);
  assert.match(mapModesCss, /max-width:2160px;overflow-x:clip/);
});

test("Headless benchmark harness exists and exposes all 6 required metrics", () => {
  const bench = read("scripts/bench_chart_motion.mjs");
  for (const k of [
    "firstUsefulRenderMs",
    "firstInteractionMs",
    "panFrameStats",
    "zoomFrameStats",
    "markerSelectionMs",
    "selectionPreservedAfterPan",
  ]) {
    assert.ok(bench.includes(k), `bench_chart_motion.mjs includes ${k}`);
  }
});
