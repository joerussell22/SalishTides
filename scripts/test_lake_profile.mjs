// Unit tests for the thermal line block in conditions.js (Run 3, Lane R2-O).
// Run: node --test scripts/test_lake_profile.mjs
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import vm from "node:vm";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const js = fs.readFileSync(path.join(ROOT, "site", "conditions.js"), "utf8");
const HOUR = 3600000;
const CREDIT = "measured · King County · provisional";

// One Lake Washington August cast, as fetch_lake_profiles.py writes it.
function august(hoursAgo = 2) {
  return {
    name: "Lake Washington", buoy: "Washington", status: "ok",
    page_url: "https://green2.kingcounty.gov/lake-buoy/CastView.aspx?buoy=Washington",
    observed_utc: new Date(Date.now() - hoursAgo * HOUR).toISOString(), bottom_ft: 178,
    surface_f: 71.5, surface_c: 22.0, bottom_f: 47.1,
    layer: { steepest_ft: 39.6, drop_f_per_ft: 0.9, band_ft: [36, 95], above_f: 70.8, below_f: 59.1 },
    range_24h_ft: [36.1, 39.9],
    profile: [[3.3, 71.5], [19.7, 70.6], [33.1, 68.4], [39.6, 64.6], [46, 59.4], [65.6, 50.7], [177.4, 47.1]]
  };
}
const mixed = () => ({ ...august(), layer: null, surface_f: 49.3, surface_c: 9.6, bottom_f: 48.5 });

async function conditions(lakeProfiles, otherFiles = {}) {
  const noop = () => {};
  const sb = { document: { createElement: () => ({}), head: { appendChild: noop }, querySelectorAll: () => [] },
    addEventListener: noop, dispatchEvent: noop, console };
  sb.window = sb;
  // Each of the other collector files either resolves to `otherFiles[name]` or rejects (its collector is down).
  sb.fetch = (u) => {
    const name = u.replace("./data/", "").replace(".json", "");
    if (u.endsWith("lake_profiles.json")) return Promise.resolve({ ok: true, json: () => Promise.resolve(lakeProfiles) });
    return name in otherFiles ? Promise.resolve({ ok: true, json: () => Promise.resolve(otherFiles[name]) })
      : Promise.resolve({ ok: false, status: 404, json: () => Promise.resolve({}) });
  };
  vm.runInNewContext(js, sb);
  await sb.SalishConditions.ready;
  return sb.SalishConditions;
}

const ok = (lakes, otherFiles) => conditions({ status: "ok", lakes }, otherFiles);
// What the recon card counts as Tier 1: every visible word outside a closed fold's content (its
// summary label stays visible and counts), as plain words.
const tier1Words = (html) => html.replace(/<\/summary>[\s\S]*?<\/details>/g, "</summary>").replace(/<[^>]+>/g, " ").split(/\s+/).filter(Boolean).length;
// Tier 1 is capped at 45 words (DESIGN 25.3). Measured in the real card with every live line landed,
// the rest of the Lake Washington card is 26 words, so this block may spend at most 17.
const BUDGET = 17;
const castClock = /· cast \d{1,2}:\d{2} [AP]M<\/p>/;

test("a fresh stratified cast shows one measured line in NOW, with the plate and facts behind a fold", async () => {
  // rivers.json and counts.json are down here: the thermal line must not depend on them.
  const html = (await ok({ "lake-washington": august() })).waterHTML("lake-washington");
  for (const s of ['<p class="lk-now">Thermal line <b>40 ft</b> · 71 to 59 °F · cast ',
    '<details class="lk-fold"><summary class="lk-more">Thermal line</summary>']) {
    assert.ok(html.includes(s), `missing: ${s}\n${html}`);
  }
  assert.ok(castClock.test(html), `the cast time is a bare clock, like the card's other lines\n${html}`); // no " PT"
  assert.ok(tier1Words(html) <= 15, `Tier 1 is ${tier1Words(html)} words`);
  const [open, plate, close] = [html.indexOf("<details"), html.indexOf("<svg"), html.indexOf("</details>")];
  assert.ok(open < plate && plate < close, "the plate must sit inside the fold");
  for (const s of ['<svg class="st-chalk-plate lk-svg"',
    'aria-label="Temperature by depth, measured at the King County buoy: 72 degrees F at the surface, steepest drop at 40 feet, 47 degrees F at 178 feet"',
    '<rect class="chalk-cyan" style="stroke:none"', 'class="chalk-cyan lk-line"', 'class="chalk-ink"', 'class="chalk-leader"',
    'class="chalk-label" style="text-anchor:end"', 'class="chalk-cyan-tx"', ">40 ft</text>",
    "<p>71 °F just above the line, 59 °F below · steepest drop 0.9 °F per foot · runs 36–95 ft · moved 36–40 ft in 24 h</p>", "72 °F (22.0 °C) at the surface · 47 °F at 178 ft",
    CREDIT + " · The layer moves within a day and around the lake", '<a class="lk-src" ', "King County buoy ↗"]) {
    assert.ok(html.includes(s), `missing: ${s}\n${html}`);
  }
  assert.equal(js.includes("11.5px"), false); // DESIGN 25.1: nothing under 12 px, in CSS or SVG
});

test("a mixed lake says so in NOW and keeps its plate behind a fold with no band", async () => {
  const html = (await ok({ "lake-washington": mixed() })).waterHTML("lake-washington");
  assert.ok(html.includes('<p class="lk-now">No thermal line today · mixed, 49 °F · cast ') && castClock.test(html));
  assert.ok(html.includes('<summary class="lk-more">Temperature by depth</summary>'));
  assert.ok(html.includes("49 °F (9.6 °C) top to bottom, 178 ft deep"));
  assert.equal(html.includes("lk-line") || html.includes("layer moves"), false);
  assert.ok(html.includes("<svg") && html.includes(CREDIT));
  assert.ok(tier1Words(html) <= BUDGET, `Tier 1 is ${tier1Words(html)} words`);
});

test("a cast from yesterday names its day and still fits the word budget", async () => {
  const html = (await ok({ "lake-washington": august(22) })).waterHTML("lake-washington");
  assert.ok(/· cast (Mon|Tue|Wed|Thu|Fri|Sat|Sun) \d{1,2}:\d{2} [AP]M<\/p>/.test(html), html);
  assert.ok(tier1Words(html) <= BUDGET, `Tier 1 is ${tier1Words(html)} words`);
});

test("an old cast draws no line, says why, and still offers a full-height source link", async () => {
  const html = (await ok({ "lake-washington": august(30) })).waterHTML("lake-washington");
  assert.ok(html.includes('No fresh profile since <span class="cx-old">') && html.includes(" · no line shown</p>"));
  assert.ok(html.indexOf('<a class="lk-src" ') > 0 && html.includes("King County buoy ↗"));
  assert.equal(html.includes("<svg") || html.includes("<details"), false);
  assert.ok(tier1Words(html) <= BUDGET, `Tier 1 is ${tier1Words(html)} words`);
});

test("a cast weeks old gives a date instead of a weekday and still fits the word budget", async () => {
  const html = (await ok({ "lake-washington": august(30 * 24) })).waterHTML("lake-washington");
  assert.ok(/since <span class="cx-old">[A-Z][a-z]{2} \d{1,2}, \d{1,2}:\d{2} [AP]M<\/span>/.test(html), html);
  assert.ok(tier1Words(html) <= BUDGET, `Tier 1 is ${tier1Words(html)} words`);
});

test("no buoy record, an unavailable buoy or a broken layer never draws a line", async () => {
  assert.equal((await ok({ "lake-sammamish": august() })).waterHTML("lake-washington").includes("cx-lake"), false);
  const down = (await ok({ "lake-washington": { ...august(), status: "unavailable" } })).waterHTML("lake-washington");
  assert.ok(down.includes("No King County buoy profile right now, so no line is shown."));
  assert.equal(down.includes("<svg") || down.includes("<details"), false);
  const broken = (await ok({ "lake-washington": { ...august(), layer: { steepest_ft: "40 ft" } } })).waterHTML("lake-washington");
  assert.ok(broken.includes("No thermal line today"));
  assert.equal(broken.includes("lk-line"), false);
  const noFile = await conditions({ status: "unavailable", lakes: {} });
  assert.equal(noFile.waterHTML("lake-washington").includes("cx-lake"), false);
});
