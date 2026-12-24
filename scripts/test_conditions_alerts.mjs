// Unit tests for unified NWS alerts & clock formatting (Run 2, Lane 6a).
// Run: node --test scripts/test_conditions_alerts.mjs
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import vm from "node:vm";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const weatherJs = fs.readFileSync(path.join(ROOT, "site", "weather.js"), "utf8");
const appJs = fs.readFileSync(path.join(ROOT, "site", "app.js"), "utf8");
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

test("SalishWeather.normalizeAlerts deduplicates, ranks by severity, and drops expired/non-Actual", () => {
  const W = loadWeatherAPI();
  const now = Date.parse("2026-12-24T12:00:00Z");
  const out = W.normalizeAlerts([
    { id: "1", status: "Actual", event: "Small Craft Advisory", ends: "2026-12-25T10:00:00Z" },
    { id: "2", status: "Actual", event: "Gale Warning", ends: "2026-12-24T14:00:00Z" },
    { id: "3", status: "Actual", event: "Storm Warning", ends: "2026-12-24T15:00:00Z" },
    { id: "4", status: "Actual", event: "Storm Warning", ends: "2026-12-24T15:00:00Z" },
    { id: "5", status: "Actual", event: "Gale Warning", ends: "2026-12-24T11:00:00Z" },
    { id: "6", status: "Test", event: "Hurricane Warning", ends: "2026-12-24T18:00:00Z" }
  ], now, true);
  assert.deepEqual(Array.from(out, (a) => a.event), ["Storm Warning", "Gale Warning", "Small Craft Advisory"]);
});

test("weather.js pt() keeps clock time, external links carry ↗, and app.js syncs #alertRow", () => {
  assert.equal(weatherJs.includes("o.hour === undefined && o.minute === undefined"), false);
  assert.ok(weatherJs.includes("if (o.dateOnly) return wd;"));
  assert.ok(weatherJs.includes("weather.gov ↗</a>"));
  assert.ok(weatherJs.includes("weather.gov/sew ↗</a>"));
  assert.ok(appJs.includes("renderAlertsRow(d.alerts || [], { failed: !!d.alertsFailed"));
});
