// Zero-dependency tests for Run 2 Lane 10b: card/drawer retries & online recovery.
// Run: node --test scripts/test_drawer_states.mjs
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const read = (p) => fs.readFileSync(path.join(ROOT, p), "utf8");
const appJs = read("site/app.js");
const reportsJs = read("site/reports.js");
const rigsJs = read("site/rigs.js");
const speciesJs = read("site/species.js");
const runsJs = read("site/runs.js");
const borderJs = read("site/border.js");

test("app.js NO DATA Back to now uses SalishTime.set(null) and scopes click handler to [data-st-nodata]", () => {
  assert.ok(appJs.includes("No NOAA current prediction is loaded for this station right now."));
  assert.ok(appJs.includes('data-st-nodata="1"'));
  assert.ok(appJs.includes('closest("[data-st-nodata] [data-st-retry]")'));
  assert.ok(appJs.includes("window.SalishTime.set(null)"));
  assert.equal(appJs.includes("SalishTime.reset"), false, "SalishTime has no reset() method");
  assert.ok(appJs.includes('addEventListener("salish:online"'));
});

test("reports/rigs/species/runs/border recover from failures and keep §25 copy", () => {
  assert.equal(reportsJs.includes("<small>Loading…</small>"), false, "no stuck Loading… before details load");
  assert.ok(reportsJs.includes("WDFW creel reports ↗"));
  assert.ok(reportsJs.includes('addEventListener("salish:online"'));
  assert.ok(rigsJs.includes("loadFailed = true;"));
  assert.ok(speciesJs.includes("Species guide unavailable right now"));
  assert.ok(runsJs.includes('addEventListener("salish:online"'));
  assert.ok(borderJs.includes("Planning only — not for navigation."));
  assert.equal(borderJs.includes("Display only, not for navigation."), false);
});
