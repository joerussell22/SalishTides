// The stateless trip plan (site/plan.js) and the share cards on every public page. Run: node --test scripts/test_plan.mjs
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import vm from "node:vm";
import { fileURLToPath } from "node:url";

const SITE = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "site");
const read = (p) => fs.readFileSync(path.join(SITE, p), "utf8");
const window = {};
vm.runInNewContext(read("plan.js"), { window, URLSearchParams });
const { parse, serialize } = window.SalishPlan;
const plain = (o) => JSON.parse(JSON.stringify(o));

test("a full plan link reads back as itself", () => {
  const link = "?mode=clam-beach&target=lake-trout&month=sep&area=8-1&skill=pro";
  assert.deepEqual(plain(parse(link)), { mode: "clam-beach", target: "lake-trout", month: "sep", area: "8-1", skill: "pro" });
  assert.equal(serialize(parse(link)), link);
});

test("loose spellings settle on one form; unknown or hostile values are dropped, never guessed", () => {
  assert.deepEqual(plain(parse("?mode=Clam+Beach&target=Coho&month=Sept&area=Point+No+Point")), { mode: "clam-beach", target: "coho", month: "sep", area: "point-no-point", skill: "weekend" });
  assert.equal(parse("?month=9").month, "sep");
  assert.deepEqual(plain(parse("?mode=drone&target=whale&month=13&area=%3Cscript%3E&skill=god")), { mode: "", target: "", month: "", area: "", skill: "weekend" });
  assert.equal(parse("?area=" + "a".repeat(41)).area, "");
});

test("other query parameters survive, and the default skill (Weekend Warrior) stays out of the link", () => {
  assert.equal(serialize({ target: "coho", skill: "weekend" }, "?utm=x&target=crab"), "?utm=x&target=coho");
  assert.equal(serialize({}, "?mode=boat&utm=x"), "?utm=x");
  assert.equal(serialize({}), "");
});

test("the plan keeps nothing: it saves no plan, and restores the picks and layers a visitor had saved", () => {
  const js = read("plan.js");
  assert.match(js, /keepSaved\(\["st-species", "st-layers-v1"\]/);
  assert.ok(read("species.js").includes('KEY = "st-species"') && read("app.js").includes('LAYERS_STATE_KEY = "st-layers-v1"'), "the saved keys are still the app's");
});

test("every public page loads plan.js and has a full share card whose image exists at the size it states", () => {
  const pages = fs.readdirSync(SITE).filter((f) => f.endsWith(".html") && f !== "book.html" && !/name="robots" content="noindex"/.test(read(f)));
  // book.html is in the Field Book lane (#234); its share card and plan.js line are a follow-up there.
  assert.ok(pages.includes("index.html") && pages.includes("map.html"));
  const base = "https://joerussell22.github.io/SalishTides/";
  for (const p of pages) {
    const html = read(p), tag = (k) => (html.match(new RegExp(`<meta (?:property|name)="${k}" content="([^"]+)">`)) || [])[1];
    for (const k of ["og:title", "og:description", "og:type", "og:image:alt"]) assert.ok(tag(k), `${p} ${k}`);
    assert.equal(tag("twitter:card"), "summary_large_image", p);
    assert.match(tag("og:description"), /Planning only, not navigation\.$/, p);
    assert.equal(tag("og:url"), base + ({ "index.html": "", "map.html": "map", "gear.html": "gear", "my-water.html": "my-water" }[p] ?? p), p);
    const img = tag("og:image");
    assert.ok(img.startsWith(base) && fs.existsSync(path.join(SITE, img.slice(base.length))), `${p} image exists`);
    const plate = Object.values(JSON.parse(read("assets/plates/manifest.json")).plates).find((x) => img.includes(x.slug));
    assert.equal(JSON.parse(read("assets/plates/facts.json")).plates[plate.id].status, "CLEAR", `${p} shares only a fact-checked plate`);
    assert.equal(+tag("og:image:height"), plate.editions.dark["1280"].h, `${p} image height`);
    assert.ok(html.includes('<script src="./plan.js" defer></script>'), `${p} loads plan.js`);
  }
});

// ---- a late lookup never takes the camera back (#130 review 8103963668). app.js's named-water block and plan.js run as shipped. ----
const APP = read("app.js").replace(/\r\n/g, "\n");
const AREA_JS = APP.slice(APP.indexOf("  function areaSlug("), APP.indexOf("  function currentState(")); // helpers, openingMove and the ?area= opener
async function openMap(url, act, { fail = false, early = false, store = {} } = {}) {
  let pins = 0;
  const on = {}, moves = [], answers = [], u = new URL(url, "https://example.test/map");
  const map = { c: { lng: -122.48, lat: 47.78 }, z: 9.2, busy: false, on() {}, getCenter() { return { ...this.c }; }, getZoom() { return this.z; }, isMoving() { return this.busy; },
    jumpTo(o) { moves.push("jumpTo"); this.c = { lng: o.center[0], lat: o.center[1] }; this.z = o.zoom ?? this.z; }, fitBounds() { moves.push("fitBounds"); this.c = { lng: -122.5, lat: 47.9 }; } };
  class Marker { setLngLat() { return this; } addTo() { pins++; return this; } }
  const w = { URL, URLSearchParams, Math, isFinite, setTimeout, map, SalishMap: map, maplibregl: { Marker }, location: { href: u.href, search: u.search, hash: u.hash, origin: u.origin, pathname: u.pathname },
    document: { readyState: "complete", querySelectorAll: () => [], getElementById: (id) => (id === "map" ? {} : null), createElement: () => ({ setAttribute() {} }) },
    addEventListener(n, f) { (on[n] ??= new Set()).add(f); }, removeEventListener(n, f) { on[n]?.delete(f); },
    fetchOnce: (f) => new Promise((ok, no) => answers.push(() => (fail ? no(new Error("offline")) : ok(JSON.parse(read(f)))))) };
  w.localStorage = { getItem: (k) => (k in store ? JSON.stringify(store[k]) : null) };
  const shown = [];
  w.SalishWaypoints = { list: () => store["st-waypoints"] ?? [], show: (lat, lon, own) => shown.push(own.id) };
  w.window = w; w.SalishReady = true;
  const at = (inside = "") => ({ closest: (sel) => (inside && sel.includes(inside) ? {} : null) });
  const fire = (type, more = {}) => [...(on[type] ?? [])].forEach((f) => f({ type, target: at(more.inside), ...more }));
  vm.createContext(w);
  vm.runInContext(AREA_JS, w);
  if (early) { answers.splice(0).forEach((f) => f()); await new Promise((r) => setTimeout(r, 5)); } // the places file beats the deferred plan.js
  vm.runInContext(read("plan.js"), w);
  if (typeof act === "function") act({ map, fire });
  const view = JSON.stringify([map.c, map.z]);
  answers.forEach((f) => f());
  await new Promise((r) => setTimeout(r, 5));
  if (act === "at") return { at: [map.c.lng, map.c.lat, map.z], moves, pins, shown };
  return { moves, kept: JSON.stringify([map.c, map.z]) === view, lookups: answers.length, listeners: ["pointerdown", "wheel", "keydown"].reduce((n, k) => n + (on[k]?.size ?? 0), 0) };
}
const LATE = { "?area=9": "fitBounds", "?area=edmonds": "jumpTo" };

test("an untouched map opens on the link's water, moved once by one owner; a tap on the bar or a Layers switch does not cancel that", async () => {
  for (const [q, how] of Object.entries(LATE)) for (const act of [null, ({ fire }) => { fire("pointerdown", { inside: "#layers" }); fire("pointerdown", { inside: ".stnav" }); fire("keydown", { key: "Tab" }); }]) {
    const r = await openMap(q, act);
    assert.deepEqual([r.moves, r.lookups, r.listeners], [[how], 1, 0], q);
  }
});

test("a pan, wheel, touch, key or newer target before the answer keeps the visitor's view, for a numbered area and a named place", async () => {
  const acts = {
    pan: ({ map }) => { map.c = { lng: -122.7, lat: 48.1 }; }, "zoom keys": ({ map }) => { map.z = 10.2; }, "mid-flight": ({ map }) => { map.busy = true; },
    wheel: ({ fire }) => fire("wheel"), "touch or click on a marker": ({ fire }) => fire("pointerdown"), "Enter on a search result": ({ fire }) => fire("keydown", { key: "Enter" }),
    "searched place": ({ map }) => { map.c = { lng: -123.1, lat: 48.2 }; map.z = 14; }
  };
  for (const q of Object.keys(LATE)) for (const [name, act] of Object.entries(acts)) {
    const r = await openMap(q, act);
    assert.deepEqual([r.moves, r.kept, r.listeners], [[], true, 0], `${q} after ${name}`);
  }
});

test("an exact #map= link wins with or without an area, and a failed lookup leaves the map alone and cleans up", async () => {
  assert.deepEqual(await openMap("#map=12/47.5/-122.5"), { moves: ["jumpTo"], kept: true, lookups: 0, listeners: 0 });
  for (const q of Object.keys(LATE)) {
    const both = await openMap(q + "#map=12/47.5/-122.5"), off = await openMap(q, null, { fail: true });
    assert.deepEqual([both.moves, both.kept, both.listeners], [["jumpTo"], true, 0], q);
    assert.deepEqual([off.moves, off.listeners], [[], 0], q);
  }
});

test("a named area opens however the link spells it, and app.js reads the same area plan.js does", async () => {
  const want = await openMap("?area=point-no-point", "at");
  assert.deepEqual([want.moves, want.pins], [["jumpTo"], 1]);
  for (const q of ["?area=Point+No+Point", "?area=%20Point_No%20%20Point%20", "?area=POINT-NO-POINT"]) assert.deepEqual(await openMap(q, "at"), want, q);
  assert.deepEqual(await openMap("?area=Edmonds", "at"), await openMap("?area=edmonds", "at"));
  const w = { URLSearchParams };
  vm.runInNewContext(AREA_JS.slice(0, AREA_JS.indexOf("  function savedPin(")) + "; this.slug = areaSlug;", w);
  for (const v of ["Edmonds", "Point No Point", "a__b", "-edmonds", "edmonds-", "a--b", "<script>", "é", "x".repeat(40), "x".repeat(41), ""]) assert.equal(w.slug("?area=" + encodeURIComponent(v)) ?? "", parse("?area=" + encodeURIComponent(v)).area, v);
  for (const v of ["9", "10", "8-1"]) { assert.equal(w.slug("?area=" + v), null, v); assert.deepEqual((await openMap("?area=" + v, "at")).moves, ["fitBounds"], v); }
});

test("a valid #map= view owns the camera whether the area answers before or after plan.js starts; the pin still comes", async () => {
  for (const early of [true, false]) {
    for (const q of ["?area=edmonds", "?area=Edmonds"]) assert.deepEqual(await openMap(q + "#map=12/47.5/-122.5", "at", { early }), { at: [-122.5, 47.5, 12], moves: ["jumpTo"], pins: 1, shown: [] }, `${q} early=${early}`);
    assert.deepEqual((await openMap("?area=edmonds#map=9.2/47.78/-122.48", "at", { early })).at, [-122.48, 47.78, 9.2], "even when it names the default view");
    for (const bad of ["", "#map=12/10/-122.5", "#map=x"]) assert.deepEqual((await openMap("?area=edmonds" + bad, "at", { early })).moves, ["jumpTo"], `no valid view (${bad}): the area opens`);
  }
});

test("?mode= has one owner: map-modes.js sets its layers, and plan.js only adds the target's", () => {
  assert.match(read("map-modes.js"), /normActivity\(q\.get\("mode"\)\)/);
  assert.doesNotMatch(read("plan.js"), /BOXES\[plan\.mode\]/);
});

test("My Water: a pin's link opens that pin, and Home Water is only where a plain visit starts", async () => {
  const store = { st_home_water: { id: "X", name: "X", lat: 48.1, lon: -122.7 }, "st-waypoints": [{ id: "launch:a b", name: "A", lat: 47.6, lon: -122.4 }, { id: "bad", lat: null, lon: 1 }] };
  const pin = "#wp=" + encodeURIComponent("launch:a b"), go = (url) => openMap(url, "at", { store });
  for (const early of [true, false]) for (const q of ["", "?area=Edmonds", "?area=9"]) {
    const r = await openMap(q + pin, "at", { store, early });
    assert.deepEqual([r.at, r.moves, r.shown], [[-122.4, 47.6, 12], ["jumpTo"], ["launch:a b"]], `${q || "no plan"}: the pin wins, once`);
  }
  assert.deepEqual((await go("")).at, [-122.7, 48.1, 9.2], "a plain visit opens on Home Water at the usual zoom");
  assert.deepEqual((await go("#map=12/47.5/-122.5")).at, [-122.5, 47.5, 12], "an exact link beats Home Water");
  assert.deepEqual((await go("?area=9")).moves, ["fitBounds"], "a plan's area beats Home Water");
  for (const bad of ["#wp=bad", "#wp=gone", "#wp=%E0%A4%A"]) assert.deepEqual((await go(bad)).at, [-122.7, 48.1, 9.2], `${bad}: no such pin, so a plain visit`);
});
