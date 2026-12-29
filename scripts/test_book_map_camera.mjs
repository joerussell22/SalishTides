// Exercise the camera handed to MapLibre, without WebGL, network or private storage.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import vm from "node:vm";

const read = file => readFileSync(new URL("../site/" + file, import.meta.url), "utf8");
const app = read("app.js");
const start = app.indexOf("  function returnCamera(");
const end = app.indexOf("  function keepCamera(", start);
assert.ok(start >= 0 && end > start, "locate real map camera initialization");
const init = new vm.Script(app.slice(start, end), { filename: "site/app.js" });
const links = [...read("book.html").matchAll(/href="\.\/map(#map=[^"]+)"/g)].map(m => m[1]);
const home = { lat: 47.51, lon: -122.34 };
const pin = { id: "private point", lat: 47.73, lon: -122.24, notes: "private" };
const fallback = [9.2, 47.78, -122.48];

function openMap(hash, { search = "", saved = home, camera } = {}) {
  let options;
  const writes = [];
  const record = () => writes.push(true);
  const location = new Proxy({ pathname: "/map", search, hash, replace: record, assign: record },
    { set() { record(); return true; } });
  const history = { state: { stMapCamera: camera }, pushState: record, replaceState: record };
  const localStorage = { getItem: k => JSON.stringify(k === "st_home_water" ? saved : [pin]), setItem: record };
  const window = { location, history, localStorage };
  init.runInNewContext({ window, location, history, localStorage, URLSearchParams, theme: "light",
    buildBaseStyle() { return {}; }, maplibregl: { Map: class { constructor(o) { options = o; } } } });
  assert.deepEqual(writes, [], "opening the map must not rewrite the URL, history or saved water");
  assert.ok(!options.hash, "never mirror a private camera to a public URL");
  return [options.zoom, options.center[1], options.center[0]];
}

test("the four public Field Book destinations are present and distinct", () => {
  assert.equal(links.length, 4);
  assert.equal(new Set(links).size, 4);
});
for (const link of links) {
  test("Field Book opens " + link + " even with a saved Home Water", () => {
    const expected = link.slice("#map=".length).split("/").map(Number);
    assert.equal(expected.length, 3);
    assert.ok(expected.every(Number.isFinite));
    assert.deepEqual(openMap(link), expected);
  });
}

test("malformed or out-of-range public links cannot silently substitute Home Water", () => {
  for (const xyz of ["", "11//-122", "11/47/", "11/47", "x/47/-122", "11/47/-122extra",
    "11/47/-122/1", "5/47/-122", "18/47/-122", "11/91/-122", "11/47/-181", "11/NaN/-122"]) {
    assert.deepEqual(openMap("#map=" + xyz), fallback, xyz);
  }
});
test("ordinary visits, named areas and local waypoint IDs retain their own routes", () => {
  // A plain visit with no saved water frames Washington at the default 1280 × 800 viewport.
  assert.deepEqual(openMap("", { saved: null }), [6.36, 47.2983, -120.88]);
  assert.deepEqual(openMap(""), [9.2, home.lat, home.lon]);
  assert.deepEqual(openMap("", { search: "?area=edmonds" }), fallback, "leave named area resolution to places.geojson");
  assert.deepEqual(openMap("#wp=private%20point"), [12, pin.lat, pin.lon]);
  assert.deepEqual(openMap("#wp=missing"), fallback);
});
test("Back restores the matching visit before a public destination", () => {
  const camera = { path: "/map", zoom: 13, lat: 47.6, lon: -122.3, pitch: 15, bearing: 30 };
  assert.deepEqual(openMap(links[0], { camera }), [camera.zoom, camera.lat, camera.lon]);
});
