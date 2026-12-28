// P0-TRUST-01 (AO-035): the saved/offline weather strip belongs to the NWS place it was fetched for.
// Place A online, then Place B offline: B must never show A's numbers under B's label, and A's in-flight
// requests are aborted the moment the place changes. No network: fetch is a stub.
// Run: node --test scripts/test_weather_place_key.mjs
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import vm from "node:vm";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const weatherJs = fs.readFileSync(path.join(ROOT, "site", "weather.js"), "utf8");
const API = "https://api.weather.gov";
const tick = () => new Promise((r) => setTimeout(r, 0));
async function settle() { for (let i = 0; i < 30; i++) await tick(); }

function el() {
  const cls = new Set();
  return {
    innerHTML: "", hidden: false, style: {}, dataset: {}, parentNode: null, attrs: {},
    classList: { add: (...c) => c.forEach((x) => cls.add(x)), remove: (...c) => c.forEach((x) => cls.delete(x)), toggle: (c, on) => (on === undefined ? (cls.has(c) ? cls.delete(c) : cls.add(c)) : on ? cls.add(c) : cls.delete(c)), contains: (c) => cls.has(c) },
    setAttribute(k, v) { this.attrs[k] = String(v); }, getAttribute(k) { return this.attrs[k]; },
    addEventListener() {}, querySelector: () => ({ addEventListener() {} }), querySelectorAll: () => [],
    getBoundingClientRect: () => ({ bottom: 40 })
  };
}

// Grid for Place A: distinctive numbers (77° high, 23 kt) so any leak under B is obvious.
function gridA() {
  const start = new Date("2026-12-26T18:00:00Z"); start.setUTCMinutes(0, 0, 0);
  const t0 = start.getTime() - 3600000, vals = (v) => ({ values: Array.from({ length: 60 }, (_, i) => ({ validTime: new Date(t0 + i * 3600000).toISOString() + "/PT1H", value: v })) });
  return { properties: { updateTime: new Date().toISOString(), windSpeed: Object.assign({ uom: "wmoUnit:kn" }, vals(23)), windGust: Object.assign({ uom: "wmoUnit:kn" }, vals(23)), windDirection: vals(200), probabilityOfPrecipitation: vals(40), temperature: vals(20), maxTemperature: vals(25), minTemperature: vals(10), skyCover: vals(50) } };
}
const A = { id: "A1", name: "Alpha Point", lat: 47.6, lon: -122.4 };
const B = { id: "B1", name: "Bravo Harbor", lat: 48.5, lon: -123.0 }; // a U.S. cell (San Juans), different NWS grid

function load(obs, scenario = {}) {
  const store = scenario.store || new Map(), requests = [];
  const strip = el();
  const sb = {
    navigator: { onLine: true },
    localStorage: { getItem: (k) => (store.has(k) ? store.get(k) : null), setItem: (k, v) => store.set(k, String(v)) },
    document: { hidden: false, head: { appendChild() {} }, body: { appendChild() {} }, addEventListener() {}, getElementById: (id) => (id === "wxStrip" ? strip : null), querySelector: () => null, querySelectorAll: () => [], createElement: () => el() },
    CustomEvent: class { constructor(t, i) { this.type = t; this.detail = i && i.detail; } },
    AbortController, Promise, JSON, Math, Date, Object, Error, console,
    setTimeout: (f, ms) => { const t = setTimeout(f, ms); t.unref?.(); return t; }, clearTimeout,
    setInterval: (f, ms) => { const t = setInterval(f, ms); t.unref?.(); return t; }, clearInterval,
    requestAnimationFrame: (f) => f()
  };
  sb.listeners = {};
  sb.window = sb; sb.addEventListener = (t, f) => { sb.listeners[t] = f; }; sb.dispatchEvent = () => {};
  sb.SalishTime = { now: () => Date.parse("2026-12-26T18:00:00Z"), live: () => true, onChange() {} };
  sb.SalishHome = scenario.home === undefined ? A : scenario.home;
  sb.obs = obs; // synthetic live_obs.json
  sb.center = scenario.center || null; // map centre; defaults to the home station
  sb.SalishMap = { on(name, fn) { sb.listeners[name] = fn; }, getCenter: () => sb.center || ({ lat: sb.SalishHome.lat, lng: sb.SalishHome.lon }) };
  sb.SalishReady = true;
  // Online answers only for Place A; offline (or `hang`) as the test says.
  sb.mode = scenario.offline ? "offline" : "online";
  sb.navigator.onLine = !scenario.offline;
  sb.fetch = (url, opt) => {
    const sig = opt && opt.signal;
    requests.push({ url, sig });
    if (sb.mode === "offline") return Promise.reject(new TypeError("Failed to fetch"));
    if (sb.mode === "hang") return new Promise((_, rej) => sig && sig.addEventListener("abort", () => rej(Object.assign(new Error("aborted"), { name: "AbortError" }))));
    let body = scenario.reply && scenario.reply(url);
    if (body !== undefined) { /* explicit fixture, including null for a rejected request */ }
    else if (url.startsWith(API + "/points/47.6000,-122.4000")) body = { properties: { gridId: "SEW", gridX: 124, gridY: 67, forecastGridData: API + "/gridpoints/SEW/124,67", forecastZone: API + "/zones/forecast/PZZ135", relativeLocation: { properties: { city: "Seattle" } } } };
    else if (url === API + "/gridpoints/SEW/124,67") body = gridA();
    else if (url.includes("/alerts/active")) body = { features: [] };
    else if (url.includes("/zones/forecast/PZZ135/forecast")) body = { properties: { periods: [] } };
    else if (url.includes("/zones/forecast/PZZ135")) body = { properties: { name: "Puget Sound" } };
    else if (url.includes("live_obs.json")) body = sb.obs || { stations: {} };
    return body ? Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve(body) }) : Promise.resolve({ ok: false, status: 404, json: () => Promise.resolve({}) });
  };
  vm.runInNewContext(weatherJs, sb);
  return { sb, strip, requests, store, W: sb.SalishWeather };
}

test("A online, then B offline: B shows the honest unavailable state, never A's numbers", async () => {
  const { sb, strip, W } = load();
  await settle();
  assert.match(strip.innerHTML, /77°/, "Place A renders its own forecast online");
  assert.match(strip.innerHTML, /Alpha Point/);

  sb.mode = "offline"; sb.navigator.onLine = false;
  sb.SalishHome = B;
  W.refresh();
  assert.doesNotMatch(strip.innerHTML, /77°|23 kt/, "the moment B is chosen, A's numbers are gone");
  await settle();
  assert.doesNotMatch(strip.innerHTML, /77°|23 kt|Alpha Point/, "B offline with nothing saved for B must not show A's weather");
  assert.match(strip.innerHTML, /Forecast unavailable/);
  assert.equal(W.day().place, "Bravo Harbor");
  assert.equal(W.day().hi, undefined, "Home's weather line gets no A high under B");

  // Back to A, still offline: A's own saved reading is honest to show, marked offline.
  sb.SalishHome = A;
  W.refresh();
  await settle();
  assert.match(strip.innerHTML, /77°/, "A gets back its own saved reading");
  assert.match(strip.innerHTML, /Offline/);
});

test("changing place aborts the old place's in-flight requests", async () => {
  const { sb, requests, W } = load();
  sb.mode = "hang";
  await settle();
  const aReqs = requests.filter((r) => r.url.includes("/points/47.6000,-122.4000"));
  assert.ok(aReqs.length, "A's points request is in flight");
  assert.equal(aReqs[0].sig.aborted, false);
  sb.SalishHome = B;
  W.refresh();
  await tick();
  assert.equal(aReqs[0].sig.aborted, true, "A's request is aborted when B is chosen, not left to finish");
});

// Outside NWS coverage (CODEX-REVIEW on #236): leaving A for a centre the strip does not cover must not keep A's reading.
const OUTSIDE = { lat: 47, lng: -126.5 };
function assertUnverified(strip, W) {
  assert.doesNotMatch(strip.innerHTML, /77°|23 kt|PZZ135|No NWS marine warnings|Alpha Point/, "no A forecast or A warning status outside coverage");
  assert.match(strip.innerHTML, /Marine warnings unavailable/);
  assert.match(strip.innerHTML, /Forecast unavailable/);
  const day = W.day();
  assert.ok(day, "Home gets an honest day, not A's");
  assert.equal(day.hi, undefined);
  assert.equal(day.wlo, undefined);
  assert.equal(day.degraded, true);
  assert.equal(day.alertsFailed, true);
}

test("A online, then a centre outside NWS coverage: A's forecast and warnings are cleared", async () => {
  const { sb, strip, W } = load();
  await settle();
  assert.match(strip.innerHTML, /77°/);
  sb.SalishHome = null; sb.center = OUTSIDE;
  W.refresh();
  await settle();
  assertUnverified(strip, W);
});

test("pending A, then a centre outside coverage: A's request is aborted and its late answer is dropped", async () => {
  const { sb, strip, requests, W } = load();
  sb.mode = "hang";
  await settle();
  const aReq = requests.find((r) => r.url.includes("/points/47.6000,-122.4000"));
  assert.ok(aReq && !aReq.sig.aborted, "A's points request is in flight");
  sb.SalishHome = null; sb.center = OUTSIDE;
  W.refresh();
  await settle();
  assert.equal(aReq.sig.aborted, true, "leaving coverage aborts A's in-flight request");
  assertUnverified(strip, W);
});

test("A, then outside coverage, then back to A: A gets its own forecast again", async () => {
  const { sb, strip, W } = load();
  await settle();
  sb.SalishHome = null; sb.center = OUTSIDE;
  W.refresh();
  await settle();
  assertUnverified(strip, W);
  sb.SalishHome = A; sb.center = null;
  W.refresh();
  await settle();
  assert.match(strip.innerHTML, /77°/);
  assert.match(strip.innerHTML, /Alpha Point/);
  assert.equal(W.day().hi, 77);
});

// CODEX-REVIEW on #236: home station kept, map centre panned outside coverage. The name and the wind reading follow
// the centre update() resolved, not the home station. Synthetic stations only.
test("home kept, centre outside coverage: A's name and A's nearby wind drop; a reading near the centre still shows", async () => {
  const obsAt = new Date(Date.now() - 10 * 60000).toISOString();
  const { sb, strip, W } = load({ stale_after_h: 2, stations: {
    A_OBS: { name: "Alpha Buoy", lat: 47.6, lon: -122.4, status: "ok", observed_utc: obsAt, wind_dir_deg: 200, wind_kt: 31 },
    FAR_OBS: { name: "Offshore Buoy", lat: 47.05, lon: -126.45, status: "ok", observed_utc: obsAt, wind_dir_deg: 270, wind_kt: 14 }
  } });
  await settle();
  assert.match(strip.innerHTML, /31 kt/, "A shows its own nearby wind reading");
  sb.center = OUTSIDE; // SalishHome stays A
  W.refresh();
  await settle();
  assertUnverified(strip, W);
  assert.doesNotMatch(strip.innerHTML, /31 kt|A_OBS/, "A's wind reading is not shown for the far centre");
  assert.doesNotMatch(strip.getAttribute("aria-label"), /31 kt|A_OBS|Alpha/);
  assert.notEqual(W.day().place, "Alpha Point");
  assert.match(strip.innerHTML, /14 kt/, "a real reading near the new centre still shows");
  assert.match(strip.getAttribute("aria-label"), /FAR_OBS/);
});

// CODEX-REVIEW on #236 (3): screen readers hear the new place too, and pins never reach NWS.
test("aria-label drops A while B loads and in Canadian waters; online out of coverage is not 'Offline'", async () => {
  const { sb, strip, W } = load();
  await settle();
  assert.match(strip.getAttribute("aria-label"), /Alpha Point|PZZ135/, "A's label is announced for A");
  const noA = (why) => assert.doesNotMatch(strip.getAttribute("aria-label"), /Alpha|PZZ135|23 kt/, why);

  sb.mode = "hang"; sb.center = { lat: 48.5, lng: -123.0 }; // B, still loading
  W.refresh();
  assert.equal(strip.getAttribute("aria-label"), "Checking weather and marine warnings for this location");
  noA("waiting for B");

  sb.mode = "online"; sb.center = { lat: 48.6, lng: -123.5 }; // Canadian waters, home kept as A
  W.refresh();
  await settle();
  assert.match(strip.innerHTML, /Canadian waters/);
  assert.equal(strip.getAttribute("aria-label"), "Canadian waters · no NWS forecast");
  noA("Canadian waters");

  sb.center = OUTSIDE; // online, outside coverage
  W.refresh();
  await settle();
  assert.doesNotMatch(strip.innerHTML + strip.getAttribute("aria-label"), /Offline/, "online is not called offline");
});

test("waypoint cards (dropped or saved pins) send no coordinates to NWS; station cards still do", async () => {
  const { sb, requests } = load();
  await settle();
  const card = (pin) => {
    const body = { querySelector: () => null, appendChild() {}, insertBefore() {} };
    return { querySelector: (q) => (q === ".wp-top" ? (pin ? {} : null) : q === ".body" ? body : null) };
  };
  const pts = (lat) => requests.filter((r) => r.url.startsWith(API + "/points/" + lat)).length;
  sb.listeners["salish:card"]({ detail: { el: card(true), lat: 47.12345, lon: -122.54321 } });
  await settle();
  assert.equal(pts("47.12"), 0, "a pin's exact spot is never sent to api.weather.gov");
  sb.listeners["salish:card"]({ detail: { el: card(false), lat: 47.2, lon: -122.5 } });
  await settle();
  assert.ok(pts("47.2000") > 0, "a public station card still gets its NWS forecast");
});

test("moveend without station data immediately drops the previous zone before the debounce", async () => {
  const { sb, strip, requests, W } = load();
  await settle();
  assert.match(strip.innerHTML, /Alpha Point/);
  sb.SalishHome = null;
  sb.center = { lat: 46.85, lng: -124.55 };
  const n = requests.length;
  sb.listeners.moveend();
  assert.equal(requests.length, n, "no immediate fetch on pan");
  assert.doesNotMatch(strip.innerHTML, /Alpha Point|PZZ135|77°/);
  assert.equal(W.day(), null);
  sb.center = { lat: 46.813, lng: -126.512 };
  sb.listeners.moveend();
  assert.match(strip.innerHTML, /Marine warnings unavailable/);
  assert.doesNotMatch(strip.innerHTML, /Alpha Point|PZZ135|77°/);
  assert.equal(requests.length, n);
});

test("animated movement invalidates on the first new cell, without a fetch per frame", async () => {
  const { sb, strip, requests, W } = load();
  await settle();
  let notice;
  sb.dispatchEvent = (e) => { if (e.type === "salish:weather") notice = e.detail; };
  const n = requests.length;
  sb.listeners.move();
  assert.match(strip.innerHTML, /Alpha Point/);
  assert.equal(notice, undefined);
  sb.SalishHome = null;
  for (const lng of [-124.55, -125.25, -126.512]) {
    sb.center = { lat: 46.813, lng };
    sb.listeners.move();
    assert.doesNotMatch(strip.innerHTML, /Alpha Point|PZZ135|77°/);
    assert.equal(W.day(), null);
    assert.equal(notice.alertsFailed, true, "alerts row must also drop its previous reading");
    assert.equal(notice.alerts.length, 0);
  }
  sb.listeners.moveend();
  assert.match(strip.innerHTML, /Marine warnings unavailable/);
  assert.equal(requests.length, n);
});

// Point Grenville. NOAA coastal marine layer 5, queried 2026-12-28.
// A and B cross PZZ156 -> PZZ153 in a common 47.3,-124.5 bucket.
// C keeps B's zone. Grid IDs, station, forecasts and alerts are synthetic.
const south = { lat: 47.28, lng: -124.47 }, north = { lat: 47.32, lng: -124.47 };
const control = { lat: 47.33, lng: -124.47 };
const nearby = { id: "TEST", name: "South home", lat: south.lat, lon: south.lng };
function coast(url) {
  if (url.startsWith(API + "/points/")) {
    const lat = +url.split("/").pop().split(",")[0];
    const isNorth = lat >= 47.32;
    return { properties: { gridId: "SEW", gridX: 1, gridY: 2, forecastGridData: "coastal-grid",
      forecastZone: API + "/zones/forecast/" + (isNorth ? "PZZ153" : "PZZ156") } };
  }
  if (url === "coastal-grid") return gridA();
  if (url.endsWith("/alerts/active/zone/PZZ153")) return { features: [
    { properties: { status: "Actual", event: "Gale Warning", ends: new Date(Date.now() + 3600000).toISOString() } }
  ] };
}
function assertNorth(f) {
  assert.match(f.strip.innerHTML, /Gale Warning/);
  assert.doesNotMatch(f.strip.innerHTML + f.strip.getAttribute("aria-label"), /No NWS|PZZ156|South home/);
  assert.equal(f.W.day().alerts.length, 1);
}
test("cold B and C follow each exact point even when the nearest station remains A", async () => {
  for (const center of [north, control]) {
    const f = load(null, { center, home: nearby, reply: coast });
    await settle();
    assertNorth(f);
    const exact = center.lat.toFixed(4) + ",-124.4700";
    assert.ok(f.requests.some(r => r.url.endsWith("/points/" + exact)));
    assert.ok(f.requests.some(r => r.url.endsWith("/alerts/active?point=" + exact)));
    assert.ok(f.requests.some(r => r.url.endsWith("/alerts/active/zone/PZZ153")));
    assert.ok(!f.requests.some(r => /PZZ156|47\.3000,-124\.5000/.test(r.url)));
  }
});

test("same-cell A -> B -> C -> A invalidates immediately and resolves one point after each pan", async () => {
  const f = load(null, { center: south, home: null, reply: coast });
  await settle();
  assert.match(f.strip.innerHTML, /PZZ156/);
  const updates = [];
  f.sb.dispatchEvent = event => { if (event.type === "salish:weather") updates.push(event.detail); };
  for (const center of [north, control, south]) {
    const n = f.requests.length;
    f.sb.center = center;
    f.sb.listeners.move();
    assert.equal(f.W.day(), null);
    assert.equal(updates.at(-1).alertsFailed, true);
    assert.equal(updates.at(-1).alerts.length, 0);
    assert.doesNotMatch(f.strip.innerHTML, /PZZ156|No NWS|Gale Warning/);
    f.sb.listeners.moveend();
    assert.equal(f.requests.length, n);
    await new Promise(resolve => setTimeout(resolve, 670));
    if (center === south) assert.match(f.strip.innerHTML, /PZZ156/);
    else assertNorth(f);
  }
  assert.equal(f.requests.filter(r => r.url.includes("/points/")).length, 3);
});

test("offline point lookup cannot reuse another pin's strip, even with one grid and station", async () => {
  const opts = { home: nearby, reply: coast, store: new Map() };
  const f = load(null, { ...opts, center: south });
  await settle();
  assert.match(f.strip.innerHTML, /PZZ156/);
  const miss = load(null, { ...opts, center: north, offline: true });
  await settle();
  assertUnverified(miss.strip, miss.W);
  assert.doesNotMatch(miss.strip.innerHTML, /PZZ156|South home/);
  const online = load(null, { ...opts, center: north });
  await settle();
  assertNorth(online);
  const ids = Object.keys(JSON.parse(opts.store.get("st-wx-last-v2")));
  assert.ok(ids.includes("TEST@47.2800,-124.4700|SEW/1,2|PZZ156"));
  assert.ok(ids.includes("TEST@47.3200,-124.4700|SEW/1,2|PZZ153"));
  const cached = load(null, { ...opts, center: north, offline: true });
  await settle();
  assertNorth(cached);
  assert.match(cached.strip.innerHTML, /Offline/);
  assert.equal(cached.W.day().alertsCurrent, false);
});

test("failed exact point never borrows the nearby station, even while it is cached", async () => {
  const f = load(null, { center: south, home: nearby, reply: coast });
  await settle();
  f.sb.mode = "offline";
  f.sb.center = north;
  f.W.refresh();
  await settle();
  assertUnverified(f.strip, f.W);
  assert.doesNotMatch(f.strip.innerHTML, /PZZ156|South home/);
});

test("a private waypoint and GPS recenter never query or persist exact coordinates", async () => {
  const f = load();
  await settle();
  const n = f.requests.length;
  f.sb.listeners["salish:card"]({detail:{el:{querySelector:q => q === ".wp-top" ? {} : null}, lat:47.12345, lon:-122.54321}});
  f.sb.center = {lat:47.12345, lng:-122.54321};
  f.W.refresh();
  await settle();
  assert.match(f.strip.innerHTML, /private locations/);
  f.sb.SalishGPS = {active: () => true};
  f.sb.center = {lat:47.45678, lng:-122.23456};
  f.W.refresh();
  await settle();
  assert.equal(f.requests.length, n);
  assert.doesNotMatch([...f.store.values()].join(""), /47\.123|47\.456/);
  assert.equal(f.W.day().alertsFailed, true);
});

test("an hourly gap before later Pacific hours is unavailable without suppressing a real warning", async () => {
  const f = load(null, { center: north, home: nearby, reply(url) {
    if (url !== "coastal-grid") return coast(url);
    const grid = gridA();
    grid.properties.windSpeed.values = grid.properties.windSpeed.values.slice(3);
    return grid;
  } });
  await settle();
  assert.match(f.strip.innerHTML, /Current forecast unavailable/);
  assertNorth(f);
  assert.equal(f.W.day().whi, undefined);
});
