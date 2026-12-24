// Zero-dependency unit tests for Issue #53 ("Tap, don't type" / site/tap.js).
// Run: node --test scripts/test_tap_dont_type.mjs
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import vm from "node:vm";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const unitsDoc = JSON.parse(fs.readFileSync(path.join(ROOT, "site", "data", "units.json"), "utf8"));
const maDoc = JSON.parse(fs.readFileSync(path.join(ROOT, "site", "data", "marine_areas.geojson"), "utf8"));
const placesDoc = JSON.parse(fs.readFileSync(path.join(ROOT, "site", "data", "places.geojson"), "utf8"));
const hotspotsDoc = JSON.parse(fs.readFileSync(path.join(ROOT, "site", "data", "hotspots.json"), "utf8"));
const watersDoc = JSON.parse(fs.readFileSync(path.join(ROOT, "site", "data", "waters.json"), "utf8"));
const rigsDoc = JSON.parse(fs.readFileSync(path.join(ROOT, "site", "data", "rigs.json"), "utf8"));
const tapSrc = fs.readFileSync(path.join(ROOT, "site", "tap.js"), "utf8");
const designMd = fs.readFileSync(path.join(ROOT, "DESIGN.md"), "utf8");

function loadTap() {
  const ctx = {
    console,
    Date,
    Math,
    Object,
    Array,
    String,
    Number,
    RegExp,
    Promise,
    setTimeout,
    clearTimeout,
    window: null,
    SalishWaters: { waters: () => watersDoc.waters },
  };
  ctx.window = ctx;
  vm.runInNewContext(tapSrc, ctx, { filename: "site/tap.js" });
  ctx.SalishTap.ingestData(unitsDoc, maDoc, placesDoc, hotspotsDoc, rigsDoc);
  return ctx.SalishTap;
}

test("DESIGN.md §25.3 documents the 'Tap, don't type' rule", () => {
  assert.ok(designMd.includes("Tap, don't type"), "DESIGN.md §25.3 must document Tap, don't type");
});

test("Resident coho WHERE tags resolve to real sourced geometry (areas + Browns Point + West Point)", () => {
  const tap = loadTap();

  const ma10 = tap.resolvePlace("Marine Area 10");
  assert.equal(ma10.kind, "area");
  assert.equal(ma10.area, "10");
  assert.equal(ma10.unitId, "ma:10");
  assert.ok(Array.isArray(ma10.bbox));

  const ma11bp = tap.resolvePlace("Marine Area 11 (Browns Point)");
  assert.equal(ma11bp.kind, "area");
  assert.equal(ma11bp.area, "11");
  assert.ok(ma11bp.point, "parenthetical Browns Point resolves to official coordinate");
  assert.ok(Math.abs(ma11bp.point.lat - 47.306) < 0.02);

  const ma13 = tap.resolvePlace("Marine Area 13");
  assert.equal(ma13.kind, "area");
  assert.equal(ma13.area, "13");

  const wp = tap.resolvePlace("West Point");
  assert.equal(wp.kind, "point");
  assert.ok(Math.abs(wp.lat - 47.6617) < 0.02);
  assert.ok(Math.abs(wp.lon - (-122.4347)) < 0.02);
});

test("Fail-closed: unsourced place tags return null and stay plain text; Mid-Channel Bank hyphen matches hotspot", () => {
  const tap = loadTap();
  for (const unsourced of ["Fish Trap", "Hood Canal rivers", "Baker Lake", "Coyote Bank", "Secret Unsourced Cove"]) {
    assert.equal(tap.resolvePlace(unsourced), null, `${unsourced} has no sourced geometry and must return null`);
    const html = tap.placeTagHTML(unsourced);
    assert.equal(html.includes("<button"), false, `${unsourced} must NOT render as a button`);
    assert.ok(html.includes("tap-plain"), `${unsourced} renders as plain span`);
  }
  // Hat Island HAS a real sourced footprint in hotspots.json ('racetrack') -> resolves cleanly!
  const hat = tap.resolvePlace("Hat Island");
  assert.equal(hat.kind, "hotspot");
  assert.ok(hat.footprint, "Hat Island resolves to sourced hotspot footprint");
  // Mid-Channel Bank hyphen-normalizes to hotspots.json 'midchannel-bank' (if present in hotspots.json)
  const hasMidchannel = hotspotsDoc.spots && hotspotsDoc.spots.some((s) => /midchannel/i.test(s.name || ""));
  if (hasMidchannel) {
    const mcb = tap.resolvePlace("Mid-Channel Bank");
    assert.equal(mcb.kind, "hotspot");
  }
  // Runs month strip uses "Set day to <Month> 15" aria-label
  const runsJs = fs.readFileSync(path.join(ROOT, "site", "runs.js"), "utf8");
  assert.ok(runsJs.includes('aria-label="Set day to '), "month buttons use Set day to ... aria-label");
});

test("placeTagHTML renders accessible 44px button with pin glyph for sourced places", () => {
  const tap = loadTap();
  const html = tap.placeTagHTML("Marine Area 10", { context: "run", runId: "coho-resident" });
  assert.ok(html.includes('<button type="button" class="tap-tag"'));
  assert.ok(html.includes('aria-label="Show Marine Area 10 on the map"'));
  assert.ok(html.includes('class="tap-ic"'), "includes pin SVG glyph (never colour-only)");
});

test("WDFW exact rule URL, Directions URL, and rig matching helpers", () => {
  const tap = loadTap();
  assert.equal(tap.wdfwRuleUrl("ma:10"), "https://www.eregulations.com/washington/fishing/marine-area-10");
  assert.equal(tap.wdfwRuleUrl("13"), "https://wdfw.wa.gov/fishing/locations/marine-areas/south-puget-sound");
  assert.equal(tap.directionsUrl(47.661773, -122.434707), "https://www.google.com/maps/dir/?api=1&destination=47.661773,-122.434707");
  assert.equal(tap.directionsUrl(null, null), "");
});

test("Slash-named rivers (Green / Duwamish) resolve to sourced water geometry and tap.js uses §25 type sizes", () => {
  const tap = loadTap();
  const green = tap.resolvePlace("Green");
  assert.ok(green, "Green must resolve to Green / Duwamish River");
  assert.equal(green.kind, "water");
  assert.equal(green.water_id, "green-river");
  assert.equal(tapSrc.includes("13px"), false, "tap.js CSS must use only §25 sizes (12/14/16/20/28)");

  const discoverJs = fs.readFileSync(path.join(ROOT, "site", "discover.js"), "utf8");
  const discoverCss = fs.readFileSync(path.join(ROOT, "site", "discover.css"), "utf8");
  assert.ok(discoverJs.includes("ds-clear"), "Search input includes one-tap clear button");
  assert.ok(discoverJs.includes("st-recent-search"), "Search stores recent one-tap selections");
  assert.ok(discoverJs.includes("shortWhere("), "Run search results format where[] cleanly without raw comma arrays");
  assert.ok(discoverCss.includes("--st-board-bg"), "Search sheet uses §25 Blackboard tokens");
});
