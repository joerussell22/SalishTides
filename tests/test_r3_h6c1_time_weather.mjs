// SalishTides EVOLVE R3 · H6C1: Time Domain Validation, Warning Isolation & Hourly Series.
// Covers:
//   1. Consistent time-domain validation across time.js, app.js, weather.js:
//      finite parseable timestamp, strict calendar validity (no Feb 29 non-leap / Feb 30 / Apr 31 rollover),
//      calendar range lower & upper edges (2000-01-01 .. 2099-12-31), and declared feed coverage lower & upper edges.
//   2. Temporal holes stay "unknown": NEVER infer next event, direction, interpolated value, or slack
//      over a corrupted interval; preserve all other valid intervals & valid samples; invalid-only -> "unknown".
//   3. Marine warning isolation: unrelated injected paintBoot / render exceptions and failed boot reloads
//      leave any prior validated Gale Warning and its timestamp visible with unchanged expiry (never "Alerts unavailable").
//   4. weather.js hourlySeries / gridHours: tolerate null/missing/malformed validTime & incomplete/NaN samples
//      without throwing or emitting NaN, enforce declared coverage edges, and preserve exact absolute hour slots.
//   5. time.js guards: pt / clock / fromPT / set handle invalid/non-finite/out-of-range inputs without RangeError.
// Run: node --test tests/test_r3_h6c1_time_weather.mjs
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import vm from "node:vm";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const timeJs = fs.readFileSync(path.join(ROOT, "site", "time.js"), "utf8");
const appJs = fs.readFileSync(path.join(ROOT, "site", "app.js"), "utf8");
const weatherJs = fs.readFileSync(path.join(ROOT, "site", "weather.js"), "utf8");

const HOUR = 3600000;
const NOW = Date.parse("2026-12-26T18:00:00Z"); // Sat Dec 26 2026, 10:00 AM PST
const iso = (ms) => new Date(ms).toISOString();
// The tiny boot feed is local to scripts/fetch_boot.py's HOME_CENTRE.
// Use its actual point for the timing tests. Other waters are tested separately.
const BOOT_HOME = Object.freeze({lat: 47.80, lng: -122.46});

function block(src, start, end) {
  const i = src.indexOf(start);
  const j = src.indexOf(end, i);
  assert.ok(i >= 0 && j > i, `anchor not found: ${start} -> ${end}`);
  return src.slice(i, j);
}

function makeDateClass(getNow) {
  return class FakeDate extends Date {
    constructor(...args) {
      if (args.length === 0) super(getNow());
      else super(...args);
    }
    static now() { return getNow(); }
  };
}

function makeTimeHarness(nowMs = NOW) {
  let realNow = nowMs;
  const events = [];
  const ctx = {
    Date: makeDateClass(() => realNow),
    document: { documentElement: { classList: { toggle() {} } } },
    CustomEvent: class { constructor(t, i) { this.type = t; this.detail = i && i.detail; } },
    dispatchEvent(e) { events.push(e); },
    console, Math, Number, Object, Array, String, Boolean, isFinite, isNaN, Intl
  };
  ctx.window = ctx;
  vm.createContext(ctx);
  vm.runInContext(timeJs, ctx, { filename: "site/time.js" });
  return { T: ctx.SalishTime, events, setNow(ms) { realNow = ms; } };
}

function makeAppHarness(opts = {}) {
  let realNow = opts.now ?? NOW;
  const els = {};
  const ctx = {
    HOUR,
    Date: makeDateClass(() => realNow),
    document: {
      documentElement: { classList: { toggle() {} } },
      getElementById(id) {
        if (opts.elements && Object.prototype.hasOwnProperty.call(opts.elements, id)) return opts.elements[id];
        return els[id] ||= {
          hidden: true,
          innerHTML: "",
          _tc: "",
          get textContent() { return this._tc; },
          set textContent(v) { this._tc = String(v); this.innerHTML = String(v); }
        };
      }
    },
    navigator: { onLine: opts.online !== false },
    CustomEvent: class { constructor(t, i) { this.type = t; this.detail = i && i.detail; } },
    Event: class { constructor(t) { this.type = t; } },
    dispatchEvent() {},
    console: { warn() {}, error() {}, log() {} },
    Math, Object, Number, Array, String, Boolean, isFinite, isNaN, Intl,
    map: { getCenter: () => opts.center || BOOT_HOME },
    activeCardRef: null,
    opening: null,
    predData: opts.predData || null,
    waterPoint: () => {
      const c = opts.center || BOOT_HOME;
      return { lat: c.lat, lon: c.lng };
    },
    getJSON: opts.getJSON || (() => Promise.reject(new Error("no mock"))),
    paintTideAnswer() {},
    ...(opts.extra || {})
  };
  ctx.window = ctx;
  vm.createContext(ctx);
  if (opts.withTime !== false) {
    vm.runInContext(timeJs, ctx, { filename: "site/time.js" });
  }
  const code =
    block(appJs, "  function NOW()", "  function short(") +
    block(appJs, "  var bootData =", "  function valueAt(") +
    block(appJs, "  function valueAt(", "  // ---- charts") +
    block(appJs, "  var WEAK_KT =", "  var TIDE_KEY =") +
    block(appJs, "  var PAIR_KM =", "  function tideHeroChart(") +
    block(appJs, "  function exchanges(", "  function swingKind(") +
    block(appJs, "  function currentState(", "  function hero(") +
    block(appJs, "  function tideInfoFor(", "  function showTide(") +
    block(appJs, "  var bootRequest =", "  loadBoot();") +
    block(appJs, "  function loadMapData(", '  window.addEventListener("online"') +
    `\nthis._exp = {
      parseTs, coverageBoundsFor, paintBoot, loadBoot, loadMapData, renderAlertsRow, refreshAlertsRow,
      refreshBootRows, invalidateMovedAlerts,
      pt, valueAt, covers, cosSeries, currentFromEvents, tideFromEvents, inRange, scanEvents,
      slackWin, slackWindows, tideTags, turns, nextTurn, exchanges, currentState,
      tideInfoFor, formatTideNow, tideTurn,
      getAlertSnapshot: () => alertSnapshot,
      getBootStale: () => bootStale,
      setPredData: (p) => { predData = p; }
    };`;
  vm.runInContext(code, ctx, { filename: "site/app.js" });
  return { ctx, els, exp: ctx._exp, setNow(ms) { realNow = ms; } };
}

function makeWeatherHarness(opts = {}) {
  let realNow = opts.now ?? NOW;
  const ctx = {
    HOUR,
    Date: makeDateClass(() => realNow),
    navigator: { onLine: true },
    innerWidth: 390,
    AbortController, Promise, JSON, Math, Number, Object, Array, String, Boolean, Error, isFinite, isNaN, Intl,
    console: { warn() {}, error() {}, log() {} },
    localStorage: { getItem: () => null, setItem() {} },
    CustomEvent: class { constructor(t, i) { this.type = t; this.detail = i && i.detail; } },
    Event: class { constructor(t) { this.type = t; } },
    setTimeout(fn, ms) { const t = setTimeout(fn, ms); t.unref?.(); return t; },
    clearTimeout,
    setInterval() { return 0; },
    clearInterval() {},
    requestAnimationFrame: (f) => f(),
    addEventListener() {},
    dispatchEvent() {},
    document: {
      hidden: false,
      documentElement: { classList: { toggle() {} } },
      head: { appendChild() {} },
      body: { appendChild() {} },
      addEventListener() {},
      getElementById: () => null,
      querySelector: () => null,
      querySelectorAll: () => [],
      createElement: () => ({ style: {}, dataset: {}, classList: { add() {}, remove() {}, toggle() {} }, setAttribute() {}, addEventListener() {}, querySelector: () => null })
    },
    SalishReady: false
  };
  ctx.window = ctx;
  vm.createContext(ctx);
  if (opts.withTime !== false) {
    vm.runInContext(timeJs, ctx, { filename: "site/time.js" });
  }
  vm.runInContext(weatherJs, ctx, { filename: "site/weather.js" });
  return { ctx, W: ctx.SalishWeather, T: ctx.SalishTime };
}

// ============================================================================
// 1. time.js guards & canonical calendar/range validation (both edges)
// ============================================================================
test("time.js: guards invalid, non-finite, impossible calendar dates, and both calendar range edges without RangeError", () => {
  const { T } = makeTimeHarness();

  // Valid calendar boundaries (lower & upper edges inclusive)
  const lowerValid = "2000-01-01T00:00:00.000Z";
  const upperValid = "2099-12-31T23:59:59.999Z";
  const leapValid = "2028-02-29T12:00:00Z";
  assert.equal(T.parse(lowerValid), T.MIN_MS);
  assert.equal(T.parse(upperValid), T.MAX_MS);
  assert.equal(T.isValid(lowerValid), true);
  assert.equal(T.isValid(upperValid), true);
  assert.equal(T.isValid(leapValid), true);
  assert.deepEqual({ ...T.pt(Date.parse("2026-12-26T18:00:00Z")) }, { y: 2026, m: 12, d: 26, h: 10, mi: 0, wd: 6 });
  assert.equal(T.parse(new Date("2026-12-26T18:00:00Z")), Date.parse("2026-12-26T18:00:00Z"), "cross-realm Date accepted");
  assert.equal(T.clock("2026-12-26T18:00:00Z"), "10:00 AM");
  assert.equal(T.fromPT(2026, 12, 26, 10, 0), Date.parse("2026-12-26T18:00:00Z"));
  // DST spring-forward / fall-back sanity (existing Pacific TZ math untouched)
  assert.equal(T.clock("2026-07-11T19:30:00Z"), "12:30 PM");

  // Just outside lower & upper calendar range edges
  const belowLower = "1999-12-31T23:59:59.999Z";
  const aboveUpper = "2100-01-01T00:00:00.000Z";
  assert.ok(Number.isNaN(T.parse(belowLower)), "1999-12-31T23:59:59.999Z rejected (below lower edge)");
  assert.ok(Number.isNaN(T.parse(T.MIN_MS - 1)), "MIN_MS - 1 rejected");
  assert.ok(Number.isNaN(T.parse(aboveUpper)), "2100-01-01T00:00:00.000Z rejected (above upper edge)");
  assert.ok(Number.isNaN(T.parse(T.MAX_MS + 1)), "MAX_MS + 1 rejected");

  // Impossible calendar dates (V8 Date.parse normally rolls these over!)
  for (const bad of [
    "2026-02-29T12:00:00Z", // 2026 is not a leap year
    "2026-02-30T12:00:00Z",
    "2026-04-31T00:00:00Z",
    "2026-13-01T00:00:00Z",
    "2026-00-10T00:00:00Z",
    "2026-01-32T00:00:00Z",
    "2026-12-26T24:00:00Z",
    "2026-12-26T12:60:00Z",
    "not-a-date",
    "",
    "123",
    "99999-01-01T00:00:00Z",
    null,
    undefined,
    false,
    true,
    {},
    NaN,
    Infinity,
    -Infinity,
    0,
    9e15,
    new Date(NaN)
  ]) {
    assert.ok(Number.isNaN(T.parse(bad)), `parse rejects ${String(bad)}`);
    assert.equal(T.pt(bad), null, `pt returns null without RangeError for ${String(bad)}`);
    assert.equal(T.clock(bad), "unknown", `clock returns "unknown" without RangeError for ${String(bad)}`);
  }

  // fromPT rejects impossible calendar dates and out-of-range years cleanly
  assert.ok(Number.isNaN(T.fromPT(2026, 2, 29, 12, 0)));
  assert.ok(Number.isNaN(T.fromPT(2026, 2, 30, 12, 0)));
  assert.ok(Number.isNaN(T.fromPT(1999, 12, 31, 23, 59)));
  assert.ok(Number.isNaN(T.fromPT(2100, 1, 1, 0, 0)));
  assert.ok(Number.isNaN(T.fromPT(NaN, 1, 1, 0, 0)));

  // set() ignores invalid/out-of-range dates without corrupting live state
  T.set("2026-02-30T12:00:00Z");
  assert.equal(T.live(), true);
  T.set(new Date(NaN));
  assert.equal(T.live(), true);
  T.set(T.MAX_MS + 1000);
  assert.equal(T.live(), true);
});

test("time.js & app.js: declared coverage bounds enforced strictly at both lower and upper edges", () => {
  const { T } = makeTimeHarness();
  const h = makeAppHarness();
  const min = Date.parse("2026-12-26T12:00:00Z");
  const max = Date.parse("2026-12-27T12:00:00Z");

  // Inclusive bounds [min, max]
  const incBounds = h.exp.coverageBoundsFor({ valid_from_utc: iso(min), valid_to_utc: iso(max) });
  assert.ok(Number.isNaN(T.parse(min - 1, incBounds)), "below lower coverage edge rejected");
  assert.equal(T.parse(min, incBounds), min, "exact lower coverage edge accepted");
  assert.equal(T.parse(max, incBounds), max, "exact upper coverage edge accepted");
  assert.ok(Number.isNaN(T.parse(max + 1, incBounds)), "above upper coverage edge rejected");

  // Exclusive upper interval validTimes ("start/PT24H")
  const ivBounds = T.parseInterval("2026-12-26T12:00:00Z/PT24H");
  assert.ok(Number.isNaN(T.parse(min - 1, ivBounds)), "below interval lower edge rejected");
  assert.equal(T.parse(min, ivBounds), min, "exact interval lower edge accepted");
  assert.equal(T.parse(max - 1, ivBounds), max - 1, "just inside interval upper edge accepted");
  assert.ok(Number.isNaN(T.parse(max, ivBounds)), "at exclusive interval upper edge rejected");
});

// ============================================================================
// 2. app.js paintBoot defects (#1, #2) + temporal holes + declared coverage edges
// ============================================================================
function validHomeBoot() {
  return {
    generated_utc: iso(NOW - 60000),
    alerts: {status: "ok", alerts: [{status: "Actual", event: "Gale Warning", ends: iso(NOW + 4 * HOUR)}]},
    tide: {status: "ok", name: "Seattle", upcoming: [
      {type: "high", time_utc: iso(NOW + HOUR), height_ft_mllw: 10.5},
      {type: "low", time_utc: iso(NOW + 7 * HOUR), height_ft_mllw: 1.2}
    ]},
    slack: {status: "ok", upcoming: [{spot: "Admiralty Inlet", time_utc: iso(NOW + 2 * HOUR), label: "before ebb"}]}
  };
}
test("app.js paintBoot: the home snapshot is withheld at other waters and on deep links", () => {
  const boot = validHomeBoot();
  const home = makeAppHarness();
  home.exp.paintBoot(boot);
  assert.match(home.els.alertNow.textContent, /Gale Warning/);
  assert.match(home.els.tideNow.textContent, /High 10\.5 ft/);
  assert.match(home.els.slackNow.textContent, /Admiralty Inlet/);
  for (const opts of [
    {center: {lat: 47.78, lng: -122.48}}, // the old test point is outside the 50 m limit
    {center: {lat: BOOT_HOME.lat + 0.0005, lng: BOOT_HOME.lng}},
    {extra: {opening: {source: "link"}}},
    {extra: {activeCardRef: {kind: "lake"}}}
  ]) {
    const h = makeAppHarness(opts);
    h.exp.paintBoot(boot);
    const snapshot = h.exp.getAlertSnapshot();
    assert.equal(snapshot.list.length, 0);
    assert.equal(snapshot.opts.checkedAt, 0);
    assert.equal(snapshot.opts.scope, "unknown");
    assert.match(h.els.alertNow.textContent, /Alerts unavailable/);
    assert.doesNotMatch(h.els.alertNow.textContent, /Gale Warning|No warnings/);
    assert.doesNotMatch(h.els.tideNow.textContent + h.els.slackNow.textContent, /10\.5|1\.2|Admiralty Inlet|before ebb/);
    assert.equal(h.els.tideLab.textContent, "Tide");
  }
});

test("a failed NOAA request preserves only in-scope, unexpired snapshot rows and keeps the advisory independent", async () => {
  const center = {...BOOT_HOME}, events = [];
  const h = makeAppHarness({center, extra: {dispatchEvent: e => events.push(e.type)}});
  h.exp.paintBoot(validHomeBoot());
  h.exp.loadMapData(true);
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(h.ctx.SalishPredictionsFailed, true);
  assert.ok(events.includes("salish:predictions-failed"));
  assert.match(h.els.bootAsOf.textContent, /predictions unavailable.*Snapshot Sat 9:59 AM PT/);
  assert.match(h.els.tideNow.textContent, /High 10\.5 ft/);
  assert.match(h.els.slackNow.textContent, /Admiralty Inlet/);
  assert.match(h.els.alertNow.textContent, /Gale Warning/);
  assert.equal(h.exp.getAlertSnapshot().opts.checkedAt, NOW - 60000);
  h.setNow(NOW + HOUR);
  h.exp.refreshBootRows();
  assert.match(h.els.tideNow.textContent, /Unavailable.*check NOAA CO-OPS/);
  assert.equal(h.els.tideLab.textContent, "Tide");
  assert.match(h.els.slackNow.textContent, /Admiralty Inlet/);
  h.exp.refreshAlertsRow();
  assert.match(h.els.alertNow.textContent, /Gale Warning until Sat 2:00 PM/);
  center.lng -= 0.02;
  h.exp.invalidateMovedAlerts();
  assert.match(h.els.slackNow.textContent, /Unavailable.*check NOAA CO-OPS/);
  assert.doesNotMatch(h.els.bootAsOf.textContent, /Snapshot/);
  assert.doesNotMatch(h.els.alertNow.textContent, /Gale Warning/);
  assert.equal(h.exp.getAlertSnapshot().opts.checkedAt, 0);
});

test("a delayed home response or late failure cannot restore the old water or replace station predictions", async () => {
  const center = {...BOOT_HOME};
  const h = makeAppHarness({center});
  const boot = validHomeBoot();
  h.exp.paintBoot(boot);
  center.lng -= 0.02;
  h.exp.invalidateMovedAlerts();
  assert.doesNotMatch(h.els.tideNow.textContent + h.els.slackNow.textContent, /10\.5|Admiralty Inlet/);
  h.exp.paintBoot(boot);
  h.exp.loadMapData(true);
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(h.ctx.SalishPredictionsFailed, true);
  assert.equal(h.els.bootAsOfRow.hidden, false);
  for (const el of [h.els.tideNow, h.els.slackNow]) assert.match(el.textContent, /Unavailable.*check NOAA CO-OPS/);
  h.exp.paintBoot(boot);
  assert.doesNotMatch(h.els.tideNow.textContent + h.els.slackNow.textContent, /Loading|10\.5|Admiralty Inlet/);

  const fresh = makeAppHarness({center: {...BOOT_HOME}});
  fresh.exp.paintBoot(boot);
  fresh.exp.loadMapData(true);
  fresh.exp.setPredData({currents: {}, tides: {}});
  fresh.els.tideNow.textContent = "Station tide";
  fresh.els.slackNow.textContent = "Station slack";
  fresh.ctx.map.getCenter().lng -= 0.02;
  fresh.exp.invalidateMovedAlerts();
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(fresh.els.tideNow.textContent, "Station tide");
  assert.equal(fresh.els.slackNow.textContent, "Station slack");
  assert.ok(!fresh.ctx.SalishPredictionsFailed);
});

test("planning drops only the current snapshot, and feed failure preserves freshwater and overview prompts", async () => {
  const h = makeAppHarness();
  h.exp.paintBoot(validHomeBoot());
  h.ctx.SalishTime.set(new Date(NOW + 6 * HOUR));
  h.exp.refreshBootRows();
  h.exp.refreshAlertsRow();
  assert.match(h.els.alertNow.textContent, /Gale Warning until Sat 2:00 PM/);
  for (const el of [h.els.tideNow, h.els.slackNow]) assert.match(el.textContent, /selected time/);
  const moved = makeAppHarness();
  moved.exp.paintBoot(validHomeBoot());
  moved.ctx.activeCardRef = {kind: "water"};
  moved.exp.invalidateMovedAlerts();
  assert.equal(moved.els.tideNow.textContent, "Not applicable (freshwater)");
  assert.equal(moved.els.slackNow.textContent, "Not applicable");
  for (const extra of [{statewideOverview: true}, {selectedOverviewTarget: {is_marine: false}}, {activeCardRef: {kind:"water"}}]) {
    const ctx = makeAppHarness({extra});
    const prompt = extra.statewideOverview ? "Pick a region" : "Not applicable (freshwater)";
    for (const id of ["tideNow","slackNow"]) ctx.ctx.document.getElementById(id).textContent = prompt;
    ctx.exp.paintBoot(validHomeBoot());
    ctx.exp.loadMapData(true);
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(ctx.ctx.SalishPredictionsFailed, true);
    for (const el of [ctx.els.tideNow, ctx.els.slackNow]) assert.equal(el.textContent, prompt);
  }
});

test("app.js paintBoot: malformed high before valid high/low never throws RangeError, never selects NaN, keeps hole unknown", () => {
  for (const withTime of [true, false]) {
    const h = makeAppHarness({ withTime });
    const boot = {
      generated_utc: iso(NOW - 60000),
      alerts: { status: "ok", alerts: [] },
      tide: {
        status: "ok",
        name: "Seattle",
        upcoming: [
          { type: "high", time_utc: "not-a-timestamp", height_ft_mllw: 11.4 },
          { type: "high", time_utc: iso(NOW + 2 * HOUR), height_ft_mllw: 10.2 },
          { type: "low", time_utc: iso(NOW + 8 * HOUR), height_ft_mllw: 1.3 }
        ]
      },
      slack: {
        status: "ok",
        upcoming: [
          { spot: "Admiralty Inlet", time_utc: "2026-02-30T19:00:00Z", label: "before ebb" },
          { spot: "Admiralty Inlet", time_utc: iso(NOW + 3 * HOUR), label: "before flood" }
        ]
      }
    };
    assert.doesNotThrow(() => h.exp.paintBoot(boot));
    assert.equal(h.els.tideNow.textContent, "Tide unknown", `withTime=${withTime}: temporal hole stays unknown`);
    assert.doesNotMatch(h.els.tideNow.textContent, /Invalid Date|11\.4|10\.2/);
    assert.equal(h.els.slackNow.textContent, "Slack unknown", `withTime=${withTime}: impossible calendar slack keeps hole unknown`);
    assert.doesNotMatch(h.els.slackNow.textContent, /Invalid Date|before flood/);
  }
});

test("app.js paintBoot: preserves valid events before a later corrupted entry and rejects out-of-coverage boot events", () => {
  const h = makeAppHarness();
  // Valid low (+1h) and valid high (+7h) BEFORE a corrupted third entry (+bad)
  const boot1 = {
    generated_utc: iso(NOW - 60000),
    alerts: { status: "ok", alerts: [] },
    tide: {
      status: "ok",
      name: "Seattle",
      upcoming: [
        { type: "low", time_utc: iso(NOW + 1 * HOUR), height_ft_mllw: 1.5 },
        { type: "high", time_utc: iso(NOW + 7 * HOUR), height_ft_mllw: 11.8 },
        { type: "low", time_utc: "corrupt-later", height_ft_mllw: -1.0 }
      ]
    },
    slack: {
      status: "ok",
      upcoming: [
        { spot: "Deception Pass", time_utc: iso(NOW + 2 * HOUR), label: "before flood" },
        { spot: "Deception Pass", time_utc: "bad-later", label: "before ebb" }
      ]
    }
  };
  h.exp.paintBoot(boot1);
  assert.match(h.els.tideNow.textContent, /High 11\.8 ft at 5:00 PM · Low 1\.5 ft at 11:00 AM/);
  assert.match(h.els.slackNow.textContent, /Deception Pass: Sat 12:00 PM \(before flood\)/);

  // Declared feed coverage bounds on boot.tide (rejects event beyond upper edge valid_to_utc)
  const boot2 = {
    generated_utc: iso(NOW - 60000),
    alerts: { status: "ok", alerts: [] },
    tide: {
      status: "ok",
      name: "Seattle",
      valid_from_utc: iso(NOW - HOUR),
      valid_to_utc: iso(NOW + 4 * HOUR),
      upcoming: [
        { type: "high", time_utc: iso(NOW + 2 * HOUR), height_ft_mllw: 10.0 },
        { type: "low", time_utc: iso(NOW + 6 * HOUR), height_ft_mllw: 1.0 } // beyond declared upper edge!
      ]
    },
    slack: { status: "ok", upcoming: [] }
  };
  h.exp.paintBoot(boot2);
  assert.equal(h.els.tideNow.textContent, "Tide unknown", "event beyond declared valid_to_utc rejected");
});

// ============================================================================
// 3. Marine warning isolation under injected paintBoot / render exceptions (#3)
// ============================================================================
test("app.js warning isolation: unrelated injected paintBoot exception leaves Gale Warning, timestamp, and expiry intact", async () => {
  const galeEnds = iso(NOW + 4 * HOUR); // Sat 2:00 PM PT
  const bootGen = iso(NOW - 5 * 60000); // Sat 9:55 AM PT
  const gale = { status: "Actual", event: "Gale Warning", ends: galeEnds };
  let injected = false;
  const throwingTideEl = {
    set textContent(_v) { injected = true; throw new Error("injected unrelated paintBoot DOM exception"); }
  };
  const h = makeAppHarness({
    elements: { tideNow: throwingTideEl },
    getJSON: () => Promise.resolve({
      generated_utc: bootGen,
      alerts: { status: "ok", alerts: [gale] },
      tide: {
        status: "ok",
        name: "Seattle",
        upcoming: [
          { type: "high", time_utc: iso(NOW + 2 * HOUR), height_ft_mllw: 10.5 },
          { type: "low", time_utc: iso(NOW + 8 * HOUR), height_ft_mllw: 1.2 }
        ]
      },
      slack: { status: "ok", upcoming: [] }
    })
  });

  h.exp.loadBoot();
  await new Promise((r) => setTimeout(r, 20));

  assert.equal(injected, true, "the tide renderer reached the simulated fault");
  const alertText = h.els.alertNow.textContent;
  assert.match(alertText, /Gale Warning until Sat 2:00 PM/, "Gale Warning & expiry remain visible");
  assert.doesNotMatch(alertText, /Alerts unavailable/, "must NEVER be wiped to Alerts unavailable");
  const snap = h.exp.getAlertSnapshot();
  assert.equal(snap.list.length, 1);
  assert.equal(snap.list[0].ends, galeEnds, "expiry timestamp unchanged");
  assert.equal(snap.opts.checkedAt, Date.parse(bootGen), "checkedAt timestamp preserved");
});

test("app.js warning isolation: failed subsequent loadBoot fetch preserves prior validated unexpired Gale Warning & timestamp", async () => {
  const galeEnds = iso(NOW + 4 * HOUR);
  const bootGen = iso(NOW - 5 * 60000);
  const gale = { status: "Actual", event: "Gale Warning", ends: galeEnds };
  let failNext = false;
  const h = makeAppHarness({
    getJSON: () => failNext
      ? Promise.reject(new Error("network timeout"))
      : Promise.resolve({
          generated_utc: bootGen,
          alerts: { status: "ok", alerts: [gale] },
          tide: { status: "ok", name: "Seattle", upcoming: [] },
          slack: { status: "ok", upcoming: [] }
        })
  });

  h.exp.loadBoot();
  await new Promise((r) => setTimeout(r, 20));
  assert.match(h.els.alertNow.textContent, /Gale Warning until Sat 2:00 PM/);

  // Subsequent boot load fails (e.g., reconnect network blip): must retain prior Gale Warning & checkedAt
  failNext = true;
  h.exp.loadBoot();
  await new Promise((r) => setTimeout(r, 20));
  assert.match(h.els.alertNow.textContent, /Gale Warning until Sat 2:00 PM/, "prior Gale Warning stays visible");
  assert.match(h.els.alertNow.textContent, /last checked Sat 9:55 AM PT/, "prior timestamp preserved");
  assert.doesNotMatch(h.els.alertNow.textContent, /Alerts unavailable/, "must not wipe to Alerts unavailable");
  assert.equal(h.exp.getAlertSnapshot().list[0].ends, galeEnds, "expiry unchanged");

  // Once the real clock passes expiry, normal expiry still purges it (expiry unchanged!)
  h.setNow(Date.parse(galeEnds));
  h.exp.refreshAlertsRow();
  assert.doesNotMatch(h.els.alertNow.textContent, /Gale Warning/, "expired Gale Warning still purges at exact expiry");
});

// ============================================================================
// 4. Temporal holes in currentState, valueAt, cosSeries, nextTurn, tideInfoFor (#4 + Req 2)
// ============================================================================
test("app.js currentState: invalid middle slack never wins and keeps corrupted interval unknown while preserving other valid intervals", () => {
  const h = makeAppHarness();
  const st = {
    status: "ok",
    events: [
      { type: "flood", time_utc: iso(NOW - 5 * HOUR), speed_kt: 1.5 },
      { type: "slack", time_utc: iso(NOW - 2 * HOUR), label: "before ebb" },
      { type: "slack", time_utc: "corrupt-middle-slack", label: "before flood" }, // CORRUPTED MIDDLE SLACK
      { type: "slack", time_utc: iso(NOW + 2 * HOUR), label: "before ebb" },
      { type: "ebb", time_utc: iso(NOW + 5 * HOUR), speed_kt: 1.8 }
    ],
    series_kt: []
  };

  // Querying INSIDE the corrupted interval (between NOW-2h and NOW+2h where corrupt slack sits):
  const holeState = h.exp.currentState(st, NOW);
  assert.equal(holeState.nextSlack, null, "corrupt middle slack must NOT win and nextSlack must NOT be inferred over hole");
  assert.equal(holeState.nextPeak, null, "nextPeak must NOT be inferred over hole");
  assert.equal(holeState.speed, null, "interpolated speed must NOT be inferred over hole");
  assert.equal(holeState.phase, "unknown", "direction/phase must NOT be inferred over hole");
  assert.equal(holeState.unknown, true);

  // Querying INSIDE the intact earlier interval [NOW-5h, NOW-2h]: preserved!
  const beforeState = h.exp.currentState(st, NOW - 3 * HOUR);
  assert.equal(beforeState.phase, "flood", "valid interval before hole preserved");
  assert.equal(beforeState.nextSlack.time_utc, iso(NOW - 2 * HOUR), "valid slack before hole preserved");
  assert.equal(beforeState.nextPeak, null, "forward search stops at hole, never skips over corrupt middle slack");
  assert.ok(beforeState.speed > 0, "interpolated speed in valid interval preserved");

  // Querying INSIDE the intact later interval [NOW+2h, NOW+5h]: preserved!
  const afterState = h.exp.currentState(st, NOW + 3 * HOUR);
  assert.equal(afterState.phase, "ebb", "valid interval after hole preserved");
  assert.equal(afterState.nextPeak.time_utc, iso(NOW + 5 * HOUR), "valid peak after hole preserved");
  assert.ok(afterState.speed < 0, "interpolated speed in valid interval after hole preserved");

  // Valid series_kt sample at NOW is preserved even when events have a hole at NOW
  const stWithValidSeries = {
    ...st,
    series_kt: [
      [iso(NOW - 1 * HOUR), 1.0],
      [iso(NOW), 0.6],
      [iso(NOW + 1 * HOUR), 0.2]
    ]
  };
  const sValidSample = h.exp.currentState(stWithValidSeries, NOW);
  assert.equal(sValidSample.speed, 0.6, "valid series_kt sample preserved");
  assert.equal(sValidSample.phase, "flood", "phase from valid series_kt sample preserved");
  assert.equal(sValidSample.nextSlack, null, "nextSlack still unknown over corrupt middle slack");
});

test("app.js invalid-only events show unknown; valueAt & tideFromEvents never interpolate across a temporal hole", () => {
  const h = makeAppHarness();

  // Invalid-only current events -> phase "unknown"
  const onlyBadCurrent = {
    status: "ok",
    events: [
      { type: "slack", time_utc: "bad-1", label: "before ebb" },
      { type: "flood", time_utc: "2026-02-30T12:00:00Z", speed_kt: 1.4 }
    ],
    series_kt: []
  };
  const badCur = h.exp.currentState(onlyBadCurrent, NOW);
  assert.equal(badCur.phase, "unknown");
  assert.equal(badCur.unknown, true);
  assert.equal(badCur.nextSlack, null);

  // valueAt with a corrupted middle sample preserves valid intervals before/after and returns null inside hole
  const series = [
    [iso(NOW - 3 * HOUR), 2.0],
    [iso(NOW - 2 * HOUR), 4.0],
    ["2026-04-31T00:00:00Z", 6.0], // impossible calendar date -> temporal hole
    [iso(NOW + 1 * HOUR), 10.0],
    [iso(NOW + 2 * HOUR), 12.0]
  ];
  assert.equal(h.exp.valueAt(series, NOW - 2.5 * HOUR), 3.0, "valid interval before hole interpolated");
  assert.equal(h.exp.valueAt(series, NOW - 0.5 * HOUR), null, "corrupted interval returns null (never bridged)");
  assert.equal(h.exp.valueAt(series, NOW + 1.5 * HOUR), 11.0, "valid interval after hole interpolated");
  assert.equal(h.exp.covers(series, NOW - 3 * HOUR, NOW + 2 * HOUR), false, "covers rejects range spanning a hole");
  assert.equal(h.exp.covers(series, NOW - 3 * HOUR, NOW - 2 * HOUR), true, "covers accepts intact segment before hole");

  // Tide events with a corrupted middle high: nextTurn & tideInfoFor never infer direction/turn across hole
  const tide = {
    status: "ok",
    name: "Seattle",
    events: [
      { type: "low", time_utc: iso(NOW - 6 * HOUR), height_ft_mllw: 1.0 },
      { type: "high", time_utc: iso(NOW - 1 * HOUR), height_ft_mllw: 11.0 },
      { type: "low", time_utc: "2026-02-29T19:00:00Z", height_ft_mllw: 0.5 }, // impossible date in hole
      { type: "high", time_utc: iso(NOW + 6 * HOUR), height_ft_mllw: 12.0 },
      { type: "low", time_utc: iso(NOW + 12 * HOUR), height_ft_mllw: -1.0 }
    ],
    series_ft: []
  };
  assert.equal(h.exp.nextTurn(tide, NOW), null, "nextTurn never infers turn across corrupted middle event");
  const infoHole = h.exp.tideInfoFor("9447130", tide, 0, NOW);
  assert.equal(infoHole.next, null);
  assert.equal(infoHole.unknown, true);
  assert.equal(h.exp.tideTurn(infoHole), "unknown", "tideTurn reports unknown in temporal hole (never Rising/Falling)");

  // Valid tide intervals before & after hole still work normally
  const beforeTurn = h.exp.nextTurn(tide, NOW - 3 * HOUR);
  assert.equal(beforeTurn.time_utc, iso(NOW - 1 * HOUR), "valid tide turn before hole preserved");
  const afterTurn = h.exp.nextTurn(tide, NOW + 8 * HOUR);
  assert.equal(afterTurn.time_utc, iso(NOW + 12 * HOUR), "valid tide turn after hole preserved");

  // tideFromEvents never interpolates across the hole, preserves valid segments
  const cos = h.exp.tideFromEvents(tide.events, NOW - 6 * HOUR, NOW + 12 * HOUR);
  assert.equal(h.exp.valueAt(cos, NOW + 2 * HOUR), null, "cosSeries does not bridge corrupted tide interval");
  assert.ok(Number.isFinite(h.exp.valueAt(cos, NOW - 3 * HOUR)), "cosSeries preserves valid segment before hole");
  assert.ok(Number.isFinite(h.exp.valueAt(cos, NOW + 9 * HOUR)), "cosSeries preserves valid segment after hole");

  // exchanges never creates a fake swing across the corrupted low
  const ex = h.exp.exchanges(tide.events);
  assert.equal(ex.length, 2, "only the 2 intact exchanges preserved");
  assert.equal(ex[0].ft, 10.0);
  assert.equal(ex[1].ft, 13.0);

  // Invalid-only tide events -> unknown
  const badTide = {
    status: "ok",
    name: "Seattle",
    events: [{ type: "high", time_utc: "bad", height_ft_mllw: 10 }],
    series_ft: []
  };
  const badInfo = h.exp.tideInfoFor("9447130", badTide, 0, NOW);
  assert.equal(badInfo.unknown, true);
  assert.equal(h.exp.tideTurn(badInfo), "unknown");
});

test("app.js predictions declared coverage bounds (event_days & series_hours) enforced at both edges", () => {
  const pred = { generated_utc: iso(NOW), event_days: 2, series_hours: 12, lookback_hours: 3 };
  const h = makeAppHarness({ predData: pred });
  const st = {
    status: "ok",
    events: [
      { type: "flood", time_utc: iso(NOW - 6 * HOUR), speed_kt: 1.0 }, // below lower edge (NOW - 3h)
      { type: "slack", time_utc: iso(NOW - 2 * HOUR), label: "before ebb" }, // inside
      { type: "ebb", time_utc: iso(NOW + 2 * HOUR), speed_kt: 1.5 }, // inside
      { type: "slack", time_utc: iso(NOW + 72 * HOUR), label: "before flood" } // above upper edge (NOW + 48h)
    ],
    series_kt: []
  };
  // At NOW, [NOW-2h, NOW+2h] is intact and inside declared coverage
  const s = h.exp.currentState(st, NOW);
  assert.equal(s.phase, "ebb");
  assert.equal(s.nextPeak.time_utc, iso(NOW + 2 * HOUR));
  // Event beyond upper edge (+72h > +48h) is rejected, so nextSlack is null
  assert.equal(s.nextSlack, null, "out-of-coverage +72h slack rejected by event_days=2 upper bound");
  // Querying below lower edge (-5h) is rejected
  const sPast = h.exp.currentState(st, NOW - 5 * HOUR);
  assert.equal(sPast.phase, "none", "below declared lower coverage bound rejected");
});

// ============================================================================
// 5. weather.js hourlySeries & gridHours (#5 + Req 1 & Req 4)
// ============================================================================
test("weather.js hourlySeries: tolerates null/missing/malformed validTime & NaN without throwing, preserves exact absolute hour slots", () => {
  const { W } = makeWeatherHarness();
  const h18 = Date.parse("2026-12-26T18:00:00Z");
  const h19 = h18 + HOUR;
  const h20 = h18 + 2 * HOUR;
  const h21 = h18 + 3 * HOUR;
  const h22 = h18 + 4 * HOUR;
  const h23 = h18 + 5 * HOUR;

  const layer = {
    values: [
      null,
      undefined,
      { validTime: null, value: 99 },
      { validTime: "", value: 88 },
      { validTime: "not-a-date/PT2H", value: 77 },
      { validTime: "2026-02-30T19:00:00Z/PT1H", value: 66 }, // impossible calendar date
      { validTime: "1999-12-31T23:00:00Z/PT1H", value: 55 }, // below calendar lower edge
      { validTime: "2100-01-01T00:00:00Z/PT1H", value: 44 }, // above calendar upper edge
      { validTime: "2026-12-26T18:00:00Z/PT0H", value: 33 }, // zero duration
      { validTime: "2026-12-26T18:00:00Z/BAD", value: 22 }, // invalid duration
      { validTime: iso(h18) + "/PT1H", value: 10 },
      // h19 is deliberately missing (corrupted above): MUST stay a hole, h20 MUST NOT shift to h19!
      { validTime: iso(h20) + "/PT2H", value: 15 },
      { validTime: iso(h22) + "/PT1H", value: NaN },
      { validTime: iso(h22) + "/PT1H", value: Infinity },
      { validTime: iso(h23) + "/PT1H", value: 0 } // valid 0 preserved
    ]
  };

  let out;
  assert.doesNotThrow(() => { out = W.hourlySeries(layer); });

  const keys = Object.keys(out).map(Number).sort((a, b) => a - b);
  assert.deepEqual(keys, [h18, h20, h21, h23], "exact absolute hour slots preserved with NO shifting and NO NaN keys");
  assert.equal(out[h18], 10);
  assert.equal(out[h19], undefined, "missing/corrupt hour 19:00Z remains empty (not shifted)");
  assert.equal(out[h20], 15, "20:00Z stays at exact absolute slot 20:00Z");
  assert.equal(out[h21], 15, "21:00Z stays at exact absolute slot 21:00Z");
  assert.equal(out[h22], undefined, "NaN/Infinity values dropped");
  assert.equal(out[h23], 0, "valid zero value preserved at exact slot 23:00Z");
  assert.equal(Object.values(out).some((v) => Number.isNaN(v)), false, "never emits NaN");
});

test("weather.js gridHours: enforces declared validTimes coverage at both lower and upper edges and emits zero NaN fields", () => {
  const { W } = makeWeatherHarness();
  const covStart = Date.parse("2026-12-26T18:00:00Z");
  const grid = {
    validTimes: "2026-12-26T18:00:00Z/PT3H", // covers exact slots 18:00, 19:00, 20:00 (21:00 is exclusive upper edge!)
    windSpeed: {
      uom: "wmoUnit:kn",
      values: [
        { validTime: "2026-12-26T17:00:00Z/PT2H", value: 9 }, // 17:00 rejected (< lower edge), 18:00 kept!
        { validTime: null, value: 25 },                       // null validTime tolerated
        { validTime: "2026-12-26T19:00:00Z/PT1H", value: NaN }, // NaN dropped -> 19:00 absent (no shift!)
        { validTime: "2026-12-26T20:00:00Z/PT2H", value: 14 } // 20:00 kept, 21:00 rejected (>= upper edge)!
      ]
    },
    windGust: {
      uom: "wmoUnit:kn",
      values: [
        { validTime: "2026-12-26T18:00:00Z/PT1H", value: "bad" },
        { validTime: "2026-12-26T20:00:00Z/PT1H", value: 21 }
      ]
    },
    temperature: {
      values: [
        { validTime: "2026-12-26T18:00:00Z/PT1H", value: 10 },
        { validTime: "2026-12-26T20:00:00Z/PT1H", value: NaN }
      ]
    },
    probabilityOfPrecipitation: { values: [] },
    windDirection: { values: [] },
    skyCover: { values: [] },
    waveHeight: { values: [] },
    weather: { values: [] }
  };

  const hours = W.gridHours(grid);
  assert.deepEqual(hours.map((h) => h.t), [covStart, covStart + 2 * HOUR], "exact in-coverage absolute hour slots 18:00 & 20:00 preserved");
  assert.equal(hours[0].kt, 9);
  assert.equal(hours[0].gust, null);
  assert.equal(hours[0].tempF, 50);
  assert.equal(hours[1].kt, 14);
  assert.equal(hours[1].gust, 21);
  assert.equal(hours[1].tempF, null);
  for (const row of hours) {
    for (const [k, v] of Object.entries(row)) {
      if (typeof v === "number") assert.ok(Number.isFinite(v), `gridHours field ${k} must be finite`);
    }
  }
});

// ============================================================================
// 6. C1-follow regression controls (Atlas follow-up on fa1a4a49)
// ============================================================================
test("C1-follow #1: malformed reload (status:error OR status:ok same-ID) cannot cancel prior in-force warning or advance timestamp; preserves good siblings, true clear, valid extension, and movement", () => {
  let center = {...BOOT_HOME};
  const h = makeAppHarness({ now: NOW, center });
  h.ctx.map = { getCenter: () => center };
  h.ctx.waterPoint = () => ({ lat: center.lat, lon: center.lng });

  const t0955 = "2026-12-26T17:55:00Z"; // Sat 9:55 AM PT
  const t1000 = "2026-12-26T18:00:00Z"; // Sat 10:00 AM PT
  const t1400 = "2026-12-26T22:00:00Z"; // Sat 2:00 PM PT
  const t1600 = "2026-12-27T00:00:00Z"; // Sat 4:00 PM PT

  // Seed Gale Warning 09:55 PT through 14:00 PT
  h.exp.paintBoot({
    generated_utc: t0955,
    alerts: { status: "ok", alerts: [{ id: "gale-1", status: "Actual", event: "Gale Warning", ends: t1400 }] },
    tide: { status: "ok", upcoming: [] },
    slack: { status: "ok", upcoming: [] }
  });
  assert.match(h.els.alertNow.textContent, /Gale Warning until Sat 2:00 PM/);
  assert.equal(h.exp.getAlertSnapshot().opts.checkedAt, Date.parse(t0955));

  // (a) 10:00 reload with status:"error" + warning having ends:"invalid" -> retains Gale Warning, original 09:55 PT timestamp, uncertainty label, original 14:00 PT expiry
  h.exp.paintBoot({
    generated_utc: t1000,
    alerts: { status: "error", alerts: [{ id: "gale-1", status: "Actual", event: "Gale Warning", ends: "invalid" }] },
    tide: { status: "ok", upcoming: [] },
    slack: { status: "ok", upcoming: [] }
  });
  assert.match(h.els.alertNow.textContent, /Gale Warning until Sat 2:00 PM/, "prior Gale Warning retained");
  assert.match(h.els.alertNow.textContent, /last checked Sat 9:55 AM PT/, "original 09:55 PT check time preserved (not advanced to 10:00)");
  assert.match(h.els.alertNow.textContent, /Marine advisories stale/, "uncertainty label shown");
  assert.doesNotMatch(h.els.alertNow.textContent, /Alerts unavailable/);
  assert.equal(h.exp.getAlertSnapshot().opts.checkedAt, Date.parse(t0955));
  assert.equal(h.exp.getAlertSnapshot().list[0].ends, t1400);

  // (b) Malformed same-ID even when status:"ok", alongside a GOOD SIBLING -> retains prior Gale Warning AND renders good sibling!
  h.exp.paintBoot({
    generated_utc: t1000,
    alerts: {
      status: "ok",
      alerts: [
        { id: "gale-1", status: "Actual", event: "Gale Warning", ends: "2026-02-30T22:00:00Z" },
        { id: "sca-2", status: "Actual", event: "Small Craft Advisory", ends: t1600 }
      ]
    },
    tide: { status: "ok", upcoming: [] },
    slack: { status: "ok", upcoming: [] }
  });
  assert.match(h.els.alertNow.textContent, /Gale Warning until Sat 2:00 PM/, "malformed same-ID with status:ok still retains prior Gale Warning");
  assert.match(h.els.alertNow.textContent, /Small Craft Advisory until Sat 4:00 PM/, "good sibling preserved alongside retained warning");
  assert.match(h.els.alertNow.textContent, /last checked Sat 9:55 AM PT/, "check time stays at original 09:55 PT");
  assert.equal(h.exp.getAlertSnapshot().opts.checkedAt, Date.parse(t0955));

  // (c) Valid extension (status:"ok", valid ends extended to 16:00 PT) -> updates expiry & advances check time
  h.exp.paintBoot({
    generated_utc: t1000,
    alerts: { status: "ok", alerts: [{ id: "gale-1", status: "Actual", event: "Gale Warning", ends: t1600 }] },
    tide: { status: "ok", upcoming: [] },
    slack: { status: "ok", upcoming: [] }
  });
  assert.match(h.els.alertNow.textContent, /Gale Warning until Sat 4:00 PM/, "valid extension updates expiry");
  assert.doesNotMatch(h.els.alertNow.textContent, /Marine advisories stale/, "valid extension clears stale uncertainty");
  assert.equal(h.exp.getAlertSnapshot().opts.checkedAt, Date.parse(t1000));

  // (d) True clear (status:"ok", empty alerts, valid fresh boot) -> clears warning cleanly
  h.exp.paintBoot({
    generated_utc: t1000,
    alerts: { status: "ok", alerts: [] },
    tide: { status: "ok", upcoming: [] },
    slack: { status: "ok", upcoming: [] }
  });
  assert.equal(h.els.alertRow.hidden, true, "true clear hides alert row");
  assert.equal(h.exp.getAlertSnapshot().list.length, 0);

  // (e) Re-seed & verify expiry at original end (14:00 PT) after retention
  h.exp.paintBoot({
    generated_utc: t0955,
    alerts: { status: "ok", alerts: [{ id: "gale-1", status: "Actual", event: "Gale Warning", ends: t1400 }] },
    tide: { status: "ok", upcoming: [] },
    slack: { status: "ok", upcoming: [] }
  });
  h.exp.paintBoot({
    generated_utc: t1000,
    alerts: { status: "error", alerts: [{ id: "gale-1", status: "Actual", event: "Gale Warning", ends: "invalid" }] },
    tide: { status: "ok", upcoming: [] },
    slack: { status: "ok", upcoming: [] }
  });
  h.setNow(Date.parse(t1400));
  h.exp.refreshAlertsRow();
  assert.doesNotMatch(h.els.alertNow.textContent, /Gale Warning/, "retained warning expires at its original 14:00 PT end");

  // (f) Point movement drops prior point's warning
  h.setNow(NOW);
  h.exp.paintBoot({
    generated_utc: t0955,
    alerts: { status: "ok", alerts: [{ id: "gale-1", status: "Actual", event: "Gale Warning", ends: t1400 }] },
    tide: { status: "ok", upcoming: [] },
    slack: { status: "ok", upcoming: [] }
  });
  assert.match(h.els.alertNow.textContent, /Gale Warning/);
  center = { lat: 48.20, lng: -122.90 };
  h.exp.paintBoot({
    generated_utc: t1000,
    alerts: { status: "error", alerts: [{ id: "gale-1", status: "Actual", event: "Gale Warning", ends: "invalid" }] },
    tide: { status: "ok", upcoming: [] },
    slack: { status: "ok", upcoming: [] }
  });
  assert.doesNotMatch(h.els.alertNow.textContent, /Gale Warning/, "moving to a new point does not retain old point's warning");
});

test("C1-follow #2: weather & app alert expiry fall back to valid expires when ends is invalid (e.g. Feb 30)", () => {
  const { W } = makeWeatherHarness({ now: NOW });
  const h = makeAppHarness({ now: NOW });

  // Invalid ends ("2026-02-30T18:00:00Z") + valid already-expired expires ("17:00 UTC" <= "18:00 UTC") -> PURGED
  const expiredFallback = [
    { status: "Actual", event: "Gale Warning", ends: "2026-02-30T18:00:00Z", expires: "2026-12-26T17:00:00Z" }
  ];
  assert.equal(W.normalizeAlerts(expiredFallback, NOW, true).length, 0, "weather.js falls back to valid expired expires");
  h.exp.renderAlertsRow(expiredFallback, { current: true, checkedAt: NOW });
  assert.equal(h.exp.getAlertSnapshot().list.length, 0, "app.js falls back to valid expired expires");

  // Invalid ends + valid future expires ("22:00 UTC" > "18:00 UTC") -> KEPT with expires timestamp
  const futureFallback = [
    { status: "Actual", event: "Gale Warning", ends: "2026-02-30T18:00:00Z", expires: "2026-12-26T22:00:00Z" }
  ];
  const kept = W.normalizeAlerts(futureFallback, NOW, true);
  assert.equal(kept.length, 1, "weather.js keeps alert when fallback expires is still active");
  h.exp.renderAlertsRow(futureFallback, { current: true, checkedAt: NOW });
  assert.match(h.els.alertNow.textContent, /Gale Warning until Sat 2:00 PM/, "app.js formats valid fallback expires");

  // Invalid ends + missing/invalid expires -> malformed, dropped safely (never indefinite)
  const bothBad = [
    { status: "Actual", event: "Gale Warning", ends: "2026-02-30T18:00:00Z", expires: "also-bad" }
  ];
  assert.equal(W.normalizeAlerts(bothBad, NOW, true).length, 0, "both invalid ends & expires rejected");
});

test("C1-follow #3: predictions & weather grids reject impossible or future (> +5m skew) generated_utc while allowing <= 5m skew", () => {
  const st = {
    status: "ok",
    name: "Seattle",
    events: [
      { type: "low", time_utc: "2026-12-26T17:00:00Z", height_ft_mllw: 5 },
      { type: "high", time_utc: "2026-12-26T19:00:00Z", height_ft_mllw: 9 }
    ],
    series_ft: [
      ["2026-12-26T17:00:00Z", 5],
      ["2026-12-26T19:00:00Z", 9]
    ]
  };

  // Impossible generated_utc (Feb 30) -> rejected, never "7.0 ft MLLW now"
  const hFeb30 = makeAppHarness({ now: NOW, predData: { generated_utc: "2026-02-30T18:00:00Z", event_days: 14, series_hours: 36 } });
  const infoFeb30 = hFeb30.exp.tideInfoFor("9447130", st, 0, NOW);
  assert.equal(infoFeb30.h, null);
  assert.equal(infoFeb30.unknown, true);
  assert.equal(hFeb30.exp.formatTideNow(infoFeb30, true), "unknown");

  // Future +60m generated_utc (19:00Z at 18:00Z) -> rejected, never "7.0 ft MLLW now"
  const hFut60 = makeAppHarness({ now: NOW, predData: { generated_utc: "2026-12-26T19:00:00Z", event_days: 14, series_hours: 36 } });
  const infoFut60 = hFut60.exp.tideInfoFor("9447130", st, 0, NOW);
  assert.equal(infoFut60.h, null);
  assert.equal(infoFut60.unknown, true);
  assert.equal(hFut60.exp.formatTideNow(infoFut60, true), "unknown");

  // Future +5m01s (just over skew edge) -> rejected
  const hOverSkew = makeAppHarness({ now: NOW, predData: { generated_utc: "2026-12-26T18:05:01Z", event_days: 14, series_hours: 36 } });
  assert.equal(hOverSkew.exp.tideInfoFor("9447130", st, 0, NOW).h, null);

  // Exact +5m skew edge (18:05:00Z at 18:00:00Z) -> ALLOWED, renders 7.0 ft MLLW now
  const hAtSkew = makeAppHarness({ now: NOW, predData: { generated_utc: "2026-12-26T18:05:00Z", event_days: 14, series_hours: 36 } });
  const infoAtSkew = hAtSkew.exp.tideInfoFor("9447130", st, 0, NOW);
  assert.equal(infoAtSkew.h, 7);
  assert.match(hAtSkew.exp.formatTideNow(infoAtSkew, true), /^7\.0 ft MLLW now/);

  // Weather grid with impossible or future (> +5m) updateTime -> rejected (empty gridHours)
  const { W } = makeWeatherHarness({ now: NOW });
  const baseGrid = {
    windSpeed: { uom: "wmoUnit:kn", values: [{ validTime: "2026-12-26T18:00:00Z/PT2H", value: 12 }] },
    windGust: { values: [] }, windDirection: { values: [] }, probabilityOfPrecipitation: { values: [] },
    temperature: { values: [] }, skyCover: { values: [] }, waveHeight: { values: [] }, weather: { values: [] }
  };
  assert.equal(W.gridHours({ ...baseGrid, updateTime: "2026-02-30T18:00:00Z" }).length, 0, "weather grid rejects Feb 30 updateTime");
  assert.equal(W.gridHours({ ...baseGrid, updateTime: "2026-12-26T19:00:00Z" }).length, 0, "weather grid rejects +60m future updateTime");
  assert.equal(W.gridHours({ ...baseGrid, updateTime: "2026-12-26T18:05:00Z" }).length, 2, "weather grid allows <= 5m skew updateTime");
});

test("C1-follow #4: tide heights reject null/false/blank/non-numeric while preserving real numeric 0 and negative heights (-2)", () => {
  for (const badHeight of [null, undefined, false, true, "", "   ", [], {}, "bad", NaN, Infinity]) {
    const h = makeAppHarness({ now: NOW });
    h.exp.paintBoot({
      generated_utc: "2026-12-26T17:55:00Z",
      alerts: { status: "ok", alerts: [] },
      tide: {
        status: "ok",
        name: "Seattle",
        upcoming: [
          { type: "high", time_utc: "2026-12-26T20:00:00Z", height_ft_mllw: badHeight },
          { type: "low", time_utc: "2026-12-27T02:00:00Z", height_ft_mllw: -2 }
        ]
      },
      slack: { status: "ok", upcoming: [] }
    });
    assert.equal(h.els.tideNow.textContent, "Tide unknown", `height=${JSON.stringify(badHeight)} must not coerce to 0.0 ft`);
  }

  // Real numeric 0 and negative -2 ARE preserved!
  const hReal = makeAppHarness({ now: NOW });
  hReal.exp.paintBoot({
    generated_utc: "2026-12-26T17:55:00Z",
    alerts: { status: "ok", alerts: [] },
    tide: {
      status: "ok",
      name: "Seattle",
      upcoming: [
        { type: "high", time_utc: "2026-12-26T20:00:00Z", height_ft_mllw: 0 },
        { type: "low", time_utc: "2026-12-27T02:00:00Z", height_ft_mllw: -2 }
      ]
    },
    slack: { status: "ok", upcoming: [] }
  });
  assert.equal(hReal.els.tideNow.textContent, "High 0.0 ft at 12:00 PM · Low -2.0 ft at 6:00 PM", "real numeric 0 and negative -2 preserved");
});

