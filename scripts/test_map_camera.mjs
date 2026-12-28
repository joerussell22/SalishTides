// node --test scripts/test_map_camera.mjs
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";

const src = fs.readFileSync(new URL("../site/app.js", import.meta.url), "utf8");
const setup = src.slice(src.indexOf("  function returnCamera("), src.indexOf("  var themeBtn = null;"));
const area = src.slice(src.indexOf("  function areaSlug("), src.indexOf("  function currentState("));
const location = { pathname: "/SalishTides/map", search: "?area=point-defiance&view=seasons" };
const path = location.pathname + location.search;
const chosen = { path, lon: -122.506, lat: 47.321, zoom: 12.7, bearing: 12, pitch: 18 };
const initial = { stModes: { view: "seasons", month: 3 }, other: { id: 1 } };
const place = [-122.535, 47.307];

function open(state, deny = false) {
  const events = {}, pins = [], writes = [];
  let resolve;
  const listen = (type, fn) => { events[type] = fn; };
  const history = { state, replaceState(s, ...rest) {
    if (deny) throw Error("unavailable");
    writes.push(rest);
    history.state = structuredClone(s);
  }};
  class Map {
    constructor(options) { Object.assign(this, options); }
    on(type, fn) { listen(type, fn); }
    getCenter() { return { wrap: () => ({ lng: this.center[0], lat: this.center[1] }) }; }
    getZoom() { return this.zoom; }
    getBearing() { return this.bearing; }
    getPitch() { return this.pitch; }
    jumpTo(options) { Object.assign(this, options); }
  }
  class Marker {
    setLngLat(coords) { pins.push(Array.from(coords)); return this; }
    addTo() {}
  }
  const ctx = { URLSearchParams, location, history, theme: "dark", buildBaseStyle: () => ({}),
    maplibregl: { Map, Marker }, addEventListener: listen,
    document: { addEventListener: listen, createElement: () => ({ setAttribute() {} }) },
    fetchOnce: () => new Promise(r => { resolve = r; }) };
  ctx.window = ctx;
  vm.runInNewContext(setup + area, ctx);
  const map = ctx.map;
  const view = () => ({ path, lon: map.center[0], lat: map.center[1], zoom: map.zoom, bearing: map.bearing, pitch: map.pitch });
  const arrive = async () => {
    resolve({ features: [{ properties: { name: "Point Defiance" }, geometry: { coordinates: place } }] });
    await new Promise(setImmediate);
    assert.deepEqual(pins, [place]);
  };
  return { map, events, writes, history, view, arrive };
}

test("link click saves only to the current entry, return restores camera and still labels the pin", async () => {
  const a = open(initial);
  await a.arrive();
  assert.equal(a.map.zoom, 11.5);
  a.map.jumpTo({ center: [chosen.lon, chosen.lat], zoom: chosen.zoom, bearing: chosen.bearing, pitch: chosen.pitch });
  a.events.click({ target: { closest: sel => sel === "a[href]" } });
  assert.deepEqual(a.writes, [[""]]); // no URL argument
  assert.deepEqual(a.history.state, { ...initial, stMapCamera: chosen });
  const b = open(a.history.state);
  assert.deepEqual(b.view(), chosen);
  await b.arrive();
  assert.deepEqual(b.view(), chosen);
  b.events.pagehide();
  assert.deepEqual(b.history.state, a.history.state);
});

test("fresh and mismatched links or malformed state still honor the area", async () => {
  for (const change of [null, { path: "/map" }, { zoom: 99 }, { lat: NaN }, { lon: 190 }, { bearing: 181 }, { pitch: -2 }]) {
    const a = open(change && { stMapCamera: { ...chosen, ...change } });
    await a.arrive();
    assert.deepEqual(Array.from(a.map.center), place);
  }
});

test("a gesture before the places response wins, and blocked history cannot block leaving", async () => {
  const a = open(null, true);
  a.events.movestart({ originalEvent: {} });
  a.map.jumpTo({ center: [-122.501, 47.399] });
  await a.arrive();
  assert.deepEqual(a.map.center, [-122.501, 47.399]);
  a.events.pagehide();
  assert.equal(a.history.state, null);
});
