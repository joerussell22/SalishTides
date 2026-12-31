import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import trips from "../site/trip-pair.js";

const read = name => readFileSync(new URL("../site/" + name, import.meta.url), "utf8");
const waters = JSON.parse(read("data/waters.json"));
const places = JSON.parse(read("data/places.geojson"));
const holes = JSON.parse(read("data/hotspots.json"));
const root = "https://salish.test/SalishTides/";
const ms = Date.parse("2027-01-06T07:25:14.138Z");
const date = "2027-01-03";
const selection = trips.timing({ date }, { isNow: false, targetMs: ms });
const primary = { ...trips.resolve({ kind: "water", id: "green-river" }, waters), ...selection, lesson: "rivers" };
const backup = { ...trips.resolve({ kind: "place", id: "pier:Alki Beach Pier" }, places), ...selection, lesson: "salt" };
function storage() {
  const saved = new Map();
  const db = {
    getItem: key => saved.get(key) || null, setItem: (key, value) => saved.set(key, value),
    removeItem: key => saved.delete(key)
  };
  trips.update(db, "primary", primary);
  trips.update(db, "backup", backup);
  return db;
}
test("both slots carry only a public place, Pacific trip day and independent exact UTC instant", () => {
  const db = storage();
  for (const item of Object.values(trips.load(db))) {
    const chart = new URL(trips.chartUrl(item), root), lesson = new URL(trips.lessonUrl(item), root);
    assert.equal(chart.pathname, "/SalishTides/map");
    assert.equal(lesson.pathname, "/SalishTides/read.html");
    assert.equal(lesson.hash, "#ch-" + item.lesson);
    const fields = { spot: item.kind + ":" + item.id, date, at: String(ms) };
    assert.deepEqual(Object.fromEntries(chart.searchParams), fields);
    assert.deepEqual(Object.fromEntries(lesson.searchParams), { from_map: "1", ...fields });
    assert.equal(trips.publicSpot(lesson.search, db), fields.spot);
    assert.equal(trips.publicSpot(chart.search, db), fields.spot);
    assert.equal(trips.publicSpot(lesson.search + "&month=jan", db), fields.spot);
    assert.equal(trips.current(lesson.search, db).forecast, ms);
    assert.match(trips.when(item), /Jan 3, 2027.*Jan 5, 2027.*11:25 PM PST/);
    assert.doesNotMatch(lesson.search, /address|name=|accessPoint|notes|wp=|lat=|lon=|chartCamera/);
  }
});
test("month-only and future plans never acquire an invented time, day or month", () => {
  const db = storage();
  const place = trips.resolve({ kind: "hole", id: "admiralty-bay" }, holes);
  const item = { ...place, lesson: "salt", ...trips.timing({month: "jul"}, {isNow:true}) };
  trips.update(db, "backup", item);
  assert.equal(trips.chartUrl(item), "./map?spot=hole%3Aadmiralty-bay&month=jul");
  assert.equal(trips.publicSpot(new URL(trips.lessonUrl(item), root).search, db), "hole:admiralty-bay");
  const future = { ...primary, day: "2032-02-29", forecast: null };
  trips.update(db, "primary", future);
  assert.equal(trips.chartUrl(future), "./map?spot=water%3Agreen-river&date=2032-02-29");
  assert.equal(trips.chartUrl({ ...future, day: "2033-02-29" }), "");
  assert.equal(trips.forecastNotice(future, ms), "");
});
test("missing records, private pins, duplicate or changed parameters cannot select a saved place", () => {
  const db = storage(), q = new URL(trips.lessonUrl(primary), root).search;
  for (const value of [q.replace("green-river", "green-branch"), q.replace(date, "2027-01-05"),
    q.replace(String(ms), String(ms + 1)), q.replace(/&at=\d+/, ""),
    q + "&at=" + ms, q + "&spot=water%3Agreen-river", q + "&wp=private", q + "&lat=47",
    q + "&date=" + date, q + "&month=mar", q + "&from_map=1"]) {
    assert.equal(trips.publicSpot(value, db), "", value);
  }
  for (const id of ["private", "pin-3", "wp_123", "gps", "lat-80", "waypoint", "47.2101,-122.4782"]) {
    assert.equal(trips.lessonUrl({ ...primary, id }), "");
    assert.equal(trips.chartUrl({ ...primary, id }), "");
  }
  assert.equal(trips.publicSpot(q, { getItem() { throw new Error("blocked"); } }), "");
  assert.equal(trips.publicSpot(q, { getItem() { return "invalid json"; } }), "");
  trips.update(db, "primary", null);
  assert.equal(trips.publicSpot(q, db), "");
});
test("expired and out-of-window forecasts keep the requested instant and explain why it cannot be shown", () => {
  assert.match(trips.forecastNotice(primary, ms), /has passed/);
  assert.match(trips.forecastNotice(primary, ms + 1), /has passed/);
  assert.match(trips.forecastNotice(primary, ms - 36 * 3600000 - 1), /outside.*36-hour/);
  assert.equal(trips.forecastNotice(primary, ms - 36 * 3600000), "");
  assert.equal(trips.forecastNotice(primary, ms - 1), "");
  assert.equal(new URL(trips.chartUrl(primary), root).searchParams.get("at"), String(ms));
});
test("the offline reader shows the matching trip before any enhancement and binds a visible chart return", () => {
  for (const item of [primary, backup]) {
    const db = storage(), location = new URL(trips.lessonUrl(item), root);
    const element = () => ({ children: [], append(...nodes) { this.children.push(...nodes); },
      setAttribute(name, value) { this[name] = value; } });
    const chart = { ...element(), hidden:true };
    let details, bound;
    const reader = { querySelector: () => ({ after(node) { details = node; } }) };
    const document = { getElementById: key => ({ returnChart: chart, reader })[key], createElement: element };
    const window = { document, navigator: { onLine: false }, localStorage: {getItem: db.getItem},
      SalishPlan: { bindMapReturn(anchor, spot) { bound = { anchor, spot }; } } };
    const context = { window, document, location, URLSearchParams, URL };
    runInNewContext(read("trip-pair.js"), context);
    runInNewContext(read("reader.js"), context);
    assert.equal(chart.hidden, false);
    assert.deepEqual(bound, { anchor: chart, spot: item.kind + ":" + item.id });
    assert.equal(details.children[0].textContent, item.name);
    assert.match(details.children[1].textContent, /Jan 3, 2027.*Jan 5, 2027.*11:25 PM PST/);
    window.SalishPlan = undefined;
    runInNewContext(read("reader.js"), context);
    assert.equal(chart.href, trips.chartUrl(item), "without nav.js an offline tab still has the complete return route");
  }
});
test("reader and reference manual load the local pair validator before shared navigation", () => {
  for (const page of ["read.html", "book.html", "community.html"]) {
    const html = read(page);
    assert.match(html, /<script src="\.\/trip-pair\.js" defer><\/script>\s*<script src="\.\/nav\.js" defer><\/script>/);
  }
});

test("the actual shared planner carries both slots from a lesson to Chart, manual and Dock without private fields", () => {
  const db = storage();
  for (const item of [primary, backup]) {
    const url = trips.lessonUrl(item), location = new URL(url, root);
    const element = () => ({ append(){}, setAttribute(k,v) { this[k] = v; },
      getAttribute(k){ return this[k]; }, addEventListener(){}, hasAttribute(){return false;} });
    const chart = { ...element(), hidden:true, href:"./map" }, manual = { ...element(), href:"./book.html" };
    const reader = { querySelector: () => ({ after() {} }) };
    const document = { getElementById: key => ({ returnChart: chart, reader })[key],
      querySelector: () => null, querySelectorAll: q => q === "a.reference" ? [manual] : [chart], createElement: element };
    const history = { state: {} };
    const window = { document, location, history, localStorage: {getItem:db.getItem}, addEventListener(){} };
    const context = {window, document, history, location, URLSearchParams, URL};
    runInNewContext(read("trip-pair.js"), context);
    const nav = read("nav.js"), begin = nav.indexOf("// Shared trip context.");
    assert.notEqual(begin, -1);
    runInNewContext(nav.slice(begin), context);
    runInNewContext(read("reader.js"), context);
    assert.equal(chart.hidden, false);
    for (const [route, path] of [[chart.href, "map"], [manual.href, "book.html"],
      [window.SalishPlan.url("./community.html"), "community.html"]]) {
      const link = new URL(route, root);
      assert.equal(link.pathname, "/SalishTides/" + path);
      const expected = { month:"jan", date, at:String(ms), spot:item.kind + ":" + item.id };
      if (path !== "map") expected.from_map = "1";
      assert.deepEqual(Object.fromEntries(link.searchParams), expected);
      assert.equal(trips.publicSpot(link.search, db), expected.spot);
    }
  }
});

test("saved public chart URLs round-trip through the real clock with no rounding or silent fallback", () => {
  const window = {};
  let now;
  const Clock = class extends Date { static now() { return now; } };
  const element = () => ({ children: [], appendChild(child) { this.children.push(child); },
    setAttribute(k, v) { this[k] = v; }, remove() { this.removed = true; }, addEventListener() {} });
  const document = { documentElement: {classList:{toggle(){}}}, createElement:element, body:element(), head:element() };
  runInNewContext(read("time.js"), { window, document, Date: Clock });
  for (const item of [primary, backup]) {
    const url = new URL(trips.chartUrl(item), root);
    const target = Number(url.searchParams.get("at"));
    const scrub = window.SalishTimeScrubber;
    for (const remaining of [1, 6 * 3600000 + 321, 36 * 3600000]) {
      now = ms - remaining;
      scrub.restore(target);
      assert.equal(window.SalishTime.live(), false);
      assert.equal(window.SalishTime.now(), ms);
      assert.equal(scrub.getState().targetMs, ms);
      const saved = trips.timing({ date: url.searchParams.get("date") }, scrub.getState(), window.SalishTime, now);
      assert.deepEqual(saved, selection, "re-saving a restored trip preserves its independent Pacific date");
    }
    for (const expired of [true, false]) {
      now = expired ? ms + 1 : ms - 36 * 3600000 - 1;
      const result = scrub.restore(target);
      assert.match(result.notice, expired ? /passed/i : /outside/i);
      const notice = document.body.children.at(-1);
      assert.equal(notice.role, "status");
      assert.equal(notice.textContent, result.notice);
      assert.match(notice.textContent, /showing now/i);
      assert.equal(window.SalishTime.live(), true);
      assert.equal(scrub.getState().isNow, true);
    }
  }
});
