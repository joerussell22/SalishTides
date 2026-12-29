// SalishTides EVOLVE R3 — H1 Wind Validation & Recovery regression suite.
// Covers:
// 1. Raw finite >= 0 wind_kt / gust_kt; reject negative (-1), NaN, Infinity, null, string; normalize -0 -> +0; preserve real 0 kt (calm).
// 2. Wall-clock future checks (<= 5m skew allowed; reject +60m with absent OR future generated_utc across weather.js, app.js, home.js).
// 3. Separate warning expiry, daily forecast, and last valid labeled wind fallback on bad wind payload.
// 4. Plain-object feed & stations validation in weather.js (loadWindSnap) AND app.js (fetchWindNoStore & loadMapData);
//    invalid payload or fetch catch sets windDegraded = true, preserves last valid labeled fallback (never LIVE, never wipes markers),
//    and retries cleanly on recovery (online / salish:online).
// 5. Ignore late responses by generation, station, and older observation/generated_utc timestamp.
// 6. Negative / NaN / null wind_dir_deg compass formatting (never "From undefined", "From ", "undefined ", or rotate(NaNdeg)).
// 7. Non-ok station status never mislabeled as "CACHED" or "WIND" when online & uncached (badge "NO DATA").
// 8. Vanished-station open wind card & stale same-station refresh on live_obs.json reload.
// Run: node --test tests/test_r3_h1_wind.mjs
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import vm from "node:vm";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const read = (p) => fs.readFileSync(path.join(ROOT, p), "utf8").replace(/\r\n/g, "\n");
const HOUR = 3600000, MIN = 60000;
const T0 = Date.parse("2026-12-26T18:00:00Z"); // 10:00 AM PT
const iso = (ms) => new Date(ms).toISOString().replace(".000Z", "Z");
const flush = async (n = 8) => { for (let i = 0; i < n; i++) await new Promise((r) => setImmediate(r)); };

function makeFrozenDate(getNow) {
  return class FrozenDate extends Date {
    constructor(...args) {
      if (args.length === 0) super(getNow());
      else super(...args);
    }
    static now() { return getNow(); }
    static parse(s) { return Date.parse(s); }
    static UTC(...args) { return Date.UTC(...args); }
  };
}

function makeFakeEl(tag = "div") {
  const classes = new Set();
  const attrs = new Map();
  const handlers = new Map();
  const el = {
    tagName: tag.toUpperCase(),
    textContent: "",
    innerHTML: "",
    title: "",
    hidden: false,
    checked: false,
    dataset: {},
    style: {},
    children: [],
    classList: {
      add: (...c) => c.forEach((x) => classes.add(x)),
      remove: (...c) => c.forEach((x) => classes.delete(x)),
      toggle: (c, f) => {
        const on = f === undefined ? !classes.has(c) : !!f;
        if (on) classes.add(c); else classes.delete(c);
        return on;
      },
      contains: (c) => classes.has(c)
    },
    setAttribute: (k, v) => {
      attrs.set(k, String(v));
      if (k === "title") el.title = String(v);
    },
    getAttribute: (k) => (attrs.has(k) ? attrs.get(k) : null),
    removeAttribute: (k) => {
      attrs.delete(k);
      if (k === "title") el.title = "";
    },
    addEventListener: (t, fn) => {
      if (!handlers.has(t)) handlers.set(t, []);
      handlers.get(t).push(fn);
    },
    click: () => (handlers.get("click") || []).forEach((fn) => fn({ type: "click", stopPropagation() {}, preventDefault() {} })),
    appendChild: (c) => { el.children.push(c); c.parentNode = el; return c; },
    insertBefore: (c) => { el.children.push(c); c.parentNode = el; return c; },
    querySelector: () => makeFakeEl("button"),
    querySelectorAll: () => [],
    closest: () => null,
    focus: () => {},
    getBoundingClientRect: () => ({ top: 0, bottom: 40, left: 0, right: 360, width: 360, height: 40 })
  };
  return el;
}

function loadWeatherAPI(nowVal = T0) {
  let now = nowVal;
  let online = true;
  const noop = () => {};
  const sb = {
    Date: makeFrozenDate(() => now),
    window: {}, console, URL, AbortController,
    document: {
      documentElement: { classList: { toggle: noop } },
      addEventListener: noop, getElementById: () => null, querySelector: () => null,
      querySelectorAll: () => [], createElement: (t) => makeFakeEl(t),
      head: { appendChild: noop }, body: { appendChild: noop }
    },
    navigator: { get onLine() { return online; } },
    localStorage: { getItem: () => null, setItem: noop },
    location: { href: "https://example.test/" },
    CustomEvent: class { constructor(t, i) { this.type = t; this.detail = i && i.detail; } },
    Event: class { constructor(t) { this.type = t; } },
    setTimeout: () => 0, clearTimeout: noop, setInterval: () => 0, clearInterval: noop
  };
  sb.window = sb; sb.window.addEventListener = noop; sb.window.dispatchEvent = noop;
  vm.runInNewContext(read("site/time.js"), sb, { filename: "site/time.js" });
  vm.runInNewContext(read("site/weather.js"), sb, { filename: "site/weather.js" });
  return { W: sb.SalishWeather, setNow: (v) => { now = v; }, setOnline: (v) => { online = v; } };
}

function loadHomeAPI() {
  const noop = () => {};
  const sb = { document: { querySelector: () => null }, console, URLSearchParams };
  sb.window = sb; sb.window.addEventListener = noop;
  vm.runInNewContext(read("site/home.js"), sb, { filename: "site/home.js" });
  return sb.SalishPulse;
}

function runMountWind(feed, { now = T0, withWeather = true, online = true } = {}) {
  const appJs = read("site/app.js");
  const compassFn = appJs.slice(appJs.indexOf("  function compass("), appJs.indexOf("  function inWords("));
  const mountWindSrc = appJs.slice(appJs.indexOf("  function mountWind(obs) {"), appJs.indexOf("  // ---- moon"));
  const wx = withWeather ? loadWeatherAPI(now) : null;
  if (wx) wx.setOnline(online);
  const made = [], cards = [];
  const ctx = {
    HOUR, Date: makeFrozenDate(() => now), Math, Object, Number, Array, isFinite, console,
    COMPASS: ["N", "NNE", "NE", "ENE", "E", "ESE", "SE", "SSE", "S", "SSW", "SW", "WSW", "W", "WNW", "NW", "NNW"],
    window: wx ? { SalishWeather: wx.W } : {},
    navigator: { onLine: online },
    document: { createElement: () => { const e = makeFakeEl("button"); made.push(e); return e; } },
    maplibregl: { Marker: class { setLngLat() { return this; } addTo() { return this; } remove() {} } },
    map: {}, groups: { wind: { items: [] } },
    arrow: (d) => `<svg data-rot="${d}"></svg>`,
    phraseHeadline: (p) => p.join(", "),
    esc: (s) => String(s == null ? "" : s),
    pt: (s) => String(s),
    hero: (lat, lon, kind, badge, name) => `<div data-badge="${badge}">${name}</div>`,
    safetyHTML: () => "",
    openCard(html) { cards.push(html); }
  };
  vm.runInNewContext(compassFn + "\n" + mountWindSrc + "\nthis.mountWind = mountWind; this.compass = compass;", ctx);
  ctx.mountWind(feed);
  made.forEach((m) => m.click());
  return { made, cards, items: ctx.groups.wind.items, compass: ctx.compass };
}

function makeAppHarness(fetchImpl, nowVal = T0) {
  let now = nowVal;
  let online = true;
  const appJs = read("site/app.js");
  const block = (s, e) => {
    const i = appJs.indexOf(s), j = appJs.indexOf(e, i);
    assert.ok(i >= 0 && j > i, "anchor: " + s);
    return appJs.slice(i, j);
  };
  const events = new EventTarget();
  const intervals = [];
  const cardEl = makeFakeEl("aside"); cardEl.hidden = true;
  const windBox = makeFakeEl("input"); windBox.checked = true;
  const fetchCalls = [];
  const ctx = {
    HOUR, Date: makeFrozenDate(() => now), Math, Object, Number, Array, isFinite, console, URL, Event, CustomEvent, AbortController,
    COMPASS: ["N", "NNE", "NE", "ENE", "E", "ESE", "SE", "SSE", "S", "SSW", "SW", "WSW", "W", "WNW", "NW", "NNW"],
    setTimeout: () => 0, clearTimeout: () => {},
    setInterval: (fn, ms) => { intervals.push({ fn, ms }); return intervals.length; },
    clearInterval: () => {},
    location: new URL("https://site.test/map"),
    navigator: { get onLine() { return online; } },
    localStorage: { getItem: () => null, setItem: () => {} },
    addEventListener: events.addEventListener.bind(events),
    dispatchEvent: events.dispatchEvent.bind(events),
    fetch: (url, opts) => {
      fetchCalls.push({ url: String(url), opts });
      return fetchImpl(String(url), opts);
    },
    document: {
      hidden: false, documentElement: { classList: { toggle: () => {} } },
      addEventListener: events.addEventListener.bind(events),
      getElementById: (id) => (id === "card" ? cardEl : null),
      querySelector: (s) => (s === 'input[data-layer="wind"]' ? windBox : null),
      querySelectorAll: () => [], createElement: (t) => makeFakeEl(t),
      head: { appendChild: () => {} }, body: { appendChild: () => {}, classList: { add: () => {}, remove: () => {} } }
    },
    map: { getCenter: () => ({ lat: 47.76, lng: -122.40 }), on: events.addEventListener.bind(events) },
    maplibregl: { Marker: class { setLngLat() { return this; } addTo() { return this; } remove() { this.removed = true; } }, LngLat: { convert: (ll) => ({ lng: ll[0], lat: ll[1] }) } },
    groups: { currents: { items: [] }, wind: { items: [], obs: null } },
    markers: { currents: [], wind: [] },
    currentEls: {}, predData: null, bootData: null, bootStale: false, openCurrent: null, openWind: null,
    card: cardEl, cardLngLat: null, activeCardRef: null, opening: null,
    waterPoint: () => ({ lat: 47.76, lon: -122.40 }),
    markFirstPaint() {}, paintTideAnswer() {}, paintHome() {}, paintMarker() {}, recluster() {},
    SalishStationAffinity: { build: (a) => a },
    arrow: (d) => `<svg data-rot="${d}"></svg>`,
    phraseHeadline: (p) => p.join(", "),
    esc: (s) => String(s == null ? "" : s),
    pt: (s) => ctx.SalishTime ? ctx.SalishTime.clock(Date.parse(s)) : String(s),
    hero: (lat, lon, kind, badge, name) => `<div data-badge="${badge}">${name}</div>`,
    safetyHTML: () => "",
    mountCardChrome(html) { cardEl.innerHTML = html; },
    openCard(html, lngLat) {
      ctx.openCurrent = null;
      ctx.openWind = null;
      ctx.cardLngLat = lngLat ? { lng: lngLat[0], lat: lngLat[1] } : null;
      cardEl.innerHTML = html;
      cardEl.hidden = false;
    },
    setGroup(name, on) { if (name === "wind" && on && ctx.groups.wind.obs) ctx.mountWind(ctx.groups.wind.obs); }
  };
  ctx.window = ctx;
  vm.createContext(ctx);
  vm.runInContext(read("site/time.js"), ctx, { filename: "site/time.js" });
  vm.runInContext(read("site/weather.js"), ctx, { filename: "site/weather.js" });
  const appCode =
    block("  function compass(", "  function inWords(") +
    block("  function getJSON(", "  var bootData =") +
    "var isDragging = false;\nfunction refreshAlertsRow() {}\nfunction invalidateMovedAlerts() {}\nfunction paintBoot() {}\nfunction renderAlertsRow() {}\nfunction addCurrents() {}\nfunction refreshCurrentCard() {}\n" +
    block("  // ---- wind (markers mount only while Layers > Live wind is on) ----", "  // ---- moon (approximate") +
    block('  map.on("move", function () { if (!isDragging) invalidateMovedAlerts(); });', "  // First paint: tiny boot.json") +
    block("  // First paint: tiny boot.json", '  card.addEventListener("click"') +
    "\nthis.getWindDegraded = () => windDegraded;";
  vm.runInContext(appCode, ctx, { filename: "site/app.js" });
  return { ctx, events, intervals, cardEl, fetchCalls, setOnline: (v) => { online = v; }, setNow: (v) => { now = v; } };
}

async function makeWeatherHarness({ windResponder, alertsReply, nowVal = T0 } = {}) {
  let now = nowVal;
  let online = true;
  const events = new EventTarget();
  const intervals = [];
  const store = new Map();
  const stripEl = makeFakeEl("button"); stripEl.id = "wxStrip";
  let panelEl = null;
  const bodyEl = makeFakeEl("body");
  const origAppend = bodyEl.appendChild.bind(bodyEl);
  bodyEl.appendChild = (ch) => { if (ch.id === "wxPanel") panelEl = ch; return origAppend(ch); };

  const makeGrid = () => {
    const vals = [];
    for (let h = -2; h < 24; h++) vals.push({ validTime: iso(T0 + h * HOUR) + "/PT1H", value: 18 });
    return {
      properties: {
        updateTime: iso(T0 - 15 * MIN),
        windSpeed: { uom: "wmoUnit:kn", values: vals },
        windGust: { uom: "wmoUnit:kn", values: [] },
        windDirection: { values: vals.map((v) => ({ validTime: v.validTime, value: 180 })) },
        probabilityOfPrecipitation: { values: vals.map((v) => ({ validTime: v.validTime, value: 30 })) },
        temperature: { values: vals.map((v) => ({ validTime: v.validTime, value: 10 })) },
        maxTemperature: { values: vals.map((v) => ({ validTime: v.validTime, value: 12 })) },
        minTemperature: { values: vals.map((v) => ({ validTime: v.validTime, value: 6 })) },
        skyCover: { values: vals.map((v) => ({ validTime: v.validTime, value: 50 })) },
        waveHeight: { values: [] }, weather: { values: [] }
      }
    };
  };

  const sb = {
    Date: makeFrozenDate(() => now),
    URL, Event, CustomEvent, AbortController,
    location: new URL("https://site.test/map"),
    navigator: { get onLine() { return online; } },
    localStorage: { getItem: (k) => (store.has(k) ? store.get(k) : null), setItem: (k, v) => store.set(k, String(v)) },
    addEventListener: events.addEventListener.bind(events),
    dispatchEvent: events.dispatchEvent.bind(events),
    setTimeout: () => 0, clearTimeout: () => {},
    setInterval: (fn, ms) => { intervals.push({ fn, ms }); return intervals.length; },
    clearInterval: () => {},
    requestAnimationFrame: (fn) => fn(),
    SalishReady: true,
    SalishMap: { getCenter: () => ({ lat: 47.76, lng: -122.40 }), on: () => {} },
    document: {
      hidden: false, documentElement: { classList: { toggle: () => {} } },
      addEventListener: events.addEventListener.bind(events),
      getElementById: (id) => (id === "wxStrip" ? stripEl : id === "wxPanel" ? panelEl : null),
      querySelector: () => null, querySelectorAll: () => [],
      createElement: (t) => makeFakeEl(t),
      head: makeFakeEl("head"), body: bodyEl
    },
    fetch: (url) => {
      const u = String(url);
      if (u.includes("live_obs.json")) return windResponder();
      if (u.includes("/points/")) return Promise.resolve({
        ok: true, status: 200, headers: { get: () => null },
        json: async () => ({
          properties: {
            gridId: "SEW", gridX: 120, gridY: 70,
            forecastGridData: "https://api.weather.gov/gridpoints/SEW/120,70",
            forecastZone: "https://api.weather.gov/zones/forecast/PZZ135",
            relativeLocation: { properties: { city: "Edmonds" } }
          }
        })
      });
      if (u.includes("/gridpoints/")) return Promise.resolve({ ok: true, status: 200, headers: { get: () => null }, json: async () => makeGrid() });
      if (u.includes("/zones/forecast/PZZ135/forecast")) return Promise.resolve({ ok: true, status: 200, headers: { get: () => null }, json: async () => ({ properties: { periods: [] } }) });
      if (u.includes("/zones/forecast/PZZ135")) return Promise.resolve({ ok: true, status: 200, headers: { get: () => null }, json: async () => ({ properties: { name: "Puget Sound" } }) });
      if (u.includes("/alerts/active")) return Promise.resolve({ ok: true, status: 200, headers: { get: () => null }, json: async () => (alertsReply ? alertsReply(u) : { features: [] }) });
      return Promise.reject(new Error("unexpected " + u));
    },
    console
  };
  sb.window = sb;
  vm.createContext(sb);
  vm.runInNewContext(read("site/time.js"), sb, { filename: "site/time.js" });
  vm.runInNewContext(read("site/weather.js"), sb, { filename: "site/weather.js" });
  await flush(10);
  return { sb, events, intervals, stripEl, getPanel: () => panelEl, setNow: (v) => { now = v; }, setOnline: (v) => { online = v; } };
}

// =========================================================================
// 1. Negative wind rejection, -0 -> +0 normalization, and real 0 kt calm control
// =========================================================================
test("H1-1/2: reject negative/NaN/non-number wind_kt & gust_kt, normalize -0 to +0, preserve real 0 kt calm across weather, app, and home", () => {
  const { W } = loadWeatherAPI(T0);
  const P = loadHomeAPI();

  // Negative controls: real 0 kt (calm) and -0 kt (normalized to +0) MUST remain valid and LIVE!
  for (const calmKt of [0, -0]) {
    const st = { name: "Point Wells", lat: 47.761, lon: -122.397, status: "ok", observed_utc: iso(T0 - 10 * MIN), wind_dir_deg: 180, wind_kt: calmKt, gust_kt: calmKt };
    const feed = { stale_after_h: 2, generated_utc: iso(T0 - 5 * MIN), stations: { "46120": st } };

    const picked = W.pickWindObs(feed, 47.76, -122.40, T0);
    assert.ok(picked, "calm wind must be picked");
    assert.equal(Object.is(picked.wind_kt, 0), true, "wind_kt must be +0, never -0");
    assert.equal(Object.is(picked.gust_kt, 0), true, "gust_kt must be +0, never -0");
    assert.equal(picked.stale, false);

    const mk = W.windMarkerState(feed, st, T0);
    assert.equal(mk.live, true);
    assert.equal(mk.badge, "WIND");

    const html = W.windObsHTML(picked);
    assert.equal(html.live, true);
    assert.match(html.text, /^S 0 kt \(/);
    assert.doesNotMatch(html.text, /-0/);

    const appR = runMountWind(feed);
    assert.equal(appR.made[0].classList.contains("none"), false);
    assert.match(appR.cards[0], /data-badge="WIND"/);
    assert.match(appR.cards[0], /From S, 0 kt/);
    assert.doesNotMatch(appR.cards[0], /-0/);

    const homeR = P.wind({ wind: { status: "ok", dir_deg: 180, kt: calmKt, observed_utc: iso(T0 - 10 * MIN), stale_after_h: 2 } }, T0, T0 - 5 * MIN);
    assert.deepEqual(JSON.parse(JSON.stringify(homeR)), { text: "S 0 kt" });
  }

  // Negative and invalid wind speeds MUST be rejected everywhere
  for (const badKt of [-1, -0.1, -25, NaN, Infinity, -Infinity, null, undefined, "", "10"]) {
    const st = { name: "Point Wells", lat: 47.761, lon: -122.397, status: "ok", observed_utc: iso(T0 - 10 * MIN), wind_dir_deg: 180, wind_kt: badKt, gust_kt: -5 };
    const feed = { stale_after_h: 2, generated_utc: iso(T0 - 5 * MIN), stations: { "46120": st } };

    assert.equal(W.pickWindObs(feed, 47.76, -122.40, T0), null, "pickWindObs rejects wind_kt=" + String(badKt));
    const mk = W.windMarkerState(feed, st, T0);
    assert.equal(mk.live, false);
    assert.equal(mk.fresh, false);
    assert.equal(mk.badge, "NO DATA");

    const html = W.windObsHTML({ id: "46120", name: "Point Wells", wind_kt: badKt, gust_kt: -5, wind_dir_deg: 180, obsMs: T0 - 10 * MIN, ageMs: 10 * MIN, stale: false });
    assert.equal(html.live, false);
    assert.equal(html.html, "");

    const appR = runMountWind(feed);
    assert.equal(appR.made[0].classList.contains("none"), true);
    assert.match(appR.cards[0], /data-badge="NO DATA"/);
    assert.match(appR.cards[0], /Wind reading unavailable/);
    assert.doesNotMatch(appR.cards[0], /Observed |-1 kt|-5 kt/);

    const homeR = P.wind({ wind: { status: "ok", dir_deg: 180, kt: badKt, observed_utc: iso(T0 - 10 * MIN), stale_after_h: 2 } }, T0, T0 - 5 * MIN);
    assert.equal(homeR, null, "home wind rejects kt=" + String(badKt));
  }

  // Negative gust with valid positive wind_kt must be stripped (never "gusts -5 kt")
  const validWindNegGust = {
    stale_after_h: 2, generated_utc: iso(T0 - 5 * MIN),
    stations: { "46120": { name: "Point Wells", lat: 47.761, lon: -122.397, status: "ok", observed_utc: iso(T0 - 10 * MIN), wind_dir_deg: 180, wind_kt: 12, gust_kt: -5 } }
  };
  assert.equal(W.pickWindObs(validWindNegGust, 47.76, -122.40, T0).gust_kt, null);
  const ngApp = runMountWind(validWindNegGust);
  assert.doesNotMatch(ngApp.cards[0], /gusts/i);
  assert.match(ngApp.cards[0], /From S, 12 kt/);
});

// =========================================================================
// 2. Wall-clock future checks: <= 5m allowed; +60m rejected with absent OR future build
// =========================================================================
test("H1-1/3: +60min future observations rejected with absent OR future generated_utc; <= 5m device drift allowed", () => {
  const { W } = loadWeatherAPI(T0);
  const P = loadHomeAPI();

  // Positive control: +5m drift with absent generated_utc is allowed (<= 5m tolerance)
  const drift5St = { name: "Point Wells", lat: 47.761, lon: -122.397, status: "ok", observed_utc: iso(T0 + 5 * MIN), wind_dir_deg: 180, wind_kt: 12 };
  const drift5Feed = { stale_after_h: 2, stations: { "46120": drift5St } };
  const driftPicked = W.pickWindObs(drift5Feed, 47.76, -122.40, T0);
  assert.ok(driftPicked && driftPicked.stale === false, "+5m drift with absent build stays fresh");
  assert.equal(W.windMarkerState(drift5Feed, drift5St, T0).live, true);
  assert.deepEqual(JSON.parse(JSON.stringify(P.wind({ wind: { status: "ok", dir_deg: 180, kt: 12, observed_utc: iso(T0 + 5 * MIN), stale_after_h: 2 } }, T0))), { text: "S 12 kt" });

  // Atlas failure cases: +60min future with absent generated_utc AND +60min with +65min future generated_utc
  for (const [label, genUtc] of [["absent generated_utc", undefined], ["future generated_utc (+65m)", iso(T0 + 65 * MIN)]]) {
    const st = { name: "Point Wells", lat: 47.761, lon: -122.397, status: "ok", observed_utc: iso(T0 + 60 * MIN), wind_dir_deg: 180, wind_kt: 12 };
    const feed = genUtc ? { stale_after_h: 2, generated_utc: genUtc, stations: { "46120": st } } : { stale_after_h: 2, stations: { "46120": st } };

    assert.equal(W.pickWindObs(feed, 47.76, -122.40, T0), null, `pickWindObs rejects +60m (${label})`);
    const mk = W.windMarkerState(feed, st, T0);
    assert.equal(mk.live, false, `windMarkerState.live=false for +60m (${label})`);
    assert.equal(mk.fresh, false, `windMarkerState.fresh=false for +60m (${label})`);
    assert.notEqual(mk.badge, "WIND", `badge not WIND for +60m (${label})`);

    const html = W.windObsHTML({ id: "46120", name: "Point Wells", wind_kt: 12, wind_dir_deg: 180, obsMs: T0 + 60 * MIN, ageMs: 0, stale: false });
    assert.equal(html.live, false, `windObsHTML rejects +60m directly (${label})`);
    assert.equal(html.html, "");

    const appR = runMountWind(feed);
    assert.equal(appR.made[0].classList.contains("none"), true, `app marker none for +60m (${label})`);
    assert.match(appR.made[0].getAttribute("aria-label"), /live wind unavailable/);
    assert.doesNotMatch(appR.cards[0], /data-badge="WIND"|Observed /);

    const homeR = P.wind({ wind: { status: "ok", dir_deg: 180, kt: 12, observed_utc: iso(T0 + 60 * MIN), stale_after_h: 2 } }, T0, genUtc ? Date.parse(genUtc) : undefined);
    assert.equal(homeR, null, `home wind rejects +60m (${label})`);
  }

  // Fallback check: when nearest station is +60m future, pickWindObs skips it and picks valid second station
  const mixedFeed = {
    stale_after_h: 2,
    generated_utc: iso(T0 + 65 * MIN),
    stations: {
      NEAR_BAD: { name: "Bad Clock", lat: 47.761, lon: -122.397, status: "ok", observed_utc: iso(T0 + 60 * MIN), wind_dir_deg: 180, wind_kt: 20 },
      GOOD_OK: { name: "West Point", lat: 47.662, lon: -122.435, status: "ok", observed_utc: iso(T0 - 10 * MIN), wind_dir_deg: 200, wind_kt: 11 }
    }
  };
  const fallback = W.pickWindObs(mixedFeed, 47.76, -122.40, T0);
  assert.equal(fallback.id, "GOOD_OK");
  assert.equal(fallback.stale, false);
});

// =========================================================================
// 3. Separate warning expiry, daily forecast, and last valid wind fallback on bad payload
// =========================================================================
test("H1-4/5: bad wind payload in weather.js preserves warning expiry, daily forecast, and labeled wind fallback (never LIVE)", async () => {
  const galeEnd = iso(T0 + 15 * MIN);
  const gale = {
    features: [{
      properties: {
        status: "Actual", event: "Gale Warning",
        sent: iso(T0 - 30 * MIN), onset: iso(T0 - 15 * MIN), ends: galeEnd
      }
    }]
  };
  const goodObs = {
    stale_after_h: 2, generated_utc: iso(T0 - 5 * MIN),
    stations: { "46120": { name: "Point Wells", lat: 47.761, lon: -122.397, status: "ok", observed_utc: iso(T0 - 15 * MIN), wind_dir_deg: 180, wind_kt: 14 } }
  };
  let windResp = () => Promise.resolve({ ok: true, status: 200, headers: { get: () => null }, json: async () => goodObs });
  const h = await makeWeatherHarness({
    windResponder: () => windResp(),
    alertsReply: (u) => (u.includes("/zone/PZZ135") ? gale : { features: [] })
  });

  assert.match(h.stripEl.innerHTML, /Gale Warning/);
  assert.match(h.stripEl.innerHTML, /14 kt/);
  assert.match(h.getPanel().innerHTML, /Live wind:/);
  assert.equal(h.sb.SalishWeather.day().alerts.length, 1);
  assert.equal(h.sb.SalishWeather.day().hi, 54); // 12C -> 54F

  // Now live_obs.json returns malformed payloads ({stations: []}, {}, [], null) on reconnect
  for (const badPayload of [{ stale_after_h: 2, stations: [] }, {}, [], null]) {
    windResp = () => Promise.resolve({ ok: true, status: 200, headers: { get: () => null }, json: async () => badPayload });
    h.events.dispatchEvent(new Event("online"));
    await flush(10);

    // 1. Daily forecast NOT clobbered
    assert.equal(h.sb.SalishWeather.day().hi, 54, "daily forecast high preserved after bad wind payload");
    assert.equal(h.sb.SalishWeather.day().degraded, false, "NWS daily forecast not poisoned by bad wind payload");
    // 2. Active warning NOT clobbered
    assert.match(h.stripEl.innerHTML, /Gale Warning/, "active warning preserved after bad wind payload");
    // 3. Last valid wind fallback preserved and explicitly labeled non-live (NEVER Live wind:)
    assert.match(h.stripEl.innerHTML, /46120/, "last valid wind station preserved");
    assert.match(h.stripEl.innerHTML, /Offline · last obs/, "wind fallback explicitly timestamped non-live");
    assert.doesNotMatch(h.getPanel().innerHTML, /Live wind:/, "panel must NEVER show Live wind on malformed payload");
  }

  // 4. Warning expiry STILL works independently on 60s sweep even while wind is degraded
  const tick60 = h.intervals.find((x) => x.ms === 60000);
  assert.ok(tick60);
  h.setNow(T0 + 20 * MIN);
  tick60.fn();
  assert.doesNotMatch(h.stripEl.innerHTML, /Gale Warning/, "expired warning still purges on time while wind is degraded");

  // 5. Recovery on salish:online with valid live_obs.json restores Live wind
  const recoveredObs = {
    stale_after_h: 2, generated_utc: iso(T0 + 19 * MIN),
    stations: { "46120": { name: "Point Wells", lat: 47.761, lon: -122.397, status: "ok", observed_utc: iso(T0 + 18 * MIN), wind_dir_deg: 200, wind_kt: 19 } }
  };
  windResp = () => Promise.resolve({ ok: true, status: 200, headers: { get: () => null }, json: async () => recoveredObs });
  h.events.dispatchEvent(new Event("salish:online"));
  await flush(10);
  assert.match(h.getPanel().innerHTML, /Live wind:/);
  assert.match(h.stripEl.innerHTML, /19 kt/);
});

// =========================================================================
// 4. app.js fetchWindNoStore & loadMapData: shape validation, catch degradation, fallback preservation, recovery retry
// =========================================================================
test("H1-5: app.js fetchWindNoStore & loadMapData validate plain object + stations, preserve markers on bad payload/catch, and retry on recovery", async () => {
  const goodObs = {
    stale_after_h: 2, generated_utc: iso(T0 - 5 * MIN),
    stations: { "46120": { name: "Point Wells", lat: 47.761, lon: -122.397, status: "ok", observed_utc: iso(T0 - 15 * MIN), wind_dir_deg: 180, wind_kt: 14 } }
  };
  let obsResp = () => Promise.resolve({ ok: true, status: 200, headers: { get: () => null }, json: async () => goodObs });
  const h = makeAppHarness((url) => (
    url.includes("live_obs") ? obsResp() : Promise.resolve({ ok: true, status: 200, headers: { get: () => null }, json: async () => ({ currents: {} }) })
  ));

  h.ctx.loadMapData();
  await flush();
  assert.equal(h.ctx.groups.wind.items.length, 1);
  h.ctx.groups.wind.items[0].el.click();
  assert.match(h.cardEl.innerHTML, /data-badge="WIND"/);

  // loadMapData() fetch catch must set windDegraded=true and preserve markers (never LIVE)
  obsResp = () => Promise.reject(new Error("network fail"));
  h.ctx.loadMapData();
  await flush();
  assert.equal(h.ctx.getWindDegraded(), true, "loadMapData catch sets windDegraded=true");
  assert.equal(h.ctx.groups.wind.items.length, 1, "loadMapData catch preserves markers");
  assert.equal(h.ctx.groups.wind.items[0].el.classList.contains("none"), true);
  assert.match(h.cardEl.innerHTML, /data-badge="OFFLINE"/);
  assert.match(h.cardEl.innerHTML, /Offline · last obs/);

  // Malformed shapes on fetchWindNoStore (via online) AND loadMapData must preserve markers, keep windDegraded=true, and allow retry
  for (const bad of [{}, [], null, { stations: null }, { stations: [] }, { stations: "bad" }]) {
    obsResp = () => Promise.resolve({ ok: true, status: 200, headers: { get: () => null }, json: async () => bad });
    h.events.dispatchEvent(new Event("online"));
    await flush();
    assert.equal(h.ctx.getWindDegraded(), true, "fetchWindNoStore keeps windDegraded=true for " + JSON.stringify(bad));
    assert.equal(h.ctx.groups.wind.items.length, 1, "markers preserved for " + JSON.stringify(bad));
    assert.match(h.cardEl.innerHTML, /data-badge="OFFLINE"/, "card stays labeled OFFLINE, never LIVE");

    h.ctx.loadMapData();
    await flush();
    assert.equal(h.ctx.getWindDegraded(), true, "loadMapData keeps windDegraded=true for " + JSON.stringify(bad));
    assert.equal(h.ctx.groups.wind.items.length, 1);
  }

  // Recovery via salish:online MUST retry live_obs.json (because windDegraded is true) and restore LIVE
  h.fetchCalls.length = 0;
  const freshObs = {
    stale_after_h: 2, generated_utc: iso(T0 - 1 * MIN),
    stations: { "46120": { name: "Point Wells", lat: 47.761, lon: -122.397, status: "ok", observed_utc: iso(T0 - 3 * MIN), wind_dir_deg: 225, wind_kt: 17 } }
  };
  obsResp = () => Promise.resolve({ ok: true, status: 200, headers: { get: () => null }, json: async () => freshObs });
  h.events.dispatchEvent(new Event("salish:online"));
  await flush();
  assert.ok(h.fetchCalls.some((c) => c.url.includes("live_obs") && c.opts && c.opts.cache === "no-store"), "salish:online retries no-store after bad payload");
  assert.equal(h.ctx.getWindDegraded(), false);
  assert.equal(h.ctx.groups.wind.items[0].el.classList.contains("none"), false);
  assert.match(h.cardEl.innerHTML, /data-badge="WIND"/);
  assert.match(h.cardEl.innerHTML, /From SW, 17 kt/);
});

// =========================================================================
// 5. Late responses ignored by generation, station, and observation/generated_utc
// =========================================================================
test("H1-6: late responses ignored by generation, station, and older observation/generated_utc in weather.js and app.js", async () => {
  const newerObs = {
    stale_after_h: 2, generated_utc: iso(T0 - 2 * MIN),
    stations: {
      "46120": { name: "Point Wells", lat: 47.761, lon: -122.397, status: "ok", observed_utc: iso(T0 - 5 * MIN), wind_dir_deg: 180, wind_kt: 22 },
      "WPOW1": { name: "West Point", lat: 47.662, lon: -122.435, status: "ok", observed_utc: iso(T0 - 5 * MIN), wind_dir_deg: 200, wind_kt: 9 }
    }
  };
  const olderObs = {
    stale_after_h: 2, generated_utc: iso(T0 - 30 * MIN),
    stations: {
      "46120": { name: "Point Wells", lat: 47.761, lon: -122.397, status: "ok", observed_utc: iso(T0 - 35 * MIN), wind_dir_deg: 180, wind_kt: 7 }
    }
  };
  const olderSameGenObs = {
    stale_after_h: 2, generated_utc: iso(T0 - 2 * MIN),
    stations: {
      "46120": { name: "Point Wells", lat: 47.761, lon: -122.397, status: "ok", observed_utc: iso(T0 - 25 * MIN), wind_dir_deg: 180, wind_kt: 6 }
    }
  };

  // app.js: older generated_utc & older observation timestamp do not overwrite newer open card,
  // and opening station 46120 is not overwritten by WPOW1
  let appResp = () => Promise.resolve({ ok: true, status: 200, headers: { get: () => null }, json: async () => newerObs });
  const ah = makeAppHarness((url) => (
    url.includes("live_obs") ? appResp() : Promise.resolve({ ok: true, status: 200, headers: { get: () => null }, json: async () => ({ currents: {} }) })
  ));
  ah.ctx.loadMapData();
  await flush();
  ah.ctx.groups.wind.items.find((i) => i.id === "46120").el.click();
  assert.match(ah.cardEl.innerHTML, /22 kt/);

  appResp = () => Promise.resolve({ ok: true, status: 200, headers: { get: () => null }, json: async () => olderObs });
  ah.ctx.loadMapData();
  await flush();
  assert.match(ah.cardEl.innerHTML, /22 kt/, "older generated_utc must not overwrite newer 22 kt");
  assert.doesNotMatch(ah.cardEl.innerHTML, /7 kt/);

  appResp = () => Promise.resolve({ ok: true, status: 200, headers: { get: () => null }, json: async () => olderSameGenObs });
  ah.ctx.loadMapData();
  await flush();
  assert.match(ah.cardEl.innerHTML, /22 kt/, "older observation timestamp must not overwrite newer 22 kt");
  assert.doesNotMatch(ah.cardEl.innerHTML, /6 kt/);

  // Late rejection from an earlier loadMapData generation must NOT poison windDegraded after a newer fetch succeeded
  let rejectOld;
  let call = 0;
  const ah2 = makeAppHarness((url) => {
    if (!url.includes("live_obs")) return Promise.resolve({ ok: true, status: 200, headers: { get: () => null }, json: async () => ({ currents: {} }) });
    call++;
    if (call === 1) return new Promise((_, rej) => { rejectOld = rej; });
    return Promise.resolve({ ok: true, status: 200, headers: { get: () => null }, json: async () => newerObs });
  });
  ah2.ctx.loadMapData();
  ah2.ctx.loadMapData();
  await flush();
  assert.equal(ah2.ctx.getWindDegraded(), false);
  rejectOld(new Error("late failure"));
  await flush();
  assert.equal(ah2.ctx.getWindDegraded(), false, "late rejection from superseded generation must be ignored");

  // weather.js: older generated_utc does not overwrite newer strip wind
  let wxResp = () => Promise.resolve({ ok: true, status: 200, headers: { get: () => null }, json: async () => newerObs });
  const wh = await makeWeatherHarness({ windResponder: () => wxResp() });
  assert.match(wh.stripEl.innerHTML, /22 kt/);
  wxResp = () => Promise.resolve({ ok: true, status: 200, headers: { get: () => null }, json: async () => olderObs });
  wh.events.dispatchEvent(new Event("online"));
  await flush(10);
  assert.match(wh.stripEl.innerHTML, /22 kt/, "weather.js must not regress from 22 kt to older 7 kt");
  assert.doesNotMatch(wh.stripEl.innerHTML, /7 kt/);
});

// =========================================================================
// 6. Negative / NaN / null wind_dir_deg compass formatting
// =========================================================================
test("H1-7a: negative, >360, NaN, and null wind_dir_deg never render 'From undefined', 'From ', 'undefined ', or rotate(NaNdeg)", () => {
  const { W } = loadWeatherAPI(T0);
  const P = loadHomeAPI();

  for (const badDir of [-45, -1, -999, 400, NaN, Infinity, null, undefined, "bad"]) {
    const st = { name: "Point Wells", lat: 47.761, lon: -122.397, status: "ok", observed_utc: iso(T0 - 10 * MIN), wind_dir_deg: badDir, wind_kt: 12 };
    const feed = { stale_after_h: 2, generated_utc: iso(T0 - 5 * MIN), stations: { "46120": st } };

    // app.js marker + card
    const r = runMountWind(feed);
    assert.equal(r.made[0].classList.contains("none"), false, "valid wind speed with missing/bad dir still displays speed");
    assert.doesNotMatch(r.made[0].innerHTML, /NaN|undefined/, "marker SVG never has NaN rotation for dir=" + String(badDir));
    assert.doesNotMatch(r.cards[0], /From undefined|From ,|From\s+<|undefined/i, "card never shows 'From undefined' or 'From ' for dir=" + String(badDir));
    assert.match(r.cards[0], /<div class="big">12 kt<\/div>/);
    const aria = r.made[0].getAttribute("aria-label");
    assert.doesNotMatch(aria, /from undefined|from\s+\d/i, "aria-label never has dangling 'from ' for dir=" + String(badDir));
    assert.match(aria, /Point Wells wind station, 12 kt$/);

    // weather.js pickWindObs + windObsHTML
    const picked = W.pickWindObs(feed, 47.76, -122.40, T0);
    assert.equal(picked.wind_dir_deg, null);
    const wxOut = W.windObsHTML({ id: "46120", name: "Point Wells", wind_kt: 12, wind_dir_deg: badDir, obsMs: T0 - 10 * MIN, ageMs: 10 * MIN, stale: false });
    assert.doesNotMatch(wxOut.text + wxOut.html, /undefined|NaN/i);
    assert.match(wxOut.text, /^12 kt \(/);

    // home.js SalishPulse.wind
    const homeOut = P.wind({ wind: { status: "ok", dir_deg: badDir, kt: 12, observed_utc: iso(T0 - 10 * MIN), stale_after_h: 2 } }, T0, T0 - 5 * MIN);
    assert.deepEqual(JSON.parse(JSON.stringify(homeOut)), { text: "12 kt" });
  }

  // Positive control: 0, -0, 140, 360 compass bearings render properly
  const validSt = { name: "Point Wells", lat: 47.761, lon: -122.397, status: "ok", observed_utc: iso(T0 - 10 * MIN), wind_dir_deg: 360, wind_kt: 12 };
  const vr = runMountWind({ stale_after_h: 2, generated_utc: iso(T0 - 5 * MIN), stations: { "46120": validSt } });
  assert.match(vr.cards[0], /From N, 12 kt/);
  assert.match(vr.made[0].getAttribute("aria-label"), /, from N 12 kt$/);
});

// =========================================================================
// 7. Non-ok station status never mislabeled as "CACHED" or "WIND" when online & uncached
// =========================================================================
test("H1-7b: non-ok status with recent timestamp and numeric wind_kt is labeled NO DATA (never CACHED or WIND) when online & uncached", () => {
  const { W } = loadWeatherAPI(T0);
  for (const badStatus of ["unavailable", "error", "stale", "", null, undefined]) {
    const st = { name: "Point Wells", lat: 47.761, lon: -122.397, status: badStatus, observed_utc: iso(T0 - 10 * MIN), wind_dir_deg: 180, wind_kt: 12 };
    const feed = { stale_after_h: 2, generated_utc: iso(T0 - 5 * MIN), stations: { "46120": st } };

    const mk = W.windMarkerState(feed, st, T0);
    assert.equal(mk.live, false);
    assert.equal(mk.fresh, false);
    assert.equal(mk.badge, "NO DATA", `windMarkerState badge for status=${String(badStatus)} must be NO DATA, not CACHED`);
    assert.equal(mk.statusText, "No live reading");

    // Both with SalishWeather AND with app.js standalone fallback
    for (const withWeather of [true, false]) {
      const r = runMountWind(feed, { withWeather });
      assert.equal(r.made[0].classList.contains("none"), true);
      assert.match(r.cards[0], /data-badge="NO DATA"/, `app card badge (withWeather=${withWeather}) must be NO DATA`);
      assert.doesNotMatch(r.cards[0], /data-badge="(?:CACHED|WIND)"|Observed /);
      assert.match(r.cards[0], /Wind reading unavailable/);
    }
  }
});

// =========================================================================
// 8. Vanished-station open wind card & stale same-station refresh
// =========================================================================
test("H1-8a: vanished-station open wind card drops LIVE and shows unavailable when refreshed live_obs.json omits that station", async () => {
  const obs1 = {
    stale_after_h: 2, generated_utc: iso(T0 - 5 * MIN),
    stations: { "46120": { name: "Point Wells WA", lat: 47.761, lon: -122.397, status: "ok", observed_utc: iso(T0 - 10 * MIN), wind_dir_deg: 180, wind_kt: 14 } }
  };
  const obs2 = {
    stale_after_h: 2, generated_utc: iso(T0 - 1 * MIN),
    stations: { "WPOW1": { name: "West Point", lat: 47.662, lon: -122.435, status: "ok", observed_utc: iso(T0 - 4 * MIN), wind_dir_deg: 200, wind_kt: 9 } }
  };
  let resp = () => Promise.resolve({ ok: true, status: 200, headers: { get: () => null }, json: async () => obs1 });
  const h = makeAppHarness((url) => (
    url.includes("live_obs") ? resp() : Promise.resolve({ ok: true, status: 200, headers: { get: () => null }, json: async () => ({ currents: {} }) })
  ));
  h.ctx.loadMapData();
  await flush();
  h.ctx.groups.wind.items[0].el.click();
  assert.match(h.cardEl.innerHTML, /data-badge="WIND"/);
  assert.match(h.cardEl.innerHTML, /Point Wells WA/);

  // Newer live_obs.json arrives without 46120
  resp = () => Promise.resolve({ ok: true, status: 200, headers: { get: () => null }, json: async () => obs2 });
  h.ctx.loadMapData();
  await flush();
  assert.match(h.cardEl.innerHTML, /data-badge="NO DATA"/, "vanished-station open card updates badge to NO DATA");
  assert.match(h.cardEl.innerHTML, /Wind reading unavailable/);
  assert.match(h.cardEl.innerHTML, /Point Wells WA \(46120\)/);
  assert.doesNotMatch(h.cardEl.innerHTML, /data-badge="WIND"|Observed /);

  // If 46120 returns in a later refresh, open card recovers cleanly
  const obs3 = {
    stale_after_h: 2, generated_utc: iso(T0),
    stations: { "46120": { name: "Point Wells WA", lat: 47.761, lon: -122.397, status: "ok", observed_utc: iso(T0 - 2 * MIN), wind_dir_deg: 270, wind_kt: 11 } }
  };
  resp = () => Promise.resolve({ ok: true, status: 200, headers: { get: () => null }, json: async () => obs3 });
  h.ctx.loadMapData();
  await flush();
  assert.match(h.cardEl.innerHTML, /data-badge="WIND"/);
  assert.match(h.cardEl.innerHTML, /From W, 11 kt/);
});

test("H1-8b: stale same-station refresh updates marker and already-open wind card when station ages past stale_after_h on refresh", async () => {
  const obsFresh = {
    stale_after_h: 2, generated_utc: iso(T0 - 5 * MIN),
    stations: { "46120": { name: "Point Wells WA", lat: 47.761, lon: -122.397, status: "ok", observed_utc: iso(T0 - 15 * MIN), wind_dir_deg: 180, wind_kt: 14 } }
  };
  let resp = () => Promise.resolve({ ok: true, status: 200, headers: { get: () => null }, json: async () => obsFresh });
  const h = makeAppHarness((url) => (
    url.includes("live_obs") ? resp() : Promise.resolve({ ok: true, status: 200, headers: { get: () => null }, json: async () => ({ currents: {} }) })
  ));
  h.ctx.loadMapData();
  await flush();
  h.ctx.groups.wind.items[0].el.click();
  assert.match(h.cardEl.innerHTML, /data-badge="WIND"/);

  // Clock advances 2h10m and a newer build still has the same station's aged observation (now stale)
  const T1 = T0 + 2 * HOUR + 10 * MIN;
  h.setNow(T1);
  const obsSameStationAged = {
    stale_after_h: 2, generated_utc: iso(T1 - 1 * MIN),
    stations: { "46120": { name: "Point Wells WA", lat: 47.761, lon: -122.397, status: "ok", observed_utc: iso(T0 - 15 * MIN), wind_dir_deg: 180, wind_kt: 14 } }
  };
  resp = () => Promise.resolve({ ok: true, status: 200, headers: { get: () => null }, json: async () => obsSameStationAged });
  h.ctx.loadMapData();
  await flush();
  const mkEl = h.ctx.groups.wind.items[0].el;
  assert.equal(mkEl.classList.contains("none"), true, "marker flips to none on stale same-station refresh");
  assert.match(mkEl.getAttribute("aria-label"), /live wind unavailable/);
  assert.match(h.cardEl.innerHTML, /data-badge="STALE"/, "open card flips to STALE on stale same-station refresh");
  assert.match(h.cardEl.innerHTML, /Stale wind reading/);
  assert.doesNotMatch(h.cardEl.innerHTML, /data-badge="WIND"|Observed /);
});

// =========================================================================
// 9. Atlas #37 retest holds: (a) unmountable row, (b) future high-water poisoning & zombie LIVE, (c) per-station regression
// =========================================================================
test("H1-9a (Atlas #37a): unmountable/inadmissible station row (missing coords) invalidates open 22 kt WIND card and stays unavailable 4h later offline", async () => {
  const obs1 = {
    stale_after_h: 2, generated_utc: iso(T0 - 1 * MIN),
    stations: { "46120": { name: "Point Wells", lat: 47.761, lon: -122.397, status: "ok", observed_utc: iso(T0 - 5 * MIN), wind_dir_deg: 180, wind_kt: 22 } }
  };
  let resp = () => Promise.resolve({ ok: true, status: 200, headers: { get: () => null }, json: async () => obs1 });
  const h = makeAppHarness((u) => (
    u.includes("live_obs") ? resp() : Promise.resolve({ ok: true, status: 200, headers: { get: () => null }, json: async () => ({ currents: {} }) })
  ));
  h.ctx.loadMapData();
  await flush();
  h.ctx.groups.wind.items[0].el.click();
  assert.match(h.cardEl.innerHTML, /data-badge="WIND"/);
  assert.match(h.cardEl.innerHTML, /22 kt/);

  // Same station ID arrives unmountable (missing lat/lon) with status:"unavailable"
  const obsUnmountable = {
    stale_after_h: 2, generated_utc: iso(T0),
    stations: { "46120": { status: "unavailable", name: "Point Wells" } }
  };
  resp = () => Promise.resolve({ ok: true, status: 200, headers: { get: () => null }, json: async () => obsUnmountable });
  h.ctx.loadMapData();
  await flush();
  assert.equal(h.ctx.groups.wind.items.length, 0, "unmountable station is not mounted");
  assert.match(h.cardEl.innerHTML, /data-badge="NO DATA"/, "open card must immediately invalidate on unmountable row");
  assert.match(h.cardEl.innerHTML, /Wind reading unavailable/);
  assert.doesNotMatch(h.cardEl.innerHTML, /data-badge="WIND"|22 kt|Observed /);

  // Also test missing coords even when status:"ok" and numeric wind_kt
  const obsMissingCoordsOk = {
    stale_after_h: 2, generated_utc: iso(T0 + 1 * MIN),
    stations: { "46120": { status: "ok", name: "Point Wells", wind_kt: 15, wind_dir_deg: 180, observed_utc: iso(T0) } }
  };
  resp = () => Promise.resolve({ ok: true, status: 200, headers: { get: () => null }, json: async () => obsMissingCoordsOk });
  h.ctx.loadMapData();
  await flush();
  assert.match(h.cardEl.innerHTML, /data-badge="NO DATA"/);
  assert.doesNotMatch(h.cardEl.innerHTML, /data-badge="WIND"|15 kt/);

  // 4 hours later offline: must STILL never say WIND
  h.setNow(T0 + 4 * HOUR);
  h.setOnline(false);
  h.events.dispatchEvent(new Event("offline"));
  assert.match(h.cardEl.innerHTML, /data-badge="NO DATA"/);
  assert.doesNotMatch(h.cardEl.innerHTML, /data-badge="WIND"|22 kt|Observed /);

  // Positive control: station returns with valid coords & fresh reading -> recovers cleanly to WIND
  const TRec = T0 + 4 * HOUR + 2 * MIN;
  h.setNow(TRec);
  h.setOnline(true);
  const obsRecovered = {
    stale_after_h: 2, generated_utc: iso(TRec),
    stations: { "46120": { name: "Point Wells", lat: 47.761, lon: -122.397, status: "ok", observed_utc: iso(TRec - 2 * MIN), wind_dir_deg: 270, wind_kt: 18 } }
  };
  resp = () => Promise.resolve({ ok: true, status: 200, headers: { get: () => null }, json: async () => obsRecovered });
  h.events.dispatchEvent(new Event("online"));
  await flush();
  assert.equal(h.ctx.groups.wind.items.length, 1);
  assert.match(h.cardEl.innerHTML, /data-badge="WIND"/);
  assert.match(h.cardEl.innerHTML, /From W, 18 kt/);
});

test("H1-9b (Atlas #37b): rejected future sample never poisons high-water marks and never becomes LIVE by waiting (weather, app, home)", async () => {
  const futureFeed = {
    stale_after_h: 2, generated_utc: iso(T0 + 15 * MIN),
    stations: { "46120": { name: "Point Wells", lat: 47.761, lon: -122.397, status: "ok", observed_utc: iso(T0 + 10 * MIN), wind_dir_deg: 180, wind_kt: 23 } }
  };
  const validBuildFutureStation = {
    stale_after_h: 2, generated_utc: iso(T0),
    stations: { "46120": { name: "Point Wells", lat: 47.761, lon: -122.397, status: "ok", observed_utc: iso(T0 + 10 * MIN), wind_dir_deg: 180, wind_kt: 23 } }
  };
  const correctedFeed = {
    stale_after_h: 2, generated_utc: iso(T0),
    stations: { "46120": { name: "Point Wells", lat: 47.761, lon: -122.397, status: "ok", observed_utc: iso(T0 - 1 * MIN), wind_dir_deg: 180, wind_kt: 32 } }
  };

  // 1. weather.js: future 10:15/10:10 (23 kt) rejected -> waiting to 10:06 NEVER turns 23 kt LIVE; corrected 10:00/09:59 (32 kt) WINS
  let wxResp = () => Promise.resolve({ ok: true, status: 200, headers: { get: () => null }, json: async () => futureFeed });
  const wh = await makeWeatherHarness({ windResponder: () => wxResp(), nowVal: T0 });
  assert.doesNotMatch(wh.stripEl.innerHTML, /23 kt/);
  assert.doesNotMatch(wh.getPanel().innerHTML, /Live wind:/);
  wh.setNow(T0 + 6 * MIN);
  wh.intervals.find((x) => x.ms === 60000).fn();
  assert.doesNotMatch(wh.stripEl.innerHTML, /23 kt/, "rejected future build must NEVER become LIVE by waiting to 10:06");
  assert.doesNotMatch(wh.getPanel().innerHTML, /Live wind:/);

  // Corrected 10:00/09:59 (32 kt) wins
  wh.setNow(T0);
  wxResp = () => Promise.resolve({ ok: true, status: 200, headers: { get: () => null }, json: async () => correctedFeed });
  wh.events.dispatchEvent(new Event("online"));
  await flush(10);
  assert.match(wh.stripEl.innerHTML, /32 kt/, "corrected 32 kt reading must win after rejected future sample");
  assert.match(wh.getPanel().innerHTML, /Live wind:/);

  // Also test valid 10:00 build + future 10:10 station obs (23 kt): waiting to 10:06 NEVER makes it LIVE
  let wxResp2 = () => Promise.resolve({ ok: true, status: 200, headers: { get: () => null }, json: async () => validBuildFutureStation });
  const wh2 = await makeWeatherHarness({ windResponder: () => wxResp2(), nowVal: T0 });
  assert.doesNotMatch(wh2.stripEl.innerHTML, /23 kt/);
  wh2.setNow(T0 + 6 * MIN);
  wh2.intervals.find((x) => x.ms === 60000).fn();
  assert.doesNotMatch(wh2.stripEl.innerHTML, /23 kt/, "rejected future station obs must NEVER become LIVE by waiting to 10:06");
  assert.doesNotMatch(wh2.getPanel().innerHTML, /Live wind:/);

  // 2. app.js: future 10:15/10:10 (23 kt) rejected -> waiting to 10:06 NEVER turns LIVE; corrected 10:00/09:59 (32 kt) WINS
  let appResp = () => Promise.resolve({ ok: true, status: 200, headers: { get: () => null }, json: async () => futureFeed });
  const ah = makeAppHarness((u) => (
    u.includes("live_obs") ? appResp() : Promise.resolve({ ok: true, status: 200, headers: { get: () => null }, json: async () => ({ currents: {} }) })
  ), T0);
  ah.ctx.loadMapData();
  await flush();
  assert.equal(ah.ctx.getWindDegraded(), true, "future build marks windDegraded=true");
  assert.equal(ah.ctx.groups.wind.items.length, 0, "future build is never mounted");
  ah.setNow(T0 + 6 * MIN);
  ah.intervals[0].fn();
  assert.equal(ah.ctx.groups.wind.items.length, 0, "rejected future build never becomes LIVE at 10:06");

  // Corrected 10:00/09:59 (32 kt) wins on recovery
  ah.setNow(T0);
  appResp = () => Promise.resolve({ ok: true, status: 200, headers: { get: () => null }, json: async () => correctedFeed });
  ah.events.dispatchEvent(new Event("online"));
  await flush();
  assert.equal(ah.ctx.getWindDegraded(), false);
  assert.equal(ah.ctx.groups.wind.items.length, 1);
  ah.ctx.groups.wind.items[0].el.click();
  assert.match(ah.cardEl.innerHTML, /data-badge="WIND"/);
  assert.match(ah.cardEl.innerHTML, /32 kt/);

  // Also app.js with valid 10:00 build + future 10:10 station obs (23 kt): rejected at 10:00 AND still rejected at 10:06, then 32 kt wins
  let appResp2 = () => Promise.resolve({ ok: true, status: 200, headers: { get: () => null }, json: async () => validBuildFutureStation });
  const ah2 = makeAppHarness((u) => (
    u.includes("live_obs") ? appResp2() : Promise.resolve({ ok: true, status: 200, headers: { get: () => null }, json: async () => ({ currents: {} }) })
  ), T0);
  ah2.ctx.loadMapData();
  await flush();
  ah2.ctx.groups.wind.items[0].el.click();
  assert.doesNotMatch(ah2.cardEl.innerHTML, /data-badge="WIND"|23 kt/);
  ah2.setNow(T0 + 6 * MIN);
  ah2.intervals[0].fn();
  assert.doesNotMatch(ah2.cardEl.innerHTML, /data-badge="WIND"|23 kt/, "rejected future station obs in app.js never becomes LIVE at 10:06");
  ah2.setNow(T0);
  appResp2 = () => Promise.resolve({ ok: true, status: 200, headers: { get: () => null }, json: async () => correctedFeed });
  ah2.ctx.loadMapData();
  await flush();
  assert.match(ah2.cardEl.innerHTML, /data-badge="WIND"/);
  assert.match(ah2.cardEl.innerHTML, /32 kt/);

  // 3. home.js: 11:05 boot at 10:00 does NOT block corrected 09:59 boot, and waiting to 11:00 NEVER turns 11:05 boot LIVE
  function mountHomePulse(fetchImpl, nowStart) {
    let now = nowStart;
    const listeners = new Map();
    const intervals = [];
    const liveSpan = makeFakeEl("span");
    const tideEl = makeFakeEl("span"), flowEl = makeFakeEl("span"), windEl = makeFakeEl("span");
    const pathEl = makeFakeEl("path"), dotEl = makeFakeEl("circle");
    const sparkEl = makeFakeEl("svg");
    sparkEl.querySelector = (s) => (s === "path" ? pathEl : s === "circle" ? dotEl : null);
    const bar = makeFakeEl("section");
    bar.querySelector = (s) => ({ ".pulse-tide": tideEl, ".pulse-flow": flowEl, ".pulse-wind": windEl, ".pulse-live span": liveSpan, ".pulse-spark": sparkEl }[s] || null);
    const sb = {
      Date: makeFrozenDate(() => now),
      document: { hidden: false, querySelector: (s) => (s === ".pulse" ? bar : null), createElement: (t) => makeFakeEl(t), createTextNode: (t) => ({ textContent: t }), addEventListener: () => {} },
      navigator: { onLine: true }, URLSearchParams,
      CustomEvent: class { constructor(t, i) { this.type = t; this.detail = i && i.detail; } },
      fetch: (...args) => fetchImpl(...args),
      setTimeout: () => 0, clearTimeout: () => {},
      setInterval: (fn, ms) => { intervals.push({ fn, ms }); return intervals.length; }, clearInterval: () => {}, console
    };
    sb.window = sb;
    sb.window.addEventListener = (t, fn) => { if (!listeners.has(t)) listeners.set(t, []); listeners.get(t).push(fn); };
    sb.window.dispatchEvent = () => {};
    vm.runInNewContext(read("site/home.js"), sb, { filename: "site/home.js" });
    return {
      liveSpan, intervals,
      emit: (t) => (listeners.get(t) || []).forEach((fn) => fn({ type: t })),
      setNow: (v) => { now = v; }
    };
  }
  const makeHomePulse = (nowRef, obsMs) => {
    const tide = [], cur = [];
    for (let t = nowRef - 6 * HOUR; t <= nowRef + 2.5 * HOUR; t += 30 * MIN) tide.push([iso(t), 6.0]);
    for (let t = nowRef - 1 * HOUR; t <= nowRef + 2.5 * HOUR; t += 30 * MIN) cur.push([iso(t), 1.0]);
    return {
      tide: { status: "ok", station_id: "9447130", name: "Seattle", series: tide },
      current: { status: "ok", station_id: "PUG1509", spot: "Jefferson Head", flood_dir_deg: 45, ebb_dir_deg: 225, series: cur, slacks: [] },
      wind: { status: "ok", station_id: "46120", name: "Point Wells", dir_deg: 180, kt: 12, observed_utc: iso(obsMs), stale_after_h: 2 }
    };
  };
  let hResp = () => Promise.resolve({ ok: true, status: 200, headers: { get: () => null }, json: async () => ({ generated_utc: iso(T0 + 65 * MIN), pulse: makeHomePulse(T0, T0 - 1 * MIN) }) });
  const hh = mountHomePulse(() => hResp(), T0);
  await flush();
  assert.notEqual(hh.liveSpan.textContent, "LIVE", "future 11:05 boot rejected at 10:00");

  // Waiting until 11:00 must NOT turn rejected 11:05 boot LIVE
  hh.setNow(T0 + 60 * MIN);
  hh.intervals.find((x) => x.ms === 60000).fn();
  assert.notEqual(hh.liveSpan.textContent, "LIVE", "rejected 11:05 boot never becomes LIVE by waiting");

  // Back at 10:00, corrected 09:59 boot MUST win and become LIVE
  hh.setNow(T0);
  hResp = () => Promise.resolve({ ok: true, status: 200, headers: { get: () => null }, json: async () => ({ generated_utc: iso(T0 - 1 * MIN), pulse: makeHomePulse(T0, T0 - 2 * MIN) }) });
  hh.emit("online");
  await flush();
  assert.equal(hh.liveSpan.textContent, "LIVE", "corrected 09:59 boot must win after rejected 11:05 boot");
});

test("H1-9c (Atlas #37c): per-station observation regression blocked on build+1m AND same-build with other station advancing, preserving expiry and warnings", async () => {
  const obsBase = {
    stale_after_h: 2, generated_utc: iso(T0 - 4 * MIN),
    stations: {
      "46120": { name: "Point Wells", lat: 47.761, lon: -122.397, status: "ok", observed_utc: iso(T0 - 5 * MIN), wind_dir_deg: 180, wind_kt: 22 },
      "WPOW1": { name: "West Point", lat: 47.662, lon: -122.435, status: "ok", observed_utc: iso(T0 - 10 * MIN), wind_dir_deg: 200, wind_kt: 8 }
    }
  };
  const obsBuildPlus1mRegress = {
    stale_after_h: 2, generated_utc: iso(T0 - 3 * MIN),
    stations: {
      "46120": { name: "Point Wells", lat: 47.761, lon: -122.397, status: "ok", observed_utc: iso(T0 - 45 * MIN), wind_dir_deg: 180, wind_kt: 3 },
      "WPOW1": { name: "West Point", lat: 47.662, lon: -122.435, status: "ok", observed_utc: iso(T0 - 10 * MIN), wind_dir_deg: 200, wind_kt: 8 }
    }
  };
  const obsSameBuildOtherAdvances = {
    stale_after_h: 2, generated_utc: iso(T0 - 3 * MIN),
    stations: {
      "46120": { name: "Point Wells", lat: 47.761, lon: -122.397, status: "ok", observed_utc: iso(T0 - 45 * MIN), wind_dir_deg: 180, wind_kt: 3 },
      "WPOW1": { name: "West Point", lat: 47.662, lon: -122.435, status: "ok", observed_utc: iso(T0 - 4 * MIN), wind_dir_deg: 200, wind_kt: 11 }
    }
  };

  // app.js: build +1m AND same-build with WPOW1 advancing must NOT regress 46120 (22 kt -> 3 kt), while WPOW1 advances (8 kt -> 11 kt)
  let appResp = () => Promise.resolve({ ok: true, status: 200, headers: { get: () => null }, json: async () => obsBase });
  const ah = makeAppHarness((u) => (
    u.includes("live_obs") ? appResp() : Promise.resolve({ ok: true, status: 200, headers: { get: () => null }, json: async () => ({ currents: {} }) })
  ), T0);
  ah.ctx.loadMapData();
  await flush();
  ah.ctx.groups.wind.items.find((i) => i.id === "46120").el.click();
  assert.match(ah.cardEl.innerHTML, /22 kt/);

  appResp = () => Promise.resolve({ ok: true, status: 200, headers: { get: () => null }, json: async () => obsBuildPlus1mRegress });
  ah.ctx.loadMapData();
  await flush();
  assert.match(ah.cardEl.innerHTML, /22 kt/, "build+1m must NOT regress 46120 from 09:55 22 kt to 09:15 3 kt");
  assert.doesNotMatch(ah.cardEl.innerHTML, /3 kt/);

  appResp = () => Promise.resolve({ ok: true, status: 200, headers: { get: () => null }, json: async () => obsSameBuildOtherAdvances });
  ah.ctx.loadMapData();
  await flush();
  assert.match(ah.cardEl.innerHTML, /22 kt/, "same build with WPOW1 advancing must NOT regress 46120");
  assert.doesNotMatch(ah.cardEl.innerHTML, /3 kt/);
  const wpowAria = ah.ctx.groups.wind.items.find((i) => i.id === "WPOW1").el.getAttribute("aria-label");
  assert.match(wpowAria, /11 kt/, "WPOW1 advances cleanly to 11 kt");

  // Preserves original 09:55 expiry: advancing 2h1m past 09:55 flips 46120 to STALE
  ah.setNow(T0 + 2 * HOUR);
  ah.intervals[0].fn();
  assert.match(ah.cardEl.innerHTML, /data-badge="STALE"/, "preserved 09:55 reading still expires on schedule");

  // weather.js: build+1m regression blocked while independent marine warning expiry still works
  const gale = {
    features: [{ properties: { status: "Actual", event: "Gale Warning", sent: iso(T0 - 30 * MIN), onset: iso(T0 - 15 * MIN), ends: iso(T0 + 10 * MIN) } }]
  };
  let wxResp = () => Promise.resolve({ ok: true, status: 200, headers: { get: () => null }, json: async () => obsBase });
  const wh = await makeWeatherHarness({
    windResponder: () => wxResp(),
    alertsReply: (u) => (u.includes("/zone/PZZ135") ? gale : { features: [] }),
    nowVal: T0
  });
  assert.match(wh.stripEl.innerHTML, /22 kt/);
  assert.match(wh.stripEl.innerHTML, /Gale Warning/);

  wxResp = () => Promise.resolve({ ok: true, status: 200, headers: { get: () => null }, json: async () => obsBuildPlus1mRegress });
  wh.events.dispatchEvent(new Event("online"));
  await flush(10);
  assert.match(wh.stripEl.innerHTML, /22 kt/, "weather.js must NOT regress 46120 to 3 kt on build+1m");
  assert.doesNotMatch(wh.stripEl.innerHTML, /3 kt/);
  assert.match(wh.stripEl.innerHTML, /Gale Warning/, "active warning preserved");

  // Warning still expires at T0 + 15m independently
  wh.setNow(T0 + 15 * MIN);
  wh.intervals.find((x) => x.ms === 60000).fn();
  assert.doesNotMatch(wh.stripEl.innerHTML, /Gale Warning/, "independent warning expiry preserved");
});

// =========================================================================
// 10. Atlas #55 final follow-up: Home same-station regression + per-row provenance carry-over (NO trust promotion)
// =========================================================================
test("H1-10a (Atlas #55-1): Home blocks same-station wind regression on boot+1m, retains fresh tide/current, preserves cached provenance & expiry, and restores LIVE on valid confirmation", async () => {
  function mountHomePulse(fetchImpl, nowStart) {
    let now = nowStart;
    const listeners = new Map();
    const intervals = [];
    const makeNode = (tag) => {
      const e = makeFakeEl(tag);
      let tc = "";
      Object.defineProperty(e, "textContent", {
        get() { return tc; },
        set(v) { tc = String(v); e.children.length = 0; }
      });
      return e;
    };
    const collect = (n) => (n.textContent || "") + (n.children || []).map(collect).join("");
    const liveSpan = makeNode("span"), tideEl = makeNode("span"), flowEl = makeNode("span"), windEl = makeNode("span");
    const pathEl = makeNode("path"), dotEl = makeNode("circle"), sparkEl = makeNode("svg");
    sparkEl.querySelector = (s) => (s === "path" ? pathEl : s === "circle" ? dotEl : null);
    const bar = makeNode("section");
    bar.querySelector = (s) => ({ ".pulse-tide": tideEl, ".pulse-flow": flowEl, ".pulse-wind": windEl, ".pulse-live span": liveSpan, ".pulse-spark": sparkEl }[s] || null);
    const sb = {
      Date: makeFrozenDate(() => now),
      document: { hidden: false, querySelector: (s) => (s === ".pulse" ? bar : null), createElement: (t) => makeNode(t), createTextNode: (t) => ({ textContent: t, children: [] }), addEventListener: () => {} },
      navigator: { onLine: true }, URLSearchParams,
      CustomEvent: class { constructor(t, i) { this.type = t; this.detail = i && i.detail; } },
      fetch: (...args) => fetchImpl(...args),
      setTimeout: () => 0, clearTimeout: () => {},
      setInterval: (fn, ms) => { intervals.push({ fn, ms }); return intervals.length; }, clearInterval: () => {}, console
    };
    sb.window = sb;
    sb.window.addEventListener = (t, fn) => { if (!listeners.has(t)) listeners.set(t, []); listeners.get(t).push(fn); };
    sb.window.dispatchEvent = () => {};
    vm.runInNewContext(read("site/home.js"), sb, { filename: "site/home.js" });
    return {
      liveSpan, intervals,
      tideText: () => collect(tideEl),
      windText: () => collect(windEl),
      emit: (t) => (listeners.get(t) || []).forEach((fn) => fn({ type: t })),
      setNow: (v) => { now = v; }
    };
  }
  const makePulse = (nowRef, obsMs, kt, tideName = "Seattle") => {
    const tide = [], cur = [];
    for (let t = nowRef - 6 * HOUR; t <= nowRef + 2.5 * HOUR; t += 30 * MIN) tide.push([iso(t), 6.0]);
    for (let t = nowRef - 1 * HOUR; t <= nowRef + 2.5 * HOUR; t += 30 * MIN) cur.push([iso(t), 1.0]);
    return {
      tide: { status: "ok", station_id: "9447130", name: tideName, series: tide },
      current: { status: "ok", station_id: "PUG1509", spot: "Jefferson Head", flood_dir_deg: 45, ebb_dir_deg: 225, series: cur, slacks: [] },
      wind: { status: "ok", station_id: "46120", name: "Point Wells", dir_deg: 180, kt, observed_utc: iso(obsMs), stale_after_h: 2 }
    };
  };

  // Case 1: Live 09:55 (22 kt) -> boot +1m with regressed 09:15 (3 kt) + updated tide station name
  let resp = () => Promise.resolve({ ok: true, status: 200, headers: { get: () => null }, json: async () => ({ generated_utc: iso(T0 - 4 * MIN), pulse: makePulse(T0, T0 - 5 * MIN, 22, "Seattle") }) });
  const hh = mountHomePulse(() => resp(), T0);
  await flush();
  assert.equal(hh.liveSpan.textContent, "LIVE");
  assert.match(hh.windText(), /22 kt/);

  resp = () => Promise.resolve({ ok: true, status: 200, headers: { get: () => null }, json: async () => ({ generated_utc: iso(T0 - 3 * MIN), pulse: makePulse(T0, T0 - 45 * MIN, 3, "Edmonds") }) });
  hh.emit("online");
  await flush();
  assert.match(hh.windText(), /22 kt/, "Home must NOT regress from 09:55 22 kt to 09:15 3 kt on boot+1m");
  assert.doesNotMatch(hh.windText(), /3 kt/);
  assert.match(hh.tideText(), /Edmonds/, "unrelated fresh boot tide field is retained");

  // Preserves original 09:55 expiry (2h after 09:55 -> wind drops, badge drops LIVE)
  hh.setNow(T0 + 2 * HOUR);
  hh.intervals.find((x) => x.ms === 60000).fn();
  assert.notEqual(hh.liveSpan.textContent, "LIVE", "retained 09:55 wind still expires on schedule");
  assert.equal(hh.windText(), "", "expired wind is cleared");

  // Case 2: Cached 09:55 (22 kt) -> uncached boot +1m with regressed 09:15 (3 kt) must NOT promote CACHED to LIVE;
  // then genuine uncached 09:56 (0 kt calm) restores LIVE!
  let resp2 = () => Promise.resolve({ ok: true, status: 200, headers: { get: (k) => (k.toLowerCase() === "x-salish-cached" ? "1" : null) }, json: async () => ({ generated_utc: iso(T0 - 4 * MIN), pulse: makePulse(T0, T0 - 5 * MIN, 22) }) });
  const hh2 = mountHomePulse(() => resp2(), T0);
  await flush();
  assert.match(hh2.liveSpan.textContent, /^Cached · /);

  resp2 = () => Promise.resolve({ ok: true, status: 200, headers: { get: () => null }, json: async () => ({ generated_utc: iso(T0 - 3 * MIN), pulse: makePulse(T0, T0 - 45 * MIN, 3) }) });
  hh2.emit("online");
  await flush();
  assert.match(hh2.windText(), /22 kt/);
  assert.match(hh2.liveSpan.textContent, /^Cached · /, "retained cached wind row must NEVER be promoted to LIVE under uncached boot");
  assert.notEqual(hh2.liveSpan.textContent, "LIVE");

  // Newer valid live confirmation (0 kt calm at 09:56) restores LIVE cleanly
  resp2 = () => Promise.resolve({ ok: true, status: 200, headers: { get: () => null }, json: async () => ({ generated_utc: iso(T0 - 2 * MIN), pulse: makePulse(T0, T0 - 4 * MIN, 0) }) });
  hh2.emit("online");
  await flush();
  assert.equal(hh2.liveSpan.textContent, "LIVE", "valid live confirmation (0 kt calm) restores LIVE");
  assert.match(hh2.windText(), /S 0 kt/);
});

test("H1-10b (Atlas #55-2): per-row provenance prevents promoting retained cached row to WIND / Live wind (same-station & mixed-station), preserves expiry, and restores LIVE on valid confirmation", async () => {
  const cached0955 = {
    stale_after_h: 2, generated_utc: iso(T0 - 4 * MIN),
    stations: {
      "46120": { name: "Point Wells", lat: 47.761, lon: -122.397, status: "ok", observed_utc: iso(T0 - 5 * MIN), wind_dir_deg: 180, wind_kt: 22 },
      "WPOW1": { name: "West Point", lat: 47.662, lon: -122.435, status: "ok", observed_utc: iso(T0 - 10 * MIN), wind_dir_deg: 200, wind_kt: 8 }
    }
  };
  const uncachedRegressSame = {
    stale_after_h: 2, generated_utc: iso(T0 - 3 * MIN),
    stations: {
      "46120": { name: "Point Wells", lat: 47.761, lon: -122.397, status: "ok", observed_utc: iso(T0 - 45 * MIN), wind_dir_deg: 180, wind_kt: 3 }
    }
  };
  const uncachedRegressMixed = {
    stale_after_h: 2, generated_utc: iso(T0 - 3 * MIN),
    stations: {
      "46120": { name: "Point Wells", lat: 47.761, lon: -122.397, status: "ok", observed_utc: iso(T0 - 45 * MIN), wind_dir_deg: 180, wind_kt: 3 },
      "WPOW1": { name: "West Point", lat: 47.662, lon: -122.435, status: "ok", observed_utc: iso(T0 - 4 * MIN), wind_dir_deg: 200, wind_kt: 11 }
    }
  };
  const uncachedLiveConfirmCalm = {
    stale_after_h: 2, generated_utc: iso(T0 - 1 * MIN),
    stations: {
      "46120": { name: "Point Wells", lat: 47.761, lon: -122.397, status: "ok", observed_utc: iso(T0 - 2 * MIN), wind_dir_deg: 180, wind_kt: 0 },
      "WPOW1": { name: "West Point", lat: 47.662, lon: -122.435, status: "ok", observed_utc: iso(T0 - 2 * MIN), wind_dir_deg: 200, wind_kt: 11 }
    }
  };

  // 1. app.js same-station: cached 09:55 (22 kt) -> reconnect uncached regressed 09:15 (3 kt) stays CACHED (never promoted to WIND),
  //    then expires at +2h, or restores WIND on valid live confirmation (0 kt calm)!
  let appResp = () => Promise.resolve({
    ok: true, status: 200,
    headers: { get: (k) => (k.toLowerCase() === "x-salish-cached" ? "1" : null) },
    json: async () => Object.assign({ __fromCache: true }, JSON.parse(JSON.stringify(cached0955)))
  });
  const ah = makeAppHarness((u) => (
    u.includes("live_obs") ? appResp() : Promise.resolve({ ok: true, status: 200, headers: { get: () => null }, json: async () => ({ currents: {} }) })
  ), T0);
  ah.ctx.loadMapData();
  await flush();
  ah.ctx.groups.wind.items.find((i) => i.id === "46120").el.click();
  assert.match(ah.cardEl.innerHTML, /data-badge="CACHED"/);

  appResp = () => Promise.resolve({ ok: true, status: 200, headers: { get: () => null }, json: async () => JSON.parse(JSON.stringify(uncachedRegressSame)) });
  ah.events.dispatchEvent(new Event("online"));
  await flush();
  assert.match(ah.cardEl.innerHTML, /22 kt/, "same-station retains 22 kt");
  assert.match(ah.cardEl.innerHTML, /data-badge="CACHED"/, "same-station retained cached row MUST NOT be promoted to WIND");
  assert.doesNotMatch(ah.cardEl.innerHTML, /data-badge="WIND"|Observed /);

  // Mixed-station on app.js: WPOW1 advances uncached (becomes WIND!) while retained 46120 stays CACHED!
  appResp = () => Promise.resolve({ ok: true, status: 200, headers: { get: () => null }, json: async () => JSON.parse(JSON.stringify(uncachedRegressMixed)) });
  ah.events.dispatchEvent(new Event("salish:online"));
  await flush();
  assert.match(ah.cardEl.innerHTML, /22 kt/);
  assert.match(ah.cardEl.innerHTML, /data-badge="CACHED"/, "mixed-station retained 46120 stays CACHED even while WPOW1 advances");
  const wpowItem = ah.ctx.groups.wind.items.find((i) => i.id === "WPOW1");
  assert.equal(wpowItem.el.classList.contains("none"), false, "advanced WPOW1 becomes live");
  assert.match(wpowItem.html, /data-badge="WIND"/);

  // Valid live confirmation (0 kt calm at 09:58) restores WIND for 46120!
  appResp = () => Promise.resolve({ ok: true, status: 200, headers: { get: () => null }, json: async () => JSON.parse(JSON.stringify(uncachedLiveConfirmCalm)) });
  ah.events.dispatchEvent(new Event("online"));
  await flush();
  assert.match(ah.cardEl.innerHTML, /data-badge="WIND"/, "valid live confirmation restores WIND");
  assert.match(ah.cardEl.innerHTML, /From S, 0 kt/);

  // 2. weather.js mixed-station: cached 09:55 (22 kt) -> reconnect uncached mixed (46120 regressed 09:15, WPOW1 advanced 09:56)
  //    MUST NOT label retained 46120 as "Live wind:", preserves 09:55 expiry, and restores Live wind on valid confirmation (0 kt calm)!
  let wxResp = () => Promise.resolve({
    ok: true, status: 200,
    headers: { get: (k) => (k.toLowerCase() === "x-salish-cached" ? "1" : null) },
    json: async () => JSON.parse(JSON.stringify(cached0955))
  });
  const wh = await makeWeatherHarness({ windResponder: () => wxResp(), nowVal: T0 });
  assert.match(wh.stripEl.innerHTML, /Cached · /);
  assert.doesNotMatch(wh.getPanel().innerHTML, /Live wind:/);

  wxResp = () => Promise.resolve({ ok: true, status: 200, headers: { get: () => null }, json: async () => JSON.parse(JSON.stringify(uncachedRegressMixed)) });
  wh.events.dispatchEvent(new Event("online"));
  await flush(10);
  assert.match(wh.stripEl.innerHTML, /22 kt/);
  assert.match(wh.stripEl.innerHTML, /Cached · /, "weather strip retained cached 46120 stays Cached even when WPOW1 advances");
  assert.doesNotMatch(wh.getPanel().innerHTML, /Live wind:/, "weather panel MUST NOT promote retained cached 46120 to Live wind");

  // Original 09:55 expiry still fires at +2h
  wh.setNow(T0 + 2 * HOUR);
  wh.intervals.find((x) => x.ms === 60000).fn();
  assert.match(wh.stripEl.innerHTML, /stale/, "retained cached 46120 still ages to stale at +2h");
  assert.match(wh.getPanel().innerHTML, /Stale wind reading:/);

  // Back at T0: valid live confirmation (0 kt calm) restores Live wind!
  wh.setNow(T0);
  wxResp = () => Promise.resolve({ ok: true, status: 200, headers: { get: () => null }, json: async () => JSON.parse(JSON.stringify(uncachedLiveConfirmCalm)) });
  wh.events.dispatchEvent(new Event("salish:online"));
  await flush(10);
  assert.match(wh.getPanel().innerHTML, /Live wind:/, "valid live confirmation restores Live wind on weather panel");
  assert.match(wh.stripEl.innerHTML, /0 kt/);
});
