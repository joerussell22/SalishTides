import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

const ROOT = path.resolve(import.meta.dirname, "..");
const read = (p) => fs.readFileSync(path.join(ROOT, p), "utf8");

test("New here? Card 3 enables Named holes and opens a real hotspot Recon Brief (never bare H.open())", () => {
  const discover = read("site/discover.js");
  assert.equal(discover.includes("H.open()"), false, "must not call H.open() without a spotId");
  assert.ok(discover.includes('setBox("#hsLayer", true)'), "Card 3 Show me toggles Named holes on");
  assert.ok(discover.includes("H.open(pick.spot_id)"), "Card 3 Show me opens a real hotspot by spot_id");
  assert.equal(/dossier/i.test(discover), false, "no 'dossier' jargon in onboarding copy/SVG");
});

test("Onboarding and Rigs use canonical §25.11 Saltwater label and simple depth lines", () => {
  const discover = read("site/discover.js");
  const rigs = read("site/rigs.js");
  assert.ok(discover.includes("Saltwater, rivers, lakes and stocking"), "Card 4 uses canonical Saltwater");
  assert.ok(discover.includes('setBox(\'input[data-layer="depth"]\', true)'), "Card 2 highlights simple 30 ft depth contours");
  assert.ok(rigs.includes('{ id: "salt", label: "Saltwater" }'), "Rigs tab uses canonical Saltwater");
});

test("places.js legend colors are not clobbered by monochrome restyleMarkers override", () => {
  const discover = read("site/discover.js");
  assert.equal(discover.includes("function restyleMarkers"), false, "legacy monochrome restyleMarkers override removed");
});

test("Waypoint card has tappable nearest current station and canonical safety line", () => {
  const discover = read("site/discover.js");
  assert.ok(discover.includes('class="wp-st"'), "waypoint nearest current station is a tappable button");
  assert.ok(discover.includes("Planning only — not for navigation."), "waypoint card uses canonical em-dash safety line");
});

test("Why anglers switch modal keeps Got it footer inside dialog on desktop", () => {
  const css = read("site/discover.css");
  assert.ok(css.includes(".dw-rail{flex:1 1 auto;min-height:0;"), "dw-rail flexes cleanly inside dw-in");
  assert.ok(css.includes("overflow-y:auto"), "desktop dw-rail scrolls inside modal instead of clipping Got it");
});
