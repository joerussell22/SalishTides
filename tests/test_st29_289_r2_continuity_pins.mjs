// ST29-289-BUILD-R2 Items 2 & 3 + Joe regression ST29-EDMONDS-01 acceptance tests.
// Run: node --test tests/test_st29_289_r2_continuity_pins.mjs
import test from "node:test";
import assert from "node:assert/strict";
import vm from "node:vm";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(__dirname, "..");
const read = rel => readFileSync(resolve(ROOT, rel), "utf8");
const req = createRequire(import.meta.url);

test("1. Item 2: SalishMapIntent.reconcileContext reconciles Ballinger Fresh/Shore -> Jefferson Head (unresolved, no Boat inferred) -> explicit Boat -> valid same-access", () => {
  const intentApi = req("../site/map-intent.js");
  assert.equal(typeof intentApi.reconcileContext, "function", "map-intent.js must export reconcileContext");

  // Ballinger Fresh+Shore -> Jefferson Head (Salt, small_boat only)
  const jeff = { kind: "hole", id: "jefferson-head", water: "salt", access: ["boat"] };
  const afterJeff = intentApi.reconcileContext({ activity: "rivers", water: "fresh", access: "shore" }, jeff);
  assert.equal(afterJeff.water, "salt");
  assert.equal(afterJeff.access, undefined, "incompatible Shore must become unresolved, NEVER infer Boat from Salt");
  assert.equal(afterJeff.activity, "all");

  // Explicit Boat on Jefferson Head -> valid same-access another boat hole/launch preserves Boat
  const otherBoat = { kind: "hole", id: "possession-bar", water: "salt", access: ["boat"] };
  const keepBoat = intentApi.reconcileContext({ activity: "boat", water: "salt", access: "boat" }, otherBoat);
  assert.deepEqual(keepBoat, { activity: "boat", water: "salt", access: "boat" });

  // Boat -> Ballinger Lake (Fresh, shore only) clears Boat to unresolved
  const ballinger = { kind: "water", id: "ballinger-lake", water: "fresh", access: ["shore"] };
  const backFresh = intentApi.reconcileContext({ activity: "boat", water: "salt", access: "boat" }, ballinger);
  assert.equal(backFresh.water, "fresh");
  assert.equal(backFresh.access, undefined, "incompatible Boat must become unresolved on Ballinger");
  assert.equal(backFresh.activity, "rivers");

  // Unknown-access water (access: null) clears prior access to unresolved
  const unknownAccess = { kind: "water", id: "skagit-river", water: "fresh", access: null };
  const unres = intentApi.reconcileContext({ activity: "rivers", water: "fresh", access: "shore" }, unknownAccess);
  assert.equal(unres.water, "fresh");
  assert.equal(unres.access, undefined);
  assert.equal(unres.activity, "rivers");

  // Any water + Boat -> saltwater boat launch keeps water unset (preserves public_card_return.py)
  const anyBoat = intentApi.reconcileContext({ activity: "boat" }, { kind: "place", id: "launch:Test", water: "salt", access: ["boat", "crab"] });
  assert.equal(anyBoat.activity, "boat");
  assert.equal(anyBoat.water, undefined);
});

test("2. Item 2: map-modes.js syncPlace atomically syncs URL, localStorage, stModes history, SalishPlan, and prevents silent wrong trip saves", () => {
  const storage = new Map([["st_activity", "rivers"], ["st_water", "fresh"], ["st_access", "shore"]]);
  const localStorage = {
    getItem: k => (storage.has(k) ? storage.get(k) : null),
    setItem: (k, v) => storage.set(k, String(v)),
    removeItem: k => storage.delete(k)
  };
  const listeners = {};
  const dispatched = [];
  const docElAttrs = {};
  const location = new URL("https://test.invalid/guide/map?spot=water%3Aballinger-lake&water=fresh&access=shore&activity=rivers&date=2026-12-20");
  const history = {
    state: { stMapCard: { kind: "water", id: "ballinger-lake" }, stModes: { activity: "rivers", water: "fresh", access: "shore", view: "live" } },
    replaceState(next, _, url) {
      this.state = next;
      if (url) {
        const u = new URL(url, location);
        location.pathname = u.pathname;
        location.search = u.search;
        location.hash = u.hash;
      }
    },
    pushState(next, _, url) { this.replaceState(next, _, url); }
  };
  function makeEl(tag = "div") {
    return {
      tagName: tag.toUpperCase(),
      attrs: {},
      children: [],
      style: {},
      className: "",
      dataset: {},
      setAttribute(k, v) { this.attrs[k] = String(v); },
      getAttribute(k) { return this.attrs[k] ?? null; },
      removeAttribute(k) { delete this.attrs[k]; },
      hasAttribute(k) { return Object.hasOwn(this.attrs, k); },
      appendChild(c) { this.children.push(c); return c; },
      append(...cs) { this.children.push(...cs); },
      insertBefore(c) { this.children.push(c); return c; },
      addEventListener() {},
      querySelector: () => makeEl(),
      querySelectorAll: () => []
    };
  }
  const body = makeEl("body");
  const document = {
    readyState: "complete",
    documentElement: {
      setAttribute(k, v) { docElAttrs[k] = String(v); },
      getAttribute(k) { return docElAttrs[k] ?? null; }
    },
    body,
    getElementById: id => (id === "map" ? makeEl("div") : null),
    querySelector: () => null,
    querySelectorAll: () => [],
    createElement: makeEl,
    addEventListener() {}
  };
  const window = {
    location,
    history,
    localStorage,
    performance: { getEntriesByType: () => [] },
    addEventListener(k, fn) { (listeners[k] ||= []).push(fn); },
    dispatchEvent(e) {
      dispatched.push(e);
      (listeners[e.type] || []).forEach(fn => fn(e));
    },
    matchMedia: () => ({ matches: false, addEventListener() {} })
  };
  const ctx = vm.createContext({
    window, self: window, globalThis: window, document, location, history, localStorage,
    URL, URLSearchParams,
    CustomEvent: class { constructor(type, opts) { this.type = type; this.detail = opts?.detail; } },
    Event: class { constructor(type) { this.type = type; } }
  });
  vm.runInContext(read("site/map-intent.js"), ctx);
  vm.runInContext(read("site/map-modes.js"), ctx);

  assert.equal(typeof window.SalishModes.syncPlace, "function", "SalishModes must expose syncPlace");
  window.SalishModes.syncPlace({ kind: "hole", id: "jefferson-head", water: "salt", access: ["boat"] });

  const state = window.SalishModes.get();
  assert.equal(state.water, "salt");
  assert.equal(state.access, undefined, "no Boat inferred from Salt");
  assert.equal(state.activity, "all");
  assert.equal(localStorage.getItem("st_water"), "salt");
  assert.equal(localStorage.getItem("st_access"), null, "stale shore access removed from localStorage");
  assert.equal(localStorage.getItem("st_activity"), "all");
  assert.equal(history.state.stModes.water, "salt");
  assert.equal(history.state.stModes.access, undefined);
  assert.equal(new URLSearchParams(location.search).get("water"), "salt");
  assert.equal(new URLSearchParams(location.search).get("access"), null);
  assert.equal(new URLSearchParams(location.search).get("date"), "2026-12-20", "Pacific planning date preserved");
  assert.equal(new URLSearchParams(location.search).get("kind"), "hole", "selected public kind persisted in safe URL");
  assert.equal(new URLSearchParams(location.search).get("spot"), "jefferson-head", "selected public place ID persisted in safe URL (stale ballinger replaced)");

  // Explicit Boat selection updates atomically
  window.SalishModes.setAccess("boat");
  assert.equal(window.SalishModes.get().water, "salt");
  assert.equal(window.SalishModes.get().access, "boat");
  assert.equal(localStorage.getItem("st_access"), "boat");

  // today.js must not leak freshwater under Salt + unresolved access; waters.js must hide under Salt
  const todaySrc = read("site/today.js");
  assert.match(todaySrc, /state\.water|water\s*===\s*["']salt["']/, "today.js must respect state.water");
  const watersSrc = read("site/waters.js");
  assert.match(watersSrc, /water\s*===\s*["']salt["']/, "waters.js must suppress freshwater pills under salt");
});

test("3. Item 2 + Item 3: lake-trips.js open() uses SalishIntent & canonical area, respects shared pinEligibility, restores aria-label after MapLibre addTo, keeps 6 links & reference-only", () => {
  const intentApi = req("../site/map-intent.js");
  assert.equal(typeof intentApi.pinEligibility, "function", "map-intent.js must export shared pinEligibility");

  const pins = [], events = [], shown = [], changes = {}, handlers = {}, syncedPlaces = [], intentSelected = [];
  let modeState = { activity: "all" };
  const map = {
    zoom: 13,
    getZoom() { return this.zoom; },
    getBounds() { return { contains: () => true }; },
    jumpTo(v) { this.last = v; this.zoom = v.zoom; changes.moveend?.(); },
    on(k, f) { changes[k] = f; },
    off(k) { delete changes[k]; }
  };
  // Simulate REAL MapLibre Marker.addTo() overwriting aria-label to "Map marker"!
  class Marker {
    constructor({ element }) { this.button = element; }
    setLngLat(xy) { this.xy = xy; return this; }
    addTo() {
      this.button.setAttribute("aria-label", "Map marker");
      pins.push(this);
      return this;
    }
    remove() { this.removed = true; }
  }
  const winListeners = {};
  const document = {
    createElement: () => ({
      dataset: {},
      setAttribute(k, v) { this[k] = v; },
      getAttribute(k) { return this[k]; },
      addEventListener(k, f) { this[k] = f; }
    }),
    addEventListener(k, f) { handlers[k] = f; },
    removeEventListener(k) { delete handlers[k]; }
  };
  const window = {
    maplibregl: { Marker },
    SalishMapIntent: intentApi,
    SalishIntent: {
      read: () => ({ plan: modeState }),
      select: v => intentSelected.push(v)
    },
    SalishModes: {
      get: () => modeState,
      syncPlace: ctx => syncedPlaces.push(ctx)
    },
    addEventListener(k, f) { (winListeners[k] ||= []).push(f); },
    removeEventListener(k, f) { winListeners[k] = (winListeners[k] || []).filter(x => x !== f); },
    dispatchEvent(e) {
      events.push(e);
      (winListeners[e.type] || []).forEach(fn => fn(e));
    }
  };
  class CustomEvent { constructor(type, { detail }) { this.type = type; this.detail = detail; } }
  vm.runInNewContext(read("site/lake-camping.js"), { window });
  vm.runInNewContext(read("site/lake-trips.js"), { window, document, CustomEvent });

  const api = window.SalishLakeTrips;
  assert.ok(api.mount(map, (html, p) => shown.push({ html, p })));

  // After MapLibre mount, EVERY Potholes pin must have a unique meaningful aria-label (never "Map marker")
  const labels = pins.map(m => m.button["aria-label"]);
  assert.equal(labels.length, 5);
  assert.ok(labels.every(l => l && l !== "Map marker"), `MapLibre clobbered aria-label: ${JSON.stringify(labels)}`);
  assert.equal(new Set(labels).size, 5, "all 5 Potholes pins must have unique accessible names");

  // Pin eligibility matrix under Fresh+Shore, Fresh+Boat, Salt+Boat, Crab, Clam
  function visibleIds(nextState) {
    modeState = nextState;
    window.dispatchEvent(new CustomEvent("salish:activity", { detail: nextState }));
    return pins.filter(m => !m.button.hidden).map(m => {
      const p = api.points().find(pt => pt.lon === m.xy[0] && pt.lat === m.xy[1]);
      return p.id;
    }).sort();
  }
  assert.deepEqual(
    visibleIds({ activity: "rivers", water: "fresh", access: "shore" }),
    ["medicare-beach", "potholes-reservoir", "potholes-state-park"],
    "Fresh+Shore: lake reference + park reference + Medicare Beach only (no boat ramps)"
  );
  assert.deepEqual(
    visibleIds({ activity: "rivers", water: "fresh", access: "boat" }),
    ["crab-creek-potholes", "glen-williams", "potholes-reservoir", "potholes-state-park"],
    "Fresh+Boat: lake/park references + boat ramps only (no shore-only Medicare Beach)"
  );
  assert.deepEqual(
    visibleIds({ activity: "boat", water: "salt", access: "boat" }),
    [],
    "Salt+Boat: ALL 5 Potholes pins hidden"
  );
  assert.deepEqual(visibleIds({ activity: "crab", water: "salt" }), [], "Crab: ALL 5 Potholes pins hidden");
  assert.deepEqual(visibleIds({ activity: "clam", water: "salt" }), [], "Clam: ALL 5 Potholes pins hidden");

  // Coastal pin eligibility via same shared predicate
  const coastPin = { water: "salt", access: ["boat"], reference: true };
  assert.equal(intentApi.pinEligibility(coastPin, { activity: "boat", water: "salt", access: "boat" }).visible, true);
  assert.equal(intentApi.pinEligibility(coastPin, { activity: "boat", water: "salt", access: "boat" }).match, "reference");
  assert.equal(intentApi.pinEligibility(coastPin, { activity: "rivers", water: "fresh", access: "shore" }).visible, false);
  assert.equal(intentApi.pinEligibility(coastPin, { activity: "rivers", water: "fresh", access: "boat" }).visible, false);
  assert.equal(intentApi.pinEligibility(coastPin, { activity: "crab", water: "salt" }).visible, false);
  assert.equal(intentApi.pinEligibility(coastPin, { activity: "clam", water: "salt" }).visible, false);

  // lake-trips.js open() selects through SalishIntent and writes canonical area
  assert.ok(api.open("potholes-reservoir"));
  assert.ok(intentSelected.some(x => x.id === "potholes-reservoir"), "open() must select through SalishIntent");
  assert.ok(syncedPlaces.some(x => x.area === "potholes-reservoir" && x.water === "fresh"), "open() must sync canonical area & fresh water");

  // All 6 Potholes links intact & reference-only (NO Save, backup, lesson, Share)
  const html = shown.at(-1).html;
  for (const needle of [
    "parks.wa.gov/find-parks/state-parks/potholes-state-park",
    "washington.goingtocamp.com",
    "mardonresort.com",
    "Potholes%20Map%20-%20Full%20Color.pdf",
    "parks.wa.gov/find-activities/winter-schedule",
    "parks.wa.gov/about/news-announcements/alerts"
  ]) {
    assert.ok(html.includes(needle), `Potholes link missing: ${needle}`);
  }
  assert.doesNotMatch(html, /Save trip|Save backup|trip-actions|data-rb-chapter|data-rb-share/i, "Potholes must stay reference-only");
});

test("4. Joe regression ST29-EDMONDS-01: Pier / Edmonds / Coho / December across BOTH chart paths & preview, resolving unique public pier by stable ID without guessing", () => {
  // 4a. Check Home planner carries complete displayed state across ALL chart paths & preview
  const location = new URL("https://test.invalid/guide/");
  const history = { state: null, replaceState(next) { this.state = next; } };
  const listeners = {};
  const attrsMap = new Map();
  function makeControl(id, opts = {}) {
    const el = {
      id,
      value: opts.value || "",
      hidden: !!opts.hidden,
      disabled: false,
      attrs: { ...(opts.attrs || {}) },
      dataset: { ...(opts.dataset || {}) },
      options: opts.options || [],
      selectedOptions: opts.selectedOptions || [{ textContent: opts.text || opts.value || "", value: opts.value || "", dataset: opts.dataset || {}, hasAttribute: () => false }],
      textContent: opts.text || "",
      hash: opts.hash || "",
      classList: { toggle() {} },
      setAttribute(k, v) { this.attrs[k] = String(v); if (k === "href") { this.href = String(v); this.hash = String(v).includes("#") ? "#" + String(v).split("#")[1] : ""; } },
      getAttribute(k) { return this.attrs[k] ?? null; },
      removeAttribute(k) { delete this.attrs[k]; },
      hasAttribute(k) { return Object.hasOwn(this.attrs, k); },
      addEventListener(k, fn) { (this._l ||= {})[k] = (this._l[k] || []).concat(fn); },
      trigger(k) { (this._l?.[k] || []).forEach(fn => fn({ target: this })); },
      querySelector: () => null,
      querySelectorAll: () => []
    };
    if (opts.attrs?.href) el.href = opts.attrs.href;
    attrsMap.set(id, el);
    return el;
  }

  const planMode = makeControl("planMode", { value: "shore" });
  const planTarget = makeControl("planTarget", { value: "coho" });
  const planMonth = makeControl("planMonth", { value: "dec" });
  planMonth.selectedIndex = 11;
  const planArea = makeControl("planArea", { value: "edmonds", text: "Edmonds", dataset: { lon: "-122.38", lat: "47.81" } });
  planArea.querySelector = sel => (sel.includes("edmonds") ? {} : null);
  const planWater = makeControl("planWater", { value: "any" });
  const planDate = makeControl("planDate", { value: "" });
  planDate.validity = { valid: true };
  const tripResult = makeControl("tripResult", { hidden: true });
  const tripMap = makeControl("tripMap", { attrs: { href: "./map" }, text: "Open chart near Edmonds →" });
  const planBook = makeControl("planBook", { attrs: { href: "./read.html#ch-salt" }, hash: "#ch-salt" });
  const showPlan = makeControl("showPlan");
  const navChart = makeControl("navChart", { attrs: { href: "./map" } });
  const dockChart = makeControl("dockChart", { attrs: { href: "./map" } });
  const planMap = makeControl("planMap", { attrs: { href: "./map" } });
  const peekMap = makeControl("peekMap", { attrs: { href: "./map" } });
  const homeRoot = makeControl("homeRoot");
  const coastPlan = makeControl("coastPlan", { hidden: true });
  const coastPorts = makeControl("coastPorts", { hidden: true });
  const h1Em = makeControl("h1Em", { text: "Sound." });

  const form = {
    querySelector(sel) {
      return {
        "#planMode": planMode, "#planTarget": planTarget, "#planMonth": planMonth, "#planArea": planArea,
        "#planWater": planWater, "#planDate": planDate, "#tripResult": tripResult, "#tripMap": tripMap,
        "#planBook": planBook, "#showPlan": showPlan, "#coastPlan": coastPlan, "h1 em": h1Em
      }[sel] || null;
    },
    querySelectorAll: () => []
  };
  const docListeners = {};
  const document = {
    getElementById: id => ({ planArea, planMode, planTarget, planMonth, planWater, planDate, tripResult, tripMap, planBook, showPlan, coastPorts }[id] || null),
    querySelector(sel) {
      if (sel === ".plan" || sel.startsWith(".plan,")) return form;
      if (sel === ".home") return homeRoot;
      if (sel === "#coastPorts") return coastPorts;
      return null;
    },
    querySelectorAll(sel) {
      if (sel.includes(".stnav a[href]")) return [navChart, dockChart, planMap, peekMap, planBook];
      if (sel.includes("#peekMap") || sel.includes(".stnav")) return [navChart, dockChart, planMap, peekMap];
      return [];
    },
    addEventListener(k, fn) { (docListeners[k] ||= []).push(fn); }
  };
  const fixedDec = Date.parse("2026-12-29T18:00:00Z");
  const window = {
    location,
    history,
    addEventListener(k, fn) { (listeners[k] ||= []).push(fn); },
    dispatchEvent(e) { (listeners[e.type] || []).forEach(fn => fn(e)); },
    matchMedia: () => ({ matches: false, addEventListener() {} }),
    setTimeout: () => 0
  };
  const ctx = vm.createContext({
    window, self: window, globalThis: window, document, location, history, URL, URLSearchParams, Intl,
    CustomEvent: class { constructor(type, o) { this.type = type; this.detail = o?.detail; } },
    MutationObserver: class { observe() {} },
    Date: class extends Date { constructor(...a) { super(...(a.length ? a : [fixedDec])); } static now() { return fixedDec; } }
  });
  const navSrc = read("site/nav.js");
  vm.runInContext(navSrc.slice(navSrc.indexOf("// Shared trip context.")), ctx);
  vm.runInContext(read("site/home.js"), ctx);
  (docListeners.DOMContentLoaded || []).forEach(fn => fn());

  // Untouched Home keeps bare ./map links (preserves Home Water)
  assert.equal(navChart.getAttribute("href"), "./map");
  assert.equal(peekMap.getAttribute("href"), "./map");

  // Joe changes ONLY mode -> pier (Edmonds, Coho, December stay displayed defaults)
  planMode.value = "pier";
  planMode.trigger("change");

  for (const [name, el] of [["tripMap", tripMap], ["navChart", navChart], ["dockChart", dockChart], ["planMap", planMap], ["peekMap", peekMap]]) {
    const href = el.getAttribute("href");
    const q = new URL(href, location).searchParams;
    assert.equal(q.get("mode"), "pier", `${name} must carry mode=pier (got ${href})`);
    assert.equal(q.get("area"), "edmonds", `${name} must carry area=edmonds (got ${href})`);
    assert.equal(q.get("target"), "coho", `${name} must carry target=coho (got ${href})`);
    assert.equal(q.get("month"), "dec", `${name} must carry month=dec (got ${href})`);
    assert.equal(q.get("activity"), "shore", `${name} must carry activity=shore (got ${href})`);
  }

  // 4b. Chart resolves unique eligible public pier by canonical stable ID without guessing when missing/ambiguous
  const appSrc = read("site/app.js");
  const areaIdx = appSrc.indexOf("function areaSlug(");
  const endIdx = appSrc.indexOf("window.SalishArea =");
  assert.ok(areaIdx > 0 && endIdx > areaIdx);
  const lineEnd = appSrc.indexOf("\n", endIdx);
  const areaCtx = vm.createContext({ window: {}, URLSearchParams });
  vm.runInContext(appSrc.slice(areaIdx, lineEnd), areaCtx);
  const SalishArea = areaCtx.window.SalishArea;
  assert.equal(typeof SalishArea.pierForArea, "function", "SalishArea must export pierForArea");

  const placesGeo = JSON.parse(read("site/data/places.geojson"));
  assert.equal(SalishArea.pierForArea("edmonds", placesGeo), "pier:Edmonds Pier");
  assert.equal(SalishArea.pierForArea("poulsbo", placesGeo), null);
  assert.equal(SalishArea.pierForArea("ballard", placesGeo), null);
  // Ambiguous 2-pier fixture -> MUST return null (no guessing!)
  const ambiguousGeo = {
    features: [
      { type: "Feature", geometry: { type: "Point", coordinates: [-122.38, 47.81] }, properties: { kind: "pier", name: "Edmonds Pier North", owner: "City of Edmonds" } },
      { type: "Feature", geometry: { type: "Point", coordinates: [-122.38, 47.80] }, properties: { kind: "pier", name: "Edmonds Pier South", owner: "City of Edmonds" } }
    ]
  };
  assert.equal(SalishArea.pierForArea("edmonds", ambiguousGeo), null, "ambiguous 2 piers must NOT guess");
  // Private/marina pier -> ineligible
  const privateGeo = {
    features: [
      { type: "Feature", geometry: { type: "Point", coordinates: [-122.38, 47.81] }, properties: { kind: "pier", name: "Edmonds Private Marina Pier", owner: "Private Marina" } }
    ]
  };
  assert.equal(SalishArea.pierForArea("edmonds", privateGeo), null, "private/marina pier must be ineligible");
});
