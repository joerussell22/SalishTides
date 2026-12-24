import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

const ROOT = path.resolve(import.meta.dirname, "..");
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), "utf8");

test("Default map layers: simple contours, WDFW Marine Areas, live currents, sourced spots ON; clutter OFF", () => {
  const html = read("site/index.html");
  const app = read("site/app.js");
  const depth = read("site/depth.js");
  const overlays = read("site/overlays.js");
  const hotspots = read("site/hotspots.js");

  // Simple depth contour lines ON, shaded depth bands OFF
  assert.match(html, /data-layer="depth"[^>]*checked/, "Depth contours default ON");
  assert.doesNotMatch(html, /data-layer="bands"[^>]*checked/, "Depth bands default OFF");
  assert.doesNotMatch(html, /data-layer="chart"[^>]*checked/, "Nautical chart default OFF");
  assert.doesNotMatch(html, /name="base"\s+value="sat"[^>]*checked/, "Satellite default OFF");
  assert.match(depth, /id:\s*"bands"[\s\S]*?visibility:\s*"none"/, "Depth bands hidden unless toggled on");

  // WDFW Marine Area boundary lines ON, Shellfish closures OFF
  assert.match(overlays, /want\s*=\s*\{\s*sh:\s*false,\s*ma:\s*true\s*\}/, "Marine areas default ON, shellfish OFF");
  assert.match(overlays, /id="maLayer"[^>]*checked/, "Marine areas checkbox default checked");
  assert.doesNotMatch(overlays, /id="shLayer"[^>]*checked/, "Shellfish closures checkbox default unchecked");

  // Sourced spots (Named holes) ON by default unless explicitly disabled
  assert.match(hotspots, /saved === null \? true : saved === "1"/, "Sourced named holes default ON");

  // Currents ON by default and fail closed when feed/events missing
  assert.match(html, /data-layer="currents"[^>]*checked/, "Currents default ON");
  assert.match(app, /if \(!pred \|\| !pred\.currents\) return;/, "Currents fail closed when feed missing");
  assert.match(app, /!Array\.isArray\(st\.events\) \|\| !st\.events\.length/, "Currents fail closed when station events missing");

  // DEFAULT_ON includes maLayer and hsLayer so badge stays 0 and Clear all resets cleanly
  assert.match(app, /DEFAULT_ON\s*=\s*\{[^}]*\bdepth:\s*1[^}]*\bcurrents:\s*1[^}]*\broads:\s*1[^}]*\bmaLayer:\s*1[^}]*\bhsLayer:\s*1/, "DEFAULT_ON includes all default-on layers");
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
  const html = read("site/index.html");
  const sw = read("site/sw.js");
  assert.match(html, /Planning only — not for navigation\./, "Canonical planning-only disclaimer in index.html");
  assert.ok(sw.includes('const SHELL = "st-shell-__BUILD__";'), "site/sw.js SHELL placeholder preserved");
});
