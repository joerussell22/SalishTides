// Unit tests for the temperature-by-depth block in conditions.js.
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
const CREDIT = "King County buoy · provisional observations";

// Synthetic stratified cast matching test_fetch_lake_profiles.py (selected samples).
function august(hoursAgo = 2) {
  return {
    name: "Lake Washington", buoy: "Washington", status: "ok", profile_version: 4,
    interval_method: "half-peak-v1",
    page_url: "https://green2.kingcounty.gov/lake-buoy/CastView.aspx?buoy=Washington",
    observed_utc: new Date(Date.now() - hoursAgo * HOUR).toISOString(), bottom_ft: 177,
    surface_f: 73.4, surface_c: 23.0, bottom_f: 47.1,
    layer: { steepest_ft: 36.1, drop_f_per_ft: 1.23, band_ft: [30, 43], band_f: [73.4, 57.2],
      window_ft: [29.5, 42.7], above_f: 73.4, below_f: 57.2 },
    range_24h_ft: [36.1, 39.9],
    profile: [[3.3, 73.4], [19.7, 73.4], [29.5, 73.4], [32.8, 69.4], [36.1, 65.3],
      [39.4, 61.3], [42.7, 57.2], [65.6, 55.5], [177.2, 47.1]]
  };
}
const mixed = () => ({ ...august(), layer: null, surface_f: 49.3, surface_c: 9.6, bottom_f: 48.5,
  profile: [[3.3,49.3], [19.7,49.1], [33.1,49], [39.6,48.9], [46,48.7], [65.6,48.6], [177.4,48.5]] });

async function conditions(lakeProfiles, otherFiles = {}, host = {}) {
  const noop = () => {};
  const sb = { document: { createElement: () => ({}), head: { appendChild: noop }, querySelectorAll: () => [] },
    addEventListener: noop, dispatchEvent: noop, console };
  Object.assign(sb, host);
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

test("NOW gives a local interval and the fold distinguishes observations, peak and history", async () => {
  // rivers.json and counts.json are down here: the thermal line must not depend on them.
  const html = (await ok({ "lake-washington": august() })).waterHTML("lake-washington");
  for (const s of ['<p class="lk-now">Estimated cooling zone at buoy <b>30–43 ft</b> · cast ',
    '<details class="lk-fold"><summary class="lk-more">Temperature by depth</summary>']) {
    assert.ok(html.includes(s), `missing: ${s}\n${html}`);
  }
  assert.ok(castClock.test(html), `the cast time is a bare clock, like the card's other lines\n${html}`); // no " PT"
  assert.ok(tier1Words(html) <= 15, `Tier 1 is ${tier1Words(html)} words`);
  const [open, plate, close] = [html.indexOf("<details"), html.indexOf("<svg"), html.indexOf("</details>")];
  assert.ok(open < plate && plate < close, "the plate must sit inside the fold");
  for (const s of ['<svg class="st-chalk-plate lk-svg"',
    'role="img" aria-label="Measured at one King County buoy. 73.4 degrees Fahrenheit at 3.3 feet and 47.1 degrees Fahrenheit at 177.2 feet. The shaded cooling zone extends from about 30 to 43 feet. The dashed line marks the steepest estimated temperature drop near 36 feet."',
    '<rect class="chalk-cyan" style="stroke:none"', 'class="chalk-cyan lk-line"', 'class="chalk-ink"', 'class="chalk-leader"',
    'class="chalk-label" style="text-anchor:end"', 'class="chalk-cyan-tx"', ">36 ft</text>",
    "the buoy measured 73.4 °F near 30 ft and 57.2 °F near 43 ft",
    "steepest estimated drop near 36 ft, averaging 1.23 °F per foot from 29.5 to 42.7 ft",
    "Across casts in the 24 hours ending with this one, the estimated depth of peak cooling ranged from 36.1 to 39.9 ft",
    "Measured 73.4 °F (23.0 °C) at 3.3 ft and 47.1 °F at 177.2 ft",
    CREDIT, '<a class="lk-src" ', "King County buoy ↗"]) {
    assert.ok(html.includes(s), `missing: ${s}\n${html}`);
  }
  assert.equal(js.includes("11.5px"), false); // DESIGN 25.1: nothing under 12 px, in CSS or SVG
  assert.doesNotMatch(html, /fish|catch|troll|mixed|lakewide|above the line|below the line|24 h depth range/i);
});

test("a broader cooling run uses the measured endpoints, not temperatures from the analysis window", async () => {
  const lake = { ...august(), bottom_f: 55.4, range_24h_ft: [32.8, 32.8],
    layer: { steepest_ft: 32.8, drop_f_per_ft: 0.69, band_ft: [20, 46], band_f: [73.4, 55.4],
      window_ft: [26.2, 39.4], above_f: 68.9, below_f: 59.9 },
    profile: [[3.3, 73.4], [19.7, 73.4], [26.2, 68.9], [32.8, 64.4], [39.4, 59.9], [45.9, 55.4], [177.2, 55.4]] };
  const html = (await ok({ lake })).waterHTML("lake");
  assert.match(html, /<b>20–46 ft<\/b>/);
  assert.match(html, /measured 73.4 °F near 20 ft and 55.4 °F near 46 ft/);
  assert.match(html, /0.69 °F per foot from 26.2 to 39.4 ft/);
  assert.match(html, /peak cooling was 32.8 ft/);
  assert.doesNotMatch(html, /68\.9 °F|59\.9 °F|ranged from|moved|shifted/);
});

test("older profiles retain measurements but never shade or announce the obsolete 33–151 ft interval", async () => {
  for (const profile_version of [3, undefined, "4", 5]) {
    const lake = { ...august(22), profile_version, layer: { steepest_ft: 36.1,
      drop_f_per_ft: 1.23, above_f: 73.4, below_f: 57.2, band_ft: [33, 151] } };
    const html = (await ok({ lake })).waterHTML("lake");
    assert.match(html, /estimate unavailable/);
    assert.match(html, /<svg.*Measured at one King County buoy/);
    assert.match(html, /Measured 73.4 °F/);
    assert.doesNotMatch(html, /lk-line|<rect|33–151|peak cooling|No depth range|24 hours/);
    assert.ok(tier1Words(html) <= BUDGET);
  }
});

test("v4 casts with a missing or unknown interval method keep only measured readings and the plot", async () => {
  // The earlier fixed cutoff extended this otherwise valid band down a gentle tail.
  const old = august();
  delete old.interval_method;
  old.profile.splice(-2, 2, [65.6, 54.6], [150.9, 44.7], [177.2, 44.7]);
  old.bottom_f = 44.7;
  old.layer.band_ft = [30, 151];
  old.layer.band_f = [73.4, 44.7];
  for (const record of [old, { ...old, interval_method: "unknown" }]) {
    for (const lake of [record, { ...record, layer: null }]) {
      const html = (await ok({ lake })).waterHTML("lake");
      assert.match(html, /Buoy cooling estimate unavailable/);
      assert.match(html, /aria-label="Measured at one King County buoy\.[^"]*Cooling estimate unavailable\."/);
      assert.match(html, /<path class="chalk-ink"/);
      assert.match(html, /Measured 73\.4 °F .*44\.7 °F at 177\.2 ft/);
      assert.doesNotMatch(html, /lk-line|<rect|30–151|shaded cooling zone|peak cooling|No depth range|24 hours/);
      assert.ok(tier1Words(html) <= BUDGET);
    }
  }
});

test("a nearly uniform cast keeps its observations without claiming the whole lake is mixed", async () => {
  const html = (await ok({ "lake-washington": mixed() })).waterHTML("lake-washington");
  assert.match(html, /<p class="lk-now">No depth range estimated · 49.3°F at 3.3ft · buoy cast \d{1,2}:\d{2} [AP]M<\/p>/);
  assert.ok(html.includes('<summary class="lk-more">Temperature by depth</summary>'));
  assert.ok(html.includes("49.3 °F (9.6 °C) at 3.3 ft and 48.5 °F at 177.4 ft"));
  assert.match(html, /aria-label="[^"]*No depth range could be estimated for a cooling zone in this cast\."/);
  assert.doesNotMatch(html, /lk-line|<rect|24 hours|unavailable|mixed|no clear/i);
  assert.ok(html.includes("<svg") && html.includes(CREDIT));
  assert.ok(tier1Words(html) <= BUDGET, `Tier 1 is ${tier1Words(html)} words`);
});

test("a sharp one-metre drop without a bounded zone never reads as an absent break", async () => {
  // Synthetic cast with the review's 15.16 to 11.97 °C step between 16 and 17 m.
  const lake = { ...august(22), layer: null, surface_f: 59.3, surface_c: 15.2, bottom_f: 53.5,
    profile: Array.from({ length: 54 }, (_, i) => [Number(((i + 1) * 3.28084).toFixed(1)), i < 16 ? 59.3 : 53.5]) };
  const html = (await ok({ lake })).waterHTML("lake");
  assert.match(html, /<p class="lk-now">No depth range estimated · 59.3°F at 3.3ft · buoy cast [A-Z][a-z]{2} /);
  assert.match(html, /role="img" aria-label="[^"]*No depth range could be estimated for a cooling zone in this cast\."/);
  assert.match(html, /<path class="chalk-ink"/);
  assert.match(html, /Measured 59.3 °F .* at 3.3 ft and 53.5 °F at 177.2 ft/);
  assert.doesNotMatch(html, /lk-line|<rect|24 hours|peak cooling|unavailable|mixed|no clear|no break|no drop/i);
  assert.ok(tier1Words(html) <= BUDGET, `Tier 1 is ${tier1Words(html)} words`);
});

test("a cast from yesterday names its day and still fits the word budget", async () => {
  const html = (await ok({ "lake-washington": august(22) })).waterHTML("lake-washington");
  assert.ok(/· cast (Mon|Tue|Wed|Thu|Fri|Sat|Sun) \d{1,2}:\d{2} [AP]M<\/p>/.test(html), html);
  assert.ok(tier1Words(html) <= BUDGET, `Tier 1 is ${tier1Words(html)} words`);
});

test("an old cast draws no line, says why, and still offers a full-height source link", async () => {
  const html = (await ok({ "lake-washington": august(30) })).waterHTML("lake-washington");
  assert.ok(html.includes('No fresh profile since <span class="cx-old">') && html.includes(" · no estimate shown</p>"));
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
  assert.ok(down.includes("Buoy profile unavailable · no estimate shown"));
  assert.equal(down.includes("<svg") || down.includes("<details"), false);
  const broken = (await ok({ "lake-washington": { ...august(), layer: { steepest_ft: "40 ft" } } })).waterHTML("lake-washington");
  assert.ok(broken.includes("Buoy profile unverified"));
  assert.equal(broken.includes("lk-line"), false);
  const noFile = await conditions({ status: "unavailable", lakes: {} });
  assert.equal(noFile.waterHTML("lake-washington").includes("cx-lake"), false);
});

async function checkBad(patch) {
  const html = (await ok({ "lake-sammamish": { ...august(), ...patch } })).waterHTML("lake-sammamish");
  assert.match(html, /no estimate shown/i);
  assert.doesNotMatch(html, /<svg|mixed|lk-line|NaN|No depth range/);
  assert.ok(html.includes("King County buoy") && tier1Words(html) <= BUDGET);
}

test("future, absent, impossible or timezone-free timestamps cannot pass as current", async () => {
  for (const observed_utc of [august(-1).observed_utc, undefined, null, "n/a", "2025-02-30T05:42:00Z", "2026-03-01T09:00:00"]) await checkBad({ observed_utc });
});

test("short, nonfinite, duplicate-depth and malformed casts never draw a profile", async () => {
  const p = august().profile;
  for (const profile of [p.slice(-4), [null,...p], [[2,null],...p], [[2,Infinity],...p],
    [[2,"72"],...p], [p[0],...p], [p[1],...p]]) await checkBad({ profile });
  for (const bad of [{bottom_ft: 9999}, {surface_f: null}, {surface_c: NaN}, {surface_f: 69}, {bottom_f: 100}]) await checkBad(bad);
});

test("only an explicit null layer qualifies for the no-estimate message on a valid v4 cast", async () => {
  for (const band_ft of [[95,36],[33,33],[null,93],[20,35],[36,200],[36],[36,95,96]])
    await checkBad({ layer: { ...august().layer, band_ft } });
  for (const key of ["above_f","below_f","steepest_ft","drop_f_per_ft","window_ft","band_f"])
    await checkBad({layer:{...august().layer,[key]:null}});
  await checkBad({ layer: undefined });
});

test("malformed v4 windows, invented edges or temperatures cannot draw a zone", async () => {
  for (const patch of [
    { band_ft: [33, 151] }, { band_ft: [30.2, 43] }, { band_f: [73.4, 59.9] },
    { band_ft: [3, 43] }, { band_ft: [30, 177], band_f: [73.4, 47.1] },
    { band_ft: [30, 36], band_f: [73.4, 65.3] }, { drop_f_per_ft: 9 },
    { band_f: [57.2, 73.4] }, { band_f: [Infinity, 57.2] }, { band_f: [73.4] },
    { window_ft: [30, 43] }, { window_ft: [29.5, null] }, { window_ft: [42.7, 29.5] },
    { window_ft: [28.5, 41.7], steepest_ft: 35.1 }
  ]) await checkBad({ layer: { ...august().layer, ...patch } });
});

test("past peak ranges outside the cast or excluding this peak are not drawn or reported", async () => {
  for (const range_24h_ft of [[10, 25], [40, 50], [0, 42], [20, 210], ["33", 45], null]) {
    const html = (await ok({ lake: { ...august(), range_24h_ft } })).waterHTML("lake");
    assert.match(html, /30–43 ft/);
    assert.doesNotMatch(html, /24 hours|Across casts/);
    assert.equal(html.match(/<rect /g).length, 1);
  }
});

test("optional range and oxygen may be absent without hiding valid temperatures", async () => {
  const lake = { ...august(), range_24h_ft:[50,42], profile:august().profile.map(p=>[...p,null]) };
  const html = (await ok({ "other-buoy": lake })).waterHTML("other-buoy");
  assert.match(html, /30–43 ft/);
  assert.doesNotMatch(html, /24 hours|mg\/L|oxygen|moved|surface|ft deep/);
});

test("an open lake card expires without a click and after a suspended tab resumes", async () => {
  let now = Date.now(), tick, delay, events = {}, slot = null;
  const host = { document: { createElement: () => ({}), head: { appendChild() {} }, querySelectorAll: () => slot ? [slot] : [] },
    Date: class extends Date { static now() { return now; } },
    addEventListener(k,f) { events[k] = f; }, clearTimeout() {}, setTimeout(fn,ms) { tick = fn; delay = ms; } };
  const cast = { ...august(), observed_utc: new Date(now - 24*HOUR + 500).toISOString() };
  const api = await conditions({status:"ok", lakes:{lake:cast}}, {}, host);
  assert.equal(delay, 500);
  assert.match(api.waterHTML("lake"), /30–43 ft/);
  // Real elements always have getAttribute; refreshAllOpen() reads data-cx from every .cx-slot before expireLakes() runs.
  slot = { getAttribute: () => "lake", closest: () => ({ getAttribute: () => "lake" }), outerHTML: api.waterHTML("lake") };
  now += 500;
  tick();
  assert.match(slot.outerHTML, /No fresh profile/);
  slot.outerHTML = "restored"; events.pageshow();
  assert.match(slot.outerHTML, /No fresh profile/);
});
