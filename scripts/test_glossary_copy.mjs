// Zero-dependency unit tests for DESIGN.md §25.11 canonical glossary & copy sweep.
// Run: node --test scripts/test_glossary_copy.mjs
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import vm from "node:vm";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const designMd = fs.readFileSync(path.join(ROOT, "DESIGN.md"), "utf8");
const conditionsJs = fs.readFileSync(path.join(ROOT, "site", "conditions.js"), "utf8");
const guidesHtml = fs.readFileSync(path.join(ROOT, "site", "charters.html"), "utf8");
const sponsorsHtml = fs.readFileSync(path.join(ROOT, "site", "sponsors.html"), "utf8");
const supportJs = fs.readFileSync(path.join(ROOT, "site", "support.js"), "utf8");
const affiliateJs = fs.readFileSync(path.join(ROOT, "site", "affiliate.js"), "utf8");

test("DESIGN.md §25.11 documents the canonical glossary and copy tone rules", () => {
  assert.ok(designMd.includes("### 25.11 Canonical glossary & copy consistency"));
  assert.ok(designMd.includes("**Marine Area 10**"));
  assert.ok(designMd.includes("**MA 10**"));
  assert.ok(designMd.includes("Planning only — not for navigation."));
  assert.ok(designMd.includes("Sources (N)"));
});

test("site/conditions.js follows §25.1 12px floor, §25.9 external ↗, and nautical nm units", () => {
  const allowed = new Set([12, 14, 16, 20, 28]);
  for (const m of conditionsJs.matchAll(/font-size:\s*([0-9.]+)px/g)) {
    const px = Number(m[1]);
    assert.ok(px >= 12, `sub-12px font-size found in conditions.js: ${px}px`);
    assert.ok(allowed.has(px), `off-scale font-size found in conditions.js: ${px}px`);
  }
  assert.ok(conditionsJs.includes("USGS gauge ↗"), "USGS gauge external link has ↗");
  assert.ok(conditionsJs.includes("WDFW dataset ↗"), "WDFW dataset external link has ↗");
  assert.ok(conditionsJs.includes("WDFW counts ↗"), "WDFW counts external link has ↗");
  assert.ok(conditionsJs.includes("DART ↗"), "DART external link has ↗");
  assert.ok(conditionsJs.includes("Source ↗"), "sea temp source link has ↗");
  assert.equal(conditionsJs.includes(" km away"), false, "saltwater sea-temp uses nm, not km");
  assert.ok(conditionsJs.includes(' + " nm"'), "saltwater sea-temp displays nm");
});

test("directory pages use canonical safety line, honest empty state, and remove placeholder jargon", () => {
  assert.ok(guidesHtml.includes("Planning only — not for navigation."));
  assert.ok(guidesHtml.includes("Guide &amp; charter directory"), "guides eyebrow does not imply listings exist");
  const guidesJs = fs.readFileSync(path.join(ROOT, "site", "guides.js"), "utf8");
  for (const src of [guidesHtml, guidesJs]) {
    assert.ok(src.includes("No verified guides or charters listed yet"), "the empty directory never implies an available trip");
    assert.ok(src.includes("Standard listings are free, and we check each operator’s credentials"), "free listings still require review");
  }
  assert.match(guidesHtml, /from the bank[\s\S]*own boat[\s\S]*local guide aboard/);
  assert.ok(guidesHtml.includes('href="https://wdfw.wa.gov/licenses/commercial/fishing-charter-guide-requirements"'), "prospective guides can check Washington requirements");
  assert.ok(sponsorsHtml.includes("Planning only — not for navigation."));
  assert.equal(sponsorsHtml.includes("Sponsor tiers (placeholder)"), false, "no placeholder jargon in heading");
  assert.equal(sponsorsHtml.includes(">Placeholder<"), false, "no Placeholder badge text");
});

test("support.js and affiliate.js follow §25.9 external ↗ and Paid link disclosure", () => {
  assert.equal(supportJs.includes('esc(LABEL) + "</a>"'), false, "every external PayPal link carries ↗");
  assert.ok(affiliateJs.includes("Paid link · "), "affiliate disclosure includes Paid link tag");
});

test("Run 2 Lane 12: unified ▸ in-app chevrons, canonical Marine Area / Place copy, and ↗ external-only links", () => {
  const read = (p) => fs.readFileSync(path.join(ROOT, "site", p), "utf8");
  const mapHtml = read("map.html");
  const appJs = read("app.js");
  const borderJs = read("border.js");
  const discoverJs = read("discover.js");
  const hotspotsJs = read("hotspots.js");
  const overlaysJs = read("overlays.js");
  const placesJs = read("places.js");
  const reconJs = read("recon.js");
  const reportsJs = read("reports.js");
  const rigsJs = read("rigs.js");
  const runsJs = read("runs.js");

  // 1. Unified ▸ chevron on Layers and Search in-app sheet openers (no › U+203A)
  assert.ok(mapHtml.includes('id="lyWxBtn"><span>7-day forecast</span><span class="ly-chev" aria-hidden="true">▸</span>'), "7-day forecast uses ▸");
  assert.ok(borderJs.includes('Crossing rules <span aria-hidden="true">▸</span>'), "Crossing rules uses ▸");
  assert.equal(discoverJs.includes('class="ds-chev" aria-hidden="true">›<'), false, "Search rows do not use mismatched ›");
  assert.ok(discoverJs.includes('class="ds-chev" aria-hidden="true">▸<'), "Search rows use unified ▸");

  // 2. Canonical glossary: Place (not catch-all spot), Marine Area <N> (not bare Area <N>), no dossier jargon
  assert.ok(discoverJs.includes("type any place, station, area, water or rig."), "Search lede uses canonical 'place'");
  assert.ok(reportsJs.includes('"Marine Area " + a'), "reports.js areaLabel uses canonical 'Marine Area'");
  assert.ok(reportsJs.includes('"Catch area " + a'), "reports.js preserves 'Catch area' fallback for non-marine catch codes");
  assert.ok(reportsJs.includes('"Area not reported"'), "reports.js labels missing area honestly");
  assert.equal(hotspotsJs.includes("Hole dossier"), false, "hotspots.js avoids 'dossier' jargon");

  // 3. Canonical em-dash safety disclaimer across cards, overlays, and GPX exports
  for (const [name, src] of [["app.js", appJs], ["discover.js", discoverJs], ["hotspots.js", hotspotsJs], ["overlays.js", overlaysJs]]) {
    assert.equal(src.includes("Planning only, not navigation."), false, `${name} uses em-dash safety disclaimer`);
    assert.equal(src.includes("Planning only, not for navigation."), false, `${name} uses em-dash safety disclaimer`);
  }
  assert.ok(overlaysJs.includes("Lines: WDFW GIS, display only."), "overlays.js keeps WDFW 'display only' wording");
  assert.ok(overlaysJs.includes("Planning only — not for navigation."), "overlays.js uses canonical safety disclaimer");

  // 4. §25.9 / §25.11 link arrow discipline: ↗ strictly on external links, ▾ on in-app Sources expand
  assert.ok(appJs.includes('class="src-open">Sources ▾</a>'), "in-app Sources trigger uses ▾, not external ↗");
  assert.ok(appJs.includes('esc(s.label) + " ↗</a>"'), "app.js sourcesHTML external links end with ↗");
  assert.ok(borderJs.includes('Buy licence online (DFO) ↗</a>'), "border.js DFO link ends with ↗");
  assert.ok(hotspotsJs.includes('esc(x.title) + " ↗</a>"'), "hotspots.js source links end with ↗");
  assert.ok(overlaysJs.includes("DOH Shellfish Safety Map ↗</a>"), "overlays.js DOH link ends with ↗");
  assert.ok(overlaysJs.includes("WAC 220-311-010 ↗</a>"), "overlays.js WAC link ends with ↗");
  assert.ok(placesJs.includes("Source record ↗</a>"), "places.js Source record link ends with ↗");
  assert.ok(reconJs.includes('esc(s.title || u) + " ↗</a>"'), "recon.js Sources (N) external links end with ↗");
  assert.ok(rigsJs.includes('esc(s.title || s.url) + " ↗</a>"'), "rigs.js Sources (N) external links end with ↗");
  assert.ok(runsJs.includes('esc(s.title) + " ↗</a><span>"'), "runs.js Sources (N) external links end with ↗");
});

test("reports.js areaLabel() labels real marine areas, catch-area fallbacks, and missing areas honestly", () => {
  const reportsJs = fs.readFileSync(path.join(ROOT, "site", "reports.js"), "utf8");
  const ctx = {
    console, Date, Math, Object, Array, String, Number, RegExp, Promise, Intl,
    window: null,
    addEventListener() {},
    document: { getElementById() { return null; } },
    localStorage: { getItem() { return null; } },
    SalishFetch: { whenDetails() {} },
  };
  ctx.window = ctx;
  vm.runInNewContext(reportsJs, ctx, { filename: "site/reports.js" });
  const { areaLabel } = ctx.SalishReports;

  // 1. Real marine-area codes (AREA lookup + /^(\d{1,2}|8-\d)$/ regex)
  // WDFW's names, as data/marine_areas.csv prints them (these two read "Seattle–Bremerton" and "Port Susan–Everett")
  assert.equal(areaLabel("10"), "Marine Area 10 · Seattle-Bremerton Area");
  assert.equal(areaLabel("8-2"), "Marine Area 8-2 · Ports Susan and Gardner");
  assert.equal(areaLabel("8-1"), "Marine Area 8-1 · Deception Pass, Hope Island, and Skagit Bay");
  assert.equal(areaLabel("4"), "Marine Area 4");
  assert.equal(areaLabel("8-3"), "Marine Area 8-3");

  // 2. Non-marine catch_area_code fallback
  assert.equal(areaLabel("10A"), "Catch area 10A");
  assert.equal(areaLabel("8A"), "Catch area 8A");
  assert.equal(areaLabel("PS"), "Catch area PS");

  // 3. Unreported / missing area ('?')
  assert.equal(areaLabel("?"), "Area not reported");
  assert.equal(areaLabel(""), "Area not reported");
  assert.equal(areaLabel(null), "Area not reported");
});
