import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

const ROOT = path.resolve(import.meta.dirname, "..");
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), "utf8");

test("R1-A: current arrows and slack dots use theme token (never hardcoded #fff)", () => {
  const appJs = read("site/app.js");
  const appCss = read("site/app.css");
  assert.match(appJs, /function arrow\(deg\)[\s\S]*?fill="currentColor"/, "arrow() uses currentColor");
  assert.doesNotMatch(appJs, /function arrow\(deg\)[\s\S]*?fill="#fff"/, "arrow() has no hardcoded #fff");
  assert.match(appJs, /circle cx="12" cy="12" r="5" fill="currentColor"/, "slack dot uses currentColor");
  assert.match(appCss, /--st-marker-ink:var\(--st-chalk-primary\)/, "--st-marker-ink theme token defined");
  assert.match(appCss, /\.mk\{[^}]*border:2px solid var\(--st-marker-ink\);color:var\(--st-marker-ink\)/, ".mk uses --st-marker-ink");
  assert.match(appCss, /html body \.mk\.cl\{color:var\(--st-marker-ink\)/, ".mk.cl uses --st-marker-ink");
});

test("R1-A: roads obey DESIGN.md §25.1 widths and light theme has no orange motorways", () => {
  const appJs = read("site/app.js");
  assert.match(appJs, /id:\s*"st-road-highway-casing"[\s\S]*?7\.5,\s*1\.0,\s*9,\s*1\.0,\s*10,\s*1\.5,\s*12,\s*1\.5/, "highway casing matches §25.1 widths");
  assert.match(appJs, /id:\s*"st-road-motorway-casing"[\s\S]*?6,\s*1\.0,\s*9,\s*1\.0,\s*10,\s*1\.5,\s*12,\s*1\.5/, "motorway casing matches §25.1 widths");
  assert.doesNotMatch(appJs, /#F2BE63|#B88438|#F8E3AE/, "no orange/amber motorways or highways in light theme");
});

test("R1-A: index contours 1px ~60% from z8 with N ft labels from z9, simple lines only", () => {
  const depthJs = read("site/depth.js");
  assert.match(depthJs, /id:\s*"contours",[^}]*minzoom:\s*8,[^}]*"line-width":\s*1,/, "AO-037 index contours stay at 1px from z8");
  assert.match(depthJs, /"line-opacity"[\s\S]*?8,\s*0\.58,\s*10,\s*0\.62/, "index contours ~60% from z8");
  assert.match(depthJs, /id:\s*"contours-label"[\s\S]*?minzoom:\s*9\b/, "contour N ft labels from z9");
  assert.match(depthJs, /id:\s*"bands"[\s\S]*?visibility:\s*"none"/, "no depth bands shading by default");
  assert.ok(read("site/sw.js").includes('const SHELL = "st-shell-__BUILD__";'), "site/sw.js untouched");
});
