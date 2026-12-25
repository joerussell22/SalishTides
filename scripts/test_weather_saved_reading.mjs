// BADACTOR (bad actor run 1): a saved NWS reading is kept and replayed only if the strip can draw it.
// An empty-grid NWS reply used to be saved, replayed by unavailable(), fail again in renderStrip() and recurse without end,
// so the strip stayed blank and the marine warnings line never drew, on every load for 6 h.
// Run: node --test scripts/test_weather_saved_reading.mjs
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import vm from "node:vm";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const weatherJs = fs.readFileSync(path.join(ROOT, "site", "weather.js"), "utf8");
const timeJs = fs.readFileSync(path.join(ROOT, "site", "time.js"), "utf8");

function load(store = {}) {
  const noop = () => {};
  const sb = {
    window: {},
    document: { documentElement: { classList: { toggle: noop } }, addEventListener: noop, getElementById: () => null, querySelector: () => null, querySelectorAll: () => [], createElement: () => ({ setAttribute: noop, addEventListener: noop, classList: { toggle: noop, add: noop, remove: noop } }), head: { appendChild: noop }, body: { appendChild: noop } },
    navigator: { onLine: true },
    localStorage: { getItem: (k) => (k in store ? store[k] : null), setItem: (k, v) => { store[k] = String(v); } },
    location: { href: "https://example.test/" },
    CustomEvent: class { constructor(t, i) { this.type = t; this.detail = i && i.detail; } }, Event: class { constructor(t) { this.type = t; } },
    setTimeout, clearTimeout, setInterval, clearInterval, console
  };
  sb.window = sb; sb.window.addEventListener = noop; sb.window.dispatchEvent = noop;
  vm.runInNewContext(timeJs, sb);
  vm.runInNewContext(weatherJs, sb);
  return sb.SalishWeather;
}

function layer(value, hours = 72) {
  const start = new Date(Date.now() - 2 * 3600000).toISOString().replace(/\.\d+Z$/, "+00:00");
  return { uom: "wmoUnit:km_h-1", values: value == null ? [] : [{ validTime: start + "/PT" + hours + "H", value }] };
}
function grid(withWind) {
  return { windSpeed: withWind ? layer(20) : layer(null), windGust: layer(30), windDirection: layer(200), probabilityOfPrecipitation: layer(40), temperature: layer(8), skyCover: layer(50), maxTemperature: layer(10), minTemperature: layer(4) };
}

test("a reading the strip can draw is usable; empty grids, missing parts and junk are not", () => {
  const W = load();
  assert.equal(W.usableReading({ props: { gridId: "SEW" }, grid: grid(true) }), true);
  assert.equal(W.usableReading({ props: { gridId: "SEW" }, grid: grid(false) }), false, "empty windSpeed layer (NWS outage shape)");
  for (const junk of [null, undefined, "x", 1, [], {}, { props: {} }, { grid: grid(true) }, { props: "x", grid: grid(true) }, { props: {}, grid: "x" },
    { props: {}, grid: { windSpeed: { values: [{ validTime: 5, value: 1 }] } } }]) {
    assert.equal(W.usableReading(junk), false, JSON.stringify(junk));
  }
});

test("source: renderStrip's no-days path never replays the saved copy, and the store's door uses the same check", () => {
  assert.match(weatherJs, /return unavailable\(false, true\); \}/, "renderStrip must call unavailable(false, true) when it has no days");
  assert.match(weatherJs, /function unavailable\(canada, noSaved\)/);
  assert.match(weatherJs, /var last = noSaved \? null : readLast\(\);/);
  assert.match(weatherJs, /function writeLast\(key, d, t\) \{\n\s+if \(!usableReading\(d\)\) return;/);
  assert.match(weatherJs, /return last && freshEnough\(last\.t\) && usableReading\(last\.d\) \? last : null;/);
});

test("freshEnough: a saved time in the future is not fresh (it would never expire)", () => {
  const src = weatherJs.match(/function freshEnough\(t\) \{[^\n]*\}/)[0];
  const MAX_AGE = 6 * 3600000;
  const freshEnough = vm.runInNewContext("(" + src.replace("function freshEnough", "function") + ")", { MAX_AGE, Date });
  const now = Date.now();
  assert.equal(freshEnough(now - 60000), true);
  assert.equal(freshEnough(now - MAX_AGE - 60000), false);
  assert.equal(freshEnough(now + 3600000), false, "future");
  assert.equal(freshEnough(9e15), false, "far future");
  for (const bad of [0, -1, null, undefined, "123", NaN]) assert.equal(freshEnough(bad), false, String(bad));
});
