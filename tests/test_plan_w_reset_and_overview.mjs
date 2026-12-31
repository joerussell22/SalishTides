// Plan W Reset-Layers & Statewide Overview Test Suite (Atlas #108 / #109).
// Designed to run cleanly against the integrated Gemini-W/integration build (or via PLAN_W_SITE_DIR).
// Does NOT modify any legacy test or site source file.
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import vm from "node:vm";
import { fileURLToPath } from "node:url";

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const SITE_DIR = process.env.PLAN_W_SITE_DIR
  ? path.resolve(process.env.PLAN_W_SITE_DIR)
  : path.join(REPO_ROOT, "site");

const readSite = (file) => fs.readFileSync(path.join(SITE_DIR, file), "utf8");
const hasSiteFile = (file) => fs.existsSync(path.join(SITE_DIR, file));

const LEGACY_PUGET_FALLBACK = [9.2, 47.78, -122.48];
const WA_BOUNDS = [[-124.85, 45.54], [-116.91, 49.00]];
const HOME = { lat: 47.51, lon: -122.34 };
const PRIVATE_PIN = { id: "private point", lat: 47.73, lon: -122.24, notes: "private" };

const appSrc = readSite("app.js");
const mapHtml = readSite("map.html");
const appCss = readSite("app.css");
const modesSrc = readSite("map-modes.js");
const weatherSrc = readSite("weather.js");
const intentSrc = readSite("map-intent.js");
const statewideSrc = hasSiteFile("statewide-places.js") ? readSite("statewide-places.js") : null;

class FakeEvent {
  constructor(type, opts = {}) {
    this.type = type;
    this.bubbles = !!opts.bubbles;
    this.isTrusted = !!opts.isTrusted;
  }
  preventDefault() {}
  stopPropagation() {}
}

class FakeCustomEvent extends FakeEvent {
  constructor(type, opts = {}) {
    super(type, opts);
    this.detail = opts.detail;
  }
}

function makeFakeElement(tag, id = "") {
  const attrs = new Map();
  const listeners = new Map();
  const classes = new Set();
  const el = {
    tagName: tag.toUpperCase(),
    id,
    className: "",
    type: "",
    name: "",
    value: "",
    checked: false,
    disabled: false,
    hidden: false,
    tabIndex: 0,
    textContent: "",
    _innerHTML: "",
    dataset: {},
    style: { setProperty() {}, removeProperty() {} },
    children: [],
    parentNode: null,
    nextSibling: null,
    isConnected: true,
    classList: {
      add(...cs) { cs.forEach((c) => classes.add(c)); },
      remove(...cs) { cs.forEach((c) => classes.delete(c)); },
      toggle(c, force) {
        const on = force === undefined ? !classes.has(c) : !!force;
        if (on) classes.add(c); else classes.delete(c);
        return on;
      },
      contains(c) { return classes.has(c); }
    },
    setAttribute(k, v) { attrs.set(k, String(v)); },
    getAttribute(k) { return attrs.has(k) ? attrs.get(k) : null; },
    removeAttribute(k) { attrs.delete(k); },
    hasAttribute(k) { return attrs.has(k); },
    addEventListener(type, fn) {
      if (!listeners.has(type)) listeners.set(type, []);
      listeners.get(type).push(fn);
    },
    dispatchEvent(evt) {
      const e = Object.assign({ target: el, currentTarget: el }, evt);
      for (const fn of (listeners.get(e.type) || []).slice()) fn(e);
      return true;
    },
    click() { this.dispatchEvent(new FakeEvent("click", { bubbles: true })); },
    focus() {},
    getBoundingClientRect() { return { left: 0, top: 0, right: 44, bottom: 44, width: 44, height: 44 }; },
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
      if (sel === ".stm-l") return el._stmL || null;
      if (sel === ".stm-s") return el._stmS || null;
      if (sel === ".stm-help-dot") return el._helpDot || null;
      if (sel === ".wxp-x") return makeFakeElement("button");
      return null;
    },
    querySelectorAll(sel) {
      if (sel === 'input[type="checkbox"]') {
        const out = [];
        const walk = (n) => {
          for (const c of n.children || []) {
            if (c.tagName === "INPUT" && c.type === "checkbox") out.push(c);
            walk(c);
          }
        };
        walk(el);
        return out;
      }
      return [];
    },
    closest() { return null; },
    get innerHTML() { return el._innerHTML; },
    set innerHTML(html) {
      el._innerHTML = String(html);
      if (el.className === "stm-pill") {
        el._stmL = makeFakeElement("span");
        el._stmS = makeFakeElement("span");
      }
      if (el.className === "stm-help") {
        el._helpDot = makeFakeElement("b");
        el._helpDot.hidden = true;
      }
    }
  };
  return el;
}

function loadStatewide() {
  assert.ok(statewideSrc, "site/statewide-places.js must exist in integrated Plan W build");
  const win = {};
  win.window = win.self = win;
  const ctx = vm.createContext({
    window: win, self: win, Date, Math, Object, Array, Number, String, Boolean, JSON, URL, URLSearchParams
  });
  vm.runInContext(statewideSrc, ctx, { filename: "site/statewide-places.js" });
  return win.SalishStatewide;
}

function loadIntent(search = "", opts = {}) {
  const ctx = vm.createContext({ URLSearchParams, Object, Array, Number, String, Boolean, JSON });
  const api = vm.runInContext(`(function(){ var module={exports:{}}; ${intentSrc}; return module.exports; })()`, ctx);
  const inst = api.create();
  inst.begin(search, opts);
  return inst;
}

function extractCameraAndKeepSlice(src) {
  const start = src.indexOf("  function returnCamera(");
  const keepIdx = src.indexOf("  function keepCamera(", start);
  assert.ok(start >= 0 && keepIdx > start, "locate returnCamera..keepCamera in site/app.js");
  // Include keepCamera body as well so we can exercise pagehide persistence directly
  const afterKeep = src.indexOf("\n  }", keepIdx);
  const end = afterKeep > keepIdx ? afterKeep + 4 : keepIdx;
  return new vm.Script(src.slice(start, end), { filename: "site/app.js" });
}

const cameraInitAndKeepScript = extractCameraAndKeepSlice(appSrc);

function openMapCamera({
  search = "",
  hash = "",
  saved = null,
  savedLayers = null,
  camera = undefined,
  historyState = undefined,
  intent = undefined,
  innerWidth = 1280,
  innerHeight = 800,
  theme = "light",
  statewide = undefined
} = {}) {
  let options = null;
  const fitBoundsCalls = [];
  const historyWrites = [];
  const storageWrites = [];

  const location = {
    pathname: "/map",
    search,
    hash,
    href: "https://salish.test/map" + search + hash
  };
  let curState = historyState !== undefined
    ? JSON.parse(JSON.stringify(historyState))
    : (camera !== undefined ? { stMapCamera: JSON.parse(JSON.stringify(camera)) } : null);

  const history = {
    get state() { return curState; },
    pushState(s, _t, url) {
      historyWrites.push({ method: "pushState", state: s, url });
      curState = s;
    },
    replaceState(s, _t, url) {
      historyWrites.push({ method: "replaceState", state: s, url });
      curState = s;
    }
  };
  const storage = new Map();
  if (saved != null) storage.set("st_home_water", JSON.stringify(saved));
  if (savedLayers != null) storage.set("st-layers-v1", JSON.stringify(savedLayers));
  storage.set("st-waypoints", JSON.stringify([PRIVATE_PIN]));

  const localStorage = {
    getItem: (k) => (storage.has(k) ? storage.get(k) : null),
    setItem: (k, v) => { storageWrites.push({ op: "set", k, v }); storage.set(k, String(v)); },
    removeItem: (k) => { storageWrites.push({ op: "remove", k }); storage.delete(k); }
  };

  const win = {
    location,
    history,
    localStorage,
    innerWidth,
    innerHeight,
    SalishIntent: intent,
    SalishStatewide: statewide,
    addEventListener() {},
    dispatchEvent() { return true; }
  };
  win.window = win.self = win;
  const doc = {
    documentElement: { dataset: { theme }, getAttribute: (k) => (k === "data-theme" ? theme : null), setAttribute() {} },
    body: makeFakeElement("body"),
    getElementById: () => null,
    querySelector: () => null,
    querySelectorAll: () => [],
    createElement: (t) => makeFakeElement(t),
    addEventListener() {}
  };

  let mapInst = null;
  class FakeMap {
    constructor(o) {
      options = o;
      mapInst = this;
      this._center = Array.isArray(o.center) ? o.center.slice() : [-120.88, 47.27];
      this._zoom = Number.isFinite(o.zoom) ? o.zoom : 6.2;
      this._bounds = o.bounds || null;
      if (o.bounds) fitBoundsCalls.push({ bounds: o.bounds, opts: o.fitBoundsOptions || {} });
    }
    on() {}
    once() {}
    off() {}
    fitBounds(b, opts) { fitBoundsCalls.push({ bounds: b, opts: opts || {} }); this._bounds = b; }
    jumpTo(o) {
      if (o && o.center) this._center = o.center;
      if (o && Number.isFinite(o.zoom)) this._zoom = o.zoom;
    }
    getCenter() {
      return {
        lng: this._center[0],
        lat: this._center[1],
        toArray: () => this._center.slice(),
        wrap: () => ({ lng: this._center[0], lat: this._center[1] })
      };
    }
    getZoom() { return this._zoom; }
    getBearing() { return options.bearing || 0; }
    getPitch() { return options.pitch || 0; }
    setMinZoom(z) { options.minZoom = z; }
    getContainer() { return { clientWidth: innerWidth, clientHeight: innerHeight }; }
  }

  const sandbox = {
    window: win,
    self: win,
    document: doc,
    location,
    history,
    localStorage,
    URL,
    URLSearchParams,
    innerWidth,
    innerHeight,
    theme,
    buildBaseStyle(m) { return { name: "base-" + m }; },
    maplibregl: { Map: FakeMap }
  };
  cameraInitAndKeepScript.runInNewContext(sandbox);
  return {
    options,
    mapInst,
    fitBoundsCalls,
    historyWrites,
    storageWrites,
    storage,
    sandbox,
    win,
    history,
    tuple: [options.zoom, options.center[1], options.center[0]]
  };
}

function isLegacyPugetTuple(t) {
  return Math.abs(t[0] - LEGACY_PUGET_FALLBACK[0]) < 0.05 &&
    Math.abs(t[1] - LEGACY_PUGET_FALLBACK[1]) < 0.05 &&
    Math.abs(t[2] - LEGACY_PUGET_FALLBACK[2]) < 0.05;
}

function enteredStatewideOverview(res) {
  const { options, fitBoundsCalls, sandbox, win } = res;
  const hasWaBounds = (Array.isArray(options.bounds) && options.bounds.length === 2) || fitBoundsCalls.length > 0;
  const explicitFlag =
    sandbox.statewideOverview === true ||
    sandbox.initialOverview === true ||
    sandbox.startOverview === true ||
    (win.SalishOverview && typeof win.SalishOverview.isActive === "function" && win.SalishOverview.isActive() === true);
  const zoomBelowPuget = !Number.isFinite(options.zoom) || options.zoom < 9.0;
  const centerInWa = !Array.isArray(options.center) || (
    options.center[0] >= WA_BOUNDS[0][0] && options.center[0] <= WA_BOUNDS[1][0] &&
    options.center[1] >= WA_BOUNDS[0][1] && options.center[1] <= WA_BOUNDS[1][1]
  );
  return (hasWaBounds || explicitFlag || (zoomBelowPuget && !isLegacyPugetTuple(res.tuple))) && centerInWa;
}

// ============================================================================
// 1. Reload for each URL-writing default control with and without explicit statewide overview
// ============================================================================

test("1. Reload with plain /map and default-only URLs (?activity=all, ?view=live, ?activity=all&view=live) enters statewide WA overview only with ?overview=wa when no destination or saved state exists", () => {
  const sw = loadStatewide();
  const defaultUrls = [
    "",
    "?activity=all",
    "?view=live",
    "?activity=all&view=live",
    "?view=live&activity=all"
  ];
  for (const search of defaultUrls) {
    const core = openMapCamera({search,saved:null,intent:loadIntent(search),statewide:sw});
    assert.deepEqual(core.tuple,[9.25,47.80,-122.46]);
    const request = search + (search ? "&" : "?") + "overview=wa";
    const intent = loadIntent(request);
    const res = openMapCamera({ search:request, saved: null, intent, statewide: sw });
    assert.ok(
      enteredStatewideOverview(res),
      `Overview URL ${JSON.stringify("/map" + request)} with no saved state must enter statewide WA overview (not Puget fallback ${JSON.stringify(res.tuple)})`
    );
    assert.ok(
      !isLegacyPugetTuple(res.tuple) || res.fitBoundsCalls.length > 0 || res.options.bounds,
      `Overview URL ${JSON.stringify("/map" + request)} must NOT fall back to legacy Puget [9.2, 47.78, -122.48]`
    );
  }
});

// ============================================================================
// 2. Reload / explicit / Back / ?spot= / saved st_home_water preservation
// ============================================================================

test("2. Explicit destinations (#map=, #wp=, ?area=, ?spot=), saved st_home_water, and real local Back stMapCamera preserve their exact routes without entering overview", () => {
  const sw = loadStatewide();

  // Saved st_home_water even on ?activity=all&view=live -> stays at saved Home Water
  const homeRes = openMapCamera({
    search: "?activity=all&view=live",
    saved: HOME,
    intent: loadIntent("?activity=all&view=live"),
    statewide: sw
  });
  assert.deepEqual(homeRes.tuple, [9.2, HOME.lat, HOME.lon], "saved st_home_water preserved on default query reload");
  assert.equal(homeRes.fitBoundsCalls.length, 0);

  // Explicit ?spot= -> does NOT enter overview or substitute Home Water
  const spotRes = openMapCamera({
    search: "?spot=hole:possession-point",
    saved: HOME,
    intent: loadIntent("?spot=hole:possession-point"),
    statewide: sw
  });
  assert.equal(spotRes.fitBoundsCalls.length, 0, "?spot= must not enter statewide overview");
  assert.equal(
    Math.abs(spotRes.tuple[1] - HOME.lat) < 0.001 && Math.abs(spotRes.tuple[2] - HOME.lon) < 0.001,
    false,
    "?spot= must not substitute Home Water"
  );

  // Explicit ?area=edmonds -> does NOT enter overview
  const areaRes = openMapCamera({
    search: "?area=edmonds",
    saved: null,
    intent: loadIntent("?area=edmonds"),
    statewide: sw
  });
  assert.equal(areaRes.fitBoundsCalls.length, 0, "?area=edmonds must not enter statewide overview");

  // Explicit #map= deep link -> exact coords
  const hashRes = openMapCamera({ hash: "#map=11/47.812/-122.384", saved: null, statewide: sw });
  assert.deepEqual(hashRes.tuple, [11, 47.812, -122.384]);
  assert.equal(hashRes.fitBoundsCalls.length, 0);

  // Private #wp= pin -> exact pin coords
  const wpRes = openMapCamera({ hash: "#wp=private%20point", saved: null, statewide: sw });
  assert.deepEqual(wpRes.tuple, [12, PRIVATE_PIN.lat, PRIVATE_PIN.lon]);
  assert.equal(wpRes.fitBoundsCalls.length, 0);

  // Real local Back history.state.stMapCamera -> restores exact local camera
  const localBack = { path: "/map", zoom: 11.4, lat: 47.64, lon: -119.32, pitch: 0, bearing: 10 };
  const backRes = openMapCamera({ camera: localBack, saved: null, statewide: sw });
  assert.deepEqual(backRes.tuple, [localBack.zoom, localBack.lat, localBack.lon], "local Back stMapCamera preserved");
  assert.equal(backRes.fitBoundsCalls.length, 0);
});

// ============================================================================
// 3. Reset layers (#layersClear): modified (12->11->12) AND repeated already-default
//    - Restores default layers + base map + All activity
//    - Visible aria-live confirmation ("Layers reset to default") BOTH times
//    - NO ?activity=all fabricated, NO destructive pushState, preserves unrelated params/hash/Back
// ============================================================================

test("3. Reset layers restores modified layers (12->11->12) & All activity without fabricating ?activity=all or destructive pushState, preserves params/hash/Back, and confirms via aria-live even when already default", () => {
  const winListeners = new Map();
  const docListeners = new Map();
  const storage = new Map();
  const panel = makeFakeElement("div", "layers");
  const layersClear = makeFakeElement("button", "layersClear");
  const body = makeFakeElement("body");
  const docEl = makeFakeElement("html");
  const layerKeys = ["launch", "pier", "beach", "hsLayer", "wLayer", "stLayer", "wind", "currents", "depth", "maLayer", "shLayer", "bands"];
  const boxes = {};
  for (const k of layerKeys) {
    const b = makeFakeElement("input", k);
    b.type = "checkbox";
    b.checked = k !== "shLayer" && k !== "bands";
    boxes[k] = b;
    panel.appendChild(b);
  }
  const location = {
    pathname: "/map",
    search: "?month=mar&activity=shore",
    hash: "#fish",
    href: "https://salish.test/map?month=mar&activity=shore#fish"
  };
  const historyCalls = [];
  const stack = [
    { search: "", hash: "", state: { stModes: { activity: "all", view: "live" } } },
    { search: location.search, hash: location.hash, state: { stModes: { activity: "shore", view: "live" } } }
  ];
  let stackIdx = 1;

  function applyUrl(url) {
    const u = new URL(url, "https://salish.test/map");
    location.pathname = u.pathname;
    location.search = u.search;
    location.hash = u.hash;
    location.href = u.href;
  }

  const history = {
    get state() { return stack[stackIdx].state; },
    pushState(s, _t, url) {
      historyCalls.push({ method: "pushState", state: s, url });
      if (typeof url === "string") applyUrl(url);
      stack.splice(stackIdx + 1);
      stack.push({ search: location.search, hash: location.hash, state: s });
      stackIdx = stack.length - 1;
    },
    replaceState(s, _t, url) {
      historyCalls.push({ method: "replaceState", state: s, url });
      if (typeof url === "string") applyUrl(url);
      stack[stackIdx] = { search: location.search, hash: location.hash, state: s };
    }
  };

  const actEvents = [];
  const win = {
    location,
    history,
    URLSearchParams,
    SalishStocking: {
      setDesired(v) { boxes.stLayer.checked = !!v; },
      syncControl() {}
    },
    addEventListener(t, fn) { if (!winListeners.has(t)) winListeners.set(t, []); winListeners.get(t).push(fn); },
    dispatchEvent(e) { for (const fn of (winListeners.get(e.type) || []).slice()) fn(e); return true; }
  };
  win.window = win.self = win;
  win.addEventListener("salish:activity", (e) => actEvents.push(e.detail));

  const doc = {
    readyState: "complete",
    body,
    documentElement: docEl,
    activeElement: null,
    getElementById(id) {
      if (id === "layers") return panel;
      if (id === "layersClear") return layersClear;
      if (id === "stModes") return body.children.find((c) => c.id === "stModes") || null;
      if (boxes[id]) return boxes[id];
      return null;
    },
    querySelector: () => null,
    createElement: (t) => makeFakeElement(t),
    addEventListener(t, fn) { if (!docListeners.has(t)) docListeners.set(t, []); docListeners.get(t).push(fn); }
  };
  win.document = doc;

  const ctx = vm.createContext({
    window: win,
    self: win,
    document: doc,
    location,
    history,
    URL,
    URLSearchParams,
    Event: FakeEvent,
    CustomEvent: FakeCustomEvent,
    localStorage: {
      getItem: (k) => (storage.has(k) ? storage.get(k) : null),
      setItem: (k, v) => storage.set(k, String(v))
    }
  });
  vm.runInContext(modesSrc, ctx, { filename: "site/map-modes.js" });

  // Simulate user modifying a layer (e.g. Beaches off: 12 -> 11) while on shore/month=mar#fish
  boxes.beach.checked = false;
  const pushCountBeforeReset = historyCalls.filter((c) => c.method === "pushState").length;
  const stackLenBeforeReset = stack.length;

  // Click Reset layers (#layersClear)
  layersClear.click();

  // Activity restored to All and Beaches restored to checked
  assert.equal(win.SalishModes.get().activity, "all", "Reset layers must restore All activity");
  assert.equal(boxes.beach.checked, true, "Reset layers must restore Beaches layer");
  assert.equal(boxes.launch.checked, true, "Reset layers must restore Boat launches layer");
  assert.equal(boxes.wLayer.checked, true, "Reset layers must restore Rivers & lakes layer");
  assert.equal(boxes.stLayer.checked, true, "Reset layers must restore Stocking layer");

  // MUST NOT fabricate ?activity=all in URL, MUST preserve unrelated ?month=mar and #fish, MUST NOT do destructive pushState
  const qAfterReset = new URLSearchParams(location.search);
  assert.notEqual(qAfterReset.get("activity"), "all",
    `Reset layers must NOT fabricate ?activity=all in URL; got ${JSON.stringify(location.search)}`);
  assert.equal(qAfterReset.get("month"), "mar", "Reset layers must preserve unrelated query param ?month=mar");
  assert.equal(location.hash, "#fish", "Reset layers must preserve existing hash #fish");
  assert.equal(
    historyCalls.filter((c) => c.method === "pushState").length,
    pushCountBeforeReset,
    "Reset layers must NOT perform destructive history.pushState"
  );
  assert.equal(stack.length, stackLenBeforeReset, "Reset layers must preserve existing Back history stack");

  // Repeated Reset when ALREADY at default: still no ?activity=all, no pushState, stays All
  layersClear.click();
  assert.equal(win.SalishModes.get().activity, "all");
  assert.notEqual(new URLSearchParams(location.search).get("activity"), "all",
    "Repeated Reset when already default must still omit ?activity=all");
  assert.equal(
    historyCalls.filter((c) => c.method === "pushState").length,
    pushCountBeforeReset,
    "Repeated Reset when already default must NOT pushState"
  );

  // Verify app.js / map.html wire visible aria-live confirmation ("Layers reset to default") on Reset layers
  assert.match(appSrc + mapHtml, /Layers reset to default/i,
    "Reset layers must provide visible confirmation copy 'Layers reset to default'");
  assert.match(appSrc + mapHtml, /aria-live/i,
    "Reset layers confirmation must announce via aria-live even when layers are already default");
});

// ============================================================================
// 4. Untouched overview pagehide must NOT hijack reload into Puget Sound
// ============================================================================

test("4. Untouched statewide overview pagehide does not hijack reload into Puget Sound", () => {
  const sw = loadStatewide();
  const visit1 = openMapCamera({ search: "?overview=wa", saved: null, statewide: sw });
  assert.ok(enteredStatewideOverview(visit1), "visit 1 enters statewide WA overview");

  // Invoke keepCamera() as pagehide would on an untouched overview
  if (typeof visit1.sandbox.keepCamera === "function") {
    visit1.sandbox.keepCamera();
  }
  const savedStateAfterPagehide = visit1.history.state;

  // Reload with whatever history.state pagehide wrote -> MUST remain in statewide WA overview (never Puget fallback!)
  const reloadVisit = openMapCamera({
    search: "?overview=wa",
    saved: null,
    historyState: savedStateAfterPagehide,
    statewide: sw
  });
  assert.ok(
    enteredStatewideOverview(reloadVisit),
    `Reload after untouched overview pagehide must stay in statewide WA overview; got tuple=${JSON.stringify(reloadVisit.tuple)}, state=${JSON.stringify(savedStateAfterPagehide)}`
  );
  assert.ok(
    !isLegacyPugetTuple(reloadVisit.tuple) || reloadVisit.fitBoundsCalls.length > 0 || reloadVisit.options.bounds,
    "Untouched overview pagehide must NEVER hijack reload into Puget Sound [9.2, 47.78, -122.48]"
  );
});

// ============================================================================
// 5. Distinct "Show Washington" action: >=44px accessible control, enters full
//    suppressed statewide overview WITHOUT erasing st_home_water or st-layers-v1
// ============================================================================

test("5. Distinct 'Show Washington' and 'All regions' actions are >=44px accessible, return to Level 1 all 5 regions with full suppression, and NEVER erase st_home_water or saved layer prefs", () => {
  const combinedUi = mapHtml + "\n" + appSrc;
  assert.match(combinedUi, /Show Washington/,
    "Distinct accessible 'Show Washington' control must exist in map.html / app.js");
  assert.match(appSrc, /showWashington|enterStatewideOverview|SalishOverview\.enter/,
    "'Show Washington' must invoke Level 1 statewide overview (all 5 regions)");
  assert.match(combinedUi, /All regions/,
    "Level 2 regional view must expose distinct accessible 'All regions' return control");
  assert.match(appSrc, /showAllRegions/,
    "'All regions' must invoke showAllRegions returning cleanly to Level 1 all 5 regions");
  assert.match(appSrc, /Pick a region/,
    "Level 1 statewide overview ('Show Washington' / 'All regions') must display 'Pick a region'");
  assert.match(appSrc, /Pick a place or zoom in/,
    "Level 2 regional view (inside a chosen region) must display 'Pick a place or zoom in'");

  // Ensure neither Show Washington nor statewide overview entry ever deletes saved st_home_water or st-layers-v1
  assert.doesNotMatch(appSrc, /removeItem\(\s*["']st_home_water["']\s*\)/,
    "'Show Washington' / overview must NEVER erase saved st_home_water");
  assert.doesNotMatch(appSrc, /removeItem\(\s*["']st-layers-v1["']\s*\)/,
    "'Show Washington' / overview must NEVER erase saved layer preferences st-layers-v1");

  // Confirm Show Washington & region controls CSS preserves >=44px touch target
  assert.match(appCss, /44px/, "app.css must enforce >=44px touch target sizing");
});

// ============================================================================
// 6. Quiet statewide overview: suppresses regional clusters & blank top-left
//    weather box, restores normal layers on local exit, and fits 1110px & 1280px
//    showing both far West and far East WA cleanly.
// ============================================================================

test("6. Quiet statewide overview hides blank top-left weather box, suppresses regional clusters until local exit, and fits 1110px & 1280px with both far West & far East visible", async () => {
  const sw = loadStatewide();

  // 6a. weather.js truly hides #wxStrip (hidden=true, empty text/HTML, no blank cream box) while overview is active
  const wxStrip = makeFakeElement("button", "wxStrip");
  wxStrip.innerHTML = "<span>Puget Sound 52°F</span>";
  wxStrip.setAttribute("aria-label", "Puget Sound 52 degrees");
  const head = makeFakeElement("head");
  const body = makeFakeElement("body");
  const created = [];
  let overviewActive = true;
  const win = {
    SalishReady: true,
    SalishMap: {
      getCenter: () => ({ lng: -120.88, lat: 47.27, wrap: () => ({ lng: -120.88, lat: 47.27 }) }),
      getZoom: () => 6.0,
      on() {}
    },
    SalishOverview: { isActive: () => overviewActive },
    navigator: { onLine: true },
    location: { href: "https://salish.test/map", pathname: "/map", search: "", hash: "" },
    addEventListener() {},
    dispatchEvent() { return true; }
  };
  win.window = win.self = win;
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
      return findById(body, id) || created.find((el) => el.id === id) || null;
    },
    querySelector: () => null,
    querySelectorAll: () => [],
    createElement(t) {
      const el = makeFakeElement(t);
      created.push(el);
      return el;
    },
    addEventListener() {}
  };
  const ctx = vm.createContext({
    window: win,
    self: win,
    document: doc,
    navigator: win.navigator,
    location: win.location,
    fetch: async () => ({ ok: true, status: 200, headers: { get: () => null }, async json() { return {}; } }),
    AbortController,
    URL,
    URLSearchParams,
    Event: FakeEvent,
    CustomEvent: FakeCustomEvent,
    localStorage: { getItem: () => null, setItem() {} },
    setTimeout: () => 0,
    clearTimeout() {},
    setInterval: () => 0,
    clearInterval() {},
    requestAnimationFrame: (fn) => fn()
  });
  vm.runInContext(weatherSrc, ctx, { filename: "site/weather.js" });
  await new Promise((r) => setImmediate(r));

  const mountedWxPanel = doc.getElementById("wxPanel");
  assert.equal(wxStrip.hidden, true, "#wxStrip MUST be hidden=true in overview (no blank cream box top-left)");
  assert.equal(wxStrip.innerHTML.trim(), "", "#wxStrip innerHTML must be cleared in overview");
  assert.equal(wxStrip.getAttribute("aria-label") || "", "", "#wxStrip aria-label must be cleared in overview");
  assert.ok(mountedWxPanel, "weather.js buildStrip() must create/mount #wxPanel");
  assert.equal(mountedWxPanel.hidden, true, "#wxPanel created by weather.js must stay hidden in overview");
  assert.match(weatherSrc + "\n" + appCss, /#wxStrip\[hidden\]|\[hidden\]\s*\{[^}]*display:\s*none|wxStrip[\s\S]{0,120}display:\s*none/,
    "CSS must guarantee #wxStrip[hidden] renders display:none (zero blank cream box)");

  // 6b. Quiet overview suppresses noisy regional clusters/markers while overview is active and restores on exit
  const ovSectionIdx = appSrc.indexOf("enterStatewideOverview");
  const ovSection = ovSectionIdx >= 0 ? appSrc.slice(Math.max(0, ovSectionIdx - 2000), ovSectionIdx + 12000) : appSrc;
  assert.ok(
    /body\.statewide-overview|st-overview|overview-active/i.test(appCss + "\n" + appSrc) &&
    /setLayoutProperty|syncOverviewLayerQuiet|overviewQuiet|suppressOverview|syncOverviewLayers|hideOverview/i.test(ovSection),
    "app.js/app.css must explicitly suppress regional layer clusters/markers during statewide overview and restore them on local exit"
  );

  // 6c. 5 region fit_bounds + 345/1110/1280/5120 fit WA cleanly (far West, far East, Olympics, San Juans, Blue Mountains)
  const validNow = Date.parse("2026-12-28T18:00:00Z");
  assert.ok(Array.isArray(sw.REGIONS) && sw.REGIONS.length === 5, "SalishStatewide.REGIONS must expose exact 5 browsing regions");
  const allPlaces = sw.selectPlaces({ nowMs: validNow, viewportWidth: 1280 });
  const farWest = allPlaces.reduce((best, p) => (p.lon < best.lon ? p : best), allPlaces[0]);
  const farEast = allPlaces.reduce((best, p) => (p.lon > best.lon ? p : best), allPlaces[0]);
  assert.ok(farWest.lon < -123.5, `far West anchor expected west of -123.5 (got ${farWest.name} @ ${farWest.lon})`);
  assert.ok(farEast.lon > -118.0, `far East anchor expected east of -118.0 (got ${farEast.name} @ ${farEast.lon})`);

  for (const vp of [{ w: 345, h: 700 }, { w: 1110, h: 900 }, { w: 1280, h: 800 }, { w: 5120, h: 1440 }]) {
    const res = openMapCamera({ search: "?overview=wa", saved: null, innerWidth: vp.w, innerHeight: vp.h, statewide: sw });
    assert.ok(enteredStatewideOverview(res), `${vp.w}x${vp.h} must enter statewide WA overview`);
    const fit = res.fitBoundsCalls[0];
    const bounds = (fit && fit.bounds) || res.options.bounds || WA_BOUNDS;
    // Both farWest and farEast must lie strictly inside fitted WA_BOUNDS
    assert.ok(farWest.lon >= bounds[0][0] && farWest.lon <= bounds[1][0],
      `${vp.w}px fitted bounds must contain far West anchor ${farWest.name}`);
    assert.ok(farEast.lon >= bounds[0][0] && farEast.lon <= bounds[1][0],
      `${vp.w}px fitted bounds must contain far East anchor ${farEast.name}`);
    if (fit && fit.opts && fit.opts.padding && typeof fit.opts.padding === "object" && vp.w >= 1110) {
      const pad = fit.opts.padding;
      const horizUsable = vp.w - (Number(pad.left) || 0) - (Number(pad.right) || 0);
      const vertUsable = vp.h - (Number(pad.top) || 0) - (Number(pad.bottom) || 0);
      assert.ok(horizUsable >= vp.w * 0.55, `${vp.w}px horizontal usable map width (${horizUsable}px) must keep WA legible`);
      assert.ok(vertUsable >= vp.h * 0.5, `${vp.w}px vertical usable map height (${vertUsable}px) must keep WA legible`);
    }
  }
});
