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

test("a fresh stratified cast shows one measured line in NOW, with the plate and facts behind a fold", async () => {
  // rivers.json and counts.json are down here: the thermal line must not depend on them.
  const html = (await ok({ "lake-washington": august() })).waterHTML("lake-washington");
  for (const s of ['<p class="lk-now">Thermal line <b>≈40 ft</b> · 71 to 59 °F · cast ',
    '<details class="lk-fold"><summary class="lk-more">Thermal line</summary>']) {
    assert.ok(html.includes(s), `missing: ${s}\n${html}`);
  }
  assert.ok(castClock.test(html), `the cast time is a bare clock, like the card's other lines\n${html}`); // no " PT"
  assert.ok(tier1Words(html) <= 15, `Tier 1 is ${tier1Words(html)} words`);
  const [open, plate, close] = [html.indexOf("<details"), html.indexOf("<svg"), html.indexOf("</details>")];
  assert.ok(open < plate && plate < close, "the plate must sit inside the fold");
  for (const s of ['<svg class="st-chalk-plate lk-svg"',
    'aria-label="Temperature by depth, measured at the King County buoy: 72 degrees F at 3.3 feet, estimated steepest drop at 40 feet, 47 degrees F at 177.4 feet"',
    '<rect class="chalk-cyan" style="stroke:none"', 'class="chalk-cyan lk-line"', 'class="chalk-ink"', 'class="chalk-leader"',
    'class="chalk-label" style="text-anchor:end"', 'class="chalk-cyan-tx"', ">40 ft</text>",
    "<p>71 °F above the line, 59 °F below · steepest drop 0.9 °F per foot · estimated band 36–95 ft · 24 h depth range 36–40 ft</p>", "72 °F (22.0 °C) at 3.3 ft · 47 °F at 177.4 ft",
    CREDIT + " · Layer estimated from this buoy only", '<a class="lk-src" ', "King County buoy ↗"]) {
    assert.ok(html.includes(s), `missing: ${s}\n${html}`);
  }
  assert.equal(js.includes("11.5px"), false); // DESIGN 25.1: nothing under 12 px, in CSS or SVG
});

test("a valid cast with no clear line still shows its profile without claiming the whole lake is mixed", async () => {
  const html = (await ok({ "lake-washington": mixed() })).waterHTML("lake-washington");
  assert.ok(html.includes('<p class="lk-now">No clear thermal line · 49°F at 3.3ft · cast ') && castClock.test(html) && !html.includes("mixed"));
  assert.ok(html.includes('<summary class="lk-more">Temperature by depth</summary>'));
  assert.ok(html.includes("49 °F (9.6 °C) at 3.3 ft · 49 °F at 177.4 ft"));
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
  assert.ok(broken.includes("Buoy profile unverified"));
  assert.equal(broken.includes("lk-line"), false);
  const noFile = await conditions({ status: "unavailable", lakes: {} });
  assert.equal(noFile.waterHTML("lake-washington").includes("cx-lake"), false);
});

async function checkBad(patch) {
  const html = (await ok({ "lake-sammamish": { ...august(), ...patch } })).waterHTML("lake-sammamish");
  assert.match(html, /no line (is )?shown/i);
  assert.doesNotMatch(html, /<svg|mixed|lk-line|NaN|clear thermal line/);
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

test("only an explicit null layer can mean no line was detected", async () => {
  for (const band_ft of [[95,36],[33,33],[null,93],[20,35],[36,200],[36],[36,95,96]])
    await checkBad({ layer: { ...august().layer, band_ft } });
  for (const key of ["above_f","below_f","steepest_ft","drop_f_per_ft"])
    await checkBad({layer:{...august().layer,[key]:null}});
  await checkBad({ layer: undefined });
});

test("optional range and oxygen may be absent without hiding valid temperatures", async () => {
  const lake = { ...august(), range_24h_ft:[50,42], profile:august().profile.map(p=>[...p,null]) };
  const html = (await ok({ "other-buoy": lake })).waterHTML("other-buoy");
  assert.match(html, /≈40 ft/);
  assert.doesNotMatch(html, /depth range|mg\/L|oxygen|moved|surface|ft deep/);
});

test("an open lake card expires without a click and after a suspended tab resumes", async () => {
  let now = Date.now(), tick, delay, events = {}, slot = null;
  const host = { document: { createElement: () => ({}), head: { appendChild() {} }, querySelectorAll: () => slot ? [slot] : [] },
    Date: class extends Date { static now() { return now; } },
    addEventListener(k,f) { events[k] = f; }, clearTimeout() {}, setTimeout(fn,ms) { tick = fn; delay = ms; } };
  const cast = { ...august(), observed_utc: new Date(now - 24*HOUR + 500).toISOString() };
  const api = await conditions({status:"ok", lakes:{lake:cast}}, {}, host);
  assert.equal(delay, 500);
  assert.match(api.waterHTML("lake"), /≈40 ft/);
  slot = { closest: () => ({ getAttribute: () => "lake" }), outerHTML: api.waterHTML("lake") };
  now += 500;
  tick();
  assert.match(slot.outerHTML, /No fresh profile/);
  slot.outerHTML = "restored"; events.pageshow();
  assert.match(slot.outerHTML, /No fresh profile/);
});
