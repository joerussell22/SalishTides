// One wind reading, one answer everywhere (EVOLVE HONESTY AUDIT 1, lane H3). Before this, four readers each kept a
// freshness number of their own: Home and the weather strip said stale at 2 h, the map's wind markers at 3 h, so the
// same reading was "From SE 15.6 kt" on its marker and "stale" in the strip. The window now lives in the feed
// (live_obs.json `stale_after_h`, written by fetch_live_obs.py and passed on by boot.json) and no reader has a number.
// Run: node --test scripts/test_wind_consistency.mjs
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import vm from "node:vm";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const read = (p) => fs.readFileSync(path.join(ROOT, p), "utf8").replace(/\r\n/g, "\n");
const appJs = read("site/app.js"), weatherJs = read("site/weather.js"), homeJs = read("site/home.js"), bootPy = read("scripts/fetch_boot.py");
const mountWind = appJs.slice(appJs.indexOf("  function mountWind(obs) {"), appJs.indexOf("  // ---- moon"));
const pulseFacts = bootPy.slice(bootPy.indexOf("def pulse_facts("), bootPy.indexOf("def main():"));
const pulseWind = pulseFacts.slice(pulseFacts.indexOf("    wind = nearest("), pulseFacts.indexOf("    return out"));

function loadWeatherAPI() {
  const noop = () => {};
  const sb = {
    window: {},
    document: { documentElement: { classList: { toggle: noop } }, addEventListener: noop, getElementById: () => null, querySelector: () => null, querySelectorAll: () => [], createElement: () => ({ setAttribute: noop, addEventListener: noop,
      classList: { toggle: noop, add: noop, remove: noop } }), head: { appendChild: noop }, body: { appendChild: noop } },
    navigator: { onLine: true }, localStorage: { getItem: () => null, setItem: noop }, location: { href: "https://example.test/" },
    CustomEvent: class { constructor(t, i) { this.type = t; this.detail = i && i.detail; } }, Event: class { constructor(t) { this.type = t; } },
    setTimeout, clearTimeout, setInterval, clearInterval, console
  };
  sb.window = sb; sb.window.addEventListener = noop; sb.window.dispatchEvent = noop;
  vm.runInNewContext(read("site/time.js"), sb);
  vm.runInNewContext(weatherJs, sb);
  return sb.SalishWeather;
}

test("no reader keeps a freshness number of its own: each one reads the feed's stale_after_h", () => {
  assert.ok(mountWind.length > 200, "the wind marker mount is found in app.js");
  // The map's wind markers read the field with the same expression as the strip (SalishWeather.windStaleMs) and fail closed without it.
  assert.match(mountWind, /var winMs = typeof obs\.stale_after_h === "number" && isFinite\(obs\.stale_after_h\) && obs\.stale_after_h > 0 \? obs\.stale_after_h \* HOUR : 0;/);
  assert.match(mountWind, /var stale = !isFinite\(obsMs\) \|\| !\(winMs > 0\) \|\| Date\.now\(\) - obsMs > winMs \|\| \(isFinite\(builtMs\) && obsMs > builtMs\);/);
  assert.doesNotMatch(appJs, /WIND_STALE_MS/, "app.js no longer carries its own 3 h window");
  assert.doesNotMatch(mountWind, /\d\s*\*\s*HOUR/, "no hours of its own in the marker mount");
  // The weather strip.
  assert.match(weatherJs, /function windStaleMs\(data\) \{\s*var h = data && data\.stale_after_h;\s*return typeof h === "number" && isFinite\(h\) && h > 0 \? h \* HOUR : 0;\s*\}/);
  assert.match(weatherJs, /var winMs = windStaleMs\(data\);/);
  assert.match(weatherJs, /stale: !\(winMs > 0\) \|\| ageMs > winMs/);
  assert.doesNotMatch(weatherJs, /WIND_STALE_MS/, "weather.js no longer carries its own 2 h window");
  // Home's pulse bar, which reads the copy boot.json passes on.
  assert.match(homeJs, /var window_ = w && w\.stale_after_h;/);
  assert.match(homeJs, /!\(typeof window_ === "number" && isFinite\(window_\) && window_ > 0\) \|\| !isFinite\(seen\) \|\| now - seen > window_ \* HOUR\s*\|\| \(isFinite\(builtMs\) && builtMs > 0 && seen > builtMs\)\) return null;/);
  assert.match(homeJs, /w = wind\(ok \? pulse : null, now, generated\);/, "Home passes boot.json's own build time to the wind rule");
  // The collector side: boot.json copies the wind feed's number; it keeps none.
  assert.ok(pulseWind.length > 200, "the wind block is found in pulse_facts");
  assert.match(pulseWind, /hours = stale_after_h\(obs\)/);
  assert.match(pulseWind, /if hours > 0 and .*now - seen <= dt\.timedelta\(hours=hours\):/);
  assert.match(pulseWind, /"stale_after_h": hours\}/);
  assert.doesNotMatch(pulseWind, /timedelta\(hours=\d/, "fetch_boot.py's wind block keeps no hours of its own");
});

test("the map's wind marker and the strip read a window the same way (the strip's reader, on feeds of every shape)", () => {
  const W = loadWeatherAPI(), HOUR = 3600000;
  // What app.js's mountWind computes, written as it writes it (mountWind always receives the parsed feed object).
  const markerWindow = (obs) => typeof obs.stale_after_h === "number" && isFinite(obs.stale_after_h) && obs.stale_after_h > 0 ? obs.stale_after_h * HOUR : 0;
  for (const h of [2, 3, 0.5, 0, -1, NaN, Infinity, undefined, null, "2"]) {
    const feed = { stale_after_h: h };
    assert.equal(markerWindow(feed), W.windStaleMs(feed), "stale_after_h: " + String(h));
  }
  assert.equal(markerWindow({}), W.windStaleMs({}));
});

test("one reading prints one speed: whole knots on the strip, on the map's wind marker and on Home", () => {
  const W = loadWeatherAPI();
  // Point Wells (46120) as NDBC reported it on 2026-12-25 19:50Z: 8.0 m/s, stored by fetch_live_obs.py as 15.6 kt.
  const obs = W.pickWindObs({ stale_after_h: 2, stations: { "46120": { name: "Point Wells WA (UW buoy)", lat: 47.761, lon: -122.397, status: "ok",
    observed_utc: "2026-12-25T20:40:00Z", wind_dir_deg: 140, wind_kt: 15.6, gust_kt: null } } }, 47.76, -122.40, Date.parse("2026-12-25T20:50:00Z"));
  assert.match(W.windObsHTML(obs).text, /^SE 16 kt \(/, "the strip rounds, as it always did");
  // The marker card rounds the same way and gives the gust its unit (recon.js already prints "gusts N kt").
  assert.match(mountWind, /var kt = Math\.round\(s\.wind_kt\), gust = s\.gust_kt != null \? Math\.round\(s\.gust_kt\) : null;/);
  assert.match(mountWind, /kt \+ " kt" \+ \(gust != null \? ", gusts " \+ gust \+ " kt" : ""\)/);
  assert.match(mountWind, /" \+ kt \+ " kt" \+ \(gust != null \? ", gusts " \+ gust \+ " kt" : ""\) : ", live wind unavailable"\)\);/);
  assert.doesNotMatch(mountWind, /s\.wind_kt \+ " kt"/, "the stored tenth of a knot is never printed as if it were measured");
  assert.doesNotMatch(mountWind, /" \+ s\.gust_kt\b/, "no gust without its unit");
  assert.match(homeJs, /Math\.round\(w\.kt\) \+ " kt"/, "Home rounds too");
});

test("the forecast panel calls a reading live only inside its window; after it, the marker card's own words", () => {
  assert.match(weatherJs, /'\">' \+ \(obs\.stale \? "Stale wind reading: " : "Live wind: "\) \+ '<b>'/);
  assert.match(mountWind, /\(stale && isFinite\(obsMs\) \? "Stale wind reading" : "Wind reading unavailable"\)/, "the phrase already used by the marker card");
});
