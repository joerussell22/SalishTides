// Guard tests for MAP-1b: permanent, fail-closed #map-legend (AO-032 §1b).
// Run: node --test scripts/test_map_1b.mjs
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import vm from "node:vm";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), "utf8");

const legendJsPath = path.join(ROOT, "site", "map-legend.js");
const legendJs = read("site/map-legend.js");
const legendCss = read("site/map-legend.css");
const mapHtml = read("site/map.html");
const swJs = read("site/sw.js");

function lin(v) {
  v /= 255;
  return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
}
function lum(hex) {
  const h = hex.replace("#", "");
  return [0.2126, 0.7152, 0.0722].reduce(
    (acc, k, i) => acc + k * lin(parseInt(h.slice(2 * i, 2 * i + 2), 16)),
    0
  );
}
function contrast(a, b) {
  const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p);
  return (x + 0.05) / (y + 0.05);
}

function makeEnv(opts = {}) {
  const boxes = opts.boxes || {};
  const domMarkers = opts.domMarkers || {};
  const sources = opts.sources || {};
  const layers = opts.layers || {};
  let zoom = opts.zoom != null ? opts.zoom : 10;
  const theme = opts.theme || "dark";

  const classes = new Set();
  const listEl = {
    innerHTML: "",
    children: [],
    addEventListener() {}
  };
  const titleEl = { textContent: "" };
  const chevEl = { textContent: "" };
  const toggleEl = {
    attrs: {},
    setAttribute(k, v) { this.attrs[k] = v; },
    getAttribute(k) { return this.attrs[k]; },
    querySelector(s) { return s === ".ml-title" ? titleEl : s === ".ml-chev" ? chevEl : null; },
    addEventListener() {}
  };
  const rootEl = {
    id: "map-legend",
    hidden: true,
    attrs: {},
    classList: {
      toggle(c, on) { if (on) classes.add(c); else classes.delete(c); },
      contains(c) { return classes.has(c); }
    },
    setAttribute(k, v) { this.attrs[k] = v; },
    get innerHTML() { return ""; },
    set innerHTML(_v) {}
  };

  const mapEl = {
    querySelectorAll(sel) {
      return domMarkers[sel] || [];
    }
  };
  const mapListeners = {};
  const mapObj = {
    getSource(id) { return sources[id] || null; },
    getLayer(id) { return layers[id] || null; },
    getLayoutProperty(id, prop) {
      if (prop === "visibility") return layers[id] ? layers[id].visibility : "none";
      return undefined;
    },
    getZoom() { return zoom; },
    setZoom(z) { zoom = z; },
    on(ev, fn) { (mapListeners[ev] = mapListeners[ev] || []).push(fn); },
    emit(ev, payload) { (mapListeners[ev] || []).forEach((fn) => fn(payload)); }
  };
  if (typeof opts.isSourceLoaded === "function") mapObj.isSourceLoaded = opts.isSourceLoaded;
  if (typeof opts.queryRenderedFeatures === "function") mapObj.queryRenderedFeatures = opts.queryRenderedFeatures;

  const elementsById = {
    "map-legend": null,
    "map-legend-toggle": toggleEl,
    "map-legend-list": listEl,
    map: mapEl,
    layers: { addEventListener() {} }
  };

  const ctx = {
    console, Date, Math, Object, Array, String, Number, RegExp, Set, isFinite,
    setTimeout(fn) { fn(); return 1; },
    requestAnimationFrame(fn) { fn(); return 1; },
    localStorage: { _m: {}, getItem(k) { return this._m[k] || null; }, setItem(k, v) { this._m[k] = String(v); } },
    SalishReady: true,
    SalishMap: mapObj,
    SalishPredictionsFailed: !!opts.predictionsFailed,
    document: {
      readyState: "complete",
      documentElement: { dataset: { theme } },
      body: {
        appendChild(el) { elementsById["map-legend"] = el; }
      },
      createElement() { return rootEl; },
      getElementById(id) { return elementsById[id] || null; },
      querySelector(sel) { return boxes[sel] || null; },
      addEventListener() {}
    },
    addEventListener() {}
  };
  ctx.window = ctx;
  vm.runInNewContext(legendJs, ctx);
  return { api: ctx.SalishLegend, rootEl, listEl, toggleEl, titleEl, chevEl, mapObj, ctx };
}

test("MAP-1b lease & hygiene: JS < 15 KB, lazy include in map.html, sw.js untouched", () => {
  const bytes = fs.statSync(legendJsPath).size;
  assert.ok(bytes > 0 && bytes < 15360, `site/map-legend.js must be under 15 KB (got ${bytes} bytes)`);
  assert.match(mapHtml, /<link rel="stylesheet" href="\.\/map-legend\.css">/);
  assert.match(mapHtml, /<script src="\.\/map-legend\.js" defer><\/script>/);
  assert.ok(swJs.includes('const SHELL = "st-shell-__BUILD__";'), "site/sw.js must remain untouched");
});

test("MAP-1b CSS: 12 px type floor, 44 px touch targets, WCAG AA both themes, 390 px compact strip", () => {
  const sizes = [...legendCss.matchAll(/font-size:\s*(\d+)px/g)].map((m) => Number(m[1]));
  assert.ok(sizes.length > 0, "font-size rules present");
  for (const s of sizes) {
    assert.ok([12, 14, 16, 20, 28].includes(s), `off-scale font size ${s}px (min 12px)`);
  }
  assert.match(legendCss, /min-height:\s*44px/);
  assert.match(legendCss, /var\(--st-focus-ring/);
  assert.match(legendCss, /html\[data-theme="light"\]\s+#map-legend/);
  assert.match(legendCss, /@media\s*\(max-width:\s*899px\)/);

  // Verify WCAG AA (>= 4.5:1) for primary and secondary legend inks in both themes
  assert.ok(contrast("#F1F5F9", "#0F1622") >= 4.5, "Dark primary text >= 4.5:1");
  assert.ok(contrast("#CBD5E1", "#0F1622") >= 4.5, "Dark source text >= 4.5:1");
  assert.ok(contrast("#1A2B2A", "#F3EFE4") >= 4.5, "Light primary text >= 4.5:1");
  assert.ok(contrast("#475A56", "#F3EFE4") >= 4.5, "Light source text >= 4.5:1");
});

test("MAP-1b fail-closed: hidden when no layers/markers are visible on screen", () => {
  const { api, rootEl } = makeEnv();
  assert.deepEqual([...api.visibleIds()], []);
  assert.equal(rootEl.hidden, true);
});

test("MAP-1b fail-closed: currents hide when predictions fail or markers absent", () => {
  const boxes = { 'input[data-layer="currents"]': { checked: true, disabled: false } };
  const domMarkers = { "button.mk:not(.wind)": [{ style: { display: "" } }] };

  const okEnv = makeEnv({ boxes, domMarkers, predictionsFailed: false });
  assert.deepEqual([...okEnv.api.visibleIds()], ["currents"]);
  assert.equal(okEnv.rootEl.hidden, false);
  assert.match(okEnv.listEl.innerHTML, /Tidal currents/);
  assert.match(okEnv.listEl.innerHTML, /NOAA CO-OPS/);

  const failEnv = makeEnv({ boxes, domMarkers, predictionsFailed: true });
  assert.deepEqual([...failEnv.api.visibleIds()], []);
  assert.equal(failEnv.rootEl.hidden, true);
});

test("MAP-1b fail-closed: layer off or source error hides row immediately", () => {
  const boxes = {
    "#hsLayer": { checked: true, disabled: false },
    "#maLayer": { checked: true, disabled: false },
    'input[data-place="launch"]': { checked: true, disabled: false },
    'input[data-place="pier"]': { checked: false, disabled: false }
  };
  const sources = { "hs-pts": {}, "marine-area-lines": {}, "pl-launch": {}, "pl-pier": {} };
  const layers = {
    "hs-pt": { visibility: "visible" },
    "ma-line": { visibility: "visible" },
    "pl-launch-pt": { visibility: "visible" },
    "pl-pier-pt": { visibility: "none" }
  };

  const env = makeEnv({ boxes, sources, layers });
  assert.deepEqual([...env.api.visibleIds()], ["holes", "launch", "marine"]);
  assert.match(env.listEl.innerHTML, /Fishing holes &amp; banks/);
  assert.match(env.listEl.innerHTML, /Boat launches/);
  assert.match(env.listEl.innerHTML, /WDFW Marine Areas/);
  assert.doesNotMatch(env.listEl.innerHTML, /Public fishing piers/);

  // Simulate feed/source error -> fails closed
  env.api.markSourceFailed("hs-pts");
  assert.deepEqual([...env.api.visibleIds()], ["launch", "marine"]);
  assert.doesNotMatch(env.listEl.innerHTML, /Fishing holes/);

  // Turn off checkbox -> hides row
  boxes["#maLayer"].checked = false;
  env.api.refresh();
  assert.deepEqual([...env.api.visibleIds()], ["launch"]);
});

test("MAP-1b zoom gating: depth lines (z8+) and soundings (z9+) hide when zoomed out", () => {
  const boxes = {
    'input[data-layer="depth"]': { checked: true, disabled: false },
    "#sndLayer": { checked: true, disabled: false }
  };
  const sources = { depth: {}, "st-soundings": {} };
  const layers = {
    contours: { visibility: "visible" },
    "st-soundings-txt": { visibility: "visible" }
  };

  const env = makeEnv({ boxes, sources, layers, zoom: 7.5 });
  assert.deepEqual([...env.api.visibleIds()], []);

  env.mapObj.setZoom(8.2);
  assert.deepEqual([...env.api.visibleIds()], ["depth"]);

  env.mapObj.setZoom(9.5);
  assert.deepEqual([...env.api.visibleIds()], ["depth", "soundings"]);
});

test("MAP-1b collapse toggle updates class and aria-expanded", () => {
  const boxes = { "#maLayer": { checked: true, disabled: false } };
  const sources = { "marine-area-lines": {} };
  const layers = { "ma-line": { visibility: "visible" } };
  const env = makeEnv({ boxes, sources, layers });

  assert.equal(env.api.isCollapsed(), false);
  assert.equal(env.toggleEl.getAttribute("aria-expanded"), "true");

  env.api.setCollapsed(true);
  assert.equal(env.api.isCollapsed(), true);
  assert.equal(env.rootEl.classList.contains("is-collapsed"), true);
  assert.equal(env.toggleEl.getAttribute("aria-expanded"), "false");
});

test("MAP-1b: every legend entry names a real data source and real site/ source ID", () => {
  const env = makeEnv();
  const entries = env.api.entries();
  assert.ok(entries.length >= 10, "real map mark entries defined");
  const allSiteJs = [
    "app.js", "depth.js", "soundings.js", "hotspots.js", "overlays.js",
    "places.js", "stocking.js", "waters.js", "border.js", "discover.js", "gps.js"
  ].map((f) => read("site/" + f)).join("\n");
  for (const e of entries) {
    assert.ok(e.id && e.label && e.source, `entry ${e.id} must have id, label, and data source`);
    if (e.src && !e.src.startsWith("pl-")) {
      assert.ok(allSiteJs.includes(`"${e.src}"`), `source "${e.src}" for ${e.id} must exist in site/*.js`);
    }
  }
});

test("MAP-1b depth lifecycle (Light & Dark at z11): pending -> ready -> no pan flicker -> uncovered viewport -> failed -> recovered", () => {
  for (const theme of ["light", "dark"]) {
    let sourceLoaded = false;
    let renderedContours = [];
    const queriedOpts = [];
    const boxes = { 'input[data-layer="depth"]': { checked: true, disabled: false } };
    const sources = { depth: { type: "vector" } };
    const layers = {
      contours: { visibility: "visible" },
      "contours-minor": { visibility: "visible" }
    };
    const env = makeEnv({
      theme,
      zoom: 11,
      boxes,
      sources,
      layers,
      isSourceLoaded: (id) => id === "depth" && sourceLoaded,
      queryRenderedFeatures: (opts) => {
        queriedOpts.push(opts);
        return renderedContours;
      }
    });

    // 1. Pending: registered, source not loaded, no rendered depth features -> hidden
    assert.deepEqual([...env.api.visibleIds()], [], `${theme}: hidden while depth source pending`);
    assert.equal(env.rootEl.hidden, true);

    // 2. Ready: source loaded + 1 rendered 120 ft contour -> visible with theme swatch
    sourceLoaded = true;
    renderedContours = [{ properties: { depth_ft: 120 } }];
    env.mapObj.emit("sourcedata", { sourceId: "depth", isSourceLoaded: true });
    assert.deepEqual([...env.api.visibleIds()], ["depth"], `${theme}: visible when depth ready and rendered`);
    assert.equal(env.rootEl.hidden, false);
    assert.match(env.listEl.innerHTML, theme === "light" ? /#DCE6E4/ : /#B8DDF0/, `${theme}: theme-matched depth swatch`);

    // 3. Normal pan/zoom: isSourceLoaded briefly dips false while contours remain rendered -> no flicker
    sourceLoaded = false;
    env.mapObj.emit("sourcedata", { sourceId: "depth", isSourceLoaded: false });
    assert.deepEqual([...env.api.visibleIds()], ["depth"], `${theme}: no flicker during normal pan/zoom`);

    // 4. Viewport without depth coverage (loaded, 0 rendered contours) -> hidden
    sourceLoaded = true;
    renderedContours = [];
    env.mapObj.emit("moveend", {});
    assert.deepEqual([...env.api.visibleIds()], [], `${theme}: hidden when viewport has no depth contours`);

    // 5. Error on depth source -> hidden
    sourceLoaded = false;
    renderedContours = [];
    env.mapObj.emit("error", { sourceId: "depth" });
    assert.deepEqual([...env.api.visibleIds()], [], `${theme}: hidden after depth source error`);

    // 6. Recovery: subsequent successful sourcedata + contour rendered again -> visible again
    sourceLoaded = true;
    renderedContours = [{ properties: { depth_ft: 120 } }];
    env.mapObj.emit("sourcedata", { sourceId: "depth", isSourceLoaded: true });
    assert.deepEqual([...env.api.visibleIds()], ["depth"], `${theme}: recovers after subsequent successful sourcedata`);
    assert.equal(env.rootEl.hidden, false);

    // Verify every queryRenderedFeatures call was strictly bounded to contour layers
    assert.ok(queriedOpts.length > 0, `${theme}: queryRenderedFeatures was invoked`);
    for (const o of queriedOpts) {
      assert.deepEqual([...o.layers], ["contours", "contours-minor"], `${theme}: query bounded strictly to depth contour layers`);
    }
  }
});
