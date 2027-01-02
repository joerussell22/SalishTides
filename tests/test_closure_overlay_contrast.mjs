import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";

const ROOT = path.resolve(import.meta.dirname, "..");
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), "utf8");

function rgb(hex) {
  const h = hex.replace("#", "");
  return [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16));
}
function lum(c) {
  const [r, g, b] = c.map((v) => {
    const s = v / 255;
    return s <= 0.04045 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
function contrast(a, b) {
  const l1 = lum(rgb(a)), l2 = lum(rgb(b));
  return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
}
function assertApproxArray(actual, expected, label, eps = 1e-9) {
  assert.equal(actual.length, expected.length, `${label}: length mismatch`);
  for (let i = 0; i < expected.length; i++) {
    assert.ok(Math.abs(actual[i] - expected[i]) <= eps, `${label}[${i}]: expected ${expected[i]}, got ${actual[i]}`);
  }
}

// Evaluate MapLibre filter expressions used by overlays.js against feature properties.
function evalFilter(expr, props) {
  if (!Array.isArray(expr)) return !!expr;
  const [op, ...args] = expr;
  if (op === "get") return props[args[0]];
  if (op === "==") return evalFilter(args[0], props) === args[1];
  if (op === "!=") return evalFilter(args[0], props) !== args[1];
  if (op === "!") return !evalFilter(args[0], props);
  if (op === "all") return args.every((a) => evalFilter(a, props));
  if (op === "any") return args.some((a) => evalFilter(a, props));
  throw new Error("Unsupported filter op: " + op);
}

function createMockMap(initialLayerIds = ["background", "water", "landuse_residential", "st-shoreline", "waterway-casing", "waterway", "boundary_3"]) {
  const layers = initialLayerIds.map((id) => ({ id, type: "line", paint: {}, layout: {} }));
  const sources = new Map();
  const images = new Map();
  const events = new Map();

  function emit(name, payload) {
    for (const fn of events.get(name) || []) fn(payload);
  }
  function findIndex(id) {
    return layers.findIndex((l) => l.id === id);
  }
  const map = {
    getStyle: () => ({ layers: layers.slice() }),
    getSource: (id) => sources.get(id) || null,
    addSource(id, spec) {
      sources.set(id, { ...spec, setData(d) { this.data = d; } });
    },
    getLayer: (id) => layers.find((l) => l.id === id) || null,
    addLayer(spec, beforeId) {
      const layer = { ...spec, paint: { ...(spec.paint || {}) }, layout: { ...(spec.layout || {}) } };
      const idx = beforeId ? findIndex(beforeId) : -1;
      if (idx >= 0) layers.splice(idx, 0, layer);
      else layers.push(layer);
      emit("styledata", {});
    },
    moveLayer(id, beforeId) {
      const from = findIndex(id);
      if (from < 0) return;
      const [layer] = layers.splice(from, 1);
      if (beforeId) {
        const to = findIndex(beforeId);
        if (to >= 0) layers.splice(to, 0, layer);
        else layers.push(layer);
      } else {
        layers.push(layer);
      }
      emit("styledata", {});
    },
    setPaintProperty(id, k, v) {
      const l = map.getLayer(id);
      if (l) l.paint[k] = v;
    },
    setLayoutProperty(id, k, v) {
      const l = map.getLayer(id);
      if (l) l.layout[k] = v;
    },
    getLayoutProperty(id, k) {
      const l = map.getLayer(id);
      return l && l.layout ? l.layout[k] : undefined;
    },
    hasImage: (id) => images.has(id),
    addImage(id, data, opts) {
      images.set(id, { data, opts });
    },
    on(name, layerOrFn) {
      if (typeof layerOrFn === "function") {
        if (!events.has(name)) events.set(name, []);
        events.get(name).push(layerOrFn);
      }
    },
    getCanvas: () => ({ style: {} }),
    _layers: layers,
    _images: images,
    _sources: sources,
    indexOf: findIndex,
  };
  return map;
}

function bootOverlaysAndDepth({ theme = "dark", online = true, nowMs = Date.parse("2026-07-01T12:00:00Z"), shellData, marineData, marineLinesData } = {}) {
  let currentNow = nowMs;
  const map = createMockMap();
  const winListeners = new Map();
  const docListeners = new Map();
  const timers = [];
  let nextTimerId = 1;

  const cardScroll = { innerHTML: "", scrollTop: 0, querySelectorAll: () => [] };
  const cardEl = {
    hidden: true,
    scrollTop: 0,
    _zoneAttr: null,
    querySelector(sel) {
      if (sel === "[data-sh-zone]") return this._zoneAttr != null ? { getAttribute: () => String(this._zoneAttr) } : null;
      if (sel === ".card-scroll") return cardScroll;
      return null;
    },
    querySelectorAll: () => [],
  };
  const checkboxes = {
    maLayer: { id: "maLayer", checked: false, disabled: false, parentNode: {}, addEventListener() {} },
    shLayer: { id: "shLayer", checked: false, disabled: false, parentNode: {}, addEventListener() {} },
    card: cardEl,
  };
  const makeCanvasCtx = () => {
    const fills = [];
    return {
      beginPath() {},
      arc() {},
      closePath() {},
      fill() { fills.push(this.fillStyle); },
      fillText(text) { this._text = text; this._textColor = this.fillStyle; },
      getImageData() { return { text: this._text, bg: fills[0], fg: this._textColor }; },
    };
  };
  const document = {
    visibilityState: "visible",
    documentElement: { dataset: { theme } },
    head: { appendChild() {} },
    body: { appendChild() {} },
    createElement(tag) {
      if (tag === "canvas") return { width: 0, height: 0, getContext: () => makeCanvasCtx() };
      return { id: "", className: "", innerHTML: "", style: {}, textContent: "", addEventListener() {}, appendChild() {}, querySelector() { return null; } };
    },
    getElementById(id) { return checkboxes[id] || null; },
    querySelector() { return null; },
    addEventListener(name, fn) {
      if (!docListeners.has(name)) docListeners.set(name, []);
      docListeners.get(name).push(fn);
    },
    dispatchEvent(name) {
      for (const fn of docListeners.get(name) || []) fn();
    },
  };
  const fetchMap = {
    "./data/shellfish_zones.geojson": shellData || {
      type: "FeatureCollection",
      status: "ok",
      generated_utc: new Date(currentNow - 3600000).toISOString(),
      features: [
        { type: "Feature", properties: { name: "Closed Bay", biotoxin_closure: true }, geometry: { type: "Polygon", coordinates: [] } },
        { type: "Feature", properties: { name: "Open Cove", biotoxin_closure: false }, geometry: { type: "Polygon", coordinates: [] } },
        { type: "Feature", properties: { name: "Unverified Spit", biotoxin_closure: null }, geometry: { type: "Polygon", coordinates: [] } },
      ],
    },
    "./data/shellfish.json": { status: "ok", generated_utc: shellData ? shellData.generated_utc : new Date(currentNow - 3600000).toISOString() },
    "./data/marine_areas.geojson": marineData || {
      type: "FeatureCollection",
      features: [{ type: "Feature", properties: { area: "10", name: "Seattle/Bremerton" }, geometry: { type: "Polygon", coordinates: [] } }],
    },
    "./data/marine_area_lines.geojson": marineLinesData || {
      type: "FeatureCollection",
      features: [{ type: "Feature", properties: { area: "10" }, geometry: { type: "LineString", coordinates: [[-122.4, 47.6], [-122.5, 47.7]] } }],
    },
  };
  const window = {
    SalishMap: map,
    SalishReady: true,
    __pmtilesProtocol: {},
    SalishFetch: { afterFirstPaint: () => {} },
    fetchOnce: (u) => {
      const v = fetchMap[u];
      return v == null ? Promise.reject(new Error("missing " + u)) : Promise.resolve(structuredClone(v));
    },
    SalishSyncWaterMask() {
      for (const id of ["contours-minor-case", "contours-minor", "contours-case", "contours"]) {
        if (map.getLayer(id)) map.moveLayer(id, "landuse_residential");
      }
    },
    addEventListener(name, fn) {
      if (!winListeners.has(name)) winListeners.set(name, []);
      winListeners.get(name).push(fn);
    },
    dispatchWindow(name, detail) {
      for (const fn of winListeners.get(name) || []) fn(detail ? { detail } : {});
    },
    dispatchTheme(nextTheme) {
      document.documentElement.dataset.theme = nextTheme;
      window.dispatchWindow("salish:theme", { theme: nextTheme });
    },
    requestIdleCallback: (cb) => cb(),
  };
  const navigator = { onLine: online };
  const MockDate = class extends Date {
    constructor(...args) {
      if (args.length === 0) super(currentNow);
      else super(...args);
    }
    static now() { return currentNow; }
    static parse(s) { return Date.parse(s); }
  };
  const ctx = {
    window,
    document,
    navigator,
    setTimeout(fn, delay) {
      const id = nextTimerId++;
      timers.push({ id, fn, delay, cleared: false });
      return id;
    },
    clearTimeout(id) {
      const t = timers.find((x) => x.id === id);
      if (t) t.cleared = true;
    },
    Date: MockDate,
    Math,
    Promise,
    Uint8Array,
    Number,
    Array,
    Object,
    String,
    Error,
    isFinite,
    isNaN,
    parseInt,
    console,
  };
  vm.runInNewContext(read("site/overlays.js"), ctx);
  vm.runInNewContext(read("site/depth.js"), ctx);
  window.SalishDepth.add(map);
  return {
    map,
    window,
    document,
    navigator,
    cardEl,
    cardScroll,
    timers,
    setNow(ms) { currentNow = ms; },
  };
}

test("AO-038.12 R2-T1: CLOSED overlay replaces #F472B6 with opaque two-tone 4.5px/2.25px, MapLibre-scaled [6,3,1.5,3]px dash, 45deg hatch .18, CLOSED pill z>=10.5", async () => {
  const overlaysSrc = read("site/overlays.js");
  assert.doesNotMatch(overlaysSrc, /#F472B6/i, "legacy #F472B6 must not appear in site/overlays.js");
  assert.doesNotMatch(read("site/tokens.css"), /#F472B6/i, "legacy #F472B6 must not appear in site/tokens.css");

  const { map, window } = bootOverlaysAndDepth({ theme: "light" });
  window.SalishOverlays.setShellfish(true);
  await new Promise((r) => setImmediate(r));

  const casing = map.getLayer("sh-casing");
  const edge = map.getLayer("sh-edge");
  const fill = map.getLayer("sh-fill");
  const label = map.getLayer("sh-label");
  assert.ok(casing && edge && fill && label, "all CLOSED layers mounted");

  assert.equal(casing.paint["line-width"], 4.5);
  assert.equal(casing.paint["line-opacity"], 1);
  assert.equal(edge.paint["line-width"], 2.25);
  assert.equal(edge.paint["line-opacity"], 1);
  const rawDash = structuredClone(edge.paint["line-dasharray"]);
  assertApproxArray(rawDash, [6 / 2.25, 3 / 2.25, 1.5 / 2.25, 3 / 2.25], "CLOSED raw line-dasharray (width multiples)");
  assertApproxArray(rawDash.map((d) => d * edge.paint["line-width"]), [6, 3, 1.5, 3], "CLOSED rendered CSS px dash");
  assert.equal(fill.paint["fill-opacity"], 0.18);
  assert.equal(label.minzoom, 10.5);

  for (const [theme, expectedCasing, expectedEdge, rgbInk] of [
    ["light", "#FFFBEB", "#881337", [136, 19, 55]],
    ["dark", "#070D14", "#FDA4AF", [253, 164, 175]],
  ]) {
    window.dispatchTheme(theme);
    assert.equal(casing.paint["line-color"], expectedCasing);
    assert.equal(edge.paint["line-color"], expectedEdge);
    const pill = map._images.get(label.layout["icon-image"]).data;
    assert.equal(pill.text, "CLOSED");
    assert.equal(pill.bg, expectedCasing);
    assert.equal(pill.fg, expectedEdge);
    const hatch = map._images.get(fill.paint["fill-pattern"]).data;
    assert.equal(hatch.width, 8);
    assert.equal(hatch.height, 8);
    for (let y = 0; y < 8; y++) {
      for (let x = 0; x < 8; x++) {
        const off = (y * 8 + x) * 4;
        assert.deepEqual([...hatch.data.slice(off, off + 4)], (x + y) % 8 < 2 ? [...rgbInk, 255] : [0, 0, 0, 0]);
      }
    }
  }
});

test("AO-038.12 R2-T1: UNKNOWN/UNVERIFIED renders MapLibre-scaled [2,3]px dash, Light #FFFBEB separator + #1A2B2A/#D97706, Dark #070D14/#FBBF24, NO hatch, ? Unverified pill, NEVER open", async () => {
  const { map, window } = bootOverlaysAndDepth({ theme: "light" });
  window.SalishOverlays.setShellfish(true);
  await new Promise((r) => setImmediate(r));

  const unkHalo = map.getLayer("sh-unknown-halo");
  const unkCase = map.getLayer("sh-unknown-casing");
  const unkEdge = map.getLayer("sh-unknown-edge");
  const unkLabel = map.getLayer("sh-unknown-label");
  const openCase = map.getLayer("sh-neutral-case");
  const openEdge = map.getLayer("sh-neutral");
  const fill = map.getLayer("sh-fill");

  assert.ok(unkHalo && unkCase && unkEdge && unkLabel, "all UNKNOWN/UNVERIFIED layers mounted");
  assert.ok(map.indexOf("sh-unknown-halo") < map.indexOf("sh-unknown-casing"), "halo sits behind casing");
  assert.ok(map.indexOf("sh-unknown-casing") < map.indexOf("sh-unknown-edge"), "casing sits behind dash edge");
  assert.equal(unkHalo.paint["line-width"], 6.5);
  assert.equal(unkCase.paint["line-width"], 4.5);
  assert.equal(unkCase.paint["line-opacity"], 1);
  assert.equal(unkEdge.paint["line-width"], 2.25);
  assert.equal(unkEdge.paint["line-opacity"], 1);
  const rawDash = structuredClone(unkEdge.paint["line-dasharray"]);
  assertApproxArray(rawDash, [2 / 2.25, 3 / 2.25], "UNKNOWN raw line-dasharray (width multiples)");
  assertApproxArray(rawDash.map((d) => d * unkEdge.paint["line-width"]), [2, 3], "UNKNOWN rendered CSS px dash");
  assert.equal(unkLabel.minzoom, 10.5);

  for (const [theme, expectedHaloOpacity, expectedCasing, expectedEdge] of [
    ["light", 1, "#1A2B2A", "#D97706"],
    ["dark", 0, "#070D14", "#FBBF24"],
  ]) {
    window.dispatchTheme(theme);
    assert.equal(unkHalo.paint["line-color"], "#FFFBEB");
    assert.equal(unkHalo.paint["line-opacity"], expectedHaloOpacity);
    assert.equal(unkCase.paint["line-color"], expectedCasing);
    assert.equal(unkEdge.paint["line-color"], expectedEdge);
    const pill = map._images.get(unkLabel.layout["icon-image"]).data;
    assert.equal(pill.text, "? Unverified");
    assert.equal(pill.bg, expectedCasing);
    assert.equal(pill.fg, expectedEdge);
  }

  for (const state of ["unknown", "unverified", "", null, undefined]) {
    const props = { _state: state };
    assert.equal(evalFilter(unkHalo.filter, props), true, `state=${state} matches sh-unknown-halo`);
    assert.equal(evalFilter(unkCase.filter, props), true, `state=${state} matches sh-unknown-casing`);
    assert.equal(evalFilter(unkEdge.filter, props), true, `state=${state} matches sh-unknown-edge`);
    assert.equal(evalFilter(unkLabel.filter, props), true, `state=${state} matches sh-unknown-label`);
    assert.equal(evalFilter(openCase.filter, props), false, `state=${state} must NEVER match open casing`);
    assert.equal(evalFilter(openEdge.filter, props), false, `state=${state} must NEVER match open edge`);
    assert.equal(evalFilter(fill.filter, props), false, `state=${state} must NEVER get diagonal hatch`);
  }
  assert.equal(evalFilter(openEdge.filter, { _state: "open" }), true);
  assert.equal(evalFilter(unkEdge.filter, { _state: "open" }), false);
  assert.equal(evalFilter(unkEdge.filter, { _state: "closed" }), false);
});

test("AO-038.12 R2-T1: Dual-theme >=3:1 contrast across ALL 4 backdrops (water, land, river ink, cyan) with ZERO skipped comparisons", () => {
  const surfaces = {
    light: { water: "#91B8BF", land: "#D5D6B9", river: "#285964", cyan: "#67E8F9" },
    dark: { water: "#0D2833", land: "#1E362F", river: "#38BDF8", cyan: "#22D3EE" },
  };
  const specs = {
    light: {
      closed: { inks: ["#FFFBEB", "#881337"], internal: ["#FFFBEB", "#881337"] },
      unknown: { inks: ["#FFFBEB", "#1A2B2A", "#D97706"], internal: ["#1A2B2A", "#D97706"] },
      ma: { inks: ["#1A2B2A", "#67E8F9"], internal: ["#1A2B2A", "#67E8F9"] },
    },
    dark: {
      closed: { inks: ["#070D14", "#FDA4AF"], internal: ["#070D14", "#FDA4AF"] },
      unknown: { inks: ["#070D14", "#FBBF24"], internal: ["#070D14", "#FBBF24"] },
      ma: { inks: ["#020617", "#22D3EE"], internal: ["#020617", "#22D3EE"] },
    },
  };

  for (const theme of ["light", "dark"]) {
    for (const [layerName, spec] of Object.entries(specs[theme])) {
      const internal = contrast(spec.internal[0], spec.internal[1]);
      assert.ok(internal >= 4.5, `${theme} ${layerName} internal contrast ${internal.toFixed(2)}:1 >= 4.5:1`);
      // Every single backdrop (water, land, river ink, cyan) must clear >= 3:1 without exceptions.
      for (const [bgName, bgHex] of Object.entries(surfaces[theme])) {
        const best = Math.max(...spec.inks.map((ink) => contrast(ink, bgHex)));
        assert.ok(best >= 3.0, `${theme} ${layerName} vs ${bgName} (${bgHex}) = ${best.toFixed(2)}:1 >= 3:1`);
      }
    }
  }
  // Light UNKNOWN outer separator #FFFBEB vs casing #1A2B2A must also clear >= 4.5:1.
  assert.ok(contrast("#FFFBEB", "#1A2B2A") >= 4.5, "Light UNKNOWN #FFFBEB separator vs #1A2B2A casing = 14.20:1");

  // Contours Dark #97BFCA / Light #102F31, MA dash [6,4], rivers above land, Light missing current ? >= 4.5:1.
  const depthSrc = read("site/depth.js");
  const overlaysSrc = read("site/overlays.js");
  const appSrc = read("site/app.js");
  const appCss = read("site/app.css");
  const tokensCss = read("site/tokens.css");

  assert.match(depthSrc, /return light \? \["step", \["get", "depth_ft"\], "#102F31", 200, "#FEFCF0"\] : "#97BFCA"/);
  assert.doesNotMatch(depthSrc, /line-dasharray/, "target depth contours remain solid");
  assert.ok(contrast("#102F31", "#91B8BF") >= 3.0, "Light contour #102F31 on #91B8BF >= 3:1");
  assert.ok(contrast("#97BFCA", "#0D2833") >= 3.0, "Dark contour #97BFCA on #0D2833 >= 3:1");
  assert.match(overlaysSrc, /"line-dasharray":\s*\[6,\s*4\]/, "Marine Areas [6,4] dash unchanged");
  assert.match(appSrc, /\["st-shoreline", "waterway-casing", "waterway"\][\s\S]*?moveLayer\(id, riverBefore\)/, "rivers above land");
  assert.match(appCss, /html\[data-theme\] body \.mk\.none\{background:var\(--st-board-elevated\);color:var\(--st-marker-ink\);border-color:var\(--st-marker-ink\);border-style:dashed;opacity:1\}/);
  assert.match(tokensCss, /--page:\s*#F8F3E6/);
  assert.match(tokensCss, /--ink:\s*#142822/);
  assert.match(tokensCss, /--st-board-elevated:\s*var\(--page\)/);
  assert.match(tokensCss, /--st-ink-on-parchment:\s*var\(--ink\)/);
  assert.ok(contrast("#142822", "#F8F3E6") >= 4.5, "Light missing current ? ink on Paper badge >= 4.5:1");
  assert.ok(contrast("#F8F3E6", "#255755") >= 4.5, "Light missing current ? badge on deep water >= 4.5:1");
});

test("AO-038.12 R2-T1: Repeated Clam/MA/Depth/theme toggles preserve closure > MA > depth hierarchy across every cycle", async () => {
  const SH_CHECK = ["sh-fill", "sh-unknown-halo", "sh-unknown-casing", "sh-unknown-edge", "sh-casing", "sh-edge", "sh-unknown-label", "sh-label"];
  const MA_CHECK = ["ma-hit", "ma-line-casing", "ma-line"];
  const DEPTH_CHECK = ["contours-minor-case", "contours-minor", "contours-case", "contours", "contours-label"];

  function assertHierarchy(map, step) {
    const minSh = Math.min(...SH_CHECK.map((id) => map.indexOf(id)));
    const maxMa = Math.max(...MA_CHECK.map((id) => map.indexOf(id)));
    const minMa = Math.min(...MA_CHECK.map((id) => map.indexOf(id)));
    const maxDepth = Math.max(...DEPTH_CHECK.map((id) => map.indexOf(id)));
    assert.ok(minSh >= 0 && maxMa >= 0 && maxDepth >= 0, `${step}: all layers present`);
    assert.ok(minSh > maxMa, `${step}: sh (${minSh}) > ma (${maxMa})`);
    assert.ok(minSh > maxDepth, `${step}: sh (${minSh}) > depth (${maxDepth})`);
    assert.ok(minMa > maxDepth, `${step}: ma (${minMa}) > depth (${maxDepth})`);
  }

  // Scenario 1: Clam mode boot (sh -> ma -> depth) + 3 repeated full toggle & theme cycles
  {
    const { map, window } = bootOverlaysAndDepth({ theme: "dark" });
    window.SalishOverlays.setShellfish(true);
    await new Promise((r) => setImmediate(r));
    window.SalishOverlays.setMarine(true);
    await new Promise((r) => setImmediate(r));
    window.SalishDepth.setDepth(true);
    assertHierarchy(map, "Clam initial (sh -> ma -> depth)");

    for (let cycle = 1; cycle <= 3; cycle++) {
      window.SalishOverlays.setShellfish(false);
      window.SalishOverlays.setMarine(false);
      window.SalishDepth.setDepth(false);
      window.dispatchTheme(cycle % 2 === 1 ? "light" : "dark");
      window.SalishDepth.setDepth(true);
      window.SalishOverlays.setMarine(true);
      await new Promise((r) => setImmediate(r));
      window.SalishOverlays.setShellfish(true);
      await new Promise((r) => setImmediate(r));
      assertHierarchy(map, `Repeated cycle ${cycle} (depth -> ma -> sh)`);

      window.SalishOverlays.setMarine(false);
      window.SalishDepth.setDepth(false);
      window.SalishOverlays.setShellfish(false);
      window.SalishOverlays.setShellfish(true);
      await new Promise((r) => setImmediate(r));
      window.SalishDepth.setDepth(true);
      window.SalishOverlays.setMarine(true);
      await new Promise((r) => setImmediate(r));
      window.dispatchTheme(cycle % 2 === 1 ? "dark" : "light");
      assertHierarchy(map, `Repeated cycle ${cycle} (sh -> depth -> ma + theme)`);
    }
  }

  // Scenario 2: Default / All mode (depth -> ma -> sh)
  {
    const { map, window } = bootOverlaysAndDepth({ theme: "light" });
    window.SalishDepth.setDepth(true);
    window.SalishOverlays.setMarine(true);
    await new Promise((r) => setImmediate(r));
    window.SalishOverlays.setShellfish(true);
    await new Promise((r) => setImmediate(r));
    assertHierarchy(map, "All mode (depth -> ma -> sh)");
  }
});

test("AO-038.12 R2-T1: 24h shellfish staleness boundary, clock skew, offline, expiration timer, and visibilitychange resume fail closed to UNKNOWN", async () => {
  const BASE = Date.parse("2026-07-01T12:00:00Z");
  const HOUR = 3600000;
  const makeFeed = (genMs, extra = {}) => ({
    type: "FeatureCollection",
    status: "ok",
    generated_utc: new Date(genMs).toISOString(),
    features: [
      { type: "Feature", properties: { name: "Closed Bay", biotoxin_closure: true }, geometry: { type: "Polygon", coordinates: [] } },
      { type: "Feature", properties: { name: "Open Cove", biotoxin_closure: false }, geometry: { type: "Polygon", coordinates: [] } },
    ],
    ...extra,
  });

  // 1) 23h 59m 59s old -> fresh; 24h 00m 01s old -> stale (fail closed)
  {
    const env = bootOverlaysAndDepth({ theme: "light", nowMs: BASE, shellData: makeFeed(BASE - (24 * HOUR - 1000)) });
    env.window.SalishOverlays.setShellfish(true);
    await new Promise((r) => setImmediate(r));
    const feats = env.map.getSource("shellfish").data.features;
    assert.equal(feats[0].properties._state, "closed", "23h59m59s closed remains closed");
    assert.equal(feats[1].properties._state, "open", "23h59m59s open remains open");

    // Simulate open shellfish card for the previously-open zone, then background & resume past 24h!
    env.cardEl.hidden = false;
    env.cardEl._zoneAttr = 1;
    env.document.visibilityState = "hidden";
    env.setNow(BASE + 2000); // now 24h 00m 01s old
    env.document.visibilityState = "visible";
    env.document.dispatchEvent("visibilitychange");

    assert.equal(feats[0].properties._state, "unknown", "after 24h resume: closed fails closed to unknown");
    assert.equal(feats[1].properties._state, "unknown", "after 24h resume: open fails closed to unknown (NEVER open)");
    assert.equal(evalFilter(env.map.getLayer("sh-neutral").filter, feats[1].properties), false, "open layer no longer matches");
    assert.equal(evalFilter(env.map.getLayer("sh-unknown-edge").filter, feats[1].properties), true, "unknown layer matches after resume");
    assert.equal(evalFilter(env.map.getLayer("sh-fill").filter, feats[0].properties), false, "hatch removed after 24h expiry");
    assert.match(env.cardScroll.innerHTML, /Status unknown \u00b7 Check WA DOH today/, "open shellfish sheet rebuilt in place on resume");
  }

  // 2) Expiration timer fires past 24h without any tap or visibilitychange
  {
    const env = bootOverlaysAndDepth({ theme: "dark", nowMs: BASE, shellData: makeFeed(BASE - (24 * HOUR - 5000)) });
    env.window.SalishOverlays.setShellfish(true);
    await new Promise((r) => setImmediate(r));
    const feats = env.map.getSource("shellfish").data.features;
    assert.equal(feats[1].properties._state, "open", "fresh before timer fires");
    const activeTimer = env.timers.find((t) => !t.cleared);
    assert.ok(activeTimer, "24h expiration timer scheduled");
    env.setNow(BASE + 5000);
    activeTimer.fn();
    assert.equal(feats[0].properties._state, "unknown", "timer expiry fails closed");
    assert.equal(feats[1].properties._state, "unknown", "timer expiry never leaves open");
  }

  // A page restored from the back-forward cache can resume before timers fire.
  {
    const env = bootOverlaysAndDepth({ theme: "light", nowMs: BASE, shellData: makeFeed(BASE - (24 * HOUR - 1)) });
    env.window.SalishOverlays.setShellfish(true);
    await new Promise((r) => setImmediate(r));
    const feats = env.map.getSource("shellfish").data.features;
    assert.equal(feats[1].properties._state, "open");
    env.setNow(BASE + 1);
    env.window.dispatchWindow("pageshow");
    assert.equal(feats[1].properties._state, "unknown", "restore expires exactly at 24h");
  }

  // 3) Future clock skew (> 1h ahead) and offline both fail closed to unknown
  {
    const skewEnv = bootOverlaysAndDepth({ theme: "light", nowMs: BASE, shellData: makeFeed(BASE + 2 * HOUR) });
    skewEnv.window.SalishOverlays.setShellfish(true);
    await new Promise((r) => setImmediate(r));
    for (const f of skewEnv.map.getSource("shellfish").data.features) {
      assert.equal(f.properties._state, "unknown", "future >1h skew fails closed");
    }

    const offEnv = bootOverlaysAndDepth({ theme: "light", online: false, nowMs: BASE, shellData: makeFeed(BASE - 1000) });
    offEnv.window.SalishOverlays.setShellfish(true);
    await new Promise((r) => setImmediate(r));
    for (const f of offEnv.map.getSource("shellfish").data.features) {
      assert.equal(f.properties._state, "unknown", "offline fails closed");
    }
  }
});
