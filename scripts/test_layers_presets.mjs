// Zero-dependency unit tests for R2-B Layers presets + Custom fold + swatches.
// Run: node --test scripts/test_layers_presets.mjs
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const read = (p) => fs.readFileSync(path.join(ROOT, "site", p), "utf8");

test("Layers panel has 3 one-tap presets, Custom fold, and active-count badge", () => {
  const html = read("index.html");
  assert.match(html, /id="layersActiveBadge"/, "header carries active-count badge");
  for (const [id, label] of [["boat", "Boat/Kayak"], ["shore", "Shore &amp; Pier"], ["simple", "Simple chart"]]) {
    assert.match(html, new RegExp(`data-preset="${id}"[\\s\\S]*?<b>${label}<`), `preset ${label} present`);
  }
  assert.match(html, /<details id="layersCustom" class="ly-custom">/, "Custom fold wraps existing layer groups");
  assert.match(html, /id="layersCustomCount"/, "Custom fold shows active/total count");
  assert.match(html, /data-layer="roads"[\s\S]*$/m);
  const roadsLine = html.split(/\r?\n/).find((l) => l.includes('data-layer="roads"'));
  assert.ok(roadsLine && roadsLine.includes('class="ly-key ly-roads"'), "Roads row has inline legend swatch");
});

test("Every dynamically mounted layer row includes an inline legend swatch", () => {
  for (const [file, cls] of [
    ["waters.js", "ly-waters"],
    ["stocking.js", "ly-stocked"],
    ["species.js", "ly-runs"],
    ["hotspots.js", "ly-hole"],
    ["overlays.js", "ly-ma"],
    ["overlays.js", "ly-sh"],
    ["border.js", "ly-border"],
    ["discover.js", "ly-wp"],
    ["soundings.js", "ly-snd"]
  ]) {
    assert.ok(read(file).includes(`ly-key ${cls}`), `${file} includes swatch ${cls}`);
  }
});

test("Layers CSS caps width <= 25% at 1440 and fits content height", () => {
  const css = read("app.css");
  assert.match(css, /--layers-w:clamp\(320px,24vw,420px\)/, "24vw at 1440px = 345.6px (<= 25%)");
  const js = read("app.js");
  assert.match(js, /LAYER_PRESETS\s*=\s*\{[\s\S]*boat:[\s\S]*shore:[\s\S]*simple:/, "all 3 presets defined in app.js");
  assert.match(js, /window\.innerWidth\s*>=\s*1280/, "Layers starts closed below 1280px so 1024px keeps >= 75% map");
});
