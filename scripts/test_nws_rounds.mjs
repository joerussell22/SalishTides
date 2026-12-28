// SCRUB S1 (#152): the NWS strip / spot card must not wait on requests that don't need each other.
// It used to send /points, then the grid and up to five marine-zone probes one at a time, then the
// zone forecast, then the alerts: 6 rounds in a row for a Kingston launch, so "Wind loading" and
// an empty conditions pill held for about 5 s after the map was ready even on a good line.
// This test counts NWS round trips: every request in flight is answered together, once per round.
// Run: node --test scripts/test_nws_rounds.mjs
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import vm from "node:vm";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const weatherJs = fs.readFileSync(path.join(ROOT, "site", "weather.js"), "utf8");
const timeJs = fs.readFileSync(path.join(ROOT, "site", "time.js"), "utf8");

// The test (only) adds one line before the IIFE closes to reach the two loaders.
const hooked = weatherJs.replace(/\}\)\(\);\s*$/, "window.__nws = { loadDaily: loadDaily, loadHourly: loadHourly };\n})();");

function sandbox(answer) {
  const noop = () => {};
  const pending = [], urls = [];
  const sb = {
    document: { documentElement: { classList: { toggle: noop } }, addEventListener: noop, getElementById: () => null, querySelector: () => null, querySelectorAll: () => [], createElement: () => ({ setAttribute: noop, addEventListener: noop, classList: { toggle: noop, add: noop, remove: noop } }), head: { appendChild: noop }, body: { appendChild: noop } },
    navigator: { onLine: true }, localStorage: { getItem: () => null, setItem: noop }, location: { href: "https://example.test/" },
    CustomEvent: class { constructor(t, i) { this.type = t; this.detail = i && i.detail; } }, Event: class { constructor(t) { this.type = t; } },
    AbortController, setTimeout, clearTimeout, setInterval: noop, clearInterval: noop, console,
    fetch: (url) => new Promise((resolve) => { urls.push(url); pending.push({ url, resolve }); })
  };
  sb.window = sb; sb.addEventListener = noop; sb.dispatchEvent = noop;
  vm.runInNewContext(timeJs, sb);
  vm.runInNewContext(hooked, sb);
  async function settle() { for (let i = 0; i < 20; i++) await new Promise((r) => setImmediate(r)); }
  async function run(p) {
    let done = false, out, err;
    p.then((v) => { done = true; out = v; }, (e) => { done = true; err = e; });
    let rounds = 0;
    await settle();
    while (!done && pending.length) {
      rounds++;
      pending.splice(0).forEach(({ url, resolve }) => resolve({ ok: true, status: 200, json: () => Promise.resolve(answer(url)) }));
      await settle();
    }
    if (err) throw err;
    return { rounds, out, urls };
  }
  return { api: sb.__nws, run };
}

// A launch on land at Kingston: /points has a land forecast zone, so the marine zone is probed.
// Only the third probe (lon + 0.07) is on the water, as on the live API for 47.8,-122.5.
function kingston(url) {
  if (url.includes("/points/")) return { properties: { forecastGridData: "https://api.weather.gov/gridpoints/SEW/121,78", forecastZone: "https://api.weather.gov/zones/forecast/WAZ558" } };
  if (url.includes("/gridpoints/")) return { properties: { windSpeed: { uom: "wmoUnit:km_h-1", values: [] } } };
  if (url.includes("/zones?type=marine")) return { features: url.includes(",-122.4300") ? [{ properties: { id: "PZZ135" } }] : [] };
  if (url.includes("/zones/forecast/PZZ135/forecast")) return { properties: { periods: [] } };
  if (url.includes("/zones/forecast/PZZ135")) return { properties: { name: "Puget Sound and Hood Canal" } };
  if (url.includes("/alerts/active")) return { features: [{ properties: { event: "Small Craft Advisory", status: "Actual", ends: "2099-01-01T00:00:00Z" } }] };
  throw new Error("unexpected " + url);
}

test("loadDaily for a land launch: 3 NWS rounds, same zone, same alerts", async () => {
  const { api, run } = sandbox(kingston);
  const { rounds, out, urls } = await run(api.loadDaily(47.8, -122.5));
  assert.equal(rounds, 3, "points -> grid + zone probes + point alerts -> zone forecast + name + zone alerts");
  assert.equal(out.zone, "PZZ135", "first probe in order that names a zone");
  assert.equal(out.zoneName, "Puget Sound and Hood Canal");
  assert.equal(out.alerts.length, 1);
  assert.equal(out.alerts[0].event, "Small Craft Advisory");
  assert.ok(urls.includes("https://api.weather.gov/alerts/active/zone/PZZ135"));
  assert.ok(urls.includes("https://api.weather.gov/alerts/active?point=47.8000,-122.5000"));
});

test("probe order still decides the zone when two probes hit", async () => {
  const { api, run } = sandbox((url) => {
    if (url.includes("/zones?type=marine")) {
      if (url.includes(",-122.5700")) return { features: [{ properties: { id: "PZZ134" } }] };
      if (url.includes(",-122.4300")) return { features: [{ properties: { id: "PZZ135" } }] };
      return { features: [] };
    }
    return kingston(url.replace("PZZ134", "PZZ135"));
  });
  const { out } = await run(api.loadDaily(47.8, -122.5));
  assert.equal(out.zone, "PZZ134", "the west probe comes before the east probe, as before");
});

test("loadHourly for a point on the water (zone straight from /points): 2 rounds", async () => {
  const { api, run } = sandbox((url) => {
    if (url.includes("/points/")) return { properties: { forecastGridData: "https://api.weather.gov/gridpoints/SEW/121,78", forecastZone: "https://api.weather.gov/zones/forecast/PZZ135" } };
    return kingston(url);
  });
  const { rounds, out, urls } = await run(api.loadHourly(47.9, -122.45));
  assert.equal(rounds, 2);
  assert.equal(out.zone, "PZZ135");
  assert.equal(urls.filter((u) => u.includes("zones?type=marine")).length, 0, "no probes when /points names a marine zone");
});

test("Canada: nothing is sent to NWS", async () => {
  const sb = sandbox(kingston);
  let sent = null;
  await assert.rejects(async () => { const r = await sb.run(sb.api.loadDaily(49.3, -123.2)); sent = r.urls; }, (e) => e.canada === true);
  await assert.rejects(async () => { await sb.run(sb.api.loadHourly(49.3, -123.2)); }, (e) => e.canada === true);
  assert.equal(sent, null);
});
