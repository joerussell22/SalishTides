// SCRUB S1 (#152): opt-in map sources must not join MapLibre's "load" gate.
// MapLibre fires "load" only when Map#loaded() is true: every source already in the
// style has finished every tile, and the sprite is in. Every add-on on /map waits for that
// "load" (salish:ready). Layer toggles restored from localStorage on window "load" ran
// before it and mounted the NOAA chart export / USGS imagery, so the whole boot (land
// mask, depth, hotspots, weather, wind) waited on a slow third-party raster.
// Run: node --test scripts/test_map_boot_gate.mjs
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import vm from "node:vm";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const appJs = fs.readFileSync(path.join(ROOT, "site", "app.js"), "utf8");

// Pull one top-level `function name(...) { ... }` out of app.js by brace matching.
function extractFn(src, name) {
  const start = src.indexOf("function " + name + "(");
  assert.ok(start >= 0, "app.js defines " + name + "()");
  let i = src.indexOf("{", start), depth = 0;
  for (; i < src.length; i++) {
    if (src[i] === "{") depth++;
    else if (src[i] === "}" && --depth === 0) return src.slice(start, i + 1);
  }
  throw new Error("unbalanced " + name);
}

function fakeMap() {
  const calls = [];
  const sources = {}, layers = {};
  return {
    calls,
    getSource: (id) => sources[id],
    getLayer: (id) => layers[id],
    addSource: (id, def) => { calls.push("addSource:" + id); sources[id] = def; },
    addLayer: (def) => { calls.push("addLayer:" + def.id); layers[def.id] = def; },
    setSprite: (url) => { calls.push("setSprite"); },
    setLayoutProperty() {}
  };
}

function load(mapBooted) {
  const map = fakeMap();
  const ctx = {
    map, mapBooted, roadsAdded: false, spriteLoaded: false, theme: "light",
    SAT: "https://sat/{z}/{y}/{x}", CHART: "https://chart?bbox={bbox-epsg-3857}", OFM_SPRITE: "https://sprite",
    CHART_PAINT: {}, CHART_PAINT_LIGHT: {}, LINE_GEOM: true,
    landMaskAnchor: () => undefined,
    ensureLandMasks: () => map.calls.push("ensureLandMasks") // present once the chart/mask PR lands; a no-op here
  };
  map.getSource = ((orig) => (id) => (id === "openmaptiles" ? {} : orig(id)))(map.getSource);
  vm.createContext(ctx);
  vm.runInContext(["ensureSat", "ensureChart", "ensureRoadLayers"].map((n) => extractFn(appJs, n)).join("\n"), ctx);
  return ctx;
}

test("before map boot, ensureSat / ensureChart / ensureRoadLayers mount nothing", () => {
  const ctx = load(false);
  vm.runInContext("ensureSat(); ensureChart(); ensureRoadLayers();", ctx);
  assert.deepEqual(ctx.map.calls, [], "no addSource/addLayer/setSprite before the map's own load");
});

test("after map boot the same calls mount the opt-in sources", () => {
  const ctx = load(true);
  vm.runInContext("ensureSat(); ensureChart(); ensureRoadLayers();", ctx);
  assert.ok(ctx.map.calls.includes("addSource:sat"));
  assert.ok(ctx.map.calls.includes("addSource:chart"));
  assert.ok(ctx.map.calls.includes("setSprite"));
});

test("the first local style opens the gate, then mounts from the restored checkboxes", () => {
  const body = extractFn(appJs, "mountMap");
  assert.match(appJs, /map\.once\("style\.load", mountMap\);/);
  assert.match(appJs, /map\.once\("load", mountMap\);/);
  assert.match(body, /if \(mapBooted\) return;/);
  const gate = body.indexOf("mapBooted = true");
  assert.ok(gate > 0 && gate < body.indexOf("ensureSat()") && gate < body.indexOf("ensureChart()"), "gate opens before the opt-in mounts");
  assert.match(body, /chartBox && chartBox\.checked\) ensureChart\(\)/, "chart mounts from the restored checkbox");
  assert.match(body, /satRadio && satRadio\.checked/, "satellite mounts from the restored radio");
  // Only one place flips the gate, and nothing ever closes it again.
  assert.equal(appJs.split("mapBooted = true").length - 1, 1);
  assert.equal(appJs.replace("var mapBooted = false;", "").includes("mapBooted = false"), false);
});

test("interactive readiness fires once, engine readiness survives a stalled TileJSON", () => {
  const body = extractFn(appJs, "mountMap");
  assert.match(body, /if \(!window\.SalishReady\) \{\s*window\.SalishReady = true;\s*window\.dispatchEvent\(new Event\("salish:ready"\)\);/);
  assert.match(body, /window\.SalishEngineReady = true;/);
  assert.match(body, /window\.dispatchEvent\(new Event\("salish:engine"\)\)/);
  assert.match(appJs, /window\.addEventListener\("salish:engine", function \(\) \{\s*var start = function \(\) \{ loadMapData\(\)/);
});
