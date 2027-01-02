// My Water's coordinates and GPX file (site/my-water.js). Run: node --test scripts/test_my_water.mjs
import assert from "node:assert/strict";
import fs from "node:fs";
import test from "node:test";
import vm from "node:vm";

const js = fs.readFileSync(new URL("../site/my-water.js", import.meta.url), "utf8"), window = {};
vm.runInNewContext(js, { window });
const { gpx, ddm } = window.SalishMyWater;

test("coordinates read in degrees and decimal minutes, and minutes never show as 60", () => {
  assert.equal(ddm(47.6812, -122.4085), "47° 40.872' N 122° 24.510' W");
  assert.equal(ddm(47.999999, -122.0000001), "48° 00.000' N 122° 00.000' W");
});

test("GPX 1.1: every pin once, in schema order, escaped, with the planning line; unusable rows are left out", () => {
  const out = gpx([{ id: "a", name: 'Tom & "Jo" <1>', lat: 47.5, lon: -122.25, t: "2026-12-25T10:00:00Z", notes: "rip\u0007 line" }, { id: "b", name: "B", lat: 48, lon: -123 }, { id: "c", name: "bad", lat: null, lon: 1 }], "2026-12-25T12:00:00.000Z");
  assert.match(out, /<gpx version="1\.1" creator="SalishTides" xmlns="http:\/\/www\.topografix\.com\/GPX\/1\/1">/);
  assert.ok(out.includes('<wpt lat="47.500000" lon="-122.250000"><time>2026-12-25T10:00:00.000Z</time><name>Tom &amp; &quot;Jo&quot; &lt;1&gt;</name><desc>rip line · Planning only, not navigation.</desc></wpt>'));
  assert.equal(out.match(/<wpt /g).length, 2);
});

test("My Water reads only the public water index and NOAA station list, even offline", async () => {
  assert.deepEqual(js.match(/fetch\([^)]*\)/g), ['fetch("./data/" + file)']);
  assert.deepEqual(js.match(/(?<!function )readFeed\([^)]*\)/g), ['readFeed("boot.json")', 'readFeed("predictions.json")']);
  assert.equal(/sendBeacon|XMLHttpRequest|<form/.test(js), false);
  const p = openPage([A, B]);
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(p.requests, [["./data/boot.json"], ["./data/predictions.json"]], "no coordinates, notes, query, or request bodies");
  assert.equal(p.ids.mwHome.disabled, true);
  assert.match(p.ids.mwHomeNote.textContent, /unavailable/);
  assert.deepEqual(p.stored(), [A, B], "a failed catalog load cannot mutate saved waypoints");
});

test("the page gives an accurate browser-storage and deletion notice without a privacy overclaim (#236)", () => {
  const html = fs.readFileSync(new URL("../site/my-water.html", import.meta.url), "utf8");
  assert.match(html, /<p class="eyebrow">Personal logbook · Saved in this browser<\/p>/);
  assert.match(html, /Your trips, home water and waypoints are saved in this browser\. Clearing site data removes them\./);
  assert.doesNotMatch(html, /only on this device|never leaves/i);
});

// ---- a list change from another tab while a note is being typed (#132 review 8107770281). The page script runs as shipped on a small DOM. ----
function openPage(points) {
  const store = { "st-waypoints": JSON.stringify(points) }, on = {}, ids = {};
  class El {
    constructor(tag) { this.tag = tag; this.children = []; this.on = {}; this.textContent = ""; this.attrs = {}; this.value = ""; }
    get tBodies() { return [this.body ??= new El("tbody")]; }
    get options() { return [{}]; }
    setAttribute(k, v) { this.attrs[k] = v; }
    addEventListener(n, f) { (this.on[n] ??= []).push(f); }
    fire(n) { (this.on[n] ?? []).forEach((f) => f.call(this)); }
    remove() { const c = this.parent?.children; if (c) c.splice(c.indexOf(this), 1); this.parent = null; }
    insertBefore(el, ref) { el.remove(); this.children.splice(ref ? this.children.indexOf(ref) : this.children.length, 0, el); el.parent = this; return el; }
    appendChild(el) { return this.insertBefore(el, null); }
    add(option) { this.appendChild(option); }
  }
  class Option extends El {
    constructor(name, value) { super("option"); this.textContent = name; this.value = value; }
  }
  const document = { getElementById: (id) => (ids[id] ??= new El(id)), createElement: (t) => new El(t) };
  const localStorage = { getItem: (k) => store[k] ?? null, setItem: (k, v) => { if (localStorage.full) throw new Error("full"); store[k] = v; } };
  const w = { document, addEventListener: (n, f) => { (on[n] ??= []).push(f); } };
  const requests = [];
  const fetch = async (...args) => { requests.push(args); throw new Error("offline"); };
  vm.runInNewContext(js, { window: w, document, localStorage, Option, fetch, setTimeout });
  const rows = () => ids.mwTable.tBodies[0].children.map((tr) => ({ tr, name: tr.children[0].textContent, pos: tr.children[1].textContent, note: tr.children[2].children[0] }));
  return { rows, localStorage, requests, ids, said: () => ids.mwSaid?.textContent ?? "", units: () => ids.mwUnits.fire("click"), stored: () => JSON.parse(store["st-waypoints"]),
    otherTab(list) { store["st-waypoints"] = JSON.stringify(list); on.storage.forEach(fn => fn({ key: "st-waypoints" })); }, storeOnly(list) { store["st-waypoints"] = JSON.stringify(list); } };
}
const A = { id: "a", name: "A", lat: 47.6, lon: -122.4, notes: "before" }, B = { id: "b", name: "B", lat: 47.7, lon: -122.5, notes: "bee" };

test("a note being typed survives another tab's change, keeps its own box, and saves beside that change", () => {
  const p = openPage([A, B]), box = p.rows()[0].note;
  box.value = "pending edit";
  p.otherTab([A, { ...B, name: "B2", notes: "bee2" }]);
  assert.equal(p.rows()[0].note, box, "the same box, so focus and cursor stay");
  assert.deepEqual(p.rows().map((r) => [r.name, r.note.value]), [["A", "pending edit"], ["B2", "bee2"]]);
  p.units(); assert.equal(p.rows()[0].note, box); assert.equal(box.value, "pending edit"); assert.equal(p.rows()[0].pos, "47.60000, -122.40000");
  p.otherTab([{ id: "n", name: "New", lat: 48, lon: -123 }, { ...B, name: "B2", notes: "bee2" }, A]);
  assert.deepEqual(p.rows().map((r) => r.name), ["New", "B2", "A"]); assert.equal(p.rows()[2].note, box, "added and reordered points leave it alone");
  box.fire("blur");
  assert.deepEqual(p.stored().map((w) => [w.id, w.name, w.notes]), [["n", "New", undefined], ["b", "B2", "bee2"], ["a", "A", "pending edit"]]);
  p.otherTab([{ ...A, notes: "from the other tab" }]); assert.equal(box.value, "from the other tab", "once saved, the box follows the list again");
});

test("a point removed in another tab is never brought back, nor its note put on another point; the typed words are shown", () => {
  for (const eventFirst of [true, false]) {
    const p = openPage([A, B]), box = p.rows()[0].note;
    box.value = "pending edit";
    if (eventFirst) p.otherTab([B]); else p.storeOnly([B]);
    box.fire("change"); box.fire("blur");
    assert.deepEqual(p.stored(), [B]); assert.deepEqual(p.rows().map((r) => [r.name, r.note.value]), [["B", "bee"]]);
    assert.equal(p.said(), "A was removed in another tab. Copy your unsaved note below.\npending edit");
  }
});

test("a failed save keeps the words and tries again; an untouched box writes nothing", () => {
  const p = openPage([A, B]), box = p.rows()[0].note;
  p.localStorage.full = true; box.fire("blur"); assert.equal(p.said(), "");
  box.value = " typed "; box.fire("change"); assert.match(p.said(), /Could not save/);
  p.otherTab([A, B]); assert.equal(box.value, " typed ");
  p.localStorage.full = false; box.fire("blur"); assert.equal(p.stored()[0].notes, "typed"); assert.match(p.said(), /Note saved/);
});

const mapJs = fs.readFileSync(new URL("../site/app.js", import.meta.url), "utf8");
const viewSource = mapJs.slice(mapJs.indexOf("  function savedWaterView("), mapJs.indexOf("  var camera = returnCamera()"));
function openingView(hash = "", search = "", home = A, pins = [B]) {
  const localStorage = { getItem(key) { return JSON.stringify(key === "st_home_water" ? home : pins); } };
  return vm.runInNewContext(viewSource + "savedWaterView()", { location: { hash, search }, URLSearchParams, localStorage });
}

test("My Water opens the selected pin by local ID and keeps coordinates and notes out of the link", () => {
  const pin = { ...A, id: "place:west point" };
  const href = openPage([pin]).rows()[0].tr.children[3].children[0].href;
  assert.equal(href, "./map#wp=place%3Awest%20point");
  const view = openingView(href.slice(href.indexOf("#")), "", B, [pin]);
  assert.equal(view.pin, pin.id);
  assert.deepEqual(Array.from(view.center), [pin.lon, pin.lat]);
  assert.equal(view.zoom, 12);
});

test("Home Water does not override an explicit map or area, and stale pins do not land at home", () => {
  const home = openingView();
  assert.deepEqual(Array.from(home.center), [A.lon, A.lat]);
  assert.equal(openingView("", "?area=west-point"), null);
  assert.equal(openingView("#map=12/47/-122"), null);
  assert.equal(openingView("#wp=missing"), null);
  assert.equal(openingView("#wp=%"), null);
  assert.equal(openingView("", "", { lat: "47", lon: -122 }), null);
  assert.equal(openingView("", "", { lat: 97, lon: -122 }), null);
  assert.equal(vm.runInNewContext(viewSource + "savedWaterView()", { location: { hash: "#wp=private" }, URLSearchParams }), null);
});
