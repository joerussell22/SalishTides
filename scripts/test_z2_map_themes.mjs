import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

const ROOT = path.resolve(import.meta.dirname, "..");
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), "utf8");

function rgb(hex) {
  const h = hex.replace("#", "");
  return [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16));
}
function blend(fg, bg, a) {
  const f = rgb(fg), b = rgb(bg);
  return f.map((v, i) => v * a + b[i] * (1 - a));
}
function lum(c) {
  const [r, g, b] = c.map((v) => {
    const s = v / 255;
    return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
function contrast(c1, c2) {
  const l1 = lum(c1), l2 = lum(c2);
  return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
}

test("Z2: light basemap uses parchment/pine palette (no old pale blue #C6DCE9 or #EFF1ED)", () => {
  const app = read("site/app.js");
  assert.doesNotMatch(app, /#C6DCE9|#EFF1ED/, "old pale-blue light basemap removed");
  assert.match(app, /"water",\s*"fill-color",\s*L \? "#3E6B76" : "#112233"/, "light water #3E6B76");
  assert.match(app, /"background",\s*"background-color",\s*L \? "#C7C8B3" : "#0B0E13"/, "light land #C7C8B3");
  assert.match(app, /LAND_BG\s*=\s*\{\s*dark:\s*"#0B0E13",\s*light:\s*"#C7C8B3"\s*\}/, "land mask matches light parchment");
  assert.match(app, /lightOp\s*=\s*0\.6/, "light roads muted to 60%");
});

test("Z2: Master Design §§4.4/5.2 — 30 ft contours >=3:1, MA dashed [6,4] #67E8F9 + #1A2B2A casing, #98E4E6 light currents, 2100px ultrawide safe-zone", () => {
  const depth = read("site/depth.js");
  const overlays = read("site/overlays.js");
  const css = read("site/app.css");
  const polish = read("site/polish.css");
  assert.match(depth, /lineColor\s*=\s*light \? "#DCE6E4" : "#B8DDF0"/, "Master Design §4.4 contour colors");
  assert.ok(contrast(blend("#DCE6E4", "#3E6B76", 0.8), rgb("#3E6B76")) >= 3.5, "light contour #DCE6E4@80% = 3.58:1 on #3E6B76");
  assert.ok(contrast(blend("#B8DDF0", "#112233", 0.62), rgb("#112233")) >= 4.6, "dark contour >= 4.6:1 at z10");
  assert.match(overlays, /id:\s*"ma-line-casing"/, "Marine Area casing layer present");
  assert.match(overlays, /isLight\(\) \? "#1A2B2A" : "#020617"/, "Master Design §5.2 MA casing colors");
  assert.match(overlays, /isLight\(\) \? "#67E8F9" : "#22D3EE"/, "Master Design §5.2 MA line colors");
  assert.match(overlays, /"line-dasharray":\s*\[6,\s*4\]/, "Master Design §5.2 MA [6,4] dash");
  assert.ok(contrast(rgb("#67E8F9"), rgb("#3E6B76")) >= 4.0, "light MA #67E8F9 = 4.06:1 on #3E6B76");
  assert.match(css, /\.mk\.flood\{[^}]*color:var\(--st-accent-cyan/, "dark flood arrow cyan ink on dark glass");
  assert.match(css, /html\[data-theme="light"\] body \.mk\.flood\{[^}]*#98E4E6/, "Master Design §4.4 light flood #98E4E6");
  assert.ok(contrast(rgb("#98E4E6"), rgb("#3E6B76")) >= 4.0, "light current #98E4E6 = 4.08:1 on #3E6B76");
  assert.ok(contrast(rgb("#1A2B2A"), rgb("#98E4E6")) >= 10.0, "light current ink #1A2B2A on #98E4E6 = 10.24:1");
  assert.match(polish, /100vw - 2100px/, "Master Design §4.4/§9.1 2100px ultrawide HUD safe-zone");
  assert.ok(read("site/sw.js").includes('const SHELL = "st-shell-__BUILD__";'), "sw.js untouched");
});
