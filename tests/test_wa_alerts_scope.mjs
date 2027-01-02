// EVOLVE WA Alerts — No-Network Scope, Provenance & Isolation Regression Suite (Lane C).
// Exercises site/weather.js AND site/app.js together in isolated Node VMs with zero live network.
// Covers:
//   1. Moses Lake Shore (47.13897, -119.31491, OTX, inland/point-only): stale empty, missing/failed,
//      loading ARIA, and active point-only Flood Warning (live + stale/offline).
//   2. Western WA Freshwater (lon < -121: Hoh River & Lake Washington, zone: null, complete: true):
//      proves alert scope is NEVER inferred from longitude.
//   3. Edmonds Pier confirmed saltwater (47.81, -122.38, PZZ135, SEW) verbatim marine preservation
//      AND known saltwater with incomplete/failed marine zone -> marine_unverified (no false all-clear,
//      retains https://www.weather.gov/marine).
//   4. Switching Edmonds -> Moses Lake -> Edmonds: invalidateMovedAlerts, paintBoot elsewhere,
//      delayed Edmonds marine salish:weather ignored (>0.02 deg away), card isolation.
//   5. Planning mode (!isLive()), private location (null coords + neutral weather.gov/),
//      visible/ARIA consistency, and 1-arg staleAdvisoryText / formatMarineLead backwards compatibility.
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import vm from "node:vm";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const SITE_DIR = process.env.WA_ALERTS_SITE_DIR
  ? path.resolve(process.env.WA_ALERTS_SITE_DIR)
  : path.join(ROOT, "site");

const TIME_SRC = fs.readFileSync(path.join(SITE_DIR, "time.js"), "utf8");
const WEATHER_SRC = fs.readFileSync(path.join(SITE_DIR, "weather.js"), "utf8");
const APP_SRC = fs.readFileSync(path.join(SITE_DIR, "app.js"), "utf8").replace(/\r\n/g, "\n");

const HOUR = 3600000;
const NOW = Date.parse("2026-12-28T18:00:00Z"); // Mon Dec 28 2026, 10:00 AM PST
const hourIso = (offsetHours, base = NOW) => new Date(base + offsetHours * HOUR).toISOString();

const MOSES = { lat: 47.13897, lon: -119.31491, name: "Moses Lake Shore", office: "OTX" };
const HOH = { lat: 47.86, lon: -124.15, name: "Hoh River", office: "SEW" };
const LAKE_WA = { lat: 47.62, lon: -122.25, name: "Lake Washington", office: "SEW" };
const EDMONDS = { lat: 47.81, lon: -122.38, name: "Edmonds Pier", office: "SEW", zone: "PZZ135" };

function makeDateClass(getNow) {
  return class FakeDate extends Date {
    constructor(...args) {
      if (args.length === 0) super(getNow());
      else super(...args);
    }
    static now() { return getNow(); }
  };
}

function makeFakeElement(tag, id = "") {
  const attrs = new Map();
  const listeners = new Map();
  const classes = new Set();
  const el = {
    tagName: tag.toUpperCase(),
    id,
    className: "",
    hidden: false,
    disabled: false,
    _tc: "",
    _html: "",
    dataset: {},
    style: {},
    children: [],
    parentNode: null,
    nextSibling: null,
    isConnected: true,
    classList: {
      add(...cs) { cs.forEach((c) => classes.add(c)); },
      remove(...cs) { cs.forEach((c) => classes.delete(c)); },
      toggle(c, f) {
        const on = f === undefined ? !classes.has(c) : !!f;
        if (on) classes.add(c); else classes.delete(c);
        return on;
      },
      contains(c) { return classes.has(c); }
    },
    get textContent() { return el._tc || (el.children.length ? el.children.map((c) => c.textContent).join(" ") : ""); },
    set textContent(v) { el._tc = String(v == null ? "" : v); el._html = el._tc; },
    get innerHTML() {
      if (el._wxbody) return el._html + el._wxbody.innerHTML;
      if (el._html) return el._html;
      return el.children.length ? el.children.map((c) => c.innerHTML).join("") : "";
    },
    set innerHTML(v) {
      el._html = String(v == null ? "" : v);
      el._tc = el._html.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
      if (el._html.includes('class="wxbody"')) {
        el._wxbody = makeFakeElement("div");
        el._wxbody.className = "wxbody";
        el.appendChild(el._wxbody);
      }
    },
    insertAdjacentHTML(_pos, html) {
      el._html += String(html);
      el._tc = el._html.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
    },
    setAttribute(k, v) { attrs.set(k, String(v)); },
    getAttribute(k) { return attrs.has(k) ? attrs.get(k) : null; },
    removeAttribute(k) { attrs.delete(k); },
    hasAttribute(k) { return attrs.has(k); },
    addEventListener(t, fn) {
      if (!listeners.has(t)) listeners.set(t, []);
      listeners.get(t).push(fn);
    },
    dispatchEvent(e) {
      for (const fn of (listeners.get(e.type) || []).slice()) fn(e);
      return true;
    },
    appendChild(child) {
      child.parentNode = el;
      el.children.push(child);
      return child;
    },
    insertBefore(child, ref) {
      child.parentNode = el;
      const idx = el.children.indexOf(ref);
      if (idx >= 0) el.children.splice(idx, 0, child);
      else el.children.push(child);
      return child;
    },
    querySelector(sel) {
      if (sel === ".wxp-x") return makeFakeElement("button");
      if (sel === ".wp-top") return el._isWp ? makeFakeElement("div") : findClass(el, "wp-top");
      if (sel === ".body") return el._body || findClass(el, "body");
      if (sel === "[data-wa-place-card] .rb-body") {
        const wa = findAttr(el, "data-wa-place-card");
        return wa ? findClass(wa, "rb-body") : null;
      }
      if (sel === ".rb-body") return findClass(el, "rb-body");
      if (sel === ".wxbody") return el._wxbody || findClass(el, "wxbody");
      if (sel === ".wxcard") return findClass(el, "wxcard");
      if (sel === ".title h3") return el._titleEl || findNestedTag(findClass(el, "title"), "H3");
      if (sel === ".ov-title") return findClass(el, "ov-title");
      if (sel === ".rb-htitle h3") return findNestedTag(findClass(el, "rb-htitle"), "H3");
      if (sel === ".rb-title") return findClass(el, "rb-title");
      if (sel === "h3") return findNestedTag(el, "H3");
      if (sel === ".ov-links") return findClass(el, "ov-links");
      if (sel === ".rb-sources") return findClass(el, "rb-sources");
      if (sel === ".rb-safety") return findClass(el, "rb-safety");
      if (sel === ".rb-safe") return findClass(el, "rb-safe");
      if (sel === ".rb-actions") return findClass(el, "rb-actions");
      if (sel === '[data-slot="now"]') return findAttrValue(el, "data-slot", "now");
      if (sel === "[data-rb-alerts]") return findRbAlerts(el);
      if (sel === ".wxh") return el._wxh || findClass(el, "wxh");
      if (sel === "svg.chart" || sel === ".slackbox" || sel === ".chart" || sel === ".sp" || sel === ".src" || sel === ".wx-obs" || sel === ".wxchart-slot") return null;
      return null;
    },
    querySelectorAll(sel) {
      if (sel === ".wxcard") {
        const out = [];
        const walk = (n) => {
          if (n.className && n.className.split(/\s+/).includes("wxcard")) out.push(n);
          for (const c of n.children || []) walk(c);
        };
        walk(el);
        return out;
      }
      if (sel === "[data-rb-alerts]") {
        const out = [];
        const walk = (n) => {
          if (isRbAlerts(n)) out.push(n);
          for (const c of n.children || []) walk(c);
        };
        walk(el);
        return out;
      }
      return [];
    },
    closest(sel) {
      if (sel === "[hidden]") {
        let cur = el;
        while (cur) {
          if (cur.hidden) return cur;
          cur = cur.parentNode;
        }
      }
      return null;
    }
  };
  return el;
}

function findClass(root, cls) {
  if (!root) return null;
  for (const c of root.children || []) {
    if (c.className && c.className.split(/\s+/).includes(cls)) return c;
    const nested = findClass(c, cls);
    if (nested) return nested;
  }
  return null;
}

function findAttr(root, attr) {
  if (!root) return null;
  if (root.hasAttribute && root.hasAttribute(attr)) return root;
  for (const c of root.children || []) {
    const nested = findAttr(c, attr);
    if (nested) return nested;
  }
  return null;
}

function findAttrValue(root, attr, val) {
  if (!root) return null;
  if (root.getAttribute && root.getAttribute(attr) === val) return root;
  for (const c of root.children || []) {
    const nested = findAttrValue(c, attr, val);
    if (nested) return nested;
  }
  return null;
}

function isRbAlerts(el) {
  return !!(el && ((el.hasAttribute && el.hasAttribute("data-rb-alerts")) || (el.dataset && el.dataset.rbAlerts != null)));
}

function findRbAlerts(root) {
  if (!root) return null;
  if (isRbAlerts(root)) return root;
  for (const c of root.children || []) {
    const nested = findRbAlerts(c);
    if (nested) return nested;
  }
  return null;
}

function findNestedTag(root, tag) {
  if (!root) return null;
  for (const c of root.children || []) {
    if (c.tagName === tag) return c;
    const nested = findNestedTag(c, tag);
    if (nested) return nested;
  }
  return null;
}

function extractBlock(src, start, end) {
  const i = src.indexOf(start);
  const j = src.indexOf(end, i);
  assert.ok(i >= 0 && j > i, `anchor not found: ${start} -> ${end}`);
  return src.slice(i, j);
}

function makeGridPayload(nowMs = NOW) {
  const t0 = new Date(nowMs - HOUR).toISOString();
  const vals = (v) => [{ validTime: `${t0}/PT24H`, value: v }];
  return {
    properties: {
      updateTime: new Date(nowMs - 10 * 60000).toISOString(),
      temperature: { values: vals(10) },
      windSpeed: { values: vals(12) },
      windGust: { values: vals(18) },
      windDirection: { values: vals(180) },
      probabilityOfPrecipitation: { values: vals(20) },
      weather: { values: [{ validTime: `${t0}/PT24H`, value: [] }] }
    }
  };
}

function makeOkResp(body, status = 200) {
  return {
    ok: status >= 200 && status < 300,
    status,
    headers: { get: () => null },
    async json() { return JSON.parse(JSON.stringify(body)); }
  };
}

function makeErrResp(status = 500) {
  return {
    ok: false,
    status,
    headers: { get: () => null },
    async json() { return {}; }
  };
}

async function flush(n = 10) {
  for (let i = 0; i < n; i++) {
    await Promise.resolve();
    await new Promise((r) => setImmediate(r));
  }
}

function makeIntegratedAlertHarness({
  now = NOW,
  online = true,
  center = { lat: MOSES.lat, lng: MOSES.lon },
  salishHome = null,
  overviewTarget = null,
  overviewActive = false,
  gpsActive = false,
  fetchImpl = null,
  initialStorage = {}
} = {}) {
  let realNow = now;
  let isOnline = online;
  let curCenter = { lat: center.lat, lng: center.lng };
  let curHome = salishHome;
  let curOverviewTarget = overviewTarget;
  let curOverviewActive = overviewActive;
  let curGpsActive = gpsActive;

  const storage = new Map(Object.entries(initialStorage));
  const winListeners = new Map();
  const docListeners = new Map();
  const mapListeners = new Map();
  const weatherEvents = [];
  const fetchUrls = [];

  const head = makeFakeElement("head");
  const body = makeFakeElement("body");
  const wxStrip = makeFakeElement("button", "wxStrip");
  const alertRow = makeFakeElement("div", "alertRow");
  alertRow.hidden = true;
  const alertNow = makeFakeElement("span", "alertNow");
  const cardEl = makeFakeElement("div", "card");
  cardEl.hidden = true;
  const created = [];

  const findById = (root, id) => {
    for (const c of root.children || []) {
      if (c.id === id) return c;
      const nested = findById(c, id);
      if (nested) return nested;
    }
    return null;
  };

  const doc = {
    hidden: false,
    readyState: "complete",
    head,
    body,
    documentElement: makeFakeElement("html"),
    getElementById(id) {
      if (id === "wxStrip") return wxStrip;
      if (id === "alertRow") return alertRow;
      if (id === "alertNow") return alertNow;
      if (id === "card") return cardEl;
      return findById(body, id) || created.find((el) => el.id === id) || null;
    },
    querySelector: () => null,
    querySelectorAll(sel) {
      if (sel === ".wxcard" || sel === "[data-rb-alerts]") return body.querySelectorAll(sel).concat(cardEl.querySelectorAll(sel));
      return [];
    },
    createElement(tag) {
      const el = makeFakeElement(tag);
      created.push(el);
      return el;
    },
    addEventListener(t, fn) {
      if (!docListeners.has(t)) docListeners.set(t, []);
      docListeners.get(t).push(fn);
    }
  };

  const fakeMap = {
    getCenter: () => ({ lat: curCenter.lat, lng: curCenter.lng, wrap: () => ({ lat: curCenter.lat, lng: curCenter.lng }) }),
    getZoom: () => (curOverviewActive ? 6.0 : 11.0),
    on(t, fn) {
      if (!mapListeners.has(t)) mapListeners.set(t, []);
      mapListeners.get(t).push(fn);
    }
  };

  const nav = { get onLine() { return isOnline; } };
  const loc = { href: "https://salish.test/map", pathname: "/map", search: "", hash: "" };

  const win = {
    HOUR,
    Date: makeDateClass(() => realNow),
    navigator: nav,
    location: loc,
    innerWidth: 1280,
    document: doc,
    URL,
    URLSearchParams,
    AbortController,
    Promise,
    JSON, Math, Number, Object, Array, String, Boolean, Error, isFinite, isNaN, Intl,
    console: { warn() {}, error() {}, log() {} },
    Event: class { constructor(t) { this.type = t; } },
    CustomEvent: class { constructor(t, o = {}) { this.type = t; this.detail = o.detail; } },
    localStorage: {
      getItem: (k) => (storage.has(k) ? storage.get(k) : null),
      setItem: (k, v) => { storage.set(k, String(v)); },
      removeItem: (k) => { storage.delete(k); }
    },
    setTimeout(fn, ms) {
      if (ms && ms >= 1000) return 0; // don't spin long timers
      const t = setTimeout(fn, 0);
      t.unref?.();
      return t;
    },
    clearTimeout,
    setInterval: () => 0,
    clearInterval: () => {},
    requestAnimationFrame: (fn) => fn(),
    SalishReady: true,
    SalishMap: fakeMap,
    get SalishHome() { return curHome; },
    set SalishHome(v) { curHome = v; },
    SalishOverview: {
      isActive: () => curOverviewActive,
      getTarget: () => curOverviewTarget
    },
    SalishGPS: {
      active: () => curGpsActive
    },
    map: fakeMap,
    predData: null,
    activeCardRef: null,
    opening: null,
    get statewideOverview() { return curOverviewActive; },
    get selectedOverviewTarget() { return curOverviewTarget; },
    kmBetween(a, b) {
      if (!a || !b) return Infinity;
      const dLat = (a.lat - b.lat) * 111;
      const dLon = (a.lon - b.lon) * 111 * Math.cos(((a.lat + b.lat) / 2) * Math.PI / 180);
      return Math.hypot(dLat, dLon);
    },
    waterPoint() {
      if (curOverviewTarget && Number.isFinite(curOverviewTarget.lat) && Number.isFinite(curOverviewTarget.lon)) {
        return { lat: curOverviewTarget.lat, lon: curOverviewTarget.lon };
      }
      return { lat: curCenter.lat, lon: curCenter.lng };
    },
    stationPair: () => ({ tide: null, current: null }),
    paintTideAnswer() {},
    addEventListener(t, fn) {
      if (!winListeners.has(t)) winListeners.set(t, []);
      winListeners.get(t).push(fn);
    },
    dispatchEvent(e) {
      if (e.type === "salish:weather") weatherEvents.push(e.detail);
      for (const fn of (winListeners.get(e.type) || []).slice()) fn(e);
      return true;
    },
    fetch(url, init) {
      const u = String(url);
      fetchUrls.push(u);
      if (fetchImpl) return Promise.resolve(fetchImpl(u, init));
      return Promise.resolve(makeErrResp(404));
    }
  };
  win.window = win.self = win;
  vm.createContext(win);

  // Load real site/time.js
  vm.runInContext(TIME_SRC, win, { filename: "site/time.js" });

  // Load real alert slice + salish:weather listener from site/app.js
  const weatherListenerStart = APP_SRC.indexOf('  window.addEventListener("salish:weather"');
  const weatherListenerEnd = APP_SRC.indexOf('  window.addEventListener("salish:engine"', weatherListenerStart);
  assert.ok(weatherListenerStart >= 0 && weatherListenerEnd > weatherListenerStart, "locate salish:weather listener in site/app.js");

  const appSlice =
    extractBlock(APP_SRC, "  function NOW()", "  function short(") +
    extractBlock(APP_SRC, "  var bootData =", "  function valueAt(") +
    "\n" +
    APP_SRC.slice(weatherListenerStart, weatherListenerEnd) +
    `\nthis._appExp = {
      renderAlertsRow, refreshAlertsRow, invalidateMovedAlerts, paintBoot,
      getAlertSnapshot: () => alertSnapshot
    };`;
  vm.runInContext(appSlice, win, { filename: "site/app.js#alerts" });

  // Load real site/weather.js
  vm.runInContext(WEATHER_SRC, win, { filename: "site/weather.js" });

  function getWxPanel() {
    return doc.getElementById("wxPanel");
  }

  function openFakeCard({ lat, lon, title = "Spot", isMarine = undefined, isWaypoint = false } = {}) {
    const c = makeFakeElement("div", "card-inner");
    const b = makeFakeElement("div");
    b.className = "body";
    const t = makeFakeElement("h3");
    t.textContent = title;
    c._body = b;
    c._titleEl = t;
    c._isWp = isWaypoint;
    c.appendChild(b);
    cardEl.hidden = false;
    cardEl.children.length = 0;
    cardEl.appendChild(c);
    const detail = { el: c, lat, lon };
    if (isMarine !== undefined) detail.isMarine = isMarine;
    win.dispatchEvent(new win.CustomEvent("salish:card", { detail }));
    return { cardRoot: c, cardBody: b };
  }

  return {
    win,
    doc,
    wxStrip,
    getWxPanel,
    alertRow,
    alertNow,
    cardEl,
    weatherEvents,
    fetchUrls,
    storage,
    openFakeCard,
    setNow(ms) { realNow = ms; },
    setOnline(v) { isOnline = !!v; },
    setCenter(lat, lng) { curCenter = { lat, lng }; },
    setHome(h) { curHome = h; },
    setOverview(active, target = curOverviewTarget) {
      curOverviewActive = !!active;
      curOverviewTarget = target;
    },
    setGps(v) { curGpsActive = !!v; },
    emitMapEvent(t) { for (const fn of (mapListeners.get(t) || []).slice()) fn(); }
  };
}

test("rapid card changes abort the abandoned weather request, including a final close", async () => {
  const signals = [];
  const h = makeIntegratedAlertHarness({overviewActive:true, fetchImpl:(url,opts) => {
    if (!url.includes("/points/")) return makeErrResp(404);
    signals.push(opts.signal);
    return new Promise((_,reject) => opts.signal.addEventListener("abort",()=>reject(Error("aborted"))));
  }});
  function open(lat) {
    const el = makeFakeElement("div");
    const body = el.appendChild(makeFakeElement("div"));
    body.className = "rb-body";
    const placeholder = body.appendChild(makeFakeElement("div"));
    placeholder.className = "wxcard";
    placeholder.hidden = true;
    h.win.dispatchEvent(new h.win.CustomEvent("salish:card",{detail:{el,lat,lon:-122.4}}));
  }
  open(47.2);
  assert.equal(signals[0].aborted,false);
  open(47.8);
  assert.equal(signals[0].aborted,true);
  assert.equal(signals[1].aborted,false);
  h.win.dispatchEvent(new h.win.CustomEvent("salish:card-close"));
  assert.equal(signals[1].aborted,true);
  await flush();
  assert.equal(signals.length,2);
});

test("a marine advisory and hourly graph mount before a nested hole footer, with no trip-day all-clear", async () => {
  const key = [EDMONDS.lat, EDMONDS.lon].map(n=>n.toFixed(4)).join(",");
  const h = makeIntegratedAlertHarness({overviewActive:true, fetchImpl:makeStandardFetch({
    pointsByKey:{[key]:{properties:{gridId:"SEW",forecastGridData:"https://api.weather.gov/gridpoints/SEW/90,50"}}},
    zonesByKey:{[key]:{features:[{properties:{id:"PZZ135",name:"Puget Sound and Hood Canal"}}]}},
    alertsByKey:{PZZ135:{features:[{properties:{id:"adv",event:"Small Craft Advisory",status:"Actual",severity:"Moderate",ends:hourIso(6)}}]}}
  })});
  const el = makeFakeElement("div");
  const body = el.appendChild(makeFakeElement("div"));
  body.className = "rb-body";
  const footer = body.appendChild(makeFakeElement("section"));
  footer.appendChild(makeFakeElement("div")).className = "rb-actions";
  const hidden = footer.appendChild(makeFakeElement("div"));
  hidden.className = "wxcard";
  hidden.hidden = true;
  const insert = body.insertBefore;
  body.insertBefore = (child, ref) => {
    assert.equal(ref.parentNode,body,"insertBefore requires a direct child");
    return insert(child,ref);
  };
  h.win.dispatchEvent(new h.win.CustomEvent("salish:card", {detail:{el,lat:EDMONDS.lat,lon:EDMONDS.lon,isMarine:true}}));
  await flush(12);
  const host = body.querySelector("[data-rb-alerts]");
  assert.equal(body.children[0],host);
  assert.match(host.innerHTML,/Small Craft Advisory/);
  assert.match(host.innerHTML,/Hourly|hourly wind/);
  assert.match(host.innerHTML,/<svg/);
  h.win.SalishTime = {differentTripDay:()=>true,live:()=>true,now:()=>NOW};
  host._wxPaint({...host._wxData,alerts:[]});
  assert.match(host.innerHTML,/Trip-day alerts are unknown/);
  assert.doesNotMatch(host.innerHTML,/No active NWS alerts/);
});

function makeStandardFetch({
  pointsByKey = {},
  zonesByKey = {},
  alertsByKey = {},
  failPoints = false,
  failZones = false,
  failAlerts = false,
  nowMs = NOW
} = {}) {
  return (url) => {
    if (url.includes("live_obs.json")) {
      return makeOkResp({ generated_utc: new Date(nowMs).toISOString(), stations: {} });
    }
    if (url.includes("/points/")) {
      if (typeof failPoints === "function" ? failPoints(url) : failPoints) return makeErrResp(500);
      for (const [k, v] of Object.entries(pointsByKey)) {
        if (url.includes(k)) return typeof v === "function" ? v(url) : makeOkResp(v);
      }
      return makeErrResp(404);
    }
    if (url.includes("/gridpoints/")) {
      return makeOkResp(makeGridPayload(nowMs));
    }
    if (url.includes("/zones?type=marine")) {
      if (typeof failZones === "function" ? failZones(url) : failZones) return makeErrResp(500);
      for (const [k, v] of Object.entries(zonesByKey)) {
        if (url.includes(k)) return typeof v === "function" ? v(url) : makeOkResp(v);
      }
      return makeOkResp({ features: [] });
    }
    if (url.includes("/zones/forecast/")) {
      return makeOkResp({ properties: { name: "Puget Sound and Hood Canal", periods: [] } });
    }
    if (url.includes("/alerts/active")) {
      if (typeof failAlerts === "function" ? failAlerts(url) : failAlerts) return makeErrResp(500);
      for (const [k, v] of Object.entries(alertsByKey)) {
        if (url.includes(k)) return typeof v === "function" ? v(url) : makeOkResp(v);
      }
      return makeOkResp({ features: [] });
    }
    return makeOkResp({});
  };
}

// ============================================================================
// 1. Moses Lake Shore (47.13897, -119.31491, OTX, inland/point-only):
//    loading ARIA, stale empty check, missing/failed check
// ============================================================================

test("1. Moses Lake Shore (OTX, inland/point-only): loading ARIA, stale empty check, and failed check stay neutral across strip, ARIA, panel, card, and app.js #alertRow with zero weather.gov/sew", async () => {
  let holdPoints = true;
  let resolvePoints;
  const pendingPoints = new Promise((r) => { resolvePoints = r; });

  const h = makeIntegratedAlertHarness({
    center: { lat: MOSES.lat, lng: MOSES.lon },
    salishHome: { name: MOSES.name, lat: MOSES.lat, lon: MOSES.lon, inland: true, marine: false },
    overviewActive: true,
    overviewTarget: { id: "wa-east-moses-cascade-shore", name: MOSES.name, lat: MOSES.lat, lon: MOSES.lon, region: "east", is_marine: false },
    fetchImpl: makeStandardFetch({
      pointsByKey: {
        "47.1390,-119.3149": () => (holdPoints ? pendingPoints : makeOkResp({
          properties: {
            gridId: "OTX", cwa: "OTX", gridX: 80, gridY: 70,
            forecastGridData: "https://api.weather.gov/gridpoints/OTX/80,70"
          }
        }))
      },
      zonesByKey: { "47.1390,-119.3149": { features: [] } },
      alertsByKey: { "47.1390,-119.3149": { features: [] } }
    })
  });

  // Exit overview toward pending Moses Lake Shore -> loading ARIA MUST be neutral (ZERO "marine warnings" leakage!)
  h.setOverview(false, { id: "wa-east-moses-cascade-shore", name: MOSES.name, lat: MOSES.lat, lon: MOSES.lon, region: "east", is_marine: false });
  h.win.dispatchEvent(new h.win.CustomEvent("salish:overview", { detail: { active: false } }));
  await flush(4);
  assert.equal(
    h.wxStrip.getAttribute("aria-label"),
    "Checking NWS weather and alerts for this location",
    "Moses Lake loading ARIA must be neutral (no 'marine warnings' leakage)"
  );

  // Resolve Moses Lake live (point-only clear)
  holdPoints = false;
  resolvePoints(makeOkResp({
    properties: {
      gridId: "OTX", cwa: "OTX", gridX: 80, gridY: 70,
      forecastGridData: "https://api.weather.gov/gridpoints/OTX/80,70"
    }
  }));
  await flush(10);

  const liveDay = h.win.SalishWeather.day();
  assert.equal(liveDay.alertsScope, "point");
  assert.equal(liveDay.alertsZone, "");
  assert.equal(liveDay.alertsOffice, "OTX");
  assert.match(liveDay.alertsVerifyUrl, /forecast\.weather\.gov\/MapClick\.php\?lat=47\.139&lon=-119\.315/);
  assert.doesNotMatch(liveDay.alertsVerifyUrl, /weather\.gov\/sew/i);
  assert.equal(liveDay.alertsMarineVerifyUrl, "");

  // Now go offline -> stale empty check across strip, ARIA, expanded panel, AND app.js #alertRow!
  h.setOnline(false);
  h.win.dispatchEvent(new h.win.Event("offline"));
  await flush(8);

  const panel = h.getWxPanel();
  const staleDay = h.win.SalishWeather.day();
  assert.equal(staleDay.alertsScope, "point");
  assert.match(h.wxStrip.textContent, /NWS alerts stale — last checked .* PT \(verify NWS\)/);
  assert.match(h.wxStrip.getAttribute("aria-label") || "", /NWS alerts stale — last checked .* PT \(verify NWS\)/);
  assert.doesNotMatch(h.wxStrip.textContent + " " + (h.wxStrip.getAttribute("aria-label") || ""), /Marine advisories stale|Marine warnings unavailable/i);
  assert.match(panel.textContent, /NWS alerts stale/i);
  assert.doesNotMatch(panel.innerHTML, /Marine advisories stale|weather\.gov\/sew/i);
  assert.match(panel.innerHTML, /forecast\.weather\.gov\/MapClick\.php\?lat=47\.139&amp;lon=-119\.315|forecast\.weather\.gov\/MapClick\.php\?lat=47\.139&lon=-119\.315/);

  assert.equal(h.alertRow.hidden, false);
  assert.match(h.alertNow.textContent, /NWS alerts stale — last checked .* PT/);
  assert.doesNotMatch(h.alertNow.innerHTML, /Marine advisories stale|weather\.gov\/sew/i);
  assert.match(h.alertNow.innerHTML, /forecast\.weather\.gov\/MapClick\.php\?lat=47\.139/);

  // Fresh Moses Lake harness where NWS completely fails (no prior check) -> "NWS alerts unavailable", ZERO "Marine warnings unavailable", ZERO weather.gov/sew
  const hFail = makeIntegratedAlertHarness({
    center: { lat: MOSES.lat, lng: MOSES.lon },
    salishHome: { name: MOSES.name, lat: MOSES.lat, lon: MOSES.lon, inland: true, marine: false },
    overviewTarget: { id: "wa-east-moses-cascade-shore", name: MOSES.name, lat: MOSES.lat, lon: MOSES.lon, region: "east", is_marine: false },
    fetchImpl: makeStandardFetch({ failPoints: true, failZones: true, failAlerts: true })
  });
  await flush(10);
  const failPanel = hFail.getWxPanel();
  const failDay = hFail.win.SalishWeather.day();
  assert.equal(failDay.alertsScope, "unknown");
  assert.match(hFail.wxStrip.textContent, /NWS alerts unavailable/);
  assert.match(hFail.wxStrip.getAttribute("aria-label") || "", /NWS alerts unavailable/);
  assert.doesNotMatch(hFail.wxStrip.textContent + " " + (hFail.wxStrip.getAttribute("aria-label") || ""), /Marine warnings unavailable|Marine advisories stale|No NWS marine/i);
  assert.doesNotMatch(failPanel.innerHTML, /weather\.gov\/sew/i);
  assert.doesNotMatch(hFail.alertNow.innerHTML, /Marine advisories stale|weather\.gov\/sew/i);
});

// ============================================================================
// 2. Moses Lake Shore active point-only Flood Warning (live AND stale/offline)
// ============================================================================

test("2. Moses Lake Shore active point-only Flood Warning (live & stale/offline) shows Flood Warning + neutral NWS alerts stale with zero Marine advisories stale and zero weather.gov/sew", async () => {
  const floodAlert = {
    features: [{
      properties: {
        id: "urn:oid:otx-flood-1",
        event: "Flood Warning",
        status: "Actual",
        severity: "Severe",
        headline: "Flood Warning for Grant County",
        ends: hourIso(8)
      }
    }]
  };

  const h = makeIntegratedAlertHarness({
    center: { lat: MOSES.lat, lng: MOSES.lon },
    salishHome: { name: MOSES.name, lat: MOSES.lat, lon: MOSES.lon, inland: true, marine: false },
    overviewTarget: { id: "wa-east-moses-cascade-shore", name: MOSES.name, lat: MOSES.lat, lon: MOSES.lon, region: "east", is_marine: false },
    fetchImpl: makeStandardFetch({
      pointsByKey: {
        "47.1390,-119.3149": {
          properties: { gridId: "OTX", cwa: "OTX", gridX: 80, gridY: 70, forecastGridData: "https://api.weather.gov/gridpoints/OTX/80,70" }
        }
      },
      zonesByKey: { "47.1390,-119.3149": { features: [] } },
      alertsByKey: { "47.1390,-119.3149": floodAlert }
    })
  });
  await flush(10);

  // Live Flood Warning
  const liveDay = h.win.SalishWeather.day();
  assert.equal(liveDay.alertsScope, "point");
  assert.equal(liveDay.alerts.length, 1);
  assert.equal(liveDay.alerts[0].event, "Flood Warning");
  assert.equal(liveDay.alerts[0].marine, false);
  assert.match(h.wxStrip.textContent, /Flood Warning/);
  assert.match(h.wxStrip.getAttribute("aria-label") || "", /Flood Warning/);
  assert.match(h.alertNow.textContent, /Flood Warning/);
  assert.doesNotMatch(h.getWxPanel().innerHTML + " " + h.alertNow.innerHTML, /weather\.gov\/sew/i);

  // Open Moses Lake spot card while live
  const { cardBody } = h.openFakeCard({ lat: MOSES.lat, lon: MOSES.lon, title: MOSES.name, isMarine: false });
  await flush(10);
  assert.match(cardBody.innerHTML, /Flood Warning/);
  assert.doesNotMatch(cardBody.innerHTML, /Marine advisories stale|weather\.gov\/sew/i);

  // Now go offline / stale (exact Atlas repro!) -> Flood Warning + NEUTRAL "NWS alerts stale" everywhere!
  h.setOnline(false);
  h.win.dispatchEvent(new h.win.Event("offline"));
  await flush(10);

  const panel = h.getWxPanel();
  assert.match(h.wxStrip.textContent, /Flood Warning/);
  assert.match(h.wxStrip.textContent, /NWS alerts stale — last checked .* PT \(verify NWS\)/);
  assert.match(h.wxStrip.getAttribute("aria-label") || "", /Flood Warning/);
  assert.match(h.wxStrip.getAttribute("aria-label") || "", /NWS alerts stale — last checked .* PT \(verify NWS\)/);
  assert.doesNotMatch(h.wxStrip.textContent + " " + (h.wxStrip.getAttribute("aria-label") || ""), /Marine advisories stale/i);

  assert.match(panel.textContent, /Flood Warning/);
  assert.match(panel.textContent, /NWS alerts stale/i);
  assert.doesNotMatch(panel.innerHTML, /Marine advisories stale|weather\.gov\/sew/i);

  assert.match(h.alertNow.textContent, /Flood Warning/);
  assert.match(h.alertNow.textContent, /NWS alerts stale — last checked .* PT/);
  assert.doesNotMatch(h.alertNow.innerHTML, /Marine advisories stale|weather\.gov\/sew/i);
  assert.match(h.alertNow.innerHTML, /forecast\.weather\.gov\/MapClick\.php\?lat=47\.139/);

  assert.match(cardBody.innerHTML, /Flood Warning/);
  assert.doesNotMatch(cardBody.innerHTML, /Marine advisories stale|weather\.gov\/sew/i);
});

// ============================================================================
// 3. Western WA Freshwater (lon < -121: Hoh River & Lake Washington, zone: null)
//    NEVER infers marine scope from longitude!
// ============================================================================

test("3. Western WA Freshwater (lon < -121: Hoh River & Lake Washington, zone:null, complete:true) never infers marine scope or weather.gov/sew from longitude", async () => {
  for (const spot of [HOH, LAKE_WA]) {
    const ptKey = `${spot.lat.toFixed(4)},${spot.lon.toFixed(4)}`;
    const mapClickPrefix = `forecast.weather.gov/MapClick.php?lat=${spot.lat.toFixed(3)}`;
    let failNow = false;

    const h = makeIntegratedAlertHarness({
      center: { lat: spot.lat, lng: spot.lon },
      salishHome: { name: spot.name, lat: spot.lat, lon: spot.lon, inland: true, marine: false },
      overviewTarget: { id: spot.name.toLowerCase(), name: spot.name, lat: spot.lat, lon: spot.lon, region: "west", is_marine: false },
      fetchImpl: makeStandardFetch({
        failPoints: () => failNow,
        failZones: () => failNow,
        failAlerts: () => failNow,
        pointsByKey: {
          [ptKey]: {
            properties: { gridId: "SEW", cwa: "SEW", gridX: 110, gridY: 65, forecastGridData: "https://api.weather.gov/gridpoints/SEW/110,65" }
          }
        },
        zonesByKey: { [ptKey]: { features: [] } },
        alertsByKey: {
          [ptKey]: {
            features: [{
              properties: { id: "fw-1", event: "Flood Warning", status: "Actual", severity: "Severe", ends: hourIso(6) }
            }]
          }
        }
      })
    });
    await flush(10);

    // Even though office is SEW and lon < -121, zone is null & complete -> scope MUST be "point", NOT "marine", and link MUST be MapClick, NOT weather.gov/sew!
    const d = h.win.SalishWeather.day();
    assert.equal(d.alertsScope, "point", `${spot.name} (lon=${spot.lon}) must have alertsScope="point"`);
    assert.match(d.alertsVerifyUrl, new RegExp(mapClickPrefix.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")));
    assert.doesNotMatch(d.alertsVerifyUrl, /weather\.gov\/sew/i, `${spot.name} must NOT use weather.gov/sew`);

    // Go offline -> stale Flood Warning MUST use neutral NWS wording, NEVER "Marine advisories stale" or weather.gov/sew!
    h.setOnline(false);
    h.win.dispatchEvent(new h.win.Event("offline"));
    await flush(8);
    const panel = h.getWxPanel();
    assert.match(h.wxStrip.textContent, /NWS alerts stale — last checked .* PT \(verify NWS\)/, `${spot.name} strip stale text`);
    assert.doesNotMatch(h.wxStrip.textContent + " " + (h.wxStrip.getAttribute("aria-label") || ""), /Marine advisories stale/i, `${spot.name} no marine stale`);
    assert.doesNotMatch(panel.innerHTML, /Marine advisories stale|weather\.gov\/sew/i, `${spot.name} panel neutral`);
    assert.match(h.alertNow.textContent, /NWS alerts stale/, `${spot.name} #alertNow neutral`);
    assert.doesNotMatch(h.alertNow.innerHTML, /Marine advisories stale|weather\.gov\/sew/i, `${spot.name} #alertNow no marine/sew`);
  }
});

// ============================================================================
// 4. Edmonds Pier confirmed saltwater (PZZ135, SEW) verbatim marine preservation
//    AND known saltwater with failed/incomplete marine zone -> marine_unverified
// ============================================================================

test("4. Edmonds Pier confirmed PZZ135 saltwater preserves marine wording/SEW link verbatim; unconfirmed marine zone fails closed as marine_unverified with NWS marine link", async () => {
  const edKey = `${EDMONDS.lat.toFixed(4)},${EDMONDS.lon.toFixed(4)}`;
  let activeAlertMode = "gale";

  const h = makeIntegratedAlertHarness({
    center: { lat: EDMONDS.lat, lng: EDMONDS.lon },
    salishHome: { id: "edmonds", name: EDMONDS.name, lat: EDMONDS.lat, lon: EDMONDS.lon, inland: false, marine: true },
    overviewActive: true,
    overviewTarget: { id: "wa-west-puget-edmonds-pier", name: EDMONDS.name, lat: EDMONDS.lat, lon: EDMONDS.lon, region: "west", is_marine: true },
    fetchImpl: makeStandardFetch({
      pointsByKey: {
        [edKey]: {
          properties: { gridId: "SEW", cwa: "SEW", gridX: 124, gridY: 72, forecastGridData: "https://api.weather.gov/gridpoints/SEW/124,72" }
        }
      },
      zonesByKey: {
        [edKey]: { features: [{ properties: { id: "PZZ135", name: "Puget Sound and Hood Canal" } }] }
      },
      alertsByKey: {
        PZZ135: () => (activeAlertMode === "gale"
          ? makeOkResp({
            features: [{
              properties: { id: "gale-1", event: "Gale Warning", status: "Actual", severity: "Severe", ends: hourIso(6) }
            }]
          })
          : makeOkResp({ features: [] })),
        [edKey]: { features: [] }
      }
    })
  });

  // Exit overview to known saltwater Edmonds Pier -> saltwater loading ARIA
  h.setOverview(false, { id: "wa-west-puget-edmonds-pier", name: EDMONDS.name, lat: EDMONDS.lat, lon: EDMONDS.lon, region: "west", is_marine: true });
  h.win.dispatchEvent(new h.win.CustomEvent("salish:overview", { detail: { active: false } }));
  assert.equal(
    h.wxStrip.getAttribute("aria-label"),
    "Checking weather and marine alerts for this location",
    "Known saltwater loading ARIA should reference marine alerts"
  );
  await flush(10);

  // Confirmed PZZ135 Gale Warning
  const galeDay = h.win.SalishWeather.day();
  assert.equal(galeDay.alertsScope, "marine");
  assert.equal(galeDay.alertsZone, "PZZ135");
  assert.equal(galeDay.alertsOffice, "SEW");
  assert.equal(galeDay.alertsVerifyUrl, "https://www.weather.gov/sew/");
  assert.equal(galeDay.alertsVerifyLabel, "weather.gov/sew");
  assert.equal(galeDay.alerts[0].marine, true);
  assert.match(h.wxStrip.textContent, /Gale Warning/);
  assert.match(h.alertNow.textContent, /Gale Warning/);

  // Confirmed PZZ135 offline/stale -> preserves "Marine advisories stale" + weather.gov/sew/ verbatim!
  h.setOnline(false);
  h.win.dispatchEvent(new h.win.Event("offline"));
  await flush(8);
  assert.match(h.wxStrip.textContent, /Marine advisories stale — last checked .* PT \(verify NWS\)/);
  assert.match(h.alertNow.textContent, /Marine advisories stale — last checked .* PT/);
  assert.match(h.alertNow.innerHTML, /https:\/\/www\.weather\.gov\/sew\//);

  // Confirmed PZZ135 live clear -> "No NWS marine warnings · PZZ135 · checked ..."
  activeAlertMode = "clear";
  h.setOnline(true);
  h.win.dispatchEvent(new h.win.Event("online"));
  await flush(10);
  assert.match(h.wxStrip.textContent, /No NWS marine warnings · PZZ135 · checked /);

  // Known saltwater with FAILED marine zone lookup (HTTP 500 on /zones?type=marine) -> marine_unverified!
  const hUnv = makeIntegratedAlertHarness({
    center: { lat: EDMONDS.lat, lng: EDMONDS.lon },
    salishHome: { id: "edmonds", name: EDMONDS.name, lat: EDMONDS.lat, lon: EDMONDS.lon, inland: false, marine: true },
    overviewTarget: { id: "wa-west-puget-edmonds-pier", name: EDMONDS.name, lat: EDMONDS.lat, lon: EDMONDS.lon, region: "west", is_marine: true },
    fetchImpl: makeStandardFetch({
      pointsByKey: {
        [edKey]: {
          properties: { gridId: "SEW", cwa: "SEW", gridX: 124, gridY: 72, forecastGridData: "https://api.weather.gov/gridpoints/SEW/124,72" }
        }
      },
      failZones: true,
      alertsByKey: { [edKey]: { features: [] } }
    })
  });
  await flush(10);

  const unvDay = hUnv.win.SalishWeather.day();
  const unvPanel = hUnv.getWxPanel();
  assert.equal(unvDay.alertsScope, "marine_unverified", "failed marine zone on known saltwater must be marine_unverified");
  assert.equal(unvDay.alertsCurrent, false, "marine_unverified must NEVER claim current all-clear");
  assert.equal(unvDay.alertsMarineVerifyUrl, "https://www.weather.gov/marine");
  assert.match(hUnv.wxStrip.textContent, /Marine coverage unverified|marine coverage unverified/i);
  assert.match(hUnv.wxStrip.getAttribute("aria-label") || "", /Marine coverage unverified|marine coverage unverified/i);
  assert.doesNotMatch(hUnv.wxStrip.textContent, /No NWS marine warnings/i, "no false marine all-clear");
  assert.match(unvPanel.innerHTML, /https:\/\/www\.weather\.gov\/marine/, "panel retains NWS marine verification link");
  assert.match(hUnv.alertNow.innerHTML, /https:\/\/www\.weather\.gov\/marine/, "#alertNow retains NWS marine verification link");

  // Known saltwater when /points fails completely -> unavailable() communicates marine_unverified + NWS marine link
  const hUnvFail = makeIntegratedAlertHarness({
    center: { lat: EDMONDS.lat, lng: EDMONDS.lon },
    salishHome: { id: "edmonds", name: EDMONDS.name, lat: EDMONDS.lat, lon: EDMONDS.lon, inland: false, marine: true },
    overviewTarget: { id: "wa-west-puget-edmonds-pier", name: EDMONDS.name, lat: EDMONDS.lat, lon: EDMONDS.lon, region: "west", is_marine: true },
    fetchImpl: makeStandardFetch({ failPoints: true, failZones: true, failAlerts: true })
  });
  await flush(10);
  const ufDay = hUnvFail.win.SalishWeather.day();
  assert.equal(ufDay.alertsScope, "marine_unverified");
  assert.match(hUnvFail.wxStrip.textContent, /Marine coverage unverified/i);
  assert.match(hUnvFail.wxStrip.getAttribute("aria-label") || "", /Marine coverage unverified/i);
  assert.match(hUnvFail.getWxPanel().innerHTML, /https:\/\/www\.weather\.gov\/marine/);
});

// ============================================================================
// 5. Edmonds -> Moses Lake -> Edmonds switching: delayed Edmonds warning ignored,
//    invalidateMovedAlerts resets scope, paintBoot elsewhere is neutral, card isolation
// ============================================================================

test("5. Switching Edmonds -> Moses Lake -> Edmonds: delayed Edmonds marine event cannot overwrite Moses Lake, invalidateMovedAlerts & paintBoot elsewhere stay neutral, and cards stay isolated", async () => {
  const edKey = `${EDMONDS.lat.toFixed(4)},${EDMONDS.lon.toFixed(4)}`;
  const moKey = `${MOSES.lat.toFixed(4)},${MOSES.lon.toFixed(4)}`;
  let resolveLateEdmondsAlerts;
  const lateEdmondsAlerts = new Promise((r) => { resolveLateEdmondsAlerts = r; });
  let edmondsCall = 0;

  const h = makeIntegratedAlertHarness({
    center: { lat: EDMONDS.lat, lng: EDMONDS.lon },
    salishHome: { id: "edmonds", name: EDMONDS.name, lat: EDMONDS.lat, lon: EDMONDS.lon, inland: false, marine: true },
    overviewTarget: { id: "wa-west-puget-edmonds-pier", name: EDMONDS.name, lat: EDMONDS.lat, lon: EDMONDS.lon, region: "west", is_marine: true },
    fetchImpl: makeStandardFetch({
      pointsByKey: {
        [edKey]: { properties: { gridId: "SEW", cwa: "SEW", gridX: 124, gridY: 72, forecastGridData: "https://api.weather.gov/gridpoints/SEW/124,72" } },
        [moKey]: { properties: { gridId: "OTX", cwa: "OTX", gridX: 80, gridY: 70, forecastGridData: "https://api.weather.gov/gridpoints/OTX/80,70" } }
      },
      zonesByKey: {
        [edKey]: { features: [{ properties: { id: "PZZ135", name: "Puget Sound and Hood Canal" } }] },
        [moKey]: { features: [] }
      },
      alertsByKey: {
        PZZ135: () => {
          edmondsCall++;
          if (edmondsCall === 1) return lateEdmondsAlerts;
          return makeOkResp({
            features: [{ properties: { id: "gale-back", event: "Gale Warning", status: "Actual", severity: "Severe", ends: hourIso(6) } }]
          });
        },
        [edKey]: { features: [] },
        [moKey]: { features: [] }
      }
    })
  });
  await flush(4);

  // Also verify paintBoot elsewhere on a fresh Moses Lake harness (weatherSeen === false) -> neutral unknown scope!
  const hBoot = makeIntegratedAlertHarness({
    center: { lat: MOSES.lat, lng: MOSES.lon },
    salishHome: { name: MOSES.name, lat: MOSES.lat, lon: MOSES.lon, inland: true, marine: false },
    overviewTarget: { id: "wa-east-moses-cascade-shore", name: MOSES.name, lat: MOSES.lat, lon: MOSES.lon, region: "east", is_marine: false },
    fetchImpl: () => new Promise(() => {}) // keep weather.js pending so boot runs first
  });
  hBoot.win._appExp.paintBoot({
    as_of_iso: new Date(NOW - 10 * 60000).toISOString(),
    alerts: { status: "ok", alerts: [{ id: "boot-gale", event: "Gale Warning", ends: hourIso(4) }] }
  });
  assert.doesNotMatch(hBoot.alertNow.innerHTML, /Gale Warning|Marine advisories stale|weather\.gov\/sew/i,
    "paintBoot elsewhere at Moses Lake must NOT show Puget Gale Warning, Marine advisories stale, or weather.gov/sew");

  // Seed Edmonds marine alert into #alertRow first, then pan to Moses Lake so invalidateMovedAlerts() actively resets scope
  h.win._appExp.renderAlertsRow(
    [{ id: "seed-ed-gale", event: "Gale Warning", ends: hourIso(6), marine: true }],
    { failed: false, current: true, degraded: false, checkedAt: NOW, scope: "marine", zone: "PZZ135", office: "SEW", lat: EDMONDS.lat, lon: EDMONDS.lon, verifyUrl: "https://www.weather.gov/sew/" }
  );
  assert.match(h.alertNow.textContent, /Gale Warning/);

  // Switch to Moses Lake while Edmonds PZZ135 fetch is still pending -> invalidateMovedAlerts resets to neutral unknown!
  h.setCenter(MOSES.lat, MOSES.lon);
  h.setHome({ name: MOSES.name, lat: MOSES.lat, lon: MOSES.lon, inland: true, marine: false });
  h.setOverview(false, { id: "wa-east-moses-cascade-shore", name: MOSES.name, lat: MOSES.lat, lon: MOSES.lon, region: "east", is_marine: false });
  h.win._appExp.invalidateMovedAlerts();
  assert.doesNotMatch(h.alertNow.innerHTML, /Gale Warning|Marine advisories stale|weather\.gov\/sew/i,
    "invalidateMovedAlerts on Moses Lake must NOT carry forward Edmonds Gale Warning, marine scope, or weather.gov/sew");

  h.win.SalishWeather.refresh();
  await flush(10);

  // Now late Edmonds PZZ135 Gale Warning arrives BOTH via fetch resolution AND via a delayed salish:weather event!
  resolveLateEdmondsAlerts(makeOkResp({
    features: [{ properties: { id: "late-ed-gale", event: "Gale Warning", status: "Actual", severity: "Severe", ends: hourIso(6) } }]
  }));
  h.win.dispatchEvent(new h.win.CustomEvent("salish:weather", {
    detail: {
      place: EDMONDS.name,
      alerts: [{ id: "late-ed-gale", event: "Gale Warning", ends: hourIso(6), marine: true }],
      alertsFailed: false,
      alertsCurrent: true,
      alertsCheckedAt: NOW,
      alertsScope: "marine",
      alertsZone: "PZZ135",
      alertsOffice: "SEW",
      alertsLat: EDMONDS.lat,
      alertsLon: EDMONDS.lon,
      alertsVerifyUrl: "https://www.weather.gov/sew/",
      alertsVerifyLabel: "weather.gov/sew",
      alertsMarineVerifyUrl: "",
      degraded: false,
      asOf: ""
    }
  }));
  await flush(10);

  // Moses Lake strip, ARIA, panel, and #alertNow MUST have ZERO Edmonds Gale Warning or marine leakage!
  assert.doesNotMatch(h.wxStrip.textContent + " " + (h.wxStrip.getAttribute("aria-label") || ""), /Gale Warning|PZZ135|Marine advisories stale/i);
  assert.doesNotMatch(h.getWxPanel().innerHTML, /Gale Warning|PZZ135|weather\.gov\/sew/i);
  assert.doesNotMatch(h.alertNow.innerHTML, /Gale Warning|PZZ135|Marine advisories stale|weather\.gov\/sew/i);

  // Card isolation: open Moses Lake card -> zero Edmonds marine / weather.gov/sew leakage
  const { cardBody } = h.openFakeCard({ lat: MOSES.lat, lon: MOSES.lon, title: MOSES.name, isMarine: false });
  await flush(10);
  assert.doesNotMatch(cardBody.innerHTML, /Gale Warning|PZZ135|weather\.gov\/sew/i);

  // Switch back to Edmonds Pier -> confirmed PZZ135 Gale Warning returns cleanly!
  h.setCenter(EDMONDS.lat, EDMONDS.lon);
  h.setHome({ id: "edmonds", name: EDMONDS.name, lat: EDMONDS.lat, lon: EDMONDS.lon, inland: false, marine: true });
  h.setOverview(false, { id: "wa-west-puget-edmonds-pier", name: EDMONDS.name, lat: EDMONDS.lat, lon: EDMONDS.lon, region: "west", is_marine: true });
  h.win.SalishWeather.refresh();
  await flush(10);
  assert.equal(h.win.SalishWeather.day().alertsScope, "marine");
  assert.match(h.wxStrip.textContent, /Gale Warning/);
  assert.match(h.alertNow.textContent, /Gale Warning/);
});

// ============================================================================
// 6. Planning mode (!isLive()), private location, visible/ARIA parity,
//    and 1-arg staleAdvisoryText / formatMarineLead backwards compatibility
// ============================================================================

test("6. Planning mode, private location (null coords + neutral weather.gov/), and 1-arg staleAdvisoryText / formatMarineLead backwards compatibility", async () => {
  // 6a. Private location (GPS active) -> null alertsLat/alertsLon, neutral weather.gov/, zero weather.gov/sew
  const hPriv = makeIntegratedAlertHarness({
    center: { lat: MOSES.lat, lng: MOSES.lon },
    gpsActive: true,
    fetchImpl: makeStandardFetch({})
  });
  await flush(8);
  const privDay = hPriv.win.SalishWeather.day();
  assert.equal(privDay.alertsLat, null, "private location MUST emit alertsLat: null");
  assert.equal(privDay.alertsLon, null, "private location MUST emit alertsLon: null");
  assert.equal(privDay.alertsScope, "unknown");
  assert.equal(privDay.alertsVerifyUrl, "https://www.weather.gov/");
  assert.doesNotMatch(hPriv.getWxPanel().innerHTML + " " + hPriv.alertNow.innerHTML, /weather\.gov\/sew|47\.139|-119\.315/i);

  // 6b. Planning mode (!isLive()) on Moses Lake preserves "Alerts for the selected time are unknown" without weather.gov/sew
  const hPlan = makeIntegratedAlertHarness({
    center: { lat: MOSES.lat, lng: MOSES.lon },
    salishHome: { name: MOSES.name, lat: MOSES.lat, lon: MOSES.lon, inland: true, marine: false },
    overviewTarget: { id: "wa-east-moses-cascade-shore", name: MOSES.name, lat: MOSES.lat, lon: MOSES.lon, region: "east", is_marine: false },
    fetchImpl: makeStandardFetch({
      pointsByKey: {
        "47.1390,-119.3149": { properties: { gridId: "OTX", cwa: "OTX", gridX: 80, gridY: 70, forecastGridData: "https://api.weather.gov/gridpoints/OTX/80,70" } }
      },
      zonesByKey: { "47.1390,-119.3149": { features: [] } },
      alertsByKey: { "47.1390,-119.3149": { features: [] } }
    })
  });
  hPlan.win.SalishTime.set(new Date(NOW + 24 * HOUR)); // future planning time -> !isLive()
  await flush(10);
  assert.match(hPlan.alertNow.textContent, /Alerts for the selected time are unknown/);
  assert.match(hPlan.alertNow.innerHTML, /verify NWS/i, "fresh planned empty state keeps verify NWS link");
  assert.doesNotMatch(hPlan.alertNow.textContent, /stale/i, "fresh planned empty state must NOT say stale");
  assert.doesNotMatch(hPlan.alertNow.innerHTML, /weather\.gov\/sew|Marine advisories stale/i);

  // 6c. Direct unit tests on SalishWeather.staleAdvisoryText & formatMarineLead backwards compatibility (live clock)
  hPlan.win.SalishTime.set(null);
  const SW = hPlan.win.SalishWeather;
  const checked = NOW - 15 * 60000;
  // 1-arg default preserves marine wording verbatim
  assert.match(SW.staleAdvisoryText(checked), /^Marine advisories stale — last checked .+ PT \(verify NWS\)$/);
  assert.equal(SW.staleAdvisoryText(0), "Marine advisories stale — last checked unknown PT (verify NWS)");
  // Scoped calls
  assert.match(SW.staleAdvisoryText(checked, "point"), /^NWS alerts stale — last checked .+ PT \(verify NWS\)$/);
  assert.match(SW.staleAdvisoryText(checked, "unknown"), /^NWS alerts stale — last checked .+ PT \(verify NWS\)$/);
  assert.match(SW.staleAdvisoryText(checked, "marine_unverified"), /^NWS alerts stale \(marine coverage unverified\) — last checked .+ PT \(verify NWS\)$/i);

  // formatMarineLead across all 4 scopes
  const pointClear = SW.formatMarineLead([], false, "", checked, checked, "point");
  assert.equal(pointClear.kind, "none", "point-only live clear keeps kind='none' (scripts/test_wind_snapshots.mjs compat)");

  const pointStaleEmpty = SW.formatMarineLead([], true, "", 0, checked, "point");
  assert.match(pointStaleEmpty.text, /^NWS alerts stale — last checked .+ PT \(verify NWS\)$/);
  assert.doesNotMatch(pointStaleEmpty.text, /Marine/i);

  const pointUnavailable = SW.formatMarineLead([], true, "", 0, 0, "point");
  assert.equal(pointUnavailable.text, "NWS alerts unavailable");

  const pointStaleFlood = SW.formatMarineLead([{ event: "Flood Warning", severity: "Severe", __marine: false }], true, "", 0, checked, "point");
  assert.match(pointStaleFlood.text, /Flood Warning · NWS alerts stale — last checked .+ PT \(verify NWS\)/);
  assert.doesNotMatch(pointStaleFlood.text, /Marine advisories stale/i);

  const marineUnv = SW.formatMarineLead([], false, "", 0, 0, "marine_unverified");
  assert.equal(marineUnv.kind, "unknown", "marine_unverified must NEVER return kind='none' or 'clear'");
  assert.match(marineUnv.text, /Marine coverage unverified/i);

  const marineConfirmed = SW.formatMarineLead([], false, "PZZ135", checked, checked, "marine");
  assert.equal(marineConfirmed.kind, "clear");
  assert.match(marineConfirmed.text, /^No NWS marine warnings · PZZ135 · checked /);
});

// ============================================================================
// 7. Atlas #167.1: Edmonds known saltwater with 5 HTTP-200 EMPTY /zones?type=marine
//    probes (zoneComplete: true) — BOTH without active alert AND with live point Flood Warning
// ============================================================================

test("7. Edmonds known saltwater with 5 HTTP-200 EMPTY /zones?type=marine probes (zoneComplete:true) stays marine_unverified with mobile short label and NWS marine link (empty AND with fresh Flood Warning)", async () => {
  const edKey = `${EDMONDS.lat.toFixed(4)},${EDMONDS.lon.toFixed(4)}`;

  // 7a. Without active point alert: 5 HTTP-200 empty marine zone probes -> marine_unverified (NO false all-clear!)
  let emptyZoneProbes = 0;
  const hEmpty = makeIntegratedAlertHarness({
    center: { lat: EDMONDS.lat, lng: EDMONDS.lon },
    salishHome: { id: "edmonds", name: EDMONDS.name, lat: EDMONDS.lat, lon: EDMONDS.lon, inland: false, marine: true },
    overviewTarget: { id: "wa-west-puget-edmonds-pier", name: EDMONDS.name, lat: EDMONDS.lat, lon: EDMONDS.lon, region: "west", is_marine: true },
    fetchImpl: makeStandardFetch({
      pointsByKey: {
        [edKey]: {
          properties: { gridId: "SEW", cwa: "SEW", gridX: 124, gridY: 72, forecastGridData: "https://api.weather.gov/gridpoints/SEW/124,72" }
        }
      },
      zonesByKey: {
        "/zones?type=marine": () => {
          emptyZoneProbes++;
          return makeOkResp({ features: [] });
        }
      },
      alertsByKey: { [edKey]: { features: [] } }
    })
  });
  await flush(12);

  assert.ok(emptyZoneProbes >= 1, "marine zone HTTP-200 empty probes ran");
  const dEmpty = hEmpty.win.SalishWeather.day();
  const pEmpty = hEmpty.getWxPanel();
  assert.equal(dEmpty.alertsScope, "marine_unverified", "known saltwater with empty HTTP-200 marine probes must stay marine_unverified");
  assert.equal(dEmpty.alertsFailed, true, "marine_unverified must mark alertsFailed=true");
  assert.equal(dEmpty.alertsCurrent, true, "fresh point check with empty saltwater probes keeps alertsCurrent=true (coverage unverified, NOT stale)");
  assert.equal(dEmpty.alertsMarineVerifyUrl, "https://www.weather.gov/marine");
  assert.match(hEmpty.wxStrip.textContent, /Marine coverage unverified/i);
  assert.match(hEmpty.wxStrip.innerHTML, /<span class="wx-warn-short">[^<]*Marine unverified[^<]*<\/span>/i,
    "mobile short label must render 'Marine unverified' inside .wx-warn-short");
  assert.match(hEmpty.wxStrip.getAttribute("aria-label") || "", /Marine coverage unverified/i);
  assert.doesNotMatch(hEmpty.wxStrip.textContent, /No NWS marine warnings|No active NWS alerts/i, "no false all-clear");
  assert.match(pEmpty.innerHTML, /Marine coverage unverified/i);
  assert.match(pEmpty.innerHTML, /https:\/\/www\.weather\.gov\/marine/);
  assert.equal(
    (hEmpty.alertNow.textContent.match(/marine coverage unverified/gi) || []).length,
    1,
    `fresh marine_unverified #alertNow must show 'Marine coverage unverified' exactly once; got: ${hEmpty.alertNow.textContent}`
  );
  assert.doesNotMatch(hEmpty.alertNow.textContent, /stale/i,
    `fresh marine_unverified #alertNow MUST NOT contain 'stale'; got: ${hEmpty.alertNow.textContent}`);
  assert.doesNotMatch(hEmpty.alertNow.textContent, /No NWS marine warnings|No active NWS alerts/i, "no false all-clear in #alertNow");
  assert.match(hEmpty.alertNow.innerHTML, /forecast\.weather\.gov\/MapClick\.php\?lat=47\.810/);
  assert.match(hEmpty.alertNow.innerHTML, /https:\/\/www\.weather\.gov\/marine/);

  // Card on Edmonds with empty HTTP-200 marine probes also shows marine coverage unverified + NWS marine link
  const { cardBody } = hEmpty.openFakeCard({ lat: EDMONDS.lat, lon: EDMONDS.lon, title: EDMONDS.name, isMarine: true });
  await flush(12);
  assert.match(cardBody.innerHTML, /Marine coverage unverified/i);
  assert.match(cardBody.innerHTML, /https:\/\/www\.weather\.gov\/marine/);

  // 7a-stale: Actual offline/stale marine_unverified STILL shows "NWS alerts stale (marine coverage unverified) — last checked ... PT" with ZERO duplicate label!
  hEmpty.setOnline(false);
  hEmpty.win.dispatchEvent(new hEmpty.win.Event("offline"));
  await flush(8);
  assert.match(hEmpty.alertNow.textContent, /NWS alerts stale \(marine coverage unverified\) — last checked .* PT/);
  assert.equal(
    (hEmpty.alertNow.textContent.match(/marine coverage unverified/gi) || []).length,
    1,
    `stale marine_unverified #alertNow must NOT duplicate 'marine coverage unverified'; got: ${hEmpty.alertNow.textContent}`
  );

  // 7b. WITH fresh active point-only warning (Flood Warning, __marine: false, live) -> retains Flood Warning AND communicates Marine coverage unverified (no 'stale'!)
  const hFlood = makeIntegratedAlertHarness({
    center: { lat: EDMONDS.lat, lng: EDMONDS.lon },
    salishHome: { id: "edmonds", name: EDMONDS.name, lat: EDMONDS.lat, lon: EDMONDS.lon, inland: false, marine: true },
    overviewTarget: { id: "wa-west-puget-edmonds-pier", name: EDMONDS.name, lat: EDMONDS.lat, lon: EDMONDS.lon, region: "west", is_marine: true },
    fetchImpl: makeStandardFetch({
      pointsByKey: {
        [edKey]: {
          properties: { gridId: "SEW", cwa: "SEW", gridX: 124, gridY: 72, forecastGridData: "https://api.weather.gov/gridpoints/SEW/124,72" }
        }
      },
      zonesByKey: { "/zones?type=marine": () => makeOkResp({ features: [] }) },
      alertsByKey: {
        [edKey]: {
          features: [{
            properties: { id: "ed-flood-live", event: "Flood Warning", status: "Actual", severity: "Severe", ends: hourIso(6) }
          }]
        }
      }
    })
  });
  await flush(12);

  const dFlood = hFlood.win.SalishWeather.day();
  const pFlood = hFlood.getWxPanel();
  assert.equal(dFlood.alertsScope, "marine_unverified", "known saltwater with empty HTTP-200 marine probes + point Flood Warning must stay marine_unverified");
  assert.equal(dFlood.alertsFailed, true);
  assert.equal(dFlood.alertsCurrent, true);
  assert.equal(dFlood.alertsMarineVerifyUrl, "https://www.weather.gov/marine");
  assert.match(hFlood.wxStrip.textContent, /Flood Warning/);
  assert.match(hFlood.wxStrip.textContent, /Marine coverage unverified|marine coverage unverified/i);
  assert.match(hFlood.wxStrip.innerHTML, /<span class="wx-warn-short">[^<]*Marine unverified[^<]*<\/span>/i,
    "active point alert under marine_unverified must include mobile short label 'Marine unverified'");
  assert.match(hFlood.wxStrip.getAttribute("aria-label") || "", /Flood Warning/);
  assert.match(hFlood.wxStrip.getAttribute("aria-label") || "", /Marine coverage unverified|marine coverage unverified/i);
  assert.match(pFlood.innerHTML, /Flood Warning/);
  assert.match(pFlood.innerHTML, /Marine coverage unverified/i);
  assert.match(pFlood.innerHTML, /https:\/\/www\.weather\.gov\/marine/);
  assert.match(hFlood.alertNow.textContent, /Flood Warning/);
  assert.equal(
    (hFlood.alertNow.textContent.match(/marine coverage unverified/gi) || []).length,
    1,
    `fresh Flood Warning + marine_unverified #alertNow must show 'Marine coverage unverified' exactly once; got: ${hFlood.alertNow.textContent}`
  );
  assert.doesNotMatch(hFlood.alertNow.textContent, /stale/i,
    `fresh Flood Warning + marine_unverified #alertNow MUST NOT contain 'stale'; got: ${hFlood.alertNow.textContent}`);
  assert.match(hFlood.alertNow.innerHTML, /forecast\.weather\.gov\/MapClick\.php\?lat=47\.810/);
  assert.match(hFlood.alertNow.innerHTML, /https:\/\/www\.weather\.gov\/marine/);
});

// ============================================================================
// 8. Atlas #167.2: Exact toFixed(4) point identity (< 0.02 deg rejection) AND
//    mid-animation camera protection under selectedOverviewTarget
// ============================================================================

test("8. app.js enforces exact toFixed(4) point identity (< 0.02 deg apart rejected) and keys alertPoint() to selectedOverviewTarget during mid-animation camera frames", async () => {
  // 8a. Two distinct points 0.005 deg apart (< 0.02 deg): Point A payload REJECTED when current target/center is Point B
  const pointA = { lat: 47.8100, lon: -122.3800 };
  const pointB = { lat: 47.8150, lon: -122.3800 }; // 0.005 deg north of A
  const h = makeIntegratedAlertHarness({
    center: { lat: pointB.lat, lng: pointB.lon },
    salishHome: { name: "Point B", lat: pointB.lat, lon: pointB.lon, inland: true, marine: false },
    fetchImpl: () => new Promise(() => {}) // keep network quiet; test app.js salish:weather listener directly
  });

  // Seed Point B clean state
  h.win.dispatchEvent(new h.win.CustomEvent("salish:weather", {
    detail: {
      place: "Point B",
      alerts: [],
      alertsFailed: false,
      alertsCurrent: true,
      alertsCheckedAt: NOW,
      alertsScope: "point",
      alertsZone: "",
      alertsOffice: "SEW",
      alertsLat: pointB.lat,
      alertsLon: pointB.lon,
      alertsVerifyUrl: "https://forecast.weather.gov/MapClick.php?lat=47.815&lon=-122.380",
      alertsVerifyLabel: "weather.gov",
      alertsMarineVerifyUrl: "",
      degraded: false,
      asOf: ""
    }
  }));
  assert.equal(h.alertRow.hidden, true, "Point B clear state starts clean");

  // Dispatch Point A Gale Warning (only 0.005 deg away!) -> MUST BE REJECTED by exact toFixed(4) identity check!
  h.win.dispatchEvent(new h.win.CustomEvent("salish:weather", {
    detail: {
      place: "Point A",
      alerts: [{ id: "near-gale", event: "Gale Warning", ends: hourIso(6), marine: true }],
      alertsFailed: false,
      alertsCurrent: true,
      alertsCheckedAt: NOW,
      alertsScope: "marine",
      alertsZone: "PZZ135",
      alertsOffice: "SEW",
      alertsLat: pointA.lat,
      alertsLon: pointA.lon,
      alertsVerifyUrl: "https://www.weather.gov/sew/",
      alertsVerifyLabel: "weather.gov/sew",
      alertsMarineVerifyUrl: "",
      degraded: false,
      asOf: ""
    }
  }));
  assert.doesNotMatch(h.alertNow.textContent, /Gale Warning/,
    "salish:weather for Point A (0.005 deg away) MUST be rejected when current center is Point B");

  // 8b. Mid-animation camera protection: selectedOverviewTarget is Moses Lake (47.1390,-119.3149)
  // while raw map.getCenter() is mid-animation at (47.5000,-121.0000)
  const hAnim = makeIntegratedAlertHarness({
    center: { lat: 47.5000, lng: -121.0000 }, // mid-animation camera center
    overviewActive: false,
    overviewTarget: { id: "wa-east-moses-cascade-shore", name: MOSES.name, lat: MOSES.lat, lon: MOSES.lon, region: "east", is_marine: false },
    salishHome: { name: MOSES.name, lat: MOSES.lat, lon: MOSES.lon, inland: true, marine: false },
    fetchImpl: () => new Promise(() => {})
  });

  // Mid-animation camera center payload (47.5000,-121.0000) MUST BE REJECTED!
  hAnim.win.dispatchEvent(new hAnim.win.CustomEvent("salish:weather", {
    detail: {
      place: "Mid-Animation",
      alerts: [{ id: "mid-gale", event: "Gale Warning", ends: hourIso(6), marine: true }],
      alertsFailed: false,
      alertsCurrent: true,
      alertsCheckedAt: NOW,
      alertsScope: "marine",
      alertsZone: "PZZ135",
      alertsOffice: "SEW",
      alertsLat: 47.5000,
      alertsLon: -121.0000,
      alertsVerifyUrl: "https://www.weather.gov/sew/",
      alertsVerifyLabel: "weather.gov/sew",
      alertsMarineVerifyUrl: "",
      degraded: false,
      asOf: ""
    }
  }));
  assert.doesNotMatch(hAnim.alertNow.textContent, /Gale Warning/,
    "mid-animation map.getCenter() payload MUST be rejected when selectedOverviewTarget is pinned to Moses Lake");

  // Exact selectedOverviewTarget Moses Lake payload (47.1390,-119.3149) MUST BE ACCEPTED!
  hAnim.win.dispatchEvent(new hAnim.win.CustomEvent("salish:weather", {
    detail: {
      place: MOSES.name,
      alerts: [{ id: "moses-flood", event: "Flood Warning", ends: hourIso(6), marine: false }],
      alertsFailed: false,
      alertsCurrent: true,
      alertsCheckedAt: NOW,
      alertsScope: "point",
      alertsZone: "",
      alertsOffice: "OTX",
      alertsLat: MOSES.lat,
      alertsLon: MOSES.lon,
      alertsVerifyUrl: "https://forecast.weather.gov/MapClick.php?lat=47.139&lon=-119.315",
      alertsVerifyLabel: "weather.gov",
      alertsMarineVerifyUrl: "",
      degraded: false,
      asOf: ""
    }
  }));
  assert.match(hAnim.alertNow.textContent, /Flood Warning/,
    "selectedOverviewTarget Moses Lake payload MUST be accepted even while map.getCenter() is mid-animation elsewhere");
});

// ============================================================================
// 9. Atlas #167.3: Same-scope failed pan clears old verifyUrl/coords AND
//    GPS / private waypoint never leaks raw coords into #alertNow verify link
// ============================================================================

test("9. Same-scope failed pan clears old MapClick verifyUrl/coords to generic weather.gov/, and private/GPS location never leaks raw coords into #alertNow verify link", async () => {
  // 9a. Start on failed/unknown check with Point A's MapClick verifyUrl, then pan to Point B -> old MapClick MUST be cleared!
  const h = makeIntegratedAlertHarness({
    center: { lat: MOSES.lat, lng: MOSES.lon },
    salishHome: { name: MOSES.name, lat: MOSES.lat, lon: MOSES.lon, inland: true, marine: false },
    fetchImpl: () => new Promise(() => {})
  });
  h.win._appExp.renderAlertsRow([], {
    failed: true,
    degraded: false,
    checkedAt: 0,
    asOf: "",
    scope: "unknown",
    lat: MOSES.lat,
    lon: MOSES.lon,
    verifyUrl: "https://forecast.weather.gov/MapClick.php?lat=47.139&lon=-119.315",
    verifyLabel: "weather.gov",
    marineVerifyUrl: ""
  });
  assert.match(h.alertNow.innerHTML, /MapClick\.php\?lat=47\.139/, "initial failed state on Point A carries Point A MapClick link");

  // Pan to Point B (same-scope failed pan!) -> invalidateMovedAlerts MUST clear old Point A MapClick URL & coords!
  h.setCenter(46.6000, -120.5000);
  h.setHome({ name: "Yakima", lat: 46.6000, lon: -120.5000, inland: true, marine: false });
  h.win._appExp.invalidateMovedAlerts();
  assert.doesNotMatch(h.alertNow.innerHTML, /47\.139|-119\.315|MapClick\.php|weather\.gov\/sew/i,
    `same-scope failed pan MUST clear old Point A MapClick URL/coords; got ${h.alertNow.innerHTML}`);
  assert.match(h.alertNow.innerHTML, /href="https:\/\/www\.weather\.gov\/"/,
    `same-scope failed pan MUST fall back to generic https://www.weather.gov/ until Point B resolves; got ${h.alertNow.innerHTML}`);

  // 9b. Private/GPS location (opts.lat: null, opts.lon: null) while map.getCenter() sits at raw coords (47.1234, -122.9876):
  //     #alertNow verify link MUST be generic https://www.weather.gov/ and NEVER leak raw GPS/waypoint coords!
  const hGps = makeIntegratedAlertHarness({
    center: { lat: 47.1234, lng: -122.9876 },
    gpsActive: true,
    fetchImpl: () => new Promise(() => {})
  });
  hGps.win._appExp.renderAlertsRow([], {
    failed: true,
    degraded: true,
    checkedAt: 0,
    asOf: "",
    scope: "unknown",
    lat: null,
    lon: null,
    verifyUrl: "",
    verifyLabel: "weather.gov",
    marineVerifyUrl: ""
  });
  assert.doesNotMatch(hGps.alertNow.innerHTML, /47\.123|-122\.988|MapClick\.php|weather\.gov\/sew/i,
    `private/GPS #alertNow MUST NEVER leak raw GPS/waypoint coords or weather.gov/sew; got ${hGps.alertNow.innerHTML}`);
  assert.match(hGps.alertNow.innerHTML, /href="https:\/\/www\.weather\.gov\/"/,
    `private/GPS #alertNow MUST use generic https://www.weather.gov/; got ${hGps.alertNow.innerHTML}`);
});

// ============================================================================
// 10. Atlas #184.1: weather.js onCard() real place-card hosts
//     ([data-wa-place-card] .rb-body + .ov-title, Recon .rb-body + .rb-htitle h3,
//      .wp-top privacy guard, duplicate .wxcard block, legacy .body preservation)
// ============================================================================

test("10. weather.js onCard() mounts .wxcard on [data-wa-place-card] .rb-body and Recon .rb-body with titles, blocks duplicates, respects .wp-top privacy, and preserves legacy .body", async () => {
  const moKey = `${MOSES.lat.toFixed(4)},${MOSES.lon.toFixed(4)}`;
  const edKey = `${EDMONDS.lat.toFixed(4)},${EDMONDS.lon.toFixed(4)}`;
  const h = makeIntegratedAlertHarness({
    center: { lat: MOSES.lat, lng: MOSES.lon },
    salishHome: { name: MOSES.name, lat: MOSES.lat, lon: MOSES.lon, inland: true, marine: false },
    overviewTarget: { id: "wa-east-moses-cascade-shore", name: MOSES.name, lat: MOSES.lat, lon: MOSES.lon, region: "east", is_marine: false },
    fetchImpl: makeStandardFetch({
      pointsByKey: {
        [moKey]: { properties: { gridId: "OTX", cwa: "OTX", gridX: 80, gridY: 70, forecastGridData: "https://api.weather.gov/gridpoints/OTX/80,70" } },
        [edKey]: { properties: { gridId: "SEW", cwa: "SEW", gridX: 124, gridY: 72, forecastGridData: "https://api.weather.gov/gridpoints/SEW/124,72" } }
      },
      zonesByKey: {
        [moKey]: { features: [] },
        [edKey]: { features: [{ properties: { id: "PZZ135", name: "Puget Sound and Hood Canal" } }] }
      },
      alertsByKey: {
        [moKey]: {
          features: [{
            properties: { id: "otx-card-flood", event: "Flood Warning", status: "Actual", severity: "Severe", ends: hourIso(6) }
          }]
        },
        PZZ135: { features: [] },
        [edKey]: { features: [] }
      }
    })
  });
  await flush(8);

  // 10a. Statewide place card: [data-wa-place-card] .rb-body with .ov-title and .ov-links
  const waCard = makeFakeElement("div", "card-wa");
  const waInner = makeFakeElement("div");
  waInner.className = "rb-card";
  waInner.setAttribute("data-wa-place-card", "wa-east-moses-cascade-shore");
  const waBody = makeFakeElement("div");
  waBody.className = "rb-body";
  const waTitle = makeFakeElement("h3");
  waTitle.className = "ov-title";
  waTitle.textContent = "Moses Lake Shore";
  const waLinks = makeFakeElement("div");
  waLinks.className = "ov-links";
  waBody.appendChild(waTitle);
  waBody.appendChild(waLinks);
  waInner.appendChild(waBody);
  waCard.appendChild(waInner);
  h.cardEl.hidden = false;
  h.cardEl.children.length = 0;
  h.cardEl.appendChild(waCard);

  h.win.dispatchEvent(new h.win.CustomEvent("salish:card", {
    detail: { el: waCard, lat: MOSES.lat, lon: MOSES.lon, isMarine: false }
  }));
  await flush(12);

  const waWxCards = waCard.querySelectorAll(".wxcard");
  assert.equal(waWxCards.length, 1, "statewide [data-wa-place-card] .rb-body must mount exactly one .wxcard");
  assert.ok(waBody.children.indexOf(waWxCards[0]) < waBody.children.indexOf(waLinks),
    ".wxcard should insert before .ov-links when .ov-links is a direct child of .rb-body");
  assert.match(waWxCards[0].innerHTML, /NWS forecast near Moses Lake Shore/, "statewide card uses .ov-title for NWS forecast heading");
  assert.match(waWxCards[0].innerHTML, /Flood Warning/, "statewide card renders live Flood Warning");
  assert.doesNotMatch(waWxCards[0].innerHTML, /Marine advisories stale|weather\.gov\/sew/i);

  // Offline/stale repaint on statewide card keeps Flood Warning + neutral NWS alerts stale (zero Marine advisories stale)
  h.setOnline(false);
  h.win.dispatchEvent(new h.win.Event("offline"));
  await flush(8);
  assert.match(waWxCards[0].innerHTML, /Flood Warning/);
  assert.match(waWxCards[0].innerHTML, /NWS alerts stale/i);
  assert.doesNotMatch(waWxCards[0].innerHTML, /Marine advisories stale|weather\.gov\/sew/i);

  // Second salish:card event on same card MUST NOT mount a duplicate .wxcard
  h.win.dispatchEvent(new h.win.CustomEvent("salish:card", {
    detail: { el: waCard, lat: MOSES.lat, lon: MOSES.lon, isMarine: false }
  }));
  await flush(6);
  assert.equal(waCard.querySelectorAll(".wxcard").length, 1, "duplicate .wxcard must be blocked on second salish:card");

  // 10b. Recon card: .rb-card with .rb-htitle h3 + .rb-body (Edmonds Pier)
  h.setOnline(true);
  const reconCard = makeFakeElement("div", "card-recon");
  const reconWrap = makeFakeElement("div");
  reconWrap.className = "rb-card";
  const reconHero = makeFakeElement("div");
  reconHero.className = "rb-head-hero";
  const reconHTitle = makeFakeElement("div");
  reconHTitle.className = "rb-htitle";
  const reconH3 = makeFakeElement("h3");
  reconH3.textContent = "Edmonds Pier";
  reconHTitle.appendChild(reconH3);
  reconHero.appendChild(reconHTitle);
  const reconBody = makeFakeElement("div");
  reconBody.className = "rb-body";
  reconWrap.appendChild(reconHero);
  reconWrap.appendChild(reconBody);
  reconCard.appendChild(reconWrap);
  h.cardEl.children.length = 0;
  h.cardEl.appendChild(reconCard);

  h.win.dispatchEvent(new h.win.CustomEvent("salish:card", {
    detail: { el: reconCard, lat: EDMONDS.lat, lon: EDMONDS.lon, isMarine: true }
  }));
  await flush(12);
  const reconWxCards = reconCard.querySelectorAll(".wxcard");
  assert.equal(reconWxCards.length, 1, "Recon .rb-body card must mount exactly one .wxcard");
  assert.match(reconWxCards[0].innerHTML, /NWS forecast near Edmonds Pier/, "Recon card uses .rb-htitle h3 for heading");

  // 10c. .wp-top privacy guard on .rb-body: ZERO .wxcard mounted when .wp-top is present
  const wpCard = makeFakeElement("div", "card-wp");
  const wpTop = makeFakeElement("div");
  wpTop.className = "wp-top";
  const wpBody = makeFakeElement("div");
  wpBody.className = "rb-body";
  wpCard.appendChild(wpTop);
  wpCard.appendChild(wpBody);
  h.cardEl.children.length = 0;
  h.cardEl.appendChild(wpCard);

  h.win.dispatchEvent(new h.win.CustomEvent("salish:card", {
    detail: { el: wpCard, lat: 47.12345, lon: -122.98765 }
  }));
  await flush(8);
  assert.equal(wpCard.querySelectorAll(".wxcard").length, 0, ".wp-top private card must NEVER mount .wxcard");

  // 10d. Legacy .body station card with .title h3 still mounts cleanly
  const { cardRoot: legacyRoot } = h.openFakeCard({ lat: MOSES.lat, lon: MOSES.lon, title: "Legacy Station", isMarine: false });
  await flush(10);
  const legacyWx = legacyRoot.querySelectorAll(".wxcard");
  assert.equal(legacyWx.length, 1, "legacy .body station card must still mount .wxcard");
  assert.match(legacyWx[0].innerHTML, /NWS forecast near Legacy Station/);
});

// ============================================================================
// 11. Atlas #184.2: app.js openCard() cardIsMarine exact toFixed(4) match
//     (0.005 deg away MUST NOT inherit selectedOverviewTarget.is_marine === true!)
// ============================================================================

test("11. app.js openCard() cardIsMarine requires exact toFixed(4) match with selectedOverviewTarget (0.005 deg away does NOT inherit is_marine)", () => {
  const startMarker = "    if (cardLngLat) {\n      var cardIsMarine;";
  const endMarker = "    } // weather.js";
  const i = APP_SRC.indexOf(startMarker);
  const j = APP_SRC.indexOf(endMarker, i);
  assert.ok(i >= 0 && j > i, "locate cardIsMarine dispatch block in site/app.js openCard()");
  const blockSrc = APP_SRC.slice(i, j + endMarker.length);

  // Confirm no loose 0.02 deg tolerance remains in cardIsMarine
  assert.doesNotMatch(blockSrc, /<=\s*0\.02/, "cardIsMarine must use exact toFixed(4) match, NOT <= 0.02 deg tolerance");

  // Also pull pointKey helper if present in APP_SRC
  const pkIdx = APP_SRC.indexOf("  function pointKey(");
  const pkEnd = pkIdx >= 0 ? APP_SRC.indexOf("\n  }", pkIdx) + 4 : -1;
  const pkSrc = pkIdx >= 0 && pkEnd > pkIdx ? APP_SRC.slice(pkIdx, pkEnd) : "";

  function runCardIsMarine(cardLngLat, selectedOverviewTarget, extra = {}) {
    let dispatched = null;
    const ctx = {
      cardLngLat,
      selectedOverviewTarget,
      opts: extra.opts || {},
      activeCardRef: extra.activeCardRef || null,
      placeArea: extra.placeArea || null,
      card: { id: "card" },
      Number,
      Math,
      CustomEvent: class { constructor(t, o) { this.type = t; this.detail = o && o.detail; } },
      window: {
        dispatchEvent(e) { if (e.type === "salish:card") dispatched = e.detail; }
      }
    };
    vm.createContext(ctx);
    vm.runInContext(pkSrc + "\n" + blockSrc, ctx, { filename: "site/app.js#cardIsMarine" });
    return dispatched;
  }

  const target = { lat: 47.8100, lon: -122.3800, is_marine: true };

  // 0.005 deg away (< 0.02 deg!) -> MUST NOT inherit selectedOverviewTarget.is_marine === true!
  const nearbyDetail = runCardIsMarine({ lat: 47.8150, lng: -122.3800 }, target);
  assert.ok(nearbyDetail, "salish:card event dispatched for nearby point");
  assert.equal(nearbyDetail.isMarine, undefined,
    "card 0.005 deg away from selectedOverviewTarget MUST NOT inherit is_marine: true");

  // Exact toFixed(4) match (47.8100, -122.3800) -> DOES inherit isMarine: true!
  const exactDetail = runCardIsMarine({ lat: 47.8100, lng: -122.3800 }, target);
  assert.ok(exactDetail, "salish:card event dispatched for exact point");
  assert.equal(exactDetail.isMarine, true,
    "card at exact selectedOverviewTarget toFixed(4) coordinates MUST inherit isMarine: true");
});

// ============================================================================
// 12. Atlas #193: Recon hidden-.wxcard-sentinel fixture + dedicated [data-rb-alerts]
//     (Chehalis River freshwater + Edmonds Pier saltwater empty marine probes,
//      zero extra network requests, sentinel stays hidden, offline stale preservation)
// ============================================================================

test("12. Recon hidden-.wxcard sentinel stays hidden while visible [data-rb-alerts] renders live/offline alerts with zero extra network requests (Chehalis freshwater & Edmonds marine_unverified)", async () => {
  const CHEHALIS = { lat: 46.95815, lon: -123.83461, name: "Chehalis River" };
  const chKey = `${CHEHALIS.lat.toFixed(4)},${CHEHALIS.lon.toFixed(4)}`;
  const edKey = `${EDMONDS.lat.toFixed(4)},${EDMONDS.lon.toFixed(4)}`;

  // 12a. Chehalis River Recon card (western WA freshwater, lon < -121, zone: null, complete: true)
  const h = makeIntegratedAlertHarness({
    center: { lat: CHEHALIS.lat, lng: CHEHALIS.lon },
    overviewActive: true, // keep strip quiet so fetchUrls counts ONLY card + SalishWeather.hours() traffic!
    salishHome: { name: CHEHALIS.name, lat: CHEHALIS.lat, lon: CHEHALIS.lon, inland: true, marine: false },
    fetchImpl: makeStandardFetch({
      pointsByKey: {
        [chKey]: { properties: { gridId: "SEW", cwa: "SEW", gridX: 90, gridY: 50, forecastGridData: "https://api.weather.gov/gridpoints/SEW/90,50" } }
      },
      zonesByKey: { [chKey]: { features: [] } },
      alertsByKey: {
        [chKey]: {
          features: [{
            properties: { id: "ch-flood-1", event: "Flood Warning", status: "Actual", severity: "Severe", ends: hourIso(6) }
          }]
        }
      }
    })
  });
  await flush(6);
  h.fetchUrls.length = 0;

  // Build realistic Recon brief DOM matching site/recon.js:718-728
  const reconCard = makeFakeElement("div", "card-chehalis-recon");
  const rbCard = makeFakeElement("div");
  rbCard.className = "rb-card";
  rbCard.setAttribute("data-recon-brief", "water");
  const rbBody = makeFakeElement("div");
  rbBody.className = "rb-body";
  const slotNow = makeFakeElement("section");
  slotNow.setAttribute("data-slot", "now");
  const wxSentinel = makeFakeElement("div");
  wxSentinel.className = "wxcard";
  wxSentinel.hidden = true;
  rbBody.appendChild(slotNow);
  rbBody.appendChild(wxSentinel);
  rbCard.appendChild(rbBody);
  reconCard.appendChild(rbCard);
  h.cardEl.hidden = false;
  h.cardEl.children.length = 0;
  h.cardEl.appendChild(reconCard);

  // Dispatch salish:card AND call SalishWeather.hours() mirroring recon.js:hydrateLive
  h.win.dispatchEvent(new h.win.CustomEvent("salish:card", {
    detail: { el: reconCard, lat: CHEHALIS.lat, lon: CHEHALIS.lon, isMarine: false }
  }));
  const hoursPromise = h.win.SalishWeather.hours(CHEHALIS.lat, CHEHALIS.lon);
  await hoursPromise;
  await flush(12);

  // Sentinel MUST stay hidden and NO second .wxcard may be mounted!
  assert.equal(wxSentinel.hidden, true, "deliberate Recon .wxcard sentinel MUST stay hidden === true");
  assert.equal(reconCard.querySelectorAll(".wxcard").length, 1, "must NOT append a second .wxcard on Recon card");

  // Zero extra network requests beyond a single /points, /gridpoints, /alerts/active pass (shared getJSON cache!)
  const ptHits = h.fetchUrls.filter((u) => u.includes(`/points/${chKey}`)).length;
  const gridHits = h.fetchUrls.filter((u) => u.includes("/gridpoints/SEW/90,50")).length;
  const alertHits = h.fetchUrls.filter((u) => u.includes(`/alerts/active?point=${chKey}`)).length;
  assert.equal(ptHits, 1, `expected 1 shared /points request (got ${ptHits}): ${JSON.stringify(h.fetchUrls)}`);
  assert.equal(gridHits, 1, `expected 1 shared /gridpoints request (got ${gridHits}): ${JSON.stringify(h.fetchUrls)}`);
  assert.equal(alertHits, 1, `expected 1 shared /alerts/active request (got ${alertHits}): ${JSON.stringify(h.fetchUrls)}`);

  // Visible dedicated [data-rb-alerts] mounts inside .rb-body BEFORE [data-slot="now"]
  const rbAlertsList = reconCard.querySelectorAll("[data-rb-alerts]");
  assert.equal(rbAlertsList.length, 1, "exactly one [data-rb-alerts] host must mount inside Recon .rb-body");
  const rbAlerts = rbAlertsList[0];
  assert.equal(rbAlerts.hidden, false, "[data-rb-alerts] must be visible");
  assert.ok(rbBody.children.indexOf(rbAlerts) >= 0 && rbBody.children.indexOf(rbAlerts) < rbBody.children.indexOf(slotNow),
    "[data-rb-alerts] must mount inside .rb-body before [data-slot=\"now\"] (leaving 7 slots untouched)");
  assert.match(rbAlerts.innerHTML, /Flood Warning/, "Chehalis Recon [data-rb-alerts] shows live Flood Warning");
  assert.doesNotMatch(rbAlerts.innerHTML, /Marine advisories stale|weather\.gov\/sew/i);

  // Going genuinely offline: [data-rb-alerts] retains Flood Warning + neutral NWS alerts stale + MapClick URL (ZERO false all-clear!)
  h.setOnline(false);
  h.win.dispatchEvent(new h.win.Event("offline"));
  await flush(10);
  assert.match(rbAlerts.innerHTML, /Flood Warning/, "offline Chehalis Recon [data-rb-alerts] must retain Flood Warning");
  assert.match(rbAlerts.innerHTML, /NWS alerts stale — last checked .* PT \(verify NWS\)/,
    `offline Chehalis Recon [data-rb-alerts] must show neutral NWS alerts stale; got ${rbAlerts.innerHTML}`);
  assert.match(rbAlerts.innerHTML, /forecast\.weather\.gov\/MapClick\.php\?lat=46\.958/);
  assert.doesNotMatch(rbAlerts.innerHTML, /No active NWS alerts here|Marine advisories stale|weather\.gov\/sew/i,
    "offline Chehalis Recon [data-rb-alerts] must NEVER show false all-clear, Marine advisories stale, or weather.gov/sew");

  // Second salish:card MUST NOT mount a duplicate [data-rb-alerts]
  h.win.dispatchEvent(new h.win.CustomEvent("salish:card", {
    detail: { el: reconCard, lat: CHEHALIS.lat, lon: CHEHALIS.lon, isMarine: false }
  }));
  await flush(8);
  assert.equal(reconCard.querySelectorAll("[data-rb-alerts]").length, 1, "second salish:card must NOT duplicate [data-rb-alerts]");

  // 12b. Edmonds Pier Recon card (known saltwater, isMarine: true) with 5 HTTP-200 empty /zones?type=marine probes
  const hEd = makeIntegratedAlertHarness({
    center: { lat: EDMONDS.lat, lng: EDMONDS.lon },
    overviewActive: true,
    salishHome: { id: "edmonds", name: EDMONDS.name, lat: EDMONDS.lat, lon: EDMONDS.lon, inland: false, marine: true },
    fetchImpl: makeStandardFetch({
      pointsByKey: {
        [edKey]: { properties: { gridId: "SEW", cwa: "SEW", gridX: 124, gridY: 72, forecastGridData: "https://api.weather.gov/gridpoints/SEW/124,72" } }
      },
      zonesByKey: { "/zones?type=marine": () => makeOkResp({ features: [] }) },
      alertsByKey: { [edKey]: { features: [] } }
    })
  });
  await flush(6);

  const edCard = makeFakeElement("div", "card-edmonds-recon");
  const edRb = makeFakeElement("div");
  edRb.className = "rb-card";
  edRb.setAttribute("data-recon-brief", "place");
  const edBody = makeFakeElement("div");
  edBody.className = "rb-body";
  const edNow = makeFakeElement("section");
  edNow.setAttribute("data-slot", "now");
  const edSentinel = makeFakeElement("div");
  edSentinel.className = "wxcard";
  edSentinel.hidden = true;
  edBody.appendChild(edNow);
  edBody.appendChild(edSentinel);
  edRb.appendChild(edBody);
  edCard.appendChild(edRb);
  hEd.cardEl.hidden = false;
  hEd.cardEl.children.length = 0;
  hEd.cardEl.appendChild(edCard);

  hEd.win.dispatchEvent(new hEd.win.CustomEvent("salish:card", {
    detail: { el: edCard, lat: EDMONDS.lat, lon: EDMONDS.lon, isMarine: true }
  }));
  await flush(12);

  assert.equal(edSentinel.hidden, true, "Edmonds Recon .wxcard sentinel MUST stay hidden === true");
  const edAlertsList = edCard.querySelectorAll("[data-rb-alerts]");
  assert.equal(edAlertsList.length, 1, "Edmonds Recon card must mount [data-rb-alerts]");
  assert.match(edAlertsList[0].innerHTML, /Marine coverage unverified/i);
  assert.match(edAlertsList[0].innerHTML, /https:\/\/www\.weather\.gov\/marine/);
  assert.doesNotMatch(edAlertsList[0].innerHTML, /No NWS marine warnings|No active NWS alerts/i,
    "Edmonds Recon marine_unverified must NEVER show false all-clear");
});
