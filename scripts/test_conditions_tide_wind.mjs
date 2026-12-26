// Unit tests for unified SalishTide & SalishWeather.formatWind (Run 2, Lane 6b).
// Run: node --test scripts/test_conditions_tide_wind.mjs
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import vm from "node:vm";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const weatherJs = fs.readFileSync(path.join(ROOT, "site", "weather.js"), "utf8");
const appJs = fs.readFileSync(path.join(ROOT, "site", "app.js"), "utf8");
const placesJs = fs.readFileSync(path.join(ROOT, "site", "places.js"), "utf8");
const todayJs = fs.readFileSync(path.join(ROOT, "site", "today.js"), "utf8");
const reconJs = fs.readFileSync(path.join(ROOT, "site", "recon.js"), "utf8");
const timeJs = fs.readFileSync(path.join(ROOT, "site", "time.js"), "utf8");

function loadWeatherAPI() {
  const noop = () => {};
  const sb = {
    window: {},
    document: { documentElement: { classList: { toggle: noop } }, addEventListener: noop, getElementById: () => null, querySelector: () => null, querySelectorAll: () => [], createElement: () => ({ setAttribute: noop, addEventListener: noop, classList: { toggle: noop, add: noop, remove: noop } }), head: { appendChild: noop }, body: { appendChild: noop } },
    navigator: { onLine: true }, localStorage: { getItem: () => null, setItem: noop }, location: { href: "https://example.test/" },
    CustomEvent: class { constructor(t, i) { this.type = t; this.detail = i && i.detail; } }, Event: class { constructor(t) { this.type = t; } },
    setTimeout, clearTimeout, setInterval, clearInterval, console
  };
  sb.window = sb; sb.window.addEventListener = noop; sb.window.dispatchEvent = noop;
  vm.runInNewContext(timeJs, sb);
  vm.runInNewContext(weatherJs, sb);
  return sb.SalishWeather;
}

test("SalishWeather.formatWind formats identically and fails closed when degraded without asOf", () => {
  const W = loadWeatherAPI();
  assert.equal(W.formatWind({ wdir: "ESE", wlo: 5, whi: 19, degraded: false }), "ESE 5–19 kt");
  assert.equal(W.formatWind({ wdir: "S", wlo: 12, whi: 12, degraded: false }), "S 12 kt");
  assert.equal(W.formatWind({ wdir: "ESE", wlo: 5, whi: 19, degraded: true, asOf: "4:10 AM" }), "ESE 5–19 kt (saved 4:10 AM)");
  assert.equal(W.formatWind({ wdir: "ESE", wlo: 5, whi: 19, degraded: true, asOf: "" }), "");
  assert.equal(W.formatWind(null), "");
});

test("app.js, places.js, today.js, and recon.js share SalishTide & SalishWeather wind SSOT", () => {
  assert.ok(appJs.includes("window.SalishTide = { at: tideAt, formatNow: formatTideNow, formatCompact: formatTideCompact, turn: tideTurn }"));
  assert.ok(placesJs.includes("window.SalishTide.at("));
  assert.equal(placesJs.includes("function tideHeightAt("), false);
  assert.equal(placesJs.includes("function seattleTide("), false);
  assert.ok(todayJs.includes("W.formatWind(w)"));
  assert.ok(todayJs.includes('addEventListener("salish:weather"'));
  assert.ok(reconJs.includes("if (r && r.degraded && !r.asOf) return;"));
  assert.ok(reconJs.includes('", gusts " + hr.gust + " kt"'));
  assert.ok(weatherJs.includes("gridSavedAt: (r[0] && r[0].__savedAt) || 0"), "hoursAt tracks per-fetch gridSavedAt");
  assert.ok(weatherJs.includes("var savedAt = d.gridSavedAt || 0;"), "hoursAt uses per-fetch freshness, not global strip state");
});
