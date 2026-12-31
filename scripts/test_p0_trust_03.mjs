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
  assert.match(app, /areaSlug\(location\.search\)[\s\S]{0,900}if \(!moved\) map\.jumpTo\(\{ center: \[p\.lon, p\.lat\]/, "the map moves to it on load");
  // A late places response never steals the camera back from a visitor who has panned or zoomed (CODEX-REVIEW #238, 3).
  assert.match(app, /map\.on\("movestart", function \(e\) \{ if \(e && e\.originalEvent\) moved = true; \}\)/);
});

test("Home: tide/current say predicted; wind says observed, with station · km · time PT", () => {
  const sb = { document: { querySelector: () => null }, console, URLSearchParams };
  sb.window = sb; sb.addEventListener = () => {};
  vm.runInNewContext(read("site/home.js"), sb);
  const w = { name: "Point Wells", lat: 47.761, lon: -122.397, observed_utc: "2026-12-25T19:50:00Z" };
  assert.equal(sb.SalishPulse.observed(w, { lon: -122.389, lat: 47.811 }), "Point Wells · 5.6 km · 11:50 AM PT");
  assert.equal(sb.SalishPulse.observed({ name: "X", observed_utc: w.observed_utc }, null), "X · 11:50 AM PT", "no position: no distance made up");
  const home = read("site/home.js");
  assert.match(home, /" ft predicted"/); assert.match(home, /c\.kt \+ " kt predicted"/); assert.match(home, /if \(c\.slack\) text\(flowEl, " · Predicted slack " \+ c\.slack\);/);
  assert.doesNotMatch(home.match(/function station\(\) \{[\s\S]*?\n  \}/)[0], /predicted/, "the qualifier is not only in the run home.css hides under 1001 px"); assert.match(home, /"Observed " \+ w\.text/);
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

test("phone, predictions only, no observed wind: the badge says PREDICTED, never an unqualified LIVE (CODEX-REVIEW #238, 1)", () => {
  const sb = { document: { querySelector: () => null }, console, URLSearchParams };
  sb.window = sb; sb.addEventListener = () => {};
  vm.runInNewContext(read("site/home.js"), sb);
  const b = sb.SalishPulse.badge;
  assert.equal(b(true, 1, true, false, false), "PREDICTED", "tide/current predictions with no wind reading");
  assert.equal(b(true, 1, true, false, false), b(true, 1, true, /* wind observed but hidden at 390 px */ false, false));
  assert.equal(b(true, 1, true, true, false), "LIVE", "only beside an observation the visitor sees");
  assert.equal(b(true, 1, false, false, false), "NO DATA");
  assert.equal(b(false, 1, false, false, true), "OFFLINE");
  assert.match(read("site/home.js"), /!!w && !phone/, "the wind counts only where home.css shows it");
  assert.match(read("site/home.css"), /@media \(max-width: 640px\) \{[^}]*\}\s*\.pulse-gap, \.pulse-wind,|max-width: 640px[\s\S]{0,200}\.pulse-wind/, "home.css hides the wind at phone widths");
});

test("fallback planner: a picked water reaches every map link and the Field Book CTA, each keeping its own page, after a change and after Back", () => {
  const on = {}, attr = (href, id) => ({ id, h: href, getAttribute() { return this.h; }, setAttribute(_, v) { this.h = v; } });
  const links = [attr("./map", "planMap"), attr("./book.html", "planBook"), attr("./map", "peekMap"), attr("./map", "peekLayers"),
    attr("./map", "navMap"), attr("./map#fish", "dockBook"), attr("./map.html#water", "chapter"), attr("./coming-soon.html", "gear"), attr("https://wdfw.wa.gov/", "out")];
  const opt = (value, def) => ({ value, defaultSelected: def });
  const select = (v, opts) => ({ value: v, get selectedOptions() { return [opts.find((o) => o.value === this.value) || opts[0]]; }, addEventListener(t, f) { this.fire = f; } });
  const area = select("edmonds", [opt("edmonds", true), opt("point-defiance", false)]);
  const sel = { "#planMode": select("shore", [opt("shore", true)]), "#planTarget": select("coho", [opt("coho", true)]), "#planMonth": select("dec", [opt("dec", true)]), "#planArea": area };
  const form = { querySelector: (q) => sel[q], querySelectorAll: () => [] };
  const sb = { console, URLSearchParams, URL, location: new URL("https://example.test/"), CustomEvent: class { constructor(n, o) { this.type = n; this.detail = o && o.detail; } },
    document: { querySelector: (q) => (q === ".plan" ? form : q === "#planArea" ? area : null), querySelectorAll: q => q === "a[href]" ? links : [],
      addEventListener(n, f) { (on[n] = on[n] || []).push(f); } } };
  sb.window = sb; sb.addEventListener = sb.document.addEventListener;
  sb.dispatchEvent = e => (on[e.type] || []).forEach(f => f(e));
  vm.runInNewContext(read("site/home.js"), sb);
  sb.dispatchEvent({type:"DOMContentLoaded"});
  const hrefs = () => Object.fromEntries(links.map((a) => [a.id, a.h]));
  area.value = "point-defiance"; area.fire();
  const want = { planMap: "./map?area=point-defiance", planBook: "./book.html?area=point-defiance", peekMap: "./map?area=point-defiance", peekLayers: "./map?area=point-defiance",
    navMap: "./map?area=point-defiance", dockBook: "./map?area=point-defiance#fish", chapter: "./map.html?area=point-defiance#water", gear: "./coming-soon.html", out: "https://wdfw.wa.gov/" };
  assert.deepEqual(hrefs(), want, "after an area change");
  links.forEach((a) => { a.h = a.h.split("?")[0] + (a.h.includes("#") ? "#" + a.h.split("#")[1] : ""); }); // a reload draws the links afresh; the browser restores the pick
  (on.pageshow || []).forEach((f) => f({ persisted: true }));
  assert.deepEqual(hrefs(), want, "after Back / a restored form");
  assert.ok(!hrefs().planBook.startsWith("./map"), "the Field Book CTA is never turned into a map link");
});
