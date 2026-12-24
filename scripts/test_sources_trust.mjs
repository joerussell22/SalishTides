// Zero-dependency unit tests for Lane 10 (Sources & Trust, Issue #67).
// Run: node --test scripts/test_sources_trust.mjs
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import vm from "node:vm";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

function loadRecon() {
  const src = fs.readFileSync(path.join(ROOT, "site", "recon.js"), "utf8");
  const ctx = {
    console, Date, Math, Object, Array, String, Number, RegExp, Promise, setTimeout, clearTimeout,
    document: { createElement: () => ({}), head: { appendChild: () => {} } },
    window: null,
  };
  ctx.window = ctx;
  vm.runInNewContext(src, ctx, { filename: "site/recon.js" });
  return ctx.SalishRecon;
}

test("SalishRecon.sourceTag derives honest tags from hostnames and never overclaims", () => {
  const { sourceTag } = loadRecon();
  assert.equal(sourceTag({ url: "https://wdfw.wa.gov/fishing/regulations", kind: "agency" }), "WDFW");
  assert.equal(sourceTag({ url: "https://wdfw.medium.com/its-time-to-think-pink-salmon-2fc151048c77", kind: "agency" }), "WDFW blog");
  assert.equal(sourceTag({ url: "https://tidesandcurrents.noaa.gov/", kind: "agency" }), "NOAA");
  assert.equal(sourceTag({ url: "https://www.weather.gov/sew/", kind: "agency" }), "NWS");
  assert.equal(sourceTag({ url: "https://waterdata.usgs.gov/monitoring-location/USGS-12134500/", kind: "agency" }), "USGS");
  assert.equal(sourceTag({ url: "https://www.eregulations.com/washington/fishing/marine-area-10", kind: "agency" }), "WA Pamphlet");
  assert.equal(sourceTag({ url: "https://www.quinaultindiannation.com/", kind: "agency" }), "Tribal");
  assert.equal(sourceTag({ url: "https://www.sportfishingbc.com/threads/test.1/", kind: "forum" }), "Forum");
  assert.equal(sourceTag({ url: "https://example.com/blog", kind: "agency" }), "Article");
  assert.equal(sourceTag({ url: "https://example.com/guide", kind: "guide" }), "Guide");
});

test("site/tap.js WDFW Marine Area URLs use live /fishing/locations/marine-areas/ paths (no 404 MarineArea/100XX)", () => {
  const tapSrc = fs.readFileSync(path.join(ROOT, "site", "tap.js"), "utf8");
  assert.equal(/wdfw\.wa\.gov\/fishing\/washington\/MarineArea\//.test(tapSrc), false);
  assert.ok(tapSrc.includes("https://wdfw.wa.gov/fishing/locations/marine-areas/seattle-bremerton-area"));
  assert.ok(tapSrc.includes("https://wdfw.wa.gov/fishing/locations/marine-areas/lapush"));
});

test("no misleading 'angler consensus' tag or stale 2021 season dates remain", () => {
  for (const name of fs.readdirSync(path.join(ROOT, "site"))) {
    if (!name.endsWith(".js") || name === "sw.js") continue;
    const text = fs.readFileSync(path.join(ROOT, "site", name), "utf8");
    assert.equal(/angler consensus/i.test(text), false, `${name} must not use 'angler consensus'`);
  }
  for (const name of fs.readdirSync(path.join(ROOT, "data", "hotspots"))) {
    if (!name.endsWith(".json")) continue;
    const text = fs.readFileSync(path.join(ROOT, "data", "hotspots", name), "utf8");
    assert.equal(/2021 season opened May 1|opened May 1 in the guide/i.test(text), false, `${name} must not hardcode stale season dates`);
  }
});
