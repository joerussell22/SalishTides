// P0-TRUST-03 (AO-035 / Atlas §10) guard: the water picked on Home reaches the live map; predictions, observations and
// forecasts are named apart; the catch-report button dates WDFW's latest survey; the run cards are "Typical [Month]".
// Zero dependencies. Run: node --test scripts/test_p0_trust_03.mjs
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import vm from "node:vm";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const read = (p) => fs.readFileSync(path.join(ROOT, p), "utf8").replace(/\r\n/g, "\n");
const app = read("site/app.js"), today = read("site/today.js"), reports = read("site/reports.js"), mapHtml = read("site/map.html");
// One named function out of a file, run on its own (app.js and reports.js need a map and a page to load whole).
function fn(src, name, extra = {}) {
  const start = src.indexOf("function " + name + "(");
  assert.ok(start >= 0, name + " exists");
  let i = src.indexOf("{", start), depth = 0;
  for (; i < src.length; i++) { if (src[i] === "{") depth++; else if (src[i] === "}" && !--depth) break; }
  const sb = Object.assign({ URLSearchParams }, extra);
  vm.runInNewContext(src.slice(start, i + 1) + "; this." + name + " = " + name + ";", sb);
  return sb[name];
}

test("the map reads Home's ?area= and opens on that water, named (it used to ignore it)", () => {
  const home = { document: { querySelector: () => null }, console, URLSearchParams };
  home.window = home; home.addEventListener = () => {};
  vm.runInNewContext(read("site/home.js"), home);
  const q = home.SalishHomePlan.planQuery("", { area: "point-defiance", mode: "shore" });
  const slug = fn(app, "areaSlug"), place = fn(app, "areaPlace");
  assert.equal(slug(q), "point-defiance");
  assert.equal(slug("?area=%3Cscript%3E"), null, "only a slug is read");
  const gj = JSON.parse(read("site/data/places.geojson")), p = place("point-defiance", gj);
  assert.equal(p.name, "Point Defiance");
  assert.ok(Math.abs(p.lon + 122.517) < 0.02 && Math.abs(p.lat - 47.307) < 0.02, "centred on Point Defiance, not the default Edmonds view");
  assert.equal(place("nowhere-at-all", gj), null, "an unknown water moves nothing");
  // Every water Home offers is one the map can find, at the place Home's chart peek pins it.
  for (const m of read("site/index.html").matchAll(/<option value="([a-z-]+)" data-lon="([-\d.]+)" data-lat="([-\d.]+)"/g)) {
    const f = place(m[1], gj);
    assert.ok(f && Math.hypot(f.lon - +m[2], f.lat - +m[3]) < 0.05, m[1] + " resolves near Home's pin");
  }
  assert.match(app, /areaSlug\(location\.search\)[\s\S]{0,400}map\.jumpTo\(\{ center: \[p\.lon, p\.lat\]/, "the map moves to it on load");
});

test("Home: tide/current say predicted; wind says observed, with station · km · time PT", () => {
  const sb = { document: { querySelector: () => null }, console, URLSearchParams };
  sb.window = sb; sb.addEventListener = () => {};
  vm.runInNewContext(read("site/home.js"), sb);
  const w = { name: "Point Wells", lat: 47.761, lon: -122.397, observed_utc: "2026-12-25T19:50:00Z" };
  assert.equal(sb.SalishPulse.observed(w, { lon: -122.389, lat: 47.811 }), "Point Wells · 5.6 km · 11:50 AM PT");
  assert.equal(sb.SalishPulse.observed({ name: "X", observed_utc: w.observed_utc }, null), "X · 11:50 AM PT", "no position: no distance made up");
  const home = read("site/home.js");
  assert.match(home, /" ft predicted"/); assert.match(home, /text\(r, pulse\.current\.spot\);\s*text\(r, " predicted"\);/); assert.match(home, /"Observed " \+ w\.text/);
  assert.match(read("scripts/fetch_boot.py"), /"lat": st\.get\("lat"\), "lon": st\.get\("lon"\), "dir_deg"/, "boot.json carries the wind station's position");
});

test("map: NOAA's predicted tide turn and the NWS forecast wind are labelled apart, never one unlabelled line", () => {
  assert.match(app, /"Predicted tide turn "/);
  assert.match(app, /parts\.push\("NWS forecast " \+ windTxt\)/);
  assert.doesNotMatch(app, /if \(windTxt\) parts\.push\(windTxt\)/);
  assert.match(today, /"NWS forecast " \+ esc\(windTxt\)/, "the conditions chip's wind is named a forecast");
});

test("catch reports: 'Latest WDFW survey [date] · N days ago' from the data's own date, no 'samples this week'", () => {
  assert.doesNotMatch(reports, /samples this week/);
  const realDate = Date, fixed = new Date("2026-12-26T20:00:00Z");
  const FakeDate = class extends realDate { constructor(...a) { super(...(a.length ? a : [fixed])); } static UTC(...a) { return realDate.UTC(...a); } };
  const ctx = { Date: FakeDate };
  ["todayPT", "dayNum", "daysAgo", "agoText", "niceDate"].forEach((n) => { ctx[n] = fn(reports, n, ctx); });
  const line = fn(reports, "surveyLine", ctx);
  assert.equal(line("2026-12-23", 60), "Latest WDFW survey Wed, Dec 23 · 3 days ago");
  assert.equal(line("2026-12-25", 60), "Latest WDFW survey Fri, Dec 25 · yesterday");
  assert.equal(line(null, 60), "No WDFW surveys in 60 days");
});

test("'What's hot today' is now 'Typical [Month] runs & patterns' wherever a visitor sees it", () => {
  for (const [f, s] of [["today.js", today], ["app.js", app], ["map.html", mapHtml]]) assert.doesNotMatch(s.replace(/^\s*\/\/.*$/gm, ""), /What(&#39;|\\?'|’)s hot today/, f);
  const title = fn(today, "hotTitle");
  assert.equal(title(Date.parse("2026-12-26T20:00:00Z")), "Typical December runs & patterns");
  assert.equal(title(Date.parse("2027-01-01T07:59:00Z")), "Typical December runs & patterns", "the month is Pacific's");
  assert.match(app, /"Typical " \+ new Date\(\)\.toLocaleString\("en-US", \{ timeZone: "America\/Los_Angeles", month: "long" \}\) \+ " runs & patterns"/);
});
