// ST29-RECON-01-BUILD-A Additive Offline Acceptance & Regression Tests
// Strictly offline Node/VM proof: ZERO browsers, ZERO live network.
// Sole additive file for candidate-a (branch st29-recon-01-a, base 4c1e9b07).
import test from "node:test";
import assert from "node:assert/strict";
import vm from "node:vm";
import { readFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(__dirname, "..");
const BASE_COMMIT = "497371333fef999c6c0cf1c39cd3f2bc7a37d40a";

const read = (rel) => readFileSync(resolve(ROOT, rel), "utf8");
const git = (args) => execFileSync("git", args, { cwd: ROOT, encoding: "utf8", maxBuffer: 20 * 1024 * 1024 });

const APP_SRC = read("site/app.js");
const RECON_SRC = read("site/recon.js");
const WEATHER_SRC = read("site/weather.js");
const WATERS_SRC = read("site/waters.js");
const PLACES_SRC = read("site/places.js");
const EMERGENCY_SRC = read("site/emergency.js");
const TIME_SRC = read("site/time.js");
const SLACK_SRC = read("site/slack.js");
const LAKE_CAMPING_SRC = read("site/lake-camping.js");
const LAKE_TRIPS_SRC = read("site/lake-trips.js");
const CSS_SRC = read("site/recon-reader.css");

const LAUNCH_DETAILS = JSON.parse(read("site/data/launch_details.json"));
const PLACES_GEO = JSON.parse(read("site/data/places.geojson"));
const WATERS_DATA = JSON.parse(read("site/data/waters.json"));
const HOTSPOTS_DATA = JSON.parse(read("site/data/hotspots.json"));

const FIXED_NOW_ISO = "2026-12-30T18:00:00Z"; // 10:00 AM PT, Wed Dec 30 2026
const FIXED_NOW_MS = Date.parse(FIXED_NOW_ISO);

// ---------------------------------------------------------------------------
// Minimal deterministic DOM + HTML-tree mock for offline Node/VM tests
// ---------------------------------------------------------------------------
const VOID_TAGS = new Set(["img", "input", "br", "hr", "meta", "link", "source", "area", "base", "col", "embed", "param", "track", "wbr"]);

function decodeEntities(s) {
  return String(s || "")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&amp;/g, "&");
}

function makeClassList(el) {
  const getSet = () => new Set((el.className || "").split(/\s+/).filter(Boolean));
  const writeSet = (set) => { el.className = Array.from(set).join(" "); };
  return {
    add(...names) { const s = getSet(); for (const n of names) if (n) s.add(n); writeSet(s); },
    remove(...names) { const s = getSet(); for (const n of names) s.delete(n); writeSet(s); },
    contains(name) { return getSet().has(name); },
    toggle(name, force) {
      const s = getSet();
      const on = force !== undefined ? !!force : !s.has(name);
      if (on) s.add(name); else s.delete(name);
      writeSet(s);
      return on;
    }
  };
}

function matchesSimpleSelector(el, sel) {
  const trimmed = sel.trim();
  if (!trimmed || !el || !el.tagName) return false;
  let rest = trimmed;
  const tagMatch = /^([a-zA-Z0-9_-]+)/.exec(rest);
  if (tagMatch) {
    if (el.tagName.toLowerCase() !== tagMatch[1].toLowerCase()) return false;
    rest = rest.slice(tagMatch[0].length);
  }
  while (rest.length) {
    if (rest.startsWith("#")) {
      const m = /^#([a-zA-Z0-9_-]+)/.exec(rest);
      if (!m || el.id !== m[1]) return false;
      rest = rest.slice(m[0].length);
    } else if (rest.startsWith(".")) {
      const m = /^\.([a-zA-Z0-9_-]+)/.exec(rest);
      if (!m || !el.classList.contains(m[1])) return false;
      rest = rest.slice(m[0].length);
    } else if (rest.startsWith("[")) {
      const m = /^\[([a-zA-Z0-9_:-]+)(?:=(?:"([^"]*)"|'([^']*)'|([^\]]*)))?\]/.exec(rest);
      if (!m) return false;
      const attr = m[1];
      const expected = m[2] ?? m[3] ?? m[4];
      if (expected === undefined) {
        if (!el.hasAttribute(attr) && !(attr === "hidden" && el.hidden)) return false;
      } else if (el.getAttribute(attr) !== expected) {
        return false;
      }
      rest = rest.slice(m[0].length);
    } else {
      return false;
    }
  }
  return true;
}

function matchesSelector(el, selector) {
  for (const branch of selector.split(",")) {
    const parts = branch.trim().split(/\s+/).filter(Boolean);
    if (!parts.length) continue;
    if (!matchesSimpleSelector(el, parts[parts.length - 1])) continue;
    let ok = true;
    let cur = el.parentNode;
    for (let i = parts.length - 2; i >= 0; i--) {
      if (parts[i] === ">") {
        i--;
        if (!cur || !matchesSimpleSelector(cur, parts[i])) { ok = false; break; }
        cur = cur.parentNode;
        continue;
      }
      let found = false;
      while (cur && cur.tagName) {
        if (matchesSimpleSelector(cur, parts[i])) { found = true; cur = cur.parentNode; break; }
        cur = cur.parentNode;
      }
      if (!found) { ok = false; break; }
    }
    if (ok) return true;
  }
  return false;
}

function parseHtmlInto(parent, html, doc) {
  parent.children = [];
  const stack = [parent];
  const tokenRe = /<!--[\s\S]*?-->|<\/([a-zA-Z][a-zA-Z0-9:-]*)\s*>|<([a-zA-Z][a-zA-Z0-9:-]*)((?:\s+[^\s=/>]+(?:\s*=\s*(?:"[^"]*"|'[^']*'|[^\s"'=<>`]+))?)*)\s*(\/?)>|([^<]+)/g;
  let m;
  while ((m = tokenRe.exec(html)) !== null) {
    if (m[0].startsWith("<!--")) continue;
    if (m[1]) {
      const closing = m[1].toUpperCase();
      for (let i = stack.length - 1; i > 0; i--) {
        if (stack[i].tagName === closing) { stack.length = i; break; }
      }
    } else if (m[2]) {
      const tag = m[2].toLowerCase();
      const child = makeMockEl(tag, doc);
      const attrStr = m[3] || "";
      const attrRe = /([^\s=/>]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g;
      let am;
      while ((am = attrRe.exec(attrStr)) !== null) {
        const k = am[1];
        const v = am[2] ?? am[3] ?? am[4] ?? "";
        child.setAttribute(k, decodeEntities(v));
      }
      stack[stack.length - 1].appendChild(child);
      if (!m[4] && !VOID_TAGS.has(tag)) stack.push(child);
    } else if (m[5]) {
      const text = decodeEntities(m[5]);
      const cur = stack[stack.length - 1];
      cur._ownText = (cur._ownText || "") + text;
    }
  }
}

function makeMockEl(tag, doc) {
  const attrs = new Map();
  const listeners = new Map();
  const el = {
    tagName: String(tag || "div").toUpperCase(),
    id: "",
    className: "",
    type: "",
    value: "",
    href: "",
    src: "",
    hidden: false,
    disabled: false,
    checked: false,
    tabIndex: 0,
    scrollTop: 0,
    clientWidth: 380,
    children: [],
    parentNode: null,
    style: {},
    _ownText: "",
    _innerHTML: "",
    dataset: {},
    get isConnected() {
      let cur = this;
      while (cur) {
        if (cur === doc.documentElement || cur === doc.body || cur === doc.head) return true;
        cur = cur.parentNode;
      }
      return false;
    },
    get textContent() {
      if (!this.children.length) return this._ownText || "";
      return (this._ownText || "") + this.children.map((c) => c.textContent).join("");
    },
    set textContent(v) {
      this.children = [];
      this._ownText = String(v == null ? "" : v);
      this._innerHTML = this._ownText;
    },
    get innerHTML() {
      if (this.children.length) {
        return (this._ownText || "") + this.children.map((c) => {
          const tag = c.tagName.toLowerCase();
          const parts = [];
          if (c.id) parts.push(`id="${c.id}"`);
          if (c.className) parts.push(`class="${c.className}"`);
          for (const [k, v] of c._attrs.entries()) {
            if (k === "id" || k === "class") continue;
            parts.push(`${k}="${v}"`);
          }
          const open = `<${tag}${parts.length ? " " + parts.join(" ") : ""}>`;
          if (VOID_TAGS.has(tag)) return open;
          return `${open}${c.innerHTML}</${tag}>`;
        }).join("");
      }
      return this._innerHTML || this._ownText || "";
    },
    set innerHTML(v) {
      const s = String(v == null ? "" : v);
      this._innerHTML = s;
      this._ownText = "";
      parseHtmlInto(this, s, doc);
    },
    _attrs: attrs,
    setAttribute(k, v) {
      const key = String(k);
      const val = String(v == null ? "" : v);
      attrs.set(key, val);
      if (key === "id") this.id = val;
      else if (key === "class") this.className = val;
      else if (key === "hidden") this.hidden = true;
      else if (key === "disabled") this.disabled = true;
      else if (key === "href") this.href = val;
      else if (key === "src") this.src = val;
      else if (key === "type") this.type = val;
      else if (key === "tabindex") this.tabIndex = Number(val);
      else if (key.startsWith("data-")) {
        const camel = key.slice(5).replace(/-([a-z])/g, (_, c) => c.toUpperCase());
        this.dataset[camel] = val;
      }
    },
    getAttribute(k) {
      const key = String(k);
      if (key === "class" && this.className) return this.className;
      if (key === "id" && this.id) return this.id;
      if (key === "hidden" && this.hidden) return "";
      if (key.startsWith("data-")) {
        const camel = key.slice(5).replace(/-([a-z])/g, (_, c) => c.toUpperCase());
        if (camel in this.dataset) return String(this.dataset[camel]);
      }
      return attrs.has(key) ? attrs.get(key) : null;
    },
    hasAttribute(k) {
      const key = String(k);
      if (key === "hidden") return this.hidden || attrs.has("hidden");
      if (key.startsWith("data-")) {
        const camel = key.slice(5).replace(/-([a-z])/g, (_, c) => c.toUpperCase());
        if (camel in this.dataset) return true;
      }
      return attrs.has(key);
    },
    removeAttribute(k) {
      const key = String(k);
      attrs.delete(key);
      if (key === "hidden") this.hidden = false;
      if (key === "disabled") this.disabled = false;
      if (key.startsWith("data-")) {
        const camel = key.slice(5).replace(/-([a-z])/g, (_, c) => c.toUpperCase());
        delete this.dataset[camel];
      }
    },
    appendChild(child) {
      if (!child) return child;
      if (child.parentNode && child.parentNode !== this) child.parentNode.removeChild(child);
      child.parentNode = this;
      this.children.push(child);
      return child;
    },
    insertBefore(child, ref) {
      if (!child) return child;
      if (child.parentNode && child.parentNode !== this) child.parentNode.removeChild(child);
      child.parentNode = this;
      const idx = ref ? this.children.indexOf(ref) : -1;
      if (idx >= 0) this.children.splice(idx, 0, child);
      else this.children.push(child);
      return child;
    },
    removeChild(child) {
      const idx = this.children.indexOf(child);
      if (idx >= 0) {
        this.children.splice(idx, 1);
        child.parentNode = null;
      }
      return child;
    },
    remove() {
      if (this.parentNode) this.parentNode.removeChild(this);
    },
    contains(other) {
      let cur = other;
      while (cur) {
        if (cur === this) return true;
        cur = cur.parentNode;
      }
      return false;
    },
    querySelector(sel) { return this.querySelectorAll(sel)[0] || null; },
    querySelectorAll(sel) {
      const out = [];
      const walk = (node) => {
        for (const c of node.children || []) {
          if (matchesSelector(c, sel)) out.push(c);
          walk(c);
        }
      };
      walk(this);
      return out;
    },
    closest(sel) {
      let cur = this;
      while (cur && cur.tagName) {
        if (matchesSelector(cur, sel)) return cur;
        cur = cur.parentNode;
      }
      return null;
    },
    addEventListener(type, fn, opts) {
      if (!listeners.has(type)) listeners.set(type, []);
      listeners.get(type).push({ fn, capture: typeof opts === "boolean" ? opts : !!(opts && opts.capture) });
    },
    removeEventListener(type, fn) {
      const arr = listeners.get(type);
      if (!arr) return;
      const idx = arr.findIndex((x) => x.fn === fn);
      if (idx >= 0) arr.splice(idx, 1);
    },
    dispatchEvent(ev) {
      const e = Object.assign({ bubbles: false, defaultPrevented: false, preventDefault() { this.defaultPrevented = true; }, stopPropagation() {}, stopImmediatePropagation() {} }, ev);
      if (!e.target) e.target = this;
      // Fire capture listeners on document first
      if (doc && doc._dispatchCapture) doc._dispatchCapture(e);
      for (const h of (listeners.get(e.type) || []).slice()) h.fn.call(this, e);
      if (e.bubbles && this.parentNode && this.parentNode.dispatchEvent) {
        this.parentNode.dispatchEvent(e);
      }
      return !e.defaultPrevented;
    },
    focus() { doc.activeElement = this; },
    click() { this.dispatchEvent({ type: "click", bubbles: true }); }
  };
  el.classList = makeClassList(el);
  return el;
}

function makeEnv({ search = "", innerWidth = 1440, nowMs = FIXED_NOW_MS, online = true, mapCenter = { lat: 47.80, lng: -122.46 } } = {}) {
  const docListeners = new Map();
  const winListeners = new Map();
  const store = new Map();

  const doc = {
    readyState: "complete",
    hidden: false,
    visibilityState: "visible",
    activeElement: null,
    documentElement: null,
    head: null,
    body: null,
    createElement(tag) {
      if (tag === "template") {
        const t = makeMockEl("template", this);
        t.content = { get firstElementChild() { return t.children[0] || null; } };
        return t;
      }
      return makeMockEl(tag, this);
    },
    getElementById(id) {
      const find = (node) => {
        if (!node) return null;
        if (node.id === id) return node;
        for (const c of node.children || []) {
          const hit = find(c);
          if (hit) return hit;
        }
        return null;
      };
      return find(this.documentElement);
    },
    querySelector(sel) { return this.documentElement.querySelector(sel); },
    querySelectorAll(sel) { return this.documentElement.querySelectorAll(sel); },
    addEventListener(type, fn, opts) {
      if (!docListeners.has(type)) docListeners.set(type, []);
      docListeners.get(type).push({ fn, capture: typeof opts === "boolean" ? opts : !!(opts && opts.capture) });
    },
    removeEventListener(type, fn) {
      const arr = docListeners.get(type);
      if (!arr) return;
      const idx = arr.findIndex((x) => x.fn === fn);
      if (idx >= 0) arr.splice(idx, 1);
    },
    _dispatchCapture(e) {
      for (const h of (docListeners.get(e.type) || []).slice()) {
        if (h.capture) h.fn.call(doc, e);
      }
    },
    dispatchEvent(ev) {
      let stopped = false;
      const e = Object.assign({
        defaultPrevented: false,
        preventDefault() { this.defaultPrevented = true; },
        stopPropagation() {},
        stopImmediatePropagation() { stopped = true; }
      }, ev);
      const list = (docListeners.get(e.type) || []).slice();
      const ordered = list.filter((h) => h.capture).concat(list.filter((h) => !h.capture));
      for (const h of ordered) {
        if (stopped) break;
        h.fn.call(doc, e);
      }
      return !e.defaultPrevented;
    }
  };
  doc.documentElement = makeMockEl("html", doc);
  doc.head = makeMockEl("head", doc);
  doc.body = makeMockEl("body", doc);
  doc.documentElement.appendChild(doc.head);
  doc.documentElement.appendChild(doc.body);

  const cardEl = doc.createElement("aside");
  cardEl.id = "card";
  cardEl.hidden = true;
  const cardScroll = doc.createElement("div");
  cardScroll.className = "card-scroll";
  cardEl.appendChild(cardScroll);
  doc.body.appendChild(cardEl);

  const mapListeners = {};
  const map = {
    _center: { lat: mapCenter.lat, lng: mapCenter.lng },
    _zoom: 10.5,
    getCenter() { return { lat: this._center.lat, lng: this._center.lng, wrap() { return this; } }; },
    getZoom() { return this._zoom; },
    on(k, fn) { (mapListeners[k] = mapListeners[k] || []).push(fn); },
    off(k, fn) { mapListeners[k] = (mapListeners[k] || []).filter((f) => f !== fn); },
    jumpTo(o) { if (o && o.center) this._center = { lng: o.center[0], lat: o.center[1] }; if (o && o.zoom != null) this._zoom = o.zoom; },
    easeTo(o) { if (o && o.center) this._center = Array.isArray(o.center) ? { lng: o.center[0], lat: o.center[1] } : o.center; },
    setPadding() {},
    getLayer() { return null; },
    getSource() { return null; }
  };

  let curOnline = online;
  const navigator = { get onLine() { return curOnline; }, set onLine(v) { curOnline = !!v; } };
  const location = {
    href: "https://salish.test/SalishTides/map" + search,
    origin: "https://salish.test",
    pathname: "/SalishTides/map",
    search,
    hash: ""
  };
  const localStorage = {
    getItem: (k) => (store.has(k) ? store.get(k) : null),
    setItem: (k, v) => store.set(k, String(v)),
    removeItem: (k) => store.delete(k)
  };
  const history = {
    state: {},
    replaceState(s) { this.state = s; },
    pushState(s) { this.state = s; }
  };

  const CustomEventCls = class CustomEvent {
    constructor(type, init) { this.type = type; this.detail = init ? init.detail : undefined; }
  };
  const EventCls = class Event {
    constructor(type) { this.type = type; }
  };

  const window = {
    document: doc,
    location,
    history,
    localStorage,
    navigator,
    innerWidth,
    innerHeight: 900,
    SalishMap: map,
    CustomEvent: CustomEventCls,
    Event: EventCls,
    addEventListener(type, fn) {
      if (!winListeners.has(type)) winListeners.set(type, []);
      winListeners.get(type).push(fn);
    },
    removeEventListener(type, fn) {
      const arr = winListeners.get(type);
      if (!arr) return;
      const idx = arr.indexOf(fn);
      if (idx >= 0) arr.splice(idx, 1);
    },
    dispatchEvent(ev) {
      for (const fn of (winListeners.get(ev.type) || []).slice()) fn.call(window, ev);
      return true;
    }
  };

  const FakeDate = class extends Date {
    constructor(...args) { super(...(args.length ? args : [nowMs])); }
    static now() { return nowMs; }
  };

  const rafQueue = [];
  const ctx = vm.createContext({
    window,
    self: window,
    globalThis: window,
    document: doc,
    navigator,
    location,
    history,
    localStorage,
    URL,
    URLSearchParams,
    Intl,
    Promise,
    AbortController,
    CustomEvent: CustomEventCls,
    Event: EventCls,
    Date: FakeDate,
    Math,
    Number,
    String,
    Object,
    Array,
    JSON,
    RegExp,
    Error,
    console,
    setTimeout: (fn) => { return { fn }; },
    clearTimeout: () => {},
    setInterval: () => 0,
    clearInterval: () => {},
    requestAnimationFrame: (fn) => { rafQueue.push(fn); return rafQueue.length; },
    cancelAnimationFrame: () => {},
    fetch: () => Promise.reject(new Error("offline test: unexpected live network fetch"))
  });

  return { ctx, window, document: doc, cardEl, cardScroll, map, navigator, flushRaf() { while (rafQueue.length) rafQueue.shift()(); } };
}

// Slice the real SalishReconA flag + controller block from site/app.js
function runAppReconABlock(ctx, extras = {}) {
  const start = APP_SRC.indexOf("// ST29-RECON-01-BUILD-A:");
  const end = APP_SRC.indexOf("var COMPASS = [");
  assert.ok(start > 0 && end > start, "locate real ST29-RECON-01-BUILD-A block in site/app.js");
  const extraVars = Object.keys(extras).map((k) => `var ${k} = __extras.${k};`).join("\n");
  ctx.__extras = extras;
  vm.runInContext(`(function(){ "use strict"; ${extraVars}\n${APP_SRC.slice(start, end)} })();`, ctx, { filename: "site/app.js#recon-a" });
}

// Slice the real Escape keydown handler from site/app.js
function runAppEscapeBlock(ctx, { closeCard, isCardOpenOrOpening }) {
  const idx = APP_SRC.indexOf('document.addEventListener("keydown", function (e) {\n    if (e.key !== "Escape") return;');
  const idxCrlf = APP_SRC.indexOf('document.addEventListener("keydown", function (e) {\r\n    if (e.key !== "Escape") return;');
  const start = idx >= 0 ? idx : idxCrlf;
  assert.ok(start > 0, "locate Escape keydown handler in site/app.js");
  const end = APP_SRC.indexOf("  });", start) + 5;
  ctx.__escHooks = { closeCard, isCardOpenOrOpening };
  const snippet = `(function(){
    var closeCard = __escHooks.closeCard;
    var isCardOpenOrOpening = __escHooks.isCardOpenOrOpening;
    var panel = null, sheet = null, hotToggle = null, btn = { focus(){} };
    function phone(){ return false; }
    function setLayersOpen(){}
    function setDeskHot(){}
    ${APP_SRC.slice(start, end)}
  })();`;
  vm.runInContext(snippet, ctx, { filename: "site/app.js#escape" });
}

// Extract the real Recon-A spot anchor derivation inside openCard() from site/app.js
function runAppOpenCardAnchorHook(ctx, { card, opts, activeCardRef, nextLakeTrip, cardLngLat, cardIsMarine }) {
  const marker = 'if (window.SalishReconA && typeof window.SalishReconA.isOn === "function" && window.SalishReconA.isOn()) {';
  const start = APP_SRC.indexOf(marker);
  assert.ok(start > 0, "locate openCard Recon-A notifySpot hook in site/app.js");
  const end = APP_SRC.indexOf("    // Restore the usable viewport too.", start);
  assert.ok(end > start, "locate end of openCard Recon-A notifySpot hook in site/app.js");
  ctx.__openHook = { card, opts, activeCardRef, nextLakeTrip, cardLngLat, cardIsMarine };
  const snippet = `(function(){
    var card = __openHook.card, opts = __openHook.opts, activeCardRef = __openHook.activeCardRef,
        nextLakeTrip = __openHook.nextLakeTrip, cardLngLat = __openHook.cardLngLat, cardIsMarine = __openHook.cardIsMarine;
    ${APP_SRC.slice(start, end)}
  })();`;
  vm.runInContext(snippet, ctx, { filename: "site/app.js#openCard-recon-a" });
}

function sampleSaltPredictions(nowMs = FIXED_NOW_MS) {
  const iso = (offsetMin) => new Date(nowMs + offsetMin * 60000).toISOString();
  return {
    generated_utc: iso(-15),
    tides: {
      "9447130": {
        station_id: "9447130",
        name: "Seattle (Puget Sound)",
        lat: 47.6026,
        lon: -122.3393,
        status: "ok",
        series_ft: [
          [iso(-60), 4.2],
          [iso(0), 6.4],
          [iso(60), 8.6],
          [iso(120), 10.1],
          [iso(180), 9.4]
        ],
        events: [
          { type: "low", time_utc: iso(-180), height_ft_mllw: 1.4 },
          { type: "high", time_utc: iso(120), height_ft_mllw: 10.2 },
          { type: "low", time_utc: iso(480), height_ft_mllw: 2.8 }
        ]
      }
    },
    currents: {
      "PUG1509": {
        station_id: "PUG1509",
        spot: "Point Jefferson (Admiralty Inlet)",
        lat: 47.747,
        lon: -122.463,
        status: "ok",
        series_kt: [
          [iso(-60), 0.9],
          [iso(0), 1.4],
          [iso(60), 0.4],
          [iso(90), 0.0],
          [iso(150), -1.1]
        ],
        events: [
          { type: "flood", time_utc: iso(-10), speed_kt: 1.5 },
          { type: "slack", time_utc: iso(90), label: "before ebb", speed_kt: 0.0 },
          { type: "ebb", time_utc: iso(210), speed_kt: 1.6 }
        ]
      }
    }
  };
}

function sampleNwsWeather(lat, lon, nowMs = FIXED_NOW_MS, opts = {}) {
  const hour0 = Math.floor(nowMs / 3600000) * 3600000;
  const iso = (h) => new Date(hour0 + h * 3600000).toISOString();
  return {
    lat,
    lon,
    props: { gridId: "SEW" },
    pointSavedAt: opts.savedAt || 0,
    gridSavedAt: opts.savedAt || 0,
    stale: !!opts.stale,
    zone: opts.isMarine === false ? "" : "PZZ135",
    zoneComplete: true,
    alerts: opts.alerts || [],
    alertsScope: opts.isMarine === false ? "point" : "marine",
    alertsLive: !opts.savedAt && !opts.stale,
    alertsCheckedAt: opts.checkedAt || (nowMs - 5 * 60000),
    grid: {
      updateTime: opts.updateTime || new Date(nowMs - 10 * 60000).toISOString(),
      windSpeed: {
        values: [
          { validTime: iso(-1) + "/PT2H", value: 18.52 }, // 10 kt
          { validTime: iso(1) + "/PT3H", value: 25.93 },  // 14 kt
          { validTime: iso(4) + "/PT3H", value: 14.82 }   // 8 kt
        ]
      },
      windGust: {
        values: [
          { validTime: iso(-1) + "/PT2H", value: 27.78 }, // 15 kt
          { validTime: iso(1) + "/PT3H", value: 33.34 }   // 18 kt
        ]
      },
      windDirection: {
        values: [
          { validTime: iso(-1) + "/PT6H", value: 180 } // S
        ]
      },
      probabilityOfPrecipitation: {
        values: [
          { validTime: iso(-1) + "/PT6H", value: 35 }
        ]
      },
      temperature: {
        values: [
          { validTime: iso(-1) + "/PT6H", value: 8 } // ~46 F
        ]
      }
    }
  };
}

function makeEmergencyFeed(notices = [], nowMs = FIXED_NOW_MS) {
  const iso = new Date(nowMs - 10 * 60000).toISOString();
  const normalized = notices.length ? notices.map((n, i) => ({
    guid: n.guid || `26-test-${i + 1}`,
    title: n.title || "Test WDFW emergency notice",
    link: n.link || `https://wdfw.wa.gov/fishing/regulations/emergency-rules/${n.guid || `26-test-${i + 1}`}`,
    hash: n.hash || ("b".repeat(64)),
    action: n.action || "close",
    effective_start: n.effective_start || "2026-12-01",
    effective_end: n.effective_end || "2027-01-31",
    scope: {
      location_source: "explicit_field",
      marine_area_codes: n.marine_area_codes || [],
      unit_ids: n.unit_ids || []
    },
    marine_area_codes: n.marine_area_codes || [],
    unit_ids: n.unit_ids || [],
    flags: n.flags || { species: ["coho"] }
  })) : [{
    guid: "26-baseline-unrelated",
    title: "Baseline notice in Marine Area 1",
    link: "https://wdfw.wa.gov/fishing/regulations/emergency-rules/26-baseline-unrelated",
    hash: "c".repeat(64),
    action: "open",
    effective_start: "2026-12-01",
    effective_end: "2027-01-31",
    scope: { location_source: "explicit_field", marine_area_codes: ["1"], unit_ids: ["ma:1"] },
    marine_area_codes: ["1"],
    unit_ids: ["ma:1"],
    flags: { species: ["crab"] }
  }];
  return {
    schema_version: 2,
    generated_utc: iso,
    fetched_ok_at: iso,
    feed_url: "https://wdfw.wa.gov/fishing/regulations/emergency-rules/rss",
    source_url: "https://wdfw.wa.gov/fishing/regulations/emergency-rules",
    snapshot_hash: "sha256:" + "a".repeat(64),
    status: "ok",
    coverage: "advisory_only",
    notices: normalized
  };
}

// ===========================================================================
// 1. Switch OFF vs base 4c1e9b07 (verbatim parity, scoped CSS, no CondA)
// ===========================================================================
test("1. Switch OFF vs base 4c1e9b07: verbatim recon.js parity across all kinds, 100% scoped CSS, SalishConditionsA undefined", () => {
  const baseReconSrc = git(["show", `${BASE_COMMIT}:site/recon.js`]);
  const baseCssSrc = git(["show", `${BASE_COMMIT}:site/recon-reader.css`]);

  // 1a. Verbatim OFF parity for site/recon.js across hole, launch, pier, beach, lake, river
  const envBase = makeEnv({ search: "" });
  const envCur = makeEnv({ search: "" });
  vm.runInContext(TIME_SRC, envBase.ctx);
  vm.runInContext(TIME_SRC, envCur.ctx);
  vm.runInContext(EMERGENCY_SRC, envBase.ctx);
  vm.runInContext(EMERGENCY_SRC, envCur.ctx);
  vm.runInContext(baseReconSrc, envBase.ctx, { filename: "base/recon.js" });
  vm.runInContext(RECON_SRC, envCur.ctx, { filename: "site/recon.js" });

  assert.equal(envCur.window.SalishRecon.isReconA(), false, "OFF: SalishRecon.isReconA() must be false");

  const jh = HOTSPOTS_DATA.spots.find((s) => s.spot_id === "jefferson-head");
  const lw = WATERS_DATA.waters.find((w) => w.id === "lake-washington");
  const sk = WATERS_DATA.waters.find((w) => w.id === "skagit-river");
  const twanohLaunch = LAUNCH_DETAILS.launches["twanoh-state-park-47.3775--122.9748"];

  const specs = [
    {
      kind: "hole",
      id: "hole:" + jh.spot_id,
      name: jh.name,
      lat: jh.lat,
      lon: jh.lon,
      marineArea: jh.marine_area,
      summary: jh.summary,
      floodPlan: { text: "Troll the north contour." },
      ebbPlan: { text: "Drop back to the south edge." },
      fish: { species: [{ label: "Coho", inSeason: true }], rigs: ["flasher-spoon"] },
      when: { banner: { title: "Check rules", text: "Verify WDFW MA 10 salmon rules." }, hazards: ["Heavy ferry traffic"] },
      sources: [{ title: "WDFW MA 10", url: "https://wdfw.wa.gov/fishing/regulations" }]
    },
    {
      kind: "launch",
      id: "launch:twanoh-state-park",
      name: twanohLaunch.name,
      lat: twanohLaunch.lat,
      lon: twanohLaunch.lon,
      marineArea: twanohLaunch.marine_area,
      answer: "Open · 2 lanes",
      recon: {
        facts: [{ k: "Lanes", v: "2" }, { k: "Caution", v: "Shallow at minus tides" }],
        photo: twanohLaunch.photo
      },
      when: { banner: { title: "Caution", text: "Shallow at minus tides" }, facilities: [{ k: "Parking", v: "Discover Pass" }] },
      sources: twanohLaunch.sources
    },
    {
      kind: "pier",
      id: "pier:Edmonds Pier",
      name: "Edmonds Pier",
      lat: 47.811149,
      lon: -122.388825,
      marineArea: "9",
      answer: "WDFW squid pier · parking · accessible",
      answerTone: "active",
      fish: { species: [{ label: "Coho", inSeason: false }] },
      sources: [{ title: "WDFW Edmonds Pier", url: "https://wdfw.wa.gov/places-to-go/fishing-piers/edmonds-pier" }]
    },
    {
      kind: "beach",
      id: "beach:Golden Gardens",
      name: "Golden Gardens",
      lat: 47.6915,
      lon: -122.4033,
      marineArea: "10",
      accessUnknown: true,
      beachChecks: '<div class="rb-slot rb-beach-checks"><p>Check WA DOH today.</p></div>',
      sources: [{ title: "WAC 220-305-080", url: "https://app.leg.wa.gov/WAC/default.aspx?cite=220-305-080" }]
    },
    {
      kind: "lake",
      id: "water:" + lw.id,
      name: lw.name,
      lat: lw.lat,
      lon: lw.lon,
      answer: "Year-round trout and perch.",
      sources: [{ title: "WDFW Lake Washington", url: lw.rules_url }]
    },
    {
      kind: "river",
      id: "water:" + sk.id,
      name: sk.name,
      lat: sk.lat,
      lon: sk.lon,
      answer: "Check WDFW emergency rules before fishing.",
      sources: [{ title: "WDFW Skagit River", url: sk.rules_url }]
    }
  ];

  for (const spec of specs) {
    const htmlBase = envBase.window.SalishRecon.render(spec);
    const htmlCur = envCur.window.SalishRecon.render(spec);
    assert.equal(htmlCur, htmlBase, `OFF verbatim parity mismatch for kind=${spec.kind} (${spec.name})`);
    assert.ok(!htmlCur.includes('data-recon-a="1"'), `OFF HTML must not contain data-recon-a for ${spec.kind}`);
    assert.ok(!htmlCur.includes("rb-a-cond-btn"), `OFF HTML must not contain Recon-A CTA for ${spec.kind}`);
  }

  // 1b. CSS OFF parity: base lines preserved verbatim + 100% of added selectors scoped under html[data-st-recon-a="1"]
  const norm = (s) => s.replace(/\r\n/g, "\n");
  assert.ok(norm(CSS_SRC).startsWith(norm(baseCssSrc)), "site/recon-reader.css must preserve base 4c1e9b07 lines verbatim");
  const addedCss = norm(CSS_SRC).slice(norm(baseCssSrc).length);
  assert.ok(addedCss.length > 1000, "site/recon-reader.css must contain Recon-A styles after base");
  assert.doesNotMatch(addedCss, /#B45309|rgba\(\s*180\s*,\s*83\s*,\s*9/i, "No retired #B45309 literals");

  // Strip comments and verify every top-level rule selector (including inside @media) starts with html[data-st-recon-a="1"]
  const splitTopSelectors = (header) => {
    const out = [];
    let cur = "", pDepth = 0, bDepth = 0;
    for (let i = 0; i < header.length; i++) {
      const c = header[i];
      if (c === "(") pDepth++;
      else if (c === ")") pDepth = Math.max(0, pDepth - 1);
      else if (c === "[") bDepth++;
      else if (c === "]") bDepth = Math.max(0, bDepth - 1);
      if (c === "," && pDepth === 0 && bDepth === 0) {
        out.push(cur.trim());
        cur = "";
      } else {
        cur += c;
      }
    }
    if (cur.trim()) out.push(cur.trim());
    return out;
  };
  const stripped = addedCss.replace(/\/\*[\s\S]*?\*\//g, "");
  const unscoped = [];
  let depth = 0, buf = "", inMedia = false;
  for (let i = 0; i < stripped.length; i++) {
    const ch = stripped[i];
    if (ch === "{") {
      const header = buf.trim();
      buf = "";
      if (/^@(?:media|supports|container)\b/i.test(header)) {
        inMedia = true;
        depth++;
      } else if (header && !header.startsWith("@")) {
        for (const s of splitTopSelectors(header)) {
          if (s && !s.startsWith('html[data-st-recon-a="1"]')) unscoped.push(s);
        }
        depth++;
      } else {
        depth++;
      }
    } else if (ch === "}") {
      buf = "";
      depth = Math.max(0, depth - 1);
      if (depth === 0) inMedia = false;
    } else {
      buf += ch;
    }
  }
  assert.equal(depth, 0, "Balanced CSS braces in added Recon-A CSS");
  assert.deepEqual(unscoped, [], `All added CSS selectors must be scoped under html[data-st-recon-a="1"]; found unscoped: ${unscoped.join(", ")}`);
  void inMedia;

  // 1c. Switch OFF in app.js & weather.js (also verify non-"a" values stay OFF)
  for (const qs of ["", "?recon_preview=b", "?recon_preview=1", "?water=salt"]) {
    const envOff = makeEnv({ search: qs });
    runAppReconABlock(envOff.ctx, { card: envOff.cardEl, activeCardRef: null, map: envOff.map, predData: null });
    vm.runInContext(WEATHER_SRC, envOff.ctx, { filename: "site/weather.js" });

    assert.equal(envOff.window.__ST_RECON_A, undefined, `OFF (${qs}): __ST_RECON_A must be undefined`);
    assert.equal(envOff.document.documentElement.getAttribute("data-st-recon-a"), null, `OFF (${qs}): html[data-st-recon-a] absent`);
    assert.equal(envOff.window.SalishReconA.isOn(), false, `OFF (${qs}): SalishReconA.isOn() false`);
    assert.equal(envOff.window.SalishConditionsA, undefined, `OFF (${qs}): SalishConditionsA must be undefined`);
    assert.equal(envOff.document.getElementById("stCondBar"), null, `OFF (${qs}): no #stCondBar in DOM`);
    assert.equal(envOff.document.getElementById("stCondPanel"), null, `OFF (${qs}): no #stCondPanel in DOM`);
    assert.equal(envOff.window.SalishReconA.openConditions({ id: "x" }), false, `OFF (${qs}): openConditions is no-op`);
    assert.equal(envOff.window.SalishReconA.useMapCenter(), null, `OFF (${qs}): useMapCenter is no-op`);
    assert.equal(envOff.window.SalishReconA.notifySpot({ id: "x" }), false, `OFF (${qs}): notifySpot is no-op`);
  }
});

// ===========================================================================
// 2. Switch ON via ?recon_preview=a + clean flag-OFF rollback
// ===========================================================================
test("2. Switch ON via ?recon_preview=a activates Recon-A + clean flag-OFF rollback restores OFF state", () => {
  const env = makeEnv({ search: "?recon_preview=a" });
  const preds = sampleSaltPredictions();
  runAppReconABlock(env.ctx, { card: env.cardEl, activeCardRef: null, map: env.map, predData: preds });
  vm.runInContext(TIME_SRC, env.ctx);
  vm.runInContext(SLACK_SRC, env.ctx);
  vm.runInContext(RECON_SRC, env.ctx);
  vm.runInContext(WEATHER_SRC, env.ctx);

  assert.equal(env.window.__ST_RECON_A, true);
  assert.equal(env.document.documentElement.getAttribute("data-st-recon-a"), "1");
  assert.equal(env.window.SalishReconA.isOn(), true);
  assert.equal(env.window.SalishRecon.isReconA(), true);
  assert.equal(env.window.SalishGetPreds(), preds, "SalishGetPreds exposes read-only predData");
  assert.ok(env.window.SalishConditionsA, "SalishConditionsA defined when ON");

  env.window.SalishConditionsA.mount();
  assert.ok(env.document.getElementById("stCondBar"), "#stCondBar mounted");
  assert.ok(env.document.getElementById("stCondPill"), "#stCondPill mounted");
  assert.ok(env.document.getElementById("stCondAnchor"), "#stCondAnchor mounted");
  assert.ok(env.document.getElementById("stCondCenterBtn"), "#stCondCenterBtn mounted");
  assert.ok(env.document.getElementById("stCondPanel"), "#stCondPanel mounted");
  assert.ok(env.document.getElementById("stCondBack"), "#stCondBack mounted");

  const pierSpec = { kind: "pier", id: "pier:Edmonds Pier", name: "Edmonds Pier", lat: 47.811149, lon: -122.388825, marineArea: "9" };
  const onHtml = env.window.SalishRecon.render(pierSpec);
  assert.ok(onHtml.includes('data-recon-a="1"'), "ON renders data-recon-a=1");
  assert.ok(onHtml.includes("View conditions"), "ON renders View conditions CTA");

  // Clean flag-OFF rollback
  env.window.SalishConditionsA.unmount();
  delete env.window.__ST_RECON_A;
  env.document.documentElement.removeAttribute("data-st-recon-a");

  assert.equal(env.window.SalishReconA.isOn(), false, "Rollback: SalishReconA.isOn() false");
  assert.equal(env.window.SalishRecon.isReconA(), false, "Rollback: SalishRecon.isReconA() false");
  assert.equal(env.window.SalishConditionsA, undefined, "Rollback: SalishConditionsA returns undefined");
  assert.equal(env.document.getElementById("stCondBar"), null, "Rollback: #stCondBar removed");
  assert.equal(env.document.getElementById("stCondPanel"), null, "Rollback: #stCondPanel removed");
  const rolledBackHtml = env.window.SalishRecon.render(pierSpec);
  assert.ok(!rolledBackHtml.includes('data-recon-a="1"'), "Rollback: recon.js returns to OFF layout");
});

// ===========================================================================
// 3. ON across BOTH hosts (#card and #waters .wl-sheet) and BOTH renderers
// ===========================================================================
test("3. ON across BOTH hosts (#card & #waters .wl-sheet) and BOTH renderers (renderHole12 & render): warnings strictly before media/Directions/data-rb-wp=", async () => {
  const env = makeEnv({ search: "?recon_preview=a" });
  runAppReconABlock(env.ctx, { card: env.cardEl, activeCardRef: null, map: env.map, predData: sampleSaltPredictions() });
  vm.runInContext(TIME_SRC, env.ctx);
  vm.runInContext(EMERGENCY_SRC, env.ctx);
  vm.runInContext(RECON_SRC, env.ctx);

  // Stub fetchOnce so waters.js loads local site/data/waters.json without live network
  env.window.fetchOnce = (url) => {
    if (String(url).includes("waters.json")) return Promise.resolve(WATERS_DATA);
    if (String(url).includes("rigs.json")) return Promise.resolve(JSON.parse(read("site/data/rigs.json")));
    return Promise.resolve(null);
  };
  env.window.SalishStocking = { isAvailable: () => false, ready: Promise.resolve(null) };
  vm.runInContext(WATERS_SRC, env.ctx);
  await env.window.SalishWaters.ready;

  const activeFeed = makeEmergencyFeed([{
    id: "26-999-test",
    title: "Emergency salmon rule in Marine Area 10",
    url: "https://wdfw.wa.gov/fishing/regulations/emergency-rules/26-999-test",
    action: "Closes salmon fishing.",
    effective_start: "2026-12-01",
    effective_end: "2027-01-31",
    marine_areas: ["10"],
    unit_ids: ["ma:10"],
    species: ["coho", "chinook"],
    status: "active"
  }]);

  // 3a. renderHole12 in #card (Jefferson Head hole)
  const jh = HOTSPOTS_DATA.spots.find((s) => s.spot_id === "jefferson-head");
  const twanohPhoto = LAUNCH_DETAILS.launches["twanoh-state-park-47.3775--122.9748"].photo;
  const holeHtml = env.window.SalishRecon.render({
    kind: "hole",
    id: "hole:" + jh.spot_id,
    name: jh.name,
    lat: jh.lat,
    lon: jh.lon,
    marineArea: "10",
    summary: jh.summary,
    photo: twanohPhoto,
    emergencyFeed: activeFeed,
    when: { banner: { title: "Active rule", text: "Check MA 10 salmon closure.", closed: true }, hazards: ["Ferry wake"] },
    fish: { species: [{ label: "Coho", inSeason: true }], rigs: ["flasher-spoon"] },
    sources: [{ title: "WDFW MA 10", url: "https://wdfw.wa.gov/fishing/regulations" }]
  });
  env.cardScroll.innerHTML = holeHtml;
  const holeCard = env.cardScroll.querySelector(".rb-card.rb-a");
  assert.ok(holeCard, "renderHole12: renders .rb-card.rb-a in #card");
  assert.equal(holeCard.getAttribute("data-recon-a"), "1");
  assert.equal(holeCard.getAttribute("data-recon-brief"), "hole");
  assert.equal(holeCard.querySelector(".rb-htitle h3").textContent.trim(), jh.name, "Pure h3 place name");
  assert.ok(holeCard.querySelector(".rb-head-hero .x"), "Preserves .rb-head-hero .x");
  assert.ok(holeCard.querySelector("[data-rb-emergency-host]"), "Preserves [data-rb-emergency-host]");
  assert.ok(holeCard.querySelector(".wxcard"), "Preserves hidden .wxcard");
  assert.ok(holeCard.querySelector('.rb-reading[data-rb-chapter][data-rb-base-chapter] > strong'), "Reading link outside <details>");
  assert.ok(holeCard.querySelector('[data-rb-open-conditions="1"][aria-controls="stCondPanel"]'), "View conditions CTA present");

  const idxHoleWarn = holeHtml.indexOf('data-rb-warnings="1"');
  const idxHoleEmerg = holeHtml.indexOf("data-rb-emergency-host");
  const idxHoleBanner = holeHtml.indexOf("rb-banner");
  const idxHoleMedia = holeHtml.indexOf("data-rb-media=");
  const idxHoleWp = holeHtml.indexOf("data-rb-wp=");
  assert.ok(idxHoleWarn > 0 && idxHoleEmerg > idxHoleWarn && idxHoleBanner > idxHoleWarn, "Hole warnings block holds emergency + banner");
  assert.ok(idxHoleBanner < idxHoleMedia, "renderHole12: warnings/banner strictly BEFORE photo/media");
  assert.ok(idxHoleMedia < idxHoleWp, "renderHole12: photo/media strictly BEFORE data-rb-wp=");

  // 3b. render() in #card (launch with verified photo + caution banner + Directions + waypoint)
  const twanoh = LAUNCH_DETAILS.launches["twanoh-state-park-47.3775--122.9748"];
  const launchHtml = env.window.SalishRecon.render({
    kind: "launch",
    id: "launch:twanoh-state-park",
    name: twanoh.name,
    lat: twanoh.lat,
    lon: twanoh.lon,
    marineArea: twanoh.marine_area,
    answer: "Caution · Check tides",
    recon: { facts: [{ k: "Lanes", v: "2" }], photo: twanoh.photo },
    when: { banner: { title: "Launch caution", text: "Shallow at low tide." }, facilities: [{ k: "Parking", v: "Discover Pass" }] },
    sources: twanoh.sources
  });
  const idxLWarn = launchHtml.indexOf('data-rb-warnings="1"');
  const idxLEmerg = launchHtml.indexOf("data-rb-emergency-host");
  const idxLBanner = launchHtml.indexOf("rb-banner");
  const idxLMedia = launchHtml.indexOf("data-rb-media=");
  const idxLDir = launchHtml.indexOf(">Directions");
  const idxLWp = launchHtml.indexOf("data-rb-wp=");
  assert.ok(idxLWarn > 0 && idxLEmerg > idxLWarn && idxLBanner > idxLWarn);
  assert.ok(idxLBanner < idxLMedia, "render(): warnings/banner strictly BEFORE photo/media");
  assert.ok(idxLMedia < idxLWp && idxLMedia < idxLDir, "render(): warnings & photo strictly BEFORE data-rb-wp= and Directions");

  // 3c. #waters .wl-sheet host via SalishWaters.open("lake-washington")
  env.window.SalishWaters.open("lake-washington");
  const watersPanel = env.document.getElementById("waters");
  assert.ok(watersPanel, "#waters panel created");
  const sheet = watersPanel.querySelector(".wl-sheet");
  assert.ok(sheet, ".wl-sheet exists inside #waters");
  assert.equal(sheet.getAttribute("data-recon-a"), "1", ".wl-sheet has data-recon-a=1 when ON");
  assert.equal(sheet.hidden, false, ".wl-sheet is visible");
  assert.ok(sheet.innerHTML.includes('class="rb-card rb-a"'), ".wl-sheet renders .rb-card.rb-a");
  assert.equal(sheet.querySelector(".rb-htitle h3").textContent.trim(), "Lake Washington", ".wl-sheet pure h3 name");
  assert.ok(sheet.querySelector(".rb-head-hero .x"), ".wl-sheet preserves close button");
  assert.ok(sheet.querySelector('[data-rb-open-conditions="1"]'), ".wl-sheet has View conditions CTA");

  const idxSWarn = sheet.innerHTML.indexOf('data-rb-warnings="1"');
  const idxSMedia = sheet.innerHTML.indexOf("data-rb-media=");
  const idxSWp = sheet.innerHTML.indexOf("data-rb-wp=");
  assert.ok(idxSWarn > 0 && idxSWarn < idxSMedia && idxSMedia < idxSWp, ".wl-sheet: warnings strictly before media & data-rb-wp=");

  const anchorAfterSheet = env.window.SalishReconA.getAnchor();
  assert.equal(anchorAfterSheet.id, "lake-washington");
  assert.equal(anchorAfterSheet.waterType, "lake", "openSheet notifies SalishReconA with freshwater lake waterType");

  // Close sheet removes data-recon-a
  env.window.SalishWaters.close();
  assert.equal(sheet.getAttribute("data-recon-a"), null, "closeSheet clears data-recon-a");
});

// ===========================================================================
// 4. Verified feature photo gate (accepted CC BY-SA vs rejected area/historical)
// ===========================================================================
test("4. Verified feature photo gate accepts verified CC BY-SA ramp photo and rejects 'not the ramp itself' & 'Historical photo, circa 1955–1961' to compact fallback", async () => {
  const env = makeEnv({ search: "?recon_preview=a" });
  runAppReconABlock(env.ctx, { card: env.cardEl, activeCardRef: null, map: env.map, predData: null });
  vm.runInContext(TIME_SRC, env.ctx);
  vm.runInContext(RECON_SRC, env.ctx);

  const isEligible = env.window.SalishRecon.isEligibleFeaturePhoto;
  assert.equal(typeof isEligible, "function", "SalishRecon.isEligibleFeaturePhoto exported");

  // Real fixtures from site/data/launch_details.json
  const allLaunches = Object.values(LAUNCH_DETAILS.launches);
  const twanoh = allLaunches.find((d) => d && /Twanoh State Park/i.test(d.name || ""));
  const steilacoom = allLaunches.find((d) => d && d.photo && /Steilacoom/i.test(d.name || "") && /not the ramp itself/i.test(d.photo.caption_note || ""));
  const unionLaunch = allLaunches.find((d) => d && d.photo && /Union Public Boat Launch/i.test(d.name || "") && /not the ramp itself/i.test(d.photo.caption_note || ""));
  const donArmeni = allLaunches.find((d) => d && d.photo && /Don Armeni/i.test(d.name || "") && /Historical photo, circa 1955/i.test(d.photo.caption_note || ""));
  assert.ok(twanoh && twanoh.photo, "Twanoh fixture exists");
  assert.ok(steilacoom && steilacoom.photo && /not the ramp itself/i.test(steilacoom.photo.caption_note), "Steilacoom 'not the ramp itself' fixture exists");
  assert.ok(donArmeni && donArmeni.photo && /Historical photo, circa 1955/i.test(donArmeni.photo.caption_note), "Don Armeni 'Historical photo, circa 1955–1961' fixture exists");

  // Verified CC BY-SA ramp photo accepted
  assert.equal(isEligible(twanoh.photo), true, "Verified CC BY-SA ramp photo accepted");
  assert.ok(/CC BY-SA/i.test(twanoh.photo.license), "Twanoh photo has CC BY-SA license");
  assert.ok(/^https:\/\/commons\.wikimedia\.org\/wiki\/File:/i.test(twanoh.photo.page_url), "Twanoh photo has Commons page_url");

  const htmlAccepted = env.window.SalishRecon.render({
    kind: "launch",
    id: "launch:twanoh-state-park",
    name: twanoh.name,
    lat: twanoh.lat,
    lon: twanoh.lon,
    marineArea: twanoh.marine_area,
    address: twanoh.address || "Twanoh State Park, WA",
    recon: { photo: twanoh.photo, facts: [{ k: "Lanes", v: "2" }] }
  });
  assert.ok(htmlAccepted.includes('<figure class="rb-a-media" data-rb-media="photo" data-media-state="loading">'), "Accepted photo renders 16:10 CLS=0 figure");
  assert.ok(htmlAccepted.includes(`href="${twanoh.photo.page_url}"`), "Clickable CC BY-SA page_url credit present");
  assert.ok(htmlAccepted.includes(twanoh.photo.author), "Author credit present");
  assert.ok(htmlAccepted.includes(twanoh.photo.license), "License credit present");
  assert.ok(htmlAccepted.includes("Reference photo — not current access, permission, tide, or conditions"), "Non-current disclaimer present");

  // Rejected: "not the ramp itself", "not the Eddie Vine ramp itself", "not the hand-carry launch itself", and distance > 50m in caption_note (#108 Defect #2)
  assert.equal(isEligible(steilacoom.photo), false, "'not the ramp itself' photo rejected");
  if (unionLaunch && unionLaunch.photo) {
    assert.equal(isEligible(unionLaunch.photo), false, "Union 'not the ramp itself' photo rejected");
  }
  for (const nameRe of [/Shilshole Bay Marina/i, /Seacrest Park/i, /Redondo City Beach/i, /Silverdale Waterfront Park/i, /Towhead Island/i]) {
    const entry = allLaunches.find((d) => d && d.photo && nameRe.test(d.name || ""));
    assert.ok(entry && entry.photo, `Real launch fixture exists for ${nameRe}`);
    assert.equal(isEligible(entry.photo), false, `Photo gate must reject ${entry.name}: ${entry.photo.caption_note}`);
  }
  const htmlNotRamp = env.window.SalishRecon.render({
    kind: "launch",
    id: "launch:steilacoom",
    name: steilacoom.name,
    lat: steilacoom.lat,
    lon: steilacoom.lon,
    marineArea: steilacoom.marine_area,
    recon: { photo: steilacoom.photo, facts: [{ k: "Lanes", v: "1" }] }
  });
  assert.ok(!htmlNotRamp.includes('data-rb-media="photo"'), "Rejected 'not the ramp itself' must not render photo figure");
  assert.ok(htmlNotRamp.includes('<div class="rb-a-locator" data-rb-media="locator" data-media-state="compact">'), "Falls back to compact locator");

  // Rejected: "Historical photo, circa 1955–1961" -> compact facts fallback
  assert.equal(isEligible(donArmeni.photo), false, "Historical photo circa 1955–1961 rejected");
  const htmlHist = env.window.SalishRecon.render({
    kind: "launch",
    id: "launch:don-armeni",
    name: donArmeni.name,
    lat: donArmeni.lat,
    lon: donArmeni.lon,
    marineArea: donArmeni.marine_area,
    recon: { photo: donArmeni.photo, facts: [{ k: "Lanes", v: "4" }] }
  });
  assert.ok(!htmlHist.includes('data-rb-media="photo"'), "Rejected historical photo must not render photo figure");
  assert.ok(htmlHist.includes('data-rb-media="locator" data-media-state="compact"'), "Historical photo falls back to compact locator");

  // Rejected: superseded_by_rebuild, missing page_url / author / license, distance_m > 50
  assert.equal(isEligible({ ...twanoh.photo, superseded_by_rebuild: true }), false, "superseded_by_rebuild rejected");
  assert.equal(isEligible({ ...twanoh.photo, page_url: "" }), false, "missing page_url rejected");
  assert.equal(isEligible({ ...twanoh.photo, author: "" }), false, "missing author rejected");
  assert.equal(isEligible({ ...twanoh.photo, license: "" }), false, "missing license rejected");
  assert.equal(isEligible({ ...twanoh.photo, distance_m: 120 }), false, "distance_m > 50 rejected");
  assert.equal(isEligible({ ...twanoh.photo, caption_note: "Before 2023 rebuild of ramp" }), false, "before rebuild rejected");

  // Also verify places.js launchReconSpec preserves photo provenance + surfaces address/ada/officialUrl when ON
  let openedHtml = "";
  env.window.SalishOpenCard = (html) => { openedHtml = html; };
  env.window.fetchOnce = (url) => {
    if (String(url).includes("places.geojson")) return Promise.resolve(PLACES_GEO);
    if (String(url).includes("launch_details.json")) return Promise.resolve(LAUNCH_DETAILS);
    return Promise.resolve(null);
  };
  vm.runInContext(PLACES_SRC, env.ctx);
  await env.window.SalishPlaces.openById("launch:Twanoh State Park");
  assert.ok(openedHtml.includes('data-rb-media="photo"'), "places.js -> recon.js preserves Twanoh verified photo provenance when ON");
  assert.ok(openedHtml.includes(twanoh.photo.page_url), "places.js preserves clickable page_url into recon.js");
  if (twanoh.address) assert.ok(openedHtml.includes(twanoh.address), "places.js surfaces address when ON");

  openedHtml = "";
  await env.window.SalishPlaces.openById("launch:Don Armeni Park");
  assert.ok(!openedHtml.includes('data-rb-media="photo"'), "places.js -> recon.js rejects Don Armeni historical photo");
  assert.ok(openedHtml.includes('data-rb-media="locator"'), "places.js -> recon.js falls back to compact locator for Don Armeni");
});

// ===========================================================================
// 5. CLS=0 photo error fallback & stale token rejection + frame-0 opening guard
// ===========================================================================
test("5. CLS=0 photo onerror fallback, HYDRATE_SEQ stale token rejection, and frame-0 data-opening='1' guard", () => {
  const env = makeEnv({ search: "?recon_preview=a" });
  runAppReconABlock(env.ctx, { card: env.cardEl, activeCardRef: null, map: env.map, predData: null });
  vm.runInContext(TIME_SRC, env.ctx);
  vm.runInContext(EMERGENCY_SRC, env.ctx);
  vm.runInContext(RECON_SRC, env.ctx);
  vm.runInContext(PLACES_SRC, env.ctx);

  const twanoh = LAUNCH_DETAILS.launches["twanoh-state-park-47.3775--122.9748"];
  const boston = LAUNCH_DETAILS.launches["boston-harbor-boat-ramp-47.1399--122.9055"];

  // 5a. Wire Spot A into #card (frame-0 opening state before .open)
  const specA = {
    kind: "launch",
    id: "launch:twanoh",
    name: twanoh.name,
    lat: twanoh.lat,
    lon: twanoh.lon,
    marineArea: twanoh.marine_area,
    recon: { photo: twanoh.photo }
  };
  env.cardEl.hidden = false;
  env.cardEl.dataset.opening = "1";
  env.cardScroll.innerHTML = env.window.SalishRecon.render(specA);
  env.window.SalishRecon.wire(env.cardEl, specA);

  const tokenA = env.cardEl.getAttribute("data-rb-token");
  const mediaA = env.cardEl.querySelector(".rb-a-media");
  const imgA = env.cardEl.querySelector("[data-rb-media-img]");
  assert.ok(tokenA && mediaA && imgA, "Spot A wired with token & photo elements");
  assert.equal(mediaA.getAttribute("data-media-state"), "loading");
  assert.equal(mediaA.getAttribute("data-rb-media-token"), tokenA);

  // Trigger onerror -> CLS=0 fallback inside fixed aspect box
  imgA.onerror();
  assert.equal(mediaA.getAttribute("data-media-state"), "fallback", "Photo error switches container to data-media-state=fallback");
  assert.equal(imgA.hidden, true, "Broken image is hidden");
  assert.ok(mediaA.querySelector(".rb-a-media-fallback"), "Fallback note remains inside fixed 16:10 frame");

  // 5b. Stale token rejection: wire Spot A fresh, switch to Spot B, then fire delayed Spot A onload/onerror
  env.cardScroll.innerHTML = env.window.SalishRecon.render(specA);
  env.window.SalishRecon.wire(env.cardEl, specA);
  const oldImgA = env.cardEl.querySelector("[data-rb-media-img]");
  const oldOnLoad = oldImgA.onload;
  const oldOnError = oldImgA.onerror;
  const token1 = env.cardEl.getAttribute("data-rb-token");

  const specB = {
    kind: "launch",
    id: "launch:boston-harbor",
    name: boston.name,
    lat: boston.lat,
    lon: boston.lon,
    marineArea: boston.marine_area,
    recon: { photo: boston.photo }
  };
  env.cardScroll.innerHTML = env.window.SalishRecon.render(specB);
  env.window.SalishRecon.wire(env.cardEl, specB);
  const token2 = env.cardEl.getAttribute("data-rb-token");
  assert.notEqual(token1, token2, "New card gets strictly newer HYDRATE_SEQ token");

  const mediaB = env.cardEl.querySelector(".rb-a-media");
  const imgB = env.cardEl.querySelector("[data-rb-media-img]");
  assert.equal(mediaB.getAttribute("data-media-state"), "loading");

  // Fire stale Spot A callbacks -> must NOT affect Spot B
  oldOnLoad();
  oldOnError();
  assert.equal(mediaB.getAttribute("data-media-state"), "loading", "Stale Spot A callbacks rejected (Spot B stays loading)");
  assert.equal(imgB.hidden, false, "Spot B image unaffected by stale Spot A error");

  // Now Spot B loads cleanly
  imgB.onload();
  assert.equal(mediaB.getAttribute("data-media-state"), "ready", "Current Spot B onload transitions to ready");

  // 5c. places.js .ld-img error handler uses CLS=0 fallback when ON inside .rb-a-media
  const fig = env.document.createElement("figure");
  fig.className = "rb-a-media";
  fig.setAttribute("data-media-state", "loading");
  const ldImg = env.document.createElement("img");
  ldImg.className = "ld-img";
  fig.appendChild(ldImg);
  env.cardScroll.appendChild(fig);
  ldImg.dispatchEvent({ type: "error" });
  assert.equal(fig.getAttribute("data-media-state"), "fallback", "places.js .ld-img error transitions .rb-a-media to fallback");
  assert.equal(ldImg.hidden, true);
  assert.ok(fig.querySelector(".rb-a-media-fallback"), "places.js injects fallback note inside fixed box");

  // 5d. emergency.js hydrateReconCard accepts frame-0 dataset.opening === "1" before .open is added
  const openingCard = env.document.createElement("aside");
  openingCard.id = "card";
  openingCard.hidden = false;
  openingCard.dataset.opening = "1";
  openingCard.innerHTML = '<div class="rb-card rb-a" data-rb-place-id="pier:Edmonds Pier"><div data-rb-emergency-host></div><p data-rb-answer>Open year-round</p></div>';
  env.document.body.appendChild(openingCard);
  const feed = makeEmergencyFeed([{
    guid: "26-999-edmonds-frame0",
    title: "Edmonds Pier frame-0 notice",
    link: "https://wdfw.wa.gov/fishing/regulations/emergency-rules/26-999-edmonds-frame0",
    action: "close",
    effective_start: "2026-12-01",
    effective_end: "2027-01-31",
    marine_area_codes: ["9"],
    unit_ids: ["ma:9"],
    flags: { species: ["coho"] }
  }]);
  const epSpecEm = { kind: "pier", id: "pier:Edmonds Pier", marineArea: "9", name: "Edmonds Pier", emergencyFeed: feed };
  const res = env.window.SalishEmergency.evaluateForSpec(epSpecEm, feed);
  assert.equal(res.status, "active_rule", "Emergency rule matches Edmonds Pier MA 9");
  env.window.SalishEmergency.hydrateReconCard(openingCard, epSpecEm);
  assert.ok(openingCard.querySelector("[data-rb-emergency-host]").innerHTML.includes("Edmonds Pier frame-0 notice"), "hydrateReconCard hydrates frame-0 dataset.opening='1' card immediately");
  assert.ok(!/Open year-round/i.test(openingCard.querySelector("[data-rb-answer]").textContent), "Active rule suppresses stale 'Open' wording on frame-0 card");
});

// ===========================================================================
// 6. Edmonds Pier / Coho / December (without second search)
// ===========================================================================
test("6. Edmonds Pier / Coho / December: opens directly into Recon-A card + Conditions on shared December clock without second search", () => {
  const decMs = Date.parse("2026-12-30T18:30:00Z"); // Wed Dec 30, 10:30 AM PT
  const env = makeEnv({ search: "?recon_preview=a&water=salt&access=shore&target=coho&month=dec&date=2026-12-30", nowMs: decMs });
  const preds = sampleSaltPredictions(decMs);
  runAppReconABlock(env.ctx, { card: env.cardEl, activeCardRef: { kind: "place", id: "pier:Edmonds Pier" }, map: env.map, predData: preds });
  env.window.SalishPlan = {
    get: () => ({ water: "salt", mode: "shore", target: "coho", month: "dec", date: "2026-12-30", area: "edmonds" }),
    url: (u) => u
  };
  vm.runInContext(TIME_SRC, env.ctx);
  vm.runInContext(SLACK_SRC, env.ctx);
  vm.runInContext(EMERGENCY_SRC, env.ctx);
  vm.runInContext(RECON_SRC, env.ctx);
  vm.runInContext(WEATHER_SRC, env.ctx);

  env.window.SalishConditionsA.mount();

  const epFeature = PLACES_GEO.features.find((f) => f.properties && f.properties.name === "Edmonds Pier");
  assert.ok(epFeature, "Edmonds Pier exists in site/data/places.geojson");
  const [epLon, epLat] = epFeature.geometry.coordinates;

  const epSpec = {
    kind: "pier",
    id: "pier:Edmonds Pier",
    name: "Edmonds Pier",
    lat: epLat,
    lon: epLon,
    marineArea: "9",
    answer: "WDFW squid pier · parking · accessible",
    answerTone: "active",
    fish: { species: [{ label: "Coho", inSeason: false }, { label: "Squid", inSeason: true }], rigs: ["buzz-bomb"] },
    when: { banner: { title: "Check December salmon rules", text: "Verify WDFW MA 9 winter pier rules." } },
    sources: [{ title: "WDFW Edmonds Pier", url: epFeature.properties.source_url }]
  };

  env.cardEl.hidden = false;
  env.cardEl.classList.add("open");
  env.cardScroll.innerHTML = env.window.SalishRecon.render(epSpec);
  env.window.SalishRecon.wire(env.cardEl, epSpec);

  const html = env.cardScroll.innerHTML;
  assert.ok(html.includes("Edmonds Pier"), "Edmonds Pier title rendered");
  assert.ok(html.includes("2026-12-30"), "Pacific planning day shows December date 2026-12-30");
  assert.ok(html.includes("Coho"), "Coho target rendered on Edmonds Pier card");
  assert.ok(html.indexOf('data-rb-warnings="1"') < html.indexOf("data-rb-media="), "Warnings strictly before media");

  // Click "View conditions →" directly from the card — NO second search needed!
  const condBtn = env.cardScroll.querySelector("[data-rb-open-conditions]");
  assert.ok(condBtn, "View conditions CTA exists on Edmonds Pier card");
  condBtn.focus();
  condBtn.click();

  const anchor = env.window.SalishConditionsA.getAnchor();
  assert.equal(anchor.name, "Edmonds Pier", "Conditions immediately anchored to Edmonds Pier without second search");
  assert.equal(anchor.waterType, "salt");
  assert.equal(env.window.SalishConditionsA.isOpen(), true);
  assert.equal(env.document.getElementById("stCondHeading").textContent, "Conditions · Edmonds Pier");
  const panelHtml = env.document.getElementById("stCondPanel").innerHTML;
  const condSnap = env.window.SalishConditionsA.getSnapshot();
  assert.equal(condSnap.at, decMs, "Conditions instant matches December shared clock");
  assert.match(panelHtml, /ft MLLW/, "Saltwater Edmonds Pier shows NOAA MLLW tides");
  assert.match(panelHtml, /Currents/, "Saltwater Edmonds Pier shows separate Currents section");
  assert.match(panelHtml, /Wed 10:30 AM PT/, "Conditions clock reflects Wed Dec 30 10:30 AM PT");
  assert.match(panelHtml, /Daylight · 8h 26m/, "Daylight reflects late-December winter solar span at Edmonds Pier");
});

// ===========================================================================
// 7. Potholes hand (Medicare Beach) vs trailer (Glen Williams / Crab Creek)
// ===========================================================================
test("7. Potholes hand (Medicare Beach) vs trailer (Glen Williams / Crab Creek) specialist exception preserved", () => {
  const env = makeEnv({ search: "?recon_preview=a" });
  runAppReconABlock(env.ctx, { card: env.cardEl, activeCardRef: null, map: env.map, predData: sampleSaltPredictions() });
  vm.runInContext(TIME_SRC, env.ctx);
  vm.runInContext(SLACK_SRC, env.ctx);
  vm.runInContext(WEATHER_SRC, env.ctx);

  // Load real lake-camping.js + lake-trips.js
  const shown = [];
  class Marker {
    constructor({ element }) { this.button = element; }
    setLngLat(xy) { this.xy = xy; return this; }
    addTo() { return this; }
    remove() {}
  }
  env.window.maplibregl = { Marker };
  vm.runInContext(LAKE_CAMPING_SRC, env.ctx);
  vm.runInContext(LAKE_TRIPS_SRC, env.ctx);

  const lt = env.window.SalishLakeTrips;
  const pts = lt.points();
  assert.equal(pts.length, 5, "All 5 Potholes specialist points preserved");
  const ids = pts.map((p) => p.id);
  assert.ok(ids.includes("medicare-beach"), "Medicare Beach (hand/shore) preserved");
  assert.ok(ids.includes("glen-williams"), "Glen Williams (trailer launch) preserved");
  assert.ok(ids.includes("crab-creek-potholes"), "Crab Creek (trailer launch) preserved");
  for (const p of pts) assert.equal(p.is_marine, false, `${p.id} stays freshwater`);

  assert.ok(lt.mount(env.map, (html, p) => shown.push({ html, p })));
  assert.ok(lt.open("potholes-reservoir"));
  const lakeHtml = shown[0].html;
  assert.ok(lakeHtml.includes("Medicare Beach"), "Potholes overview links hand/shore Medicare Beach");
  assert.ok(lakeHtml.includes("Glen Williams"), "Potholes overview links trailer launch Glen Williams");
  assert.ok(lakeHtml.includes("Crab Creek"), "Potholes overview links trailer launch Crab Creek");

  // Open Medicare Beach & Glen Williams through app.js openCard Recon-A hook
  env.window.SalishConditionsA.mount();
  for (const id of ["medicare-beach", "glen-williams", "crab-creek-potholes"]) {
    assert.ok(lt.open(id), `Open Potholes specialist point ${id}`);
    const latest = shown.at(-1);
    env.cardScroll.innerHTML = latest.html;
    runAppOpenCardAnchorHook(env.ctx, {
      card: env.cardEl,
      opts: { isMarine: false }, // intentionally omit opts.name to prove .lt-trip h2 extraction (not h3 subheading)
      activeCardRef: null,
      nextLakeTrip: id,
      cardLngLat: { lat: latest.p.lat, lng: latest.p.lon },
      cardIsMarine: false
    });
    const anchor = env.window.SalishConditionsA.getAnchor();
    assert.equal(anchor.waterType, "lake", `${id} classified as freshwater lake (never saltwater)`);
    assert.ok(!/Shore, boat and camping|Other access options/i.test(anchor.name), `${id} derives place name from .lt-trip h2, not h3 subheading (got: ${anchor.name})`);
    env.window.SalishConditionsA.open();
    const pHtml = env.document.getElementById("stCondPanel").innerHTML;
    assert.ok(pHtml.includes("Freshwater lake — coastal tides and marine currents do not apply."), `${id} Conditions uses freshwater lake hydrology`);
    assert.doesNotMatch(pHtml, /ft MLLW|data-cond-section="tides"|data-cond-section="currents"/, `${id} shows zero coastal tides/currents`);
  }
});

// ===========================================================================
// 8. Lake Washington (freshwater lake)
// ===========================================================================
test("8. Lake Washington (freshwater lake): zero coastal tides/currents, local NWS wording, lake profile + wind + daylight", () => {
  const env = makeEnv({ search: "?recon_preview=a" });
  runAppReconABlock(env.ctx, { card: env.cardEl, activeCardRef: null, map: env.map, predData: sampleSaltPredictions() });
  vm.runInContext(TIME_SRC, env.ctx);
  vm.runInContext(SLACK_SRC, env.ctx);
  vm.runInContext(EMERGENCY_SRC, env.ctx);
  vm.runInContext(RECON_SRC, env.ctx);
  vm.runInContext(WEATHER_SRC, env.ctx);

  const lw = WATERS_DATA.waters.find((w) => w.id === "lake-washington");
  assert.ok(lw, "Lake Washington exists in site/data/waters.json");

  // Emergency summary uses "Check local NWS forecast" for inland lake, NOT marine forecast
  const lwEval = env.window.SalishEmergency.evaluateForSpec({ kind: "lake", id: "water:" + lw.id, name: lw.name }, makeEmergencyFeed());
  const lwSummary = env.window.SalishEmergency.reconSummary(lwEval, false);
  assert.ok(lwSummary.alert.includes("Check local NWS forecast"), "Inland lake uses 'Check local NWS forecast'");
  assert.ok(!lwSummary.alert.includes("Check NWS marine forecast"), "Inland lake must NOT say marine forecast");

  // Conditions overlay for Lake Washington with live buoy profile + NWS forecast
  env.window.SalishConditionsA.mount();
  env.window.SalishConditionsA.open({
    kind: "water",
    id: lw.id,
    name: lw.name,
    waterType: "lake",
    lat: lw.lat,
    lon: lw.lon,
    weather: sampleNwsWeather(lw.lat, lw.lon, FIXED_NOW_MS, { isMarine: false }),
    lakeProfile: {
      status: "ok",
      buoy_name: "King County Lake Washington buoy",
      observed_utc: new Date(FIXED_NOW_MS - 30 * 60000).toISOString(),
      surface_f: 48.2,
      bottom_f: 45.0,
      layer: { band_ft: [25, 45] },
      profile: [[3, 48.2], [25, 46.8], [45, 45.4], [80, 45.0]]
    }
  });

  const snap = env.window.SalishConditionsA.getSnapshot();
  assert.equal(snap.waterType, "lake");
  assert.equal(snap.tide, null, "Lake Washington has null tide");
  assert.equal(snap.current, null, "Lake Washington has null current");
  assert.equal(snap.chunks.map((c) => c.label).join(","), "Wind,Water,Daylight", "Lake pill chunks are Wind, Water, Daylight");
  assert.match(snap.chunks[1].value, /48°F.*25–45 ft/, "Lake water chunk shows surface temp + depth band");

  const panelHtml = env.document.getElementById("stCondPanel").innerHTML;
  assert.ok(panelHtml.includes("Freshwater lake — coastal tides and marine currents do not apply."), "Explicit freshwater lake notice");
  assert.ok(panelHtml.includes('data-cond-section="lake"'), "Lake profile section rendered");
  assert.ok(panelHtml.includes('data-cond-section="wind"'), "Wind section rendered");
  assert.ok(panelHtml.includes('data-cond-section="daylight"'), "Daylight section rendered");
  assert.ok(panelHtml.includes("st-cond-profile-table"), "Lake depth profile table rendered");
  // Also prove water:lake-washington prefix from waters.js spec is stripped on View conditions -> resolves bare-ID SalishConditions.lakes
  env.window.SalishConditionsA.useMapCenter();
  env.window.SalishConditions = {
    lakes: {
      lakes: {
        "lake-washington": {
          status: "ok",
          buoy_name: "King County Buoy (bare ID)",
          observed_utc: new Date(FIXED_NOW_MS - 15 * 60000).toISOString(),
          surface_f: 49.0,
          layer: { band_ft: [20, 40] }
        }
      }
    }
  };
  const lwSpec = { kind: "lake", id: "water:lake-washington", name: lw.name, lat: lw.lat, lon: lw.lon };
  env.cardEl.hidden = false;
  env.cardEl.classList.add("open");
  env.cardScroll.innerHTML = env.window.SalishRecon.render(lwSpec);
  env.window.SalishRecon.wire(env.cardEl, lwSpec);
  env.cardScroll.querySelector("[data-rb-open-conditions]").click();
  const lwAnchor = env.window.SalishConditionsA.getAnchor();
  assert.equal(lwAnchor.id, "lake-washington", "water: prefix stripped for lake anchor ID");
  assert.equal(env.window.SalishConditionsA.getSnapshot().lake.available, true, "Bare-ID lake_profiles entry resolves live buoy data");
  assert.equal(env.window.SalishConditionsA.getSnapshot().lake.surfaceF, 49);
});

// ===========================================================================
// 9. Freshwater rivers (Skagit River & Green / Duwamish River)
// ===========================================================================
test("9. Freshwater rivers (Skagit & Green River): zero coastal tides/currents, shows USGS flow/stage + wind + daylight", () => {
  const env = makeEnv({ search: "?recon_preview=a" });
  runAppReconABlock(env.ctx, { card: env.cardEl, activeCardRef: null, map: env.map, predData: sampleSaltPredictions() });
  vm.runInContext(TIME_SRC, env.ctx);
  vm.runInContext(SLACK_SRC, env.ctx);
  vm.runInContext(EMERGENCY_SRC, env.ctx);
  vm.runInContext(WEATHER_SRC, env.ctx);

  env.window.SalishConditionsA.mount();

  for (const [id, flowCfs, stageFt, gaugeName] of [
    ["skagit-river", 14200, 18.4, "USGS 12200500 Skagit River near Mount Vernon"],
    ["green-river", 1850, 7.6, "USGS 12113000 Green River near Auburn"]
  ]) {
    const w = WATERS_DATA.waters.find((x) => x.id === id);
    assert.ok(w && w.type === "river", `${id} exists in waters.json as river`);

    const rvEval = env.window.SalishEmergency.evaluateForSpec({ kind: "river", id: "water:" + w.id, name: w.name }, makeEmergencyFeed());
    assert.ok(env.window.SalishEmergency.reconSummary(rvEval, false).alert.includes("Check local NWS forecast"));

    env.window.SalishConditionsA.open({
      kind: "water",
      id: w.id,
      name: w.name,
      waterType: "river",
      lat: w.lat,
      lon: w.lon,
      weather: sampleNwsWeather(w.lat, w.lon, FIXED_NOW_MS, { isMarine: false }),
      river: {
        status: "ok",
        name: gaugeName,
        trend_24h: { direction: "falling" },
        readings: {
          flow_cfs: { value: flowCfs, status: "ok", observed_utc: new Date(FIXED_NOW_MS - 20 * 60000).toISOString() },
          stage_ft: { value: stageFt, status: "ok", observed_utc: new Date(FIXED_NOW_MS - 20 * 60000).toISOString() },
          water_temp_c: { value: 6.5, status: "ok", observed_utc: new Date(FIXED_NOW_MS - 20 * 60000).toISOString() }
        }
      }
    });

    const snap = env.window.SalishConditionsA.getSnapshot();
    assert.equal(snap.waterType, "river");
    assert.equal(snap.tide, null);
    assert.equal(snap.current, null);
    assert.equal(snap.chunks.map((c) => c.label).join(","), "Wind,Flow,Daylight");
    assert.ok(snap.chunks[1].value.includes("cfs") && snap.chunks[1].value.includes("ft"), `${id} flow pill has cfs and ft`);

    const panelHtml = env.document.getElementById("stCondPanel").innerHTML;
    assert.ok(panelHtml.includes("Freshwater river — coastal tides and marine currents do not apply."), `${id} explicit freshwater river notice`);
    assert.ok(panelHtml.includes('data-cond-section="river"'), `${id} river section present`);
    assert.ok(panelHtml.includes('data-cond-section="wind"'), `${id} wind section present`);
    assert.ok(panelHtml.includes('data-cond-section="daylight"'), `${id} daylight section present`);
    assert.ok(panelHtml.includes(gaugeName), `${id} USGS gauge name shown`);
    assert.doesNotMatch(panelHtml, /data-cond-section="tides"|data-cond-section="currents"|ft MLLW|Next NOAA slack/i, `${id} has zero coastal tides/currents`);
  }
});

// ===========================================================================
// 10. Ballinger Lake -> Jefferson Head late & incompatible reply rejection
// ===========================================================================
test("10. Ballinger Lake -> Jefferson Head late/incompatible reply rejected; separate Tides/Currents & ±30m slack convention intact", async () => {
  const env = makeEnv({ search: "?recon_preview=a" });
  const preds = sampleSaltPredictions();
  runAppReconABlock(env.ctx, { card: env.cardEl, activeCardRef: null, map: env.map, predData: preds });
  vm.runInContext(TIME_SRC, env.ctx);
  vm.runInContext(SLACK_SRC, env.ctx);
  vm.runInContext(WEATHER_SRC, env.ctx);

  const bl = WATERS_DATA.waters.find((w) => w.id === "ballinger-lake");
  const jh = HOTSPOTS_DATA.spots.find((s) => s.spot_id === "jefferson-head");
  assert.ok(bl && jh, "Ballinger Lake and Jefferson Head exist in real data");

  env.window.SalishConditionsA.mount();

  // Start on Ballinger Lake with a slow deferred lakePromise
  let resolveBallinger;
  const ballingerPromise = new Promise((r) => { resolveBallinger = r; });
  const r1 = env.window.SalishConditionsA.setAnchor({
    kind: "water",
    id: bl.id,
    name: bl.name,
    waterType: "lake",
    lat: bl.lat,
    lon: bl.lon,
    lakePromise: ballingerPromise
  });
  const genBallinger = r1.gen;
  assert.equal(env.window.SalishConditionsA.getAnchor().id, "ballinger-lake");

  // User switches to Jefferson Head hole (saltwater) BEFORE Ballinger reply arrives
  const r2 = env.window.SalishConditionsA.setAnchor({
    kind: "hole",
    id: jh.spot_id,
    name: jh.name,
    waterType: "salt",
    lat: jh.lat,
    lon: jh.lon,
    marine_area: jh.marine_area,
    weather: sampleNwsWeather(jh.lat, jh.lon, FIXED_NOW_MS, { isMarine: true })
  });
  const genJH = r2.gen;
  assert.ok(genJH > genBallinger, "Monotonic anchorGen increments on switch");
  env.window.SalishConditionsA.open();

  // Now the delayed Ballinger Lake reply resolves late!
  resolveBallinger({
    status: "ok",
    buoy_name: "Ballinger Delayed Buoy",
    surface_f: 62.5,
    observed_utc: new Date(FIXED_NOW_MS - 5 * 60000).toISOString()
  });
  await Promise.resolve();
  await Promise.resolve();

  // Also test direct stale-gen AND same-gen hydrologically incompatible payloads
  assert.equal(
    env.window.SalishConditionsA.acceptReply({ gen: genBallinger, id: "ballinger-lake", waterType: "lake" }, { lake: { status: "ok", surface_f: 62.5 } }),
    false,
    "Stale Ballinger gen reply rejected"
  );
  assert.equal(
    env.window.SalishConditionsA.acceptReply({ gen: genJH, id: jh.spot_id, waterType: "salt" }, { lake: { status: "ok", surface_f: 62.5 } }),
    false,
    "Hydrologically incompatible lake payload rejected on saltwater Jefferson Head"
  );

  // Jefferson Head saltwater panel stays clean with separate Tides & Currents
  const snap = env.window.SalishConditionsA.getSnapshot();
  assert.equal(snap.anchor.id, jh.spot_id);
  assert.equal(snap.waterType, "salt");
  assert.equal(snap.lake, null, "No lake state bled into Jefferson Head");
  const panelHtml = env.document.getElementById("stCondPanel").innerHTML;
  assert.ok(!panelHtml.includes("Ballinger Delayed Buoy") && !panelHtml.includes("Freshwater lake"), "Delayed Ballinger data never appears on Jefferson Head");
  assert.ok(panelHtml.includes('data-cond-section="tides"'), "Separate Tides section present");
  assert.ok(panelHtml.includes('data-cond-section="currents"'), "Separate Currents section present");
  assert.ok(panelHtml.includes("Angling convention (±30 min around NOAA predicted slack)"), "±30m angling convention explicitly labeled");

  // Reverse hydrology guard: tide/current payload rejected when anchored on a lake
  const r3 = env.window.SalishConditionsA.setAnchor({ kind: "water", id: bl.id, name: bl.name, waterType: "lake", lat: bl.lat, lon: bl.lon });
  assert.equal(
    env.window.SalishConditionsA.acceptReply({ gen: r3.gen, id: bl.id, waterType: "lake" }, { tide: preds.tides["9447130"] }),
    false,
    "Tide payload rejected when anchored on freshwater lake"
  );
  assert.equal(
    env.window.SalishConditionsA.acceptReply({ gen: r3.gen, id: bl.id, waterType: "lake" }, { current: preds.currents["PUG1509"] }),
    false,
    "Current payload rejected when anchored on freshwater lake"
  );
});

// ===========================================================================
// 11. Explicit Use map center reset + private .wp-top redaction
// ===========================================================================
test("11. Explicit Use map center reset + private .wp-top never leaks private name or coords into Conditions", () => {
  const env = makeEnv({ search: "?recon_preview=a", mapCenter: { lat: 47.82, lng: -122.41 } });
  runAppReconABlock(env.ctx, { card: env.cardEl, activeCardRef: null, map: env.map, predData: sampleSaltPredictions() });
  vm.runInContext(TIME_SRC, env.ctx);
  vm.runInContext(SLACK_SRC, env.ctx);
  vm.runInContext(RECON_SRC, env.ctx);
  vm.runInContext(WEATHER_SRC, env.ctx);

  env.window.SalishConditionsA.mount();

  // Anchor on Jefferson Head first
  env.window.SalishConditionsA.open({
    kind: "hole",
    id: "jefferson-head",
    name: "Jefferson Head",
    waterType: "salt",
    lat: 47.7448,
    lon: -122.4677
  });
  const centerBtn = env.document.getElementById("stCondCenterBtn");
  const anchorEl = env.document.getElementById("stCondAnchor");
  const backBtn = env.document.getElementById("stCondBack");
  assert.equal(centerBtn.disabled, false, "Use map center enabled while anchored on a spot");
  assert.equal(centerBtn.getAttribute("aria-disabled"), "false");
  assert.equal(backBtn.hidden, false, "Back to spot visible while anchored on a spot");
  assert.ok(anchorEl.innerHTML.includes("Jefferson Head"));

  // Click explicit "Use map center" button
  centerBtn.click();
  const centerAnchor = env.window.SalishConditionsA.getAnchor();
  assert.equal(centerAnchor.kind, "center");
  assert.equal(centerAnchor.id, "map-center");
  assert.equal(centerAnchor.name, "Map center");
  assert.equal(centerAnchor.lat, 47.82);
  assert.equal(centerAnchor.lon, -122.41);
  assert.equal(centerBtn.disabled, true, "Use map center disabled once back on Map center");
  assert.equal(centerBtn.getAttribute("aria-disabled"), "true");
  assert.equal(backBtn.hidden, true, "Back to spot hidden on Map center");
  assert.ok(anchorEl.innerHTML.includes("Map center"));

  // Private .wp-top redaction across app.js, recon.js, and weather.js
  const SECRET_NAME = "My Secret Honey Hole 42";
  const SECRET_LAT = 47.712345;
  const SECRET_LON = -122.456789;

  // Path A: openCard with .wp-top DOM
  env.cardEl.hidden = false;
  env.cardScroll.innerHTML = `<div class="wp-top"><h3>${SECRET_NAME}</h3></div>`;
  runAppOpenCardAnchorHook(env.ctx, {
    card: env.cardEl,
    opts: { name: SECRET_NAME },
    activeCardRef: null,
    nextLakeTrip: null,
    cardLngLat: { lat: SECRET_LAT, lng: SECRET_LON },
    cardIsMarine: true
  });
  const appAnchor = env.window.SalishReconA.getAnchor();
  assert.equal(appAnchor.isPrivate, true);
  assert.equal(appAnchor.name, "", "SalishReconA redacts private name");
  assert.equal(appAnchor.lat, null, "SalishReconA redacts private lat");
  assert.equal(appAnchor.lon, null, "SalishReconA redacts private lon");

  const condAnchorA = env.window.SalishConditionsA.getAnchor();
  assert.equal(condAnchorA.kind, "center", "Conditions falls back to Map center for private waypoint");
  assert.notEqual(condAnchorA.lat, SECRET_LAT);
  assert.notEqual(condAnchorA.lon, SECRET_LON);
  assert.ok(!JSON.stringify(condAnchorA).includes(SECRET_NAME), "Private name absent from Conditions anchor");
  assert.ok(!env.document.getElementById("stCondPanel").innerHTML.includes(SECRET_NAME), "Private name absent from Conditions panel");
  assert.ok(!env.document.getElementById("stCondPanel").innerHTML.includes("47.712"), "Private coords absent from Conditions panel");

  // Path B: direct SalishConditionsA.setAnchor with isPrivate
  env.window.SalishConditionsA.setAnchor({ kind: "waypoint", isPrivate: true, name: SECRET_NAME, lat: SECRET_LAT, lon: SECRET_LON });
  const condAnchorB = env.window.SalishConditionsA.getAnchor();
  assert.equal(condAnchorB.name, "Map center");
  assert.ok(!JSON.stringify(condAnchorB).includes(SECRET_NAME));
  assert.ok(!JSON.stringify(condAnchorB).includes("47.712345"));

  // Path C: recon.js View conditions button with spec.private = true
  const privSpec = { kind: "hole", id: "wp:secret", name: SECRET_NAME, lat: SECRET_LAT, lon: SECRET_LON, private: true };
  env.cardScroll.innerHTML = env.window.SalishRecon.render(privSpec);
  env.window.SalishRecon.wire(env.cardEl, privSpec);
  env.cardScroll.querySelector("[data-rb-open-conditions]").click();
  const condAnchorC = env.window.SalishConditionsA.getAnchor();
  assert.equal(condAnchorC.name, "Map center");
  assert.ok(!JSON.stringify(condAnchorC).includes(SECRET_NAME));
});

// ===========================================================================
// 12. Shared SalishTime clock updates Conditions & Recon card together
// ===========================================================================
test("12. Shared SalishTime clock updates Conditions and Recon card synchronously without duplicate fetches", () => {
  const env = makeEnv({ search: "?recon_preview=a", nowMs: FIXED_NOW_MS });
  const preds = sampleSaltPredictions(FIXED_NOW_MS);
  runAppReconABlock(env.ctx, { card: env.cardEl, activeCardRef: null, map: env.map, predData: preds });
  vm.runInContext(TIME_SRC, env.ctx);
  vm.runInContext(SLACK_SRC, env.ctx);
  vm.runInContext(RECON_SRC, env.ctx);
  vm.runInContext(WEATHER_SRC, env.ctx);

  let fetchCalls = 0;
  env.ctx.fetch = () => { fetchCalls++; return Promise.reject(new Error("no network")); };

  env.window.SalishConditionsA.mount();
  env.window.SalishConditionsA.open({
    kind: "hole",
    id: "jefferson-head",
    name: "Jefferson Head",
    waterType: "salt",
    lat: 47.7448,
    lon: -122.4677,
    weather: sampleNwsWeather(47.7448, -122.4677, FIXED_NOW_MS, { isMarine: true })
  });

  const snapLive = env.window.SalishConditionsA.getSnapshot();
  assert.equal(snapLive.live, true);
  assert.match(snapLive.clockText, /Live/);
  const tideAtLive = snapLive.tide.heightFt;

  // Scrub shared SalishTime forward +2 hours
  const futureMs = FIXED_NOW_MS + 2 * 3600000;
  env.window.SalishTime.set(futureMs);

  const snapFuture = env.window.SalishConditionsA.getSnapshot();
  assert.equal(snapFuture.live, false, "Conditions follows SalishTime scrubbed state");
  assert.equal(snapFuture.at, futureMs, "Conditions instant matches SalishTime.now()");
  assert.match(snapFuture.clockText, /Selected time/);
  assert.notEqual(snapFuture.tide.heightFt, tideAtLive, "Tide height updates for scrubbed time");
  assert.ok(snapFuture.tide.heightFt > tideAtLive, "Tide height advances along NOAA curve");

  // Recon card rendered at the same scrubbed SalishTime matches the exact same clock
  const reconHtml = env.window.SalishRecon.render({
    kind: "pier",
    id: "pier:Edmonds Pier",
    name: "Edmonds Pier",
    lat: 47.811149,
    lon: -122.388825,
    marineArea: "9"
  });
  const expectedPtClock = env.window.SalishTime.clock(futureMs);
  assert.ok(reconHtml.includes(expectedPtClock), `Recon card date line reflects shared SalishTime (${expectedPtClock})`);
  // Wired render() card (pier) live-updates its [data-rb-a-date] DOM node on SalishTime.set()
  const wiredSpec = {
    kind: "pier",
    id: "pier:Edmonds Pier",
    name: "Edmonds Pier",
    lat: 47.811149,
    lon: -122.388825,
    marineArea: "9"
  };
  env.window.SalishTime.set(null);
  env.cardEl.hidden = false;
  env.cardEl.classList.add("open");
  env.cardScroll.innerHTML = env.window.SalishRecon.render(wiredSpec);
  env.window.SalishRecon.wire(env.cardEl, wiredSpec);
  const dateEl = env.cardScroll.querySelector("[data-rb-a-date]");
  assert.ok(dateEl, "Wired render() card has [data-rb-a-date]");
  fetchCalls = 0; // measure fetches caused strictly by scrubbing the shared clock
  env.window.SalishTime.set(futureMs);
  assert.ok(dateEl.textContent.includes(expectedPtClock), `Wired render() card [data-rb-a-date] live-syncs to ${expectedPtClock} (got: ${dateEl.textContent})`);
  assert.ok(env.document.getElementById("stCondPanel").innerHTML.includes(expectedPtClock), `Conditions panel reflects shared SalishTime (${expectedPtClock})`);
  assert.equal(fetchCalls, 0, "Zero duplicate network fetches on clock scrub");
});

// ===========================================================================
// 13. Back to spot restores focus/selection/scrollTop + Escape + ARIA
// ===========================================================================
test("13. Back to spot restores focus, selection & .card-scroll.scrollTop + Escape layering + aria-expanded/aria-controls", () => {
  // 13a. Desktop (1440px -> both mode) & Tablet (1024px -> conditions swap mode)
  for (const [width, expectedMode] of [[1440, "both"], [1024, "conditions"]]) {
    const env = makeEnv({ search: "?recon_preview=a", innerWidth: width });
    const spotRef = { kind: "hole", id: "jefferson-head" };
    runAppReconABlock(env.ctx, { card: env.cardEl, activeCardRef: spotRef, map: env.map, predData: sampleSaltPredictions() });
    vm.runInContext(TIME_SRC, env.ctx);
    vm.runInContext(SLACK_SRC, env.ctx);
    vm.runInContext(RECON_SRC, env.ctx);
    vm.runInContext(WEATHER_SRC, env.ctx);

    env.window.SalishConditionsA.mount();

    const spec = { kind: "hole", id: "hole:jefferson-head", name: "Jefferson Head", lat: 47.7448, lon: -122.4677, marineArea: "10" };
    env.cardEl.hidden = false;
    env.cardEl.classList.add("open");
    env.cardScroll.innerHTML = env.window.SalishRecon.render(spec);
    env.window.SalishRecon.wire(env.cardEl, spec);

    const condBtn = env.cardScroll.querySelector("[data-rb-open-conditions]");
    const pill = env.document.getElementById("stCondPill");
    const panel = env.document.getElementById("stCondPanel");
    const backBtn = env.document.getElementById("stCondBack");

    assert.equal(pill.getAttribute("aria-controls"), "stCondPanel", "Pill has aria-controls='stCondPanel'");
    assert.equal(pill.getAttribute("aria-expanded"), "false", "Pill starts aria-expanded='false'");

    // User scrolled Recon card to 248px and focused View conditions button
    env.cardScroll.scrollTop = 248;
    condBtn.focus();
    assert.equal(env.document.activeElement, condBtn);

    // Open Conditions via button
    condBtn.click();
    assert.equal(env.document.documentElement.getAttribute("data-st-cond-mode"), expectedMode, `Width ${width}px sets mode=${expectedMode}`);
    assert.equal(pill.getAttribute("aria-expanded"), "true", "Opening Conditions sets aria-expanded='true'");
    assert.equal(panel.hidden, false, "Conditions panel visible");
    assert.equal(env.document.activeElement, env.document.getElementById("stCondHeading"), "Focus moves to Conditions heading");
    assert.deepEqual(env.window.SalishReconA.getSavedState().spotRef, spotRef, "Saved state remembers active spot selection");

    // Simulate scroll reset while away
    env.cardScroll.scrollTop = 0;

    // Click "← Back to spot"
    backBtn.click();
    assert.equal(panel.hidden, true, "Back to spot hides Conditions panel");
    assert.equal(pill.getAttribute("aria-expanded"), "false", "Back to spot resets aria-expanded='false'");
    assert.equal(env.document.documentElement.getAttribute("data-st-cond-mode"), "recon", "Mode returns to recon");
    assert.equal(env.cardEl.hidden, false, "Spot card visible");
    assert.equal(env.cardEl.classList.contains("open"), true, "Spot card stays open");
    assert.equal(env.cardScroll.scrollTop, 248, `Width ${width}px: .card-scroll.scrollTop restored to 248`);
    assert.equal(env.document.activeElement, condBtn, `Width ${width}px: focus restored to triggering button`);
  }

  // 13b. Escape layering: closes #stCondPanel FIRST, then #card on second Escape
  const envEsc = makeEnv({ search: "?recon_preview=a", innerWidth: 1440 });
  runAppReconABlock(envEsc.ctx, { card: envEsc.cardEl, activeCardRef: { kind: "hole", id: "jefferson-head" }, map: envEsc.map, predData: sampleSaltPredictions() });
  vm.runInContext(TIME_SRC, envEsc.ctx);
  vm.runInContext(SLACK_SRC, envEsc.ctx);
  vm.runInContext(WEATHER_SRC, envEsc.ctx);

  let cardClosedCount = 0;
  runAppEscapeBlock(envEsc.ctx, {
    isCardOpenOrOpening: () => !envEsc.cardEl.hidden && envEsc.cardEl.classList.contains("open"),
    closeCard: () => { cardClosedCount++; envEsc.cardEl.hidden = true; envEsc.cardEl.classList.remove("open"); }
  });

  envEsc.cardEl.hidden = false;
  envEsc.cardEl.classList.add("open");
  envEsc.window.SalishConditionsA.mount();
  envEsc.window.SalishReconA.openConditions({ kind: "hole", id: "jefferson-head", name: "Jefferson Head", waterType: "salt", lat: 47.7448, lon: -122.4677 });
  assert.equal(envEsc.document.getElementById("stCondPanel").hidden, false);

  // First Escape closes Conditions ONLY, preserving #card
  envEsc.document.dispatchEvent({ type: "keydown", key: "Escape" });
  assert.equal(envEsc.document.getElementById("stCondPanel").hidden, true, "First Escape closes #stCondPanel");
  assert.equal(cardClosedCount, 0, "First Escape does NOT close #card");
  assert.equal(envEsc.cardEl.hidden, false, "#card remains open after first Escape");

  // Second Escape closes #card
  envEsc.document.dispatchEvent({ type: "keydown", key: "Escape" });
  assert.equal(cardClosedCount, 1, "Second Escape closes #card");
});

// ===========================================================================
// 14. Observed / Forecast / Missing / Stale / Offline badges + accessible <table>
// ===========================================================================
test("14. Distinguishes Observed, Forecast, Missing, Stale, Offline + honest missing current + accessible <table> across salt/lake/river", () => {
  const env = makeEnv({ search: "?recon_preview=a", nowMs: FIXED_NOW_MS, online: true });
  const predsNoCurrent = {
    generated_utc: new Date(FIXED_NOW_MS - 10 * 60000).toISOString(),
    tides: sampleSaltPredictions(FIXED_NOW_MS).tides,
    currents: {} // intentionally NO current station
  };
  runAppReconABlock(env.ctx, { card: env.cardEl, activeCardRef: null, map: env.map, predData: predsNoCurrent });
  vm.runInContext(TIME_SRC, env.ctx);
  vm.runInContext(SLACK_SRC, env.ctx);
  vm.runInContext(WEATHER_SRC, env.ctx);

  env.window.SalishConditionsA.mount();

  // 14a. Observed (NDBC wind obs) + Forecast (NOAA tide + NWS forecast) + Missing (no current station)
  env.window.SalishConditionsA.open({
    kind: "hole",
    id: "salt-no-cur",
    name: "Hood Canal Test",
    waterType: "salt",
    lat: 47.6026,
    lon: -122.3393,
    weather: sampleNwsWeather(47.6026, -122.3393, FIXED_NOW_MS, { isMarine: true }),
    windObs: {
      id: "WPOW1",
      name: "West Point",
      status: "ok",
      wind_kt: 11,
      gust_kt: 15,
      wind_dir_deg: 180,
      obsMs: FIXED_NOW_MS - 12 * 60000,
      ageMs: 12 * 60000,
      stale: false,
      dist_nm: 3.1
    }
  });

  const snap1 = env.window.SalishConditionsA.getSnapshot();
  assert.equal(snap1.wind.status, "observed", "Fresh NDBC wind obs -> observed");
  assert.equal(snap1.tide.status, "forecast", "Fresh NOAA tide -> forecast");
  assert.equal(snap1.current.status, "missing", "Absent current station -> missing");
  assert.equal(snap1.current.message, "No representative current station", "Honest missing current copy (never inferred from tides)");

  const html1 = env.document.getElementById("stCondPanel").innerHTML;
  assert.ok(html1.includes('data-status="observed"'), "Observed badge rendered");
  assert.ok(html1.includes('data-status="forecast"'), "Forecast badge rendered");
  assert.ok(html1.includes('data-status="missing"'), "Missing badge rendered");
  assert.ok(html1.includes("No representative current station"), "Missing current message rendered");
  // Accessible saltwater <table>
  assert.ok(html1.includes('<details class="st-cond-more"><summary>Read the values as a table</summary>'), "Accessible table disclosure present");
  assert.ok(html1.includes('<table class="st-cond-table"><thead><tr><th scope="col">Time (PT)</th><th scope="col">Wind</th><th scope="col">Tide (ft MLLW)</th><th scope="col">Current (kt)</th><th scope="col">Daylight</th></tr></thead>'), "Saltwater accessible table headers present");
  assert.ok(html1.includes("Planning only — not for navigation."), "Safety disclaimer present");
  assert.ok(html1.includes("Sources:") && html1.includes("Checked "), "Sources & checked timestamp present");

  // 14b. Stale badge (stale wind obs & stale forecast > 24h)
  env.window.SalishConditionsA.open({
    kind: "water",
    id: "lake-stale",
    name: "Lake Washington",
    waterType: "lake",
    lat: 47.61146,
    lon: -122.27167,
    weather: sampleNwsWeather(47.61146, -122.27167, FIXED_NOW_MS, { isMarine: false, stale: true }),
    lakeProfile: {
      status: "ok",
      surface_f: 49,
      observed_utc: new Date(FIXED_NOW_MS - 36 * 3600000).toISOString() // 36h old -> stale
    }
  });
  const snapStale = env.window.SalishConditionsA.getSnapshot();
  assert.equal(snapStale.status, "stale", "Stale buoy & weather -> overall stale");
  const htmlStale = env.document.getElementById("stCondPanel").innerHTML;
  assert.ok(htmlStale.includes('data-status="stale"'), "Stale badge rendered");
  assert.ok(htmlStale.includes('<th scope="col">Water Temp / Profile</th>'), "Lake accessible table rendered");

  // 14c. Offline badge (navigator.onLine = false) + river accessible table
  env.navigator.onLine = false;
  env.window.SalishConditionsA.open({
    kind: "water",
    id: "skagit-river",
    name: "Skagit River",
    waterType: "river",
    lat: 48.38733,
    lon: -122.36683,
    weather: sampleNwsWeather(48.38733, -122.36683, FIXED_NOW_MS, { isMarine: false, savedAt: FIXED_NOW_MS - 45 * 60000 }),
    river: {
      status: "ok",
      __fromCache: true,
      name: "USGS Skagit",
      readings: { flow_cfs: { value: 12000, status: "ok", observed_utc: new Date(FIXED_NOW_MS - 30 * 60000).toISOString() } }
    }
  });
  const snapOffline = env.window.SalishConditionsA.getSnapshot();
  assert.equal(snapOffline.status, "offline", "Offline navigator + cached data -> offline");
  const htmlOffline = env.document.getElementById("stCondPanel").innerHTML;
  assert.ok(htmlOffline.includes('data-status="offline"'), "Offline badge rendered");
  assert.ok(htmlOffline.includes('<th scope="col">Flow / Stage</th>'), "River accessible table rendered");
});

// ===========================================================================
// 15. Responsive CSS rules (Desktop 400/360 16px gap, Tablet swap, Phone sheet)
// ===========================================================================
test("15. Responsive CSS rules: Desktop 400/360 with exact 16px gap, Tablet swap, Phone <=56vh single sheet, Light/Dark, A11y", () => {
  const css = CSS_SRC.replace(/\r\n/g, "\n");

  // Desktop >= 1280px: #card width 400px (right: 12px), #stCondPanel width 360px (right: 428px in both -> 428 - 12 - 400 = 16px gap)
  const deskMatch = /@media\s*\(min-width:\s*1280px\)\s*\{([\s\S]*?)\n\}/.exec(css);
  assert.ok(deskMatch, "Desktop @media (min-width: 1280px) block exists");
  const desk = deskMatch[1];
  assert.match(desk, /#card[\s\S]*?right:\s*12px;[\s\S]*?width:\s*400px;/, "Desktop #card is 400px at right: 12px");
  assert.match(desk, /#stCondPanel[\s\S]*?right:\s*12px;[\s\S]*?width:\s*360px;/, "Desktop #stCondPanel is 360px standalone at right: 12px");
  assert.match(desk, /\[data-st-cond-mode="both"\]\s+#stCondPanel\s*\{[\s\S]*?right:\s*428px;/, "Desktop both mode places #stCondPanel at right: 428px (exact 16px gap)");

  // Tablet 768px-1279px: clean single-panel swap (hides #card when conditions active)
  const tabMatch = /@media\s*\(min-width:\s*768px\)\s+and\s+\(max-width:\s*1279px\)\s*\{([\s\S]*?)\n\}/.exec(css);
  assert.ok(tabMatch, "Tablet @media (min-width: 768px) and (max-width: 1279px) block exists");
  const tab = tabMatch[1];
  assert.match(tab, /\[data-st-cond-mode="conditions"\]\s+#card[\s\S]*?display:\s*none;/, "Tablet hides #card when Conditions panel is open");

  // Phone <= 767px: single bottom sheet <= 56vh preserving pin above card
  const phoneMatch = /@media\s*\(max-width:\s*767px\)\s*\{([\s\S]*?)\n\}/.exec(css);
  assert.ok(phoneMatch, "Phone @media (max-width: 767px) block exists");
  const phone = phoneMatch[1];
  assert.match(phone, /#stCondPanel[\s\S]*?max-height:\s*min\(56vh,/, "Phone #stCondPanel caps default height at <= 56vh");
  assert.match(phone, /\[data-st-cond-mode="conditions"\]\s+#card[\s\S]*?display:\s*none;/, "Phone enforces single sheet (hides #card when Conditions open)");

  // Light theme, z-index > #waters.rc (20), CLS=0 16/10 media box, >=44px targets, reduced-motion, forced-colors
  assert.match(css, /#stCondPanel\s*\{[\s\S]*?z-index:\s*(?:2[1-9]|[3-9]\d)/, "#stCondPanel z-index sits above #waters.rc (z-index: 20)");
  assert.match(css, /html\[data-st-recon-a="1"\]\[data-theme="light"\]/, "Light theme tokens scoped under Recon-A");
  assert.match(css, /aspect-ratio:\s*16\s*\/\s*10/, "CLS=0 16:10 aspect-ratio reserved for feature photos");
  assert.match(css, /@media\s*\(prefers-reduced-motion:\s*reduce\)/, "Reduced motion media query present");
  assert.match(css, /@media\s*\(forced-colors:\s*active\)/, "Forced colors (high contrast) media query present");
  assert.match(css, /#stCondPill[\s\S]*?min-height:\s*44px/, "#stCondPill meets 44px touch target");
});

// ===========================================================================
// 17. NWS alerts slot mounting inside .rb-a-warnings + .wl-sheet Escape/scroll
// ===========================================================================
test("17. NWS alerts mount into [data-rb-alerts-slot] before media; Escape over #waters .wl-sheet closes Conditions first and restores sheet scrollTop", async () => {
  const env = makeEnv({ search: "?recon_preview=a", innerWidth: 1024 });
  runAppReconABlock(env.ctx, { card: env.cardEl, activeCardRef: null, map: env.map, predData: sampleSaltPredictions() });
  vm.runInContext(TIME_SRC, env.ctx);
  vm.runInContext(SLACK_SRC, env.ctx);
  vm.runInContext(RECON_SRC, env.ctx);
  vm.runInContext(WEATHER_SRC, env.ctx);

  env.window.fetchOnce = (url) => {
    if (String(url).includes("waters.json")) return Promise.resolve(WATERS_DATA);
    if (String(url).includes("rigs.json")) return Promise.resolve(JSON.parse(read("site/data/rigs.json")));
    return Promise.resolve(null);
  };
  env.window.SalishStocking = { isAvailable: () => false, ready: Promise.resolve(null) };
  vm.runInContext(WATERS_SRC, env.ctx);
  await env.window.SalishWaters.ready;

  // 17a. salish:card mounts [data-rb-alerts] inside [data-rb-alerts-slot] inside .rb-a-warnings strictly BEFORE photo/media
  const twanoh = Object.values(LAUNCH_DETAILS.launches).find((d) => d && /Twanoh State Park/i.test(d.name || ""));
  const spec = { kind: "launch", id: "launch:twanoh", name: twanoh.name, lat: twanoh.lat, lon: twanoh.lon, marineArea: twanoh.marine_area, recon: { photo: twanoh.photo } };
  env.cardEl.hidden = false;
  env.cardEl.classList.add("open");
  env.cardScroll.innerHTML = env.window.SalishRecon.render(spec);
  const slotBefore = env.cardScroll.querySelector("[data-rb-alerts-slot]");
  assert.ok(slotBefore, "Recon-A card renders [data-rb-alerts-slot] inside .rb-a-warnings");

  env.window.dispatchEvent(new env.window.CustomEvent("salish:card", { detail: { lat: twanoh.lat, lon: twanoh.lon, el: env.cardEl, isMarine: true } }));
  assert.equal(slotBefore.hidden, false, "onCard unhides [data-rb-alerts-slot]");
  const mountedAlerts = slotBefore.querySelector("[data-rb-alerts]");
  assert.ok(mountedAlerts, "weather.js onCard mounts [data-rb-alerts] inside [data-rb-alerts-slot]");
  const fullHtml = env.cardScroll.innerHTML;
  assert.ok(fullHtml.indexOf("data-rb-alerts=") < fullHtml.indexOf("data-rb-media="), "Mounted NWS alerts stay strictly BEFORE photo/media");

  // 17b. Escape over #waters .wl-sheet (with #card closed) closes Conditions first and restores .wl-sheet scrollTop & focus
  env.cardEl.hidden = true;
  env.cardEl.classList.remove("open");
  env.window.SalishConditionsA.mount();
  env.window.SalishWaters.open("lake-washington");
  env.flushRaf();
  const sheet = env.document.getElementById("waters").querySelector(".wl-sheet");
  assert.equal(sheet.hidden, false);
  sheet.scrollTop = 190;
  const sheetCondBtn = sheet.querySelector("[data-rb-open-conditions]");
  assert.ok(sheetCondBtn, ".wl-sheet has View conditions CTA");
  sheetCondBtn.focus();
  sheetCondBtn.click();

  assert.equal(env.document.getElementById("stCondPanel").hidden, false, "Conditions opens from .wl-sheet");
  sheet.scrollTop = 0;

  // First Escape closes Conditions ONLY, keeping .wl-sheet open and restoring scrollTop=190 & focus
  env.document.dispatchEvent({ type: "keydown", key: "Escape" });
  assert.equal(env.document.getElementById("stCondPanel").hidden, true, "1st Escape closes #stCondPanel");
  assert.equal(sheet.hidden, false, "1st Escape keeps #waters .wl-sheet open");
  assert.equal(sheet.scrollTop, 190, "1st Escape / Back restores .wl-sheet.scrollTop");
  assert.equal(env.document.activeElement, sheetCondBtn, "1st Escape restores focus to .wl-sheet triggering button");
});

// ===========================================================================
// 16. Zero map cartography / layer / camera / forbidden-file diff (historical Plan A + active reviewed Alpha)
// ===========================================================================
test("16. Zero map cartography, layer, camera, snapMetrics, or forbidden-file diff vs base 4c1e9b07", () => {
  const PLAN_A_HEAD = "9eac005207519b8fba3cc67d13fbede2a4eb71e8";

  // 16A. Historical Plan A range (BASE_COMMIT .. PLAN_A_HEAD): preserve ALL original negative checks verbatim.
  const allowedModified = new Set([
    "scripts/fetch_emergency_rules.py",
    "site/app.js",
    "site/data/wa_counties.geojson",
    "site/emergency.js",
    "site/places.js",
    "site/recon-reader.css",
    "site/recon.js",
    "site/waters.js",
    "site/weather.js",
    "tests/test_st29_recon_01_a.mjs"
  ]);
  const histChanged = git(["diff", "--name-only", BASE_COMMIT, PLAN_A_HEAD]).split(/\r?\n/).filter(Boolean);
  for (const f of histChanged) {
    assert.ok(allowedModified.has(f), `Unexpected modified file outside historical PLAN-A allowlist: ${f}`);
  }

  for (const forbidden of [
    "site/sw.js", "site/config.js", "site/map-modes.js", "site/map-intent.js",
    "site/nav.js", "site/trip-pair.js", "site/lake-trips.js", "site/overlays.js",
    "site/home.js", "site/map.html"
  ]) {
    assert.equal(git(["diff", BASE_COMMIT, PLAN_A_HEAD, "--", forbidden]).trim(), "", `Historical PLAN-A forbidden file must be untouched: ${forbidden}`);
  }

  const appDiff = git(["diff", "-U0", BASE_COMMIT, "--", "site/app.js"]);
  const touchedLines = appDiff
    .split(/\r?\n/)
    .filter((ln) => (ln.startsWith("+") || ln.startsWith("-")) && !ln.startsWith("+++") && !ln.startsWith("---"));

  const forbiddenPatterns = [
    /\bCHART_EXPORT\b/,
    /\bCHART_DP\b/,
    /\bCHART_PAINT\b/,
    /\bsnapMetrics\b/,
    /\baddSource\s*\(/,
    /\baddLayer\s*\(/,
    /\bsetLayoutProperty\s*\(/,
    /\bsetPaintProperty\s*\(/,
    /\bflyTo\s*\(/,
    /\bfitBounds\s*\(/,
    /\bmaxBounds\b/,
    /\bSalishTides-preview\.html\b/
  ];
  for (const ln of touchedLines) {
    for (const re of forbiddenPatterns) {
      assert.doesNotMatch(ln, re, `site/app.js diff through live tree must not touch map cartography/layers/camera (${re}): ${ln}`);
    }
  }

  // 16B. Active reviewed Alpha paths (PLAN_A_HEAD .. current tree): explicit static reviewed list + hard forbidden locks.
  const reviewedAlphaPaths = new Set([
    ".github/workflows/checks.yml",
    "scripts/directory_clicks.py",
    "scripts/fetch_emergency_rules.py",
    "scripts/test_activity_scope.mjs",
    "scripts/test_lake_profile.mjs",
    "scripts/test_nav.mjs",
    "scripts/test_recon_access_and_freshwater.mjs",
    "scripts/test_scrub_s3_focus_ring.mjs",
    "scripts/test_stocked_search_type.mjs",
    "scripts/test_tokens.mjs",
    "scripts/test_weather_planned_alerts.mjs",
    "site/app.css",
    "site/app.js",
    "site/book-v22.css",
    "site/book-v22.js",
    "site/book.html",
    "site/charters.html",
    "site/conditions.js",
    "site/data/troll_zones.geojson",
    "site/depth.js",
    "site/discover.css",
    "site/discover.js",
    "site/emergency.js",
    "site/fetch.js",
    "site/fonts/source-serif-4-var.woff2",
    "site/gear.html",
    "site/gps.css",
    "site/gps.js",
    "site/hotspots.js",
    "site/map-modes.css",
    "site/map.html",
    "site/nav.js",
    "site/overlays.js",
    "site/polish.css",
    "site/privacy.html",
    "site/read.html",
    "site/recon-reader.css",
    "site/recon.js",
    "site/stocking.js",
    "site/sw.js",
    "site/tap.js",
    "site/terms.html",
    "site/tokens.css",
    "site/verdict.js",
    "site/waters.js",
    "site/weather.js",
    "tests/st29_587a_nav_companion.py",
    "tests/test_alpha_full_01.mjs",
    "tests/test_closure_overlay_contrast.mjs",
    "tests/test_r3_s1_sw.mjs",
    "tests/test_st29_289_e603.mjs",
    "tests/test_st29_289_r3_acceptance.mjs",
    "tests/test_st29_587a_regression.mjs",
    "tests/test_st29_recon_01_a.mjs",
    "tests/test_step2d_live_gate.mjs"
  ]);
  const activeChanged = git(["diff", "--name-only", PLAN_A_HEAD]).split(/\r?\n/).filter(Boolean);
  for (const f of activeChanged) {
    assert.ok(reviewedAlphaPaths.has(f), `Unexpected modified file outside explicit reviewed Alpha paths: ${f}`);
  }
  for (const sealed of [
    "data/derbies/winners.json",
    "site/data/derbies/winners.json",
    "scripts/check_data.py",
    "tests/test_youth_privacy_guard.py",
    "tests/test_youth_privacy_sw_ui.mjs",
    "site/config.js",
    "site/map-modes.js",
    "site/map-intent.js",
    "site/trip-pair.js",
    "site/lake-trips.js",
    "site/home.js",
    "site/loader.js",
    "site/vendor/pmtiles.js"
  ]) {
    assert.equal(git(["diff", PLAN_A_HEAD, "--", sealed]).trim(), "", `Sealed/immutable file must remain untouched: ${sealed}`);
  }
  assert.equal(
    git(["rev-parse", `${PLAN_A_HEAD}:site/overlays.js`]).trim(),
    "82a84c9c4f3a32cb0bc862a95fcff294a76dd7cd",
    "Plan A original site/overlays.js blob ID must match expected original"
  );
  assert.equal(
    git(["rev-parse", `${PLAN_A_HEAD}:site/fetch.js`]).trim(),
    "b1741a9249a79a0e2d8825c10788d1aa6107100f",
    "Plan A original site/fetch.js blob ID must match expected original"
  );
  assert.equal(
    git(["hash-object", "--path=site/overlays.js", "site/overlays.js"]).trim(),
    "1109c5b2da98f959b50dc5c836989eef0b75adce",
    "Working-tree site/overlays.js must match strict pinned blob ID"
  );
  assert.equal(
    git(["hash-object", "--path=site/fetch.js", "site/fetch.js"]).trim(),
    "36f617332fdb53fccfae65c4cf62762f865fbf0a",
    "Working-tree site/fetch.js must match strict pinned blob ID"
  );
});
