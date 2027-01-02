// Step 2D W3 regression tests: shared SalishLiveGate.isTrulyLive predicate across
// Home pulse bar, Map weather strip & panel, wind markers, Conditions cards, and Verdict headers.
// Run: node --test tests/test_step2d_live_gate.mjs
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
  const el = {
    tagName: tag.toUpperCase(),
    className: "",
    textContent: "",
    innerHTML: "",
    title: "",
    hidden: false,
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
    setAttribute: (k, v) => attrs.set(k, String(v)),
    getAttribute: (k) => (attrs.has(k) ? attrs.get(k) : null),
    removeAttribute: (k) => attrs.delete(k),
    hasAttribute: (k) => attrs.has(k),
    appendChild: (child) => { children.push(child); return child; },
    insertBefore: (child) => { children.push(child); return child; },
    addEventListener: () => {},
    querySelector: () => null,
    querySelectorAll: () => [],
    closest: () => null,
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

test("shared SalishLiveGate.isTrulyLive predicate enforces online && !degraded && !showingSaved && freshWithinWindow", () => {
  const noop = () => {};
  const sb = {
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
    URLSearchParams,
    CustomEvent: class { constructor(t, i) { this.type = t; this.detail = i && i.detail; } },
    Event: class { constructor(t) { this.type = t; } },
    setTimeout: () => 0, clearTimeout: noop, setInterval: () => 0, clearInterval: noop,
    fetch: () => Promise.reject(new Error("unused")),
    console
  };
  sb.window = sb;
  sb.window.addEventListener = noop;
  sb.window.dispatchEvent = noop;
  vm.runInNewContext(read("site/time.js"), sb, { filename: "site/time.js" });
  vm.runInNewContext(read("site/weather.js"), sb, { filename: "site/weather.js" });
  vm.runInNewContext(read("site/home.js"), sb, { filename: "site/home.js" });
  vm.runInNewContext(read("site/conditions.js"), sb, { filename: "site/conditions.js" });
  vm.runInNewContext(read("site/verdict.js"), sb, { filename: "site/verdict.js" });

  const gate = sb.SalishLiveGate.isTrulyLive;
  assert.equal(sb.SalishWeather.isTrulyLive, gate, "weather.js shares SalishLiveGate.isTrulyLive");
  assert.equal(sb.SalishPulse.isTrulyLive, gate, "home.js shares SalishLiveGate.isTrulyLive");
  assert.equal(sb.SalishConditions.isTrulyLive, gate, "conditions.js shares SalishLiveGate.isTrulyLive");
  assert.equal(sb.SalishVerdict.isTrulyLive, gate, "verdict.js shares SalishLiveGate.isTrulyLive");

  assert.equal(gate({ online: true, degraded: false, showingSaved: false, freshWithinWindow: true }), true);
  assert.equal(gate({ online: false, degraded: false, showingSaved: false, freshWithinWindow: true }), false);
  assert.equal(gate({ online: true, degraded: true, showingSaved: false, freshWithinWindow: true }), false);
  assert.equal(gate({ online: true, degraded: false, showingSaved: true, freshWithinWindow: true }), false);
  assert.equal(gate({ online: true, degraded: false, cached: true, freshWithinWindow: true }), false);
  assert.equal(gate({ online: true, degraded: false, fromCache: true, freshWithinWindow: true }), false);
  assert.equal(gate({ online: true, degraded: false, showingSaved: false, freshWithinWindow: false }), false);
  assert.equal(gate({ online: true, degraded: false, showingSaved: false }), false, "fails closed without freshness");
  assert.equal(gate(null), false);
});

test("Home badge and pulse bar suppress LIVE when offline, cached, degraded, or aged, and recover on live reconnect", async () => {
  const T0 = Date.parse("2026-12-25T15:00:00Z"); // 7:00 AM PT
  let now = T0;
  let online = true;
  let bootResp = {
    ok: true,
    headers: { get: (k) => (k.toLowerCase() === "x-st-from-cache" ? "1" : null) },
    json: async () => ({ generated_utc: iso(T0 - 5 * MIN), pulse: makePulse(T0) })
  };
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
    fetch: () => Promise.resolve(bootResp),
    setTimeout: () => 0, clearTimeout: () => {}, setInterval: () => 0, clearInterval: () => {},
    console
  };
  sb.window = sb;
  sb.window.addEventListener = addListener;
  sb.window.dispatchEvent = () => {};
  vm.runInNewContext(read("site/home.js"), sb, { filename: "site/home.js" });

  // Direct pure badge() regression for Atlas's HIGH finding: recent obs visible + offline=true must NEVER be LIVE.
  const P = sb.SalishPulse;
  assert.equal(P.badge(true, T0 - 5 * MIN, true, true, true), "OFFLINE");
  assert.equal(P.badge(true, T0 - 5 * MIN, true, true, true, { obsStamp: "6:40 AM PT" }), "Offline · last obs 6:40 AM PT");
  assert.equal(P.badge(true, T0 - 5 * MIN, true, true, false, { cached: true, obsStamp: "6:40 AM PT" }), "Cached · 6:40 AM PT");
  assert.equal(P.badge(true, T0 - 5 * MIN, true, true, false, { degraded: true, obsStamp: "6:40 AM PT" }), "Offline · last obs 6:40 AM PT");
  assert.equal(P.badge(true, T0 - 5 * MIN, true, true, false), "LIVE");

  // Wait for initial load() (served from SW cache with x-st-from-cache: 1, still fresh inside 2h window).
  await new Promise((r) => setImmediate(r));
  assert.match(liveSpan.textContent, /^Cached · 6:40 AM PT$/);
  assert.doesNotMatch(liveSpan.textContent, /\bLIVE\b/);
  assert.equal(bar.classList.contains("is-stale"), true);

  // Transition offline while the same reading is still fresh within stale_after_h.
  online = false;
  emit("offline");
  assert.equal(liveSpan.textContent, "Offline · last obs 6:40 AM PT");
  assert.doesNotMatch(liveSpan.textContent, /\bLIVE\b/);
  assert.equal(bar.classList.contains("is-stale"), true);

  // Age the same reading past its 2 h window while still offline.
  now = T0 + 2 * HOUR + 10 * MIN;
  emit("offline");
  assert.equal(liveSpan.textContent, "OFFLINE");
  assert.doesNotMatch(liveSpan.textContent, /\bLIVE\b/);

  // Reconnect with a fresh live boot.json (no x-st-from-cache header).
  online = true;
  now = T0 + 5 * MIN;
  bootResp = {
    ok: true,
    headers: { get: () => null },
    json: async () => ({ generated_utc: iso(now - MIN), pulse: makePulse(now) })
  };
  emit("online");
  await new Promise((r) => setImmediate(r));
  assert.equal(liveSpan.textContent, "LIVE");
  assert.equal(bar.classList.contains("is-stale"), false);
});

test("Map weather strip, wind obs, and wind markers suppress LIVE when offline/degraded/cached and restore on reconnect", () => {
  const T0 = Date.parse("2026-12-25T20:50:00Z"); // 12:50 PM PT
  let now = T0;
  let online = true;
  const noop = () => {};
  const sb = {
    Date: makeFrozenDate(() => now),
    window: {},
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
    setTimeout: () => 0, clearTimeout: noop, setInterval: () => 0, clearInterval: noop,
    console
  };
  sb.window = sb;
  sb.window.addEventListener = noop;
  sb.window.dispatchEvent = noop;
  vm.runInNewContext(read("site/time.js"), sb, { filename: "site/time.js" });
  vm.runInNewContext(read("site/weather.js"), sb, { filename: "site/weather.js" });

  const W = sb.SalishWeather;
  const station = {
    name: "Point Wells WA (UW buoy)", lat: 47.761, lon: -122.397, status: "ok",
    observed_utc: "2026-12-25T20:30:00Z", wind_dir_deg: 140, wind_kt: 15.6, gust_kt: null
  };
  const liveFeed = { stale_after_h: 2, generated_utc: "2026-12-25T20:45:00Z", stations: { "46120": station } };
  const cachedFeed = Object.assign({ __fromCache: true }, liveFeed);

  // 1. Fresh + online + live feed -> truly live.
  const obsLive = W.pickWindObs(liveFeed, 47.76, -122.40, now);
  const stripLive = W.windObsHTML(obsLive);
  const mkLive = W.windMarkerState(liveFeed, station, now);
  assert.equal(obsLive.stale, false);
  assert.equal(stripLive.live, true);
  assert.doesNotMatch(stripLive.html, /is-stale/);
  assert.match(stripLive.text, /20m ago/);
  assert.equal(mkLive.live, true);
  assert.equal(mkLive.badge, "WIND");

  // 2. Same fresh reading, cached from SW (x-st-from-cache) -> suppressed, explicit Cached timestamp.
  const obsCached = W.pickWindObs(cachedFeed, 47.76, -122.40, now);
  const stripCached = W.windObsHTML(obsCached);
  const mkCached = W.windMarkerState(cachedFeed, station, now);
  assert.equal(obsCached.stale, false);
  assert.equal(stripCached.live, false);
  assert.match(stripCached.html, /is-stale/);
  assert.match(stripCached.text, /Cached · 12:30 PM/);
  assert.equal(mkCached.live, false);
  assert.equal(mkCached.badge, "CACHED");
  assert.match(mkCached.statusText, /Cached · .*12:30 PM/);

  // 3. Same fresh reading while offline -> suppressed, explicit Offline · last obs timestamp.
  online = false;
  const stripOff = W.windObsHTML(obsLive);
  const mkOff = W.windMarkerState(liveFeed, station, now);
  assert.equal(stripOff.live, false);
  assert.match(stripOff.html, /is-stale/);
  assert.match(stripOff.text, /Offline · last obs 12:30 PM/);
  assert.equal(mkOff.live, false);
  assert.equal(mkOff.badge, "OFFLINE");
  assert.match(mkOff.statusText, /Offline · last obs .*12:30 PM/);

  // 4. Same fresh reading while degraded -> suppressed, explicit Offline · last obs timestamp.
  online = true;
  const stripDeg = W.windObsHTML(obsLive, { degraded: true });
  const mkDeg = W.windMarkerState(liveFeed, station, now, { degraded: true });
  assert.equal(stripDeg.live, false);
  assert.match(stripDeg.text, /Offline · last obs 12:30 PM/);
  assert.equal(mkDeg.live, false);
  assert.equal(mkDeg.badge, "OFFLINE");

  // 5. Same reading ages past stale_after_h (2h + 1m) -> stale everywhere.
  now = Date.parse("2026-12-25T22:31:00Z");
  const obsStale = W.pickWindObs(liveFeed, 47.76, -122.40, now);
  const stripStale = W.windObsHTML(obsStale);
  const mkStale = W.windMarkerState(liveFeed, station, now);
  assert.equal(obsStale.stale, true);
  assert.equal(stripStale.live, false);
  assert.match(stripStale.text, /stale/);
  assert.equal(mkStale.live, false);
  assert.equal(mkStale.badge, "STALE");

  // 6. Reconnect with fresh live reading -> live restored.
  now = T0;
  online = true;
  const stripRecovered = W.windObsHTML(W.pickWindObs(liveFeed, 47.76, -122.40, now));
  const mkRecovered = W.windMarkerState(liveFeed, station, now);
  assert.equal(stripRecovered.live, true);
  assert.equal(mkRecovered.live, true);
  assert.equal(mkRecovered.badge, "WIND");
});

test("Conditions cards suppress live labels when cached/offline, preserve neutral USGS gap wording, and restore on reconnect", async () => {
  const T0 = Date.parse("2026-12-25T16:00:00Z"); // 8:00 AM PT
  let now = T0;
  let online = true;
  let fromCache = true;
  const listeners = new Map();
  const addListener = (type, fn) => {
    if (!listeners.has(type)) listeners.set(type, []);
    listeners.get(type).push(fn);
  };
  const emit = (type) => (listeners.get(type) || []).forEach((fn) => fn({ type }));

  const riversPayload = () => ({
    status: "ok",
    waters: { "green-river": { primary: "12113000", gauges: ["12113000"] } },
    gauges: {
      "12113000": {
        status: "ok", name: "GREEN RIVER NEAR AUBURN, WA",
        page_url: "https://waterdata.usgs.gov/monitoring-location/12113000/",
        readings: { flow_cfs: { status: "ok", value: 1420, observed_utc: iso(T0 - 15 * MIN) } },
        trend_24h: { direction: "steady", change_pct: 1 }
      }
    }
  });
  const tempsPayload = () => ({
    status: "ok",
    stations: {
      "9447130": {
        status: "ok", name: "Seattle", lat: 47.602, lon: -122.339, source: "coops",
        water_temp_c: 9.0, water_temp_f: 48.2, observed_utc: iso(T0 - 15 * MIN)
      }
    }
  });

  const sb = {
    Date: makeFrozenDate(() => now),
    window: {},
    document: {
      head: { appendChild: () => {} },
      createElement: (t) => makeFakeEl(t),
      querySelectorAll: () => []
    },
    navigator: { get onLine() { return online; } },
    Event: class { constructor(t) { this.type = t; } },
    fetch: (url) => {
      const data = url.includes("rivers.json") ? riversPayload()
        : url.includes("water_temp.json") ? tempsPayload()
        : { status: "ok", lakes: {} };
      return Promise.resolve({
        ok: true,
        headers: { get: (k) => (k.toLowerCase() === "x-st-from-cache" && fromCache ? "1" : null) },
        json: async () => data
      });
    },
    setTimeout: () => 0, clearTimeout: () => {},
    console
  };
  sb.window = sb;
  sb.window.addEventListener = addListener;
  sb.window.dispatchEvent = () => {};
  vm.runInNewContext(read("site/time.js"), sb, { filename: "site/time.js" });
  vm.runInNewContext(read("site/conditions.js"), sb, { filename: "site/conditions.js" });
  await sb.SalishConditions.ready;

  // 1. Fresh 15m reading served from cache -> "River · Cached" + "Cached · 7:45 AM PT" (never "River now" / "as of").
  const cachedHtml = sb.SalishConditions.waterHTML("green-river");
  assert.match(cachedHtml, /River · Cached/);
  assert.match(cachedHtml, /Cached · 7:45 AM PT/);
  assert.doesNotMatch(cachedHtml, /River now/);

  // 2. Same reading while offline -> "River · Offline" + "Offline · last obs 7:45 AM PT".
  online = false;
  const offlineHtml = sb.SalishConditions.waterHTML("green-river");
  assert.match(offlineHtml, /River · Offline/);
  assert.match(offlineHtml, /Offline · last obs 7:45 AM PT/);
  assert.doesNotMatch(offlineHtml, /River now/);

  // 3. Age the same reading past 6 h -> stale wording.
  now = T0 + 7 * HOUR;
  const staleHtml = sb.SalishConditions.waterHTML("green-river");
  assert.match(staleHtml, /Last reading 7:45 AM PT · stale/);

  // 4. Reconnect with live non-cached JSON -> restores "River now" + "as of 7:45 AM PT".
  now = T0;
  online = true;
  fromCache = false;
  emit("salish:online");
  await new Promise((r) => setImmediate(r));
  await new Promise((r) => setImmediate(r));
  const liveHtml = sb.SalishConditions.waterHTML("green-river");
  assert.match(liveHtml, /River now/);
  assert.match(liveHtml, /as of 7:45 AM PT/);

  // 5. Verify neutral USGS gap wording is preserved intact.
  assert.ok(read("site/conditions.js").includes("Latest USGS readings unavailable in SalishTides"));
});

test("Verdict headers suppress 'now' when offline, degraded, cached, or stale, and restore on reconnect", () => {
  const noop = () => {};
  const sb = {
    Date: makeFrozenDate(() => Date.parse("2026-12-28T22:10:00Z")),
    document: { getElementById: () => null, addEventListener: noop },
    navigator: { onLine: true },
    console
  };
  sb.window = sb;
  sb.window.addEventListener = noop;
  vm.runInNewContext(read("site/time.js"), sb, { filename: "site/time.js" });
  vm.runInNewContext(read("site/slack.js"), sb, { filename: "site/slack.js" });
  vm.runInNewContext(read("site/verdict.js"), sb, { filename: "site/verdict.js" });

  const V = sb.SalishVerdict, T = sb.SalishTime;
  const p = T.pt(sb.Date.now()), at = (h, mi) => T.fromPT(p.y, p.m, p.d, h, mi);
  const ev = {
    type: "slack", time_utc: new Date(at(14, 38)).toISOString(), label: "before ebb", weak_min: 120,
    win_start_utc: new Date(at(13, 38)).toISOString(), win_end_utc: new Date(at(15, 38)).toISOString()
  };
  const base = {
    now: at(14, 10), live: true, home: { id: "PUG1509", name: "Jefferson Head" }, link: true,
    slack: { ev }, windState: "ready", windText: "S 10–15 kt",
    windDegraded: false, windAsOf: "", windUpdated: at(10, 26), predAt: at(8, 46), predStale: false
  };

  // Online + live inside the fishing window -> "now"
  const liveOut = V.build(Object.assign({}, base, { offline: false, predCached: false }));
  assert.match(liveOut.text, /^Slack fishing window 2:08–3:08 PM · now · Next slack 2:38 PM predicted/);
  assert.match(liveOut.text, /NOAA 8:46 AM/);

  // Offline inside the fishing window with fresh predAt -> the fishing window + "Offline · NOAA prediction"
  const offOut = V.build(Object.assign({}, base, { offline: true, predCached: false }));
  assert.match(offOut.text, /^Slack fishing window 2:08–3:08 PM · Next slack 2:38 PM predicted/);
  assert.doesNotMatch(offOut.text, /Slack now|· now/);
  assert.match(offOut.text, /Offline · NOAA prediction 8:46 AM/);

  // Cached predictions inside the fishing window -> the fishing window + "Cached ·"
  const cachedOut = V.build(Object.assign({}, base, { offline: false, predCached: true }));
  assert.match(cachedOut.text, /^Slack fishing window 2:08–3:08 PM · Next slack 2:38 PM predicted/);
  assert.doesNotMatch(cachedOut.text, /Slack now|· now/);
  assert.match(cachedOut.text, /Cached · 8:46 AM/);

  // Degraded inside the fishing window -> the fishing window + "Offline · NOAA prediction"
  const degOut = V.build(Object.assign({}, base, { offline: false, degraded: true }));
  assert.match(degOut.text, /^Slack fishing window 2:08–3:08 PM · Next slack 2:38 PM predicted/);
  assert.doesNotMatch(degOut.text, /Slack now|· now/);
  assert.match(degOut.text, /Offline · NOAA prediction 8:46 AM/);

  // Stale predictions (>24 h) -> the fishing window + "stale"
  const staleOut = V.build(Object.assign({}, base, { predStale: true }));
  assert.match(staleOut.text, /^Slack fishing window 2:08–3:08 PM · Next slack 2:38 PM predicted/);
  assert.doesNotMatch(staleOut.text, /Slack now|· now/);
  assert.match(staleOut.text, /stale/);

  // Reconnect -> "now" restored
  const recOut = V.build(Object.assign({}, base, { offline: false, predCached: false, degraded: false, predStale: false }));
  assert.match(recOut.text, /^Slack fishing window 2:08–3:08 PM · now · Next slack 2:38 PM predicted/);
});
