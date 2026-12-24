// Zero-dependency unit tests for Run 2 Lane 5: What's hot + Runs + unified chevrons.
// Run: node --test scripts/test_hot_runs.mjs
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import vm from "node:vm";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const indexHtml = fs.readFileSync(path.join(ROOT, "site", "map.html"), "utf8"); // the map shell: it moved from index.html to map.html when Home took / (Run 3 Z1a)
const discoverJs = fs.readFileSync(path.join(ROOT, "site", "discover.js"), "utf8");
const reportsJs = fs.readFileSync(path.join(ROOT, "site", "reports.js"), "utf8");
const todayJs = fs.readFileSync(path.join(ROOT, "site", "today.js"), "utf8");
const runsJs = fs.readFileSync(path.join(ROOT, "site", "runs.js"), "utf8");
const timeJs = fs.readFileSync(path.join(ROOT, "site", "time.js"), "utf8");
const siteRuns = JSON.parse(fs.readFileSync(path.join(ROOT, "site", "data", "runs.json"), "utf8"));

function loadToday() {
  const noopEl = {
    innerHTML: "", textContent: "", hidden: false, className: "",
    style: { setProperty() {} }, dataset: {},
    classList: { toggle() {}, add() {}, remove() {}, contains() { return false; } },
    addEventListener() {}, setAttribute() {}, querySelector() { return null; },
    querySelectorAll() { return []; }, appendChild() {}, insertBefore() {}, remove() {},
  };
  const ctx = {
    console, Date, Math, Object, Array, String, Number, RegExp, Promise, Intl,
    setInterval() { return 1; }, clearInterval() {}, setTimeout() { return 1; },
    window: null, addEventListener() {},
    document: {
      hidden: false, head: { appendChild() {} }, body: { appendChild() {} },
      getElementById() { return noopEl; }, querySelector() { return noopEl; },
      querySelectorAll() { return []; }, createElement() { return Object.assign({}, noopEl); },
      addEventListener() {},
    },
    localStorage: { getItem() { return null; }, setItem() {} },
  };
  ctx.window = ctx;
  vm.runInNewContext(timeJs, ctx, { filename: "site/time.js" });
  vm.runInNewContext(todayJs, ctx, { filename: "site/today.js" });
  return ctx.SalishToday;
}

test("unified in-app chevron ▸ across New here?, What's hot today, and Latest catch reports", () => {
  assert.ok(discoverJs.includes('"New here? 6 things ▸"'), "welcome pill uses ▸");
  assert.ok(indexHtml.includes('<span class="hot-chev" aria-hidden="true">▸</span>'), "What's hot toggle uses ▸");
  assert.equal(indexHtml.includes('id="hotToggle"') && indexHtml.includes("M9 6l6 6-6 6"), false, "hotToggle no longer uses mismatched SVG › chevron");
  assert.ok(reportsJs.includes('<span class="cr-chev" aria-hidden="true">▸</span>'), "Latest catch reports button uses ▸");
});

test("every What's hot card kind resolves a real https:// source URL and honest tag", () => {
  const { cardSource } = loadToday();
  const report = cardSource({ kind: "report", url: "https://wdfw.wa.gov/fishing/reports/creel/puget-sound" });
  assert.equal(report.label, "WDFW creel");
  assert.ok(report.url.startsWith("https://wdfw.wa.gov/"));

  const hatch = cardSource({ kind: "hatch", h: { url: "https://data.wa.gov/d/9q4e-xhag" } });
  assert.equal(hatch.label, "WDFW hatchery counts");
  assert.equal(hatch.url, "https://data.wa.gov/d/9q4e-xhag");

  const lake = cardSource({ kind: "lake", lake: { url: "https://wdfw.wa.gov/fishing/reports/stocking/trout-plants" } });
  assert.equal(lake.label, "WDFW fish plants");
  assert.ok(lake.url.startsWith("https://"));

  const slack = cardSource({ kind: "slack", slack: { id: "PUG1509" } });
  assert.equal(slack.label, "NOAA currents");
  assert.equal(slack.url, "https://tidesandcurrents.noaa.gov/noaacurrents/Predictions?id=PUG1509");

  for (const r of siteRuns.runs) {
    const src = cardSource({ kind: "run", run: r, sources: r.sources });
    assert.ok(src && src.url.startsWith("https://"), `${r.id} has a real https source URL`);
    assert.ok(src.label.includes("run timing"), `${r.id} labels run timing honestly`);
  }
});

test("What's hot and Runs cross-link cleanly and follow §25.1 type sizes and §25.3 copy rules", () => {
  assert.ok(todayJs.includes('id="hotRunsBtn"'), "What's hot links directly to Run calendar");
  assert.ok(todayJs.includes('data-open-runs="1"'), "What's hot empty state links to Run calendar");
  assert.ok(runsJs.includes('data-hot-view="1"'), "Runs links back to What's hot");
  assert.equal(runsJs.includes("guides, magazines &amp; forums"), false, "Runs footer avoids outlet list in body text");

  const allowed = new Set([12, 14, 16, 20, 28]);
  for (const m of todayJs.matchAll(/font-size:\s*([0-9.]+)px/g)) {
    const px = Number(m[1]);
    assert.ok(allowed.has(px), `today.js font-size ${px}px must be in §25 scale`);
  }
});
