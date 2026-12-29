import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = name => readFileSync(new URL("../site/" + name, import.meta.url), "utf8");
const map = read("map.html"), nav = read("nav.css"), modes = read("map-modes.css");

test("Layers has a name alongside the count and an icon in the desktop navigation", () => {
  const button = map.match(/<button id="layersBtn"[^>]*>(.*?)<\/button>/s)?.[1];
  assert.match(button, /<svg[\s\S]*?<\/svg>\s*<span>Layers<\/span>\s*<b id="layersCount"/);
  const hidden = [...nav.matchAll(/\.stnav\.is-fixed \.btn([^{]*)>span\{display:none\}/g)];
  assert.ok(hidden.length, "Runs and Search retain compact breakpoints");
  for (const [,filter] of hidden) assert.ok(filter.includes(":not(#layersBtn)"), filter);
  assert.match(modes, /@media \(max-width:1099px\)\{#layersBtn svg\{display:none\}\}/);
  assert.match(nav, /\.stnav\.is-fixed>nav\{position:static;transform:none;margin-inline:auto\}/);
});

test("Offline warning keeps a full word at 320px, including with Rivers selected", () => {
  // Conservative fixtures in CSS pixels measured with Inter after fonts.ready.
  // Two view controls <=104, help 44, three gaps, and an inset on both sides.
  assert.match(modes, /@media \(max-width:360px\)\{\s*html body \.stm-bar\{padding-inline:clamp\(4px,50vw - 164px,9px\);gap:1px\}/);
  assert.match(modes, /\.stm-sel\{max-width:min\(30vw,122px\)/);
  assert.match(modes, /#stModes \.wxstrip\{padding-inline:3px;gap:2px\}/);
  assert.match(modes, /#stModes \.wxstrip \.wx-warn-short\{display:block;white-space:normal;line-height:1\.1;font-size:12px\}/);
  assert.match(modes, /#stModes \.wxstrip:has\(\.wx-warn-off\):has\(\.wx-obs,\.wx-w\)\{flex-direction:column;/);
  assert.ok(read("weather.js").includes('<span class="wx-warn-short">Warnings n/a</span>'));
  for (const width of [320,345,375,390]) {
    const inset = width <= 360 ? Math.min(9,Math.max(4,width/2 - 164)) : 4;
    if (width <= 345) assert.ok(width - inset * 2 <= 328, "compact strip stays inside the fold");
    const remaining = width - 2 * inset - 3 * (width <= 360 ? 1 : 2) - Math.min(width * 0.3,122) - 104 - 44 - 6;
    assert.ok(remaining >= 56, width + "px must fit Warnings without clipping");
    if (width >= 375) assert.ok(remaining >= 78, "Warnings n/a fits on one line");
  }
});
