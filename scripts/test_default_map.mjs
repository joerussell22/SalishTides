import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

const ROOT = path.resolve(import.meta.dirname, "..");
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), "utf8");

test("Default map layers: simple contours, WDFW Marine Areas, live currents, sourced spots ON; clutter OFF", () => {
  const html = read("site/map.html");
  const app = read("site/app.js");
  const depth = read("site/depth.js");
  const overlays = read("site/overlays.js");
  const hotspots = read("site/hotspots.js");

  // Simple depth contour lines ON, shaded depth bands OFF
  assert.match(html, /data-layer="depth"[^>]*checked/, "Depth contours default ON");
  assert.doesNotMatch(html, /data-layer="bands"[^>]*checked/, "Depth bands default OFF");
  assert.doesNotMatch(html, /data-layer="chart"[^>]*checked/, "Nautical chart default OFF");
  assert.doesNotMatch(html, /name="base"\s+value="sat"[^>]*checked/, "Satellite default OFF");
  assert.match(depth, /source-layer":\s*"bands"/, "True PMTiles bands fills enabled in depth.js");
  assert.match(depth, /id:\s*"depth-bands"/, "depth-bands fill layer mounted");
  assert.match(depth, /id:\s*"depth-target"/, "warm-brass target band highlight mounted");

  // WDFW Marine Area boundary lines ON (shared-edge LineStrings only, fail closed), Shellfish closures OFF
  assert.match(overlays, /want\s*=\s*\{\s*sh:\s*false,\s*ma:\s*true\s*\}/, "Marine areas default ON, shellfish OFF");
  assert.match(overlays, /id="maLayer"[^>]*checked/, "Marine areas checkbox default checked");
  assert.doesNotMatch(overlays, /id="shLayer"[^>]*checked/, "Shellfish closures checkbox default unchecked");
  assert.match(overlays, /marine_area_lines\.geojson/, "ma-line loads derived shared-edge LineStrings");
  assert.match(overlays, /id:\s*"ma-line"[^}]*source:\s*"marine-area-lines"/, "ma-line draws only from marine-area-lines, never polygon outline");
  const maLines = JSON.parse(read("site/data/marine_area_lines.geojson"));
  assert.ok(maLines.features.length >= 15, "Derived shared WDFW Marine Area lines present");
  assert.ok(maLines.features.every((f) => f.geometry.type === "LineString"), "Every shared boundary is a LineString");
  const pairs = new Set(maLines.features.map((f) => f.properties.areas.join("/")));
  for (const need of ["8-2/9", "9/10", "10/11", "9/12", "11/13"]) {
    assert.ok(pairs.has(need), `Puget Sound shared boundary ${need} present`);
  }

  // Sourced spots (Named holes) ON by default unless explicitly disabled
  assert.match(hotspots, /saved === null \? true : saved === "1"/, "Sourced named holes default ON");

  // Currents ON by default and fail closed when feed/events missing
  assert.match(html, /data-layer="currents"[^>]*checked/, "Currents default ON");
  assert.match(app, /if \(!pred \|\| !pred\.currents\) return;/, "Currents fail closed when feed missing");
  assert.match(app, /!Array\.isArray\(st\.events\) \|\| !st\.events\.length/, "Currents fail closed when station events missing");

  // DEFAULT_ON includes maLayer and hsLayer so badge stays 0 and Clear all resets cleanly
  assert.match(app, /DEFAULT_ON\s*=\s*\{[^}]*\bdepth:\s*1[^}]*\bcurrents:\s*1[^}]*\broads:\s*1[^}]*\bmaLayer:\s*1[^}]*\bhsLayer:\s*1/, "DEFAULT_ON includes all default-on layers");
});

test("Every public marker switch starts on and resets on, without raster or closure overlays", () => {
  const html = read("site/map.html"), app = read("site/app.js");
  const reset = app.match(/var DEFAULT_ON = \{([^}]+)\}/)[1];
  const keys = [...reset.matchAll(/(\w+): 1/g)].map(m => m[1]);
  for (const k of ["launch", "pier", "beach", "wLayer", "stLayer", "wind", "hsLayer", "currents"]) {
    assert.ok(keys.includes(k), k + " must reset on");
  }
  for (const k of ["chart", "bands", "sndLayer", "shLayer"]) assert.ok(!keys.includes(k));
  for (const k of ["launch", "pier", "beach", "wind", "currents"]) {
    assert.match(html, new RegExp('data-(?:place|layer)="' + k + '"[^>]*checked'));
  }
  assert.match(read("site/waters.js"), /id="wLayer"[^>]*checked/);
  const stockingJs = read("site/stocking.js");
  assert.match(stockingJs, /id="stLayer"[^>]*disabled/, "stLayer starts fail-closed disabled until stocking feed resolves");
  assert.match(stockingJs, /var desiredLayer = readSavedLayerIntent\(\);/, "stLayer initializes intent via readSavedLayerIntent()");
  assert.match(stockingJs, /function readSavedLayerIntent\(\)[\s\S]*?return true;\s*\}/, "stLayer default intent stays ON once stocking feed is available");
});

test("Roads muted to 40-50% opacity on dark map base so water is the star", () => {
  const app = read("site/app.js");
  const m = app.match(/var\s+darkOp\s*=\s*([0-9.]+)\s*;/);
  assert.ok(m, "darkOp road opacity constant exists");
  const op = Number(m[1]);
  assert.ok(op >= 0.4 && op <= 0.5, `darkOp (${op}) must be within 0.40-0.50`);
  assert.match(app, /"icon-opacity",\s*L \? [0-9.]+ : 0\.4[0-9]/, "Dark highway shields muted to 40-50%");
});

test("Planning-only disclaimer intact and sw.js SHELL placeholder untouched", () => {
  const html = read("site/map.html");
  const sw = read("site/sw.js");
  assert.match(html, /Planning only — not for navigation\./, "Canonical planning-only disclaimer in map.html");
  assert.ok(sw.includes('const SHELL = "st-shell-__BUILD__";'), "site/sw.js SHELL placeholder preserved");
});
