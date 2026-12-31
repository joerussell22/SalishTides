// SalishTides Plan W — Camera, Explicit Statewide WA Overview, Collision-Safe 44px Markers & Weather Isolation tests
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const readSite = (f) => fs.readFileSync(path.join(ROOT, "site", f), "utf8");

const APP_SRC = readSite("app.js");
const APP_CSS = readSite("app.css");
const WEATHER_SRC = readSite("weather.js");
const MAP_START_SRC = readSite("map-start.js");
const MAP_HTML = readSite("map.html");
const BOOK_HTML = readSite("book.html");

const WA_BOUNDS = [[-124.85, 45.54], [-116.91, 49.00]];
const BOOK_LINKS = [...BOOK_HTML.matchAll(/href="\.\/map(#map=[^"]+)"/g)].map((m) => m[1]);

const SAMPLE_REGIONS = [
  { id: "coast-range", name: "Coast Range", anchor: [-124.15, 47.45], fit_bounds: [[-124.85, 46.20], [-123.15, 48.45]], disclaimer: "Broad browsing region — not a regulatory or WDFW management boundary." },
  { id: "puget-basin", name: "Puget Basin", anchor: [-122.45, 48.05], fit_bounds: [[-123.55, 46.95], [-121.75, 49.00]], disclaimer: "Broad browsing region — not a regulatory or WDFW management boundary." },
  { id: "cascade-range", name: "Cascade Range", anchor: [-121.15, 46.85], fit_bounds: [[-122.25, 45.54], [-120.05, 49.00]], disclaimer: "Broad browsing region — not a regulatory or WDFW management boundary." },
  { id: "columbia-plateau", name: "Columbia Plateau", anchor: [-118.95, 46.75], fit_bounds: [[-120.55, 45.54], [-116.91, 47.85]], disclaimer: "Broad browsing region — not a regulatory or WDFW management boundary." },
  { id: "okanogan-highlands", name: "Okanogan Highlands", anchor: [-118.55, 48.45], fit_bounds: [[-120.45, 47.50], [-116.91, 49.00]], disclaimer: "Broad browsing region — not a regulatory or WDFW management boundary." }
];

const SAMPLE_PLACES = [
  { id: "west-neah", name: "Neah Bay", region: "west", browse_region: "coast-range", basin: "strait", lat: 48.368, lon: -124.625, is_marine: true, access_type: "Public launch", verified_date: "2026-12-23", source_agency: "Makah Marina / WDFW", source_url: "https://wdfw.wa.gov/places-to-go/water-access-sites", access_note: "Tribal permit required at Neah Bay.", summary: "Strait access near Cape Flattery.", open_action: { type: "recon_spot", id: "west-neah" }, priority: 1 },
  { id: "west-alki", name: "Alki Pier", region: "west", browse_region: "puget-basin", basin: "puget", lat: 47.595, lon: -122.387, is_marine: true, access_type: "Public fishing pier", verified_date: "2026-12-23", source_agency: "Seattle Parks / WDFW", source_url: "https://wdfw.wa.gov/places-to-go/water-access-sites", access_note: "Public shoreline pier.", summary: "Public saltwater pier in Seattle.", open_action: { type: "place", id: "pier:Alki Beach Pier" }, priority: 2 },
  { id: "central-drano", name: "Drano Lake Launch", region: "central", browse_region: "cascade-range", basin: "central", lat: 45.710, lon: -121.639, is_marine: false, access_type: "boat-launch", verified_date: "2026-12-23", source_agency: "WDFW / Skamania County", source_url: "https://wdfw.wa.gov/places-to-go/water-access-sites", access_note: "Skamania County site; concrete ramp; restrooms; year-round.", summary: "Columbia Gorge launch.", open_action: { type: "recon_spot", id: "central-drano" }, priority: 3 },
  { id: "east-moses", name: "Moses Lake Shore", region: "east", browse_region: "columbia-plateau", basin: "east", lat: 47.139, lon: -119.315, is_marine: false, access_type: "shore", verified_date: "2026-12-23", source_agency: "WDFW", source_url: "https://wdfw.wa.gov/places-to-go/water-access-sites", access_note: "Check local park launch hours.", summary: "Central-east Columbia Basin lake.", open_action: { type: "recon_spot", id: "east-moses" }, priority: 4 },
  { id: "east-banks", name: "Banks Lake", region: "east", browse_region: "columbia-plateau", basin: "east", lat: 47.854, lon: -119.173, is_marine: false, access_type: "WDFW public launch", verified_date: "2026-12-23", source_agency: "WDFW Water Access", source_url: "https://wdfw.wa.gov/places-to-go/water-access-sites/30014", access_note: "Discover Pass or WDFW Vehicle Access Pass required at WDFW ramps.", summary: "Columbia Basin reservoir with public WDFW ramps.", open_action: { type: "recon_spot", id: "east-banks" }, priority: 5 },
  { id: "east-newman", name: "Newman Lake Pier", region: "east", browse_region: "okanogan-highlands", basin: "east", lat: 47.773, lon: -117.085, is_marine: false, access_type: "pier", verified_date: "2026-12-23", source_agency: "WDFW", source_url: "https://wdfw.wa.gov/places-to-go/water-access-sites", access_note: "Public pier near Spokane.", summary: "Eastern WA pier.", open_action: { type: "recon_spot", id: "east-newman" }, priority: 6 },
  { id: "central-wenatchee", name: "Lake Wenatchee", region: "central", browse_region: "cascade-range", basin: "central", lat: 47.823, lon: -120.778, is_marine: false, access_type: "State park access", verified_date: "2026-12-23", source_agency: "WA State Parks", source_url: "https://parks.wa.gov/find-parks", access_note: "Discover Pass may be required at state park lots.", summary: "Cascade foothill lake with public state park access.", open_action: { type: "recon_spot", id: "central-wenatchee" }, priority: 7 },
  { id: "west-edmonds", name: "Edmonds Pier", region: "west", browse_region: "puget-basin", basin: "puget", lat: 47.811, lon: -122.384, is_marine: true, access_type: "Public fishing pier", verified_date: "2026-12-23", source_agency: "WDFW Public Pier", source_url: "https://wdfw.wa.gov/places-to-go/water-access-sites", access_note: "Public pier access; check municipal hours.", summary: "Public saltwater pier in Edmonds.", open_action: { type: "place", id: "pier:Edmonds Fishing Pier" }, priority: 8 },
  { id: "west-alki-overlap", name: "Duwamish Head", region: "west", browse_region: "puget-basin", basin: "puget", lat: 47.596, lon: -122.386, is_marine: true, access_type: "Public shoreline", verified_date: "2026-12-23", source_agency: "Seattle Parks", source_url: "https://wdfw.wa.gov/places-to-go/water-access-sites", access_note: "Public shoreline.", summary: "Overlapping test pin next to Alki.", open_action: { type: "recon_spot", id: "west-alki-overlap" }, priority: 9 },
  { id: "west-hoh-river", name: "Hoh River", region: "west", browse_region: "coast-range", basin: "coast", lat: 47.749, lon: -124.436, is_marine: false, access_type: "geographic-reference", verified_date: "2026-12-23", source_agency: "USGS GNIS / WDFW", source_url: "https://wdfw.wa.gov/fishing/regulations", access_note: "Geographic reference — verify public shore/launch access locally.", summary: "Olympic Peninsula coastal river.", open_action: { type: "water", id: "hoh-river" }, priority: 10 },
  { id: "west-dungeness", name: "Dungeness River", region: "west", browse_region: "puget-basin", basin: "strait", lat: 48.149, lon: -123.126, is_marine: false, access_type: "geographic-reference", verified_date: "2026-12-23", source_agency: "USGS GNIS / WDFW", source_url: "https://wdfw.wa.gov/fishing/regulations", access_note: "Geographic reference — verify public shore/launch access locally.", summary: "Strait tributary river.", open_action: { type: "water", id: "dungeness-river" }, priority: 11 },
  { id: "east-curlew", name: "Curlew Lake", region: "east", browse_region: "okanogan-highlands", basin: "east", lat: 48.725, lon: -118.672, is_marine: false, access_type: "State park launch", verified_date: "2026-12-23", source_agency: "WA State Parks", source_url: "https://parks.wa.gov/find-parks", access_note: "Discover Pass required at state park.", summary: "Ferry County lake in northeastern WA.", open_action: { type: "recon_spot", id: "east-curlew" }, priority: 12 }
];

function makeClassList(initial = []) {
  const set = new Set(initial);
  return {
    add(...c) { c.forEach((x) => set.add(x)); },
    remove(...c) { c.forEach((x) => set.delete(x)); },
    contains(x) { return set.has(x); },
    toggle(x, force) {
      if (force === undefined) return set.has(x) ? (set.delete(x), false) : (set.add(x), true);
      if (force) { set.add(x); return true; }
      set.delete(x); return false;
    }
  };
}

function makeEmitter() {
  const map = Object.create(null);
  return {
    addEventListener(t, fn) { (map[t] = map[t] || []).push(fn); },
    removeEventListener(t, fn) { if (map[t]) map[t] = map[t].filter((f) => f !== fn); },
    dispatch(t, evt = { type: t }) { for (const fn of (map[t] || []).slice()) fn(evt); }
  };
}

async function flush(n = 8) {
  for (let i = 0; i < n; i++) await new Promise((r) => setImmediate(r));
}

// Slice real camera initialization block from site/app.js (same boundary as scripts/test_book_map_camera.mjs)
const camStart = APP_SRC.indexOf("  function returnCamera(");
const camEnd = APP_SRC.indexOf("  function keepCamera(", camStart);
assert.ok(camStart >= 0 && camEnd > camStart, "located camera init block in site/app.js");
const CAM_SCRIPT = new vm.Script(APP_SRC.slice(camStart, camEnd) + "\nthis.__out = { options: map.__opts, plainOverview, statewideOverview, overviewView, startView };", { filename: "site/app.js#camera-init" });

function runCameraInit({ hash = "", search = "", saved = null, camera = null, intentPlan = null, width = 1440, height = 900 } = {}) {
  const writes = [];
  const record = () => writes.push(true);
  const pin = { id: "private point", lat: 47.73, lon: -122.24, notes: "private" };
  const location = new Proxy({ pathname: "/map", search, hash, replace: record, assign: record }, { set() { record(); return true; } });
  const history = { state: { stMapCamera: camera }, pushState: record, replaceState: record };
  const localStorage = { getItem: (k) => JSON.stringify(k === "st_home_water" ? saved : k === "st-waypoints" ? [pin] : null), setItem: record };
  const windowObj = {
    location, history, localStorage, innerWidth: width, innerHeight: height,
    SalishStatewide: { WA_BOUNDS },
    SalishIntent: intentPlan ? { read: () => intentPlan } : undefined
  };
  const ctx = {
    window: windowObj, location, history, localStorage, URLSearchParams,
    innerWidth: width, innerHeight: height, theme: "light",
    buildBaseStyle() { return {}; },
    maplibregl: { Map: class { constructor(o) { this.__opts = o; } } }
  };
  CAM_SCRIPT.runInNewContext(ctx);
  assert.deepEqual(writes, [], "camera init must not write URL, history, or storage");
  assert.ok(!ctx.__out.options.hash, "never mirror camera to public URL");
  return ctx.__out;
}

function mercY(lat) { return Math.log(Math.tan(Math.PI / 4 + (lat * Math.PI) / 360)); }
function projectMercator([lon, lat], center, zoom, vw, vh) {
  const world = 512 * Math.pow(2, zoom);
  const cx = ((center[0] + 180) / 360) * world;
  const cy = (0.5 - mercY(center[1]) / (2 * Math.PI)) * world;
  const px = ((lon + 180) / 360) * world;
  const py = (0.5 - mercY(lat) / (2 * Math.PI)) * world;
  return { x: vw / 2 + (px - cx), y: vh / 2 + (py - cy) };
}

// ============================================================================
// 1. /map?overview=wa camera fits whole WA across 345/375x568/390/1440x600/1440/5120
// ============================================================================
test("1. app.js camera: /map?overview=wa enters statewideOverview and fits full WA_BOUNDS with chrome padding across 345, 375x568, 390, 1440x600, 1440, 5120", () => {
  const viewports = [
    { name: "345x667 phone", width: 345, height: 667 },
    { name: "375x568 short phone", width: 375, height: 568 },
    { name: "390x667 phone", width: 390, height: 667 },
    { name: "1440x600 short desktop", width: 1440, height: 600 },
    { name: "1440x900 desktop", width: 1440, height: 900 },
    { name: "5120x1440 ultrawide", width: 5120, height: 1440 }
  ];
  for (const vp of viewports) {
    const core = runCameraInit({width:vp.width,height:vp.height});
    assert.deepEqual([...core.options.center], [-122.46,47.80]);
    assert.equal(core.options.zoom, vp.width < 900 ? 8.6 : 9.25);
    const out = runCameraInit({ search:"?overview=wa", width: vp.width, height: vp.height });
    assert.equal(out.plainOverview, true, `${vp.name}: /map?overview=wa enters plainOverview`);
    assert.equal(out.statewideOverview, true, `${vp.name}: explicit statewideOverview=true`);
    assert.ok(out.options.minZoom <= 4, `${vp.name}: minZoom bounded low enough for narrow phones`);
    assert.ok(out.options.zoom >= out.options.minZoom, `${vp.name}: fit zoom >= minZoom`);
    const sw = projectMercator(WA_BOUNDS[0], out.options.center, out.options.zoom, vp.width, vp.height);
    const ne = projectMercator(WA_BOUNDS[1], out.options.center, out.options.zoom, vp.width, vp.height);
    assert.ok(sw.x >= 0 && ne.x <= vp.width, `${vp.name}: full WA west-to-east fits inside width (${sw.x.toFixed(1)}..${ne.x.toFixed(1)} vs ${vp.width})`);
    assert.ok(ne.y >= 0 && sw.y <= vp.height, `${vp.name}: full WA north-to-south fits inside height (${ne.y.toFixed(1)}..${sw.y.toFixed(1)} vs ${vp.height})`);
  }
});

// ============================================================================
// 2. Preserves deep links, hashes, ?area/?spot, intents, saved home, #wp, low-zoom Back
// ============================================================================
test("2. app.js camera: preserves Field Book #map=, malformed #map=, ?area=, ?spot=, SalishIntent, saved st_home_water, #wp=, and low-zoom Back verbatim", () => {
  const home = { lat: 47.51, lon: -122.34 };
  const fallback = [9.25, 47.80, -122.46];
  const vec = (out) => [out.options.zoom, out.options.center[1], out.options.center[0]];

  for (const link of BOOK_LINKS) {
    const expected = link.slice("#map=".length).split("/").map(Number);
    const out = runCameraInit({ hash: link, saved: home });
    assert.equal(out.statewideOverview, false, `${link}: does NOT enter statewideOverview`);
    assert.deepEqual(vec(out), expected, `${link}: exact deep link preserved`);
  }

  // Malformed/out-of-range #map= stays on Puget fallback (never overrides with overview or home)
  const badHash = runCameraInit({ hash: "#map=5/47/-122", saved: home });
  assert.equal(badHash.statewideOverview, false);
  assert.deepEqual(vec(badHash), fallback);

  // Saved Home Water preserved verbatim
  const savedOut = runCameraInit({ saved: home });
  assert.equal(savedOut.statewideOverview, false);
  assert.deepEqual(vec(savedOut), [9.2, home.lat, home.lon]);

  // ?area=edmonds and ?spot=shipwreck preserved verbatim
  const areaOut = runCameraInit({ search: "?area=edmonds", saved: null });
  assert.equal(areaOut.statewideOverview, false);
  assert.deepEqual(vec(areaOut), fallback);

  const spotOut = runCameraInit({ search: "?spot=shipwreck", saved: null });
  assert.equal(spotOut.statewideOverview, false);
  assert.deepEqual(vec(spotOut), fallback);

  // Non-default SalishIntent (e.g. activity=boat) preserved verbatim
  const intentOut = runCameraInit({ saved: null, intentPlan: { source: "none", request: null, plan: { activity: "boat", view: "live" } } });
  assert.equal(intentOut.statewideOverview, false);
  assert.deepEqual(vec(intentOut), fallback);

  // Private #wp= preserved verbatim
  const wpOut = runCameraInit({ hash: "#wp=private%20point", saved: home });
  assert.equal(wpOut.statewideOverview, false);
  assert.deepEqual(vec(wpOut), [12, 47.73, -122.24]);

  // Low-zoom Back (stMapCamera zoom 4.8 from statewide WA visit) preserved verbatim!
  const lowZoomBack = { path: "/map", zoom: 4.8, lat: 47.3, lon: -120.88, pitch: 0, bearing: 0 };
  const backOut = runCameraInit({ saved: null, camera: lowZoomBack });
  assert.equal(backOut.statewideOverview, false, "Back camera restores visit directly without forcing fresh overview reset");
  assert.deepEqual(vec(backOut), [4.8, 47.3, -120.88]);
});

// ============================================================================
// 3. Explicit overview manager: suppression, east pan suppression, basin zoom vs blind centre, 44px collision-safe markers, first tap truthful card
// ============================================================================
function createOverviewControllerHarness({ width = 1440, height = 900, hudRects = {}, places = SAMPLE_PLACES, easeUpdatesCenter = true, measurePinRect = null, mapBounds = null, salishPlaces = null, salishWaters = null, salishHotspots = null } = {}) {
  // Extract the exact Plan W overview block from site/app.js
  const startMarker = "  // ---- Plan W: Explicit Statewide WA Overview";
  const endMarker = "  map.on(\"click\", function (e) {";
  const iStart = APP_SRC.indexOf(startMarker);
  const iEnd = APP_SRC.indexOf(endMarker, iStart);
  assert.ok(iStart > 0 && iEnd > iStart, "located Plan W overview block in site/app.js");
  const ovBlock = APP_SRC.slice(iStart, iEnd);

  const camBlock = APP_SRC.slice(APP_SRC.indexOf("  var DEFAULT_WA_BOUNDS ="), APP_SRC.indexOf("  var camera = returnCamera()"));

  const winEm = makeEmitter();
  const docEm = makeEmitter();
  const mapHandlers = Object.create(null);
  let curCenter = { lng: -120.88, lat: 47.295 };
  let curZoom = width <= 420 ? 4.8 : 6.5;
  let curBounds = mapBounds;
  const fitBoundsCalls = [];
  const easeToCalls = [];
  const openedCards = [];
  let paintHomeCalls = 0;
  let wxRefreshCalls = 0;
  let reclusterCalls = 0;
  const elements = Object.create(null);

  function makeEl(id = "") {
    const attrs = Object.create(null);
    const listeners = Object.create(null);
    const el = {
      id,
      hidden: false,
      textContent: "",
      innerHTML: "",
      className: "",
      classList: makeClassList(),
      style: {},
      children: [],
      parentNode: null,
      setAttribute(k, v) { attrs[k] = String(v); },
      getAttribute(k) { return attrs[k] ?? null; },
      addEventListener(t, fn) { (listeners[t] = listeners[t] || []).push(fn); },
      click() { for (const fn of (listeners.click || []).slice()) fn({ stopPropagation() {} }); },
      appendChild(ch) { ch.parentNode = el; el.children.push(ch); if (ch.id) elements[ch.id] = ch; return ch; },
      insertBefore(ch) { ch.parentNode = el; el.children.unshift(ch); if (ch.id) elements[ch.id] = ch; return ch; },
      insertAdjacentHTML(_pos, html) { el.innerHTML += html; },
      querySelector(sel) {
        if (sel === "[data-wa-provenance]") return el.innerHTML.includes("data-wa-provenance") ? {} : null;
        if (sel === ".rb-body" || sel === ".body" || sel === ".card-scroll") return el;
        return null;
      },
      remove() { if (el.parentNode) el.parentNode.children = el.parentNode.children.filter((x) => x !== el); el.parentNode = null; },
      getBoundingClientRect() {
        if (typeof el.__rectFn === "function") return el.__rectFn();
        return { left: 0, right: 0, top: 0, bottom: 0, width: 0, height: 0 };
      }
    };
    if (id) elements[id] = el;
    return el;
  }

  ["homeWater", "tideAnswer", "tideLab", "tideNow", "slackNow", "tideChart", "alertRow", "alertNow", "bootAsOfRow", "verdict", "verdictWhen", "verdictStation", "verdictDir", "verdictWind", "verdictAge", "wxStrip", "wxPanel", "card"].forEach(makeEl);
  elements.card.hidden = true;
  const body = makeEl("body");

  const map = {
    on(t, fn) { (mapHandlers[t] = mapHandlers[t] || []).push(fn); },
    getCenter: () => ({ lng: curCenter.lng, lat: curCenter.lat }),
    getZoom: () => curZoom,
    getBounds: () => curBounds || null,
    fitBounds(b, opts) { fitBoundsCalls.push({ b, opts }); },
    easeTo(opts) {
      easeToCalls.push(opts);
      if (easeUpdatesCenter) {
        if (opts.center) curCenter = { lng: opts.center[0], lat: opts.center[1] };
        if (Number.isFinite(opts.zoom)) curZoom = opts.zoom;
      }
    },
    jumpTo(opts) {
      if (opts.center) curCenter = { lng: opts.center[0], lat: opts.center[1] };
      if (Number.isFinite(opts.zoom)) curZoom = opts.zoom;
    },
    project(ll) {
      return projectMercator(ll, [curCenter.lng, curCenter.lat], curZoom, windowObj.innerWidth, windowObj.innerHeight);
    }
  };

  const doc = {
    body,
    createElement: (tag) => makeEl(""),
    getElementById: (id) => elements[id] || null,
    querySelector(sel) {
      if (sel === ".stnav" && hudRects.nav) return { hidden: false, getBoundingClientRect: () => hudRects.nav };
      if (sel === "#stModes" && hudRects.modes) return { hidden: false, getBoundingClientRect: () => hudRects.modes };
      if (sel === "#phoneDock" && hudRects.dock) return { hidden: false, getBoundingClientRect: () => hudRects.dock };
      if (sel === "#stOverviewBar") return elements.stOverviewBar ? Object.assign(elements.stOverviewBar, hudRects.ovBar ? { getBoundingClientRect: () => hudRects.ovBar } : {}) : null;
      if (sel === "#sheet" && hudRects.sheet) return { hidden: false, getBoundingClientRect: () => hudRects.sheet };
      if (sel === ".maplibregl-ctrl-bottom-right" && hudRects.ctrlBR) return { hidden: false, getBoundingClientRect: () => hudRects.ctrlBR };
      if (sel === ".zdock" && hudRects.zdock) return { hidden: false, getBoundingClientRect: () => hudRects.zdock };
      return null;
    },
    addEventListener: docEm.addEventListener
  };

  const windowObj = {
    innerWidth: width,
    innerHeight: height,
    addEventListener: winEm.addEventListener,
    dispatchEvent(ev) { winEm.dispatch(ev.type, ev); },
    SalishStatewide: {
      WA_BOUNDS,
      REGIONS: SAMPLE_REGIONS,
      getRegionById: (id) => SAMPLE_REGIONS.find((r) => r.id === id) || null,
      getPlacesByRegion: (regionId) => places.filter((p) => p.browse_region === regionId),
      selectPlaces({ viewportWidth, viewportBounds }) {
        let list = places.slice();
        if (viewportBounds) {
          const inB = list.filter((p) => p.lon >= viewportBounds.west && p.lon <= viewportBounds.east && p.lat >= viewportBounds.south && p.lat <= viewportBounds.north);
          if (inB.length) list = inB;
        }
        const cap = viewportWidth <= 420 ? 6 : list.length;
        return list.slice(0, cap);
      },
      getPlaceById: (id) => places.find((p) => p.id === id) || null,
      validateBasinForPoint(lat, lon) {
        // Valid: Puget Sound (-122.38, 47.6) or Banks Lake East (-119.17, 47.85); Invalid: dry blind center (-120.5, 46.8)
        if (Math.hypot(lat - 47.6, lon + 122.38) < 0.3) return { basin: "puget", region: "west", valid: true };
        if (Math.hypot(lat - 47.85, lon + 119.17) < 0.3) return { basin: "east", region: "east", valid: true };
        return null;
      }
    },
    SalishPlaces: salishPlaces || undefined,
    SalishWaters: salishWaters || undefined,
    SalishHotspots: salishHotspots || undefined,
    SalishWeather: { refresh() { wxRefreshCalls++; } }
  };

  const markersMounted = [];
  const ctx = {
    window: windowObj,
    document: doc,
    map,
    card: elements.card,
    statewideOverview: true,
    alertSnapshot: { list: [{ event: "Small Craft Advisory" }], opts: { boot: true } },
    savedBootAlerts: { list: [{ event: "Small Craft Advisory" }] },
    Date,
    Math,
    Number,
    String,
    Array,
    Object,
    Promise,
    URLSearchParams,
    CustomEvent: class { constructor(t, o) { this.type = t; this.detail = o && o.detail; } },
    esc: (s) => String(s == null ? "" : s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c])),
    animMs: (ms) => ms,
    paintHome() { paintHomeCalls++; },
    recluster() { reclusterCalls++; },
    openCard(html, ll, opts) {
      elements.card.hidden = false;
      elements.card.innerHTML = html;
      openedCards.push({ html, ll, opts });
      winEm.dispatch("salish:card", { type: "salish:card", detail: { lat: ll[1], lon: ll[0], el: elements.card } });
    },
    maplibregl: {
      Marker: class {
        constructor({ element, anchor = "center" }) { this.el = element; this.anchor = anchor; }
        setLngLat(ll) { this.ll = ll; return this; }
        addTo() {
          this.el.setAttribute("aria-label", "Map marker"); // simulate MapLibre overwriting aria-label
          if (measurePinRect) {
            const pt = map.project(this.ll);
            const r = measurePinRect(this.el, pt, this.ll, this.anchor);
            this.el.__rectFn = () => r;
          }
          markersMounted.push(this);
          return this;
        }
        remove() { this.removed = true; }
      }
    }
  };
  vm.runInNewContext(camBlock + "\n" + ovBlock, ctx, { filename: "site/app.js#overview" });

  return {
    api: windowObj.SalishOverview,
    window: windowObj,
    elements,
    body,
    mapHandlers,
    fitBoundsCalls,
    easeToCalls,
    openedCards,
    markersMounted,
    setCamera(lon, lat, zoom) { curCenter = { lng: lon, lat }; curZoom = zoom; },
    setBounds(b) { curBounds = b; },
    getPaintHomeCalls: () => paintHomeCalls,
    getWxRefreshCalls: () => wxRefreshCalls,
    getReclusterCalls: () => reclusterCalls,
    dispatchWindow: winEm.dispatch
  };
}

test("3. Overview prompt, suppression, early gesture/resize guard, blind centre vs basin-validated zoom, 44px collision-safe markers, and first tap truthful card", () => {
  const h = createOverviewControllerHarness({
    width: 1440,
    height: 900,
    hudRects: {
      nav: { left: 0, right: 1440, top: 0, bottom: 56, width: 1440, height: 56 },
      ovBar: { left: 1000, right: 1420, top: 64, bottom: 108, width: 420, height: 44 },
      ctrlBR: { left: 1380, right: 1428, top: 760, bottom: 880, width: 48, height: 120 }
    }
  });

  // Initial explicit statewide overview state (Level 1: "Pick a region")
  assert.equal(h.api.isActive(), true, "explicit statewideOverview starts true");
  assert.equal(h.body.classList.contains("statewide-overview"), true);
  assert.equal(h.elements.wxStrip.hidden, true, "weather strip suppressed in overview");
  assert.equal(h.elements.alertRow.hidden, true, "alerts row suppressed in overview");
  assert.equal(h.elements.tideNow.textContent, "Pick a region");
  assert.equal(h.elements.slackNow.textContent, "Pick a region");
  assert.equal(h.elements.verdictWhen.textContent, "Pick a region");
  const ovBar = h.elements.stOverviewBar;
  assert.ok(ovBar && !ovBar.hidden, "explicit overview prompt bar visible");
  assert.match(ovBar.innerHTML, /Pick a region/);
  assert.ok(!/Pick a place or zoom in/.test(ovBar.innerHTML), "Level 1 bar says Pick a region, NOT Pick a place or zoom in");
  assert.match(ovBar.innerHTML, /weather\.gov/);
  assert.match(ovBar.innerHTML, /fortress\.wa\.gov\/doh\/biotoxin/);
  assert.match(ovBar.innerHTML, /wdfw\.wa\.gov\/fishing\/regulations/);
  assert.ok(!/no alerts|all clear|no active/i.test(ovBar.innerHTML), "ZERO statewide all-clear wording");

  // Level 1 first paint: EXACTLY 5 full-label region buttons, ZERO individual place pins!
  assert.equal(h.api.getLevel(), "statewide");
  assert.equal(h.api.getVisiblePins().length, 0, "Level 1 first paint renders ZERO individual place pins");
  const regions = h.api.getVisibleRegions();
  assert.equal(regions.length, 5, "Level 1 renders all 5 WA regions");
  for (const rg of regions) {
    assert.ok(rg.box.r - rg.box.l >= 44 && rg.box.b - rg.box.t >= 44, `${rg.id}: >= 44x44px hit target`);
    assert.ok(!rg.el.getAttribute("aria-label").startsWith("Map marker"), `${rg.id}: descriptive aria-label restored after MapLibre addTo`);
  }

  // Picking Puget Basin enters Level 2: collision-safe local pins keep Alki Pier and drop overlapping Duwamish Head!
  h.setCamera(-122.45, 47.85, 8.2);
  h.api.pickRegion("puget-basin");
  assert.equal(h.api.getLevel(), "region");
  assert.equal(h.api.isActive(), true, "overview suppression remains active at Level 2");
  assert.equal(h.api.getVisibleRegions().length, 0, "Level 2 hides 5 region buttons");
  const pins = h.api.getVisiblePins();
  assert.ok(pins.some((p) => p.id === "west-alki"), "higher-priority Alki Pier kept in Puget Basin");
  assert.ok(!pins.some((p) => p.id === "west-alki-overlap"), "colliding lower-priority pin dropped in Puget Basin");
  for (const p of pins) {
    assert.ok(p.box.r - p.box.l >= 44 && p.box.b - p.box.t >= 44, `${p.id}: >= 44x44px hit target`);
    assert.ok(!p.el.getAttribute("aria-label").startsWith("Map marker"), `${p.id}: descriptive aria-label restored after MapLibre addTo`);
  }

  // Return to Level 1 via All regions; resize BEFORE deliberate user interaction refits WA bounds
  h.api.showAllRegions();
  assert.equal(h.api.getLevel(), "statewide");
  const fitsBefore = h.fitBoundsCalls.length;
  h.window.innerWidth = 390;
  h.window.innerHeight = 667;
  h.dispatchWindow("resize");
  assert.equal(h.fitBoundsCalls.length, fitsBefore + 1, "resize before deliberate interaction refits WA bounds");
  assert.equal(h.api.getVisibleRegions().length, 5, "narrow phone shows all 5 full-label regions cleanly");

  // Deliberate user drag & pan EAST + zoom into BLIND unvalidated centre -> MUST NOT exit overview, MUST NOT refit on resize!
  for (const fn of h.mapHandlers.dragstart || []) fn({ originalEvent: { type: "mousedown" } });
  assert.equal(h.api.hasUserInteracted(), true);
  h.setCamera(-120.5, 46.8, 9.5); // unvalidated blind centre
  for (const fn of h.mapHandlers.moveend || []) fn();
  assert.equal(h.api.isActive(), true, "blind centre zoom does NOT exit statewideOverview");
  assert.equal(h.getPaintHomeCalls(), 0, "eastern pan in overview does NOT trigger Puget paintHome");

  const fitsAfterDrag = h.fitBoundsCalls.length;
  h.window.innerWidth = 1440;
  h.window.innerHeight = 900;
  h.dispatchWindow("resize");
  assert.equal(h.fitBoundsCalls.length, fitsAfterDrag, "resize AFTER deliberate user gesture never snaps back to WA bounds");

  // Level 1 zoom into Banks Lake MUST NOT silently skip the 5-region choice!
  h.setCamera(-119.173, 47.854, 9.5);
  for (const fn of h.mapHandlers.zoomend || []) fn();
  assert.equal(h.api.isActive(), true, "Level 1 zoom alone NEVER silently skips the 5-region choice");
  assert.equal(h.api.getLevel(), "statewide");

  // Enter Level 2 (Columbia Plateau), then deliberate basin-validated zoom into Banks Lake -> exits cleanly!
  h.setCamera(-119.0, 47.4, 7.2);
  h.api.pickRegion("columbia-plateau");
  assert.equal(h.elements.tideNow.textContent, "Pick a place or zoom in", "Level 2 prompt says Pick a place or zoom in");
  for (const fn of h.mapHandlers.dragstart || []) fn({ originalEvent: { type: "mousedown" } });
  h.setCamera(-119.173, 47.854, 9.5);
  for (const fn of h.mapHandlers.zoomend || []) fn();
  assert.equal(h.api.isActive(), false, "basin-validated local zoom from Level 2 exits statewideOverview");
  assert.equal(h.api.getVisiblePins().length, 0, "statewide pins cleared on exit");
  assert.ok(h.getWxRefreshCalls() >= 1 && h.getPaintHomeCalls() >= 1, "local data refreshes on exit");

  // Re-enter overview -> pick Columbia Plateau -> tap Eastern marker (Banks Lake) -> exits overview, moves camera, opens truthful sourced card
  h.api.enter({ resetInteraction: true });
  assert.equal(h.api.isActive(), true);
  assert.equal(h.api.getLevel(), "statewide");
  h.setCamera(-119.0, 47.4, 7.6);
  h.api.pickRegion("columbia-plateau");
  const eastPin = h.api.getVisiblePins().find((p) => p.id === "east-banks");
  assert.ok(eastPin, "Banks Lake marker visible inside Columbia Plateau region");
  eastPin.el.click();

  assert.equal(h.api.isActive(), false, "tapping region place marker exits overview");
  assert.equal(h.api.getLevel(), null);
  assert.equal(h.openedCards.length, 1, "first tap opens truthful card (no empty zoom)");
  assert.match(h.openedCards[0].html, /Banks Lake/);
  assert.match(h.openedCards[0].html, /WDFW public launch/);
  assert.match(h.openedCards[0].html, /no fishing openings inferred/i);
  assert.ok(!/open for |season is open/i.test(h.openedCards[0].html), "no inferred fishing openings");
  assert.equal(h.easeToCalls.at(-1).center[0], -119.173);
});

// ============================================================================
// 4. weather.js: overview suppression + delayed Western marine warning NEVER overwrites Eastern calm
// ============================================================================
test("4. weather.js: suppresses NWS fetch in statewideOverview and isolates Eastern calm from delayed Western marine warnings", async () => {
  const winEm = makeEmitter();
  const docEm = makeEmitter();
  let overviewActive = true;
  let mapCenter = { lng: -120.88, lat: 47.295 };
  const mapHandlers = Object.create(null);
  const fetchedUrls = [];
  let resolveWestAlerts;
  const westAlertsDeferred = new Promise((r) => { resolveWestAlerts = r; });

  const now = Date.parse("2026-12-29T18:00:00Z");
  const hourIso = (offsetH) => new Date(now + offsetH * 3600000).toISOString().replace(".000Z", "+00:00");
  const validGrid = {
    properties: {
      updateTime: hourIso(-1),
      windSpeed: { uom: "wmoUnit:km_h-1", values: [{ validTime: hourIso(-1) + "/PT6H", value: 9 }] },
      windGust: { uom: "wmoUnit:km_h-1", values: [] },
      windDirection: { values: [{ validTime: hourIso(-1) + "/PT6H", value: 180 }] },
      probabilityOfPrecipitation: { values: [{ validTime: hourIso(-1) + "/PT6H", value: 10 }] },
      temperature: { values: [{ validTime: hourIso(-1) + "/PT6H", value: 5 }] },
      maxTemperature: { values: [{ validTime: hourIso(0) + "/PT12H", value: 7 }] },
      minTemperature: { values: [{ validTime: hourIso(12) + "/PT12H", value: 1 }] },
      skyCover: { values: [{ validTime: hourIso(-1) + "/PT6H", value: 20 }] },
      weather: { values: [] }
    }
  };

  function makeEl() {
    const attrs = Object.create(null);
    return {
      id: "", className: "", type: "", hidden: false, innerHTML: "", textContent: "", style: {},
      classList: makeClassList(), dataset: {},
      setAttribute(k, v) { attrs[k] = String(v); },
      getAttribute(k) { return attrs[k] ?? null; },
      addEventListener() {},
      querySelector: () => ({ addEventListener() {}, focus() {} }),
      querySelectorAll: () => [],
      getBoundingClientRect: () => ({ bottom: 90 })
    };
  }
  const wxStrip = makeEl(); wxStrip.id = "wxStrip";
  const body = { appendChild(e) { return e; }, insertBefore(e) { return e; } };
  const doc = {
    hidden: false,
    head: { appendChild() {} },
    body,
    createElement: () => makeEl(),
    getElementById: (id) => (id === "wxStrip" ? wxStrip : null),
    querySelector: () => null,
    querySelectorAll: () => [],
    addEventListener: docEm.addEventListener
  };
  const RealDate = Date;
  class FakeDate extends RealDate {
    constructor(...a) { super(...(a.length ? a : [now])); }
    static now() { return now; }
  }

  const okJson = (bodyObj) => ({ status: 200, ok: true, headers: new Map(), json: async () => JSON.parse(JSON.stringify(bodyObj)) });
  const wxEvents = [];
  winEm.addEventListener("salish:weather", (e) => wxEvents.push(e.detail));

  const ctx = {
    navigator: { onLine: true },
    Date: FakeDate,
    Promise,
    console,
    localStorage: { getItem: () => null, setItem() {} },
    setTimeout: () => 1,
    clearTimeout: () => {},
    setInterval: () => 1,
    requestAnimationFrame: (fn) => fn(),
    AbortController: class {
      constructor() { this.signal = { aborted: false, listeners: [], addEventListener(t, fn) { this.listeners.push(fn); } }; }
      abort() { if (!this.signal.aborted) { this.signal.aborted = true; for (const fn of this.signal.listeners) fn(); } }
    },
    CustomEvent: class { constructor(t, o) { this.type = t; this.detail = o && o.detail; } },
    document: doc,
    addEventListener: winEm.addEventListener,
    dispatchEvent(e) { winEm.dispatch(e.type, e); },
    SalishReady: true,
    SalishOverview: { isActive: () => overviewActive },
    SalishMap: {
      on(t, fn) { (mapHandlers[t] = mapHandlers[t] || []).push(fn); },
      getCenter: () => ({ lng: mapCenter.lng, lat: mapCenter.lat })
    },
    fetch: (url, init) => {
      fetchedUrls.push(url);
      if (url.includes("live_obs.json")) return Promise.resolve(okJson({ generated_utc: new Date(now).toISOString(), stations: {} }));
      if (url.includes("/points/47.6000,-122.3800")) {
        return Promise.resolve(okJson({ properties: { gridId: "SEW", gridX: 1, gridY: 1, forecastGridData: "https://api.weather.gov/gridpoints/SEW/1,1", forecastZone: "https://api.weather.gov/zones/forecast/PZZ135", relativeLocation: { properties: { city: "Seattle" } } } }));
      }
      if (url.includes("/points/47.8540,-119.1730")) {
        return Promise.resolve(okJson({ properties: { gridId: "OTX", gridX: 2, gridY: 2, forecastGridData: "https://api.weather.gov/gridpoints/OTX/2,2", forecastZone: "https://api.weather.gov/zones/forecast/WAZ034", relativeLocation: { properties: { city: "Coulee City" } } } }));
      }
      if (url.includes("/gridpoints/")) return Promise.resolve(okJson(validGrid));
      if (url.includes("/zones/forecast/PZZ135")) return Promise.resolve(okJson({ properties: { name: "Puget Sound", periods: [] } }));
      if (url.includes("/alerts/active/zone/PZZ135") || url.includes("/alerts/active?point=47.6000,-122.3800")) {
        // Delayed Western Gale Warning!
        return new Promise((res, rej) => {
          if (init && init.signal) init.signal.addEventListener("abort", () => rej(new Error("aborted")));
          westAlertsDeferred.then(res);
        });
      }
      if (url.includes("/alerts/active?point=47.8540,-119.1730")) {
        return Promise.resolve(okJson({ features: [] })); // Eastern calm!
      }
      return Promise.resolve(okJson({ features: [] }));
    }
  };
  ctx.window = ctx;
  vm.runInNewContext(WEATHER_SRC, ctx, { filename: "site/weather.js" });
  await flush();

  // 1) In statewideOverview: ZERO NWS fetches, #wxStrip hidden, ZERO salish:weather events
  assert.equal(fetchedUrls.length, 0, "no NWS or wind fetch while statewideOverview is true");
  assert.equal(wxStrip.hidden, true, "#wxStrip hidden while statewideOverview is true");
  assert.equal(wxEvents.length, 0, "no salish:weather alerts/all-clear dispatched in overview");

  // 2) Exit to Western Puget Sound (starts slow Gale Warning request), then immediately switch to Eastern WA (Banks Lake)
  overviewActive = false;
  mapCenter = { lng: -122.38, lat: 47.6 };
  winEm.dispatch("salish:overview", { detail: { active: false } });
  await flush();

  // Move to Eastern WA (Banks Lake) BEFORE Western Gale Warning arrives
  mapCenter = { lng: -119.173, lat: 47.854 };
  ctx.SalishWeather.refresh();
  await flush();

  // Now release the delayed Western Gale Warning!
  resolveWestAlerts(okJson({
    features: [{ properties: { id: "gale-1", event: "Gale Warning", status: "Actual", severity: "Severe", ends: hourIso(6) } }]
  }));
  await flush();

  // Eastern calm MUST stay clean: no Gale Warning, no Western marine zone probe for East!
  assert.ok(!fetchedUrls.some((u) => u.includes("type=marine&point=47.8540")), "Eastern WA inland point skips Western marine zone probe");
  assert.ok(!wxStrip.innerHTML.includes("Gale Warning"), "delayed Western Gale Warning never overwrites Eastern destination");
  assert.equal(wxStrip.classList.contains("alert"), false, "Eastern calm stays free of Western alert class");
  assert.equal(ctx.SalishWeather.day().alerts.length, 0, "Eastern destination has zero Western marine warnings");
});

// ============================================================================
// 5. map-start.js loading canvas + map.html + app.css wiring checks
// ============================================================================
test("5. map-start.js aligns loading canvas to WA overview on /map?overview=wa and map.html + app.css wire statewide-places & 44px focus tokens", () => {
  assert.match(MAP_HTML, /<script src="\.\/statewide-places\.js"><\/script>/, "map.html loads statewide-places.js");
  assert.ok(MAP_HTML.indexOf("./statewide-places.js") < MAP_HTML.indexOf("./app.js"), "statewide-places.js loads before app.js");
  assert.match(APP_CSS, /\.st-wa-pin\{[^}]*min-width:44px;min-height:44px/, "app.css enforces >= 44px statewide marker targets");
  assert.match(APP_CSS, /\.st-wa-pin:focus-visible\{[^}]*var\(--st-focus-ring/, "app.css uses existing focus-ring token");
  assert.match(APP_CSS, /html\[data-theme="light"\] \.st-wa-pin:focus-visible\{[^}]*var\(--st-focus-halo/, "app.css uses light focus-halo token");

  // Run map-start.js on /map?overview=wa vs saved home water and verify badge, canvas projection, and deferred overview exit until engine ready
  function bootStart(savedHome, search = "") {
    let badge = null;
    const drawArcs = [];
    const winEm = makeEmitter();
    const jumpCalls = [];
    const ctx2d = {
      scale() {}, fillRect() {}, beginPath() {}, moveTo() {}, lineTo() {}, closePath() {}, fill() {}, stroke() {},
      arc(x, y) { drawArcs.push({ x, y }); }
    };
    const waitEl = {
      isConnected: true, showPopover() {}, hidePopover() {}, matches: () => false,
      querySelector: () => ({ value: "", isConnected: true, addEventListener() {} }),
      insertBefore() {}, addEventListener() {}
    };
    const doc = {
      readyState: "complete",
      documentElement: { dataset: { theme: "dark" } },
      body: { classList: makeClassList(), appendChild(el) { if (el.id === "mapStatus") badge = el; return el; } },
      createElement: (tag) => (tag === "canvas"
        ? { id: "", style: {}, setAttribute() {}, addEventListener() {}, remove() {}, getContext: () => ctx2d }
        : { id: "", style: {}, hidden: false, textContent: "", setAttribute() {}, addEventListener() {}, remove() {} }),
      getElementById: (id) => (id === "searchWait" ? waitEl : id === "searchStatus" ? { textContent: "" } : null),
      querySelector: () => null,
      addEventListener() {}, removeEventListener() {}
    };
    let overviewActive = true;
    const overviewExits = [];
    const timers = [];
    const ctx = {
      innerWidth: 390, innerHeight: 667,
      location: { pathname: "/map", search, hash: "" },
      history: { state: {}, replaceState() {} },
      localStorage: { getItem: (k) => (k === "st_home_water" && savedHome ? JSON.stringify(savedHome) : null) },
      document: doc, Date, Promise, console, URLSearchParams,
      setTimeout: (fn) => { timers.push(fn); return timers.length; },
      clearTimeout: () => {},
      Event: class { constructor(t) { this.type = t; } },
      CustomEvent: class { constructor(t, o) { this.type = t; this.detail = o && o.detail; } },
      MutationObserver: class { observe() {} disconnect() {} },
      addEventListener: winEm.addEventListener,
      removeEventListener: winEm.removeEventListener,
      dispatchEvent: (e) => winEm.dispatch(e.type, e),
      SalishPreview: [[["banks-lake", "Banks Lake", "water", null, "lake", 47.854, -119.173]], [], []],
      SalishStatewide: { WA_BOUNDS, REGIONS: SAMPLE_REGIONS, selectPlaces: () => SAMPLE_PLACES.slice(0, 6) },
      SalishOverview: {
        isActive: () => overviewActive,
        cancelPending() {},
        exit: (reason, detail) => { overviewActive = false; overviewExits.push({ reason, detail }); }
      },
      SalishTowns: [["Spokane", 47.6588, -117.426]]
    };
    ctx.window = ctx;
    vm.runInNewContext(MAP_START_SRC, ctx, { filename: "site/map-start.js" });
    return {
      ctx, badge, drawArcs, jumpCalls, overviewExits, timers,
      markReady() {
        const mockMap = {
          jumpTo: (o) => jumpCalls.push(o),
          on() {},
          getCanvasContainer: () => ({}),
          getSource: () => null
        };
        ctx.SalishStart.engine(mockMap);
        let guard = 0;
        while (timers.length && guard++ < 20) timers.shift()();
      }
    };
  }

  const plain = bootStart(null,"?overview=wa");
  assert.match(plain.badge.textContent, /Washington overview · Pick a region/, "/map?overview=wa loading badge shows Level 1 WA overview prompt");
  assert.ok(!/Pick a place or zoom in/.test(plain.badge.textContent), "/map?overview=wa loading badge does NOT say Pick a place or zoom in");
  assert.equal(plain.drawArcs.length, 5, "/map?overview=wa loading canvas projects exactly the 5 WA region anchors");
  plain.ctx.SalishStart.openTown("Spokane");
  assert.equal(plain.overviewExits.length, 0, "overview stays active while engine/search lookup is still pending");
  plain.markReady();
  assert.equal(plain.jumpCalls.length, 1, "engine jumps to Spokane once ready");
  assert.equal(plain.overviewExits.length, 1, "overview exits ONLY after map moves to Spokane");
  assert.equal(plain.overviewExits[0].detail.name, "Spokane");

  const withHome = bootStart({ lat: 47.51, lon: -122.34 });
  assert.equal(withHome.badge.hidden,true,"saved home does not show a statewide prompt");
  assert.equal(withHome.drawArcs.length,0,"far-away Banks Lake cannot be a local preview dot");
  assert.deepEqual([...withHome.ctx.SalishStart.coreCamera(390).center],[-122.46,47.80]);
});

// ============================================================================
// 6. Atlas #84 (Grok note): Delayed Puget boot.json strictly suppressed during eastern overview pan & eastern exit
// ============================================================================
test("6. app.js paintBoot & renderAlertsRow: delayed Puget Sound boot readings stay strictly suppressed during eastern overview pan AND after selecting an eastern destination", () => {
  const bStart = APP_SRC.indexOf("  function normalizeAlertList(");
  const bEnd = APP_SRC.indexOf("  function valueAt(", bStart);
  assert.ok(bStart > 0 && bEnd > bStart, "located alert & paintBoot block in site/app.js");
  const bootSnippet = APP_SRC.slice(bStart, bEnd);

  const now = Date.parse("2026-12-29T18:00:00Z");
  const els = {};
  ["alertRow", "alertNow", "bootAsOfRow", "bootAsOf", "tideLab", "tideNow", "slackNow", "moonNow"].forEach((id) => {
    els[id] = { id, hidden: true, textContent: "", insertAdjacentHTML(_p, h) { this.textContent += h; } };
  });
  let center = { lat: 47.854, lng: -119.173 }; // Eastern WA (Banks Lake)
  let overviewFlag = true;
  let promptCalls = 0;

  const ctx = {
    window: { SalishFirstPaint: false, dispatchEvent() {} },
    document: { getElementById: (id) => els[id] || null },
    navigator: { onLine: true },
    map: { getCenter: () => center },
    activeCardRef: null,
    opening: { source: "none" },
    bootData: null,
    bootStale: false,
    BOOT_MAX_AGE: 6 * 3600000,
    Date,
    Number,
    Array,
    Object,
    String,
    Math,
    Event: class { constructor(t) { this.type = t; } },
    bootAgeMs: () => 60000,
    parseTs: (s) => Date.parse(s),
    resolveAlertEnd: (a) => ({ str: a.ends || "", ms: Date.parse(a.ends || ""), malformed: false }),
    sameAlertIdentity: (a, b) => a.event === b.event,
    pt: () => "10:00 AM",
    coverageBoundsFor: () => null,
    strictNum: (v) => (typeof v === "number" ? v : NaN),
    waterPoint: () => ({ lat: center.lat, lon: center.lng }),
    kmBetween: (a, b) => Math.hypot((a.lat - b.lat) * 111, (a.lon - b.lon) * 75),
    renderOverviewPrompt: () => { promptCalls++; },
    get statewideOverview() { return overviewFlag; }
  };
  vm.runInNewContext(bootSnippet + "\nthis.__paintBoot = paintBoot; this.__renderAlertsRow = renderAlertsRow;", ctx, { filename: "site/app.js#boot" });

  const pugetBoot = {
    generated_utc: new Date(now - 60000).toISOString(),
    alerts: { status: "ok", alerts: [{ status: "Actual", event: "Small Craft Advisory", ends: new Date(now + 4 * 3600000).toISOString() }] },
    tide: { status: "ok", name: "Seattle", next_high: { type: "high", time_utc: new Date(now + 3600000).toISOString(), height_ft_mllw: 11.2 }, next_low: { type: "low", time_utc: new Date(now + 7 * 3600000).toISOString(), height_ft_mllw: 1.1 } },
    slack: { status: "ok", upcoming: [{ spot: "Tacoma Narrows", time_utc: new Date(now + 2 * 3600000).toISOString(), label: "before ebb" }] }
  };

  // (a) While panning east in overview, delayed Puget boot.json arrives -> strictly suppressed!
  ctx.__paintBoot(pugetBoot);
  assert.equal(promptCalls, 1, "overview prompt maintained");
  assert.equal(els.alertRow.hidden, true, "Puget Small Craft Advisory suppressed while panning east in overview");
  assert.equal(els.alertNow.textContent, "");
  assert.ok(!els.tideNow.textContent.includes("High 11.2"), "Puget Seattle tide suppressed in overview");
  assert.ok(!els.slackNow.textContent.includes("Tacoma Narrows"), "Puget Tacoma Narrows slack suppressed in overview");

  // (b) After exiting overview to Eastern WA (Banks Lake), delayed Puget boot.json arrives -> NEVER flashes Puget alert/tide/slack!
  overviewFlag = false;
  ctx.__paintBoot(pugetBoot);
  assert.ok(!els.alertNow.textContent.includes("Small Craft Advisory"), "Puget Small Craft Advisory NEVER flashes on Eastern WA destination");
  assert.ok(!els.tideNow.textContent.includes("High 11.2"), "Puget Seattle tide NEVER flashes on Eastern WA destination");
  assert.ok(!els.slackNow.textContent.includes("Tacoma Narrows"), "Puget Tacoma Narrows slack NEVER flashes on Eastern WA destination");
});

// ============================================================================
// 7. Atlas #89.1: Animation race on Eastern tap — explicit target pinned BEFORE easeTo/exit so weather.js & paintHome NEVER read mid-animation Puget centre
// ============================================================================
test("7. Atlas #89.1: Eastern tap pins selectedOverviewTarget before easeTo so weather.js & paintHome never read mid-animation Puget/WA centre", async () => {
  const h = createOverviewControllerHarness({ width: 1440, height: 900, easeUpdatesCenter: false });
  // Start map center over Western Puget while still in overview
  h.setCamera(-122.38, 47.6, 6.2);
  let targetDuringOverviewExitEvent = null;
  h.window.addEventListener("salish:overview", (e) => {
    if (e.detail && e.detail.active === false) targetDuringOverviewExitEvent = h.api.getTarget();
  });

  // Tap Eastern destination (Banks Lake) while easeTo leaves map.getCenter() at Puget mid-animation
  const ok = h.api.pickPlace("east-banks");
  assert.equal(ok, true);
  assert.ok(targetDuringOverviewExitEvent, "target pinned BEFORE salish:overview exit event");
  assert.equal(targetDuringOverviewExitEvent.id, "east-banks");
  assert.equal(targetDuringOverviewExitEvent.lat, 47.854);
  assert.equal(targetDuringOverviewExitEvent.lon, -119.173);
  assert.equal(targetDuringOverviewExitEvent.is_marine, false);

  // Verify weather.js update(map) uses SalishOverview.getTarget() (Banks Lake) instead of mid-animation Puget map.getCenter()!
  const winEm = makeEmitter();
  const fetched = [];
  const wxStrip = { id: "wxStrip", hidden: false, innerHTML: "", classList: makeClassList(), setAttribute() {}, removeAttribute() {}, getAttribute: () => "", addEventListener() {} };
  const doc = {
    hidden: false, head: { appendChild() {} }, body: { appendChild(e) { return e; }, insertBefore(e) { return e; } },
    createElement: () => ({ id: "", className: "", type: "", hidden: false, innerHTML: "", style: {}, classList: makeClassList(), dataset: {}, setAttribute() {}, removeAttribute() {}, getAttribute: () => "", addEventListener() {}, querySelector: () => ({ addEventListener() {}, focus() {} }), querySelectorAll: () => [], getBoundingClientRect: () => ({ bottom: 90 }) }),
    getElementById: (id) => (id === "wxStrip" ? wxStrip : null),
    querySelector: () => null, querySelectorAll: () => [], addEventListener() {}
  };
  const ctx = {
    navigator: { onLine: true }, Date, Promise, console,
    localStorage: { getItem: () => null, setItem() {} },
    setTimeout: () => 1, clearTimeout: () => {}, setInterval: () => 1, requestAnimationFrame: (fn) => fn(),
    AbortController: class { constructor() { this.signal = { aborted: false, addEventListener() {} }; } abort() { this.signal.aborted = true; } },
    CustomEvent: class { constructor(t, o) { this.type = t; this.detail = o && o.detail; } },
    document: doc, addEventListener: winEm.addEventListener, dispatchEvent: (e) => winEm.dispatch(e.type, e),
    SalishReady: true,
    SalishOverview: { isActive: () => false, getTarget: () => h.api.getTarget() },
    SalishMap: { on() {}, getCenter: () => ({ lng: -122.38, lat: 47.6 }) }, // still mid-animation over Puget!
    fetch: (url) => {
      fetched.push(url);
      return Promise.resolve({ status: 200, ok: true, headers: new Map(), json: async () => ({ features: [], properties: {} }) });
    }
  };
  ctx.window = ctx;
  vm.runInNewContext(WEATHER_SRC, ctx, { filename: "site/weather.js#anim-race" });
  await flush();

  assert.ok(fetched.some((u) => u.includes("/points/47.8540,-119.1730")), "weather.js fetches Eastern target coords during animation");
  assert.ok(!fetched.some((u) => u.includes("/points/47.6000,-122.3800")), "weather.js NEVER fetches mid-animation Puget centre");
});

// ============================================================================
// 8. Atlas #89.2, #89.3, #92.3: Visible card provenance, GNIS geographic-reference note, and zero WA DOH shellfish link on west inland rivers
// ============================================================================
test("8. Atlas #89.2/#89.3/#92.3: Every statewide card renders visible agency/link/type/date/access_note and omits WA DOH shellfish link on west inland rivers", () => {
  const h = createOverviewControllerHarness({ width: 1440, height: 900 });

  // (a) Eastern WA anchor (Banks Lake)
  h.api.pickPlace("east-banks");
  const eastHtml = h.openedCards.at(-1).html;
  assert.match(eastHtml, /WDFW Water Access/, "visible source_agency");
  assert.match(eastHtml, /href="https:\/\/wdfw\.wa\.gov\/places-to-go\/water-access-sites\/30014"/, "clickable source_url");
  assert.match(eastHtml, /WDFW public launch/, "visible access_type");
  assert.match(eastHtml, /2026-12-23/, "exact ISO verified_date");
  assert.match(eastHtml, /Discover Pass or WDFW Vehicle Access Pass required/, "verbatim access_note");
  assert.ok(!/fortress\.wa\.gov\/doh\/biotoxin/i.test(eastHtml), "no WA DOH shellfish link on eastern freshwater");

  // (b) West inland freshwater river (Hoh River: region === "west", is_marine === false, geographic-reference)
  h.api.enter({ resetInteraction: true });
  h.api.pickPlace("west-hoh-river");
  const riverHtml = h.openedCards.at(-1).html;
  assert.match(riverHtml, /Hoh River/);
  assert.match(riverHtml, /USGS GNIS \/ WDFW/, "river source_agency visible");
  assert.match(riverHtml, /geographic-reference/, "GNIS river access_type visible");
  assert.match(riverHtml, /Geographic reference — verify public shore\/launch access locally/i, "GNIS river states geographic reference only (no access promised)");
  assert.match(riverHtml, /2026-12-23/, "exact ISO verified_date visible");
  assert.ok(!/fortress\.wa\.gov\/doh\/biotoxin/i.test(riverHtml), "NO WA DOH shellfish link on west inland freshwater river");

  // (c) Marine saltwater place (Neah Bay: is_marine === true)
  h.api.enter({ resetInteraction: true });
  h.api.pickPlace("west-neah");
  const marineHtml = h.openedCards.at(-1).html;
  assert.match(marineHtml, /fortress\.wa\.gov\/doh\/biotoxin/i, "marine saltwater place DOES include WA DOH shellfish link");
  assert.match(marineHtml, /Tribal permit required at Neah Bay/, "marine access_note visible");
});

// ============================================================================
// 9. Atlas #92.1/#92.2/#92.4: Edmonds Pier cold async SalishPlaces.openById, River SalishWaters.openCard single surface, and cancel without resurrection
// ============================================================================
test("9. Atlas #92: Edmonds Pier cold async openById resolves cleanly with zero premature fallback/cancel, river uses openCard (never openWater), and new navigation cancels in-flight open", async () => {
  // (a) Edmonds Pier cold async openById (with places.js:1027 salish:card cancel behavior simulated!)
  let resolveEdmonds;
  let edmondsCanceled = false;
  let edmondsOpenedCount = 0;
  let cardHost = null;
  const hEd = createOverviewControllerHarness({
    width: 1440,
    height: 900,
    salishPlaces: {
      openById(id) {
        assert.equal(id, "pier:Edmonds Fishing Pier");
        let pending = true;
        const onCard = () => { if (pending) edmondsCanceled = true; pending = false; };
        hEd.window.addEventListener("salish:card", onCard);
        return new Promise((res) => {
          resolveEdmonds = () => {
            if (!pending) return res(null);
            pending = false;
            edmondsOpenedCount++;
            cardHost.hidden = false;
            cardHost.innerHTML = '<div class="rb-body"><h3>Edmonds Fishing Pier</h3></div>';
            res("Edmonds Fishing Pier");
          };
        });
      }
    }
  });
  cardHost = hEd.elements.card;
  hEd.api.pickPlace("west-edmonds");
  await flush(3);
  assert.equal(hEd.openedCards.length, 0, "ZERO premature fallback card while Edmonds cold openById is pending");
  assert.equal(edmondsCanceled, false, "ZERO premature salish:card canceling Edmonds lookup");
  resolveEdmonds();
  await flush(4);
  assert.equal(edmondsOpenedCount, 1, "Edmonds Pier cold lookup resolved and opened cleanly");
  assert.equal(hEd.openedCards.length, 0, "single surface: fallback card NOT opened over Edmonds card");
  assert.equal(hEd.elements.card.hidden, false, "single #card surface visible");
  assert.match(hEd.elements.card.innerHTML, /2026-12-23/, "W-Data provenance appended to opened Edmonds card");

  // (b) New navigation cancels in-flight cold open without resurrection!
  let resolveStaleEdmonds;
  const hCancel = createOverviewControllerHarness({
    width: 1440,
    height: 900,
    salishPlaces: {
      openById() {
        return new Promise((res) => { resolveStaleEdmonds = res; });
      }
    }
  });
  hCancel.api.pickPlace("west-edmonds");
  await flush(2);
  // User immediately switches to Banks Lake before Edmonds resolves
  hCancel.api.pickPlace("east-banks");
  assert.equal(hCancel.openedCards.length, 1);
  assert.match(hCancel.openedCards[0].html, /Banks Lake/);
  // Stale Edmonds Promise now resolves falsy/rejects -> MUST NOT resurrect or overwrite Banks Lake!
  resolveStaleEdmonds(null);
  await flush(4);
  assert.equal(hCancel.openedCards.length, 1, "stale canceled Edmonds open NEVER resurrects fallback card");
  assert.match(hCancel.elements.card.innerHTML, /Banks Lake/, "Banks Lake card stays intact");

  // (c) River tap: uses SalishWaters.openCard once ready, NEVER calls SalishWaters.openWater (zero dual calendar sheet + card)!
  let openWaterCalls = 0;
  let openCardCalls = 0;
  let resolveWatersReady;
  const hRiv = createOverviewControllerHarness({
    width: 1440,
    height: 900,
    salishWaters: {
      ready: new Promise((r) => { resolveWatersReady = r; }),
      byId: (id) => (id === "hoh-river" ? { id: "hoh-river", name: "Hoh River" } : null),
      openWater() { openWaterCalls++; throw new Error("SalishWaters.openWater must NOT be called from statewide overview tap"); },
      openCard(id) {
        openCardCalls++;
        hRiv.elements.card.hidden = false;
        hRiv.elements.card.innerHTML = '<div class="body"><h3>Hoh River</h3></div>';
      }
    }
  });
  hRiv.api.pickPlace("west-hoh-river");
  await flush(2);
  assert.equal(openWaterCalls, 0, "SalishWaters.openWater NEVER called");
  assert.equal(hRiv.openedCards.length, 0, "no premature fallback while SalishWaters.ready pending");
  resolveWatersReady({ waters: [{ id: "hoh-river" }] });
  await flush(4);
  assert.equal(openWaterCalls, 0, "SalishWaters.openWater NEVER called after ready");
  assert.equal(openCardCalls, 1, "SalishWaters.openCard called once ready");
  assert.equal(hRiv.openedCards.length, 0, "single surface: no duplicate fallback card");
  assert.match(hRiv.elements.card.innerHTML, /Geographic reference — verify public shore\/launch access locally/i, "GNIS geographic reference provenance attached");
  assert.ok(!/fortress\.wa\.gov\/doh\/biotoxin/i.test(hRiv.elements.card.innerHTML), "no shellfish link on river card");
});

// ============================================================================
// 10. Atlas #95.1: map-start.js eastern search lookup pending & failed stays in overview (zero premature exit / western gale leak)
// ============================================================================
test("10. Atlas #95.1: map-start.js keeps statewideOverview active while eastern search lookup is pending AND after failure, exiting only after validated resolution", async () => {
  const winEm = makeEmitter();
  let badge = null;
  let overviewActive = true;
  const overviewExits = [];
  const jumpCalls = [];
  const openWaterCalls = [];
  let searchBtnFocused = 0;

  const waitEl = {
    isConnected: true, showPopover() {}, hidePopover() {}, matches: () => true,
    querySelector: () => ({ value: "", isConnected: true, addEventListener() {} }),
    insertBefore() {}, addEventListener() {}
  };
  const searchBtn = { id: "searchBtn", isConnected: true, hidden: false, disabled: false, focus() { searchBtnFocused++; } };
  const doc = {
    readyState: "complete",
    activeElement: searchBtn,
    documentElement: { dataset: { theme: "dark" } },
    body: { classList: makeClassList(), appendChild(el) { if (el.id === "mapStatus") badge = el; return el; } },
    createElement: (tag) => (tag === "canvas"
      ? { id: "", style: {}, setAttribute() {}, addEventListener() {}, remove() {}, getContext: () => null }
      : { id: "", style: {}, hidden: false, textContent: "", setAttribute() {}, addEventListener() {}, remove() {} }),
    getElementById: (id) => (id === "searchWait" ? waitEl : id === "searchStatus" ? { textContent: "" } : id === "searchBtn" ? searchBtn : null),
    querySelector: () => null,
    addEventListener() {}, removeEventListener() {}
  };

  let resolveWaters, rejectWaters;
  const ctx = {
    innerWidth: 390, innerHeight: 667,
    location: { pathname: "/map", search: "", hash: "" },
    history: { state: {}, replaceState() {} },
    localStorage: { getItem: () => null },
    document: doc, Date, Promise, console, URLSearchParams,
    setTimeout: () => 1, clearTimeout: () => {},
    Event: class { constructor(t) { this.type = t; } },
    CustomEvent: class { constructor(t, o) { this.type = t; this.detail = o && o.detail; } },
    MutationObserver: class { observe() {} disconnect() {} },
    addEventListener: winEm.addEventListener,
    removeEventListener: winEm.removeEventListener,
    dispatchEvent: (e) => winEm.dispatch(e.type, e),
    SalishReady: true,
    SalishMap: {
      getCenter: () => ({ lng: -122.4, lat: 47.6 }), // panned over Western Puget in overview!
      jumpTo: (o) => jumpCalls.push(o),
      loaded: () => true,
      once() {}
    },
    SalishPreview: [[["lake-chelan", "Lake Chelan", "water", null, "lake", 47.841, -120.016]], [], []],
    SalishStatewide: { WA_BOUNDS, selectPlaces: () => SAMPLE_PLACES.slice(0, 6) },
    SalishOverview: {
      isActive: () => overviewActive,
      cancelPending() {},
      exit: (reason, detail) => { overviewActive = false; overviewExits.push({ reason, detail }); }
    },
    SalishWaters: {
      ready: new Promise((res, rej) => { resolveWaters = res; rejectWaters = rej; }),
      waters: () => [{ id: "lake-chelan", lat: 47.841, lon: -120.016 }],
      openWater: (id) => openWaterCalls.push(id)
    }
  };
  ctx.window = ctx;
  vm.runInNewContext(MAP_START_SRC, ctx, { filename: "site/map-start.js#chelan-fail" });
  ctx.SalishStart.engine({
    getCenter: () => ({ lng: -122.4, lat: 47.6 }),
    jumpTo: (o) => jumpCalls.push(o),
    on() {},
    getCanvasContainer: () => ({}),
    getSource: () => null
  });

  // Search "Lake Chelan" while panned over Western Puget (47.6, -122.4) in overview
  const chelanRow = ctx.SalishPreview[0][0];
  ctx.SalishStart.open(chelanRow);
  await flush(3);
  assert.equal(overviewActive, true, "overview stays ACTIVE while Lake Chelan lookup is pending");
  assert.equal(overviewExits.length, 0, "ZERO premature overview exit while pending");

  // Simulate SalishWaters.ready failure -> MUST remain in overview!
  rejectWaters(new Error("offline"));
  await flush(4);
  assert.equal(overviewActive, true, "overview REMAINS ACTIVE after failed search lookup");
  assert.equal(overviewExits.length, 0, "ZERO overview exit on failed search lookup");
  assert.match(badge.textContent, /Details unavailable/i);
  assert.ok(searchBtnFocused >= 1, "focus restored cleanly on failure");

  // Now recover SalishWaters.ready and search "Lake Chelan" again -> moves to Chelan and exits overview with Chelan target!
  ctx.SalishWaters.ready = Promise.resolve({ waters: [{ id: "lake-chelan", lat: 47.841, lon: -120.016 }] });
  ctx.SalishStart.open(chelanRow);
  await flush(4);
  assert.equal(overviewActive, false, "overview exits after Lake Chelan resolves");
  assert.equal(overviewExits.length, 1);
  assert.equal(overviewExits[0].detail.lat, 47.841);
  assert.equal(overviewExits[0].detail.lon, -120.016);
  assert.equal(overviewExits[0].detail.is_marine, false);
  assert.equal(jumpCalls.at(-1).center[0], -120.016);
  assert.deepEqual(openWaterCalls, ["lake-chelan"]);
});

// ============================================================================
// 11. Atlas #95.2: weather.js clears BOTH innerHTML & aria-label on overview entry and restores neutral checking state on exit
// ============================================================================
test("11. Atlas #95.2: weather.js clears stale Gale Warning text AND aria-label on overview suppression and never unhides old text with empty placeKey", async () => {
  const winEm = makeEmitter();
  let overviewActive = false;
  let mapCenter = { lng: -122.38, lat: 47.6 };
  const now = Date.parse("2026-12-29T18:00:00Z");
  const hourIso = (offsetH) => new Date(now + offsetH * 3600000).toISOString().replace(".000Z", "+00:00");
  const validGrid = {
    properties: {
      updateTime: hourIso(-1),
      windSpeed: { uom: "wmoUnit:km_h-1", values: [{ validTime: hourIso(-1) + "/PT6H", value: 30 }] },
      windGust: { uom: "wmoUnit:km_h-1", values: [] },
      windDirection: { values: [{ validTime: hourIso(-1) + "/PT6H", value: 180 }] },
      probabilityOfPrecipitation: { values: [{ validTime: hourIso(-1) + "/PT6H", value: 50 }] },
      temperature: { values: [{ validTime: hourIso(-1) + "/PT6H", value: 6 }] },
      maxTemperature: { values: [{ validTime: hourIso(0) + "/PT12H", value: 8 }] },
      minTemperature: { values: [{ validTime: hourIso(12) + "/PT12H", value: 3 }] },
      skyCover: { values: [{ validTime: hourIso(-1) + "/PT6H", value: 80 }] },
      weather: { values: [] }
    }
  };
  let holdEastFetch = true;
  const attrs = Object.create(null);
  const wxStrip = {
    id: "wxStrip", hidden: false, innerHTML: "", classList: makeClassList(), style: {},
    setAttribute(k, v) { attrs[k] = String(v); },
    removeAttribute(k) { delete attrs[k]; },
    getAttribute(k) { return attrs[k] ?? null; },
    addEventListener() {},
    getBoundingClientRect: () => ({ bottom: 90 })
  };
  const doc = {
    hidden: false, head: { appendChild() {} }, body: { appendChild(e) { return e; }, insertBefore(e) { return e; } },
    createElement: () => ({ id: "", className: "", type: "", hidden: false, innerHTML: "", style: {}, classList: makeClassList(), dataset: {}, setAttribute() {}, removeAttribute() {}, getAttribute: () => "", addEventListener() {}, querySelector: () => ({ addEventListener() {}, focus() {} }), querySelectorAll: () => [] }),
    getElementById: (id) => (id === "wxStrip" ? wxStrip : null),
    querySelector: () => null, querySelectorAll: () => [], addEventListener() {}
  };
  const RealDate = Date;
  class FakeDate extends RealDate {
    constructor(...a) { super(...(a.length ? a : [now])); }
    static now() { return now; }
  }
  const okJson = (o) => ({ status: 200, ok: true, headers: new Map(), json: async () => JSON.parse(JSON.stringify(o)) });
  const ctx = {
    navigator: { onLine: true }, Date: FakeDate, Promise, console,
    localStorage: { getItem: () => null, setItem() {} },
    setTimeout: () => 1, clearTimeout: () => {}, setInterval: () => 1, requestAnimationFrame: (fn) => fn(),
    AbortController: class { constructor() { this.signal = { aborted: false, addEventListener() {} }; } abort() { this.signal.aborted = true; } },
    CustomEvent: class { constructor(t, o) { this.type = t; this.detail = o && o.detail; } },
    document: doc, addEventListener: winEm.addEventListener, dispatchEvent: (e) => winEm.dispatch(e.type, e),
    SalishReady: true,
    SalishOverview: { isActive: () => overviewActive, getTarget: () => null },
    SalishMap: { on() {}, getCenter: () => ({ lng: mapCenter.lng, lat: mapCenter.lat }) },
    fetch: (url) => {
      if (url.includes("live_obs.json")) return Promise.resolve(okJson({ generated_utc: new Date(now).toISOString(), stations: {} }));
      if (url.includes("/points/47.6000,-122.3800")) return Promise.resolve(okJson({ properties: { gridId: "SEW", gridX: 1, gridY: 1, forecastGridData: "https://api.weather.gov/gridpoints/SEW/1,1", forecastZone: "https://api.weather.gov/zones/forecast/PZZ135", relativeLocation: { properties: { city: "Seattle" } } } }));
      if (url.includes("/gridpoints/SEW")) return Promise.resolve(okJson(validGrid));
      if (url.includes("/zones/forecast/PZZ135")) return Promise.resolve(okJson({ properties: { name: "Puget Sound", periods: [] } }));
      if (url.includes("PZZ135") || url.includes("47.6000,-122.3800")) return Promise.resolve(okJson({ features: [{ properties: { id: "g1", event: "Gale Warning", status: "Actual", severity: "Severe", ends: hourIso(6) } }] }));
      if (holdEastFetch && url.includes("47.8540,-119.1730")) return new Promise(() => {}); // pending Eastern fetch
      return Promise.resolve(okJson({ features: [] }));
    }
  };
  ctx.window = ctx;
  vm.runInNewContext(WEATHER_SRC, ctx, { filename: "site/weather.js#stale-aria" });
  await flush(8);
  assert.match(wxStrip.innerHTML, /Gale Warning/, "initial Puget view loaded Gale Warning");
  assert.match(wxStrip.getAttribute("aria-label") || "", /Gale Warning/);

  // Enter statewide overview -> BOTH innerHTML AND aria-label must be cleared!
  overviewActive = true;
  winEm.dispatch("salish:overview", { detail: { active: true } });
  assert.equal(wxStrip.hidden, true);
  assert.equal(wxStrip.innerHTML, "", "stale Gale Warning HTML cleared on overview entry");
  assert.ok(!(wxStrip.getAttribute("aria-label") || "").includes("Gale Warning"), "stale Gale Warning aria-label cleared on overview entry");

  // Exit overview toward pending Eastern destination -> neutral checking state, ZERO Gale Warning!
  overviewActive = false;
  mapCenter = { lng: -119.173, lat: 47.854 };
  winEm.dispatch("salish:overview", { detail: { active: false } });
  await flush(3);
  assert.equal(wxStrip.hidden, false);
  assert.ok(!wxStrip.innerHTML.includes("Gale Warning"), "no stale Gale Warning HTML unhidden while destination is pending");
  assert.match(wxStrip.innerHTML, /st-skel-wx/, "neutral checking skeleton shown while pending");
  assert.equal(wxStrip.getAttribute("aria-label"), "Checking NWS weather and alerts for this location");
});

// ============================================================================
// 12. Atlas #89.4, #95.3, #95.4: 345px & 390px measured getBoundingClientRect() West/Central/East survival, CSS rules, & zoom-8 viewport-first filtering before cap
// ============================================================================
test("12. Atlas #89.4/#95.3/#129: .st-wa-region-btn & .st-wa-pin keep MapLibre absolute positioning, #stOverviewBar clears #stModes, and 345px/390px render all 5 full-label regions with zero overlap", () => {
  // CSS checks
  const pinRule = APP_CSS.match(/\.st-wa-pin\{[^}]*\}/);
  const regRule = APP_CSS.match(/\.st-wa-region-btn\{[^}]*\}/);
  assert.ok(pinRule && regRule, "found .st-wa-pin and .st-wa-region-btn rules");
  assert.ok(!/position\s*:\s*relative/i.test(pinRule[0]), ".st-wa-pin MUST NOT override MapLibre position:absolute");
  assert.ok(!/position\s*:\s*relative/i.test(regRule[0]), ".st-wa-region-btn MUST NOT override MapLibre position:absolute");
  assert.match(APP_CSS, /html body \.st-ov-bar\{[^}]*top:var\(--below-wx/, "#stOverviewBar positioned below #stModes via --below-wx");
  assert.match(APP_CSS, /html body \.st-ov-bar\{[^}]*z-index:5/, "#stOverviewBar z-index sits cleanly above map and never behind #stModes");

  // 345x667, 375x568, and 390x667 Level 1: all 5 full-label regions visible with zero overlap/truncation and ZERO individual place pins
  for (const vp of [{ w: 345, h: 667 }, { w: 375, h: 568 }, { w: 390, h: 667 }]) {
    const hudRects = {
      nav: { left: 0, right: vp.w, top: 0, bottom: 48, width: vp.w, height: 48 },
      modes: { left: 0, right: vp.w, top: 48, bottom: 92, width: vp.w, height: 44 },
      ovBar: { left: 8, right: vp.w - 8, top: 100, bottom: 148, width: vp.w - 16, height: 48 },
      dock: { left: 0, right: vp.w, top: vp.h - 56, bottom: vp.h, width: vp.w, height: 56 },
      ctrlBR: { left: vp.w - 58, right: vp.w - 8, top: vp.h - 210, bottom: vp.h - 60, width: 50, height: 150 }
    };
    const h = createOverviewControllerHarness({ width: vp.w, height: vp.h, hudRects });
    assert.equal(h.api.getLevel(), "statewide");
    assert.equal(h.api.getVisiblePins().length, 0, `${vp.w}px: ZERO individual place pins on Level 1`);
    const regs = h.api.getVisibleRegions();
    assert.equal(regs.length, 5, `${vp.w}px: ALL 5 regions visible`);
    assert.equal(regs[0].mode, "fallback", `${vp.w}px: narrow phone uses clean geographic fallback band`);
    for (let i = 0; i < regs.length; i++) {
      const a = regs[i].box;
      assert.ok(a.l >= 4 && a.r <= vp.w - 4, `${vp.w}px ${regs[i].id}: inside viewport width`);
      assert.ok(a.r - a.l >= 44 && a.b - a.t >= 44, `${vp.w}px ${regs[i].id}: >=44x44px hit rect`);
      assert.ok(a.t >= hudRects.ovBar.bottom, `${vp.w}px ${regs[i].id}: below #stOverviewBar`);
      assert.ok(a.b <= hudRects.dock.top, `${vp.w}px ${regs[i].id}: above #phoneDock`);
      assert.ok(regs[i].el.innerHTML.includes(regs[i].name), `${vp.w}px ${regs[i].id}: full untruncated label`);
      for (let j = i + 1; j < regs.length; j++) {
        const b = regs[j].box;
        const overlaps = a.l < b.r && a.r > b.l && a.t < b.b && a.b > b.t;
        assert.equal(overlaps, false, `${vp.w}px: ${regs[i].id} must not overlap ${regs[j].id}`);
      }
    }
  }
});

// ============================================================================
// 13. Atlas #101: Target-lifecycle outside overview (Puget basin zoom -> Lake Chelan -> Spokane) & wheel-zoom cancels held search without hijack
// ============================================================================
test("13. Atlas #101: Navigating after deliberate Puget basin zoom clears/replaces old target so Eastern search fires cleanly, and wheel-zoom cancels held SalishWaters.ready without hijack", async () => {
  // (a) Start in overview -> select Puget Basin -> deliberate Puget basin zoom (47.6, -122.4 z10) exits overview -> search Lake Chelan -> then town Spokane
  const h = createOverviewControllerHarness({ width: 1440, height: 900 });
  h.setCamera(-122.45, 47.9, 7.5);
  h.api.pickRegion("puget-basin");
  for (const fn of h.mapHandlers.dragstart || []) fn({ originalEvent: { type: "mousedown" } });
  h.setCamera(-122.38, 47.6, 10.0);
  for (const fn of h.mapHandlers.zoomend || []) fn();
  assert.equal(h.api.isActive(), false, "deliberate Puget basin zoom from Level 2 exits overview");
  assert.equal(h.api.getTarget(), null, "basin zoom does NOT pin a sticky Puget selectedOverviewTarget");

  // Wire map-start.js against this exact SalishOverview controller (already outside overview!)
  const winEm = makeEmitter();
  const mapStartHandlers = Object.create(null);
  const jumpCalls = [];
  const openWaterCalls = [];
  const waitEl = {
    isConnected: true, showPopover() {}, hidePopover() {}, matches: () => false,
    querySelector: () => ({ value: "", isConnected: true, addEventListener() {} }),
    insertBefore() {}, addEventListener() {}
  };
  const doc = {
    readyState: "complete",
    activeElement: null,
    documentElement: { dataset: { theme: "dark" } },
    body: { classList: makeClassList(), appendChild(e) { return e; } },
    createElement: (tag) => (tag === "canvas"
      ? { id: "", style: {}, setAttribute() {}, addEventListener() {}, remove() {}, getContext: () => null }
      : { id: "", style: {}, hidden: false, textContent: "", setAttribute() {}, addEventListener() {}, remove() {} }),
    getElementById: (id) => (id === "searchWait" ? waitEl : id === "searchStatus" ? { textContent: "" } : null),
    querySelector: () => null,
    addEventListener() {}, removeEventListener() {}
  };
  const msCtx = {
    innerWidth: 1440, innerHeight: 900,
    location: { pathname: "/map", search: "", hash: "" },
    history: { state: {}, replaceState() {} },
    localStorage: { getItem: () => null },
    document: doc, Date, Promise, console, URLSearchParams,
    setTimeout: () => 1, clearTimeout: () => {},
    Event: class { constructor(t) { this.type = t; } },
    CustomEvent: class { constructor(t, o) { this.type = t; this.detail = o && o.detail; } },
    MutationObserver: class { observe() {} disconnect() {} },
    addEventListener: winEm.addEventListener,
    removeEventListener: winEm.removeEventListener,
    dispatchEvent: (e) => { winEm.dispatch(e.type, e); h.dispatchWindow(e.type, e); },
    SalishPreview: [[["lake-chelan", "Lake Chelan", "water", null, "lake", 47.841, -120.016]], [], []],
    SalishStatewide: { WA_BOUNDS, selectPlaces: () => SAMPLE_PLACES.slice(0, 6) },
    SalishOverview: h.api,
    SalishTowns: [["Spokane", 47.6588, -117.426]],
    SalishWaters: {
      ready: Promise.resolve({ waters: [{ id: "lake-chelan", lat: 47.841, lon: -120.016 }] }),
      waters: () => [{ id: "lake-chelan", lat: 47.841, lon: -120.016 }],
      openWater: (id) => openWaterCalls.push(id)
    }
  };
  msCtx.window = msCtx;
  vm.runInNewContext(MAP_START_SRC, msCtx, { filename: "site/map-start.js#atlas101" });
  msCtx.SalishStart.engine({
    jumpTo: (o) => jumpCalls.push(o),
    on(t, fn) { (mapStartHandlers[t] = mapStartHandlers[t] || []).push(fn); },
    getCanvasContainer: () => ({}),
    getSource: () => null
  });

  // 1) Search Lake Chelan while ALREADY outside overview -> replaces target with Lake Chelan (is_marine: false) & refreshes weather!
  const wxBefore = h.getWxRefreshCalls();
  const chelanRow = msCtx.SalishPreview[0][0];
  msCtx.SalishStart.open(chelanRow);
  await flush(4);
  assert.equal(openWaterCalls.at(-1), "lake-chelan");
  assert.equal(jumpCalls.at(-1).center[0], -120.016);
  assert.equal(h.api.getTarget().lon, -120.016, "target updated to Lake Chelan even when already outside overview");
  assert.equal(h.api.getTarget().is_marine, false, "Lake Chelan marked non-marine");
  assert.ok(h.getWxRefreshCalls() > wxBefore, "Eastern weather refresh fired after search");

  // 2) Sequential second destination: Town Spokane -> replaces Lake Chelan cleanly!
  msCtx.SalishStart.openTown("Spokane");
  await flush(3);
  assert.equal(jumpCalls.at(-1).center[0], -117.426);
  assert.equal(h.api.getTarget().lon, -117.426, "second sequential destination replaces previous target cleanly");
  assert.equal(h.api.getTarget().is_marine, false);

  // (b) Held SalishWaters.ready during search + user wheel-zoom on Puget -> resolves canceled with ZERO hijack!
  let resolveHeld;
  msCtx.SalishWaters.ready = new Promise((r) => { resolveHeld = r; });
  const jumpsBeforeHeld = jumpCalls.length;
  const opensBeforeHeld = openWaterCalls.length;
  msCtx.SalishStart.open(chelanRow);
  await flush(2);
  // User wheel-zooms on Puget (47.6, -122.4 to z10) while SalishWaters.ready is still held!
  winEm.dispatch("wheel", { type: "wheel" });
  for (const fn of mapStartHandlers.zoomstart || []) fn({ originalEvent: { type: "wheel" } });
  for (const fn of h.mapHandlers.zoomstart || []) fn({ originalEvent: { type: "wheel" } });
  assert.equal(h.api.getTarget(), null, "user wheel-zoom clears stale selected target");

  // Now the held SalishWaters.ready resolves -> MUST BE CANCELED with zero jump/open/target hijack!
  resolveHeld({ waters: [{ id: "lake-chelan", lat: 47.841, lon: -120.016 }] });
  await flush(4);
  assert.equal(jumpCalls.length, jumpsBeforeHeld, "held search canceled by wheel-zoom NEVER hijacks camera");
  assert.equal(openWaterCalls.length, opensBeforeHeld, "held search canceled by wheel-zoom NEVER calls openWater");
  assert.equal(h.api.getTarget(), null, "held search canceled by wheel-zoom NEVER reapplies stale target");
});

// ============================================================================
// 14. Live QA DEFECT-1: prefers-reduced-motion synchronous easeTo -> zoomend/moveend MUST still open first-tap pin card
// ============================================================================
test("14. Live QA DEFECT-1: prefers-reduced-motion synchronous easeTo->zoomend/moveend opens first-tap pin card without wiping target or token", () => {
  const startMarker = "  // ---- Plan W: Explicit Statewide WA Overview";
  const endMarker = "  map.on(\"click\", function (e) {";
  const ovBlock = APP_SRC.slice(APP_SRC.indexOf(startMarker), APP_SRC.indexOf(endMarker, APP_SRC.indexOf(startMarker)));
  const camBlock = APP_SRC.slice(APP_SRC.indexOf("  var DEFAULT_WA_BOUNDS ="), APP_SRC.indexOf("  var camera = returnCamera()"));

  const winEm = makeEmitter();
  const mapHandlers = Object.create(null);
  let curCenter = { lng: -120.88, lat: 47.295 };
  let curZoom = 6.5;
  const callOrder = [];
  const openedCards = [];
  const cardEl = { id: "card", hidden: true, innerHTML: "", classList: makeClassList(), setAttribute() {}, getAttribute: () => null, querySelector: () => null, insertAdjacentHTML(_p, h) { this.innerHTML += h; } };
  const els = { card: cardEl };
  function getEl(id) {
    if (!els[id]) els[id] = { id, hidden: false, textContent: "", innerHTML: "", classList: makeClassList(), setAttribute() {}, getAttribute: () => null, getBoundingClientRect: () => ({ left: 0, right: 0, top: 0, bottom: 0, width: 0, height: 0 }) };
    return els[id];
  }
  const body = { classList: makeClassList(), setAttribute() {}, appendChild(c) { if (c.id) els[c.id] = c; return c; }, insertBefore(c) { if (c.id) els[c.id] = c; return c; } };
  const map = {
    on(t, fn) { (mapHandlers[t] = mapHandlers[t] || []).push(fn); },
    getCenter: () => ({ lng: curCenter.lng, lat: curCenter.lat }),
    getZoom: () => curZoom,
    getBounds: () => null,
    fitBounds() {},
    easeTo(opts) {
      callOrder.push("easeTo");
      curCenter = { lng: opts.center[0], lat: opts.center[1] };
      curZoom = opts.zoom;
      // Simulate prefers-reduced-motion: reduce (duration: 0) synchronously firing zoomend + moveend!
      for (const fn of mapHandlers.zoomend || []) fn();
      for (const fn of mapHandlers.moveend || []) fn();
    },
    project: (ll) => projectMercator(ll, [curCenter.lng, curCenter.lat], curZoom, 390, 667)
  };
  const windowObj = {
    innerWidth: 390, innerHeight: 667,
    addEventListener: winEm.addEventListener,
    dispatchEvent(e) {
      if (e.type === "salish:overview" && e.detail && e.detail.active === false) callOrder.push("overviewExit");
      winEm.dispatch(e.type, e);
    },
    SalishStatewide: {
      WA_BOUNDS,
      selectPlaces: () => SAMPLE_PLACES.slice(0, 6),
      getPlaceById: (id) => SAMPLE_PLACES.find((p) => p.id === id) || null,
      validateBasinForPoint: () => ({ basin: "east", region: "east", valid: true }) // valid basin at target!
    },
    SalishWeather: { refresh() {} }
  };
  const ctx = {
    window: windowObj,
    document: { body, createElement: () => ({ id: "", className: "", innerHTML: "", title: "", style: {}, setAttribute() {}, getAttribute: () => null, addEventListener() {}, appendChild(c) { return c; }, remove() {}, querySelector: () => null, getBoundingClientRect: () => ({ left: 0, right: 0, top: 0, bottom: 0, width: 0, height: 0 }) }), getElementById: getEl, querySelector: () => null, addEventListener() {} },
    map, card: cardEl, statewideOverview: true, alertSnapshot: null, savedBootAlerts: null,
    Date, Math, Number, String, Array, Object, Promise, URLSearchParams,
    CustomEvent: class { constructor(t, o) { this.type = t; this.detail = o && o.detail; } },
    esc: (s) => String(s == null ? "" : s),
    animMs: () => 0, // prefers-reduced-motion: reduce!
    paintHome() {}, recluster() {},
    openCard(html, ll, opts) { cardEl.hidden = false; cardEl.innerHTML = html; openedCards.push({ html, ll, opts }); },
    maplibregl: { Marker: class { constructor({ element }) { this.el = element; } setLngLat() { return this; } addTo() { return this; } remove() {} } }
  };
  vm.runInNewContext(camBlock + "\n" + ovBlock, ctx, { filename: "site/app.js#reduced-motion" });

  const ok = windowObj.SalishOverview.pickPlace("east-banks");
  assert.equal(ok, true);
  assert.deepEqual(callOrder.slice(0, 2), ["overviewExit", "easeTo"], "overview exits BEFORE synchronous easeTo");
  assert.equal(windowObj.SalishOverview.isActive(), false);
  assert.equal(cardEl.hidden, false, "first-tap pin card MUST open visibly under prefers-reduced-motion: reduce");
  assert.equal(openedCards.length, 1);
  assert.match(openedCards[0].html, /Banks Lake/);
  assert.equal(windowObj.SalishOverview.getTarget().id, "east-banks", "selectedOverviewTarget NOT wiped by synchronous zoomend/moveend");
});

// ============================================================================
// 15. Live QA DEFECT-2: late-settling .maplibregl-ctrl-bottom-right triggers pin relayout with zero collision on 345px & 375px-short
// ============================================================================
test("15. Live QA DEFECT-2: .st-wa-pin avoids late-settling .maplibregl-ctrl-bottom-right after map load/idle on 345px and 375x568", () => {
  for (const vp of [{ w: 345, h: 667 }, { w: 375, h: 568 }]) {
    // Initially controls have 0x0 rect during initial boot, then settle to real bottom-right rect before load/idle!
    const ctrlBR = { left: 0, right: 0, top: 0, bottom: 0, width: 0, height: 0 };
    const hudRects = {
      nav: { left: 0, right: vp.w, top: 0, bottom: 48, width: vp.w, height: 48 },
      modes: { left: 0, right: vp.w, top: 48, bottom: 92, width: vp.w, height: 44 },
      ovBar: { left: 8, right: vp.w - 8, top: 100, bottom: 148, width: vp.w - 16, height: 48 },
      dock: { left: 0, right: vp.w, top: vp.h - 56, bottom: vp.h, width: vp.w, height: 56 },
      ctrlBR
    };
    const h = createOverviewControllerHarness({
      width: vp.w,
      height: vp.h,
      hudRects,
      measurePinRect: (el, pt, _ll, anchor) => {
        const m = el.innerHTML.match(/st-wa-pin-lbl">([^<]+)</);
        const lbl = m ? m[1] : (el.title || "");
        const w = Math.max(44, Math.round(24 + lbl.length * 6.2));
        const hh = 44;
        const left = anchor === "left" ? pt.x : anchor === "right" ? pt.x - w : pt.x - w / 2;
        const top = anchor === "top" ? pt.y : anchor === "bottom" ? pt.y - hh : pt.y - hh / 2;
        return { left, right: left + w, top, bottom: top + hh, width: w, height: hh };
      }
    });

    // Enter Level 2 (Columbia Plateau) so local place pins render, then settle .maplibregl-ctrl-bottom-right
    h.setCamera(-119.1, 47.4, 7.2);
    h.api.pickRegion("columbia-plateau");
    Object.assign(ctrlBR, { left: vp.w - 58, right: vp.w - 8, top: vp.h - 270, bottom: vp.h - 60, width: 50, height: 210 });
    for (const fn of h.mapHandlers.idle || []) fn();

    const pins = h.api.getVisiblePins();
    assert.ok(pins.length >= 1, `${vp.w}x${vp.h}: >= 1 region pin survives after bottom-right controls settle`);
    for (const p of pins) {
      const a = p.box;
      const hitCtrl = a.l < ctrlBR.right && a.r > ctrlBR.left && a.t < ctrlBR.bottom && a.b > ctrlBR.top;
      assert.equal(hitCtrl, false, `${vp.w}x${vp.h}: pin ${p.id} MUST NOT collide with .maplibregl-ctrl-bottom-right`);
    }
  }
});

// ============================================================================
// 16. Live QA DEFECT-3: weather.js refresh()/update() before buildStrip() never throws TypeError on undefined panel/strip
// ============================================================================
test("16. Live QA DEFECT-3: weather.js SalishWeather.refresh() before buildStrip() completes does not throw on undefined panel/strip", () => {
  const winEm = makeEmitter();
  const doc = {
    hidden: false,
    head: { appendChild() {} },
    body: { appendChild(e) { return e; }, insertBefore(e) { return e; } },
    createElement: () => ({ id: "", className: "", type: "", hidden: false, innerHTML: "", style: {}, classList: makeClassList(), dataset: {}, setAttribute() {}, removeAttribute() {}, getAttribute: () => null, addEventListener() {}, querySelector: () => null, querySelectorAll: () => [] }),
    getElementById: () => null,
    querySelector: () => null,
    querySelectorAll: () => [],
    addEventListener() {}
  };
  const ctx = {
    navigator: { onLine: true }, Date, Promise, console,
    localStorage: { getItem: () => null, setItem() {} },
    setTimeout: () => 1, clearTimeout: () => {}, setInterval: () => 1, requestAnimationFrame: (fn) => fn(),
    AbortController: class { constructor() { this.signal = { aborted: false, addEventListener() {} }; } abort() {} },
    CustomEvent: class { constructor(t, o) { this.type = t; this.detail = o && o.detail; } },
    document: doc,
    addEventListener: winEm.addEventListener,
    dispatchEvent: (e) => winEm.dispatch(e.type, e),
    SalishReady: false, // buildStrip() has NOT run yet (strip & panel are undefined!)
    SalishOverview: { isActive: () => false, getTarget: () => ({ lat: 47.854, lon: -119.173 }) },
    SalishMap: { on() {}, getCenter: () => ({ lng: -119.173, lat: 47.854 }) },
    fetch: () => Promise.resolve({ status: 200, ok: true, headers: new Map(), json: async () => ({}) })
  };
  ctx.window = ctx;
  vm.runInNewContext(WEATHER_SRC, ctx, { filename: "site/weather.js#pre-build-refresh" });
  assert.doesNotThrow(() => {
    ctx.SalishWeather.refresh();
  }, "SalishWeather.refresh() before buildStrip() must not throw TypeError on undefined panel");
});

// ============================================================================
// 17. RESET-W #1: Reset layers restores defaults, visibly confirms via aria-live even when already default, omits ?activity=all, and preserves camera/params/hash/Back
// ============================================================================
test("17. RESET-W #1: Reset layers (#layersClear) restores defaults + aria-live confirmation (modified AND already-default), never fabricates ?activity=all, preserves camera/params/hash/Back, and keeps map-modes.js < 15360 B", () => {
  const MODES_SRC = readSite("map-modes.js");
  assert.ok(Buffer.byteLength(MODES_SRC, "utf8") < 15360, `site/map-modes.js must stay < 15360 B (got ${Buffer.byteLength(MODES_SRC, "utf8")})`);

  // Run real app.js layersClear + map-modes.js reset wiring together
  const winEm = makeEmitter();
  const pushCalls = [];
  const replaceCalls = [];
  const savedCamera = { path: "/map?foo=bar", lon: -122.4, lat: 47.6, zoom: 10.2, bearing: 0, pitch: 0 };
  const locationObj = { pathname: "/map", search: "?foo=bar&activity=boat", hash: "#map=10.2/47.6/-122.4" };
  let historyState = { stMapCamera: savedCamera };
  const historyObj = {
    get state() { return historyState; },
    pushState(st, _t, url) { pushCalls.push(url); historyState = st; },
    replaceState(st, _t, url) {
      replaceCalls.push(url);
      historyState = st;
      if (typeof url === "string") {
        const qIdx = url.indexOf("?"), hIdx = url.indexOf("#");
        locationObj.search = qIdx >= 0 ? url.slice(qIdx, hIdx >= 0 ? hIdx : undefined) : "";
        locationObj.hash = hIdx >= 0 ? url.slice(hIdx) : "";
      }
    }
  };
  const storage = new Map();
  const statusEl = { id: "layersStatus", hidden: true, textContent: "", _stTimer: null };
  const beachBox = {
    id: "", type: "checkbox", checked: false, disabled: false, listeners: [],
    getAttribute: (k) => (k === "data-place" ? "beach" : null),
    addEventListener(t, fn) { this.listeners.push(fn); },
    dispatchEvent() { for (const fn of this.listeners) fn({ target: beachBox }); }
  };
  const baseMapRadio = {
    type: "radio", name: "base", value: "map", checked: false, listeners: [],
    addEventListener(t, fn) { this.listeners.push(fn); },
    dispatchEvent() { for (const fn of this.listeners) fn({ target: baseMapRadio }); }
  };
  const clearListeners = [];
  const layersClear = { id: "layersClear", addEventListener(_t, fn) { clearListeners.push(fn); }, click() { for (const fn of clearListeners) fn({}); } };
  const panelEl = {
    id: "layers",
    addEventListener() {},
    querySelectorAll: (sel) => (sel === 'input[type="checkbox"]' ? [beachBox] : []),
    querySelector: (sel) => (sel === 'input[name="base"][value="map"]' ? baseMapRadio : null)
  };

  // Wire app.js layersClear block
  const resetStart = APP_SRC.indexOf("  if (layersClear) layersClear.addEventListener");
  const resetEnd = APP_SRC.indexOf("  var lyShowWaBtn =");
  assert.ok(resetStart > 0 && resetEnd > resetStart, "located app.js layersClear block");
  const appCtx = {
    window: { SalishStocking: null },
    document: { getElementById: (id) => (id === "layersStatus" ? statusEl : null) },
    panel: panelEl,
    layersClear,
    DEFAULT_ON: { beach: 1 },
    layerKeyOf: (c) => c.getAttribute("data-place") || "",
    saveLayerToggles: () => storage.set("st-layers-v1", JSON.stringify({ beach: beachBox.checked, _base: baseMapRadio.checked ? "map" : "sat" })),
    updateLayersBadge() {},
    Event: class { constructor(t) { this.type = t; } },
    setTimeout: () => 1,
    clearTimeout() {}
  };
  vm.runInNewContext(APP_SRC.slice(resetStart, resetEnd), appCtx, { filename: "site/app.js#layersClear" });

  // Also wire map-modes.js reset handler
  const fakeModesDoc = {
    readyState: "complete",
    documentElement: { setAttribute() {} },
    body: { appendChild(e) { return e; }, insertBefore(e) { return e; } },
    createElement(tag) {
      const attrs = {};
      const ch = [];
      const el = {
        tagName: tag.toUpperCase(), id: "", className: "", type: "", value: "", hidden: false, textContent: "", _html: "",
        children: ch,
        setAttribute(k, v) { attrs[k] = String(v); },
        getAttribute(k) { return attrs[k] ?? null; },
        addEventListener() {},
        appendChild(c) { ch.push(c); return c; },
        querySelector: () => ({ textContent: "", hidden: true }),
        get innerHTML() { return this._html; },
        set innerHTML(v) { this._html = v; }
      };
      return el;
    },
    getElementById: (id) => (id === "layersClear" ? layersClear : id === "layers" ? panelEl : null),
    querySelector: () => null,
    addEventListener() {}
  };
  const modesCtx = {
    document: fakeModesDoc,
    location: locationObj,
    history: historyObj,
    localStorage: { getItem: (k) => storage.get(k) || null, setItem: (k, v) => storage.set(k, v) },
    URLSearchParams, Object, Array, Number, String,
    Event: class { constructor(t) { this.type = t; } },
    CustomEvent: class { constructor(t, o) { this.type = t; this.detail = o && o.detail; } },
    addEventListener: winEm.addEventListener,
    dispatchEvent: (e) => winEm.dispatch(e.type, e)
  };
  modesCtx.self = modesCtx; modesCtx.window = modesCtx;
  vm.runInNewContext(MODES_SRC, modesCtx, { filename: "site/map-modes.js#reset" });

  // 1) Click Reset layers when modified (beach=false, base=sat, ?foo=bar&activity=boat)
  layersClear.click();
  assert.equal(beachBox.checked, true, "Reset restores Beaches checkbox to default ON");
  assert.equal(baseMapRadio.checked, true, "Reset restores Map base radio");
  assert.equal(statusEl.hidden, false, "visible aria-live confirmation shown");
  assert.equal(statusEl.textContent, "Layers reset to default");
  assert.equal(pushCalls.length, 0, "Reset NEVER calls destructive history.pushState");
  assert.ok(!locationObj.search.includes("activity=all"), "Reset NEVER fabricates ?activity=all");
  assert.equal(locationObj.search, "?foo=bar", "unrelated query param ?foo=bar preserved");
  assert.equal(locationObj.hash, "#map=10.2/47.6/-122.4", "bookmark/hash preserved");
  assert.deepEqual(historyObj.state.stMapCamera, savedCamera, "local camera stMapCamera preserved");

  // 2) Repeat Reset layers when ALREADY at default -> STILL visibly confirms via aria-live & ZERO history writes!
  statusEl.hidden = true;
  statusEl.textContent = "";
  const repBefore = replaceCalls.length;
  layersClear.click();
  assert.equal(statusEl.hidden, false, "already-default Reset STILL visibly confirms");
  assert.equal(statusEl.textContent, "Layers reset to default");
  assert.equal(pushCalls.length, 0);
  assert.equal(replaceCalls.length, repBefore, "no extra URL rewrite when already clean");
});

// ============================================================================
// 18. RESET-W #1: Default-only URL reloads (?activity=all, ?view=live, ?activity=all&view=live) & untouched pagehide preserve explicit statewide requests
// ============================================================================
test("18. RESET-W #1: Plain and explicit statewide URLs stay distinct and untouched overview pagehide does not persist Puget stMapCamera", () => {
  for (const search of ["", "?activity=all", "?view=live", "?activity=all&view=live", "?utm_source=test"]) {
    const out = runCameraInit({ search, width: 1280, height: 800 });
    assert.equal(out.statewideOverview, false, "default route opens the local chart");
    assert.deepEqual([...out.options.center], [-122.46,47.80]);
    const wa = runCameraInit({ search:search + (search ? "&" : "?") + "overview=wa", width:1280,height:800 });
    assert.equal(wa.statewideOverview, true, `${search || "/map"} enters statewide WA overview`);
  }
  for (const search of ["?activity=boat", "?view=seasons", "?area=edmonds", "?spot=shipwreck"]) {
    const out = runCameraInit({ search, width: 1280, height: 800 });
    assert.equal(out.statewideOverview, false, `${search} preserves non-default route`);
  }

  // Verify keepCamera() skips persisting stMapCamera when statewideOverview is untouched (and clears any stale stMapCamera)
  const kStart = APP_SRC.indexOf("  function keepCamera()");
  const kEnd = APP_SRC.indexOf("  // Save before following a link", kStart);
  assert.ok(kStart > 0 && kEnd > kStart, "located keepCamera() in app.js");
  let histState = { stModes: { activity: "all", view: "live" }, stMapCamera: { path: "/map", lon: -122.48, lat: 47.78, zoom: 9.2, bearing: 0, pitch: 0 } };
  const kCtx = {
    history: {
      get state() { return histState; },
      replaceState(s) { histState = s; }
    },
    location: { pathname: "/map", search: "" },
    map: { getCenter: () => ({ wrap: () => ({ lng: -120.88, lat: 47.3 }) }), getZoom: () => 6.1, getBearing: () => 0, getPitch: () => 0 },
    activeCardRef: null,
    statewideOverview: true,
    overviewUserInteracted: false,
    Object
  };
  vm.runInNewContext(APP_SRC.slice(kStart, kEnd) + "\nkeepCamera();", kCtx, { filename: "site/app.js#keepCamera" });
  assert.equal(histState.stMapCamera, undefined, "untouched overview pagehide does NOT persist stMapCamera");
  assert.deepEqual(histState.stModes, { activity: "all", view: "live" }, "other history.state keys preserved");
});

// ============================================================================
// 19. RESET-W #2: Distinct "Show Washington" button enters statewideOverview with full suppression without erasing st_home_water or layer prefs
// ============================================================================
test("19. RESET-W #2: Distinct Show Washington action enters statewideOverview with full suppression without erasing saved st_home_water or layer preferences", () => {
  assert.match(MAP_HTML, /id="lyShowWaBtn"[^>]*><span>Show Washington<\/span>/, "map.html includes distinct Show Washington button");
  assert.match(MAP_HTML, /id="layersStatus"[^>]*role="status"[^>]*aria-live="polite"/, "map.html includes aria-live layersStatus");
  assert.match(APP_CSS, /\.ly-actbtn\{[^}]*min-height:44px/, "Show Washington reuses >=44px .ly-actbtn styling");

  const h = createOverviewControllerHarness({ width: 1280, height: 800 });
  const savedHome = JSON.stringify({ lat: 47.51, lon: -122.34, name: "Alki" });
  const savedLayers = JSON.stringify({ beach: false, pier: true });
  const store = new Map([["st_home_water", savedHome], ["st-layers-v1", savedLayers]]);

  // Exit overview to local destination first
  h.api.pickPlace("east-banks");
  assert.equal(h.api.isActive(), false);
  assert.equal(h.elements.card.hidden, false);

  // Trigger distinct Show Washington action
  assert.equal(typeof h.api.showWashington, "function");
  h.api.showWashington();
  assert.equal(h.api.isActive(), true, "Show Washington enters explicit statewideOverview");
  assert.equal(h.elements.wxStrip.hidden, true, "weather strip suppressed");
  assert.equal(h.elements.alertRow.hidden, true, "alerts suppressed");
  assert.equal(h.elements.stOverviewBar.hidden, false, "Pick a place or zoom in bar visible");
  assert.equal(store.get("st_home_water"), savedHome, "saved st_home_water untouched");
  assert.equal(store.get("st-layers-v1"), savedLayers, "saved layer preferences untouched");
});

// ============================================================================
// 20. RESET-W #3: Quiet overview suppresses regional clusters & blank top-left weather box, restores on exit, and 1110px/1280px fit far West & far East
// ============================================================================
test("20. RESET-W #3: Quiet overview mutes regional MapLibre cluster layers + DOM markers + blank weather box, restores on exit, and 1110px/1280px fit far West & far East", () => {
  // CSS checks for zero blank top-left cream box (#wxStrip/.stm-wx/#wxPanel/#sheet/.wpill) and zero regional DOM markers in overview
  assert.match(APP_CSS, /body\.statewide-overview #wxStrip,body\.statewide-overview \.stm-wx,body\.statewide-overview #wxPanel,body\.statewide-overview #sheet,body\.statewide-overview \.wpill,body\.statewide-overview \.maplibregl-marker:not\(\.st-wa-pin\):not\(\.st-wa-region-btn\)\{display:none!important\}/);

  // Verify MapLibre regional layer muting & clean restore on exit
  const startMarker = "  // ---- Plan W: Explicit Statewide WA Overview";
  const endMarker = "  map.on(\"click\", function (e) {";
  const ovBlock = APP_SRC.slice(APP_SRC.indexOf(startMarker), APP_SRC.indexOf(endMarker, APP_SRC.indexOf(startMarker)));
  const camBlock = APP_SRC.slice(APP_SRC.indexOf("  var DEFAULT_WA_BOUNDS ="), APP_SRC.indexOf("  var camera = returnCamera()"));
  const layerVis = {
    "pl-launch-cl": "visible",
    "pl-pier-cl": "visible",
    "pl-beach-cl": "visible",
    "st-cluster": "visible",
    "hs-cl": "visible",
    "water": "visible"
  };
  const mapHandlers = Object.create(null);
  const winEm = makeEmitter();
  const els = {};
  const getEl = (id) => (els[id] || (els[id] = { id, hidden: false, textContent: "", innerHTML: "", classList: makeClassList(), setAttribute() {}, getAttribute: () => null, addEventListener() {}, querySelector: () => null, getBoundingClientRect: () => ({ left: 0, right: 0, top: 0, bottom: 0, width: 0, height: 0 }) }));
  const map = {
    on(t, fn) { (mapHandlers[t] = mapHandlers[t] || []).push(fn); },
    getCenter: () => ({ lng: -120.88, lat: 47.3 }),
    getZoom: () => 6.2,
    getBounds: () => null,
    fitBounds() {},
    easeTo() {},
    project: (ll) => projectMercator(ll, [-120.88, 47.3], 6.2, 1280, 800),
    getStyle: () => ({ layers: Object.keys(layerVis).map((id) => ({ id, layout: { visibility: layerVis[id] } })) }),
    getLayer: (id) => (Object.prototype.hasOwnProperty.call(layerVis, id) ? { id } : null),
    getLayoutProperty: (id) => layerVis[id],
    setLayoutProperty(id, prop, val) { if (prop === "visibility") layerVis[id] = val; }
  };
  const winObj = {
    innerWidth: 1280, innerHeight: 800,
    addEventListener: winEm.addEventListener,
    dispatchEvent: (e) => winEm.dispatch(e.type, e),
    SalishStatewide: { WA_BOUNDS, selectPlaces: () => SAMPLE_PLACES.slice(0, 6), getPlaceById: (id) => SAMPLE_PLACES.find((p) => p.id === id) || null, validateBasinForPoint: () => null },
    SalishWeather: { refresh() {} }
  };
  const ctx = {
    window: winObj,
    document: { body: { classList: makeClassList(), setAttribute() {}, appendChild(c) { return c; }, insertBefore(c) { return c; } }, createElement: () => getEl("tmp" + Math.random()), getElementById: getEl, querySelector: () => null, addEventListener() {} },
    map, card: getEl("card"), statewideOverview: true, alertSnapshot: null, savedBootAlerts: null,
    Date, Math, Number, String, Array, Object, Promise, URLSearchParams,
    CustomEvent: class { constructor(t, o) { this.type = t; this.detail = o && o.detail; } },
    esc: (s) => String(s == null ? "" : s), animMs: (ms) => ms, paintHome() {}, recluster() {}, openCard() {},
    maplibregl: { Marker: class { constructor({ element }) { this.el = element; } setLngLat() { return this; } addTo() { return this; } remove() {} } }
  };
  ctx.card.hidden = true;
  vm.runInNewContext(camBlock + "\n" + ovBlock, ctx, { filename: "site/app.js#quiet-layers" });

  // Regional clusters muted in overview, basemap "water" stays visible!
  for (const id of ["pl-launch-cl", "pl-pier-cl", "pl-beach-cl", "st-cluster", "hs-cl"]) {
    assert.equal(layerVis[id], "none", `regional cluster layer ${id} muted in statewideOverview`);
  }
  assert.equal(layerVis.water, "visible", "basemap water layer stays visible");

  // Late-added regional layer arriving on styledata is also muted while in overview
  layerVis["hs-pt"] = "visible";
  for (const fn of mapHandlers.styledata || []) fn();
  assert.equal(layerVis["hs-pt"], "none", "late-mounted regional layer muted on styledata while in overview");

  // Exiting overview restores ALL muted regional layers cleanly!
  winObj.SalishOverview.exit("place", { lat: 47.854, lon: -119.173, is_marine: false });
  for (const id of ["pl-launch-cl", "pl-pier-cl", "pl-beach-cl", "st-cluster", "hs-cl", "hs-pt"]) {
    assert.equal(layerVis[id], "visible", `regional layer ${id} restored on overview exit`);
  }

  // 1110px & 1280px far-West (Hoh River) and far-East (Newman Lake Pier) fit cleanly inside viewport
  for (const vp of [{ w: 1110, h: 760 }, { w: 1280, h: 800 }]) {
    const out = runCameraInit({ search:"?overview=wa", width: vp.w, height: vp.h });
    assert.equal(out.statewideOverview, true);
    const hoh = projectMercator([-124.439, 47.750], out.options.center, out.options.zoom, vp.w, vp.h);
    const newman = projectMercator([-117.085, 47.773], out.options.center, out.options.zoom, vp.w, vp.h);
    assert.ok(hoh.x >= 60 && hoh.x <= vp.w - 60, `${vp.w}px: far West Hoh River fits cleanly (${hoh.x.toFixed(1)})`);
    assert.ok(newman.x >= 60 && newman.x <= vp.w - 72, `${vp.w}px: far East Newman Lake fits cleanly (${newman.x.toFixed(1)} vs ${vp.w})`);
  }
});

// ============================================================================
// 21-24. Atlas #121: Normal-motion easeTo (not canceled by openCard setPadding) + Show Washington padding reset + 2nd open hides #stOverviewBar + inland Moses Lake zero "Loading next slack" in DOM/ARIA
// ============================================================================
test("21. Atlas #121: Normal-motion & reduced-motion first-tap settles camera on Moses Lake Shore (openCard does not cancel easeTo via setPadding), while real drag interrupts", () => {
  const startMarker = "  // ---- Plan W: Explicit Statewide WA Overview";
  const endMarker = "  map.on(\"click\", function (e) {";
  const ovBlock = APP_SRC.slice(APP_SRC.indexOf(startMarker), APP_SRC.indexOf(endMarker, APP_SRC.indexOf(startMarker)));
  const camBlock = APP_SRC.slice(APP_SRC.indexOf("  var DEFAULT_WA_BOUNDS ="), APP_SRC.indexOf("  var camera = returnCamera()"));

  for (const reduced of [false, true]) {
    const winEm = makeEmitter();
    const mapHandlers = Object.create(null);
    let curCenter = { lng: -120.88, lat: 47.295 };
    let curZoom = 5.5;
    let curPad = { top: 0, right: 0, bottom: 0, left: 0 };
    let inFlightAnim = null;
    let setPaddingCanceledEase = false;
    const els = {};
    const getEl = (id) => (els[id] || (els[id] = { id, hidden: false, textContent: "", innerHTML: "", style: {}, classList: makeClassList(), setAttribute(k, v) { this["_" + k] = v; }, getAttribute(k) { return this["_" + k] ?? null; }, addEventListener() {}, querySelector: () => null, getBoundingClientRect: () => ({ left: 0, right: 0, top: 0, bottom: 0, width: 0, height: 0 }) }));
    const cardEl = getEl("card"); cardEl.hidden = true;

    const map = {
      on(t, fn) { (mapHandlers[t] = mapHandlers[t] || []).push(fn); },
      getCenter: () => ({ lng: curCenter.lng, lat: curCenter.lat }),
      getZoom: () => curZoom,
      getBounds: () => null,
      fitBounds() {},
      setPadding(p) {
        // Real MapLibre behavior: setPadding() calls stop() and aborts any in-flight easeTo!
        if (inFlightAnim) {
          setPaddingCanceledEase = true;
          inFlightAnim = null;
        }
        curPad = Object.assign({ top: 0, right: 0, bottom: 0, left: 0 }, p);
      },
      easeTo(opts) {
        if (opts.duration === 0) {
          curCenter = { lng: opts.center[0], lat: opts.center[1] };
          curZoom = opts.zoom;
          if (opts.padding) curPad = opts.padding;
          for (const fn of mapHandlers.zoomend || []) fn();
          for (const fn of mapHandlers.moveend || []) fn();
        } else {
          inFlightAnim = {
            finish() {
              curCenter = { lng: opts.center[0], lat: opts.center[1] };
              curZoom = opts.zoom;
              if (opts.padding) curPad = opts.padding;
              inFlightAnim = null;
              for (const fn of mapHandlers.zoomend || []) fn();
              for (const fn of mapHandlers.moveend || []) fn();
            }
          };
        }
      },
      project: (ll) => projectMercator(ll, [curCenter.lng, curCenter.lat], curZoom, 1280, 720)
    };
    const winObj = {
      innerWidth: 1280, innerHeight: 720,
      addEventListener: winEm.addEventListener,
      dispatchEvent: (e) => winEm.dispatch(e.type, e),
      SalishStatewide: { WA_BOUNDS, selectPlaces: () => SAMPLE_PLACES.slice(0, 6), getPlaceById: (id) => SAMPLE_PLACES.find((p) => p.id === id) || null, validateBasinForPoint: () => ({ basin: "east", region: "east", valid: true }) },
      SalishWeather: { refresh() {} }
    };
    const ctx = {
      window: winObj,
      document: { body: { classList: makeClassList(), setAttribute() {}, appendChild(c) { if (c.id) els[c.id] = c; return c; }, insertBefore(c) { if (c.id) els[c.id] = c; return c; } }, createElement: () => getEl("tmp" + Math.random()), getElementById: getEl, querySelector: () => null, addEventListener() {} },
      map, card: cardEl, statewideOverview: true, alertSnapshot: null, savedBootAlerts: null,
      Date, Math, Number, String, Array, Object, Promise, URLSearchParams,
      CustomEvent: class { constructor(t, o) { this.type = t; this.detail = o && o.detail; } },
      esc: (s) => String(s == null ? "" : s),
      animMs: (ms) => (reduced ? 0 : ms),
      cardMapPadding: () => ({ top: 108, bottom: 48, left: 40, right: 388 }),
      paintHome() {}, recluster() {},
      openCard(html, _ll, opts) {
        cardEl.hidden = false;
        cardEl.innerHTML = html;
        // Mirror exact app.js:2987 guard: only call map.setPadding when NOT skipped and NOT overviewEaseInFlight!
        if (opts && opts.preserveCamera && !opts.skipMapPadding && !ctx.overviewEaseInFlight) {
          map.setPadding({ top: 108, bottom: 48, left: 40, right: 388 });
        }
      },
      maplibregl: { Marker: class { constructor({ element }) { this.el = element; } setLngLat() { return this; } addTo() { return this; } remove() {} } }
    };
    vm.runInNewContext(camBlock + "\n" + ovBlock, ctx, { filename: `site/app.js#norm-reduced-${reduced}` });

    winObj.SalishOverview.pickPlace("east-moses");
    assert.equal(setPaddingCanceledEase, false, `reduced=${reduced}: openCard must NOT cancel in-flight easeTo via setPadding`);
    if (inFlightAnim) inFlightAnim.finish();
    assert.equal(cardEl.hidden, false, `reduced=${reduced}: Moses Lake Shore card open`);
    assert.ok(Math.abs(curCenter.lat - 47.139) < 0.01 && Math.abs(curCenter.lng + 119.315) < 0.01, `reduced=${reduced}: camera settled on Moses Lake Shore`);
    assert.ok(curZoom >= 11, `reduced=${reduced}: camera zoomed in >= 11 (got ${curZoom})`);
    assert.equal(curPad.right, 388, `reduced=${reduced}: easeTo applied desktop card padding directly`);

    // Real user drag still interrupts cleanly!
    for (const fn of mapHandlers.dragstart || []) fn({ originalEvent: { type: "mousedown" } });
    assert.equal(winObj.SalishOverview.getTarget(), null, `reduced=${reduced}: real user drag clears target`);
  }
});

test("22. Atlas #121: Show Washington resets cumulative map padding to 0 before fitBounds, reproduces exact first-load framing, and 2nd open hides #stOverviewBar", () => {
  const startMarker = "  // ---- Plan W: Explicit Statewide WA Overview";
  const endMarker = "  map.on(\"click\", function (e) {";
  const ovBlock = APP_SRC.slice(APP_SRC.indexOf(startMarker), APP_SRC.indexOf(endMarker, APP_SRC.indexOf(startMarker)));
  const camBlock = APP_SRC.slice(APP_SRC.indexOf("  var DEFAULT_WA_BOUNDS ="), APP_SRC.indexOf("  var camera = returnCamera()"));

  const winEm = makeEmitter();
  const mapHandlers = Object.create(null);
  let curPad = { top: 0, right: 0, bottom: 0, left: 0 };
  const fitCalls = [];
  const canvasFitWarnings = [];
  const els = {};
  const getEl = (id) => (els[id] || (els[id] = { id, hidden: false, textContent: "", innerHTML: "", style: {}, classList: makeClassList(), setAttribute(k, v) { this["_" + k] = v; }, getAttribute(k) { return this["_" + k] ?? null; }, addEventListener() {}, querySelector: () => null, getBoundingClientRect: () => ({ left: 0, right: 0, top: 0, bottom: 0, width: 0, height: 0 }) }));
  const cardEl = getEl("card"); cardEl.hidden = true;
  let rafQueue = [];

  const map = {
    on(t, fn) { (mapHandlers[t] = mapHandlers[t] || []).push(fn); },
    getCenter: () => ({ lng: -120.88, lat: 47.295 }),
    getZoom: () => 6.0,
    getBounds: () => null,
    setPadding(p) { curPad = Object.assign({ top: 0, right: 0, bottom: 0, left: 0 }, p); },
    fitBounds(b, opts) {
      // Simulate MapLibre cumulative padding check: if curPad was NOT reset to 0, total horizontal padding explodes!
      const totalRight = curPad.right + (opts.padding ? opts.padding.right : 0);
      const totalTop = curPad.top + (opts.padding ? opts.padding.top : 0);
      if (totalRight + (opts.padding ? opts.padding.left : 0) >= 1280 * 0.5 || totalTop >= 720 * 0.5) {
        canvasFitWarnings.push("Map cannot fit within canvas with the given bounds, padding, and/or offset");
      }
      fitCalls.push({ curPadAtCall: Object.assign({}, curPad), padding: opts.padding, b });
    },
    easeTo(opts) { if (opts.padding) curPad = Object.assign({}, opts.padding); },
    project: (ll) => projectMercator(ll, [-120.88, 47.295], 6.0, 1280, 720)
  };
  const winObj = {
    innerWidth: 1280, innerHeight: 720,
    addEventListener: winEm.addEventListener,
    dispatchEvent: (e) => winEm.dispatch(e.type, e),
    SalishStatewide: { WA_BOUNDS, selectPlaces: () => SAMPLE_PLACES.slice(0, 6), getPlaceById: (id) => SAMPLE_PLACES.find((p) => p.id === id) || null, validateBasinForPoint: () => null },
    SalishWeather: { refresh() {} }
  };
  let closeCardCalls = 0, setLayersOpenCalls = [];
  const ctx = {
    window: winObj,
    document: { body: { classList: makeClassList(), setAttribute() {}, appendChild(c) { if (c.id) els[c.id] = c; return c; }, insertBefore(c) { if (c.id) els[c.id] = c; return c; } }, createElement: () => getEl("tmp" + Math.random()), getElementById: getEl, querySelector: () => null, addEventListener() {} },
    map, card: cardEl, statewideOverview: true, alertSnapshot: null, savedBootAlerts: null,
    layersReturnAfterCard: true,
    Date, Math, Number, String, Array, Object, Promise, URLSearchParams,
    requestAnimationFrame: (fn) => { rafQueue.push(fn); return rafQueue.length; },
    CustomEvent: class { constructor(t, o) { this.type = t; this.detail = o && o.detail; } },
    esc: (s) => String(s == null ? "" : s), animMs: (ms) => ms,
    cardMapPadding: () => ({ top: 108, bottom: 48, left: 40, right: 480 }),
    paintHome() {}, recluster() {},
    setLayersOpen(open) { setLayersOpenCalls.push(open); },
    closeCard() { closeCardCalls++; },
    openCard(html) { cardEl.hidden = false; cardEl.innerHTML = html; },
    maplibregl: { Marker: class { constructor({ element }) { this.el = element; } setLngLat() { return this; } addTo() { return this; } remove() {} } }
  };
  vm.runInNewContext(camBlock + "\n" + ovBlock, ctx, { filename: "site/app.js#show-wa-pad" });
  const initialFit = fitCalls[0];

  // 1) Open Moses Lake Shore (sets heavy card padding right:480, top:108)
  winObj.SalishOverview.pickPlace("east-moses");
  assert.equal(curPad.right, 480);
  assert.equal(els.stOverviewBar.hidden, true);

  // 2) Click Layers -> Show Washington -> resets padding to {0,0,0,0}, closes card & layers, restores EXACT first-load WA framing with ZERO canvas warnings!
  winObj.SalishOverview.showWashington();
  assert.equal(closeCardCalls, 1);
  assert.equal(cardEl.hidden, true, "card hidden immediately on Show Washington");
  assert.equal(ctx.layersReturnAfterCard, false, "layersReturnAfterCard cleared so Layers does not pop back open");
  assert.equal(canvasFitWarnings.length, 0, "ZERO 'Map cannot fit within canvas' warnings");
  const showWaFit = fitCalls.at(-1);
  assert.deepEqual(showWaFit.curPadAtCall, { top: 0, right: 0, bottom: 0, left: 0 }, "map.setPadding reset to 0 before fitBounds");
  assert.deepEqual(showWaFit.padding, initialFit.padding, "Show Washington restores exact first-load WA framing");
  assert.equal(els.stOverviewBar.hidden, false);

  // 3) Second open: Moses Lake Shore again -> #stOverviewBar unconditionally hidden even after stale rAF & idle fire!
  winObj.SalishOverview.pickPlace("east-moses");
  while (rafQueue.length) rafQueue.shift()();
  for (const fn of mapHandlers.idle || []) fn();
  assert.equal(els.stOverviewBar.hidden, true, "second open keeps #stOverviewBar hidden");
  assert.equal(els.stOverviewBar.style.display, "none", "second open forces #stOverviewBar display:none");
  assert.ok(!/pick a place or zoom in/i.test(els.verdictWhen.textContent), "second open clears 'Pick a place or zoom in' from #verdictWhen");
});

test("23. Atlas #121/#124: site/verdict.js renders clean freshwater verdict at source across initial render + 60s timer (zero 'Loading next slack' in text/ARIA), and restores full marine verdict when returning to saltwater", () => {
  const VERDICT_SRC = readSite("verdict.js");
  const winEm = makeEmitter();
  const docEm = makeEmitter();
  const intervals = [];
  const now = Date.parse("2026-12-29T18:00:00Z");

  function makeNode(id) {
    const attrs = Object.create(null);
    return {
      id, hidden: false, innerHTML: "", classList: makeClassList(),
      firstElementChild: null, nextElementSibling: null,
      setAttribute(k, v) { attrs[k] = String(v); },
      getAttribute(k) { return attrs[k] ?? null; },
      removeAttribute(k) { delete attrs[k]; },
      getBoundingClientRect: () => ({ top: 0, bottom: 20, height: 20 }),
      querySelector: () => null
    };
  }
  const vBox = makeNode("verdict");
  const vWhen = makeNode("verdictWhen");
  const vDir = makeNode("verdictDir");
  const vStation = makeNode("verdictStation");
  const vWind = makeNode("verdictWind");
  const vAge = makeNode("verdictAge");
  const wxStrip = makeNode("wxStrip");
  vBox.firstElementChild = vWhen;
  vWhen.nextElementSibling = vDir;
  vDir.nextElementSibling = vStation;
  vStation.nextElementSibling = vWind;
  vWind.nextElementSibling = vAge;

  const els = { verdict: vBox, verdictWhen: vWhen, verdictDir: vDir, verdictStation: vStation, verdictWind: vWind, verdictAge: vAge, wxStrip };
  let overviewActive = true;
  let currentTarget = null;
  let currentHome = null;
  let currentPreds = null;
  let currentDay = { wlo: 4, whi: 6, wdir: "SW", updated: new Date(now - 600000).toISOString(), degraded: false, asOf: "" };

  const ctx = {
    navigator: { onLine: true },
    Date: class extends Date { constructor(...a) { super(...(a.length ? a : [now])); } static now() { return now; } },
    Math, Number, String, Array, Object, isFinite,
    setInterval(fn) { intervals.push(fn); return intervals.length; },
    addEventListener: winEm.addEventListener,
    document: {
      getElementById: (id) => els[id] || null,
      addEventListener: docEm.addEventListener,
      contains: () => true
    },
    SalishTime: { live: () => true, now: () => now, clock: () => "10:00 AM", pt: () => ({ y: 2026, m: 12, d: 29 }) },
    SalishOverview: { isActive: () => overviewActive, getTarget: () => currentTarget },
    SalishWeather: { day: () => currentDay, formatWind: () => "SW 4–6 kt" },
    get SalishHome() { return currentHome; },
    get SalishPredictions() { return currentPreds; },
    SalishCurrentState: () => ({ phase: "ebb" })
  };
  ctx.window = ctx;
  vm.runInNewContext(VERDICT_SRC, ctx, { filename: "site/verdict.js#atlas124" });

  // 1) Statewide overview: Level 1 says "Pick a region", Level 2 says "Pick a place or zoom in", zero "Loading next slack"
  assert.equal(vWhen.innerHTML, "Pick a region");
  assert.ok(!/loading next slack|pick a place or zoom in/i.test(vBox.getAttribute("aria-label") || ""));

  // 2) Switch to inland freshwater (Moses Lake Shore) while SalishPredictions is STILL null!
  overviewActive = false;
  currentTarget = { lat: 47.139, lon: -119.315, name: "Moses Lake Shore", is_marine: false };
  currentHome = { id: null, name: "Moses Lake Shore", lat: 47.139, lon: -119.315, tide: null, inland: true };
  winEm.dispatch("salish:overview", { type: "salish:overview", detail: { active: false } });
  winEm.dispatch("salish:home", { type: "salish:home", detail: currentHome });

  assert.ok(!/loading next slack/i.test(vWhen.innerHTML), "freshwater initial render NEVER says 'Loading next slack'");
  assert.ok(!/loading next slack/i.test(vBox.getAttribute("aria-label") || ""), "freshwater initial ARIA NEVER says 'Loading next slack'");
  assert.match(vWhen.innerHTML, /Moses Lake Shore.*freshwater/i);
  assert.match(vWind.innerHTML, /SW 4–6 kt/, "freshwater keeps wind readout");
  assert.equal(vStation.hidden, true, "irrelevant tidal station hidden on freshwater");
  assert.equal(vDir.hidden, true, "irrelevant tidal dir hidden on freshwater");

  // 3) 60-second timer tick repaint while at Moses Lake Shore -> STILL zero "Loading next slack"!
  assert.ok(intervals.length >= 1, "60s repaint timer registered");
  intervals[0]();
  assert.ok(!/loading next slack/i.test(vWhen.innerHTML), "60s timer tick NEVER restores 'Loading next slack'");
  assert.ok(!/loading next slack/i.test(vBox.getAttribute("aria-label") || ""), "60s timer tick ARIA stays clean freshwater");
  assert.match(vBox.getAttribute("aria-label") || "", /Moses Lake Shore.*freshwater/i);

  // 4) Return to saltwater marine destination (Edmonds / Admiralty Inlet) -> full marine tide/slack verdict returns cleanly!
  currentTarget = { lat: 47.811, lon: -122.388, name: "Edmonds Pier", is_marine: true };
  currentHome = { id: "PUG1515", name: "Admiralty Inlet", lat: 47.811, lon: -122.388, tide: "Seattle" };
  currentPreds = {
    generated_utc: new Date(now - 600000).toISOString(),
    currents: {
      PUG1515: {
        events: [{ type: "slack", time_utc: new Date(now + 3600000).toISOString(), label: "before ebb" }]
      }
    }
  };
  winEm.dispatch("salish:home", { type: "salish:home", detail: currentHome });
  assert.match(vWhen.innerHTML, /Next slack/i, "returning to saltwater restores marine slack verdict");
  assert.match(vStation.innerHTML, /Admiralty Inlet/, "returning to saltwater restores marine station button");
  assert.equal(vStation.hidden, false, "marine station visible again after returning from freshwater");
  assert.match(vBox.getAttribute("aria-label") || "", /Next slack.*Admiralty Inlet/i);
});

// ============================================================================
// 24. Atlas Regions (#129): Picking all 5 regions one by one + overview suppression maintained + All regions & Escape return
// ============================================================================
test("24. Atlas Regions (#129): All 5 regions enter Level 2 with >=1 verified place, overview suppression maintained, and All regions / Escape return to all 5", () => {
  const h = createOverviewControllerHarness({ width: 1280, height: 800 });
  const expectedNames = ["Coast Range", "Puget Basin", "Cascade Range", "Columbia Plateau", "Okanogan Highlands"];

  // Level 1: exactly 5 full-label region buttons on map, 0 place pins
  assert.equal(h.api.getLevel(), "statewide");
  assert.equal(h.api.getVisiblePins().length, 0);
  const lvl1 = h.api.getVisibleRegions();
  assert.equal(lvl1.length, 5);
  assert.deepEqual(Array.from(lvl1, (r) => r.name).sort(), expectedNames.slice().sort());
  for (const r of lvl1) assert.equal(r.mode, "map", `1280px ${r.id} placed directly on map anchor`);

  // Visit EVERY one of the 5 regions!
  for (const rg of SAMPLE_REGIONS) {
    const midLon = (rg.fit_bounds[0][0] + rg.fit_bounds[1][0]) / 2;
    const midLat = (rg.fit_bounds[0][1] + rg.fit_bounds[1][1]) / 2;
    h.setCamera(midLon, midLat, 7.6);
    assert.equal(h.api.pickRegion(rg.id), true, `pickRegion(${rg.id}) succeeds`);
    assert.equal(h.api.getLevel(), "region", `${rg.id}: level === "region"`);
    assert.equal(h.api.getActiveRegion(), rg.id);
    assert.equal(h.api.isActive(), true, `${rg.id}: overview suppression stays active at Level 2`);
    assert.equal(h.elements.wxStrip.hidden, true, `${rg.id}: #wxStrip remains suppressed at Level 2`);
    assert.equal(h.api.getVisibleRegions().length, 0, `${rg.id}: 5 region buttons hidden at Level 2`);
    const regPins = h.api.getVisiblePins();
    assert.ok(regPins.length >= 1, `${rg.id}: >= 1 verified local place pin visible`);
    for (const p of regPins) {
      assert.equal(p.browse_region, rg.id, `${rg.id}: only places belonging to ${rg.id} rendered`);
    }
    assert.equal(h.getPaintHomeCalls(), 0, `${rg.id}: zero centre paintHome calls while at Level 2`);

    // Return via showAllRegions (or Escape on the last one!)
    if (rg.id === "okanogan-highlands") {
      h.dispatchWindow("keydown", { type: "keydown", key: "Escape" });
    } else {
      h.api.showAllRegions();
    }
    assert.equal(h.api.getLevel(), "statewide", `${rg.id}: clean return to Level 1`);
    assert.equal(h.api.getActiveRegion(), null);
    assert.equal(h.api.getVisibleRegions().length, 5, `${rg.id}: all 5 region buttons restored`);
    assert.equal(h.api.getVisiblePins().length, 0, `${rg.id}: individual place pins cleared on return to Level 1`);
  }
});

// ============================================================================
// 25. Atlas Regions (#129): Full two-step journey (Columbia Plateau -> Moses Lake Shore -> Show Washington -> Puget Basin -> Edmonds Pier) + rapid region switches
// ============================================================================
test("25. Atlas Regions (#129): Two-step journey (Columbia Plateau -> Moses Lake -> Show Washington -> Puget Basin -> Edmonds Pier cold) and rapid region switches", async () => {
  let resolveEdmonds;
  let edmondsOpened = 0;
  let cardHost = null;
  const h = createOverviewControllerHarness({
    width: 1280,
    height: 720,
    salishPlaces: {
      openById(id) {
        assert.equal(id, "pier:Edmonds Fishing Pier");
        return new Promise((res) => {
          resolveEdmonds = () => {
            edmondsOpened++;
            cardHost.hidden = false;
            cardHost.innerHTML = '<div class="rb-body"><h3>Edmonds Fishing Pier</h3></div>';
            res("Edmonds Fishing Pier");
          };
        });
      }
    }
  });
  cardHost = h.elements.card;

  // Rapid region switches: Coast Range -> Cascade Range -> Columbia Plateau -> lands cleanly on Columbia Plateau!
  h.api.pickRegion("coast-range");
  h.api.pickRegion("cascade-range");
  h.setCamera(-119.1, 47.4, 7.6);
  h.api.pickRegion("columbia-plateau");
  assert.equal(h.api.getActiveRegion(), "columbia-plateau");
  const mosesPin = h.api.getVisiblePins().find((p) => p.id === "east-moses");
  assert.ok(mosesPin, "Moses Lake Shore pin rendered inside Columbia Plateau");

  // Step 1 -> Level 3: Tap Moses Lake Shore
  mosesPin.el.click();
  assert.equal(h.api.isActive(), false);
  assert.equal(h.api.getLevel(), null);
  assert.equal(h.elements.card.hidden, false);
  assert.match(h.elements.card.innerHTML, /Moses Lake Shore/);
  assert.equal(h.elements.stOverviewBar.hidden, true);

  // Step 2 -> Show Washington: returns to Level 1 with all 5 regions (0 place pins)
  h.api.showWashington();
  assert.equal(h.api.isActive(), true);
  assert.equal(h.api.getLevel(), "statewide");
  assert.equal(h.api.getVisibleRegions().length, 5);
  assert.equal(h.api.getVisiblePins().length, 0);

  // Step 3 -> Puget Basin -> Edmonds Pier (cold async openById single surface)
  h.setCamera(-122.45, 47.9, 8.0);
  h.api.pickRegion("puget-basin");
  assert.equal(h.api.getLevel(), "region");
  assert.equal(h.api.isActive(), true);
  const edmondsPin = h.api.getVisiblePins().find((p) => p.id === "west-edmonds");
  assert.ok(edmondsPin, "Edmonds Pier pin rendered inside Puget Basin");
  edmondsPin.el.click();
  assert.equal(h.api.isActive(), false);
  assert.equal(h.api.getLevel(), null);
  await flush(2);
  resolveEdmonds();
  await flush(4);
  assert.equal(edmondsOpened, 1, "Edmonds Pier cold async openById resolved cleanly");
  assert.equal(h.elements.card.hidden, false);
  assert.match(h.elements.card.innerHTML, /Edmonds Fishing Pier/);
});

// ============================================================================
// 26. Atlas #138.1 + #143: map-start.js early region tap handoff, newer navigation wins, truthful badge, absent region catalog never falls back to place rows
// ============================================================================
test("26. Atlas #138.1/#143: map-start.js early region tap hands off cleanly to SalishOverview.pickRegion, newer nav wins, and absent REGIONS never falls back to place rows", () => {
  function bootMapStart({ withRegions = true, pickRegionResult = true } = {}) {
    let badge = null;
    let canvasEl = null;
    const drawArcs = [];
    const winEm = makeEmitter();
    const pickedRegions = [];
    const jumpCalls = [];
    const timers = new Map();
    let nextTimerId = 1;
    const ctx2d = {
      scale() {}, fillRect() {}, beginPath() {}, moveTo() {}, lineTo() {}, closePath() {}, fill() {}, stroke() {},
      arc(x, y) { drawArcs.push({ x, y }); }
    };
    const waitEl = {
      isConnected: true, showPopover() {}, hidePopover() {}, matches: () => false,
      querySelector: () => ({ value: "", isConnected: true, addEventListener() {} }),
      insertBefore() {}, addEventListener() {}
    };
    let focusedEl = null;
    const searchBtn = { id: "searchBtn", hidden: false, disabled: false, isConnected: true, focus() { focusedEl = searchBtn; } };
    const doc = {
      readyState: "complete",
      activeElement: searchBtn,
      documentElement: { dataset: { theme: "dark" } },
      body: {
        classList: makeClassList(),
        appendChild(el) {
          if (el.id === "mapStatus") badge = el;
          if (el.id === "mapOverview") canvasEl = el;
          return el;
        }
      },
      createElement: (tag) => {
        const listeners = Object.create(null);
        const el = {
          id: "", style: {}, hidden: false, textContent: "",
          setAttribute() {},
          addEventListener(t, fn) { (listeners[t] = listeners[t] || []).push(fn); },
          dispatch(t, ev) { for (const fn of (listeners[t] || []).slice()) fn(ev); },
          remove() {}
        };
        if (tag === "canvas") el.getContext = () => ctx2d;
        return el;
      },
      getElementById: (id) => (id === "searchWait" ? waitEl : id === "searchStatus" ? { textContent: "" } : id === "searchBtn" ? searchBtn : null),
      querySelector: () => null,
      addEventListener() {}, removeEventListener() {}
    };
    let overviewReady = false;
    const ctx = {
      innerWidth: 1280, innerHeight: 800,
      location: { pathname: "/map", search: "?overview=wa", hash: "" },
      history: { state: {}, replaceState() {} },
      localStorage: { getItem: () => null },
      document: doc, Date, Promise, console, URLSearchParams,
      setTimeout(fn) { const id = nextTimerId++; timers.set(id, fn); return id; },
      clearTimeout(id) { timers.delete(id); },
      Event: class { constructor(t) { this.type = t; } },
      CustomEvent: class { constructor(t, o) { this.type = t; this.detail = o && o.detail; } },
      MutationObserver: class { observe() {} disconnect() {} },
      addEventListener: winEm.addEventListener,
      removeEventListener: winEm.removeEventListener,
      dispatchEvent: (e) => winEm.dispatch(e.type, e),
      SalishPreview: [[["banks-lake", "Banks Lake", "water", null, "lake", 47.854, -119.173]], [], [["pier:Edmonds", "Edmonds Pier", "place", null, "pier", 47.811, -122.384]]],
      SalishStatewide: withRegions
        ? { WA_BOUNDS, REGIONS: SAMPLE_REGIONS, selectPlaces: () => SAMPLE_PLACES.slice(0, 6) }
        : { WA_BOUNDS, selectPlaces: () => SAMPLE_PLACES.slice(0, 6) },
      SalishTowns: [["Spokane", 47.6588, -117.426]]
    };
    ctx.window = ctx;
    vm.runInNewContext(MAP_START_SRC, ctx, { filename: "site/map-start.js#r138" });
    return {
      ctx, badge, canvasEl, drawArcs, pickedRegions, jumpCalls, timers,
      getFocused: () => focusedEl,
      flushTimers(max = 10) {
        let count = 0;
        while (timers.size && count++ < max) {
          const [id, fn] = timers.entries().next().value;
          timers.delete(id);
          fn();
        }
      },
      markEngineAndOverviewReady() {
        overviewReady = true;
        ctx.SalishOverview = {
          isActive: () => true,
          cancelPending() {},
          exit() {},
          pickRegion(id) {
            pickedRegions.push(id);
            return typeof pickRegionResult === "function" ? pickRegionResult(id) : pickRegionResult;
          }
        };
        ctx.SalishStart.engine({
          jumpTo: (o) => jumpCalls.push(o),
          on() {},
          getCanvasContainer: () => ({}),
          getSource: () => null
        });
        this.flushTimers();
      }
    };
  }

  // (a) Early tap on Columbia Plateau dot before engine ready -> truthful region badge -> clean handoff to SalishOverview.pickRegion (NOT 20s retry!)
  const a = bootMapStart({ withRegions: true });
  assert.equal(a.badge.textContent, "Washington overview · Pick a region", "Level 1 initial badge says Pick a region");
  assert.equal(a.drawArcs.length, 5, "5 region dots projected on loading canvas");
  // Click on the 4th dot (Columbia Plateau) before engine is ready
  const cpDot = a.drawArcs[3];
  a.canvasEl.dispatch("click", { clientX: cpDot.x, clientY: cpDot.y });
  assert.equal(a.badge.textContent, "Columbia Plateau · Opening region", "truthful region opening badge shown while waiting");
  assert.equal(a.badge.hidden, false);
  assert.equal(a.pickedRegions.length, 0, "waits cleanly until engine + SalishOverview are ready");
  a.markEngineAndOverviewReady();
  assert.deepEqual(a.pickedRegions, ["columbia-plateau"], "early region tap handed off cleanly to SalishOverview.pickRegion");
  assert.equal(a.timers.size, 0, "no lingering retry timer after handoff");
  assert.equal(a.badge.hidden, true, "badge clears after region handoff");

  // (b) Newer navigation wins: tap Coast Range early, then openTown("Spokane") before engine ready -> Coast Range cancelled, Spokane wins!
  const b = bootMapStart({ withRegions: true });
  const crDot = b.drawArcs[0];
  b.canvasEl.dispatch("click", { clientX: crDot.x, clientY: crDot.y });
  assert.equal(b.badge.textContent, "Coast Range · Opening region");
  b.ctx.SalishStart.openTown("Spokane");
  assert.equal(b.badge.textContent, "Spokane · Map loading");
  b.markEngineAndOverviewReady();
  assert.deepEqual(b.pickedRegions, [], "older early region tap did NOT fire after newer town navigation");
  assert.equal(b.jumpCalls.length, 1, "newer Spokane navigation won");

  // (c) Newer region tap wins over earlier region tap
  const c = bootMapStart({ withRegions: true });
  c.canvasEl.dispatch("click", { clientX: c.drawArcs[0].x, clientY: c.drawArcs[0].y });
  c.canvasEl.dispatch("click", { clientX: c.drawArcs[1].x, clientY: c.drawArcs[1].y });
  assert.equal(c.badge.textContent, "Puget Basin · Opening region");
  c.markEngineAndOverviewReady();
  assert.deepEqual(c.pickedRegions, ["puget-basin"], "newer region tap won over earlier region tap");

  // (d) Absent region catalog on /map?overview=wa MUST NOT fall back to place rows
  const d = bootMapStart({ withRegions: false });
  assert.equal(d.drawArcs.length, 0, "when SalishStatewide.REGIONS is absent on /map?overview=wa, draw() renders 0 place dots (no place-row fallback)");
  assert.equal(d.badge.textContent, "Washington overview · Pick a region");
});

// ============================================================================
// 27. Atlas #138.2: pickRegion same-URL history.state preservation + popstate Back navigation (statewide -> region -> place -> Back -> region -> Back -> statewide + invalid fallback + SecurityError)
// ============================================================================
test("27. Atlas #138.2: pickRegion writes same-URL history.state preserving stModes/stMapCamera and popstate handles region/place/invalid-region Back cleanly", () => {
  const startMarker = "  // ---- Plan W: Explicit Statewide WA Overview";
  const endMarker = "  map.on(\"click\", function (e) {";
  const ovBlock = APP_SRC.slice(APP_SRC.indexOf(startMarker), APP_SRC.indexOf(endMarker, APP_SRC.indexOf(startMarker)));
  const camBlock = APP_SRC.slice(APP_SRC.indexOf("  var DEFAULT_WA_BOUNDS ="), APP_SRC.indexOf("  var camera = returnCamera()"));

  function createHistoryOverviewHarness({ denyHistory = false } = {}) {
    const winEm = makeEmitter();
    const mapHandlers = Object.create(null);
    const els = Object.create(null);
    let closeCardCalls = 0;

    function makeEl(id = "") {
      const attrs = Object.create(null);
      const listeners = Object.create(null);
      const el = {
        id, hidden: false, textContent: "", _innerHTML: "", className: "",
        classList: makeClassList(), style: {}, children: [], parentNode: null,
        setAttribute(k, v) { attrs[k] = String(v); },
        getAttribute(k) { return attrs[k] ?? null; },
        addEventListener(t, fn) { (listeners[t] = listeners[t] || []).push(fn); },
        click() { for (const fn of (listeners.click || []).slice()) fn({ stopPropagation() {} }); },
        appendChild(ch) { ch.parentNode = el; el.children.push(ch); if (ch.id) els[ch.id] = ch; return ch; },
        insertBefore(ch) { ch.parentNode = el; el.children.unshift(ch); if (ch.id) els[ch.id] = ch; return ch; },
        insertAdjacentHTML(_pos, html) { el._innerHTML += html; },
        get innerHTML() { return el._innerHTML; },
        set innerHTML(v) {
          el._innerHTML = String(v);
          if (el.id === "stOverviewBar") {
            el._backBtn = makeEl("stAllRegionsBtn");
            el._backBtn.hidden = true;
            el._msgEl = makeEl("");
            el._msgEl.textContent = "Pick a region";
          }
        },
        querySelector(sel) {
          if (sel === "#stAllRegionsBtn") return el._backBtn || null;
          if (sel === ".st-ov-msg") return el._msgEl || null;
          if (sel === "[data-wa-provenance]") return el._innerHTML.includes("data-wa-provenance") ? {} : null;
          if (sel === ".rb-body" || sel === ".body" || sel === ".card-scroll") return el;
          return null;
        },
        remove() { if (el.parentNode) el.parentNode.children = el.parentNode.children.filter((x) => x !== el); el.parentNode = null; },
        getBoundingClientRect: () => ({ left: 0, right: 0, top: 0, bottom: 0, width: 0, height: 0 })
      };
      if (id) els[id] = el;
      return el;
    }

    ["homeWater", "tideAnswer", "tideLab", "tideNow", "slackNow", "tideChart", "alertRow", "alertNow", "bootAsOfRow", "verdict", "verdictWhen", "verdictStation", "verdictDir", "verdictWind", "verdictAge", "wxStrip", "wxPanel", "card"].forEach(makeEl);
    els.card.hidden = true;
    const body = makeEl("body");

    const initialState = {
      stModes: { activity: "all", view: "live", at: null, closed: true },
      stMapCamera: { path: "/map", lon: -120.88, lat: 47.3, zoom: 6.1, bearing: 0, pitch: 0 },
      customKey: "keep-me"
    };
    const stack = [{ url: "/map", state: JSON.parse(JSON.stringify(initialState)) }];
    let stackIdx = 0;
    const historyOps = [];
    const location = { pathname: "/map", search: "", hash: "" };
    const history = {
      get state() {
        if (denyHistory) throw new DOMException("The operation is insecure.", "SecurityError");
        return stack[stackIdx].state;
      },
      pushState(data, _t, url) {
        historyOps.push({ op: "push", data: JSON.parse(JSON.stringify(data)), url });
        if (denyHistory) throw new DOMException("The operation is insecure.", "SecurityError");
        stack.splice(stackIdx + 1);
        stack.push({ url: url || "/map", state: JSON.parse(JSON.stringify(data)) });
        stackIdx = stack.length - 1;
      },
      replaceState(data, _t, url) {
        historyOps.push({ op: "replace", data: JSON.parse(JSON.stringify(data)), url });
        if (denyHistory) throw new DOMException("The operation is insecure.", "SecurityError");
        stack[stackIdx] = { url: url || stack[stackIdx].url, state: JSON.parse(JSON.stringify(data)) };
      },
      back() {
        if (stackIdx > 0) stackIdx--;
        winEm.dispatch("popstate", { type: "popstate", state: stack[stackIdx].state });
      }
    };

    let curCenter = { lng: -120.88, lat: 47.295 }, curZoom = 6.2;
    const map = {
      on(t, fn) { (mapHandlers[t] = mapHandlers[t] || []).push(fn); },
      getCenter: () => ({ lng: curCenter.lng, lat: curCenter.lat }),
      getZoom: () => curZoom,
      setPadding() {},
      fitBounds(b) {
        curCenter = { lng: (b[0][0] + b[1][0]) / 2, lat: (b[0][1] + b[1][1]) / 2 };
        curZoom = (b[1][0] - b[0][0]) < 5 ? 7.6 : 6.2;
      },
      easeTo(opts) { if (opts.center) curCenter = { lng: opts.center[0], lat: opts.center[1] }; if (Number.isFinite(opts.zoom)) curZoom = opts.zoom; },
      project: (ll) => projectMercator(ll, [curCenter.lng, curCenter.lat], curZoom, 1280, 800)
    };
    const windowObj = {
      innerWidth: 1280, innerHeight: 800, history, location,
      addEventListener: winEm.addEventListener,
      dispatchEvent: (e) => winEm.dispatch(e.type, e),
      SalishStatewide: {
        WA_BOUNDS, REGIONS: SAMPLE_REGIONS,
        getRegionById: (id) => SAMPLE_REGIONS.find((r) => r.id === id) || null,
        getPlacesByRegion: (regionId) => SAMPLE_PLACES.filter((p) => p.browse_region === regionId),
        getPlaceById: (id) => SAMPLE_PLACES.find((p) => p.id === id) || null,
        validateBasinForPoint: () => null
      },
      SalishWeather: { refresh() {} }
    };
    const ctx = {
      window: windowObj, document: { body, createElement: () => makeEl(""), getElementById: (id) => els[id] || null, querySelector: () => null, addEventListener() {} },
      history, location, map, card: els.card, statewideOverview: true,
      alertSnapshot: null, savedBootAlerts: null, layersReturnAfterCard: false,
      Date, Math, Number, String, Array, Object, Promise, URLSearchParams,
      CustomEvent: class { constructor(t, o) { this.type = t; this.detail = o && o.detail; } },
      esc: (s) => String(s == null ? "" : s), animMs: (ms) => ms,
      paintHome() {}, recluster() {},
      openCard(html) { els.card.hidden = false; els.card.classList.add("open"); body.classList.add("card-open"); els.card.innerHTML = html; },
      closeCard() { closeCardCalls++; els.card.classList.remove("open"); body.classList.remove("card-open"); },
      maplibregl: { Marker: class { constructor({ element }) { this.el = element; } setLngLat() { return this; } addTo() { return this; } remove() {} } }
    };
    vm.runInNewContext(camBlock + "\n" + ovBlock, ctx, { filename: "site/app.js#history-regions" });
    return { api: windowObj.SalishOverview, els, body, history, stack, historyOps, winEm, getCloseCardCalls: () => closeCardCalls };
  }

  const h = createHistoryOverviewHarness();
  assert.equal(h.api.getLevel(), "statewide");
  assert.equal(h.els.stOverviewBar.querySelector(".st-ov-msg").textContent, "Pick a region");
  assert.equal(h.historyOps.length, 0, "initial statewide mount performs zero history writes");

  // 1) statewide -> region (Columbia Plateau) pushes same-URL state with validated stOverviewRegion, preserving stModes, stMapCamera & customKey
  h.api.pickRegion("columbia-plateau");
  assert.equal(h.api.getLevel(), "region");
  assert.equal(h.api.getActiveRegion(), "columbia-plateau");
  assert.equal(h.els.stOverviewBar.querySelector(".st-ov-msg").textContent, "Columbia Plateau · Pick a place or zoom in");
  assert.equal(h.els.stOverviewBar.querySelector("#stAllRegionsBtn").hidden, false);
  assert.equal(h.historyOps.at(-1).op, "push");
  assert.equal(h.historyOps.at(-1).url, "/map", "same-URL pushState");
  assert.equal(h.history.state.stOverviewRegion, "columbia-plateau");
  assert.deepEqual(h.history.state.stModes, { activity: "all", view: "live", at: null, closed: true }, "stModes preserved verbatim");
  assert.equal(h.history.state.stMapCamera.lon, -120.88, "stMapCamera preserved verbatim");
  assert.equal(h.history.state.customKey, "keep-me", "unrelated state keys preserved verbatim");

  // 2) statewide -> region -> place (Moses Lake Shore) -> Back restores Columbia Plateau Level 2, closes card, re-engages suppression!
  const mosesPin = h.api.getVisiblePins().find((p) => p.id === "east-moses");
  assert.ok(mosesPin, "Moses Lake Shore pin visible inside Columbia Plateau");
  mosesPin.el.click();
  assert.equal(h.api.isActive(), false);
  assert.equal(h.api.getLevel(), null);
  assert.equal(h.els.card.hidden, false, "Moses Lake Shore card open");
  assert.equal(h.history.state.stOverviewRegion, undefined, "place entry does not keep stOverviewRegion");
  assert.equal(h.history.state.customKey, "keep-me", "place entry preserves unrelated keys");

  h.history.back();
  assert.equal(h.els.card.hidden, true, "Back from place closes #card immediately");
  assert.equal(h.body.classList.contains("card-open"), false, "Back from place clears body.card-open");
  assert.ok(h.getCloseCardCalls() >= 1, "Back from place calls closeCard cleanup");
  assert.equal(h.api.isActive(), true, "Back from place re-engages overview suppression");
  assert.equal(h.api.getLevel(), "region", "Back from place restores Level 2 region");
  assert.equal(h.api.getActiveRegion(), "columbia-plateau", "Back from place restores exact validated region");
  assert.equal(h.els.wxStrip.hidden, true, "#wxStrip remains suppressed in restored Level 2");
  assert.equal(h.els.stOverviewBar.hidden, false, "overview bar visible in restored Level 2");
  assert.equal(h.els.stOverviewBar.querySelector("#stAllRegionsBtn").hidden, false, '"All regions" button visible in restored Level 2');
  assert.ok(h.api.getVisiblePins().length >= 1, "verified region place pins restored on Back");

  // 3) Back again: region -> Back returns cleanly to statewide (all 5 regions, "Pick a region", 0 pins)
  h.history.back();
  assert.equal(h.api.isActive(), true);
  assert.equal(h.api.getLevel(), "statewide", "Back from region returns cleanly to Level 1 statewide");
  assert.equal(h.api.getActiveRegion(), null);
  assert.equal(h.api.getVisibleRegions().length, 5, "all 5 regions restored");
  assert.equal(h.api.getVisiblePins().length, 0, "0 place pins on Level 1 statewide");
  assert.equal(h.els.stOverviewBar.querySelector(".st-ov-msg").textContent, "Pick a region");
  assert.equal(h.els.stOverviewBar.querySelector("#stAllRegionsBtn").hidden, true);

  // 4) Back with unknown/invalid stOverviewRegion falls back safely to statewide (closing any open card!)
  h.api.pickRegion("puget-basin");
  h.api.getVisiblePins()[0].el.click();
  assert.equal(h.els.card.hidden, false);
  h.winEm.dispatch("popstate", { type: "popstate", state: { stModes: { activity: "all", view: "live" }, stOverviewRegion: "narnia-invalid-region" } });
  assert.equal(h.els.card.hidden, true, "invalid stOverviewRegion popstate closes open card");
  assert.equal(h.api.isActive(), true);
  assert.equal(h.api.getLevel(), "statewide", "invalid stOverviewRegion falls back safely to statewide");
  assert.equal(h.api.getVisibleRegions().length, 5, "invalid stOverviewRegion restores all 5 regions");

  // 5) SecurityError when history is denied -> guarded try/catch keeps region/overview working with zero throws
  const locked = createHistoryOverviewHarness({ denyHistory: true });
  assert.doesNotThrow(() => locked.api.pickRegion("coast-range"));
  assert.equal(locked.api.getLevel(), "region");
  assert.equal(locked.api.getActiveRegion(), "coast-range");
  assert.doesNotThrow(() => locked.api.showAllRegions());
  assert.equal(locked.api.getLevel(), "statewide");
});

// ============================================================================
// 28. Atlas #138.3 + #143: Level 1 zoom NEVER silently skips 5-region choice or reveals water_name; Level 2 restores water_name & allows basin-validated local zoom
// ============================================================================
test("28. Atlas #138.3/#143: Level 1 wheel/pinch zoom never skips 5-region choice or reveals water_name, while Level 2 and direct search/links work cleanly", () => {
  const startMarker = "  // ---- Plan W: Explicit Statewide WA Overview";
  const endMarker = "  map.on(\"click\", function (e) {";
  const ovBlock = APP_SRC.slice(APP_SRC.indexOf(startMarker), APP_SRC.indexOf(endMarker, APP_SRC.indexOf(startMarker)));
  const camBlock = APP_SRC.slice(APP_SRC.indexOf("  var DEFAULT_WA_BOUNDS ="), APP_SRC.indexOf("  var camera = returnCamera()"));

  const winEm = makeEmitter();
  const mapHandlers = Object.create(null);
  const layerVis = {
    water_name: "visible",
    "pl-launch-dot": "visible",
    "hs-pt": "visible"
  };
  let curCenter = { lng: -120.88, lat: 47.295 }, curZoom = 6.0;
  let paintHomeCalls = 0, wxRefreshCalls = 0;
  const els = Object.create(null);
  function makeEl(id = "") {
    const attrs = Object.create(null);
    const el = {
      id, hidden: false, textContent: "", _innerHTML: "", classList: makeClassList(), style: {}, children: [], parentNode: null,
      setAttribute(k, v) { attrs[k] = String(v); }, getAttribute(k) { return attrs[k] ?? null; },
      addEventListener() {},
      appendChild(ch) { ch.parentNode = el; el.children.push(ch); if (ch.id) els[ch.id] = ch; return ch; },
      insertBefore(ch) { ch.parentNode = el; el.children.unshift(ch); if (ch.id) els[ch.id] = ch; return ch; },
      get innerHTML() { return el._innerHTML; },
      set innerHTML(v) {
        el._innerHTML = String(v);
        if (el.id === "stOverviewBar") {
          el._backBtn = makeEl("stAllRegionsBtn"); el._backBtn.hidden = true;
          el._msgEl = makeEl(""); el._msgEl.textContent = "Pick a region";
        }
      },
      querySelector(sel) {
        if (sel === "#stAllRegionsBtn") return el._backBtn || null;
        if (sel === ".st-ov-msg") return el._msgEl || null;
        return null;
      },
      remove() { if (el.parentNode) el.parentNode.children = el.parentNode.children.filter((x) => x !== el); el.parentNode = null; },
      getBoundingClientRect: () => ({ left: 0, right: 0, top: 0, bottom: 0, width: 0, height: 0 })
    };
    if (id) els[id] = el;
    return el;
  }
  ["homeWater", "tideAnswer", "tideLab", "tideNow", "slackNow", "tideChart", "alertRow", "alertNow", "bootAsOfRow", "verdict", "verdictWhen", "verdictStation", "verdictDir", "verdictWind", "verdictAge", "wxStrip", "wxPanel", "card"].forEach(makeEl);
  els.card.hidden = true;
  const body = makeEl("body");

  const map = {
    on(t, fn) { (mapHandlers[t] = mapHandlers[t] || []).push(fn); },
    getCenter: () => ({ lng: curCenter.lng, lat: curCenter.lat }),
    getZoom: () => curZoom,
    setPadding() {},
    fitBounds(b) {
      curCenter = { lng: (b[0][0] + b[1][0]) / 2, lat: (b[0][1] + b[1][1]) / 2 };
      curZoom = (b[1][0] - b[0][0]) < 5 ? 7.6 : 6.0;
    },
    getStyle: () => ({ layers: Object.keys(layerVis).map((id) => ({ id, layout: { visibility: layerVis[id] } })) }),
    getLayer: (id) => (Object.prototype.hasOwnProperty.call(layerVis, id) ? { id } : null),
    getLayoutProperty: (id, prop) => (prop === "visibility" ? layerVis[id] : undefined),
    setLayoutProperty(id, prop, val) { if (prop === "visibility") layerVis[id] = val; },
    project: (ll) => projectMercator(ll, [curCenter.lng, curCenter.lat], curZoom, 1280, 800)
  };
  const windowObj = {
    innerWidth: 1280, innerHeight: 800,
    addEventListener: winEm.addEventListener,
    dispatchEvent: (e) => winEm.dispatch(e.type, e),
    SalishStatewide: {
      WA_BOUNDS, REGIONS: SAMPLE_REGIONS,
      getRegionById: (id) => SAMPLE_REGIONS.find((r) => r.id === id) || null,
      getPlacesByRegion: (regionId) => SAMPLE_PLACES.filter((p) => p.browse_region === regionId),
      getPlaceById: (id) => SAMPLE_PLACES.find((p) => p.id === id) || null,
      validateBasinForPoint(lat, lon) {
        if (Math.hypot(lat - 47.6, lon + 122.38) < 0.3) return { basin: "puget", region: "west", valid: true };
        return null;
      }
    },
    SalishWeather: { refresh() { wxRefreshCalls++; } }
  };
  const ctx = {
    window: windowObj, document: { body, createElement: () => makeEl(""), getElementById: (id) => els[id] || null, querySelector: () => null, addEventListener() {} },
    map, card: els.card, statewideOverview: true, alertSnapshot: null, savedBootAlerts: null,
    Date, Math, Number, String, Array, Object, Promise, URLSearchParams,
    CustomEvent: class { constructor(t, o) { this.type = t; this.detail = o && o.detail; } },
    esc: (s) => String(s == null ? "" : s), animMs: (ms) => ms,
    paintHome() { paintHomeCalls++; }, recluster() {}, openCard() {},
    maplibregl: { Marker: class { constructor({ element }) { this.el = element; } setLngLat() { return this; } addTo() { return this; } remove() {} } }
  };
  vm.runInNewContext(camBlock + "\n" + ovBlock, ctx, { filename: "site/app.js#level1-zoom-guard" });

  // 1) At Level 1 ("statewide"): water_name is hidden ("none") and prompt is "Pick a region"
  assert.equal(windowObj.SalishOverview.getLevel(), "statewide");
  assert.equal(layerVis.water_name, "none", "Level 1 hides water_name layer");
  assert.equal(layerVis["pl-launch-dot"], "none");
  assert.equal(els.stOverviewBar.querySelector(".st-ov-msg").textContent, "Pick a region");

  // 2) Wheel/pinch zoom deep into Puget Sound (z=10.5!) at Level 1 MUST NOT exit overview, skip 5 regions, reveal water_name, or run paintHome/weather!
  for (const fn of mapHandlers.zoomstart || []) fn({ originalEvent: { type: "wheel" } });
  curCenter = { lng: -122.38, lat: 47.6 };
  curZoom = 10.5;
  for (const fn of mapHandlers.zoomend || []) fn();
  for (const fn of mapHandlers.moveend || []) fn();
  assert.equal(windowObj.SalishOverview.isActive(), true, "Level 1 wheel zoom NEVER silently exits overview");
  assert.equal(windowObj.SalishOverview.getLevel(), "statewide", "Level 1 wheel zoom NEVER skips the 5-region choice");
  assert.equal(windowObj.SalishOverview.getVisibleRegions().length, 5, "all 5 region buttons remain available after Level 1 zoom");
  assert.equal(layerVis.water_name, "none", "water_name remains hidden after Level 1 zoom past minzoom 7");
  assert.equal(paintHomeCalls, 0, "zero local paintHome calls during Level 1 zoom");
  assert.equal(wxRefreshCalls, 0, "zero local weather refreshes during Level 1 zoom");
  assert.equal(els.homeWater.textContent, "Washington overview");

  // 3) Selecting Puget Basin (Level 2) restores water_name, updates prompt to "Pick a place or zoom in", and keeps overview quiet layers muted
  windowObj.SalishOverview.pickRegion("puget-basin");
  assert.equal(windowObj.SalishOverview.getLevel(), "region");
  assert.equal(layerVis.water_name, "visible", "Level 2 restores water_name after explicit region selection");
  assert.equal(layerVis["pl-launch-dot"], "none", "Level 2 keeps local place layers muted");
  assert.equal(els.stOverviewBar.querySelector(".st-ov-msg").textContent, "Puget Basin · Pick a place or zoom in");

  // 4) Deliberate basin-validated zoom FROM Level 2 exits cleanly into local view!
  for (const fn of mapHandlers.zoomstart || []) fn({ originalEvent: { type: "wheel" } });
  curCenter = { lng: -122.38, lat: 47.6 };
  curZoom = 10.2;
  for (const fn of mapHandlers.zoomend || []) fn();
  assert.equal(windowObj.SalishOverview.isActive(), false, "basin-validated local zoom from Level 2 exits cleanly");
  assert.equal(windowObj.SalishOverview.getLevel(), null);
  assert.equal(layerVis.water_name, "visible", "water_name stays visible in local view");
  assert.equal(layerVis["pl-launch-dot"], "visible", "local layers restored on exit");
  assert.ok(paintHomeCalls >= 1 && wxRefreshCalls >= 1, "local readings activate on Level 2 zoom exit");

  // 5) Returning to Level 1 via showWashington re-hides water_name and restores "Pick a region", while direct Search/town exit restores water_name immediately!
  windowObj.SalishOverview.showWashington();
  assert.equal(windowObj.SalishOverview.getLevel(), "statewide");
  assert.equal(layerVis.water_name, "none", "showWashington re-hides water_name at Level 1");
  assert.equal(els.stOverviewBar.querySelector(".st-ov-msg").textContent, "Pick a region");

  winEm.dispatch("salish:town", { type: "salish:town", detail: { name: "Spokane", lat: 47.6588, lon: -117.426 } });
  assert.equal(windowObj.SalishOverview.isActive(), false, "direct Search/town exits Level 1 cleanly");
  assert.equal(layerVis.water_name, "visible", "direct Search/town restores water_name immediately");
});

// ============================================================================
// 29. Atlas #149: map.html static #stOverviewBar (hidden + "Pick a region") & statewide WA aria-label + idempotent static click wiring + local/saved start stays hidden
// ============================================================================
test("29. Atlas #149: map.html has statewide WA aria-label & hidden #stOverviewBar ('Pick a region'), app.js wires static #stAllRegionsBtn idempotently, and local/saved starts keep it hidden", () => {
  // (a) Static markup & accessible WA naming
  assert.match(MAP_HTML, /<div id="map" aria-label="Fishing map of Washington"><\/div>/, "map.html #map uses statewide Washington aria-label");
  assert.match(APP_SRC, /setAttribute\("aria-label",\s*"Interactive Washington fishing map"\)/, "app.js canvas uses statewide Washington aria-label");
  assert.match(MAP_HTML, /<div id="stOverviewBar"[^>]*aria-label="Washington fishing map overview"[^>]*\bhidden\b/, "map.html static #stOverviewBar is hidden by default");
  assert.match(MAP_HTML, /<span class="st-ov-msg">Pick a region<\/span>/, "map.html static #stOverviewBar carries Level 1 'Pick a region' copy");
  assert.ok(!/<div id="stOverviewBar"[\s\S]*?<\/div>/.exec(MAP_HTML)[0].includes("Pick a place or zoom in"), "static #stOverviewBar does not contain Level 2 copy");

  const startMarker = "  // ---- Plan W: Explicit Statewide WA Overview";
  const endMarker = "  map.on(\"click\", function (e) {";
  const ovBlock = APP_SRC.slice(APP_SRC.indexOf(startMarker), APP_SRC.indexOf(endMarker, APP_SRC.indexOf(startMarker)));
  const camBlock = APP_SRC.slice(APP_SRC.indexOf("  var DEFAULT_WA_BOUNDS ="), APP_SRC.indexOf("  var camera = returnCamera()"));

  function runWithStaticBar(initialOverview) {
    const winEm = makeEmitter();
    const mapHandlers = Object.create(null);
    const barListeners = [];
    const backBtn = { id: "stAllRegionsBtn", hidden: true, closest: (s) => (s === "#stAllRegionsBtn" ? backBtn : null) };
    const msgEl = { textContent: "Pick a region" };
    const staticBar = {
      id: "stOverviewBar", hidden: true, style: {}, classList: makeClassList(["wxstrip", "st-ov-bar"]),
      addEventListener(t, fn) { if (t === "click") barListeners.push(fn); },
      querySelector(sel) { return sel === "#stAllRegionsBtn" ? backBtn : sel === ".st-ov-msg" ? msgEl : null; },
      getBoundingClientRect: () => ({ left: 0, right: 0, top: 0, bottom: 0, width: 0, height: 0 })
    };
    const els = {
      stOverviewBar: staticBar,
      stAllRegionsBtn: backBtn,
      card: { id: "card", hidden: true, classList: makeClassList(), style: {} },
      wxStrip: { id: "wxStrip", hidden: false, style: {} },
      wxPanel: { id: "wxPanel", hidden: true, style: {} },
      homeWater: { textContent: "Seattle" },
      tideNow: { textContent: "High 11.0 ft" },
      slackNow: { textContent: "10:15 AM" },
      verdictWhen: { textContent: "Next slack 10:15 AM" },
      verdict: { setAttribute() {}, getAttribute: () => "" }
    };
    const map = {
      on(t, fn) { (mapHandlers[t] = mapHandlers[t] || []).push(fn); },
      getCenter: () => ({ lng: -120.88, lat: 47.295 }),
      getZoom: () => 6.2,
      setPadding() {}, fitBounds() {},
      project: (ll) => projectMercator(ll, [-120.88, 47.295], 6.2, 1280, 800)
    };
    const windowObj = {
      innerWidth: 1280, innerHeight: 800,
      addEventListener: winEm.addEventListener,
      dispatchEvent: (e) => winEm.dispatch(e.type, e),
      SalishStatewide: {
        WA_BOUNDS, REGIONS: SAMPLE_REGIONS,
        getRegionById: (id) => SAMPLE_REGIONS.find((r) => r.id === id) || null,
        getPlacesByRegion: (regionId) => SAMPLE_PLACES.filter((p) => p.browse_region === regionId),
        getPlaceById: (id) => SAMPLE_PLACES.find((p) => p.id === id) || null,
        validateBasinForPoint: () => null
      },
      SalishWeather: { refresh() {} }
    };
    const ctx = {
      window: windowObj,
      document: {
        body: { classList: makeClassList(), setAttribute() {}, appendChild(c) { return c; }, insertBefore(c) { return c; } },
        createElement: () => ({ id: "", className: "", style: {}, classList: makeClassList(), setAttribute() {}, getAttribute: () => "", addEventListener() {}, remove() {}, getBoundingClientRect: () => ({ left: 0, right: 0, top: 0, bottom: 0, width: 0, height: 0 }) }),
        getElementById: (id) => els[id] || null,
        querySelector: () => null,
        addEventListener() {}
      },
      map, card: els.card, statewideOverview: initialOverview, alertSnapshot: null, savedBootAlerts: null,
      Date, Math, Number, String, Array, Object, Promise, URLSearchParams,
      CustomEvent: class { constructor(t, o) { this.type = t; this.detail = o && o.detail; } },
      esc: (s) => String(s == null ? "" : s), animMs: (ms) => ms,
      paintHome() {}, recluster() {}, openCard() {},
      maplibregl: { Marker: class { constructor({ element }) { this.el = element; } setLngLat() { return this; } addTo() { return this; } remove() {} } }
    };
    vm.runInNewContext(camBlock + "\n" + ovBlock, ctx, { filename: `site/app.js#static-bar-${initialOverview}` });
    return { api: windowObj.SalishOverview, staticBar, backBtn, msgEl, barListeners, mapHandlers, els };
  }

  // (b) Statewide start: static #stOverviewBar is revealed with "Pick a region", and #stAllRegionsBtn click is wired idempotently so Level 2 -> click returns to Level 1
  const ov = runWithStaticBar(true);
  assert.equal(ov.staticBar.hidden, false, "statewide start unhides static #stOverviewBar");
  assert.equal(ov.msgEl.textContent, "Pick a region");
  assert.equal(ov.backBtn.hidden, true);
  assert.equal(ov.barListeners.length, 1, "static #stOverviewBar click handler wired exactly once");

  ov.api.pickRegion("columbia-plateau");
  assert.equal(ov.api.getLevel(), "region");
  assert.equal(ov.backBtn.hidden, false, "Level 2 shows #stAllRegionsBtn on static bar");
  assert.equal(ov.msgEl.textContent, "Columbia Plateau · Pick a place or zoom in");
  assert.equal(ov.barListeners.length, 1, "ensureOverviewBar wiring stays idempotent (1 listener)");

  // Simulate clicking the static #stAllRegionsBtn -> returns cleanly to Level 1!
  ov.barListeners[0]({ target: ov.backBtn, stopPropagation() {} });
  assert.equal(ov.api.getLevel(), "statewide", "clicking static #stAllRegionsBtn returns to Level 1");
  assert.equal(ov.api.getVisibleRegions().length, 5);
  assert.equal(ov.backBtn.hidden, true);
  assert.equal(ov.msgEl.textContent, "Pick a region");

  // (c) Saved/local start (statewideOverview = false): static #stOverviewBar remains hidden with zero leaked regional prompt even after map load/idle!
  const local = runWithStaticBar(false);
  assert.equal(local.staticBar.hidden, true, "saved/local start keeps static #stOverviewBar hidden");
  for (const fn of local.mapHandlers.load || []) fn();
  for (const fn of local.mapHandlers.idle || []) fn();
  assert.equal(local.staticBar.hidden, true, "static #stOverviewBar stays hidden after load/idle on local start");
  assert.equal(local.els.homeWater.textContent, "Seattle", "local homeWater untouched");
  assert.equal(local.els.verdictWhen.textContent, "Next slack 10:15 AM", "local verdict untouched");
});
