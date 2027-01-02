// ST29-289-BOAT-01-BUILD-E603 Adversarial Acceptance & Regression Tests
// Pure Node/VM, offline, deterministic, zero browsers, SHA256-verified sibling fixtures.
// Covers:
//   E603-1. Item 1 — Privacy, product-semantics #wp= matching, passive boot preservation,
//           Book & Reader Navigation API + stMapTrail fallback, zero leaks across surfaces.
//   E603-2. Item 2 — Authoritative area metadata (all 40 shore_access.csv places incl.
//           Edmonds Pier MA 9), partial sub-areas unset, Canadian/inland unmapped, Dec 31
//           vs Jan 1 notices (Edmonds Pier, Double Bluff, Racetrack), invalid dates & Finder parity.
//   E603-3. Item 3 — Desktop keyboard filter traversal (All -> ArrowRight -> Shore focuses
//           without closing Jefferson Head -> ArrowRight -> Boat activates), Home/End/ArrowLeft,
//           .stm-waters, focusout, deliberate Shore close, preserved shorePill+ArrowRight, <15,360 B.
//   E603-4. Item 4 — Water & area before access: Puget Sound MA 8-1..13 -> #ch-salt even on
//           explicit Boat, Coast/Strait MA 1..7 + Canadian banks -> #ch-coast, inland lakes/rivers,
//           unknown marine stays #ch-salt without fabricated MA, Ballinger Primary intact.
//   E603-5. Item 5 — Opening-frame hydration (before rAF1, between rAF1 & rAF2, after rAF2)
//           for notices, beach biotoxin, wind, weather alerts, launch details; frozen & running
//           clock expiry; offline fail-closed; stale reply rejection on switch/close/reopen.
//   E603-6. Item 6 — Reproduced area=ma-* parity, duplicate-query rejection across boot/nav/home/modes,
//           ?date=2026-12-31&month=JAN & ?date_status=UNVERIFIED parity, Potholes 5-point & 6-link checks.
import test from "node:test";
import assert from "node:assert/strict";
import vm from "node:vm";
import crypto from "node:crypto";
import { existsSync, readFileSync, statSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { createRequire } from "node:module";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(__dirname, "..");
const FIXTURES = process.env.ST29_FIXTURES_DIR ? resolve(process.env.ST29_FIXTURES_DIR) : resolve(ROOT, "..", "fixtures");
const PY = process.platform === "win32" ? "python" : "python3";
const read = rel => readFileSync(resolve(ROOT, rel), "utf8");
const req = createRequire(import.meta.url);

const RSS_PATH = resolve(FIXTURES, "wdfw-emergency-rules-rss-20261229T2315Z.xml");
const WSR_20_PATH = resolve(FIXTURES, "26-20-034.htm");
const WSR_21_PATH = resolve(FIXTURES, "26-21-018.htm");
const HAS_SAVED_FIXTURES = existsSync(RSS_PATH) && existsSync(WSR_20_PATH) && existsSync(WSR_21_PATH);
const CAPTURE_ISO = "2026-12-29T23:30:00Z";
const CAPTURE_MS = Date.parse(CAPTURE_ISO);

const FINDER_INDEX = JSON.parse(read("site/data/finder.json"));
const HOTSPOTS = JSON.parse(read("site/data/hotspots.json"));
const WATERS = JSON.parse(read("site/data/waters.json"));
const PLACES = JSON.parse(read("site/data/places.geojson"));
const UNITS = JSON.parse(read("site/data/units.json"));

function sha256File(p) {
  return crypto.createHash("sha256").update(readFileSync(p)).digest("hex");
}

let cachedParsedFixtures = null;
function parseSavedFixturesOffline(nowIso = CAPTURE_ISO) {
  if (nowIso === CAPTURE_ISO && cachedParsedFixtures) return cachedParsedFixtures;
  if (process.env.ST29_REQUIRE_FIXTURES === "1") {
    assert.ok(existsSync(RSS_PATH), `Missing sibling offline fixture: ${RSS_PATH}`);
    assert.ok(existsSync(WSR_20_PATH), `Missing sibling offline fixture: ${WSR_20_PATH}`);
    assert.ok(existsSync(WSR_21_PATH), `Missing sibling offline fixture: ${WSR_21_PATH}`);
  }
  if (HAS_SAVED_FIXTURES) {
    assert.equal(sha256File(RSS_PATH), "c4726d17c4f4e7afd471a58756c30bece26b24f208dfa13b9621ab98deb4130a");
    assert.equal(sha256File(WSR_20_PATH), "60f3508c750feb51c8ec2f5eaf8c416c431e6d14f9abcd26da312b76f4fbeeef");
    assert.equal(sha256File(WSR_21_PATH), "7d77dd30723bff17ed60110ac61bf9f0a0303d9ad8a0f14eefee09814695cd51");
  }
  const py = `
import datetime as dt, json, sys
from pathlib import Path
sys.path.insert(0, str(Path(sys.argv[1]) / "scripts"))
import fetch_emergency_rules as fer
units = json.loads((Path(sys.argv[1]) / "site/data/units.json").read_text(encoding="utf-8"))["units"]
waters = [u["id"] for u in units if u["id"].startswith("water:") and "/" not in u["id"]]
now = dt.datetime.fromisoformat(sys.argv[2].replace("Z", "+00:00"))
has_saved = sys.argv[3] == "1"
if has_saved:
    raw = Path(sys.argv[4]).read_bytes()
    rows = fer.parse(raw, now, waters)
    wsr21 = fer.parse_wsr_html(Path(sys.argv[6]).read_text(encoding="utf-8"))
    wsr_records = [wsr21]
else:
    raw = (
        "<rss version='2.0'><channel><title>WDFW</title>"
        "<item><guid>26-208-137286</guid><title>Puget Sound winter recreational crab season opens Oct. 1</title>"
        "<link>https://wdfw.wa.gov/fishing/regulations/emergency-rules/26-208-137286</link>"
        "<pubDate>Tue, 29 Sep 2026 12:00:00 -0700</pubDate>"
        "<description><![CDATA[<p>Action: Opens winter recreational crabbing.</p>"
        "<p>Effective dates: Oct. 1 through Dec. 31, 2026.</p>"
        "<p>Species affected: Dungeness crab.</p>"
        "<p>Locations: Marine Areas 4 (east of the Bonilla-Tatoosh line), 5, 6, 7, 9, and 12 (north of Ayock Point).</p>]]></description></item>"
        "<item><guid>26-224-137698</guid><title>Puget Sound winter recreational crab season opens in Marine Areas 8-1 and 8-2</title>"
        "<link>https://wdfw.wa.gov/fishing/regulations/emergency-rules/26-224-137698</link>"
        "<pubDate>Fri, 09 Oct 2026 15:59:19 -0700</pubDate>"
        "<description><![CDATA[<p>Action: Opens winter recreational crabbing.</p>"
        "<p>Effective dates: Oct. 10 through Dec. 31, 2026.</p>"
        "<p>Species affected: Dungeness crab.</p>"
        "<p>Locations: Marine Areas 8-1 and 8-2.</p>]]></description></item>"
        "<item><guid>synthetic-unmapped-advisory</guid><title>[SYNTHETIC OFFLINE TEST] Unmapped advisory notice</title>"
        "<link>https://wdfw.wa.gov/fishing/regulations/emergency-rules/synthetic-unmapped-advisory</link>"
        "<pubDate>Tue, 29 Dec 2026 12:00:00 -0800</pubDate>"
        "<description><![CDATA[<p>Action: Synthetic offline advisory requiring official verification.</p>"
        "<p>Effective dates: Oct. 1, 2026 until further notice.</p>"
        "<p>Species affected: Unspecified.</p>"
        "<p>Locations: Unmapped synthetic offline test area.</p>]]></description></item>"
        "</channel></rss>"
    ).encode("utf-8")
    rows = fer.parse(raw, now, waters)
    wsr_records = fer.load_wsr_repeals()
print(json.dumps({
    "has_saved": has_saved,
    "feed": {
        "schema_version": fer.SCHEMA_VERSION,
        "generated_utc": fer.zulu(now),
        "fetched_ok_at": fer.zulu(now),
        "feed_url": fer.RSS,
        "source_url": fer.SOURCE,
        "coverage": "advisory_only",
        "status": "ok",
        "notices": rows,
        "wsr_records": wsr_records,
        "snapshot_hash": fer.fingerprint(rows),
    },
}))
`;
  const stdout = execFileSync(PY, ["-B", "-c", py, ROOT, nowIso, HAS_SAVED_FIXTURES ? "1" : "0", RSS_PATH, WSR_20_PATH, WSR_21_PATH], { encoding: "utf8" });
  const parsed = JSON.parse(stdout);
  if (nowIso === CAPTURE_ISO) cachedParsedFixtures = parsed;
  return parsed;
}

function parseCsvRows(text) {
  const rows = [];
  let row = [], cell = "", inQuotes = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (inQuotes) {
      if (ch === '"' && text[i + 1] === '"') { cell += '"'; i++; }
      else if (ch === '"') inQuotes = false;
      else cell += ch;
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ",") {
      row.push(cell);
      cell = "";
    } else if (ch === "\r") {
      continue;
    } else if (ch === "\n") {
      row.push(cell);
      if (row.some(v => v !== "")) rows.push(row);
      row = [];
      cell = "";
    } else {
      cell += ch;
    }
  }
  if (cell !== "" || row.length) {
    row.push(cell);
    if (row.some(v => v !== "")) rows.push(row);
  }
  const header = rows[0].map(h => h.replace(/^\uFEFF/, "").trim());
  return {
    header,
    records: rows.slice(1).map(r => Object.fromEntries(header.map((h, idx) => [h, (r[idx] || "").trim()])))
  };
}

function extractFunction(src, name) {
  const marker = `function ${name}(`;
  const start = src.indexOf(marker);
  assert.ok(start >= 0, `Function ${name} not found`);
  const braceStart = src.indexOf("{", start);
  assert.ok(braceStart > start, `Opening brace for ${name} not found`);
  let depth = 0;
  let quote = null;
  let lineComment = false;
  let blockComment = false;
  for (let i = braceStart; i < src.length; i++) {
    const ch = src[i];
    const next = src[i + 1];
    if (lineComment) {
      if (ch === "\n") lineComment = false;
      continue;
    }
    if (blockComment) {
      if (ch === "*" && next === "/") { blockComment = false; i++; }
      continue;
    }
    if (quote) {
      if (ch === "\\") { i++; continue; }
      if (ch === quote) quote = null;
      continue;
    }
    if (ch === "/" && next === "/") { lineComment = true; i++; continue; }
    if (ch === "/" && next === "*") { blockComment = true; i++; continue; }
    if (ch === '"' || ch === "'" || ch === "`") { quote = ch; continue; }
    if (ch === "{") depth++;
    else if (ch === "}") {
      depth--;
      if (depth === 0) return src.slice(start, i + 1);
    }
  }
  throw new Error(`Unclosed function ${name}`);
}

function deferred() {
  let resolve, reject;
  const promise = new Promise((res, rej) => { resolve = res; reject = rej; });
  return { promise, resolve, reject };
}

async function flushMicrotasks(turns = 10) {
  for (let i = 0; i < turns; i++) {
    await new Promise(r => setImmediate(r));
  }
}

function makeFakeElement(tag, doc) {
  const attrs = new Map();
  const listeners = new Map();
  const classes = new Set();
  const syncClass = () => { el.className = Array.from(classes).join(" "); };
  const el = {
    tagName: tag.toUpperCase(),
    id: "",
    type: "",
    value: "",
    textContent: "",
    hidden: false,
    disabled: false,
    tabIndex: 0,
    children: [],
    parentNode: null,
    dataset: {},
    style: {},
    _className: "",
    _innerHTML: "",
    _isRootDoc: false,
    get className() { return this._className; },
    set className(v) {
      this._className = String(v || "");
      classes.clear();
      for (const c of this._className.split(/\s+/)) if (c) classes.add(c);
    },
    classList: {
      add(...cs) { cs.forEach(c => { if (c) classes.add(c); }); syncClass(); },
      remove(...cs) { cs.forEach(c => classes.delete(c)); syncClass(); },
      contains(c) { return classes.has(c); },
      toggle(c, force) {
        const on = force === undefined ? !classes.has(c) : !!force;
        if (on) classes.add(c); else classes.delete(c);
        syncClass();
        return on;
      }
    },
    get isConnected() {
      let cur = this;
      while (cur) {
        if (cur._isRootDoc || cur === doc?.body || cur === doc?.documentElement) return true;
        cur = cur.parentNode;
      }
      return false;
    },
    contains(other) {
      let cur = other;
      while (cur) {
        if (cur === this) return true;
        cur = cur.parentNode;
      }
      return false;
    },
    set innerHTML(v) {
      this._innerHTML = String(v);
      if (this._innerHTML.includes('class="stm-l"')) {
        const span = makeFakeElement("span", doc);
        span.className = "stm-l";
        this.children.push(span);
      }
      if (this._innerHTML.includes('class="stm-s"')) {
        const span = makeFakeElement("span", doc);
        span.className = "stm-s";
        this.children.push(span);
      }
    },
    get innerHTML() { return this._innerHTML; },
    setAttribute(k, v) {
      attrs.set(k, String(v));
      if (k === "id") this.id = String(v);
      if (k === "class") this.className = String(v);
      if (k === "hidden") this.hidden = true;
      if (k.startsWith("data-")) {
        const camel = k.slice(5).replace(/-([a-z])/g, (_, c) => c.toUpperCase());
        this.dataset[camel] = String(v);
      }
    },
    getAttribute(k) { return attrs.has(k) ? attrs.get(k) : null; },
    hasAttribute(k) { return attrs.has(k); },
    removeAttribute(k) {
      attrs.delete(k);
      if (k === "hidden") this.hidden = false;
      if (k.startsWith("data-")) {
        const camel = k.slice(5).replace(/-([a-z])/g, (_, c) => c.toUpperCase());
        delete this.dataset[camel];
      }
    },
    appendChild(child) {
      child.parentNode = this;
      this.children.push(child);
      return child;
    },
    insertBefore(child, ref) {
      child.parentNode = this;
      const i = ref ? this.children.indexOf(ref) : -1;
      if (i >= 0) this.children.splice(i, 0, child);
      else this.children.push(child);
      return child;
    },
    addEventListener(type, fn) {
      if (!listeners.has(type)) listeners.set(type, []);
      listeners.get(type).push(fn);
    },
    dispatchEvent(ev) {
      ev.target = ev.target || this;
      ev.preventDefault = ev.preventDefault || (() => { ev.defaultPrevented = true; });
      for (const fn of (listeners.get(ev.type) || [])) fn(ev);
      if (ev.bubbles && this.parentNode) this.parentNode.dispatchEvent(ev);
      return !ev.defaultPrevented;
    },
    focus() { if (doc) doc.activeElement = this; },
    click() { this.dispatchEvent({ type: "click", bubbles: true }); },
    _matchesSimple(part) {
      const m = part.trim();
      if (!m) return false;
      let rest = m;
      const tagM = /^[a-z0-9]+/i.exec(rest);
      if (tagM) {
        if (this.tagName.toLowerCase() !== tagM[0].toLowerCase()) return false;
        rest = rest.slice(tagM[0].length);
      }
      while (rest.length) {
        if (rest.startsWith("#")) {
          const idM = /^#([a-zA-Z0-9_-]+)/.exec(rest);
          if (!idM || this.id !== idM[1]) return false;
          rest = rest.slice(idM[0].length);
        } else if (rest.startsWith(".")) {
          const clsM = /^\.([a-zA-Z0-9_-]+)/.exec(rest);
          if (!clsM || !this.classList.contains(clsM[1])) return false;
          rest = rest.slice(clsM[0].length);
        } else if (rest.startsWith("[")) {
          const attrM = /^\[([^=\]]+)(?:="([^"]*)")?\]/.exec(rest);
          if (!attrM) return false;
          const val = attrM[1] === "href" && this.href ? this.href : this.getAttribute(attrM[1]);
          const ok = attrM[2] === undefined ? (this.hasAttribute(attrM[1]) || (attrM[1] === "href" && !!this.href)) : val === attrM[2];
          if (!ok) return false;
          rest = rest.slice(attrM[0].length);
        } else {
          return false;
        }
      }
      return true;
    },
    querySelector(sel) { return this.querySelectorAll(sel)[0] || null; },
    querySelectorAll(sel) {
      const out = [];
      const groups = sel.split(",").map(s => s.trim()).filter(Boolean);
      const matchesChain = (node, parts) => {
        if (!node._matchesSimple(parts[parts.length - 1])) return false;
        let idx = parts.length - 2;
        let cur = node.parentNode;
        while (idx >= 0 && cur) {
          if (cur._matchesSimple && cur._matchesSimple(parts[idx])) idx--;
          cur = cur.parentNode;
        }
        return idx < 0;
      };
      const walk = node => {
        for (const c of node.children) {
          for (const g of groups) {
            const parts = g.split(/\s+/).filter(p => p && p !== ">");
            if (matchesChain(c, parts)) { out.push(c); break; }
          }
          walk(c);
        }
      };
      walk(this);
      return out;
    },
    closest(sel) {
      let cur = this;
      while (cur) {
        if (cur._matchesSimple && cur._matchesSimple(sel)) return cur;
        cur = cur.parentNode;
      }
      return null;
    }
  };
  return el;
}

function makeMapModesEnv(initialSearchAndHash, opts = {}) {
  const store = new Map(Object.entries(opts.storage || {}));
  const winListeners = new Map();
  const dispatched = [];
  const doc = {
    readyState: "complete",
    activeElement: null,
    documentElement: null,
    body: null,
    createElement(tag) { return makeFakeElement(tag, this); },
    getElementById(id) {
      if (id === "map") return mapEl;
      return findById(this.body, id);
    },
    querySelector(sel) {
      if (sel === "header.stnav") return headerEl;
      return this.body.querySelector(sel);
    },
    querySelectorAll(sel) { return this.body.querySelectorAll(sel); },
    addEventListener() {}
  };
  const findById = (node, id) => {
    if (!node) return null;
    if (node.id === id) return node;
    for (const c of node.children || []) {
      const hit = findById(c, id);
      if (hit) return hit;
    }
    return null;
  };
  doc.documentElement = makeFakeElement("html", doc);
  doc.body = makeFakeElement("body", doc);
  const headerEl = makeFakeElement("header", doc);
  headerEl.className = "stnav";
  const mapEl = makeFakeElement("div", doc);
  mapEl.id = "map";
  const clearBtn = makeFakeElement("button", doc);
  clearBtn.id = "layersClear";
  doc.body.appendChild(headerEl);
  doc.body.appendChild(mapEl);
  doc.body.appendChild(clearBtn);

  let curUrl = new URL("https://salish.test/SalishTides/map" + initialSearchAndHash);
  const historyLog = [];
  let histState = opts.initialState ?? null;
  const location = {
    get href() { return curUrl.href; },
    get origin() { return curUrl.origin; },
    get pathname() { return curUrl.pathname; },
    get search() { return curUrl.search; },
    get hash() { return curUrl.hash; }
  };
  const history = {
    get state() { return histState; },
    pushState(state, _t, url) {
      histState = state;
      if (url != null && url !== "") curUrl = new URL(url, curUrl.href);
      historyLog.push({ op: "push", state, url, search: curUrl.search, hash: curUrl.hash, href: curUrl.href });
    },
    replaceState(state, _t, url) {
      histState = state;
      if (url != null && url !== "") curUrl = new URL(url, curUrl.href);
      historyLog.push({ op: "replace", state, url, search: curUrl.search, hash: curUrl.hash, href: curUrl.href });
    }
  };
  const localStorage = {
    getItem: k => (store.has(k) ? store.get(k) : null),
    setItem: (k, v) => store.set(k, String(v)),
    removeItem: k => store.delete(k)
  };
  const window = {
    document: doc,
    location,
    history,
    localStorage,
    sessionStorage: { getItem: () => null, setItem() {}, removeItem() {} },
    performance: { getEntriesByType: () => [{ type: opts.navType || "navigate" }] },
    addEventListener(type, fn) {
      if (!winListeners.has(type)) winListeners.set(type, []);
      winListeners.get(type).push(fn);
    },
    dispatchEvent(ev) {
      dispatched.push(ev);
      for (const fn of (winListeners.get(ev.type) || [])) fn(ev);
      return true;
    }
  };
  const CustomEventCls = class { constructor(type, init) { this.type = type; this.detail = init?.detail; } };
  window.CustomEvent = CustomEventCls;
  const ctx = vm.createContext({
    window,
    self: window,
    globalThis: window,
    document: doc,
    location,
    history,
    localStorage,
    URL,
    URLSearchParams,
    CustomEvent: CustomEventCls,
    Event: class { constructor(type, init) { this.type = type; this.bubbles = !!init?.bubbles; } },
    console,
    Date: class extends Date {
      constructor(...args) { super(...(args.length ? args : [CAPTURE_MS])); }
      static now() { return CAPTURE_MS; }
    }
  });
  vm.runInContext(read("site/map-intent.js"), ctx);
  vm.runInContext(read("site/map-modes.js"), ctx);
  return { window, doc, location, history, historyLog, localStorage, dispatched };
}

function loadEmergencyStack(getNowMs, extraWin = {}, extraGlobals = {}) {
  const nowFn = typeof getNowMs === "function" ? getNowMs : () => getNowMs;
  const listeners = {};
  const docListeners = {};
  const navigatorObj = extraGlobals.navigator || { onLine: true };
  const doc = extraGlobals.document || {
    createElement: tag => makeFakeElement(tag, null),
    createTextNode: text => ({ nodeType: 3, textContent: String(text || ""), parentNode: null, children: [] }),
    head: { appendChild() {} },
    body: makeFakeElement("body", null),
    getElementById: () => null,
    addEventListener(type, fn) { (docListeners[type] ||= []).push(fn); },
    dispatchEvent(ev) { (docListeners[ev.type] || []).forEach(fn => fn(ev)); }
  };
  const win = Object.assign({
    location: new URL("https://salish.test/SalishTides/map"),
    document: doc,
    addEventListener(type, fn) { (listeners[type] ||= []).push(fn); },
    dispatchEvent(ev) { (listeners[ev.type] || []).forEach(fn => fn(ev)); }
  }, extraWin);
  class ClockDate extends Date {
    constructor(...args) { super(...(args.length ? args : [nowFn()])); }
    static now() { return nowFn(); }
  }
  const ctx = vm.createContext(Object.assign({
    window: win,
    self: win,
    globalThis: win,
    document: doc,
    location: win.location,
    navigator: navigatorObj,
    URL,
    URLSearchParams,
    Intl,
    Promise,
    AbortController,
    console,
    setTimeout,
    clearTimeout,
    setInterval,
    clearInterval,
    Date: ClockDate
  }, extraGlobals));
  const files = extraGlobals.standalone
    ? ["site/emergency.js", "site/recon.js", "site/finder-rules.js"]
    : ["site/map-intent.js", "site/emergency.js", "site/recon.js", "site/finder-rules.js"];
  for (const file of files) vm.runInContext(read(file), ctx);
  return {
    api: win.SalishEmergency,
    recon: win.SalishRecon,
    finderRules: win.SalishFinderRules,
    intentApi: win.SalishMapIntent,
    window: win,
    document: doc,
    navigator: navigatorObj
  };
}

function loadNavPlan(urlStr, opts = {}) {
  const navSrc = read("site/nav.js");
  const slice = navSrc.slice(navSrc.indexOf("// Shared trip context."));
  const curUrl = new URL(urlStr);
  const winListeners = {};
  const sess = new Map(Object.entries(opts.sessionStorage || {}));
  let histState = opts.historyState ?? null;
  const historyCalls = [];
  const history = {
    length: opts.historyLength ?? 1,
    get state() { return histState; },
    replaceState(s, t, u) {
      histState = s;
      historyCalls.push({ op: "replaceState", state: s, url: u });
    },
    pushState(s, t, u) {
      histState = s;
      historyCalls.push({ op: "pushState", state: s, url: u });
    },
    go(delta) {
      historyCalls.push({ op: "go", delta });
    }
  };
  const sessionStorage = {
    getItem: k => (sess.has(k) ? sess.get(k) : null),
    setItem: (k, v) => sess.set(k, String(v)),
    removeItem: k => sess.delete(k)
  };
  const document = {
    referrer: opts.referrer || "",
    body: makeFakeElement("body", null),
    createElement: tag => makeFakeElement(tag, null),
    createTextNode: text => ({ nodeType: 3, textContent: String(text || ""), parentNode: null, children: [] }),
    getElementById: id => (id === "map" && opts.isMap ? makeFakeElement("div", null) : id === "planArea" && opts.isHome ? makeFakeElement("select", null) : null),
    querySelector: sel => {
      if (sel.includes("#bookSpread") && opts.isBook) return makeFakeElement("div", null);
      if (sel.includes("#map") && opts.isMap) return makeFakeElement("div", null);
      if (sel.includes(".plan") && opts.isHome) return makeFakeElement("form", null);
      return null;
    },
    querySelectorAll: () => [],
    addEventListener() {}
  };
  const window = {
    location: curUrl,
    history,
    document,
    sessionStorage,
    navigation: opts.navigation,
    performance: { getEntriesByType: () => [{ type: opts.navType || "navigate" }] },
    addEventListener(type, fn) { (winListeners[type] ||= []).push(fn); },
    dispatchEvent(ev) { (winListeners[ev.type] || []).forEach(fn => fn(ev)); }
  };
  const ctx = vm.createContext({
    window, self: window, globalThis: window, document, location: curUrl, history, sessionStorage,
    performance: window.performance,
    MutationObserver: class { observe() {} disconnect() {} },
    URL, URLSearchParams, Intl, console,
    CustomEvent: class { constructor(type, o) { this.type = type; this.detail = o?.detail; } },
    Date: class extends Date {
      constructor(...a) { super(...(a.length ? a : [CAPTURE_MS])); }
      static now() { return CAPTURE_MS; }
    }
  });
  if (opts.withIntent) vm.runInContext(read("site/map-intent.js"), ctx);
  vm.runInContext(slice, ctx);
  return { SalishPlan: window.SalishPlan, window, history, historyCalls, sessionStorage };
}

// ============================================================================
// E603-1: Item 1 — Privacy, Product-Semantics #wp=, Passive Boot & Book/Reader Return
// ============================================================================
test("E603-1. Item 1: product-semantics #wp= matching, passive boot preservation, Book/Reader return (Nav API + stMapTrail + clean fallback), zero leaks", () => {
  const intentApi = req("../site/map-intent.js");
  assert.equal(typeof intentApi.needsBootSanitize, "function", "map-intent.js exports needsBootSanitize");

  // 1a. needsBootSanitize distinguishes passive extra params from active normalizations
  assert.equal(
    intentApi.needsBootSanitize("?mode=shore&target=coho&month=mar&area=point-defiance&skill=seasoned&activity=shore&lat=47.12345&lon=-122.98765"),
    false,
    "passive extra lat/lon alone must NOT trigger boot replaceState"
  );
  assert.equal(intentApi.needsBootSanitize("?date=2026-02-30"), true, "invalid date requires boot sanitize");
  assert.equal(intentApi.needsBootSanitize("?date_status=UNVERIFIED"), true, "unverified date_status requires boot sanitize");
  assert.equal(intentApi.needsBootSanitize("?water=fresh&activity=crab"), true, "mixed fresh+crab requires boot sanitize");
  assert.equal(intentApi.needsBootSanitize("?area=edmonds&area=alki"), true, "duplicate allowlisted param requires boot sanitize");

  // 1b. Passive boot with unmatched #wp=private-test + &lat=&lon= preserves browser history entry untouched
  const legacyPath = "?mode=shore&target=coho&month=mar&area=point-defiance&skill=seasoned&activity=shore&lat=47.12345&lon=-122.98765#wp=private-test";
  const passiveEnv = makeMapModesEnv(legacyPath);
  assert.equal(passiveEnv.historyLog.filter(h => h.url != null && h.url !== "").length, 0, "passive boot must NOT rewrite URL/hash");
  assert.equal(passiveEnv.location.hash, "#wp=private-test", "unmatched preexisting #wp= preserved on passive load");
  assert.ok(passiveEnv.location.search.includes("lat=47.12345"), "passive &lat= preserved until active user action");

  // Active rewrite (user clicks a filter) MUST strip #wp= and private coords
  passiveEnv.window.SalishModes.setAccess("boat");
  assert.equal(passiveEnv.location.hash, "", "active rewrite never echoes #wp= hash");
  assert.ok(!passiveEnv.location.search.includes("lat="), "active rewrite strips lat");
  assert.ok(!passiveEnv.location.search.includes("lon="), "active rewrite strips lon");

  // Reset (#layersClear -> push(true) replaceState) MUST NEVER copy #wp= into the authored URL
  const resetEnv = makeMapModesEnv(legacyPath);
  const layersClearBtn = resetEnv.doc.getElementById("layersClear");
  assert.ok(layersClearBtn, "#layersClear control exists");
  layersClearBtn.click();
  assert.equal(resetEnv.location.hash, "", "#layersClear reset must strip #wp= from replaceState URL");
  assert.ok(!resetEnv.location.search.includes("lat=") && !resetEnv.location.search.includes("lon="), "#layersClear reset strips private coords");

  // 1c. Product-semantics resolveLocalWaypointHash in app.js (zero fixture IDs)
  const appSrc = read("site/app.js");
  const resolveFnSrc = extractFunction(appSrc, "resolveLocalWaypointHash");
  assert.doesNotMatch(resolveFnSrc, /private-test|wp-secret-1/i, "resolveLocalWaypointHash must use product semantics, NEVER hardcoded fixture IDs");
  assert.match(appSrc, /resolveLocalWaypointHash\s*\(\s*location\.hash\s*\)/, "app.js gates #wp= stripping on resolveLocalWaypointHash(location.hash)");

  function runResolveWp(hash, rawStorage, nowMs = CAPTURE_MS) {
    const store = new Map();
    if (rawStorage !== undefined) store.set("st-waypoints", rawStorage);
    const ctx = vm.createContext({
      localStorage: { getItem: k => (store.has(k) ? store.get(k) : null) },
      Date: class extends Date {
        constructor(...a) { super(...(a.length ? a : [nowMs])); }
        static now() { return nowMs; }
      }
    });
    return vm.runInContext(`(() => { ${resolveFnSrc}; return resolveLocalWaypointHash(${JSON.stringify(hash)}); })()`, ctx);
  }

  // Unmatched / empty storage -> null
  assert.equal(runResolveWp("#wp=private-test", undefined), null);
  assert.equal(runResolveWp("#wp=private-test", "[]"), null);
  assert.equal(runResolveWp("#wp=%", JSON.stringify([{ id: "wp-1", lat: 47.7, lon: -122.4 }])), null);

  // Matched local saved waypoint -> returns pin (regardless of query params like ?kind=hole&spot=jefferson-head)
  const savedPinJson = JSON.stringify([{ id: "wp-secret-1", name: "Secret", lat: 47.745, lon: -122.495 }]);
  assert.ok(runResolveWp("#wp=wp-secret-1", savedPinJson), "matched local saved pin resolves non-null");
  assert.equal(runResolveWp("#wp=other-pin", savedPinJson), null, "unmatched pin returns null even when another pin is saved");

  // Corrupted / out-of-range / expired / deleted pins rejected fail-closed
  for (const bad of [
    JSON.stringify([{ id: "bad-null", lat: null, lon: -122.4 }]),
    JSON.stringify([{ id: "bad-str", lat: "", lon: -122.4 }]),
    JSON.stringify([{ id: "bad-lat", lat: 99, lon: -122.4 }]),
    JSON.stringify([{ id: "bad-lon", lat: 47.7, lon: -181 }]),
    JSON.stringify([{ id: "expired-1", lat: 47.7, lon: -122.4, expiresAt: CAPTURE_MS - 1000 }]),
    JSON.stringify([{ id: "expired-2", lat: 47.7, lon: -122.4, expires_utc: new Date(CAPTURE_MS - 1000).toISOString() }]),
    "{broken-json",
    JSON.stringify({ id: "not-array", lat: 47.7, lon: -122.4 })
  ]) {
    const idMatch = /"id":"([^"]+)"/.exec(bad);
    assert.equal(runResolveWp("#wp=" + (idMatch ? idMatch[1] : "x"), bad), null, `corrupted/expired rejected: ${bad}`);
  }

  // discover.js readWps strict numeric/bounds validation
  const discoverSrc = read("site/discover.js");
  assert.match(discoverSrc, /Number\.isFinite/, "discover.js readWps uses Number.isFinite instead of coercive global isFinite");

  // 1d. Book & Reader bindMapReturn — Navigation API path preserves exact originating entry & Forward
  const mapEntryUrl = "https://salish.test/SalishTides/map" + legacyPath;
  const readEntryUrl = "https://salish.test/SalishTides/read.html?from_map=1&mode=shore&target=coho&month=mar&area=point-defiance&skill=seasoned&activity=shore#ch-salt";
  let traversedKey = null;
  const navApiMock = {
    currentEntry: { index: 1, key: "k-read", url: readEntryUrl },
    entries: () => [
      { index: 0, key: "k-map", url: mapEntryUrl },
      { index: 1, key: "k-read", url: readEntryUrl }
    ],
    traverseTo(key) {
      traversedKey = key;
      return { committed: Promise.resolve() };
    }
  };
  const navRead = loadNavPlan(readEntryUrl, { withIntent: true, navigation: navApiMock });
  const bk = makeFakeElement("a", null);
  navRead.SalishPlan.bindMapReturn(bk);
  assert.ok(!bk.href.includes("lat=") && !bk.href.includes("lon=") && !bk.href.includes("#wp="), `bk.href must be clean allowlisted URL, got ${bk.href}`);
  const clickEv = { type: "click", defaultPrevented: false, preventDefault() { this.defaultPrevented = true; } };
  bk.dispatchEvent(clickEv);
  assert.equal(clickEv.defaultPrevented, true, "Navigation API return prevents default link load");
  assert.equal(traversedKey, "k-map", "Navigation API traverses back to exact originating map entry (keeping Forward intact)");

  // Navigation API date parity: invalid pre-rewrite map date matches date_status=unverified on Reader; mismatched valid dates refuse traverseTo
  let unvTraversed = null;
  const navUnv = loadNavPlan("https://salish.test/SalishTides/read.html?from_map=1&date_status=unverified#ch-salt", {
    withIntent: true,
    navigation: {
      currentEntry: { index: 1, key: "k1", url: "https://salish.test/SalishTides/read.html?from_map=1&date_status=unverified#ch-salt" },
      entries: () => [
        { index: 0, key: "k0", url: "https://salish.test/SalishTides/map?date=2026-02-30" },
        { index: 1, key: "k1", url: "https://salish.test/SalishTides/read.html?from_map=1&date_status=unverified#ch-salt" }
      ],
      traverseTo(k) { unvTraversed = k; return { committed: Promise.resolve() }; }
    }
  });
  const bkUnv = makeFakeElement("a", null);
  navUnv.SalishPlan.bindMapReturn(bkUnv);
  bkUnv.dispatchEvent({ type: "click", preventDefault() {} });
  assert.equal(unvTraversed, "k0", "parseDateQuery-aligned Navigation API walk matches pre-rewrite invalid date to date_status=unverified");

  let mismatchTraversed = null;
  const navMis = loadNavPlan("https://salish.test/SalishTides/read.html?from_map=1&date=2026-12-31#ch-salt", {
    withIntent: true,
    navigation: {
      currentEntry: { index: 1, key: "k1", url: "https://salish.test/SalishTides/read.html?from_map=1&date=2026-12-31#ch-salt" },
      entries: () => [
        { index: 0, key: "k0", url: "https://salish.test/SalishTides/map?date=2027-01-01" },
        { index: 1, key: "k1", url: "https://salish.test/SalishTides/read.html?from_map=1&date=2026-12-31#ch-salt" }
      ],
      traverseTo(k) { mismatchTraversed = k; return { committed: Promise.resolve() }; }
    }
  });
  const bkMis = makeFakeElement("a", null);
  navMis.SalishPlan.bindMapReturn(bkMis);
  bkMis.dispatchEvent({ type: "click", preventDefault() {} });
  assert.equal(mismatchTraversed, null, "mismatched trip date refuses traverseTo and falls back cleanly");

  // 1e. Fallback without Navigation API: same-tab stMapTrail stamps depth while preserving state.other & zero URLs/coords
  const bookUrl = "https://salish.test/SalishTides/book.html?from_map=1&mode=shore&area=point-defiance";
  const navTrail = loadNavPlan(bookUrl, {
    isBook: true,
    historyLength: 2,
    historyState: { other: "book-tab-state" },
    referrer: "https://salish.test/SalishTides/map?mode=shore&area=point-defiance&lat=47.12345&lon=-122.98765"
  });
  assert.equal(navTrail.history.state.other, "book-tab-state", "stMapTrail preserves existing history.state keys");
  assert.ok(navTrail.history.state.stMapTrail, "same-tab arrival from /map stamps stMapTrail");
  assert.equal(navTrail.history.state.stMapTrail.depth, 1);
  const trailJson = JSON.stringify(navTrail.history.state.stMapTrail);
  assert.ok(!trailJson.includes("lat") && !trailJson.includes("lon") && !trailJson.includes("#wp") && !trailJson.includes("http"), `stMapTrail stores zero URLs/coords/hashes: ${trailJson}`);
  const bkTrail = makeFakeElement("a", null);
  navTrail.SalishPlan.bindMapReturn(bkTrail);
  const trailClick = { type: "click", defaultPrevented: false, preventDefault() { this.defaultPrevented = true; } };
  bkTrail.dispatchEvent(trailClick);
  assert.equal(trailClick.defaultPrevented, true);
  assert.ok(navTrail.historyCalls.some(c => c.op === "go" && c.delta === -1), "same-tab fallback calls history.go(-1)");

  // Missing provenance (new tab / no referrer / history.length === 1) -> clean fallback to allowlisted bk.href
  const navNoProv = loadNavPlan(bookUrl, { isBook: true, historyLength: 1, referrer: "" });
  const bkNoProv = makeFakeElement("a", null);
  navNoProv.SalishPlan.bindMapReturn(bkNoProv);
  const noProvClick = { type: "click", defaultPrevented: false, preventDefault() { this.defaultPrevented = true; } };
  bkNoProv.dispatchEvent(noProvClick);
  assert.equal(noProvClick.defaultPrevented, false, "missing provenance allows native navigation to clean bk.href");
  assert.equal(navNoProv.historyCalls.filter(c => c.op === "go").length, 0);

  // 1f. public-share.js ignores dirty page URL / #wp= / coords
  const shareWin = {
    location: new URL("https://salish.test/SalishTides/map?kind=hole&spot=jefferson-head&lat=47.745&lon=-122.495#wp=wp-secret-1"),
    SalishHotspots: { list: () => HOTSPOTS.spots }
  };
  const shareDoc = { currentScript: { src: "https://salish.test/SalishTides/public-share.js" } };
  vm.runInContext(read("site/public-share.js"), vm.createContext({ window: shareWin, document: shareDoc, URL }));
  const shared = shareWin.SalishPublicShare.marine({ kind: "hole", id: "hole:jefferson-head" });
  assert.equal(shared.url, "https://salish.test/SalishTides/map.html?kind=hole&spot=jefferson-head");
  assert.equal(shareWin.SalishPublicShare.marine({ kind: "hole", id: "hole:wp-secret-1" }), null);
});

// ============================================================================
// E603-2: Item 2 — Authoritative Area Metadata, All 40 shore_access Places & Finder Agreement
// ============================================================================
test("E603-2. Item 2: all 40 shore_access.csv places carry verified marine_area in places.geojson, Edmonds Pier + Double Bluff + Racetrack Dec 31 vs Jan 1 & Finder agreement", () => {
  const { has_saved, feed } = parseSavedFixturesOffline(CAPTURE_ISO);
  const { header, records } = parseCsvRows(read("data/shore_access.csv"));
  assert.ok(header.includes("marine_area"), "data/shore_access.csv must include marine_area column");
  const VALID_MA = /^(?:[1-9]|1[0-3]|[28]-[12])$/;

  // Verify Elliott Bay Fishing Pier preserves fishing_allowed=no and Port Hudson Jetty carries MA 9 but is not emitted
  const elliott = records.find(r => r.name === "Elliott Bay Fishing Pier");
  assert.ok(elliott, "Elliott Bay Fishing Pier exists in shore_access.csv");
  assert.equal(elliott.fishing_allowed, "no", "Elliott Bay Fishing Pier preserves fishing_allowed=no");
  const portHudson = records.find(r => r.name === "Port Hudson Jetty");
  assert.ok(portHudson && portHudson.kind === "jetty" && portHudson.marine_area === "9", "Port Hudson Jetty carries MA 9 in CSV");

  // All 40 emitted shore_access.csv places match places.geojson with exact marine_area and unset sub_area_id
  const emittedCsv = records.filter(r => ["pier", "beach", "launch"].includes(r.kind));
  assert.equal(emittedCsv.length, 40, "exactly 40 emitted shore_access.csv places");
  for (const row of emittedCsv) {
    assert.match(row.marine_area, VALID_MA, `shore_access.csv row ${row.name} has valid WA marine_area`);
    assert.ok(!row.sub_area_id, `shore_access.csv row ${row.name} leaves sub_area_id unset`);
    const match = PLACES.features.find(f => f.properties?.kind === row.kind && f.properties?.name === row.name);
    assert.ok(match, `places.geojson contains ${row.kind}:${row.name}`);
    assert.equal(match.properties.marine_area, row.marine_area, `places.geojson ${row.name} marine_area matches CSV (${row.marine_area})`);
    assert.ok(!match.properties.sub_area_id, `places.geojson ${row.name} leaves sub_area_id unset`);
  }
  assert.equal(PLACES.features.find(f => f.properties?.name === "Port Hudson Jetty"), undefined, "jetty skipped by build_places.py KINDS");

  // Every feature in places.geojson carries a valid WA marine_area (zero missing)
  const missingMa = PLACES.features.filter(f => !VALID_MA.test(String(f.properties?.marine_area || "")));
  assert.equal(missingMa.length, 0, `all places.geojson features carry authoritative marine_area; missing: ${missingMa.map(f => f.properties?.name)}`);

  // Canadian banks & inland waters remain unmapped (zero fabricated WA MA)
  for (const caId of ["constance-bank", "swiftsure-bank"]) {
    const bank = HOTSPOTS.spots.find(s => s.spot_id === caId);
    assert.ok(bank && bank.marine_area == null, `${caId} keeps marine_area null`);
  }
  assert.ok(WATERS.waters.every(w => !w.marine_area), "inland waters carry zero fabricated marine_area");

  // Edmonds Pier looked up directly from real site/data/places.geojson
  const edmondsFeat = PLACES.features.find(f => f.properties?.kind === "pier" && f.properties?.name === "Edmonds Pier");
  assert.ok(edmondsFeat, "Edmonds Pier found in places.geojson");
  assert.equal(edmondsFeat.properties.marine_area, "9", "Edmonds Pier carries MA 9 in places.geojson");
  const doubleBluff = HOTSPOTS.spots.find(s => s.spot_id === "double-bluff");
  const racetrack = HOTSPOTS.spots.find(s => s.spot_id === "racetrack");
  const tripPair = req("../site/trip-pair.js");
  const edmondsResolved = tripPair.resolve({ kind: "place", id: "pier:Edmonds Pier" }, { features: PLACES.features, spots: HOTSPOTS.spots });
  assert.equal(edmondsResolved.unit, "ma:9", "trip-pair.js resolves Edmonds Pier unit as ma:9 from places.geojson");

  // Dec 31 (active) vs Jan 1 (expired) across Edmonds Pier (MA 9), Double Bluff (MA 9), Racetrack (MA 8-2)
  for (const [day, expectActive] of [["2026-12-31", true], ["2027-01-01", false]]) {
    const { api, recon, finderRules } = loadEmergencyStack(CAPTURE_MS, {
      location: new URL(`https://salish.test/SalishTides/map?date=${day}`),
      SalishTime: { now: () => CAPTURE_MS, live: () => true }
    });
    api.setFeed(feed);

    const edmondsSpec = {
      kind: "pier", id: "pier:Edmonds Pier", name: "Edmonds Pier",
      lat: edmondsFeat.geometry.coordinates[1], lon: edmondsFeat.geometry.coordinates[0],
      marineArea: edmondsFeat.properties.marine_area, answer: "Open year-round",
      emergencyFeed: feed, baselineRules: FINDER_INDEX.rules
    };
    const edHtml = recon.render(edmondsSpec);
    const dbHtml = recon.render({
      kind: "hole", id: "hole:double-bluff", name: doubleBluff.name, lat: doubleBluff.lat, lon: doubleBluff.lon,
      marineArea: doubleBluff.marine_area, emergencyFeed: feed, baselineRules: FINDER_INDEX.rules
    });
    const rtHtml = recon.render({
      kind: "hole", id: "hole:racetrack", name: racetrack.name, lat: racetrack.lat, lon: racetrack.lon,
      marineArea: racetrack.marine_area, emergencyFeed: feed, baselineRules: FINDER_INDEX.rules
    });

    if (expectActive) {
      assert.ok(edHtml.includes('data-rb-emergency="active"'), `Edmonds Pier active on ${day}`);
      assert.ok(dbHtml.includes('data-rb-emergency="active"'), `Double Bluff active on ${day}`);
      assert.ok(rtHtml.includes('data-rb-emergency="active"'), `Racetrack MA 8-2 active on ${day}`);
      if (has_saved) {
        assert.ok(edHtml.includes("26-21-018"), "Edmonds Pier surfaces WSR 26-21-018 on Dec 31");
        assert.ok(dbHtml.includes("26-21-018"), "Double Bluff surfaces WSR 26-21-018 on Dec 31");
      }
      assert.ok(rtHtml.includes("26-224") || rtHtml.includes("8-2"), "Racetrack surfaces MA 8-2 notice on Dec 31");
    } else {
      assert.ok(!edHtml.includes('data-rb-emergency="active"'), `Edmonds Pier expired on ${day}`);
      assert.ok(!dbHtml.includes('data-rb-emergency="active"'), `Double Bluff expired on ${day}`);
      assert.ok(!rtHtml.includes('data-rb-emergency="active"'), `Racetrack expired on ${day}`);
    }

    // Missing-MA pier safety hardening: pier:* without parent marine_area_code fails closed when whole-MA notices exist
    const unmappedPierEval = api.evaluate(
      { unit_id: "pier:edmonds" },
      feed,
      { targetDate: day, freshnessNow: CAPTURE_MS, now: CAPTURE_MS }
    );
    if (expectActive) {
      assert.equal(unmappedPierEval.status, "unverified", "pier:* lacking marine_area_code fails closed rather than returning clear");
      assert.equal(unmappedPierEval.verified, false);
    }

    // Finder agreement on real Edmonds Pier + unmapped synthetic beach
    const edCandidate = {
      kind: "pier", name: "Edmonds Pier",
      lon: edmondsFeat.geometry.coordinates[0], lat: edmondsFeat.geometry.coordinates[1],
      spot: "place:pier:Edmonds Pier", unit: "ma:" + edmondsFeat.properties.marine_area,
      sub_area_id: "", pierUnit: "pier:edmonds"
    };
    assert.ok(edCandidate.unit.startsWith("ma:"), "Edmonds Pier included under Water=Salt in Finder");
    const unmappedBeach = {
      kind: "beach", name: "Unknown Unmapped Beach", lon: -122.4, lat: 47.8,
      spot: "place:beach:Unknown Unmapped Beach", unit: "", sub_area_id: "", pierUnit: ""
    };
    const drive = () => ({ minutes: 10, via: "road" });
    const report = finderRules.screen({ lon: -122.38, lat: 47.81 }, [day], "shore", 90, [edCandidate, unmappedBeach], FINDER_INDEX, feed, CAPTURE_MS, drive);
    assert.equal(report.open.length, 0, "Finder never guesses Rule-Checked Open without 4-agency proof");
    assert.equal(report.unverified, true, "Unmapped beach forces report.unverified fail-closed");

    const reportEdOnly = finderRules.screen({ lon: -122.38, lat: 47.81 }, [day], "shore", 90, [edCandidate], FINDER_INDEX, feed, CAPTURE_MS, drive);
    assert.equal(reportEdOnly.open.length, 0);
    if (expectActive) {
      const edHit = reportEdOnly.verify.find(x => x.dest.name === "Edmonds Pier");
      const activeOrExcluded = reportEdOnly.excluded > 0 || (edHit && Array.isArray(edHit.emergency?.active) && edHit.emergency.active.length > 0);
      assert.ok(activeOrExcluded, "Finder agrees with Recon that Edmonds Pier has active MA 9 notice on Dec 31");
    } else {
      const edHit = reportEdOnly.verify.find(x => x.dest.name === "Edmonds Pier");
      assert.ok(edHit, "Edmonds Pier lands in verify (not open/excluded) on Jan 1 after Dec 31 expiry");
      assert.equal(edHit.emergency?.active?.length || 0, 0, "0 active notices for Edmonds Pier on Jan 1");
    }
  }

  // Invalid / duplicate / month-conflicting / XSS dates fail closed with zero raw echo
  for (const badQ of ["?date=2026-02-30", "?date=", "?date=2026-12-31&date=2027-01-01", "?date=2026-12-31&month=nov", "?date=%3Cscript%3Ealert(1)%3C/script%3E"]) {
    const { api, recon, finderRules } = loadEmergencyStack(CAPTURE_MS, {
      location: new URL("https://salish.test/SalishTides/map" + badQ),
      SalishTime: { now: () => CAPTURE_MS, live: () => true }
    });
    api.setFeed(feed);
    const html = recon.render({
      kind: "pier", id: "pier:Edmonds Pier", name: "Edmonds Pier", lat: 47.811, lon: -122.388,
      marineArea: "9", emergencyFeed: feed, baselineRules: FINDER_INDEX.rules
    });
    assert.ok(html.includes('data-rb-emergency="unverified"'), `bad date fails closed in Recon: ${badQ}`);
    assert.ok(!html.includes("<script>") && !html.includes("2026-02-30"), `zero raw date echo: ${badQ}`);
    const navRes = loadNavPlan("https://salish.test/SalishTides/read.html?from_map=1&" + badQ.slice(1), { withIntent: true });
    assert.equal(navRes.SalishPlan.get().dateStatus, "unverified", `nav.js marks ${badQ} unverified`);
    assert.equal(navRes.SalishPlan.get().date, undefined);
    const rep = finderRules.screen({ lon: -122.38, lat: 47.81 }, ["2026-02-30"], "shore", 90, [
      { kind: "pier", name: "Edmonds Pier", lon: -122.388, lat: 47.811, spot: "place:pier:Edmonds Pier", unit: "ma:9", sub_area_id: "", pierUnit: "pier:edmonds" }
    ], FINDER_INDEX, feed, CAPTURE_MS, () => ({ minutes: 10, via: "road" }));
    assert.equal(rep.open.length, 0);
    assert.equal(rep.scheduled.length, 0);
    assert.equal(rep.unverified, true);
  }
});

// ============================================================================
// E603-3: Item 3 — Desktop Keyboard Filter Traversal, A11y & Byte Ceiling
// ============================================================================
test("E603-3. Item 3: desktop keyboard traversal All->Shore (focus only, card open)->Boat (activates), Home/End/ArrowLeft/.stm-waters/focusout, deliberate Shore close, <15,360 B", () => {
  // Hard CRLF byte ceiling
  const modesBytes = statSync(resolve(ROOT, "site/map-modes.js")).size;
  assert.ok(modesBytes < 15360, `site/map-modes.js must stay strictly < 15,360 B CRLF, got ${modesBytes} B`);

  const env = makeMapModesEnv("?date=2026-12-31&water=salt&activity=all");
  const { window, doc, location, historyLog, dispatched } = env;
  const jeff = { kind: "hole", id: "jefferson-head", water: "salt", access: ["boat"] };
  window.SalishModes.syncPlace(jeff);

  const actGrp = doc.querySelector(".stm-acts");
  const waterGrp = doc.querySelector(".stm-waters");
  const allPill = doc.querySelector('[data-activity="all"]');
  const shorePill = doc.querySelector('[data-activity="shore"]');
  const boatPill = doc.querySelector('[data-activity="boat"]');
  const clamPill = doc.querySelector('[data-activity="clam"]');
  const anyWaterPill = doc.querySelector('[data-water="any"]');
  const freshPill = doc.querySelector('[data-water="fresh"]');
  const saltPill = doc.querySelector('[data-water="salt"]');

  assert.equal(allPill.getAttribute("aria-checked"), "true");
  assert.equal(allPill.tabIndex, 0);

  // 1) All -> ArrowRight -> Shore (incompatible): FOCUS ONLY, zero activity/push, Jefferson Head intact!
  const pushesBefore = historyLog.filter(h => h.op === "push").length;
  const actsBefore = dispatched.filter(e => e.type === "salish:activity").length;
  allPill.focus();
  actGrp.dispatchEvent({ type: "keydown", key: "ArrowRight" });

  assert.equal(doc.activeElement, shorePill, "ArrowRight moves focus from All to Shore");
  assert.equal(shorePill.tabIndex, 0, "roving tabIndex moves to Shore");
  assert.equal(allPill.tabIndex, -1);
  assert.equal(shorePill.getAttribute("aria-checked"), "false", "incompatible Shore is NOT auto-checked");
  assert.equal(allPill.getAttribute("aria-checked"), "true", "All stays checked while traversing past Shore");
  assert.equal(historyLog.filter(h => h.op === "push").length, pushesBefore, "zero pushState on incompatible arrow focus");
  assert.equal(dispatched.filter(e => e.type === "salish:activity").length, actsBefore, "zero salish:activity on incompatible arrow focus");
  assert.equal(new URLSearchParams(location.search).get("spot"), "jefferson-head", "Jefferson Head stays open in URL");
  assert.equal(new URLSearchParams(location.search).get("access"), null, "access remains unchosen");
  assert.deepEqual({ ...window.SalishIntent.read().request }, { kind: "hole", id: "jefferson-head" });

  // 2) Second ArrowRight -> Boat (compatible): focuses AND activates Boat, keeps Jefferson Head!
  actGrp.dispatchEvent({ type: "keydown", key: "ArrowRight" });
  assert.equal(doc.activeElement, boatPill);
  assert.equal(boatPill.getAttribute("aria-checked"), "true");
  assert.equal(new URLSearchParams(location.search).get("spot"), "jefferson-head");
  assert.equal(new URLSearchParams(location.search).get("access"), "boat");
  assert.equal(new URLSearchParams(location.search).get("activity"), "boat");

  // 3) Home from Boat -> All (compatible): activates All while keeping Jefferson Head open
  actGrp.dispatchEvent({ type: "keydown", key: "Home" });
  assert.equal(doc.activeElement, allPill);
  assert.equal(allPill.getAttribute("aria-checked"), "true");
  assert.equal(new URLSearchParams(location.search).get("spot"), "jefferson-head");

  // 4) End from All -> Clam (incompatible): focus only, All stays checked, Jefferson Head intact
  actGrp.dispatchEvent({ type: "keydown", key: "End" });
  assert.equal(doc.activeElement, clamPill);
  assert.equal(clamPill.getAttribute("aria-checked"), "false");
  assert.equal(allPill.getAttribute("aria-checked"), "true");
  assert.equal(new URLSearchParams(location.search).get("spot"), "jefferson-head");

  // 5) ArrowLeft wrap from All -> Clam (incompatible): focus only, Jefferson Head intact
  allPill.focus();
  actGrp.dispatchEvent({ type: "keydown", key: "ArrowLeft" });
  assert.equal(doc.activeElement, clamPill);
  assert.equal(clamPill.getAttribute("aria-checked"), "false");
  assert.equal(new URLSearchParams(location.search).get("spot"), "jefferson-head");

  // 6) focusout while on uncommitted Shore restores tabIndex=0 to checked All pill
  allPill.focus();
  actGrp.dispatchEvent({ type: "keydown", key: "ArrowRight" });
  assert.equal(doc.activeElement, shorePill);
  assert.equal(shorePill.tabIndex, 0);
  actGrp.dispatchEvent({ type: "focusout", relatedTarget: null });
  assert.equal(allPill.tabIndex, 0, "focusout restores roving tabIndex=0 to checked All");
  assert.equal(shorePill.tabIndex, -1);
  assert.equal(new URLSearchParams(location.search).get("spot"), "jefferson-head");

  // 7) .stm-waters traversal: Any water -> ArrowRight -> Fresh (incompatible, focus only) -> ArrowRight -> Salt (compatible, activates)
  anyWaterPill.focus();
  waterGrp.dispatchEvent({ type: "keydown", key: "ArrowRight" });
  assert.equal(doc.activeElement, freshPill);
  assert.equal(freshPill.getAttribute("aria-checked"), "false", "Fresh is focus-only while Jefferson Head is open");
  assert.equal(new URLSearchParams(location.search).get("spot"), "jefferson-head");
  waterGrp.dispatchEvent({ type: "keydown", key: "ArrowRight" });
  assert.equal(doc.activeElement, saltPill);
  assert.equal(saltPill.getAttribute("aria-checked"), "true");
  assert.equal(new URLSearchParams(location.search).get("spot"), "jefferson-head");

  // 8) Deliberate activation of Shore via keyboard Enter DOES activate Shore and clear Jefferson Head
  allPill.focus();
  actGrp.dispatchEvent({ type: "keydown", key: "ArrowRight" });
  assert.equal(doc.activeElement, shorePill);
  actGrp.dispatchEvent({ type: "keydown", key: "Enter" });
  assert.equal(shorePill.getAttribute("aria-checked"), "true");
  assert.equal(new URLSearchParams(location.search).get("spot"), null, "deliberate Shore Enter clears incompatible Jefferson Head");
  assert.equal(new URLSearchParams(location.search).get("kind"), null);
  assert.equal(window.SalishIntent.read().request, null);

  // 9) Preserved test parity (test_st29_289_boat_01.mjs:438-451): shorePill.focus() + ArrowRight -> Boat activates
  const envPres = makeMapModesEnv("?date=2026-12-31&water=salt&activity=all");
  envPres.window.SalishModes.syncPlace(jeff);
  const pShore = envPres.doc.querySelector('[data-activity="shore"]');
  const pBoat = envPres.doc.querySelector('[data-activity="boat"]');
  pShore.focus();
  envPres.doc.querySelector(".stm-acts").dispatchEvent({ type: "keydown", key: "ArrowRight" });
  assert.equal(envPres.doc.activeElement, pBoat);
  assert.equal(pBoat.getAttribute("aria-checked"), "true");
  assert.equal(new URLSearchParams(envPres.location.search).get("spot"), "jefferson-head");
  assert.equal(new URLSearchParams(envPres.location.search).get("access"), "boat");
});

// ============================================================================
// E603-4: Item 4 — Water & Area Before Access Across All Consumers
// ============================================================================
test("E603-4. Item 4: Puget Sound MA 8-1..13 -> #ch-salt even on explicit Boat; Coast/Strait MA 1..7 + Canadian banks -> #ch-coast; inland & unknown marine; Ballinger intact", () => {
  const tripPair = req("../site/trip-pair.js");
  const boatModes = { get: () => ({ activity: "boat", water: "salt", access: "boat" }) };
  const unchosenModes = { get: () => ({ activity: "all", water: "salt" }) };

  // 1) recon.js: Puget Sound MA 8-1..13 stay #ch-salt on BOTH unchosen AND explicit Boat
  for (const modes of [unchosenModes, boatModes]) {
    const { recon } = loadEmergencyStack(CAPTURE_MS, { SalishModes: modes });
    for (const ma of ["8-1", "8-2", "9", "10", "11", "12", "13"]) {
      for (const kind of ["hole", "launch", "pier", "beach"]) {
        const html = recon.render({ kind, id: `${kind}:test-${ma}`, name: `Test MA ${ma}`, marineArea: ma, lat: 47.74, lon: -122.49 });
        assert.ok(html.includes('data-rb-chapter="salt"'), `${kind} MA ${ma} stays salt (access=${modes.get().access || "none"})`);
        assert.ok(html.includes("#ch-salt"), `${kind} MA ${ma} links to #ch-salt`);
        assert.ok(!html.includes("#ch-coast"), `${kind} MA ${ma} never links to #ch-coast`);
      }
    }
    // Coast & Strait MA 1..7 positive controls -> #ch-coast
    for (const ma of ["1", "2", "2-1", "2-2", "3", "4", "5", "6", "7"]) {
      for (const kind of ["hole", "launch"]) {
        const html = recon.render({ kind, id: `${kind}:coast-${ma}`, name: `Coast MA ${ma}`, marineArea: ma, lat: 48.3, lon: -124.6 });
        assert.ok(html.includes('data-rb-chapter="coast"'), `${kind} MA ${ma} resolves coast`);
        assert.ok(html.includes("#ch-coast"));
      }
    }
    // Canadian banks -> #ch-coast + DFO banner, zero invented WA MA
    for (const id of ["swiftsure-bank", "constance-bank"]) {
      const bank = HOTSPOTS.spots.find(s => s.spot_id === id);
      const html = recon.render({
        kind: "hole", id: "hole:" + bank.spot_id, name: bank.name, country: bank.country,
        summary: bank.summary, when: { links: bank.rules_links }, lat: bank.lat, lon: bank.lon
      });
      assert.ok(html.includes('data-rb-chapter="coast"'), `${id} resolves coast`);
      assert.ok(html.includes("#ch-coast"));
      assert.match(html, /Canadian waters/);
      assert.doesNotMatch(html, /\bMA\s+\d/, `${id} must never invent a WA MA`);
    }
    // Inland lakes & rivers -> #ch-lakes / #ch-rivers regardless of Boat mode
    const lakeHtml = recon.render({ kind: "lake", id: "water:ballinger-lake", name: "Lake Ballinger", lat: 47.78, lon: -122.33 });
    assert.ok(lakeHtml.includes('data-rb-chapter="lakes"') && lakeHtml.includes("#ch-lakes"));
    const riverHtml = recon.render({ kind: "river", id: "water:skagit-river", name: "Skagit River", lat: 48.4, lon: -122.3 });
    assert.ok(riverHtml.includes('data-rb-chapter="rivers"') && riverHtml.includes("#ch-rivers"));

    // Unknown/missing marine area -> #ch-salt without fabricating MA or promoting to coast on Boat
    const unknownHtml = recon.render({ kind: "hole", id: "hole:unknown-marine", name: "Unknown Marine", marineArea: "", lat: 47.7, lon: -122.4 });
    assert.ok(unknownHtml.includes('data-rb-chapter="salt"') && unknownHtml.includes("#ch-salt"));
    assert.doesNotMatch(unknownHtml, /\bMA\s+\d/);
  }

  // 2) recon-reader.js preserves salt chapter on explicit Boat while syncing query params
  let modeState = { activity: "all", water: "salt" };
  const rrListeners = new Map();
  const cardEl = makeFakeElement("div", null);
  cardEl.className = "rb-card";
  cardEl.setAttribute("data-recon-brief", "hole");
  const strongEl = makeFakeElement("strong", null);
  strongEl.textContent = "Puget Sound salt";
  const linkEl = makeFakeElement("a", null);
  linkEl.className = "rb-reading";
  linkEl.setAttribute("data-rb-chapter", "salt");
  linkEl.setAttribute("data-rb-base-chapter", "salt");
  linkEl.setAttribute("href", "./read.html?from_map=1#ch-salt");
  linkEl.appendChild(strongEl);
  cardEl.appendChild(linkEl);
  const rrWin = {
    location: new URL("https://salish.test/SalishTides/map?kind=hole&spot=jefferson-head&water=salt&date=2026-12-31"),
    history: { state: null, replaceState() {} },
    SalishModes: { get: () => modeState },
    SalishPlan: {
      url: dest => {
        const u = new URL(dest, "https://salish.test/SalishTides/");
        if (modeState.access) u.searchParams.set("access", modeState.access);
        if (modeState.water) u.searchParams.set("water", modeState.water);
        return "./read.html" + u.search + u.hash;
      }
    },
    addEventListener(t, fn) { (rrListeners.get(t) || rrListeners.set(t, []).get(t)).push(fn); },
    dispatchEvent(ev) { for (const fn of (rrListeners.get(ev.type) || [])) fn(ev); }
  };
  vm.runInContext(read("site/recon-reader.js"), vm.createContext({
    window: rrWin, document: { querySelectorAll: sel => (sel === ".rb-card a[data-rb-chapter]" ? [linkEl] : []), addEventListener() {} },
    location: rrWin.location, history: rrWin.history, URL, URLSearchParams, Date
  }));
  modeState = { activity: "boat", water: "salt", access: "boat" };
  rrWin.dispatchEvent({ type: "salish:activity", detail: modeState });
  assert.equal(linkEl.getAttribute("data-rb-chapter"), "salt");
  assert.equal(strongEl.textContent, "Puget Sound salt");
  assert.ok(linkEl.getAttribute("href").includes("access=boat") && linkEl.getAttribute("href").endsWith("#ch-salt"));

  // 3) trip-pair.js: Ballinger Primary intact; Jefferson Head Boat Backup stays salt; Coast MA 7 stays coast; sub-holes inherit parent MA
  const store = new Map();
  const storage = { getItem: k => store.get(k) ?? null, setItem: (k, v) => store.set(k, String(v)), removeItem: k => store.delete(k) };
  tripPair.update(storage, "primary", {
    kind: "water", id: "ballinger-lake", name: "Lake Ballinger", lesson: "lakes",
    day: "2026-12-31", filters: { activity: "rivers", water: "fresh", access: "shore" }
  });
  tripPair.update(storage, "backup", {
    kind: "hole", id: "jefferson-head", name: "Jefferson Head", unit: "ma:10", lesson: "salt",
    day: "2026-12-31", filters: { activity: "boat", water: "salt", access: "boat" }
  });
  const pair = tripPair.load(storage);
  assert.equal(pair.primary.id, "ballinger-lake");
  assert.deepEqual(pair.primary.filters, { activity: "rivers", water: "fresh", access: "shore" });
  assert.equal(pair.backup.lesson, "salt");
  assert.ok(tripPair.lessonUrl(pair.backup).endsWith("#ch-salt"));

  // Coast MA 7 hole stays coast
  const coastSaved = tripPair.update(storage, "backup", {
    kind: "hole", id: "test-ma7", name: "San Juan Hole", unit: "ma:7", lesson: "salt",
    day: "2026-12-31", filters: { activity: "boat", water: "salt", access: "boat" }
  });
  assert.equal(coastSaved.backup.lesson, "coast", "MA 7 resolves coast");
  assert.ok(tripPair.lessonUrl(coastSaved.backup).endsWith("#ch-coast"));

  // Real named Coast & Strait catalog examples from site/data/hotspots.json (MA 5, MA 6, MA 7) + Canadian banks + site/data/units.json (MA 1..4)
  const allHotspots = HOTSPOTS.spots.flatMap(s => [s].concat((s.sub_holes || []).map(sh => ({
    ...sh,
    marine_area: sh.marine_area ?? s.marine_area
  }))));
  const ma5Spots = allHotspots.filter(s => s.marine_area === "5");
  const ma6Spots = allHotspots.filter(s => s.marine_area === "6");
  const ma7Spots = allHotspots.filter(s => s.marine_area === "7");
  assert.ok(ma5Spots.length >= 2, `catalog includes real MA 5 Strait spots (got ${ma5Spots.length})`);
  assert.ok(ma6Spots.length >= 6 && ma6Spots.some(s => s.spot_id === "dallas-bank"), "catalog includes real MA 6 spots incl. dallas-bank");
  assert.ok(ma7Spots.length >= 9 && ma7Spots.some(s => s.spot_id === "center-reef") && ma7Spots.some(s => s.spot_id === "davidson-rock"), "catalog includes real MA 7 spots incl. center-reef & davidson-rock");

  for (const modes of [unchosenModes, boatModes]) {
    const { recon } = loadEmergencyStack(CAPTURE_MS, { SalishModes: modes });
    const filters = modes.get();
    for (const spot of [...ma5Spots, ...ma6Spots, ...ma7Spots]) {
      const html = recon.render({
        kind: "hole", id: "hole:" + spot.spot_id, name: spot.name,
        marineArea: spot.marine_area, lat: spot.lat, lon: spot.lon
      });
      assert.ok(html.includes('data-rb-chapter="coast"') && html.includes("#ch-coast"),
        `real catalog spot ${spot.spot_id} (MA ${spot.marine_area}) resolves #ch-coast in recon.render`);
      const resolved = tripPair.resolve({ kind: "hole", id: spot.spot_id }, { spots: HOTSPOTS.spots });
      assert.ok(resolved && resolved.unit === "ma:" + spot.marine_area, `tripPair.resolve keeps unit ma:${spot.marine_area} for ${spot.spot_id}`);
      const saved = tripPair.update(storage, "backup", {
        ...resolved, lesson: "salt", day: "2026-12-31", filters
      });
      assert.equal(saved.backup.lesson, "coast", `tripPair.update keeps coast for real spot ${spot.spot_id}`);
      assert.ok(tripPair.lessonUrl(saved.backup).endsWith("#ch-coast"), `tripPair.lessonUrl ends with #ch-coast for ${spot.spot_id}`);
    }

    // Real WA Coast MA 1..4 catalog units from site/data/units.json (Ilwaco, Westport-Ocean Shores, Willapa Bay, Grays Harbor, Lapush, Neah Bay)
    const coastUnits = UNITS.units.filter(u => u.kind === "marine_area" && /^(?:1|2(?:-[12])?|3|4)$/.test(String(u.marine_area || "")));
    assert.equal(coastUnits.length, 6, "units.json contains all 6 WA Coast MA 1..4 units");
    for (const u of coastUnits) {
      const html = recon.render({
        kind: "launch", id: "launch:" + u.name, name: u.name,
        marineArea: u.marine_area, lat: 47.0, lon: -124.2
      });
      assert.ok(html.includes('data-rb-chapter="coast"') && html.includes("#ch-coast"),
        `real MA ${u.marine_area} (${u.name}) resolves #ch-coast in recon.render`);
      const saved = tripPair.update(storage, "backup", {
        kind: "hole", id: "coast-unit-" + u.marine_area, name: u.name,
        unit: u.id, lesson: "salt", day: "2026-12-31", filters
      });
      assert.equal(saved.backup.lesson, "coast", `tripPair.update keeps coast for ${u.id} (${u.name})`);
      assert.ok(tripPair.lessonUrl(saved.backup).endsWith("#ch-coast"), `tripPair.lessonUrl ends with #ch-coast for ${u.id}`);
    }

    // Real Canadian banks (swiftsure-bank & constance-bank) across tripPair.resolve + update + lessonUrl
    for (const caId of ["swiftsure-bank", "constance-bank"]) {
      const caResolved = tripPair.resolve({ kind: "hole", id: caId }, { spots: HOTSPOTS.spots });
      assert.ok(caResolved && caResolved.unit === undefined, `${caId} resolves with no fabricated WA unit`);
      const caSaved = tripPair.update(storage, "backup", {
        ...caResolved, lesson: "coast", day: "2026-12-31", filters
      });
      assert.equal(caSaved.backup.lesson, "coast", `${caId} saves as coast`);
      assert.equal(caSaved.backup.unit, undefined, `${caId} saves without fabricated WA unit`);
      assert.ok(tripPair.lessonUrl(caSaved.backup).endsWith("#ch-coast"), `${caId} lessonUrl ends with #ch-coast`);
    }
  }

  // Unknown marine trip does not fabricate unit or promote to coast
  const unknownSaved = tripPair.update(storage, "backup", {
    kind: "hole", id: "unknown-marine", name: "Unknown Marine", lesson: "salt",
    day: "2026-12-31", filters: { activity: "boat", water: "salt", access: "boat" }
  });
  assert.equal(unknownSaved.backup.lesson, "salt");
  assert.equal(unknownSaved.backup.unit, undefined, "unknown marine does not fabricate unit");

  // Hotspot sub-holes inherit parent marine_area
  const subHole = tripPair.resolve({ kind: "hole", id: "midchannel-ebb-start" }, { spots: HOTSPOTS.spots });
  assert.ok(subHole && subHole.unit === "ma:9", "sub-hole inherits parent midchannel-bank MA 9");

  // 4) nav.js SalishPlan.url preserves #ch-salt under explicit Boat
  const navBoat = loadNavPlan("https://salish.test/SalishTides/map?water=salt&access=boat&activity=boat&date=2026-12-31", { isMap: true, withIntent: true });
  assert.ok(navBoat.SalishPlan.url("./read.html?from_map=1#ch-salt").endsWith("#ch-salt"));
});

// ============================================================================
// E603-5: Item 5 — Opening-Frame Hydration, Clock Expiry, Offline & Stale Rejection
// ============================================================================
test("E603-5. Item 5: opening-frame hydration (before rAF1, between rAF1 & rAF2, after rAF2), clock expiry, offline fail-closed & stale reply rejection", async () => {
  const { has_saved, feed } = parseSavedFixturesOffline(CAPTURE_ISO);

  function buildOpeningCard(doc, spec, openSeq, state = "opening", hasOpenClass = false) {
    const cardEl = makeFakeElement("div", doc);
    cardEl.id = "card";
    cardEl._isRootDoc = true;
    cardEl.hidden = false;
    cardEl.setAttribute("data-card-state", state);
    cardEl.setAttribute("data-card-open-seq", String(openSeq));
    if (hasOpenClass) cardEl.classList.add("open");

    const root = makeFakeElement("div", doc);
    root.className = "rb-card";
    root.setAttribute("data-recon-brief", spec.kind);
    root.setAttribute("data-rb-place-id", spec.id);

    const ans = makeFakeElement("p", doc);
    ans.setAttribute("data-rb-answer", "");
    ans.textContent = spec.answer || "Open year-round";
    const emergHost = makeFakeElement("div", doc);
    emergHost.setAttribute("data-rb-emergency-host", "");
    const biotoxin = makeFakeElement("p", doc);
    biotoxin.setAttribute("data-rb-biotoxin", "");
    biotoxin.textContent = "Check DOH shellfish safety map before harvesting.";
    const secNow = makeFakeElement("section", doc);
    secNow.setAttribute("data-slot", "now");
    secNow.hidden = true;
    const ulNow = makeFakeElement("ul", doc);
    ulNow.setAttribute("data-rb-now", "");
    secNow.appendChild(ulNow);
    const windChip = makeFakeElement("span", doc);
    windChip.setAttribute("data-rb-wind-chip", "");
    const condWind = makeFakeElement("dd", doc);
    condWind.setAttribute("data-rb-cond-wind", "");
    const secSrc = makeFakeElement("section", doc);
    secSrc.setAttribute("data-slot", "sources");
    secSrc.hidden = true;
    const det = makeFakeElement("details", doc);
    const sum = makeFakeElement("summary", doc);
    sum.textContent = "Sources (0)";
    const ulSrc = makeFakeElement("ul", doc);
    ulSrc.setAttribute("data-rb-src-list", "");
    det.appendChild(sum);
    det.appendChild(ulSrc);
    secSrc.appendChild(det);

    for (const ch of [ans, emergHost, biotoxin, secNow, windChip, condWind, secSrc]) root.appendChild(ch);
    cardEl.appendChild(root);
    return { cardEl, root, ans, emergHost, biotoxin, ulNow, condWind };
  }

  // 1) Before rAF1 (data-card-state="opening", .open ABSENT): emergency notice hydrates immediately!
  let bootDef = deferred(), rulesDef = deferred(), windDef = deferred(), shellDef = deferred();
  const mockResp = data => ({
    ok: true, status: 200, redirected: false,
    headers: { get: () => null },
    json: () => Promise.resolve(data)
  });
  let clockMs = CAPTURE_MS;
  const navObj = { onLine: true };
  const stack = loadEmergencyStack(
    () => clockMs,
    {
      location: new URL("https://salish.test/SalishTides/map?date=2026-12-31"),
      SalishTime: { now: () => clockMs, live: () => true },
      SalishWeather: { hours: () => windDef.promise },
      fetchOnce: url => (String(url).includes("shellfish.json") ? shellDef.promise : Promise.resolve(null))
    },
    {
      navigator: navObj,
      fetch: url => {
        if (String(url).includes("boot.json")) return bootDef.promise.then(mockResp);
        if (String(url).includes("emergency_rules.json")) return rulesDef.promise.then(mockResp);
        return Promise.resolve(mockResp(null));
      }
    }
  );

  const beachSpec = {
    kind: "beach", id: "beach:Picnic Point Park", name: "Picnic Point Park",
    lat: 47.8799, lon: -122.3332, marineArea: "9", answer: "Open year-round"
  };
  const c1 = buildOpeningCard(stack.document, beachSpec, 1, "opening", false);
  assert.equal(c1.cardEl.classList.contains("open"), false, ".open is absent before rAF2");
  stack.recon.wire(c1.cardEl, beachSpec);

  // Resolve emergency feed BEFORE rAF1 while .open is still false
  bootDef.resolve({ available_feeds: ["emergency_rules.json"] });
  rulesDef.resolve(feed);
  await flushMicrotasks();
  assert.ok(c1.emergHost.innerHTML.includes('data-rb-emergency="active"'), "emergency notice hydrates BEFORE rAF1 while data-card-state=opening");
  if (has_saved) assert.ok(c1.emergHost.innerHTML.includes("26-21-018"), "active WSR 26-21-018 rendered before rAF1");

  // Resolve wind & beach biotoxin BETWEEN rAF1 and rAF2 (still data-card-state="opening", .open still false!)
  windDef.resolve({
    hours: [{ t: clockMs - 600000, kt: 8, dir: 180, gust: 12 }],
    asOf: "Dec 29"
  });
  shellDef.resolve({ status: "ok", generated_utc: "2026-12-29T23:00:00Z" });
  await flushMicrotasks();
  assert.match(c1.condWind.textContent, /8 kt/, "wind hydrates between rAF1 and rAF2 while opening");
  assert.match(c1.biotoxin.textContent, /Regional data read/, "beach biotoxin hydrates between rAF1 and rAF2 while opening");

  // 2) After rAF2 (.open present, data-card-state="open") + stale reply rejection on close & switch/reopen
  c1.cardEl.classList.add("open");
  c1.cardEl.setAttribute("data-card-state", "open");

  // Close & rapid reopen to Ballinger while a stale wind/shellfish promise for Edmonds is still in flight
  const staleWind = deferred();
  const staleShell = deferred();
  stack.window.SalishWeather.hours = () => staleWind.promise;
  stack.window.fetchOnce = () => staleShell.promise;
  const edSpec = { kind: "beach", id: "beach:Double Bluff", name: "Double Bluff", lat: 47.97, lon: -122.54, marineArea: "9" };
  const cEd = buildOpeningCard(stack.document, edSpec, 10, "opening", false);
  stack.recon.wire(cEd.cardEl, edSpec);

  // Immediately close cEd (closing state + bumped open-seq)
  cEd.cardEl.classList.remove("open");
  cEd.cardEl.setAttribute("data-card-state", "closing");
  cEd.cardEl.setAttribute("data-card-open-seq", "11");
  staleWind.resolve({ hours: [{ t: clockMs - 600000, kt: 22, dir: 90 }], asOf: "Dec 29" });
  staleShell.resolve({ status: "ok", generated_utc: "2026-12-29T23:05:00Z" });
  await flushMicrotasks();
  assert.equal(cEd.condWind.textContent, "", "stale wind rejected after card entered closing state");
  assert.doesNotMatch(cEd.biotoxin.textContent, /Regional data read/, "stale biotoxin rejected after closing");

  // Rapid reopen to Lake Ballinger (openSeq=12) rejects stale reply from earlier Edmonds openSeq=10
  const freshWind = deferred();
  stack.window.SalishWeather.hours = () => freshWind.promise;
  const balSpec = { kind: "lake", id: "water:ballinger-lake", name: "Lake Ballinger", lat: 47.78, lon: -122.33 };
  const cBal = buildOpeningCard(stack.document, balSpec, 12, "opening", false);
  stack.recon.wire(cBal.cardEl, balSpec);
  freshWind.resolve({ hours: [{ t: clockMs - 600000, kt: 4, dir: 0 }], asOf: "Dec 29" });
  await flushMicrotasks();
  assert.match(cBal.condWind.textContent, /4 kt/, "reopened Ballinger hydrates with its own wind");

  // 3) Frozen & running clock expiry (Dec 31 23:59 PT -> Jan 1 00:05 PT) + >24h feed staleness + offline fail-closed
  let runMs = Date.parse("2027-01-01T07:59:00Z"); // 2026-12-31 23:59 PST
  const freshDec31Feed = Object.assign({}, feed, {
    fetched_ok_at: "2027-01-01T07:00:00Z",
    generated_utc: "2027-01-01T07:00:00Z"
  });
  const clkNav = { onLine: true };
  const clkStack = loadEmergencyStack(
    () => runMs,
    {
      location: new URL("https://salish.test/SalishTides/map"),
      SalishTime: { now: () => runMs, live: () => true }
    },
    { navigator: clkNav }
  );
  clkStack.api.setFeed(freshDec31Feed);
  const edRunSpec = { kind: "pier", id: "pier:Edmonds Pier", name: "Edmonds Pier", lat: 47.811, lon: -122.388, marineArea: "9", answer: "Open year-round" };
  const cClk = buildOpeningCard(clkStack.document, edRunSpec, 1, "open", true);
  clkStack.recon.wire(cClk.cardEl, edRunSpec);
  assert.ok(cClk.emergHost.innerHTML.includes('data-rb-emergency="active"'), "active at 2026-12-31 23:59 PT");

  // Advance running clock past midnight PT into 2027-01-01
  runMs = Date.parse("2027-01-01T08:05:00Z"); // 2027-01-01 00:05 PST
  clkStack.window.dispatchEvent({ type: "salish:time" });
  assert.ok(!cClk.emergHost.innerHTML.includes('data-rb-emergency="active"'), "Dec 31 rule expires automatically at midnight PT");

  // Advance clock > 24h past fetched_ok_at -> stale feed fails closed to unverified
  runMs = Date.parse("2027-01-02T08:10:00Z");
  clkStack.window.dispatchEvent({ type: "salish:time" });
  assert.ok(cClk.emergHost.innerHTML.includes('data-rb-emergency="unverified"'), "feed >24h old fails closed to unverified");

  // Offline event fails closed immediately
  runMs = Date.parse("2027-01-01T07:59:00Z");
  clkNav.onLine = false;
  clkStack.window.dispatchEvent({ type: "offline" });
  assert.ok(cClk.emergHost.innerHTML.includes('data-rb-emergency="unverified"'), "offline transition fails closed to unverified");

  // 4) Uncertainty preserved: MA 12 without sub_area_id stays unverified/ambiguous when sub-area notice applies
  clkNav.onLine = true;
  const ma12Opts = { targetDate: "2026-12-31", freshnessNow: Date.parse("2027-01-01T07:59:00Z"), now: Date.parse("2027-01-01T07:59:00Z") };
  const ma12Eval = clkStack.api.evaluate({ marine_area_code: "12" }, freshDec31Feed, ma12Opts);
  assert.equal(ma12Eval.verified, false, "MA 12 without sub_area_id is not verified when sub-area rule exists");
  assert.equal(ma12Eval.suppressOpen, true, "MA 12 without sub_area_id suppresses open when sub-area rule exists");
  const ma12Finder = clkStack.api.summarizeForFinder({ marine_area_code: "12" }, freshDec31Feed, ma12Opts);
  assert.equal(ma12Finder.allowOpen, false, "MA 12 without sub_area_id never allows open in Finder when sub-area rule exists");

  // 5) Lifecycle contract presence across app.js, weather.js, places.js
  const appSrc = read("site/app.js");
  assert.match(appSrc, /data-card-state/, "app.js stamps data-card-state");
  assert.match(appSrc, /data-card-open-seq/, "app.js stamps data-card-open-seq");
  assert.match(appSrc, /SalishCardLifecycle/, "app.js exposes SalishCardLifecycle");
  const wxSrc = read("site/weather.js");
  assert.match(wxSrc, /data-card-state/, "weather.js checks data-card-state");
  const placesSrc = read("site/places.js");
  assert.match(placesSrc, /data-card-state/, "places.js checks data-card-state in launch/tide updates");
  assert.match(placesSrc, /detailsReloadGen/, "places.js tracks detailsReloadGen across offline/reload");
});

// ============================================================================
// E603-6: Item 6 — area=ma-*, Duplicate Query Rejection, Date Parity & Potholes
// ============================================================================
test("E603-6. Item 6: area=ma-* parity, duplicate-query rejection across boot/nav/home/modes/start, month=JAN & date_status=UNVERIFIED parity, Potholes 5-point & 6-link checks", () => {
  const intentApi = req("../site/map-intent.js");

  // 1) area=ma-9 & area=ma-8-1 parity across map-intent.js, nav.js, home.js
  assert.equal(intentApi.parse("?area=ma-9").plan.area, "ma-9");
  assert.equal(intentApi.parse("?area=ma-8-1").plan.area, "ma-8-1");
  assert.equal(intentApi.parse("?area=ma-99").plan.area, undefined);

  const navMa9 = loadNavPlan("https://salish.test/SalishTides/map?area=ma-9", { isMap: true });
  assert.equal(navMa9.SalishPlan.get().area, "ma-9", "nav.js accepts area=ma-9");
  assert.ok(navMa9.SalishPlan.url("./read.html?from_map=1#ch-salt").includes("area=ma-9"), "nav.js preserves area=ma-9 in links");
  const navMa81 = loadNavPlan("https://salish.test/SalishTides/map?area=ma-8-1", { isMap: true });
  assert.equal(navMa81.SalishPlan.get().area, "ma-8-1", "nav.js accepts area=ma-8-1");
  const navMaBad = loadNavPlan("https://salish.test/SalishTides/map?area=ma-99", { isMap: true });
  assert.equal(navMaBad.SalishPlan.get().area, undefined, "nav.js rejects invalid area=ma-99");

  // home.js SalishHomePlan accepts ma-* and enforces single-value from_map/utm
  const homeSrc = read("site/home.js");
  const homeSlice = homeSrc.slice(homeSrc.indexOf("// The trip planner answers on Home."));
  const homeWin = {};
  vm.runInContext(homeSlice, vm.createContext({
    window: homeWin,
    document: { querySelector: () => null },
    URLSearchParams,
    Date
  }));
  assert.ok(homeWin.SalishHomePlan.planQuery("", { area: "ma-9" }).includes("area=ma-9"), "home.js planQuery accepts ma-9");
  assert.ok(homeWin.SalishHomePlan.tripQuery({ area: "ma-8-1", mode: "boat" }).includes("area=ma-8-1"), "home.js tripQuery accepts ma-8-1");
  assert.ok(!homeWin.SalishHomePlan.planQuery("?from_map=1&from_map=0", { area: "edmonds" }).includes("from_map=1"), "home.js rejects duplicate from_map");
  assert.ok(!homeWin.SalishHomePlan.planQuery("?utm=a&utm=b", { area: "edmonds" }).includes("utm="), "home.js rejects duplicate utm");

  // 2) Duplicate-query rejection across map-intent.js, map-modes.js, map-start.js, app.js
  const dupParsed = intentApi.parse("?water=fresh&water=salt&access=shore&access=boat&area=edmonds&area=kingston&overview=wa&overview=puget&raster=1&raster=0&date=2026-12-31&date=2027-01-01");
  assert.equal(dupParsed.plan.water, undefined);
  assert.equal(dupParsed.plan.access, undefined);
  assert.equal(dupParsed.plan.area, undefined);
  assert.equal(dupParsed.plan.dateStatus, "unverified");
  assert.equal(dupParsed.plan.date, undefined);

  // map-start.js rejects duplicate ?overview=wa&overview=puget
  const startSrc = read("site/map-start.js");
  const overviewFnSrc = extractFunction(startSrc, "isPlainWaOverview");
  const runOverview = search => vm.runInContext(`(() => { ${overviewFnSrc}; return isPlainWaOverview(); })()`, vm.createContext({
    location: { search }, URLSearchParams
  }));
  assert.equal(runOverview("?overview=wa"), true, "single ?overview=wa enables WA overview");
  assert.equal(runOverview("?overview=wa&overview=puget"), false, "duplicate overview rejected by map-start.js");

  // app.js onceParam & areaSlug reject duplicates
  const appSrc = read("site/app.js");
  const onceFnSrc = extractFunction(appSrc, "onceParam");
  const areaFnSrc = extractFunction(appSrc, "areaSlug");
  const areaCheck = search => vm.runInContext(`(() => { ${onceFnSrc}; ${areaFnSrc}; return areaSlug(${JSON.stringify(search)}); })()`, vm.createContext({ URLSearchParams }));
  assert.equal(areaCheck("?area=edmonds"), "edmonds");
  assert.equal(areaCheck("?area=edmonds&area=alki"), null, "app.js areaSlug rejects duplicate area");

  // map-modes.js does not re-serialize duplicate area/date on active change
  const dupEnv = makeMapModesEnv("?area=edmonds&area=alki&date=2026-12-31&date=2027-01-01");
  dupEnv.window.SalishModes.setWater("salt");
  const dupQ = new URLSearchParams(dupEnv.location.search);
  assert.equal(dupQ.getAll("area").length, 0, "map-modes.js does not re-serialize duplicate area");
  assert.equal(dupQ.getAll("date").length, 0, "map-modes.js does not re-serialize duplicate date");
  assert.equal(dupQ.get("date_status"), "unverified");

  // 3) ?date=2026-12-31&month=JAN & ?date_status=UNVERIFIED parity across all standalone parsers
  assert.equal(intentApi.parseDateQuery("?date=2026-12-31&month=JAN").state, "unverified");
  assert.equal(intentApi.parseDateQuery("?date_status=UNVERIFIED").state, "unverified");

  const navJan = loadNavPlan("https://salish.test/SalishTides/book.html?date=2026-12-31&month=JAN", { isBook: true });
  assert.equal(navJan.SalishPlan.get().dateStatus, "unverified", "nav.js standalone catches case-insensitive month=JAN conflict");
  const navUnv = loadNavPlan("https://salish.test/SalishTides/book.html?date_status=UNVERIFIED", { isBook: true });
  assert.equal(navUnv.SalishPlan.get().dateStatus, "unverified", "nav.js standalone catches uppercase date_status=UNVERIFIED");

  const standaloneStack = loadEmergencyStack(
    CAPTURE_MS,
    {
      location: new URL("https://salish.test/SalishTides/map?date_status=UNVERIFIED"),
      SalishTime: { now: () => CAPTURE_MS, live: () => true }
    },
    { standalone: true }
  );
  const stRes = standaloneStack.api.resolveTripDate(null, { useContext: true, freshnessNow: CAPTURE_MS });
  assert.equal(stRes.ok, false, "standalone emergency.js catches uppercase date_status=UNVERIFIED");
  const stReconHtml = standaloneStack.recon.render({ kind: "pier", id: "pier:Edmonds Pier", name: "Edmonds Pier", marineArea: "9", lat: 47.811, lon: -122.388 });
  assert.ok(stReconHtml.includes('data-rb-emergency="unverified"'), "standalone recon.js catches uppercase date_status=UNVERIFIED");

  const tpMod = { exports: {} };
  const tpWin = { location: new URL("https://salish.test/SalishTides/map?date_status=UNVERIFIED") };
  vm.runInContext(read("site/trip-pair.js"), vm.createContext({
    window: tpWin, module: tpMod, exports: tpMod.exports, URL, URLSearchParams, Intl, Date
  }));
  assert.equal(tpMod.exports.timing({}, null, null, CAPTURE_MS).dateStatus, "unverified", "standalone trip-pair.js catches uppercase date_status=UNVERIFIED");
  assert.match(read("site/finder.js"), /toLowerCase\s*\(\s*\)\s*===\s*["']unverified["']/i, "finder.js date_status check is case-insensitive");

  // 4) Potholes 5-point eligibility & 6 official links (reference-only, unique aria-labels)
  const pins = [], shown = [];
  let modeState = { activity: "all" };
  const map = {
    zoom: 13,
    getZoom() { return this.zoom; },
    getBounds() { return { contains: () => true }; },
    jumpTo(v) { this.zoom = v.zoom; },
    on() {},
    off() {}
  };
  class Marker {
    constructor({ element }) { this.button = element; }
    setLngLat(xy) { this.xy = xy; return this; }
    addTo() { this.button.setAttribute("aria-label", "Map marker"); pins.push(this); return this; }
    remove() {}
  }
  const ltListeners = {};
  const ltWin = {
    maplibregl: { Marker },
    SalishMapIntent: intentApi,
    SalishIntent: { read: () => ({ plan: modeState }), select() {} },
    SalishModes: { get: () => modeState, syncPlace() {} },
    addEventListener(k, f) { (ltListeners[k] ||= []).push(f); },
    removeEventListener() {},
    dispatchEvent(e) { (ltListeners[e.type] || []).forEach(fn => fn(e)); }
  };
  const ltDoc = {
    createElement: () => ({ dataset: {}, setAttribute(k, v) { this[k] = v; }, getAttribute(k) { return this[k]; }, addEventListener() {} }),
    addEventListener() {},
    removeEventListener() {}
  };
  class CustomEvent { constructor(type, { detail }) { this.type = type; this.detail = detail; } }
  vm.runInNewContext(read("site/lake-camping.js"), { window: ltWin });
  vm.runInNewContext(read("site/lake-trips.js"), { window: ltWin, document: ltDoc, CustomEvent });
  const lt = ltWin.SalishLakeTrips;
  assert.ok(lt.mount(map, (html, p) => shown.push({ html, p })));
  assert.equal(pins.length, 5, "all 5 Potholes points mounted");
  assert.ok(pins.every(m => m.button["aria-label"] && m.button["aria-label"] !== "Map marker"));
  assert.equal(new Set(pins.map(m => m.button["aria-label"])).size, 5, "all 5 Potholes pins have unique accessible names");

  const visible = st => {
    modeState = st;
    ltWin.dispatchEvent(new CustomEvent("salish:activity", { detail: st }));
    return pins.filter(m => !m.button.hidden).map(m => lt.points().find(pt => pt.lon === m.xy[0] && pt.lat === m.xy[1]).id).sort();
  };
  assert.deepEqual(visible({ activity: "rivers", water: "fresh", access: "shore" }), ["medicare-beach", "potholes-reservoir", "potholes-state-park"]);
  assert.deepEqual(visible({ activity: "rivers", water: "fresh", access: "boat" }), ["crab-creek-potholes", "glen-williams", "potholes-reservoir", "potholes-state-park"]);
  assert.deepEqual(visible({ activity: "boat", water: "salt", access: "boat" }), []);
  assert.deepEqual(visible({ activity: "crab", water: "salt" }), []);
  assert.deepEqual(visible({ activity: "clam", water: "salt" }), []);

  assert.ok(lt.open("potholes-reservoir"));
  const ltHtml = shown.at(-1).html;
  for (const link of [
    "parks.wa.gov/find-parks/state-parks/potholes-state-park",
    "washington.goingtocamp.com",
    "mardonresort.com",
    "Potholes%20Map%20-%20Full%20Color.pdf",
    "parks.wa.gov/find-activities/winter-schedule",
    "parks.wa.gov/about/news-announcements/alerts"
  ]) {
    assert.ok(ltHtml.includes(link), `Potholes official link intact: ${link}`);
  }
  assert.doesNotMatch(ltHtml, /Save trip|Save backup|trip-actions|data-rb-chapter|data-rb-share/i, "Potholes has zero Save/Backup/Lesson/Share controls");
});
