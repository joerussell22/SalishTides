// My Water's coordinates and GPX file (site/my-water.js). Run: node --test scripts/test_my_water.mjs
import assert from "node:assert/strict";
import fs from "node:fs";
import test from "node:test";
import vm from "node:vm";

const js = fs.readFileSync(new URL("../site/my-water.js", import.meta.url), "utf8"), window = {};
vm.runInNewContext(js, { window });
const { gpx, ddm } = window.SalishMyWater;

test("coordinates read in degrees and decimal minutes, and minutes never show as 60", () => {
  assert.equal(ddm(47.6812, -122.4085), "47° 40.872' N 122° 24.510' W");
  assert.equal(ddm(47.999999, -122.0000001), "48° 00.000' N 122° 00.000' W");
});

test("GPX 1.1: every pin once, in schema order, escaped, with the planning line; unusable rows are left out", () => {
  const out = gpx([{ id: "a", name: 'Tom & "Jo" <1>', lat: 47.5, lon: -122.25, t: "2026-12-25T10:00:00Z", notes: "rip\u0007 line" }, { id: "b", name: "B", lat: 48, lon: -123 }, { id: "c", name: "bad", lat: null, lon: 1 }], "2026-12-25T12:00:00.000Z");
  assert.match(out, /<gpx version="1\.1" creator="SalishTides" xmlns="http:\/\/www\.topografix\.com\/GPX\/1\/1">/);
  assert.ok(out.includes('<wpt lat="47.500000" lon="-122.250000"><time>2026-12-25T10:00:00.000Z</time><name>Tom &amp; &quot;Jo&quot; &lt;1&gt;</name><desc>rip line · Planning only, not navigation.</desc></wpt>'));
  assert.equal(out.match(/<wpt /g).length, 2);
});

test("this page sends nothing: its only request is the NOAA station list", () => {
  assert.deepEqual(js.match(/fetch\([^)]*\)/g), ['fetch("./data/predictions.json")']);
  assert.equal(/sendBeacon|XMLHttpRequest|<form/.test(js), false);
});

test("the page says what is true today: saved on this device (AO-035), never only on it while the map's pin card asks NWS for weather (#236)", () => {
  const html = fs.readFileSync(new URL("../site/my-water.html", import.meta.url), "utf8");
  assert.ok(html.includes(">Saved on this device<"));
  assert.doesNotMatch(html, /only on this device|never leaves/i);
});
