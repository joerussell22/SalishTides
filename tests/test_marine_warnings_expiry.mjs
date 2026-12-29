// AO-038.12 R2-T2: Marine Warnings Expiry, Exact Point Zone CAP 1.2, Stale/Offline 5-Surface Copy,
// salish:weather alertsCheckedAt, online + salish:online recovery, spot-card isolation, 46120 -> 46088 wind fallback,
// and HOP 2/3 live-test blocker fixes (unexpired Gale + stale note across 5 surfaces, cold 500 fallback,
// saved /points provenance per card, independent per-card expiry, duplicate zone+point valid warning, real em dash).
// Zero external network calls: all NWS / NDBC responses are deterministic local stubs.
// Run: node --test tests/test_marine_warnings_expiry.mjs
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import vm from "node:vm";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const weatherJs = fs.readFileSync(path.join(ROOT, "site", "weather.js"), "utf8");
const API = "https://api.weather.gov";
const HOUR = 3600000;
const BASE_NOW = Date.parse("2026-12-26T18:00:00Z"); // 10:00 AM PT (PST)
const CLEAR_RE = /no (?:active )?(?:NWS )?(?:marine )?(?:warnings|alerts)|all clear/i;

const tick = () => new Promise((r) => setTimeout(r, 0));
async function settle(n = 25) { for (let i = 0; i < n; i++) await tick(); }

function makeEl() {
  const cls = new Set();
  return {
    innerHTML: "", hidden: false, style: {}, dataset: {}, parentNode: null, attrs: {}, clientWidth: 360, isConnected: true,
    classList: {
      add: (...c) => c.forEach((x) => cls.add(x)),
      remove: (...c) => c.forEach((x) => cls.delete(x)),
      toggle: (c, on) => (on === undefined ? (cls.has(c) ? cls.delete(c) : cls.add(c)) : on ? cls.add(c) : cls.delete(c)),
      contains: (c) => cls.has(c)
    },
    setAttribute(k, v) { this.attrs[k] = String(v); },
    getAttribute(k) { return this.attrs[k]; },
    addEventListener() {},
    querySelector(s) { return s === ".wxp-x" ? makeEl() : null; },
    querySelectorAll: () => [],
    closest: () => null,
    getBoundingClientRect: () => ({ bottom: 40 })
  };
}

function makeGrid(at = BASE_NOW) {
  const start = Math.floor(at / HOUR) * HOUR - HOUR;
  const vals = (v) => ({
    values: Array.from({ length: 48 }, (_, i) => ({
      validTime: new Date(start + i * HOUR).toISOString() + "/PT1H",
      value: v
    }))
  });
  return {
    properties: {
      updateTime: new Date(at - 600000).toISOString(),
      windSpeed: Object.assign({ uom: "wmoUnit:kn" }, vals(12)),
      windGust: Object.assign({ uom: "wmoUnit:kn" }, vals(18)),
      windDirection: vals(190),
      probabilityOfPrecipitation: vals(20),
      temperature: vals(11),
      maxTemperature: vals(12),
      minTemperature: vals(7),
      skyCover: vals(40)
    }
  };
}

function makeHarness(opts = {}) {
  let realNow = opts.now ?? BASE_NOW;
  const store = opts.store || new Map();
  const requests = [];
  const weatherEvents = [];
  const winListeners = {};
  const docListeners = {};
  const mapListeners = {};
  const intervals = {};
  const strip = makeEl();
  let panel = null;
  let cardSection = null;
  let cardBody = makeEl();
  let cardHead = makeEl();
  let mode = opts.offline ? "offline" : "online";

  class FakeDate extends Date {
    constructor(...args) {
      if (args.length === 0) super(realNow);
      else super(...args);
    }
    static now() { return realNow; }
  }

  const doc = {
    hidden: false,
    head: { appendChild() {} },
    body: { appendChild(n) { panel = n; } },
    addEventListener(k, f) { (docListeners[k] ||= []).push(f); },
    getElementById(id) { return id === "wxStrip" ? strip : null; },
    querySelector: () => null,
    querySelectorAll(s) { return s === ".wxcard" && cardSection ? [cardSection] : []; },
    createElement() { return makeEl(); }
  };

  const sb = {
    document: doc,
    navigator: { onLine: !opts.offline },
    innerWidth: 390,
    AbortController, Promise, JSON, Math, Object, Error, console,
    Date: FakeDate,
    localStorage: {
      getItem: (k) => (store.has(k) ? store.get(k) : null),
      setItem: (k, v) => store.set(k, String(v))
    },
    CustomEvent: class { constructor(type, init) { this.type = type; this.detail = init && init.detail; } },
    Event: class { constructor(type) { this.type = type; } },
    setTimeout(fn, ms) { const t = setTimeout(fn, ms); t.unref?.(); return t; },
    clearTimeout,
    setInterval(fn, ms) { (intervals[ms] ||= []).push(fn); return ms; },
    clearInterval() {},
    requestAnimationFrame: (f) => f(),
    addEventListener(k, f) { (winListeners[k] ||= []).push(f); },
    dispatchEvent(e) {
      if (e && e.type === "salish:weather") weatherEvents.push(e.detail);
      (winListeners[e.type] || []).forEach((fn) => fn(e));
    },
    SalishTime: { now: () => realNow, live: () => true, onChange() {} },
    SalishHome: opts.home !== undefined ? opts.home : { id: "HOME1", name: "Point Grenville", lat: 47.28, lon: -124.47 },
    center: opts.center || { lat: 47.28, lng: -124.47 },
    SalishMap: {
      on(name, fn) { (mapListeners[name] ||= []).push(fn); },
      getCenter() { return sb.center; }
    },
    SalishReady: true,
    fetch(url, init) {
      const sig = init && init.signal;
      requests.push({ url, sig });
      if (mode === "offline") return Promise.reject(new TypeError("Failed to fetch"));
      const custom = opts.reply ? opts.reply(url, { now: realNow, mode }) : undefined;
      if (custom === "__HTTP500__") {
        return Promise.resolve({ ok: false, status: 500, json: () => Promise.resolve({}) });
      }
      if (custom === null) return Promise.reject(new Error("feed failed"));
      if (custom !== undefined) {
        return Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve(JSON.parse(JSON.stringify(custom))) });
      }
      if (url.includes("live_obs.json")) {
        return Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve(opts.obs || { stations: {} }) });
      }
      if (url.startsWith(API + "/points/")) {
        return Promise.resolve({
          ok: true, status: 200,
          json: () => Promise.resolve({
            properties: {
              gridId: "SEW", gridX: 1, gridY: 2,
              forecastGridData: "grid-main",
              forecastZone: API + "/zones/forecast/" + (opts.zoneId || "PZZ156"),
              relativeLocation: { properties: { city: "Taholah" } }
            }
          })
        });
      }
      if (url === "grid-main") {
        return Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve(makeGrid(realNow)) });
      }
      if (url.includes("/zones/forecast/") && url.endsWith("/forecast")) {
        return Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve({ properties: { periods: [{ name: "Today", detailedForecast: "W wind 10 kt." }] } }) });
      }
      if (url.includes("/zones/forecast/")) {
        return Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve({ properties: { name: "Coastal Waters" } }) });
      }
      if (url.includes("/alerts/active")) {
        return Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve({ features: [] }) });
      }
      return Promise.resolve({ ok: false, status: 404, json: () => Promise.resolve({}) });
    }
  };
  sb.window = sb;
  vm.runInNewContext(weatherJs, sb);

  function openCard(lat, lon, stationName = "Test Buoy") {
    cardBody = makeEl();
    cardHead = makeEl();
    const host = { querySelector: () => null, appendChild(s) { cardSection = s; } };
    const cardEl = { querySelector: (q) => (q === ".body" ? host : q === ".title h3" ? { textContent: stationName } : null) };
    const origCreate = doc.createElement;
    doc.createElement = () => {
      const s = makeEl();
      s.querySelector = (q) => (q === ".wxbody" ? cardBody : q === ".wxh" ? cardHead : null);
      return s;
    };
    (winListeners["salish:card"] || []).forEach((fn) => fn({ detail: { el: cardEl, lat, lon } }));
    doc.createElement = origCreate;
  }

  return {
    sb, store, requests, weatherEvents, strip,
    get panel() { return panel; },
    get cardBody() { return cardBody; },
    get cardSection() { return cardSection; },
    W: sb.SalishWeather,
    openCard,
    setNow(ms) { realNow = ms; },
    advance(ms) { realNow += ms; },
    setOffline(off) {
      mode = off ? "offline" : "online";
      sb.navigator.onLine = !off;
      if (off) (winListeners.offline || []).forEach((fn) => fn());
    },
    fireWin(type, ev = {}) { (winListeners[type] || []).forEach((fn) => fn(ev)); },
    fireDoc(type, ev = {}) { (docListeners[type] || []).forEach((fn) => fn(ev)); },
    fireMap(type) { (mapListeners[type] || []).forEach((fn) => fn()); },
    fireTimer(ms) { (intervals[ms] || []).forEach((fn) => fn()); },
    surfaces5() {
      const lastEvt = weatherEvents[weatherEvents.length - 1] || {};
      return {
        stripHtml: strip.innerHTML,
        stripAria: strip.getAttribute("aria-label") || "",
        panelHtml: panel ? panel.innerHTML : "",
        cardHtml: cardBody ? cardBody.innerHTML : "",
        event: lastEvt
      };
    }
  };
}

// ---- Requirement 1: Purge expired alerts (Date.parse(ends || expires) <= now) ----
test("R1: normalizeAlerts purges alerts when Date.parse(ends || expires) <= now (including exact boundary)", () => {
  const h = makeHarness();
  const at = BASE_NOW;
  const out = h.W.normalizeAlerts([
    { status: "Actual", event: "Gale Warning", ends: new Date(at).toISOString() },
    { status: "Actual", event: "Storm Warning", expires: new Date(at).toISOString() },
    { status: "Actual", event: "Hazard Seas Warning", ends: new Date(at - 1000).toISOString() },
    { status: "Actual", event: "Small Craft Advisory", ends: new Date(at + 1000).toISOString() }
  ], at, true);
  assert.equal(out.length, 1);
  assert.equal(out[0].event, "Small Craft Advisory");
});

test("R1: expired alerts are purged from memory and localStorage on 60s timer, visibilitychange, and Back (pageshow/popstate)", async () => {
  const endIso = new Date(BASE_NOW + 10 * 60000).toISOString();
  const activeGale = {
    features: [{
      properties: {
        status: "Actual", event: "Gale Warning",
        sent: new Date(BASE_NOW - 30 * 60000).toISOString(),
        onset: new Date(BASE_NOW - 15 * 60000).toISOString(),
        ends: endIso
      }
    }]
  };

  for (const trigger of ["timer60s", "visibilitychange", "pageshow", "popstate"]) {
    const h = makeHarness({
      reply(url) {
        if (url.includes("/alerts/active/zone/PZZ156")) return activeGale;
        if (url.includes("/alerts/active?point=")) return { features: [] };
      }
    });
    h.openCard(47.28, -124.47, "Point Grenville");
    await settle();

    assert.match(h.strip.innerHTML, /Gale Warning/, trigger + " initial strip");
    assert.match(h.cardBody.innerHTML, /Gale Warning/, trigger + " initial card");
    assert.match(h.store.get("st-nws-v1") || "", /Gale Warning/, trigger + " stored in st-nws-v1");
    assert.match(h.store.get("st-wx-last-v2") || "", /Gale Warning/, trigger + " stored in st-wx-last-v2");

    h.advance(10 * 60000);
    if (trigger === "timer60s") {
      h.fireTimer(60000);
    } else if (trigger === "visibilitychange") {
      h.sb.document.hidden = true;
      h.fireDoc("visibilitychange");
      h.sb.document.hidden = false;
      h.fireDoc("visibilitychange");
    } else if (trigger === "pageshow") {
      h.fireWin("pageshow", { persisted: true });
    } else if (trigger === "popstate") {
      h.fireWin("popstate", {});
    }

    const s5 = h.surfaces5();
    const expectedStale = "Marine advisories stale \u2014 last checked 10:00 AM PT (verify NWS)";
    assert.doesNotMatch(s5.stripHtml, /Gale Warning/, trigger + ": expired alert purged from strip");
    assert.doesNotMatch(s5.stripAria, /Gale Warning/, trigger + ": expired alert purged from strip ARIA");
    assert.doesNotMatch(s5.panelHtml, /Gale Warning/, trigger + ": expired alert purged from panel");
    assert.doesNotMatch(s5.cardHtml, /Gale Warning/, trigger + ": expired alert purged from card");
    assert.equal(s5.event.alerts.length, 0, trigger + ": expired alert purged from salish:weather");

    for (const [label, text] of [["strip", s5.stripHtml], ["aria", s5.stripAria], ["panel", s5.panelHtml], ["card", s5.cardHtml]]) {
      assert.doesNotMatch(text, CLEAR_RE, `${trigger} ${label} must never claim All clear`);
      assert.ok(text.includes(expectedStale), `${trigger} ${label} must include "${expectedStale}", got: ${text}`);
    }
    assert.equal(s5.event.alertsStaleText, expectedStale);
    assert.equal(s5.event.alertsCheckedAt, BASE_NOW);
    assert.equal(s5.event.alertsFailed, true);
    assert.equal(s5.event.alertsCurrent, false);

    assert.doesNotMatch(h.store.get("st-nws-v1") || "", /Gale Warning/, trigger + ": purged from st-nws-v1");
    assert.doesNotMatch(h.store.get("st-wx-last-v2") || "", /Gale Warning/, trigger + ": purged from st-wx-last-v2");
  }
});

// ---- Requirement 2: Exact unrounded point zone lookup CAP 1.2 + Point Grenville ----
test("R2: CAP 1.2 exact unrounded point zone lookup across PZZ110, PZZ130-135, PZZ150-176", async () => {
  const zones = [
    "PZZ110",
    "PZZ130", "PZZ131", "PZZ132", "PZZ133", "PZZ134", "PZZ135",
    "PZZ150", "PZZ153", "PZZ156", "PZZ170", "PZZ173", "PZZ176"
  ];
  for (let i = 0; i < zones.length; i++) {
    const z = zones[i];
    const lat = +(47.2813 + i * 0.0111).toFixed(4);
    const lon = -124.4717;
    const exact = lat.toFixed(4) + "," + lon.toFixed(4);
    const h = makeHarness({
      center: { lat, lng: lon },
      home: null,
      zoneId: z,
      reply(url) {
        if (url.endsWith("/alerts/active/zone/" + z)) {
          return {
            features: [{
              properties: {
                status: "Actual", event: "Small Craft Advisory",
                sent: new Date(BASE_NOW - 1800000).toISOString(),
                ends: new Date(BASE_NOW + 2 * HOUR).toISOString()
              }
            }]
          };
        }
        if (url.includes("/alerts/active?point=")) return { features: [] };
      }
    });
    await settle();
    assert.ok(h.requests.some((r) => r.url.endsWith("/points/" + exact)), `${z} queries exact unrounded /points/${exact}`);
    assert.ok(h.requests.some((r) => r.url.endsWith("/alerts/active?point=" + exact)), `${z} queries exact /alerts/active?point=${exact}`);
    assert.ok(h.requests.some((r) => r.url.endsWith("/alerts/active/zone/" + z)), `${z} queries /alerts/active/zone/${z}`);
    assert.match(h.strip.innerHTML, /Small Craft Advisory/, `${z} renders active CAP 1.2 advisory`);
  }
});

test("R2: Point Grenville 47.28,-124.47 (PZZ156) vs 47.32/47.33 (PZZ153) across cold, warm, A->B->C, and Back transitions", async () => {
  const A = { lat: 47.28, lng: -124.47 }; // PZZ156
  const B = { lat: 47.32, lng: -124.47 }; // PZZ153
  const C = { lat: 47.33, lng: -124.47 }; // PZZ153
  const home = { id: "PG1", name: "Point Grenville", lat: A.lat, lon: A.lng };

  function grenvilleReply(url) {
    if (url.startsWith(API + "/points/")) {
      const lat = +url.split("/").pop().split(",")[0];
      const zone = lat >= 47.32 ? "PZZ153" : "PZZ156";
      return {
        properties: {
          gridId: "SEW", gridX: 1, gridY: 2,
          forecastGridData: "grid-main",
          forecastZone: API + "/zones/forecast/" + zone,
          relativeLocation: { properties: { city: "Taholah" } }
        }
      };
    }
    if (url.endsWith("/alerts/active/zone/PZZ153")) {
      return {
        features: [{
          properties: {
            status: "Actual", event: "Gale Warning",
            sent: new Date(BASE_NOW - 1800000).toISOString(),
            ends: new Date(BASE_NOW + 2 * HOUR).toISOString()
          }
        }]
      };
    }
    if (url.endsWith("/alerts/active/zone/PZZ156") || url.includes("/alerts/active?point=")) {
      return { features: [] };
    }
  }

  for (const [pt, expectedZone, expectGale] of [[A, "PZZ156", false], [B, "PZZ153", true], [C, "PZZ153", true]]) {
    const h = makeHarness({ center: pt, home, reply: grenvilleReply });
    await settle();
    const exact = pt.lat.toFixed(4) + ",-124.4700";
    assert.ok(h.requests.some((r) => r.url.endsWith("/points/" + exact)), "cold exact /points/" + exact);
    assert.ok(h.requests.some((r) => r.url.endsWith("/alerts/active/zone/" + expectedZone)), "cold zone " + expectedZone);
    assert.ok(!h.requests.some((r) => /47\.3000,-124\.5000/.test(r.url)), "never rounds to 0.1 deg cell");
    if (expectGale) assert.match(h.strip.innerHTML, /Gale Warning/);
    else assert.match(h.strip.innerHTML, /PZZ156/);
  }

  const sharedStore = new Map();
  const warmA = makeHarness({ center: A, home, store: sharedStore, reply: grenvilleReply });
  await settle();
  assert.match(warmA.strip.innerHTML, /PZZ156/);
  const coldOfflineB = makeHarness({ center: B, home, store: sharedStore, offline: true, reply: grenvilleReply });
  await settle();
  assert.doesNotMatch(coldOfflineB.strip.innerHTML, /PZZ156/, "offline B must never inherit warm A PZZ156");

  const nav = makeHarness({ center: A, home, reply: grenvilleReply });
  await settle();
  assert.match(nav.strip.innerHTML, /PZZ156/);

  nav.sb.center = B;
  nav.fireMap("move");
  assert.doesNotMatch(nav.strip.innerHTML, /PZZ156/, "A->B invalidates PZZ156 immediately");
  nav.fireMap("moveend");
  await new Promise((r) => setTimeout(r, 660));
  assert.match(nav.strip.innerHTML, /Gale Warning/, "B resolves PZZ153 Gale Warning");

  nav.sb.center = C;
  nav.fireMap("move");
  nav.fireMap("moveend");
  await new Promise((r) => setTimeout(r, 660));
  assert.match(nav.strip.innerHTML, /Gale Warning/, "C resolves PZZ153 Gale Warning");

  nav.sb.center = B;
  nav.fireWin("popstate", {});
  await settle();
  assert.match(nav.strip.innerHTML, /Gale Warning/, "Back popstate to B resolves PZZ153");

  nav.sb.center = A;
  nav.fireWin("pageshow", { persisted: true });
  await settle();
  assert.match(nav.strip.innerHTML, /PZZ156/, "Back pageshow to A resolves PZZ156");
  assert.doesNotMatch(nav.strip.innerHTML, /Gale Warning/, "Back to A drops PZZ153 Gale Warning");
});

// ---- Requirement 3: Offline / failed / stale across 5 surfaces ----
test("R3: offline and stale (>30m TTL) across 5 surfaces show exact stale advisory copy, never All clear", async () => {
  const expectedStale = "Marine advisories stale \u2014 last checked 10:00 AM PT (verify NWS)";

  for (const mode of ["offline", "stale30m"]) {
    const h = makeHarness();
    h.openCard(47.28, -124.47, "Point Grenville");
    await settle();
    assert.match(h.strip.innerHTML, /No NWS marine warnings · PZZ156 · checked 10:00 AM/);

    if (mode === "offline") {
      h.setOffline(true);
    } else {
      h.advance(31 * 60000);
      h.fireTimer(60000);
    }

    const s5 = h.surfaces5();
    for (const [label, text] of [["strip", s5.stripHtml], ["aria", s5.stripAria], ["panel", s5.panelHtml], ["card", s5.cardHtml]]) {
      assert.doesNotMatch(text, CLEAR_RE, `${mode} ${label} must never claim All clear`);
      assert.ok(text.includes(expectedStale), `${mode} ${label} must show "${expectedStale}", got: ${text}`);
    }
    assert.equal(s5.event.alertsStaleText, expectedStale);
    assert.equal(s5.event.alertsCheckedAt, BASE_NOW);
    assert.equal(s5.event.alertsFailed, true);
    assert.equal(s5.event.alertsCurrent, false);
  }
});

// ---- Requirement 4: alertsCheckedAt, online + salish:online, spot-card isolation ----
test("R4: both native online and salish:online recover from offline state and refresh alertsCheckedAt", async () => {
  for (const evtName of ["online", "salish:online"]) {
    const h = makeHarness();
    await settle();
    assert.equal(h.W.day().alertsCheckedAt, BASE_NOW);
    assert.equal(h.W.day().alertsCurrent, true);

    h.setOffline(true);
    assert.equal(h.W.day().alertsCurrent, false);
    assert.equal(h.W.day().alertsCheckedAt, BASE_NOW, evtName + " preserves stale alertsCheckedAt while offline");

    h.advance(5 * 60000);
    h.setOffline(false);
    h.fireWin(evtName);
    await settle();

    assert.equal(h.W.day().alertsCurrent, true, evtName + " restores live alertsCurrent");
    assert.equal(h.W.day().degraded, false, evtName + " clears global degraded");
    assert.equal(h.W.day().alertsCheckedAt, BASE_NOW + 5 * 60000, evtName + " advances alertsCheckedAt");
    assert.match(h.strip.innerHTML, /No NWS marine warnings · PZZ156 · checked 10:05 AM/);
  }
});

test("R4: spot-card HTTP 500 fetch failure never poisons global degraded state on the live map strip", async () => {
  const h = makeHarness({
    reply(url) {
      if (url.includes("48.1000,-122.7000")) return "__HTTP500__";
    }
  });
  await settle();
  assert.equal(h.W.day().degraded, false);
  assert.equal(h.W.day().alertsCurrent, true);
  assert.match(h.strip.innerHTML, /No NWS marine warnings · PZZ156/);

  h.openCard(48.10, -122.70, "Failing Spot");
  await settle();
  assert.match(h.cardBody.innerHTML, /Forecast unavailable/, "failing spot card shows unavailable");
  assert.doesNotMatch(h.cardBody.innerHTML, /Offline/, "online HTTP 500 spot card is not labeled Offline");

  h.fireDoc("visibilitychange");
  assert.equal(h.W.day().degraded, false, "global degraded must remain false after spot-card 500");
  assert.equal(h.W.day().alertsCurrent, true, "map strip alertsCurrent must remain true");
  assert.match(h.strip.innerHTML, /No NWS marine warnings · PZZ156/, "map strip stays live");
  assert.doesNotMatch(h.strip.innerHTML, /Offline|stale|unavailable/i, "map strip is not poisoned");
});

// ---- Requirement 5: 46120 -> 46088 stale wind fallback ----
test("R5: pickWindObs falls back from stale 46120 (Point Wells) to fresh 46088 (New Dungeness)", () => {
  const h = makeHarness();
  const now = Date.parse("2026-12-26T18:00:00Z");
  const baseStations = (obs46120, obs46088) => ({
    generated_utc: "2026-12-26T18:00:00Z",
    stale_after_h: 2,
    stations: {
      "46120": {
        name: "Point Wells WA (UW buoy)",
        lat: 47.761, lon: -122.397, status: "ok",
        observed_utc: obs46120, wind_dir_deg: 170, wind_kt: 9.2, gust_kt: 12.1
      },
      "46088": {
        name: "New Dungeness (Strait of Juan de Fuca buoy)",
        lat: 48.332, lon: -123.179, status: "ok",
        observed_utc: obs46088, wind_dir_deg: 245, wind_kt: 15.4, gust_kt: 19.0
      }
    }
  });
  const ptLat = 47.98, ptLon = -122.68;

  const bothFresh = h.W.pickWindObs(baseStations("2026-12-26T17:45:00Z", "2026-12-26T17:50:00Z"), ptLat, ptLon, now, 35);
  assert.equal(bothFresh.id, "46120");
  assert.equal(bothFresh.stale, false);

  const fallback = h.W.pickWindObs(baseStations("2026-12-26T15:30:00Z", "2026-12-26T17:50:00Z"), ptLat, ptLon, now, 35);
  assert.equal(fallback.id, "46088", "stale 46120 falls back to fresh 46088");
  assert.equal(fallback.stale, false);
  assert.equal(Math.round(fallback.wind_kt), 15);

  const bothStale = h.W.pickWindObs(baseStations("2026-12-26T15:30:00Z", "2026-12-26T15:00:00Z"), ptLat, ptLon, now, 35);
  assert.equal(bothStale.id, "46120");
  assert.equal(bothStale.stale, true);
});

// ---- HOP 2/3 Blocker Fix 1 & 6: Retain unexpired Gale Warning alongside stale note (real em dash \u2014) across all 5 surfaces ----
test("HOP2-1 & 6: unexpired Gale Warning is retained alongside stale note (real em dash) across all 5 surfaces when offline, >30m stale, or point 500", async () => {
  const gale = {
    features: [{
      properties: {
        status: "Actual", event: "Gale Warning",
        sent: new Date(BASE_NOW - 30 * 60000).toISOString(),
        onset: new Date(BASE_NOW - 15 * 60000).toISOString(),
        ends: new Date(BASE_NOW + 4 * HOUR).toISOString()
      }
    }]
  };
  const expectedStale = "Marine advisories stale \u2014 last checked 10:00 AM PT (verify NWS)";
  assert.ok(expectedStale.includes("\u2014"), "uses real Unicode em dash U+2014");

  for (const scenario of ["offline", "stale30m", "point500"]) {
    const h = makeHarness({
      reply(url) {
        if (url.includes("/alerts/active/zone/PZZ156")) return gale;
        if (url.includes("/alerts/active?point=")) return scenario === "point500" ? "__HTTP500__" : { features: [] };
      }
    });
    h.openCard(47.28, -124.47, "Point Grenville");
    await settle();

    if (scenario === "offline") {
      h.setOffline(true);
    } else if (scenario === "stale30m") {
      h.advance(31 * 60000);
      h.fireTimer(60000);
    }

    const s5 = h.surfaces5();
    for (const [label, text] of [["strip", s5.stripHtml], ["aria", s5.stripAria], ["panel", s5.panelHtml], ["card", s5.cardHtml]]) {
      assert.match(text, /Gale Warning/, `${scenario} ${label} must retain unexpired Gale Warning`);
      assert.ok(text.includes(expectedStale), `${scenario} ${label} must show stale note with real em dash, got: ${text}`);
      assert.doesNotMatch(text, CLEAR_RE, `${scenario} ${label} must never claim All clear`);
      assert.doesNotMatch(text, /Invalid Date/, `${scenario} ${label} must never show Invalid Date`);
    }
    assert.equal(s5.event.alerts.length, 1, `${scenario} salish:weather retains unexpired Gale Warning`);
    assert.equal(s5.event.alerts[0].event, "Gale Warning");
    assert.equal(s5.event.alertsCurrent, false, `${scenario} alertsCurrent is false when stale/degraded`);
    assert.equal(s5.event.alertsCheckedAt, BASE_NOW, `${scenario} preserves alertsCheckedAt`);
    assert.equal(s5.event.alertsStaleText, expectedStale, `${scenario} salish:weather includes stale note with real em dash`);
  }
});

// ---- HOP 2/3 Blocker Fix 2: Cold 500 unknown-time fallback ----
test("HOP2-2: cold-start HTTP 500 with no prior alertsCheckedAt fails closed with no All clear and no Invalid Date", async () => {
  const hPoints = makeHarness({
    reply(url) {
      if (url.includes("/points/")) return "__HTTP500__";
    }
  });
  await settle();
  const sA = hPoints.surfaces5();
  for (const text of [sA.stripHtml, sA.stripAria, sA.panelHtml]) {
    assert.doesNotMatch(text, CLEAR_RE);
    assert.doesNotMatch(text, /Invalid Date/);
  }
  assert.equal(sA.event.alertsCheckedAt, 0);
  assert.equal(sA.event.alertsFailed, true);
  assert.equal(sA.event.alertsCurrent, false);

  const hAlerts = makeHarness({
    reply(url) {
      if (url.includes("/alerts/active")) return "__HTTP500__";
    }
  });
  hAlerts.openCard(47.28, -124.47, "Point Grenville");
  await settle();
  const sB = hAlerts.surfaces5();
  for (const text of [sB.stripHtml, sB.stripAria, sB.panelHtml, sB.cardHtml]) {
    assert.doesNotMatch(text, CLEAR_RE);
    assert.doesNotMatch(text, /Invalid Date/);
    assert.match(text, /unavailable/i);
  }
  assert.equal(sB.event.alertsCheckedAt, 0);
  assert.equal(sB.event.alertsFailed, true);

  assert.equal(hAlerts.W.staleAdvisoryText(0), "Marine advisories stale \u2014 last checked unknown PT (verify NWS)");
  assert.equal(hAlerts.W.staleAdvisoryText(NaN), "Marine advisories stale \u2014 last checked unknown PT (verify NWS)");
});

// ---- HOP 2/3 Blocker Fix 3: Saved /points provenance per card ----
test("HOP2-3: saved /points fallback on a spot card never produces a live clear and tracks pointSavedAt", async () => {
  const savedAt = BASE_NOW - 5 * 60000; // 9:55 AM PT
  const cardPtUrl = API + "/points/48.1000,-122.7000";
  const store = new Map([
    ["st-nws-v1", JSON.stringify({
      [cardPtUrl]: {
        t: savedAt,
        body: {
          properties: {
            gridId: "SEW", gridX: 5, gridY: 6,
            forecastGridData: "grid-main",
            forecastZone: API + "/zones/forecast/PZZ135",
            relativeLocation: { properties: { city: "Port Townsend" } }
          }
        }
      }
    })]
  ]);
  const h = makeHarness({
    store,
    reply(url) {
      if (url === cardPtUrl) return "__HTTP500__";
      if (url.includes("/alerts/active")) return { features: [] };
    }
  });
  await settle();
  h.openCard(48.10, -122.70, "Port Townsend");
  await settle();

  assert.equal(h.cardSection._wxData.pointSavedAt, savedAt, "tracks pointSavedAt provenance on card");
  assert.equal(h.cardSection._wxData.alertsLive, false, "saved /points cannot set alertsLive = true");
  assert.doesNotMatch(h.cardBody.innerHTML, CLEAR_RE, "saved /points must never produce a live clear on the card");
  assert.ok(
    h.cardBody.innerHTML.includes("Marine advisories stale \u2014 last checked 9:55 AM PT (verify NWS)"),
    "card shows stale advisory note anchored to saved /points timestamp, got: " + h.cardBody.innerHTML
  );
  assert.equal(h.W.day().degraded, false);
  assert.equal(h.W.day().alertsCurrent, true);
});

// ---- HOP 2/3 Blocker Fix 4: Independent per-card expiry ----
test("HOP2-4: Card A loaded at 10:00 expires independently at 10:31 even after map strip moved to B at 10:15", async () => {
  const A = { lat: 47.28, lng: -124.47 }; // PZZ156
  const B = { lat: 47.32, lng: -124.47 }; // PZZ153
  const h = makeHarness({
    center: A,
    home: null,
    reply(url) {
      if (url.startsWith(API + "/points/")) {
        const lat = +url.split("/").pop().split(",")[0];
        const zone = lat >= 47.32 ? "PZZ153" : "PZZ156";
        return {
          properties: {
            gridId: "SEW", gridX: 1, gridY: 2,
            forecastGridData: "grid-main",
            forecastZone: API + "/zones/forecast/" + zone,
            relativeLocation: { properties: { city: zone === "PZZ153" ? "La Push" : "Taholah" } }
          }
        };
      }
      if (url.includes("/alerts/active")) return { features: [] };
    }
  });
  h.openCard(A.lat, A.lng, "Card A");
  await settle();
  assert.match(h.cardBody.innerHTML, /No active NWS alerts here/, "Card A initially clear at 10:00 AM");
  assert.equal(h.cardSection._wxData.alertsCheckedAt, BASE_NOW);

  h.advance(15 * 60000);
  h.sb.center = B;
  h.W.refresh();
  await settle();
  assert.match(h.strip.innerHTML, /No NWS marine warnings · PZZ153 · checked 10:15 AM/, "Strip B fresh at 10:15 AM");

  h.advance(16 * 60000);
  h.fireTimer(60000);

  assert.doesNotMatch(h.cardBody.innerHTML, CLEAR_RE, "Card A must not stay clear at 10:31 AM");
  assert.ok(
    h.cardBody.innerHTML.includes("Marine advisories stale \u2014 last checked 10:00 AM PT (verify NWS)"),
    "Card A shows stale copy for 10:00 AM, got: " + h.cardBody.innerHTML
  );
  assert.match(h.strip.innerHTML, /No NWS marine warnings · PZZ153 · checked 10:15 AM/, "Strip B remains fresh at 10:31 AM");
  assert.equal(h.W.day().alertsCurrent, true);
});

// ---- HOP 2/3 Blocker Fix 5: Duplicate zone + point valid warning ----
test("HOP2-5: duplicate valid warning in both zone and point feeds dedupes cleanly without misclassifying as expired", async () => {
  const validGale = {
    features: [{
      properties: {
        status: "Actual", event: "Gale Warning",
        sent: new Date(BASE_NOW - 1800000).toISOString(),
        onset: new Date(BASE_NOW - 900000).toISOString(),
        ends: new Date(BASE_NOW + 3 * HOUR).toISOString()
      }
    }]
  };
  const h = makeHarness({
    reply(url) {
      if (url.includes("/alerts/active?point=")) return validGale;
      if (url.includes("/alerts/active/zone/PZZ156")) return validGale;
    }
  });
  h.openCard(47.28, -124.47, "Point Grenville");
  await settle();

  const s5 = h.surfaces5();
  assert.equal(s5.event.alerts.length, 1, "dedupes zone + point duplicate to 1 alert");
  assert.equal(s5.event.alerts[0].event, "Gale Warning");
  assert.equal(s5.event.alertsCurrent, true, "duplicate valid warning MUST remain live (alertsCurrent === true)");
  assert.equal(s5.event.alertsFailed, false, "duplicate valid warning MUST NOT set alertsFailed");
  assert.equal(s5.event.alertsStaleText, "", "duplicate valid warning MUST NOT show stale text");
  assert.doesNotMatch(s5.stripHtml, /Marine advisories stale/, "strip must not misclassify valid duplicate as stale");
  assert.doesNotMatch(s5.panelHtml, /Marine advisories stale/, "panel must not misclassify valid duplicate as stale");
  assert.doesNotMatch(s5.cardHtml, /Marine advisories stale/, "card must not misclassify valid duplicate as stale");
  assert.equal(h.cardSection._wxData.alertsExpired, false, "card alertsExpired is false");
});
