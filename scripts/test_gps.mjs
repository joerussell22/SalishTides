// Zero-dependency unit tests for Live GPS Mode (site/gps.js, Run 2 Lane 11).
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import vm from "node:vm";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const gpsJs = fs.readFileSync(path.join(ROOT, "site", "gps.js"), "utf8");
const gpsCss = fs.readFileSync(path.join(ROOT, "site", "gps.css"), "utf8");
const marineGeo = JSON.parse(fs.readFileSync(path.join(ROOT, "site", "data", "marine_areas.geojson"), "utf8"));

function loadGPS(geoImpl) {
  let watchCalls = 0, clearCalls = 0;
  const bar = { id: "gpsBar", hidden: true, innerHTML: "", setAttribute() {}, addEventListener() {} };
  const ctx = {
    console, Date, Math, Object, Array, String, Number, RegExp, Promise, isFinite, setTimeout, window: null,
    navigator: { geolocation: geoImpl || { watchPosition() { watchCalls++; return 7; }, clearWatch() { clearCalls++; } } },
    document: { body: { appendChild() {} }, createElement() { return bar; }, addEventListener() {} },
    fetch: () => Promise.resolve({ ok: true, json: () => Promise.resolve(marineGeo) }),
  };
  ctx.window = ctx; ctx.addEventListener = () => {};
  vm.runInNewContext(gpsJs, ctx);
  return { api: ctx.SalishGPS, bar, getCounts: () => ({ watchCalls, clearCalls }) };
}

test("Map Mode is default: 0 geolocation calls on load", () => {
  const { api, getCounts } = loadGPS();
  assert.equal(api.active(), false);
  assert.equal(getCounts().watchCalls, 0);
});

test("lookupMarineArea resolves real Puget Sound MA 10 and fails closed inland", () => {
  const { api } = loadGPS();
  const ma10 = api.lookupMarineArea(47.65, -122.45, marineGeo);
  assert.equal(ma10.area, "10");
  assert.match(ma10.wdfw_url, /^https:\/\/wdfw\.wa\.gov\//);
  assert.equal(api.lookupMarineArea(47.60, -120.50, marineGeo), null);
});

test("nearestStation caps distance at 13.5 nm and labels speed (predicted)", () => {
  const pred = { currents: { wp: { spot: "West Point", lat: 47.661, lon: -122.435, status: "ok" }, bad: { spot: "Broken", lat: 47.66, lon: -122.43, status: "error" } } };
  const { api, bar } = loadGPS({ watchPosition(ok) { ok({ coords: { latitude: 47.65, longitude: -122.45, accuracy: 10 } }); return 1; }, clearWatch() {} });
  assert.equal(api.nearestStation(47.65, -122.45, pred).id, "wp");
  assert.equal(api.nearestStation(46.90, -124.15, pred), null);
  assert.match(gpsJs, /kt " \+ cs\.phase \+ " \(predicted\)"/);
});

test("denied geolocation fails closed with calm Map Mode status and §25.11 disclaimer", () => {
  const { api, bar } = loadGPS({ watchPosition(_ok, err) { err({ code: 1 }); return 1; }, clearWatch() {} });
  api.start();
  assert.equal(api.active(), false);
  assert.equal(bar.hidden, false);
  assert.match(bar.innerHTML, /Location permission denied — Map Mode active/);
  assert.match(bar.innerHTML, /Planning only — not for navigation\./);
  assert.doesNotMatch(bar.innerHTML, /NOAA CO-OPS|WDFW/);
});

test("gps.css respects §25 12 px floor and 44 px touch targets", () => {
  const sizes = [...gpsCss.matchAll(/font-size:\s*(\d+)px/g)].map((m) => Number(m[1]));
  assert.ok(sizes.length > 0);
  for (const s of sizes) assert.ok([12, 14, 16, 20, 28].includes(s), `off-scale font size ${s}px`);
  assert.match(gpsCss, /min-height:44px/);
});
