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

test("a fresh stratified cast draws the temperature-by-depth line with the band in feet, the time and the credit", async () => {
  // rivers.json and counts.json are down here: the thermal line must not depend on them.
  const html = (await ok({ "lake-washington": august() })).waterHTML("lake-washington");
  for (const s of ["cx cx-lake", 'class="lk-svg"', 'aria-label="Temperature by depth, measured at the King County buoy: 72 degrees F at the surface, steepest drop at 40 feet, 47 degrees F at 178 feet"',
    'class="lk-band"', 'class="lk-line"', 'class="lk-curve"', ">40 ft</text>",
    "<b>Steepest drop at 40 ft</b> · 0.9 °F per foot", "71 °F just above the line · 59 °F just below", "<p>Drop runs 36–95 ft</p>",
    "<p>Moved 36–40 ft in the last 24 h</p>", "72 °F (22.0 °C) at the surface · 47 °F at 178 ft", "Cast ", " PT", "The layer moves within a day and around the lake",
    CREDIT, "King County buoy ↗"]) {
    assert.ok(html.includes(s), `missing: ${s}\n${html}`);
  }
  assert.equal(html.includes("<svg"), true);
});

test("a mixed lake says so and draws no band", async () => {
  const html = (await ok({ "lake-washington": { ...august(), layer: null, surface_f: 49.3, surface_c: 9.6, bottom_f: 48.5 } })).waterHTML("lake-washington");
  assert.ok(html.includes("<b>No thermal line today</b> · mixed top to bottom"));
  assert.ok(html.includes("49 °F (9.6 °C) top to bottom, 178 ft deep"));
  assert.equal(html.includes("lk-band") || html.includes("lk-line") || html.includes("layer moves"), false);
  assert.ok(html.includes("<svg") && html.includes(CREDIT));
});

test("an old cast draws no line and says why", async () => {
  const html = (await ok({ "lake-washington": august(30) })).waterHTML("lake-washington");
  assert.ok(html.includes("cx-old") && html.includes("No fresh profile, so no line is shown"));
  assert.equal(html.includes("<svg"), false);
});

test("no buoy record, an unavailable buoy or a broken layer never draws a line", async () => {
  assert.equal((await ok({ "lake-sammamish": august() })).waterHTML("lake-washington").includes("cx-lake"), false);
  const down = (await ok({ "lake-washington": { ...august(), status: "unavailable" } })).waterHTML("lake-washington");
  assert.ok(down.includes("No buoy profile right now, so no line is shown."));
  assert.equal(down.includes("<svg"), false);
  const broken = (await ok({ "lake-washington": { ...august(), layer: { steepest_ft: "40 ft" } } })).waterHTML("lake-washington");
  assert.ok(broken.includes("No thermal line today"));
  assert.equal(broken.includes("lk-line"), false);
  const noFile = await conditions({ status: "unavailable", lakes: {} });
  assert.equal(noFile.waterHTML("lake-washington").includes("cx-lake"), false);
});
