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
    getPaintProperty: (id, prop) => id === "water" && prop === "fill-color" ? "#3E6B76" : undefined,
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
  assert.equal(ctx.map.getLayer("sat-sea").paint["fill-color"], "#3E6B76");
  assert.ok(ctx.map.calls.includes("addSource:chart"));
  assert.ok(ctx.map.calls.includes("setSprite"));
});

test("the first map 'load' listener opens the gate, then mounts from the restored checkboxes", () => {
  const first = appJs.indexOf('map.on("load"');
  assert.ok(first > 0);
  assert.equal(appJs.indexOf("mapBooted = true"), appJs.indexOf("mapBooted = true", first), "mapBooted is set inside the first load listener");
  const body = appJs.slice(first, appJs.indexOf("\n  });", first));
  const gate = body.indexOf("mapBooted = true");
  assert.ok(gate > 0 && gate < body.indexOf("ensureSat()") && gate < body.indexOf("ensureChart()"), "gate opens before the opt-in mounts");
  assert.match(body, /chartBox && chartBox\.checked\) ensureChart\(\)/, "chart mounts from the restored checkbox");
  assert.match(body, /satRadio && satRadio\.checked/, "satellite mounts from the restored radio");
  // Only one place flips the gate, and nothing ever closes it again.
  assert.equal(appJs.split("mapBooted = true").length - 1, 1);
  assert.equal(appJs.replace("var mapBooted = false;", "").includes("mapBooted = false"), false);
});

test("salish:ready still fires from map load (add-ons keep their contract)", () => {
  assert.match(appJs, /map\.on\("load", function \(\) \{ window\.SalishReady = true; window\.dispatchEvent\(new Event\("salish:ready"\)\); \}\);/);
});
