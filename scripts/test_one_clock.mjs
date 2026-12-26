// Zero-dependency tests for one "today" (HONEST H3, lane H3).
// time.js is the only place that works out which Pacific day it is. The panels that name a month, count
// "N days ago" or say which records the day may show read it, so with the scrubber on another day they agree,
// and no record dated after the viewed day is shown as if it had happened.
// Run: node --test scripts/test_one_clock.mjs
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import vm from "node:vm";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const read = (p) => fs.readFileSync(path.join(ROOT, p), "utf8");
const SRC = Object.fromEntries(["time", "runs", "waters", "stocking", "reports"].map((n) => [n, read(`site/${n}.js`)]));
const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const noonPT = (y, m, d) => Date.UTC(y, m - 1, d, 20, 0, 0); // noon in November, one in the afternoon in July
const settle = () => new Promise((r) => setTimeout(r, 30));

// A page with just enough DOM for the panels to load, build themselves and be read back. querySelector(sel)
// hands back the same stand-in every time, so what a panel writes can be read from it.
function boot(names, { files = {}, map = null } = {}) {
  const els = {};
  const el = (tag) => {
    const e = {
      tagName: String(tag).toUpperCase(), hidden: false, className: "", textContent: "", innerHTML: "", value: "", checked: false, disabled: false,
      dataset: {}, style: {}, _q: {},
      classList: { add() {}, remove() {}, toggle() {}, contains() { return false; } },
      setAttribute() {}, getAttribute() { return null; }, addEventListener() {}, focus() {},
      appendChild(c) { if (c && c.id) els[c.id] = c; e.kids = (e.kids || []).concat(c); return c; },
      insertBefore(c) { return e.appendChild(c); },
      querySelector(sel) { return e._q[sel] || (e._q[sel] = el("div")); },
      querySelectorAll() { return []; },
    };
    if (e.tagName === "CANVAS") { // stocking.js draws its map icon once
      const own = { getImageData: () => ({ width: 34, height: 34, data: [] }) };
      e.getContext = () => new Proxy(own, { get: (t, k) => (k in t ? t[k] : () => {}) });
    }
    return e;
  };
  const ctx = {
    console, Date, Math, Object, Array, String, Number, RegExp, JSON, Error, Promise, Set, Intl,
    CustomEvent: function (t, o) { this.type = t; this.detail = o && o.detail; },
    requestAnimationFrame: (fn) => fn(), setTimeout: (fn) => fn(), setInterval() { return 1; }, clearInterval() {},
    localStorage: { getItem() { return null; }, setItem() {} },
    fetch: (url) => {
      const body = files[String(url).replace(/^.*\//, "")];
      return body ? Promise.resolve({ ok: true, json: () => Promise.resolve(body) }) : Promise.reject(new Error("no file " + url));
    },
    addEventListener() {}, dispatchEvent() {},
    document: {
      activeElement: null, hidden: false, body: el("body"), documentElement: el("html"),
      getElementById: (id) => els[id] || null, createElement: el, querySelector: () => null, querySelectorAll: () => [], addEventListener() {},
    },
    SalishMap: map,
  };
  ctx.window = ctx;
  els.sheet = el("aside");
  vm.runInNewContext(SRC.time, ctx, { filename: "site/time.js" });
  for (const n of names) vm.runInNewContext(SRC[n], ctx, { filename: `site/${n}.js` });
  return { ctx, els, T: ctx.SalishTime };
}

function fakeMap() {
  const m = { sources: {}, layers: [], canvas: { style: {} } };
  m.getSource = (id) => m.sources[id] || null;
  m.addSource = (id, def) => { m.sources[id] = Object.assign(def, { setData(d) { this.data = d; } }); };
  m.addImage = () => {};
  m.addLayer = (l) => { m.layers.push(l); };
  m.getLayer = (id) => m.layers.find((l) => l.id === id) || null;
  m.setLayoutProperty = () => {};
  m.on = () => {};
  m.getCanvas = () => m.canvas;
  return m;
}

// Three lakes. "late" is planted Nov 1 and again Dec 20; "late-only" only on Dec 15; "early" on Nov 20.
const stockingDoc = {
  status: "ok", days: 120, since: "2026-08-27", source_url: "https://data.wa.gov/d/6fex-3r7d", report_url: "https://wdfw.wa.gov/fishing/reports/stocking/trout-plants",
  waters: [
    { id: "late", kind: "lake", water_id: "late-lake", name: "Late Lake", county: "Whatcom", lat: 48.5, lon: -122.3, last_date: "2026-12-20", total_fish: 4000,
      plants: [{ date: "2026-12-20", species: "Rainbow trout", count: 3000 }, { date: "2026-11-01", species: "Rainbow trout", count: 1000 }] },
    { id: "late-only", kind: "lake", water_id: "late-only-lake", name: "Late Only Lake", county: "Whatcom", lat: 48.6, lon: -122.4, last_date: "2026-12-15", total_fish: 500,
      plants: [{ date: "2026-12-15", species: "Coho", count: 500 }] },
    { id: "early", kind: "lake", water_id: "early-lake", name: "Early Lake", county: "Whatcom", lat: 48.7, lon: -122.5, last_date: "2026-11-20", total_fish: 800,
      plants: [{ date: "2026-11-20", species: "Rainbow trout", count: 800 }] },
  ],
};
const run = (id, species, name, months) => ({ id, species, name, months, year_parity: "any", sources: [] });
const watersDoc = {
  waters: [
    { id: "late-lake", name: "Late Lake", type: "lake", region: "Whatcom County", species: ["coho"], runs: [run("late-lake-coho", "coho", "Fall coho", [{ m: 10, s: 2 }, { m: 11, s: 3 }])], note: "n" },
    { id: "late-only-lake", name: "Late Only Lake", type: "lake", region: "Whatcom County", species: ["trout"], runs: [run("late-only-trout", "trout", "Coastal cutthroat", [{ m: 4, s: 1 }])], note: "n" },
    { id: "early-lake", name: "Early Lake", type: "lake", region: "Whatcom County", species: ["trout"], runs: [run("early-trout", "trout", "Coastal cutthroat", [{ m: 4, s: 1 }])], note: "n" },
    { id: "winter-river", name: "Winter River", type: "river", region: "Snohomish County", species: ["chum", "chinook"], note: "n",
      runs: [run("winter-river-chum", "chum", "Fall chum", [{ m: 11, s: 3 }, { m: 12, s: 2 }]), run("winter-river-chinook", "chinook", "Winter blackmouth", [{ m: 1, s: 2 }, { m: 2, s: 2 }])] },
  ],
};
// Out of date order on purpose: the live creel.json is too.
const creelDoc = {
  status: "ok", days: 60, since: "2026-10-26", source_url: "https://wdfw.wa.gov/fishing/reports/creel/puget", dataset_url: "https://data.wa.gov/d/baxp-it9f",
  note: "sample", species: ["coho", "chum"], latest_date: "2026-12-19",
  sites: { S1: { name: "Edmonds", area: "9", places: [] }, S2: { name: "Point Defiance", area: "11", places: [] } },
  rows: [
    { date: "2026-12-19", site: "S1", area: "9", anglers: 4, catch: { coho: 2 } },
    { date: "2026-12-05", site: "S2", area: "11", anglers: 10, catch: { chum: 30 } },
    { date: "2026-12-12", site: "S1", area: "9", anglers: 6, catch: { coho: 9 } },
  ],
};

// ---- time.js on its own ----

test("time.js: today() is the viewed day while viewing, the real day otherwise, on the Pacific calendar", () => {
  const { T } = boot([]);
  const real = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Los_Angeles", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
  assert.equal(T.today(), real);
  assert.deepEqual({ ...T.day() }, { ...T.realDay() });
  T.set(Date.UTC(2026, 11, 26, 3, 59)); // Dec 25, 19:59 PST: still the 25th in Washington
  assert.equal(T.today(), "2026-12-25");
  T.set(Date.UTC(2026, 11, 26, 8, 1)); // Dec 26, 00:01 PST
  assert.equal(T.today(), "2026-12-26");
  assert.deepEqual({ ...T.day() }, { y: 2026, m: 12, d: 26 });
  assert.equal(T.today(Date.now()), real, "a moment passed by hand is read whatever the scrubber says");
  T.set(null);
  assert.equal(T.live(), true);
  assert.equal(T.today(), real);
});

test("time.js: daysAgo is whole calendar days, never negative, across DST and New Year", () => {
  const { T } = boot([]);
  T.set(noonPT(2026, 12, 26));
  assert.equal(T.daysAgo("2026-12-26"), 0);
  assert.equal(T.daysAgo("2026-12-24"), 2);
  assert.equal(T.daysAgo("2026-12-28"), 0, "a later date is not minus two days ago");
  T.set(noonPT(2026, 11, 3)); // the day after the clocks go back
  assert.equal(T.daysAgo("2026-10-31"), 3);
  T.set(noonPT(2026, 3, 10)); // two days after they spring forward
  assert.equal(T.daysAgo("2026-03-07"), 3);
  T.set(noonPT(2027, 1, 1));
  assert.equal(T.daysAgo("2026-12-31"), 1);
  assert.equal(T.dayNum("2026-12-31") + 1, T.dayNum("2027-01-01"));
});

test("time.js: onOrBefore is the rule that keeps a viewed day from showing a record dated after it", () => {
  const { T } = boot([]);
  const rows = [{ date: "2026-12-24", n: 1 }, { date: "2026-12-26", n: 2 }, { date: "2026-12-25", n: 3 }];
  T.set(noonPT(2026, 12, 25));
  assert.deepEqual(T.onOrBefore(rows).map((r) => r.n), [1, 3], "order kept; the later record is gone");
  T.set(noonPT(2026, 12, 20));
  assert.deepEqual(T.onOrBefore(rows), []);
});

// ---- no panel keeps a clock of its own ----

test("runs, waters, stocking and reports read the day from time.js and follow the scrubber", () => {
  for (const n of ["runs", "waters", "stocking", "reports"]) {
    assert.equal(/America\/Los_Angeles|en-CA|86400000|new Date\(\)\.toLocale/.test(SRC[n]), false, `${n}.js works out a Pacific day for itself`);
    assert.equal(SRC[n].includes("window.SalishTime.onChange("), true, `${n}.js does not follow the scrubber`);
  }
  assert.match(SRC.runs, /function pacificNow\(\) \{ return window\.SalishTime\.day\(\); \}/);
  assert.match(SRC.runs, /function realNow\(\) \{ return window\.SalishTime\.realDay\(\); \}/);
  assert.match(SRC.waters, /function pacificNow\(\) \{ return window\.SalishTime\.day\(\); \}/);
  assert.match(SRC.waters, /function daysAgo\(iso\) \{ return window\.SalishTime\.daysAgo\(iso\); \}/);
  assert.match(SRC.stocking, /function daysAgo\(iso\) \{ return window\.SalishTime\.daysAgo\(iso\); \}/);
  assert.match(SRC.stocking, /function plantsAsOf\(w\) \{ return window\.SalishTime\.onOrBefore\(w\.plants\); \}/);
  assert.match(SRC.reports, /function known\(\) \{ return window\.SalishTime\.onOrBefore\(data\.rows\); \}/);
});

test("/map loads time.js before the add-ons that read it", () => {
  const html = read("site/map.html");
  assert.ok(html.indexOf('src="./time.js"') < html.indexOf('src="./loader.js"'));
});

// ---- the panels, with the scrubber moved ----

test("runs.js: 'now' is the viewed day, the same answer as a date passed by hand", async () => {
  const { ctx, T } = boot(["runs"], { files: { "runs.json": JSON.parse(read("site/data/runs.json")) } });
  const R = ctx.SalishRuns;
  await R.ready;
  const ids = (a) => [...a].map((r) => r.id).sort();
  T.set(noonPT(2027, 2, 15));
  assert.equal(R.activeNow().length > 0, true, "February has runs");
  assert.deepEqual(ids(R.activeNow()), ids(R.activeNow(new Date(noonPT(2027, 2, 15)))));
  assert.notDeepEqual(ids(R.activeNow()), ids(R.activeNow(new Date(noonPT(2026, 6, 15)))));
});

test("waters.js: the calendar follows the viewed day and says so, in runs.js's words", async () => {
  const { ctx, T } = boot(["waters"], { files: { "waters.json": watersDoc, "stocking.json": stockingDoc } });
  const W = ctx.SalishWaters;
  await W.ready;
  const live = W.calendarHTML("winter-river");
  const header = (html) => /rc-nowlab">([^<]*)/.exec(html)[1];
  assert.equal(header(live), "In now · " + MONTHS[T.day().m - 1]);
  assert.ok(live.includes("<span>Today</span>"));
  assert.ok(live.includes('class="rc-now wc-now"'), "no viewing mark while live");

  T.set(noonPT(2027, 2, 15));
  const away = W.calendarHTML("winter-river");
  assert.equal(header(away), "Viewing · February 2027");
  assert.ok(away.includes("<span>Viewing</span>"));
  assert.ok(away.includes('class="rc-now wc-now viewing"'));
  assert.deepEqual([...W.inNow("winter-river")].map((x) => x.name), ["Winter blackmouth"], "February on the river: the chinook run, not November's chum");
  assert.deepEqual([...W.inNow("late-lake")], []);
  T.set(noonPT(2026, 11, 15));
  assert.equal(header(W.calendarHTML("winter-river")), "Viewing · November 2026");
  assert.deepEqual([...W.inNow("winter-river")].map((x) => x.name), ["Fall chum"]);
});

test("waters.js: the list's summary line follows a change of viewed day under an open panel", async () => {
  const { ctx, T } = boot(["waters"], { files: { "waters.json": watersDoc, "stocking.json": stockingDoc } });
  const W = ctx.SalishWaters;
  await W.ready;
  W.open();
  const panel = ctx.document.body.kids.find((k) => k.id === "waters");
  const summary = () => panel.querySelector(".wl-sum").textContent;
  assert.match(summary(), /^4 waters · \d+ with fish in now \([A-Z][a-z]+\)$/);
  T.set(noonPT(2027, 2, 15));
  assert.equal(summary(), "4 waters · 1 with fish in February 2027");
  T.set(noonPT(2026, 6, 15));
  assert.equal(summary(), "4 waters · 0 with fish in June 2026");
});

test("stocking.js: the list, the map layer and 'days ago' are as the viewed day had them", async () => {
  const map = fakeMap();
  const { ctx, T } = boot(["stocking"], { files: { "stocking.json": stockingDoc }, map });
  const S = ctx.SalishStocking;
  await S.ready;
  S.show(true);
  await settle();
  const layer = () => [...map.sources["st-lakes"].data.features].map((f) => ({ ...f.properties })).sort((a, b) => a.id.localeCompare(b.id));
  const names = (a) => [...a].map((w) => w.name + ":" + w.ago);

  T.set(noonPT(2026, 12, 21));
  assert.deepEqual(names(S.recent(7)), ["Late Lake:1", "Late Only Lake:6"]);
  assert.deepEqual(layer(), [{ id: "early", name: "Early Lake", fish: 800, ago: 31 }, { id: "late", name: "Late Lake", fish: 4000, ago: 1 }, { id: "late-only", name: "Late Only Lake", fish: 500, ago: 6 }]);

  T.set(noonPT(2026, 12, 10)); // before two of the lakes were planted at all
  assert.deepEqual(names(S.recent(7)), [], "nothing was planted in the week to Dec 10");
  assert.deepEqual(names(S.recent(60)), ["Early Lake:20", "Late Lake:39"], "and in 60: Early Lake, then Late Lake's Nov 1 plant");
  assert.deepEqual(layer(), [{ id: "early", name: "Early Lake", fish: 800, ago: 20 }, { id: "late", name: "Late Lake", fish: 1000, ago: 39 }],
    "Late Lake carries only the fish planted by then; Late Only Lake, first planted Dec 15, is not on the layer");
});

test("stocking.js and waters.js give one plant one age, and neither shows a plant after the viewed day", async () => {
  const { ctx, T } = boot(["waters", "stocking"], { files: { "waters.json": watersDoc, "stocking.json": stockingDoc } });
  const W = ctx.SalishWaters, S = ctx.SalishStocking;
  await Promise.all([W.ready, S.ready]);

  T.set(noonPT(2026, 12, 21));
  const strip = W.calendarHTML("late-lake");
  assert.ok(strip.includes("Yesterday") && strip.includes("Dec 20"), "the lake sheet's first plant: Dec 20, yesterday");
  assert.equal(S.recent(7).find((w) => w.name === "Late Lake").ago, 1, "the list says the same");
  assert.ok(W.calendarHTML("late-only-lake").includes("Recently stocked"));

  T.set(noonPT(2026, 12, 10));
  const earlier = W.calendarHTML("late-lake");
  assert.equal(earlier.includes("Dec 20"), false, "a plant ten days after the viewed day is not shown");
  assert.ok(earlier.includes("39 days ago") && earlier.includes("Nov 1"), "the Nov 1 plant, aged from Dec 10: " + /Recently stocked[\s\S]*?<\/div><\/div>/.exec(earlier));
  assert.equal(W.calendarHTML("late-only-lake").includes("Recently stocked"), false, "this lake had not been planted yet");
});

test("reports.js: samples are counted and dated as the viewed day had them", async () => {
  const { ctx, els, T } = boot(["reports"], { files: { "creel.json": creelDoc } });
  const R = ctx.SalishReports;
  await R.ready;
  const label = () => els.crBtn.querySelector("small").textContent;
  assert.ok(label().includes("Dec 19"), label());

  T.set(noonPT(2026, 12, 18));
  assert.ok(label().includes("Dec 12") && !label().includes("Dec 19"), "the button names the latest sample the viewed day has: " + label());
  let h = R.hot(14);
  assert.equal(h.today, "2026-12-18");
  assert.equal(h.latest_date, "2026-12-12");
  assert.deepEqual([...h.areas].map((a) => a.area + ":" + a.anglers).sort(), ["11:10", "9:6"], "the Dec 19 sample is not counted");

  T.set(noonPT(2026, 12, 21));
  h = R.hot(14);
  assert.equal(h.latest_date, "2026-12-19");
  assert.deepEqual([...h.areas].map((a) => a.area + ":" + a.anglers).sort(), ["9:10"], "Dec 5 is 16 days before Dec 21: outside 14 days");
  assert.deepEqual([...R.hot(30).areas].map((a) => a.area + ":" + a.anglers).sort(), ["11:10", "9:10"], "inside 30");
  T.set(noonPT(2026, 12, 7));
  h = R.hot(14);
  assert.deepEqual([...h.areas].map((a) => a.area + ":" + a.anglers).sort(), ["11:10"], "on Dec 7 only Dec 5 had been sampled");
});

test("reports.js: an open list re-renders when the viewed day changes", async () => {
  const { ctx, T } = boot(["reports"], { files: { "creel.json": creelDoc } });
  const R = ctx.SalishReports;
  await R.ready;
  R.open({ days: 60 });
  const list = ctx.document.body.kids.find((k) => k.className === "cr-list");
  const rows = () => list.querySelector(".cr-rows").innerHTML;
  assert.ok(rows().includes("Dec 19"), "live: every sample is in the last 60 days");
  T.set(noonPT(2026, 12, 18));
  assert.equal(rows().includes("Dec 19"), false, "the Dec 19 sample is after the viewed day");
  assert.ok(rows().includes("Dec 12") && rows().includes("Dec 5"));
});
