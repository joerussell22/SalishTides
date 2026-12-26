import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

const ROOT = path.resolve(import.meta.dirname, "..");
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), "utf8");

test("AO-028 Z2 (#135/#136/#138): leftpanel.js, wider default, minimize/Esc/click-out, Location Lock, unified slack, no shaded bands, no hardcoded 120 ft rule", () => {
  const html = read("site/map.html");
  const lp = read("site/leftpanel.js");
  const depth = read("site/depth.js");
  const css = read("site/app.css");
  // #135: wider default, minimize button, Esc & click-out with focus return
  assert.match(css, /--drawer-w:clamp\(380px,27vw,480px\)/, "#135 wider desktop default width");
  assert.match(html, /id="hotMinBtn"/, "#135 1-click minimize button in map.html");
  assert.match(lp, /e\.key === "Escape"[\s\S]*?dismiss\(true\)/, "#135 Esc dismiss restores focus");
  assert.match(lp, /maplibregl-canvas[\s\S]*?dismiss\(false\)/, "#135 click-outside dismiss on map canvas");
  // #136: Location Lock, unified slack strip, holds preserved (#wxStrip + .sheet-links)
  assert.match(html, /id="lpLocationLock"/, "#136 Location Lock element");
  assert.match(html, /id="lpSlackStrip"/, "#136 unified Slack now / Next slack strip");
  assert.match(html, /id="wxStrip"/, "#136 hold: top-right status pill preserved");
  assert.match(html, /class="fine sheet-links"/, "#136 hold: panel footer links preserved");
  // #138 + Joe 10:12 AM ruling: no shaded bands, NOAA 9447130 datum, st_layers_v2 sync, live WDFW link, no hardcoded 120 ft limit
  assert.doesNotMatch(depth, /id:\s*"bands"/, "#138 shaded depth bands layer removed");
  assert.match(depth, /9447130[\s\S]*?\+2\.34 ft/, "NOAA Seattle 9447130 +2.34 ft datum cited");
  assert.match(lp, /LAYERS_KEY = "st_layers_v2"/, "#136/#138 st_layers_v2 shared store");
  assert.match(lp, /Check what\\'s open ↗/, "#138 live WDFW Check what's open link");
  assert.doesNotMatch(lp, /120\s*ft/i, "Joe 10:12 AM ruling: no hardcoded 120 ft bottomfish rule");
  assert.ok(read("site/sw.js").includes('const SHELL = "st-shell-__BUILD__";'), "site/sw.js untouched");
});
