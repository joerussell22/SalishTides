// Step 2D R2-W3 regression tests:
// - Home pulse bar: fresh LIVE -> offline -> cached same-gen / X-Salish-Cached / HTTP 500 / network error never restores LIVE
// - App wind markers + already-open wind card + marker aria-label/title refresh on offline, reconnect (no-store, 500/cached/200), and aging on existing 60s tick (no new timers)
// - Weather strip & panel wind obs refresh on offline, reconnect (500 / X-Salish-Cached / 200), and aging past stale_after_h
// - App Reset (layersClear) & restoreLayerToggles safety while stocking is pending
// Run: node --test tests/test_step2d_r2_home_app_weather.mjs
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import vm from "node:vm";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const read = (p) => fs.readFileSync(path.join(ROOT, p), "utf8").replace(/\r\n/g, "\n");
const HOUR = 3600000, MIN = 60000;
const iso = (ms) => new Date(ms).toISOString().replace(".000Z", "Z");
const flush = async (n = 4) => { for (let i = 0; i < n; i++) await new Promise((r) => setImmediate(r)); };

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
  const children = [];
  const handlers = new Map();
  const el = {
    tagName: tag.toUpperCase(),
    className: "",
    textContent: "",
    innerHTML: "",
    title: "",
    hidden: false,
    disabled: false,
    checked: false,
    dataset: {},
    style: {},
    children,
    classList: {
      add: (...c) => c.forEach((x) => classes.add(x)),
      remove: (...c) => c.forEach((x) => classes.delete(x)),
      toggle: (c, force) => {
        const on = force === undefined ? !classes.has(c) : !!force;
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
    hasAttribute: (k) => attrs.has(k),
    appendChild: (child) => { children.push(child); child.parentNode = el; return child; },
    insertBefore: (child) => { children.push(child); child.parentNode = el; return child; },
    addEventListener: (t, fn) => {
      if (!handlers.has(t)) handlers.set(t, []);
      handlers.get(t).push(fn);
    },
    dispatchEvent: (ev) => {
      (handlers.get(ev.type) || []).forEach((fn) => fn(ev));
    },
    click: () => {
      (handlers.get("click") || []).forEach((fn) => fn({ type: "click", stopPropagation() {}, preventDefault() {} }));
    },
    querySelector: () => null,
    querySelectorAll: () => [],
    closest: () => null,
    focus: () => {},
    getBoundingClientRect: () => ({ top: 0, bottom: 20, left: 0, right: 100, width: 100, height: 20 })
  };
  return el;
}

function makePulse(now) {
  const crest = now + 3.105 * HOUR, turn = now + 3.105 * HOUR, tide = [], cur = [];
  for (let t = now - 6 * HOUR; t <= now + 2.5 * HOUR; t += 30 * MIN) {
    tide.push([iso(t), +(6 + 6 * Math.cos(2 * Math.PI * (t - crest) / 12.42 / HOUR)).toFixed(2)]);
  }
  for (let t = now - 1 * HOUR; t <= now + 2.5 * HOUR; t += 30 * MIN) {
    cur.push([iso(t), +(1.2 * Math.sin(2 * Math.PI * (turn - t) / 12.42 / HOUR)).toFixed(2)]);
  }
  return {
    tide: { status: "ok", station_id: "9447130", name: "Seattle", series: tide },
    current: {
      status: "ok", station_id: "PUG1509", spot: "Jefferson Head",
      flood_dir_deg: 45, ebb_dir_deg: 225, series: cur,
      slacks: [{
        time_utc: iso(turn), label: "before ebb", weak_min: 120,
        win_start_utc: iso(turn - 60 * MIN), win_end_utc: iso(turn + 60 * MIN)
      }]
    },
    wind: {
      status: "ok", station_id: "46120", name: "Point Wells",
      dir_deg: 140, kt: 15.6, observed_utc: iso(now - 20 * MIN), stale_after_h: 2
    }
  };
}

function mountHomeHarness(T0, fetchImpl) {
  let now = T0;
  let online = true;
  const listeners = new Map();
  const addListener = (type, fn) => {
    if (!listeners.has(type)) listeners.set(type, []);
    listeners.get(type).push(fn);
  };
  const emit = (type) => (listeners.get(type) || []).forEach((fn) => fn({ type }));

  const liveSpan = makeFakeEl("span");
  const tideEl = makeFakeEl("span"), flowEl = makeFakeEl("span"), windEl = makeFakeEl("span");
  const pathEl = makeFakeEl("path"), dotEl = makeFakeEl("circle");
  const sparkEl = makeFakeEl("svg");
  sparkEl.querySelector = (s) => (s === "path" ? pathEl : s === "circle" ? dotEl : null);
  const bar = makeFakeEl("section");
  bar.querySelector = (s) => ({
    ".pulse-tide": tideEl, ".pulse-flow": flowEl, ".pulse-wind": windEl,
    ".pulse-live span": liveSpan, ".pulse-spark": sparkEl
  }[s] || null);

  const sb = {
    Date: makeFrozenDate(() => now),
    document: {
      hidden: false,
      querySelector: (s) => (s === ".pulse" ? bar : null),
      createElement: (t) => makeFakeEl(t),
      createTextNode: (t) => ({ textContent: t }),
      addEventListener: () => {}
    },
    navigator: { get onLine() { return online; } },
    URLSearchParams,
    CustomEvent: class { constructor(t, i) { this.type = t; this.detail = i && i.detail; } },
    fetch: (...args) => fetchImpl(...args),
    setTimeout: () => 0, clearTimeout: () => {}, setInterval: () => 0, clearInterval: () => {},
    console
  };
  sb.window = sb;
  sb.window.addEventListener = addListener;
  sb.window.dispatchEvent = () => {};
  vm.runInNewContext(read("site/home.js"), sb, { filename: "site/home.js" });

  return {
    bar, liveSpan, emit,
    setOnline: (v) => { online = v; },
    setNow: (v) => { now = v; }
  };
}

test("Home pulse bar: fresh LIVE -> offline -> cached same-generation reply (x-st-from-cache & X-Salish-Cached) never restores LIVE", async () => {
  const T0 = Date.parse("2026-12-25T15:00:00Z"); // 7:00 AM PT
  const gen1 = iso(T0 - 5 * MIN);
  let nextResp = () => Promise.resolve({
    ok: true, status: 200,
    headers: { get: () => null },
    json: async () => ({ generated_utc: gen1, pulse: makePulse(T0) })
  });
  const h = mountHomeHarness(T0, () => nextResp());
  await flush();
  assert.equal(h.liveSpan.textContent, "LIVE");
  assert.equal(h.bar.classList.contains("is-stale"), false);

  // Go offline -> LIVE suppressed
  h.setOnline(false);
  h.emit("offline");
  assert.equal(h.liveSpan.textContent, "Offline · last obs 6:40 AM PT");
  assert.equal(h.bar.classList.contains("is-stale"), true);

  // Reconnect where SW returns a CACHED SAME-GENERATION reply (x-st-from-cache: 1)
  h.setOnline(true);
  nextResp = () => Promise.resolve({
    ok: true, status: 200,
    headers: { get: (k) => (k.toLowerCase() === "x-st-from-cache" ? "1" : null) },
    json: async () => ({ generated_utc: gen1, pulse: makePulse(T0) })
  });
  h.emit("online");
  await flush();
  assert.doesNotMatch(h.liveSpan.textContent, /\bLIVE\b/, "cached same-gen reply must NEVER restore LIVE");
  assert.match(h.liveSpan.textContent, /^Cached · 6:40 AM PT$/);
  assert.equal(h.bar.classList.contains("is-stale"), true);

  // Reconnect where server/SW returns X-Salish-Cached: 1 with same generation
  nextResp = () => Promise.resolve({
    ok: true, status: 200,
    headers: { get: (k) => (k === "X-Salish-Cached" || k.toLowerCase() === "x-salish-cached" ? "1" : null) },
    json: async () => ({ generated_utc: gen1, pulse: makePulse(T0) })
  });
  h.emit("salish:online");
  await flush();
  assert.doesNotMatch(h.liveSpan.textContent, /\bLIVE\b/, "X-Salish-Cached reply must NEVER restore LIVE");
  assert.match(h.liveSpan.textContent, /^Cached · 6:40 AM PT$/);
  assert.equal(h.bar.classList.contains("is-stale"), true);

  // Reconnect with a fresh non-cached HTTP 200 -> restores LIVE
  nextResp = () => Promise.resolve({
    ok: true, status: 200,
    headers: { get: () => null },
    json: async () => ({ generated_utc: iso(T0 - MIN), pulse: makePulse(T0) })
  });
  h.emit("online");
  await flush();
  assert.equal(h.liveSpan.textContent, "LIVE");
  assert.equal(h.bar.classList.contains("is-stale"), false);
});

test("Home pulse bar: fresh LIVE -> offline -> HTTP 500 or network error on reconnect never restores LIVE", async () => {
  const T0 = Date.parse("2026-12-25T15:00:00Z"); // 7:00 AM PT
  let nextResp = () => Promise.resolve({
    ok: true, status: 200,
    headers: { get: () => null },
    json: async () => ({ generated_utc: iso(T0 - 5 * MIN), pulse: makePulse(T0) })
  });
  const h = mountHomeHarness(T0, () => nextResp());
  await flush();
  assert.equal(h.liveSpan.textContent, "LIVE");

  // Go offline
  h.setOnline(false);
  h.emit("offline");
  assert.equal(h.liveSpan.textContent, "Offline · last obs 6:40 AM PT");
  assert.equal(h.bar.classList.contains("is-stale"), true);

  // Reconnect -> server returns HTTP 500
  h.setOnline(true);
  nextResp = () => Promise.resolve({ ok: false, status: 500, headers: { get: () => null }, json: async () => ({}) });
  h.emit("online");
  await flush();
  assert.doesNotMatch(h.liveSpan.textContent, /\bLIVE\b/, "HTTP 500 on reconnect must NEVER restore LIVE");
  assert.equal(h.liveSpan.textContent, "Offline · last obs 6:40 AM PT");
  assert.equal(h.bar.classList.contains("is-stale"), true);

  // Reconnect -> network error
  nextResp = () => Promise.reject(new Error("network down"));
  h.emit("salish:online");
  await flush();
  assert.doesNotMatch(h.liveSpan.textContent, /\bLIVE\b/, "network error on reconnect must NEVER restore LIVE");
  assert.equal(h.liveSpan.textContent, "Offline · last obs 6:40 AM PT");
  assert.equal(h.bar.classList.contains("is-stale"), true);

  // Finally fresh non-cached HTTP 200 -> restores LIVE
  nextResp = () => Promise.resolve({
    ok: true, status: 200,
    headers: { get: () => null },
    json: async () => ({ generated_utc: iso(T0 - MIN), pulse: makePulse(T0) })
  });
  h.emit("online");
  await flush();
  assert.equal(h.liveSpan.textContent, "LIVE");
  assert.equal(h.bar.classList.contains("is-stale"), false);
});

test("App wind markers, aria-label/title, and already-open wind card refresh on offline, reconnect (no-store 500/cached/200), and aging on existing 60s tick", async () => {
  const T0 = Date.parse("2026-12-25T20:50:00Z"); // 12:50 PM PT
  let now = T0;
  let online = true;
  const appJs = read("site/app.js");
  const block = (start, end) => {
    const i = appJs.indexOf(start), j = appJs.indexOf(end, i);
    assert.ok(i >= 0 && j > i, "block anchor: " + start);
    return appJs.slice(i, j);
  };

  const events = new EventTarget();
  const intervals = [];
  const fetchCalls = [];
  const makeObs = (obsTime, genTime) => ({
    stale_after_h: 2,
    generated_utc: iso(genTime),
    stations: {
      "46120": {
        name: "Point Wells WA (UW buoy)", lat: 47.761, lon: -122.397, status: "ok",
        observed_utc: iso(obsTime), wind_dir_deg: 140, wind_kt: 15.6, gust_kt: 20.4
      }
    }
  });
  let obsResponder = () => Promise.resolve({
    ok: true, status: 200, headers: { get: () => null },
    json: async () => makeObs(T0 - 20 * MIN, T0 - 5 * MIN)
  });

  const cardEl = makeFakeEl("aside");
  cardEl.hidden = true;
  const windBox = makeFakeEl("input");
  windBox.checked = true;

  const ctx = {
    HOUR,
    Date: makeFrozenDate(() => now),
    Math, Object, isFinite, console, URL, Event, CustomEvent, AbortController,
    setTimeout: () => 0, clearTimeout: () => {},
    setInterval: (fn, ms) => { intervals.push({ fn, ms }); return intervals.length; },
    clearInterval: () => {},
    location: new URL("https://site.test/map"),
    navigator: { get onLine() { return online; } },
    localStorage: { getItem: () => null, setItem: () => {} },
    addEventListener: events.addEventListener.bind(events),
    dispatchEvent: events.dispatchEvent.bind(events),
    fetch: (url, opts) => {
      fetchCalls.push({ url, opts });
      if (String(url).includes("live_obs.json")) return obsResponder(url, opts);
      return Promise.resolve({ ok: true, status: 200, headers: { get: () => null }, json: async () => ({ currents: {} }) });
    },
    document: {
      hidden: false,
      documentElement: { classList: { toggle: () => {} } },
      addEventListener: events.addEventListener.bind(events),
      getElementById: (id) => (id === "card" ? cardEl : null),
      querySelector: (s) => (s === 'input[data-layer="wind"]' ? windBox : null),
      querySelectorAll: () => [],
      createElement: (t) => makeFakeEl(t),
      head: { appendChild: () => {} },
      body: { appendChild: () => {}, classList: { add: () => {}, remove: () => {} } }
    },
    map: { getCenter: () => ({ lat: 47.76, lng: -122.40 }), on: events.addEventListener.bind(events) },
    maplibregl: {
      Marker: class {
        constructor(o) { this.el = o && o.element; }
        setLngLat(ll) { this.ll = ll; return this; }
        addTo() { return this; }
        remove() { this.removed = true; }
      },
      LngLat: { convert: (ll) => ({ lng: ll[0], lat: ll[1] }) }
    },
    groups: { currents: { items: [] }, wind: { items: [], obs: null } },
    markers: { currents: [], wind: [] },
    currentEls: {}, predData: null, bootData: null, bootStale: false, openCurrent: null, openWind: null,
    card: cardEl, cardLngLat: null, activeCardRef: null, opening: null,
    waterPoint: () => ({ lat: 47.76, lon: -122.40 }),
    markFirstPaint() {}, paintTideAnswer() {}, paintHome() {}, paintMarker() {}, recluster() {},
    SalishStationAffinity: { build: (a) => a },
    arrow: () => "<svg></svg>",
    compass: () => "SE",
    phraseHeadline: (p) => p.join(", "),
    esc: (s) => String(s == null ? "" : s),
    pt: (s, wd) => ctx.SalishTime ? ctx.SalishTime.clock(Date.parse(s)) : String(s),
    hero: (lat, lon, kind, badge, name) => `<div class="hero" data-badge="${badge}">${name}</div>`,
    safetyHTML: () => "",
    mountCardChrome(html) { cardEl.innerHTML = html; },
    openCard(html, lngLat) {
      ctx.openCurrent = null;
      ctx.cardLngLat = lngLat ? { lng: lngLat[0], lat: lngLat[1] } : null;
      cardEl.innerHTML = html;
      cardEl.hidden = false;
    },
    setGroup(name, on) {
      if (name === "wind" && on && ctx.groups.wind.obs) ctx.mountWind(ctx.groups.wind.obs);
    }
  };
  ctx.window = ctx;
  vm.createContext(ctx);
  vm.runInContext(read("site/time.js"), ctx, { filename: "site/time.js" });
  vm.runInContext(read("site/weather.js"), ctx, { filename: "site/weather.js" });

  // Load app.js wind + alert/timer/offline + loadMapData/online blocks
  const appCode =
    block("  function getJSON(", "  var bootData =") +
    "var isDragging = false;\nfunction refreshAlertsRow() {}\nfunction invalidateMovedAlerts() {}\nfunction paintBoot() {}\nfunction renderAlertsRow() {}\nfunction addCurrents() {}\nfunction refreshCurrentCard() {}\n" +
    block("  // ---- wind (markers mount only while Layers > Live wind is on) ----", "  // ---- moon (approximate") +
    block('  map.on("move", function () { if (!isDragging) invalidateMovedAlerts(); });', "  // First paint: tiny boot.json") +
    block("  // First paint: tiny boot.json", '  card.addEventListener("click"');

  vm.runInContext(appCode, ctx, { filename: "site/app.js" });

  // Verify NO new timers: exactly one 60-second interval
  assert.equal(intervals.length, 1, "app.js must keep a single 60-second interval (no new timers)");
  assert.equal(intervals[0].ms, 60000);

  // Initial load of live_obs.json
  ctx.loadMapData();
  await flush();
  assert.equal(ctx.groups.wind.items.length, 1);
  let mkEl = ctx.groups.wind.items[0].el;
  assert.equal(mkEl.classList.contains("none"), false, "live wind marker should not have 'none'");
  assert.match(mkEl.getAttribute("aria-label"), /16 kt, gusts 20 kt/);
  assert.match(mkEl.getAttribute("title") || mkEl.title || "", /16 kt, gusts 20 kt/, "marker title should reflect live wind");

  // Click marker to open wind card
  mkEl.click();
  assert.equal(cardEl.hidden, false);
  assert.match(cardEl.innerHTML, /data-badge="WIND"/);
  assert.match(cardEl.innerHTML, /Observed /);

  // (a) Transition OFFLINE while wind card is already open
  online = false;
  events.dispatchEvent(new Event("offline"));
  mkEl = ctx.groups.wind.items[0].el;
  assert.equal(mkEl.classList.contains("none"), true, "marker must show 'none' offline");
  assert.match(mkEl.getAttribute("aria-label"), /live wind unavailable/);
  assert.match(mkEl.getAttribute("title") || mkEl.title || "", /live wind unavailable/);
  assert.match(cardEl.innerHTML, /data-badge="OFFLINE"/, "already-open wind card must refresh to OFFLINE");
  assert.match(cardEl.innerHTML, /Offline · last obs/, "already-open wind card must show Offline banner");
  assert.doesNotMatch(cardEl.innerHTML, /<div class="sub">Observed /, "already-open wind card must drop live Observed sub-line");

  // (b1) Reconnect with HTTP 500 -> must request cache: "no-store" and stay OFFLINE/degraded
  online = true;
  fetchCalls.length = 0;
  obsResponder = () => Promise.resolve({ ok: false, status: 500, headers: { get: () => null }, json: async () => ({}) });
  events.dispatchEvent(new Event("online"));
  await flush();
  const liveCall500 = fetchCalls.find((c) => String(c.url).includes("live_obs.json"));
  assert.ok(liveCall500, "reconnect must re-fetch live_obs.json");
  assert.equal(liveCall500.opts && liveCall500.opts.cache, "no-store", "reconnect live_obs.json must use cache: no-store");
  mkEl = ctx.groups.wind.items[0].el;
  assert.equal(mkEl.classList.contains("none"), true, "marker must stay degraded after 500");
  assert.match(cardEl.innerHTML, /data-badge="OFFLINE"/, "open wind card must stay OFFLINE after 500");

  // (b2) Reconnect with cached response (X-Salish-Cached: 1) -> must show CACHED, never WIND/live
  fetchCalls.length = 0;
  obsResponder = () => Promise.resolve({
    ok: true, status: 200,
    headers: { get: (k) => (k === "X-Salish-Cached" || k.toLowerCase() === "x-salish-cached" ? "1" : null) },
    json: async () => makeObs(T0 - 20 * MIN, T0 - 5 * MIN)
  });
  events.dispatchEvent(new Event("salish:online"));
  await flush();
  mkEl = ctx.groups.wind.items[0].el;
  assert.equal(mkEl.classList.contains("none"), true, "marker must stay non-live on cached reply");
  assert.match(cardEl.innerHTML, /data-badge="CACHED"/, "open wind card must show CACHED on cached reply");
  assert.match(cardEl.innerHTML, /Cached · /);

  // (b3) Reconnect with fresh non-cached HTTP 200 -> restores live WIND on marker + open card
  fetchCalls.length = 0;
  obsResponder = () => Promise.resolve({
    ok: true, status: 200, headers: { get: () => null },
    json: async () => makeObs(T0 - 10 * MIN, T0 - 2 * MIN)
  });
  events.dispatchEvent(new Event("online"));
  await flush();
  mkEl = ctx.groups.wind.items[0].el;
  assert.equal(mkEl.classList.contains("none"), false, "marker must restore live on fresh 200");
  assert.match(mkEl.getAttribute("aria-label"), /16 kt, gusts 20 kt/);
  assert.match(mkEl.getAttribute("title") || mkEl.title || "", /16 kt, gusts 20 kt/);
  assert.match(cardEl.innerHTML, /data-badge="WIND"/, "open wind card must restore WIND on fresh 200");
  assert.match(cardEl.innerHTML, /Observed /);

  // (c) Aging past stale_after_h (2h) on the existing 60-second tick -> marker + open card flip to STALE
  now = T0 + 2 * HOUR + 5 * MIN;
  intervals[0].fn();
  mkEl = ctx.groups.wind.items[0].el;
  assert.equal(mkEl.classList.contains("none"), true, "marker must become stale on 60s tick after stale_after_h");
  assert.match(mkEl.getAttribute("aria-label"), /live wind unavailable/);
  assert.match(mkEl.getAttribute("title") || mkEl.title || "", /live wind unavailable/);
  assert.match(cardEl.innerHTML, /data-badge="STALE"/, "open wind card must refresh to STALE on 60s tick");
  assert.match(cardEl.innerHTML, /Stale wind reading/);
});

test("Weather strip & panel: refresh wind obs on offline, reconnect (500 / X-Salish-Cached / 200), and aging past stale_after_h", async () => {
  const T0 = Date.parse("2026-12-25T20:50:00Z"); // 12:50 PM PT
  let now = T0;
  let online = true;
  const events = new EventTarget();
  const intervals = [];
  const store = new Map();

  const makeGrid = () => {
    const vals = [];
    for (let h = -2; h < 24; h++) vals.push({ validTime: iso(T0 + h * HOUR) + "/PT1H", value: 10 });
    return {
      properties: {
        updateTime: iso(T0 - 15 * MIN),
        windSpeed: { uom: "wmoUnit:km_h-1", values: vals },
        windGust: { uom: "wmoUnit:km_h-1", values: [] },
        windDirection: { values: vals.map((v) => ({ validTime: v.validTime, value: 180 })) },
        probabilityOfPrecipitation: { values: vals.map((v) => ({ validTime: v.validTime, value: 20 })) },
        temperature: { values: vals.map((v) => ({ validTime: v.validTime, value: 8 })) },
        maxTemperature: { values: vals.map((v) => ({ validTime: v.validTime, value: 10 })) },
        minTemperature: { values: vals.map((v) => ({ validTime: v.validTime, value: 5 })) },
        skyCover: { values: vals.map((v) => ({ validTime: v.validTime, value: 50 })) },
        waveHeight: { values: [] },
        weather: { values: [] }
      }
    };
  };
  const makeObs = (obsTime, genTime) => ({
    stale_after_h: 2,
    generated_utc: iso(genTime),
    stations: {
      "46120": {
        name: "Point Wells WA (UW buoy)", lat: 47.761, lon: -122.397, status: "ok",
        observed_utc: iso(obsTime), wind_dir_deg: 140, wind_kt: 15.6, gust_kt: null
      }
    }
  });
  let windResponder = () => Promise.resolve({
    ok: true, status: 200, headers: { get: () => null },
    json: async () => makeObs(T0 - 20 * MIN, T0 - 5 * MIN)
  });

  const stripEl = makeFakeEl("button");
  stripEl.id = "wxStrip";
  let panelEl = null;
  const bodyEl = makeFakeEl("body");
  const headEl = makeFakeEl("head");
  const origAppend = bodyEl.appendChild.bind(bodyEl);
  bodyEl.appendChild = (ch) => { if (ch.id === "wxPanel") panelEl = ch; return origAppend(ch); };

  const sb = {
    Date: makeFrozenDate(() => now),
    URL, Event, CustomEvent, AbortController,
    location: new URL("https://site.test/map"),
    navigator: { get onLine() { return online; } },
    localStorage: {
      getItem: (k) => (store.has(k) ? store.get(k) : null),
      setItem: (k, v) => store.set(k, String(v))
    },
    addEventListener: events.addEventListener.bind(events),
    dispatchEvent: events.dispatchEvent.bind(events),
    setTimeout: () => 0, clearTimeout: () => {},
    setInterval: (fn, ms) => { intervals.push({ fn, ms }); return intervals.length; },
    clearInterval: () => {},
    requestAnimationFrame: (fn) => fn(),
    SalishReady: true,
    SalishMap: { getCenter: () => ({ lat: 47.76, lng: -122.40 }), on: () => {} },
    document: {
      hidden: false,
      documentElement: { classList: { toggle: () => {} } },
      addEventListener: events.addEventListener.bind(events),
      getElementById: (id) => (id === "wxStrip" ? stripEl : id === "wxPanel" ? panelEl : null),
      querySelector: () => null,
      querySelectorAll: () => [],
      createElement: (t) => {
        const e = makeFakeEl(t);
        const origSetId = Object.getOwnPropertyDescriptor(e, "id");
        e.querySelector = () => makeFakeEl("button");
        return e;
      },
      head: headEl,
      body: bodyEl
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
      if (u.includes("/alerts/active")) return Promise.resolve({ ok: true, status: 200, headers: { get: () => null }, json: async () => ({ features: [] }) });
      return Promise.reject(new Error("unexpected url " + u));
    },
    console
  };
  sb.window = sb;
  vm.createContext(sb);
  vm.runInContext(read("site/time.js"), sb, { filename: "site/time.js" });
  vm.runInContext(read("site/weather.js"), sb, { filename: "site/weather.js" });
  await flush(8);

  assert.ok(panelEl, "wxPanel should be created");
  assert.match(stripEl.innerHTML, /20m ago/, "initial strip shows live wind obs");
  assert.match(panelEl.innerHTML, /Live wind:/, "initial panel shows Live wind:");

  // Go offline -> strip & panel suppress Live wind
  online = false;
  events.dispatchEvent(new Event("offline"));
  assert.match(stripEl.innerHTML, /Offline · last obs 12:30 PM/);
  assert.doesNotMatch(panelEl.innerHTML, /Live wind:/);
  assert.match(panelEl.innerHTML, /Offline · last obs 12:30 PM:/);

  // Reconnect where live_obs.json returns HTTP 500 -> panel/strip must NOT flash Live wind
  online = true;
  windResponder = () => Promise.resolve({ ok: false, status: 500, headers: { get: () => null }, json: async () => ({}) });
  events.dispatchEvent(new Event("online"));
  await flush(8);
  assert.doesNotMatch(panelEl.innerHTML, /Live wind:/, "500 on live_obs.json reconnect must not show Live wind:");
  assert.match(stripEl.innerHTML, /Offline · last obs 12:30 PM/);

  // Reconnect where live_obs.json returns X-Salish-Cached: 1 -> must show Cached, not Live wind
  windResponder = () => Promise.resolve({
    ok: true, status: 200,
    headers: { get: (k) => (k === "X-Salish-Cached" || k.toLowerCase() === "x-salish-cached" ? "1" : null) },
    json: async () => makeObs(T0 - 20 * MIN, T0 - 5 * MIN)
  });
  events.dispatchEvent(new Event("salish:online"));
  await flush(8);
  assert.doesNotMatch(panelEl.innerHTML, /Live wind:/, "X-Salish-Cached on live_obs.json must not show Live wind:");
  assert.match(stripEl.innerHTML, /Cached · 12:30 PM/);

  // Reconnect with fresh non-cached HTTP 200 -> restores Live wind
  windResponder = () => Promise.resolve({
    ok: true, status: 200, headers: { get: () => null },
    json: async () => makeObs(T0 - 10 * MIN, T0 - 2 * MIN)
  });
  events.dispatchEvent(new Event("online"));
  await flush(8);
  assert.match(panelEl.innerHTML, /Live wind:/, "fresh 200 live_obs.json must restore Live wind:");
  assert.match(stripEl.innerHTML, /10m ago/);

  // Age past stale_after_h (2h) on 60s sweep -> strip & panel switch to stale
  const tick60 = intervals.find((x) => x.ms === 60000);
  assert.ok(tick60, "weather.js should have its 60s sweep interval");
  now = T0 + 2 * HOUR + 5 * MIN;
  tick60.fn();
  assert.match(stripEl.innerHTML, /stale/, "strip must show stale after aging past stale_after_h");
  assert.doesNotMatch(panelEl.innerHTML, /Live wind:/);
  assert.match(panelEl.innerHTML, /Stale wind reading:/, "panel must show Stale wind reading after aging");
});

test("App Reset (layersClear) and restoreLayerToggles keep #stLayer disabled while stocking is pending", () => {
  const appJs = read("site/app.js");
  const start = appJs.indexOf("  function restoreLayerToggles() {");
  const end = appJs.indexOf("  if (lyWxBtn) lyWxBtn.addEventListener");
  assert.ok(start > 0 && end > start);

  const stCheckbox = makeFakeEl("input");
  stCheckbox.id = "stLayer";
  stCheckbox.type = "checkbox";
  stCheckbox.disabled = true;
  stCheckbox.checked = false;

  const windCheckbox = makeFakeEl("input");
  windCheckbox.type = "checkbox";
  windCheckbox.setAttribute("data-layer", "wind");
  windCheckbox.checked = false;

  const layersClear = makeFakeEl("button");
  const btn = makeFakeEl("button");
  const layersCountEl = makeFakeEl("span");
  const panel = makeFakeEl("aside");
  panel.querySelectorAll = (sel) => (sel === 'input[type="checkbox"]' ? [stCheckbox, windCheckbox] : []);
  panel.querySelector = () => null;

  let desiredCalls = [];
  let syncCalls = 0;
  const ctx = {
    Event,
    panel, btn, layersClose: null, layersClear, lyWxBtn: null, layersCountEl,
    LAYERS_OPEN_KEY: "st_layers_v2", LAYERS_STATE_KEY: "st-layers-v1",
    DEFAULT_ON: { wind: 1, stLayer: 1 },
    layersReturnAfterCard: false, restoringLayers: false,
    document: {
      getElementById: () => null,
      documentElement: { style: { setProperty: () => {}, removeProperty: () => {} } },
      body: { classList: { toggle: () => {} } }
    },
    window: {},
    setTimeout: () => 0,
    lsGetSafe: () => JSON.stringify({ stLayer: true, wind: true }),
    lsSetSafe: () => {},
    savedLayers: () => ({ stLayer: true, wind: true }),
    saveLayerToggles: () => {},
    layerKeyOf: (el) => el.id || el.getAttribute("data-layer") || "",
    phone: () => false, card: { hidden: true }, sheet: null, deskHotOpen: false,
    syncPhoneDock: () => {},
    SalishStocking: {
      setDesired: (w) => { desiredCalls.push(w); },
      syncControl: (c) => { syncCalls++; c.disabled = true; c.checked = false; }
    }
  };
  ctx.window = ctx;
  ctx.window.addEventListener = () => {};
  vm.runInNewContext(appJs.slice(start, end) + "\nthis.restoreLayerToggles = restoreLayerToggles;", ctx, { filename: "site/app.js" });

  ctx.restoreLayerToggles();
  assert.equal(stCheckbox.disabled, true, "restoreLayerToggles must not re-enable pending #stLayer");
  assert.equal(stCheckbox.checked, false, "restoreLayerToggles must keep pending #stLayer unchecked");
  assert.equal(windCheckbox.checked, true, "restoreLayerToggles still restores normal enabled toggles");
  assert.deepEqual(desiredCalls, [true]);
  assert.equal(syncCalls, 1);

  windCheckbox.checked = false;
  layersClear.click();
  assert.equal(stCheckbox.disabled, true, "layersClear must not re-enable pending #stLayer");
  assert.equal(stCheckbox.checked, false, "layersClear must keep pending #stLayer unchecked");
  assert.equal(windCheckbox.checked, true, "layersClear still resets normal enabled toggles to default");
  assert.deepEqual(desiredCalls, [true, true]);
  assert.equal(syncCalls, 2);
});

test("Atlas recheck #1: Weather windSnapGen discards delayed refresh A (16 kt) settling after newer B (35 kt or 500) + pageshow", async () => {
  const T0 = Date.parse("2026-12-25T20:50:00Z");
  let now = T0;
  let online = true;
  const events = new EventTarget();
  const store = new Map();
  const makeGrid = () => {
    const vals = [];
    for (let h = -2; h < 24; h++) vals.push({ validTime: iso(T0 + h * HOUR) + "/PT1H", value: 10 });
    return {
      properties: {
        updateTime: iso(T0 - 15 * MIN),
        windSpeed: { uom: "wmoUnit:km_h-1", values: vals },
        windGust: { uom: "wmoUnit:km_h-1", values: [] },
        windDirection: { values: vals.map((v) => ({ validTime: v.validTime, value: 180 })) },
        probabilityOfPrecipitation: { values: vals.map((v) => ({ validTime: v.validTime, value: 20 })) },
        temperature: { values: vals.map((v) => ({ validTime: v.validTime, value: 8 })) },
        maxTemperature: { values: vals.map((v) => ({ validTime: v.validTime, value: 10 })) },
        minTemperature: { values: vals.map((v) => ({ validTime: v.validTime, value: 5 })) },
        skyCover: { values: vals.map((v) => ({ validTime: v.validTime, value: 50 })) },
        waveHeight: { values: [] },
        weather: { values: [] }
      }
    };
  };
  const makeObs = (kt) => ({
    stale_after_h: 2,
    generated_utc: iso(T0 - 5 * MIN),
    stations: {
      "46120": {
        name: "Point Wells WA (UW buoy)", lat: 47.761, lon: -122.397, status: "ok",
        observed_utc: iso(T0 - 20 * MIN), wind_dir_deg: 140, wind_kt: kt, gust_kt: null
      }
    }
  });

  let resolveA;
  let windCall = 0;
  const stripEl = makeFakeEl("button");
  stripEl.id = "wxStrip";
  let panelEl = null;
  const bodyEl = makeFakeEl("body");
  const origAppend = bodyEl.appendChild.bind(bodyEl);
  bodyEl.appendChild = (ch) => { if (ch.id === "wxPanel") panelEl = ch; return origAppend(ch); };

  const sb = {
    Date: makeFrozenDate(() => now),
    URL, Event, CustomEvent, AbortController,
    location: new URL("https://site.test/map"),
    navigator: { get onLine() { return online; } },
    localStorage: { getItem: (k) => (store.has(k) ? store.get(k) : null), setItem: (k, v) => store.set(k, String(v)) },
    addEventListener: events.addEventListener.bind(events),
    dispatchEvent: events.dispatchEvent.bind(events),
    setTimeout: () => 0, clearTimeout: () => {}, setInterval: () => 0, clearInterval: () => {},
    requestAnimationFrame: (fn) => fn(),
    SalishReady: true,
    SalishMap: { getCenter: () => ({ lat: 47.76, lng: -122.40 }), on: () => {} },
    document: {
      hidden: false,
      documentElement: { classList: { toggle: () => {} } },
      addEventListener: events.addEventListener.bind(events),
      getElementById: (id) => (id === "wxStrip" ? stripEl : id === "wxPanel" ? panelEl : null),
      querySelector: () => null,
      querySelectorAll: () => [],
      createElement: (t) => { const e = makeFakeEl(t); e.querySelector = () => makeFakeEl("button"); return e; },
      head: makeFakeEl("head"),
      body: bodyEl
    },
    fetch: (url) => {
      const u = String(url);
      if (u.includes("live_obs.json")) {
        windCall++;
        if (windCall === 1) return new Promise((r) => { resolveA = r; });
        if (windCall === 2) return Promise.resolve({ ok: true, status: 200, headers: { get: () => null }, json: async () => makeObs(35) });
        return Promise.resolve({ ok: false, status: 500, headers: { get: () => null }, json: async () => ({}) });
      }
      if (u.includes("/points/")) return Promise.resolve({
        ok: true, status: 200, headers: { get: () => null },
        json: async () => ({ properties: { gridId: "SEW", gridX: 120, gridY: 70, forecastGridData: "https://api.weather.gov/gridpoints/SEW/120,70", forecastZone: "https://api.weather.gov/zones/forecast/PZZ135", relativeLocation: { properties: { city: "Edmonds" } } } })
      });
      if (u.includes("/gridpoints/")) return Promise.resolve({ ok: true, status: 200, headers: { get: () => null }, json: async () => makeGrid() });
      if (u.includes("/zones/forecast/PZZ135/forecast")) return Promise.resolve({ ok: true, status: 200, headers: { get: () => null }, json: async () => ({ properties: { periods: [] } }) });
      if (u.includes("/zones/forecast/PZZ135")) return Promise.resolve({ ok: true, status: 200, headers: { get: () => null }, json: async () => ({ properties: { name: "Puget Sound" } }) });
      if (u.includes("/alerts/active")) return Promise.resolve({ ok: true, status: 200, headers: { get: () => null }, json: async () => ({ features: [] }) });
      return Promise.reject(new Error("unexpected " + u));
    },
    console
  };
  sb.window = sb;
  vm.createContext(sb);
  vm.runInContext(read("site/time.js"), sb, { filename: "site/time.js" });
  vm.runInContext(read("site/weather.js"), sb, { filename: "site/weather.js" });
  await flush(6);
  assert.equal(windCall, 1, "delayed refresh A is in-flight");

  // Offline -> online triggers B (35 kt)
  online = false;
  events.dispatchEvent(new Event("offline"));
  online = true;
  events.dispatchEvent(new Event("online"));
  await flush(8);
  assert.match(stripEl.innerHTML, /35 kt/, "refresh B (35 kt) is rendered");

  // Now delayed A (16 kt) finally settles + pageshow fires
  resolveA({ ok: true, status: 200, headers: { get: () => null }, json: async () => makeObs(16) });
  await flush(6);
  events.dispatchEvent(new Event("pageshow"));
  assert.match(stripEl.innerHTML, /35 kt/, "delayed A (16 kt) must NOT overwrite newer B (35 kt)");
  assert.doesNotMatch(stripEl.innerHTML, /16 kt/, "stale delayed 16 kt must be discarded");

  // Now offline -> online where C returns 500, and verify offline/degraded is preserved
  online = false;
  events.dispatchEvent(new Event("offline"));
  online = true;
  events.dispatchEvent(new Event("online"));
  await flush(8);
  assert.doesNotMatch(panelEl.innerHTML, /Live wind:/, "500 reconnect must keep Live wind suppressed");
});

test("Atlas recheck #2: App second reconnect while first is in-flight issues fresh no-store fetch and discards superseded earlier response", async () => {
  const T0 = Date.parse("2026-12-25T20:50:00Z");
  let now = T0;
  let online = true;
  const appJs = read("site/app.js");
  const block = (start, end) => {
    const i = appJs.indexOf(start), j = appJs.indexOf(end, i);
    assert.ok(i >= 0 && j > i, "block anchor: " + start);
    return appJs.slice(i, j);
  };
  const events = new EventTarget();
  const makeObs = (kt) => ({
    stale_after_h: 2, generated_utc: iso(T0 - 5 * MIN),
    stations: { "46120": { name: "Point Wells WA (UW buoy)", lat: 47.761, lon: -122.397, status: "ok", observed_utc: iso(T0 - 20 * MIN), wind_dir_deg: 140, wind_kt: kt, gust_kt: null } }
  });
  let windCalls = 0, resolveFirstReconnect;
  const cardEl = makeFakeEl("aside");
  cardEl.hidden = true;
  const windBox = makeFakeEl("input");
  windBox.checked = true;

  const ctx = {
    HOUR, Date: makeFrozenDate(() => now), Math, Object, isFinite, console, URL, Event, CustomEvent, AbortController,
    setTimeout: () => 0, clearTimeout: () => {}, setInterval: () => 0, clearInterval: () => {},
    location: new URL("https://site.test/map"),
    navigator: { get onLine() { return online; } },
    localStorage: { getItem: () => null, setItem: () => {} },
    addEventListener: events.addEventListener.bind(events),
    dispatchEvent: events.dispatchEvent.bind(events),
    fetch: (url) => {
      if (String(url).includes("live_obs.json")) {
        windCalls++;
        if (windCalls === 1) return Promise.resolve({ ok: true, status: 200, headers: { get: () => null }, json: async () => makeObs(12) });
        if (windCalls === 2) return new Promise((r) => { resolveFirstReconnect = r; });
        return Promise.resolve({ ok: true, status: 200, headers: { get: () => null }, json: async () => makeObs(35) });
      }
      return Promise.resolve({ ok: true, status: 200, headers: { get: () => null }, json: async () => ({ currents: {} }) });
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
    maplibregl: { Marker: class { setLngLat() { return this; } addTo() { return this; } remove() {} }, LngLat: { convert: (ll) => ({ lng: ll[0], lat: ll[1] }) } },
    groups: { currents: { items: [] }, wind: { items: [], obs: null } },
    markers: { currents: [], wind: [] },
    currentEls: {}, predData: null, bootData: null, bootStale: false, openCurrent: null, openWind: null,
    card: cardEl, cardLngLat: null, activeCardRef: null, opening: null,
    waterPoint: () => ({ lat: 47.76, lon: -122.40 }),
    markFirstPaint() {}, paintTideAnswer() {}, paintHome() {}, paintMarker() {}, recluster() {},
    SalishStationAffinity: { build: (a) => a },
    arrow: () => "<svg></svg>", compass: () => "SE", phraseHeadline: (p) => p.join(", "), esc: (s) => String(s),
    pt: (s) => ctx.SalishTime.clock(Date.parse(s)),
    hero: (lat, lon, kind, badge, name) => `<div class="hero" data-badge="${badge}">${name}</div>`,
    safetyHTML: () => "", mountCardChrome(html) { cardEl.innerHTML = html; },
    openCard(html, lngLat) { ctx.openCurrent = null; ctx.cardLngLat = lngLat ? { lng: lngLat[0], lat: lngLat[1] } : null; cardEl.innerHTML = html; cardEl.hidden = false; },
    setGroup(name, on) { if (name === "wind" && on && ctx.groups.wind.obs) ctx.mountWind(ctx.groups.wind.obs); }
  };
  ctx.window = ctx;
  vm.createContext(ctx);
  vm.runInContext(read("site/time.js"), ctx, { filename: "site/time.js" });
  vm.runInContext(read("site/weather.js"), ctx, { filename: "site/weather.js" });
  const appCode =
    block("  function getJSON(", "  var bootData =") +
    "var isDragging = false;\nfunction refreshAlertsRow() {}\nfunction invalidateMovedAlerts() {}\nfunction paintBoot() {}\nfunction renderAlertsRow() {}\nfunction addCurrents() {}\nfunction refreshCurrentCard() {}\n" +
    block("  // ---- wind (markers mount only while Layers > Live wind is on) ----", "  // ---- moon (approximate") +
    block('  map.on("move", function () { if (!isDragging) invalidateMovedAlerts(); });', "  // First paint: tiny boot.json") +
    block("  // First paint: tiny boot.json", '  card.addEventListener("click"');
  vm.runInContext(appCode, ctx, { filename: "site/app.js" });

  ctx.loadMapData();
  await flush();
  ctx.groups.wind.items[0].el.click();
  assert.match(cardEl.innerHTML, /12 kt/);

  // Offline -> first reconnect (in-flight, delayed)
  online = false;
  events.dispatchEvent(new Event("offline"));
  online = true;
  events.dispatchEvent(new Event("online"));
  await flush();
  assert.equal(windCalls, 2, "first reconnect started");

  // Second reconnect while first is STILL in-flight -> must NOT be swallowed!
  events.dispatchEvent(new Event("online"));
  await flush();
  assert.equal(windCalls, 3, "second reconnect while first is in-flight must issue a fresh fetch");
  assert.match(cardEl.innerHTML, /35 kt/, "second reconnect result (35 kt) applied to open card");

  // Delayed first reconnect (16 kt) settles late -> must be discarded!
  resolveFirstReconnect({ ok: true, status: 200, headers: { get: () => null }, json: async () => makeObs(16) });
  await flush();
  assert.match(cardEl.innerHTML, /35 kt/, "delayed first reconnect (16 kt) must NOT overwrite 35 kt");
  assert.doesNotMatch(cardEl.innerHTML, /16 kt/);
});

test("Atlas recheck #3: Home bootGen discards delayed initial 200 settling after offline + reconnect 500", async () => {
  const T0 = Date.parse("2026-12-25T15:00:00Z");
  let call = 0, resolveInitial;
  const h = mountHomeHarness(T0, () => {
    call++;
    if (call === 1) return new Promise((r) => { resolveInitial = r; });
    return Promise.resolve({ ok: false, status: 500, headers: { get: () => null }, json: async () => ({}) });
  });
  await flush();
  assert.equal(call, 1, "initial boot fetch is pending");

  // Go offline, then reconnect with HTTP 500
  h.setOnline(false);
  h.emit("offline");
  h.setOnline(true);
  h.emit("online");
  await flush();
  assert.equal(call, 2);
  assert.doesNotMatch(h.liveSpan.textContent, /\bLIVE\b/);

  // Delayed initial 200 now settles -> MUST be discarded and NEVER restore LIVE!
  resolveInitial({
    ok: true, status: 200, headers: { get: () => null },
    json: async () => ({ generated_utc: iso(T0 - 5 * MIN), pulse: makePulse(T0) })
  });
  await flush();
  assert.doesNotMatch(h.liveSpan.textContent, /\bLIVE\b/, "delayed initial 200 settling after reconnect 500 must NEVER restore LIVE");
  assert.equal(h.bar.classList.contains("is-stale"), true);
});

test("Atlas recheck #4: null / undefined / empty / bad / NaN / Infinity wind_kt never renders LIVE, 0 kt, or NaN kt", () => {
  const T0 = Date.parse("2026-12-25T20:50:00Z");
  const noop = () => {};
  const sb = {
    Date: makeFrozenDate(() => T0),
    window: {},
    document: {
      documentElement: { classList: { toggle: noop } },
      addEventListener: noop, getElementById: () => null, querySelector: () => null,
      querySelectorAll: () => [], createElement: (t) => makeFakeEl(t),
      head: { appendChild: noop }, body: { appendChild: noop }
    },
    navigator: { onLine: true },
    localStorage: { getItem: () => null, setItem: noop },
    location: { href: "https://example.test/" },
    CustomEvent: class { constructor(t, i) { this.type = t; this.detail = i && i.detail; } },
    Event: class { constructor(t) { this.type = t; } },
    setTimeout: () => 0, clearTimeout: noop, setInterval: () => 0, clearInterval: noop,
    console
  };
  sb.window = sb;
  sb.window.addEventListener = noop;
  sb.window.dispatchEvent = noop;
  vm.runInNewContext(read("site/time.js"), sb, { filename: "site/time.js" });
  vm.runInNewContext(read("site/weather.js"), sb, { filename: "site/weather.js" });
  const W = sb.SalishWeather;

  const appJs = read("site/app.js");
  const mountWindSrc = appJs.slice(appJs.indexOf("  function mountWind(obs) {"), appJs.indexOf("  // ---- moon"));

  for (const badKt of [null, undefined, "", "bad", NaN, Infinity]) {
    const station = {
      name: "Point Wells WA", lat: 47.761, lon: -122.397, status: "ok",
      observed_utc: iso(T0 - 15 * MIN), wind_dir_deg: 140, wind_kt: badKt, gust_kt: badKt
    };
    const feed = { stale_after_h: 2, generated_utc: iso(T0 - 5 * MIN), stations: { "46120": station } };

    // weather.js pickWindObs, windMarkerState, windObsHTML
    assert.equal(W.pickWindObs(feed, 47.76, -122.40, T0), null, "pickWindObs must reject wind_kt=" + String(badKt));
    const mkState = W.windMarkerState(feed, station, T0);
    assert.equal(mkState.live, false, "windMarkerState.live must be false for wind_kt=" + String(badKt));
    assert.equal(mkState.fresh, false, "windMarkerState.fresh must be false for wind_kt=" + String(badKt));
    assert.notEqual(mkState.badge, "WIND", "windMarkerState.badge must not be WIND for wind_kt=" + String(badKt));
    const htmlOut = W.windObsHTML({ id: "46120", name: "Point Wells", wind_kt: badKt, gust_kt: badKt, wind_dir_deg: 140, obsMs: T0 - 15 * MIN, ageMs: 15 * MIN, stale: false });
    assert.equal(htmlOut.html, "", "windObsHTML must not render html for wind_kt=" + String(badKt));
    assert.doesNotMatch(htmlOut.text, /0 kt|NaN kt/i);

    // app.js mountWind marker + card
    const made = [], cards = [];
    const ctx = {
      HOUR, Date: makeFrozenDate(() => T0), Math, Object, isFinite, console,
      window: { SalishWeather: W }, navigator: { onLine: true },
      document: { createElement: () => { const e = makeFakeEl("button"); made.push(e); return e; } },
      maplibregl: { Marker: class { setLngLat() { return this; } addTo() { return this; } } },
      map: {}, groups: { wind: { items: [] } },
      arrow: () => "<svg></svg>", compass: () => "SE", phraseHeadline: (p) => p.join(", "),
      esc: (s) => String(s), pt: () => "12:35 PM",
      hero: (lat, lon, kind, badge, name) => `<div data-badge="${badge}">${name}</div>`,
      safetyHTML: () => "", openCard(html) { cards.push(html); }
    };
    vm.runInNewContext(mountWindSrc + "\nthis.mountWind = mountWind;", ctx);
    ctx.mountWind(feed);
    assert.equal(made.length, 1);
    assert.equal(made[0].classList.contains("none"), true, "marker must be 'none' for wind_kt=" + String(badKt));
    assert.match(made[0].getAttribute("aria-label"), /live wind unavailable/, "aria-label for wind_kt=" + String(badKt));
    assert.doesNotMatch(made[0].getAttribute("aria-label"), /0 kt|NaN kt/i);
    made[0].click();
    assert.match(cards[0], /Wind reading unavailable/, "card headline for wind_kt=" + String(badKt));
    assert.doesNotMatch(cards[0], /0 kt|NaN kt|data-badge="WIND"|Observed /i, "card must not show 0 kt/NaN kt/WIND/Observed for wind_kt=" + String(badKt));
  }
});

test("Atlas recheck #5: restoreLayerToggles passes { fromRestore: true } and respects SalishStocking.hasExplicitIntent()", () => {
  const appJs = read("site/app.js");
  const start = appJs.indexOf("  function restoreLayerToggles() {");
  const end = appJs.indexOf("  if (lyWxBtn) lyWxBtn.addEventListener");
  const stCheckbox = makeFakeEl("input");
  stCheckbox.id = "stLayer";
  stCheckbox.type = "checkbox";
  stCheckbox.disabled = true;
  stCheckbox.checked = false;

  const panel = makeFakeEl("aside");
  panel.querySelectorAll = (sel) => (sel === 'input[type="checkbox"]' ? [stCheckbox] : []);
  panel.querySelector = () => null;

  let explicit = false;
  const calls = [];
  const ctx = {
    Event, panel, btn: makeFakeEl("button"), layersClose: null, layersClear: null, lyWxBtn: null, layersCountEl: makeFakeEl("span"),
    LAYERS_OPEN_KEY: "st_layers_v2", LAYERS_STATE_KEY: "st-layers-v1",
    DEFAULT_ON: { stLayer: 1 }, layersReturnAfterCard: false, restoringLayers: false,
    document: { getElementById: () => null, documentElement: { style: { setProperty: () => {}, removeProperty: () => {} } }, body: { classList: { toggle: () => {} } } },
    window: {}, setTimeout: () => 0, lsGetSafe: () => null, lsSetSafe: () => {},
    savedLayers: () => ({ stLayer: false }), saveLayerToggles: () => {},
    layerKeyOf: (el) => el.id || "",
    phone: () => false, card: { hidden: true }, sheet: null, deskHotOpen: false, syncPhoneDock: () => {},
    SalishStocking: {
      hasExplicitIntent: () => explicit,
      setDesired: (w, opts) => { calls.push({ w, opts }); },
      syncControl: (c) => { c.disabled = true; c.checked = false; }
    }
  };
  ctx.window = ctx;
  ctx.window.addEventListener = () => {};
  vm.runInNewContext(appJs.slice(start, end) + "\nthis.restoreLayerToggles = restoreLayerToggles;", ctx, { filename: "site/app.js" });

  // Without explicit intent: passes { fromRestore: true }
  ctx.restoreLayerToggles();
  assert.deepEqual(JSON.parse(JSON.stringify(calls)), [{ w: false, opts: { fromRestore: true } }], "restoreLayerToggles must pass { fromRestore: true }");

  // With explicit intent (e.g. Reset or Shore clicked during boot): skips re-applying stale saved stLayer
  explicit = true;
  ctx.restoreLayerToggles();
  assert.equal(calls.length, 1, "restoreLayerToggles must skip setDesired when hasExplicitIntent() is true");
});
