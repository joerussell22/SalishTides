// Specialist B — Independent Coverage & Destination Test for ALL 54 Inland Waters
// Verifies all 54 waters (18 lakes + 36 rivers) in <site>/data/waters.json against
// <site>/data/rigs.json through <site>/waters.js, <site>/recon.js, and <site>/rigs.js.
//
// Run from the repo with node --test scripts/test_freshwater_rigs_53.mjs
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import vm from "node:vm";
import { fileURLToPath } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const DEFAULT_SITE_DIR = path.resolve(HERE, "..", "site");

function parseSiteDir(argv) {
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "--site" && i + 1 < argv.length) {
      return path.resolve(process.cwd(), argv[i + 1]);
    }
    if (arg.startsWith("--site=")) {
      return path.resolve(process.cwd(), arg.slice("--site=".length));
    }
  }
  if (process.env.SITE_DIR) {
    return path.resolve(process.cwd(), process.env.SITE_DIR);
  }
  return DEFAULT_SITE_DIR;
}

const SITE_DIR = parseSiteDir(process.argv.slice(2));

const watersJsonPath = path.join(SITE_DIR, "data", "waters.json");
const rigsJsonPath = path.join(SITE_DIR, "data", "rigs.json");
const watersJsPath = path.join(SITE_DIR, "waters.js");
const reconJsPath = path.join(SITE_DIR, "recon.js");
const rigsJsPath = path.join(SITE_DIR, "rigs.js");

for (const p of [watersJsonPath, rigsJsonPath, watersJsPath, reconJsPath, rigsJsPath]) {
  assert.ok(fs.existsSync(p), `Required site file not found: ${p}`);
}

const watersDoc = JSON.parse(fs.readFileSync(watersJsonPath, "utf8"));
const rigsDoc = JSON.parse(fs.readFileSync(rigsJsonPath, "utf8"));
const watersSrc = fs.readFileSync(watersJsPath, "utf8");
const reconSrc = fs.readFileSync(reconJsPath, "utf8");
const rigsSrc = fs.readFileSync(rigsJsPath, "utf8");

const ALL_WATERS = watersDoc.waters || [];
const ALL_RIGS = rigsDoc.items || [];
const RIGS_BY_ID = new Map(ALL_RIGS.map((r) => [r.id, r]));

// Independently derive supported freshwater rig lessons purely from primary data:
// waters.json (type, species, runs) x rigs.json (id, name, kind, water, for).
function isFreshwaterCompatible(rig) {
  return (
    !!rig &&
    rig.kind !== "knot" &&
    Array.isArray(rig.water) &&
    rig.water.some((w) => w === "lake" || w === "river")
  );
}

function isSaltwaterOnly(rig) {
  return (
    !!rig &&
    Array.isArray(rig.water) &&
    rig.water.length > 0 &&
    rig.water.every((w) => w === "salt")
  );
}

function waterTargetSpecies(water) {
  const fromSpecies = Array.isArray(water.species) ? water.species : [];
  const fromRuns = Array.isArray(water.runs) ? water.runs.map((r) => r.species).filter(Boolean) : [];
  return [...new Set([...fromSpecies, ...fromRuns])];
}

function supportedFreshwaterRigsFor(water) {
  const targets = waterTargetSpecies(water);
  return ALL_RIGS.filter((r) => {
    if (!isFreshwaterCompatible(r)) return false;
    if (!r.water.includes(water.type)) return false;
    return Array.isArray(r.for) && r.for.some((sp) => targets.includes(sp));
  });
}

const EXPECTED_SUPPORTED = ALL_WATERS.filter((w) => supportedFreshwaterRigsFor(w).length > 0);
const EXPECTED_UNSUPPORTED = ALL_WATERS.filter((w) => supportedFreshwaterRigsFor(w).length === 0);

// Closure / viewing / tribal waters whose status must NEVER claim "In now:" as legal open status
// or emit green .rb-answer.active.
const RESTRICTED_WATER_IDS = [
  "chico-creek",
  "elwha-river",
  "deschutes-river",
  "kennedy-creek",
  "nisqually-river",
  "quinault-river"
];

// ---------- HTML & DOM helpers ----------
function stripTags(html) {
  return String(html || "")
    .replace(/<[^>]+>/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/\s+/g, " ")
    .trim();
}

function parseAttrs(attrText) {
  const attrs = {};
  const re = /([a-zA-Z0-9_:-]+)(?:\s*=\s*"([^"]*)"|\s*=\s*'([^']*)')?/g;
  let m;
  while ((m = re.exec(attrText)) !== null) {
    attrs[m[1].toLowerCase()] = m[2] !== undefined ? m[2] : (m[3] !== undefined ? m[3] : "");
  }
  return attrs;
}

function extractRigElements(html) {
  const out = [];
  const re = /<(button|a)\b([^>]*)>([\s\S]*?)<\/\1>/gi;
  let m;
  while ((m = re.exec(html)) !== null) {
    const attrs = parseAttrs(m[2]);
    const classes = (attrs.class || "").split(/\s+/).filter(Boolean);
    const rigId = attrs["data-rb-rig"] || attrs["data-rig"] || "";
    const isPick = classes.includes("rb-rig-pick");
    if (rigId || isPick) {
      out.push({
        tag: m[1].toLowerCase(),
        attrs,
        classes,
        isPick,
        rigId,
        attrName: attrs["data-rb-rig"] ? "data-rb-rig" : (attrs["data-rig"] ? "data-rig" : ""),
        text: stripTags(m[3]),
        index: m.index
      });
    }
  }
  return out;
}

function extractAnswerBlock(html) {
  const m = /<p\b([^>]*\bdata-rb-answer\b[^>]*)>([\s\S]*?)<\/p>/i.exec(html);
  if (!m) return { found: false, classes: [], text: "" };
  const attrs = parseAttrs(m[1]);
  return {
    found: true,
    classes: (attrs.class || "").split(/\s+/).filter(Boolean),
    text: stripTags(m[2])
  };
}

function extractSuggestedRigSlotHtml(html) {
  const idx = html.indexOf("Suggested rig");
  if (idx < 0) return "";
  const after = html.slice(idx);
  const foldIdx = after.indexOf("<details");
  const endIdx = foldIdx >= 0 ? foldIdx : after.indexOf("</div></div>");
  return endIdx >= 0 ? after.slice(0, endIdx) : after.slice(0, 400);
}

function getDirLinks(html) {
  const re = /<a\b([^>]*href="https:\/\/www\.google\.com\/maps\/dir\/[^"]*"[^>]*)>([\s\S]*?)<\/a>/gi;
  const out = [];
  let m;
  while ((m = re.exec(html)) !== null) {
    const attrs = parseAttrs(m[1]);
    const classes = (attrs.class || "").split(/\s+/).filter(Boolean);
    out.push({ attrs, classes, text: stripTags(m[2]), isPrimary: classes.includes("go") });
  }
  return out;
}

// ---------- Deterministic Date + VM Sandbox ----------
function makeFixedDate(iso) {
  const fixedMs = Date.parse(iso);
  return class FixedDate extends Date {
    constructor(...args) {
      if (args.length === 0) super(fixedMs);
      else super(...args);
    }
    static now() {
      return fixedMs;
    }
  };
}

function makeStubElement(tag = "div") {
  const cls = new Set();
  const attrs = new Map();
  const listeners = new Map();
  const el = {
    tagName: String(tag).toUpperCase(),
    id: "",
    className: "",
    hidden: false,
    innerHTML: "",
    textContent: "",
    value: "",
    scrollTop: 0,
    style: {},
    children: [],
    dataset: {},
    isConnected: true,
    classList: {
      add(...xs) { xs.forEach((x) => cls.add(x)); },
      remove(...xs) { xs.forEach((x) => cls.delete(x)); },
      toggle(x, f) {
        const on = f === undefined ? !cls.has(x) : !!f;
        if (on) cls.add(x); else cls.delete(x);
        return on;
      },
      contains: (x) => cls.has(x)
    },
    setAttribute(k, v) { attrs.set(String(k), String(v)); },
    getAttribute(k) { return attrs.has(String(k)) ? attrs.get(String(k)) : null; },
    hasAttribute(k) { return attrs.has(String(k)); },
    removeAttribute(k) { attrs.delete(String(k)); },
    addEventListener(type, fn) {
      if (!listeners.has(type)) listeners.set(type, []);
      listeners.get(type).push(fn);
    },
    _listeners: listeners,
    appendChild(child) { this.children.push(child); return child; },
    insertBefore(child) { this.children.unshift(child); return child; },
    insertAdjacentElement() {},
    remove() { this.isConnected = false; },
    focus() {},
    contains: () => false,
    closest: () => null,
    querySelector: () => null,
    querySelectorAll: () => []
  };
  return el;
}

async function createWatersEnvironment({ isoDate = "2026-12-27T18:00:00Z", useRealRigs = false } = {}) {
  const FixedDate = makeFixedDate(isoDate);
  const nowMs = Date.parse(isoDate);
  const winListeners = new Map();
  const docListeners = new Map();
  const rigOpenCalls = [];

  const sheetStub = makeStubElement("div");
  sheetStub.hidden = true;
  const panelChildren = new Map([
    [".wl-sheet", sheetStub],
    ["input", makeStubElement("input")],
    [".rc-scroll", makeStubElement("div")],
    [".wl-close", makeStubElement("button")],
    [".wl-sum", makeStubElement("p")],
    [".rc-seg", makeStubElement("div")],
    [".wl-list", makeStubElement("div")]
  ]);

  let lastCardSpec = null;
  let lastCardHtml = "";
  let lastSheetSpec = null;
  let lastSheetHtml = "";
  let lastWiredRoot = null;
  let realRigsRootEl = null;

  const win = {
    addEventListener(type, fn) {
      if (!winListeners.has(type)) winListeners.set(type, []);
      winListeners.get(type).push(fn);
    },
    dispatchEvent(ev) {
      for (const fn of winListeners.get(ev.type) || []) fn(ev);
    },
    CustomEvent: class CustomEvent {
      constructor(type, init) {
        this.type = type;
        this.detail = init?.detail;
      }
    },
    SalishTime: { now: () => nowMs, live: () => true, onChange() {} },
    SalishOpenCard(html) {
      lastCardHtml = html;
    },
    localStorage: {
      _m: new Map(),
      getItem(k) { return this._m.has(k) ? this._m.get(k) : null; },
      setItem(k, v) { this._m.set(k, String(v)); }
    }
  };
  win.window = win;

  if (!useRealRigs) {
    win.SalishRigs = {
      open(opts) {
        rigOpenCalls.push(opts);
        return Promise.resolve();
      },
      load() {
        return Promise.resolve(rigsDoc);
      },
      isOpen() {
        return false;
      }
    };
  }

  const doc = {
    head: { appendChild() {} },
    body: {
      appendChild(el) {
        if (el && el.className === "rg") realRigsRootEl = el;
      },
      classList: { add() {}, remove() {} },
      contains: () => false
    },
    activeElement: null,
    documentElement: { dataset: {}, getAttribute: () => null },
    createElement(tag) {
      const el = makeStubElement(tag);
      el.querySelector = (sel) => {
        if (panelChildren.has(sel)) return panelChildren.get(sel);
        if (el._sub && el._sub.has(sel)) return el._sub.get(sel);
        return null;
      };
      return el;
    },
    getElementById: () => null,
    querySelector: () => null,
    querySelectorAll: () => [],
    addEventListener(type, fn) {
      if (!docListeners.has(type)) docListeners.set(type, []);
      docListeners.get(type).push(fn);
    }
  };

  const ctx = {
    window: win,
    document: doc,
    navigator: { onLine: true },
    localStorage: win.localStorage,
    URL,
    Date: FixedDate,
    Math,
    Number,
    String,
    Array,
    Object,
    RegExp,
    Promise,
    JSON,
    console,
    setTimeout: (fn) => {
      // Avoid hanging timers while keeping async callbacks non-blocking if needed
      return 0;
    },
    clearTimeout() {},
    requestAnimationFrame: (fn) => fn(),
    addEventListener: win.addEventListener.bind(win),
    fetch: async (u) => {
      const s = String(u);
      if (s.includes("waters.json")) return { ok: true, status: 200, json: async () => watersDoc };
      if (s.includes("rigs.json")) return { ok: true, status: 200, json: async () => rigsDoc };
      if (s.includes("stocking.json")) return { ok: false, status: 404, json: async () => ({}) };
      if (s.endsWith(".svg")) {
        const rel = s.replace(/^\.\//, "");
        const svgPath = path.join(SITE_DIR, rel);
        if (fs.existsSync(svgPath)) {
          return { ok: true, status: 200, text: async () => fs.readFileSync(svgPath, "utf8") };
        }
        return { ok: false, status: 404, text: async () => "" };
      }
      return { ok: false, status: 404, json: async () => ({}), text: async () => "" };
    }
  };
  vm.createContext(ctx);

  vm.runInContext(reconSrc, ctx);
  if (useRealRigs) {
    vm.runInContext(rigsSrc, ctx);
  }

  const origRender = win.SalishRecon.render;
  const origWire = win.SalishRecon.wire;
  const origOpen = win.SalishRecon.open;

  function makeWiredCardAndRoot() {
    const root = makeStubElement("div");
    root._rbWired = false;
    const nowSec = makeStubElement("section");
    nowSec.hidden = true;
    const acts = makeStubElement("div");
    const meta = makeStubElement("p");
    const fb = makeStubElement("p");
    fb.hidden = true;
    root.querySelector = (sel) => {
      if (sel === "[data-rb-fb]") return fb;
      if (sel === '[data-slot="now"]') return nowSec;
      if (sel === ".rb-acts") return acts;
      if (sel === ".rb-meta") return meta;
      if (sel === "[data-rb-wp]") return makeStubElement("button");
      return null;
    };
    const cardEl = makeStubElement("div");
    cardEl.contains = (node) => node === root;
    cardEl.querySelector = (sel) => (sel === "[data-recon-brief]" ? root : null);
    return { cardEl, root };
  }

  win.SalishRecon.open = (spec, lngLat) => {
    lastCardSpec = spec;
    lastCardHtml = origRender(spec);
    const { cardEl, root } = makeWiredCardAndRoot();
    lastWiredRoot = root;
    origWire(cardEl, spec);
    return origOpen(spec, lngLat);
  };

  win.SalishRecon.wire = (el, spec) => {
    if (el === sheetStub) {
      lastSheetSpec = spec;
      lastSheetHtml = origRender(spec);
    }
    const { cardEl, root } = makeWiredCardAndRoot();
    lastWiredRoot = root;
    return origWire(cardEl, spec);
  };

  vm.runInContext(watersSrc, ctx);
  await win.SalishWaters.ready;
  // Allow any secondary async rigs.json preload in waters.js to settle.
  await new Promise((r) => setImmediate(r));
  await new Promise((r) => setImmediate(r));

  function simulateRigClick(root, rigEl) {
    let stopped = false;
    let prevented = false;
    const target = {
      getAttribute(k) {
        return rigEl.attrs[String(k).toLowerCase()] ?? null;
      },
      hasAttribute(k) {
        return Object.prototype.hasOwnProperty.call(rigEl.attrs, String(k).toLowerCase());
      },
      closest(sel) {
        if (sel === "[data-rb-rig]" && rigEl.attrs["data-rb-rig"]) return target;
        if (sel === "[data-rig]" && rigEl.attrs["data-rig"]) return target;
        return null;
      }
    };
    const ev = {
      target,
      preventDefault() { prevented = true; },
      stopPropagation() { stopped = true; }
    };
    for (const fn of (root && root._listeners.get("click")) || []) {
      fn(ev);
      if (stopped) break;
    }
    if (!stopped) {
      for (const fn of docListeners.get("click") || []) {
        fn(ev);
        if (stopped) break;
      }
    }
    return { stopped, prevented };
  }

  return {
    win,
    doc,
    rigOpenCalls,
    openWaterCard(w) {
      lastCardSpec = null;
      lastCardHtml = "";
      lastSheetSpec = null;
      lastSheetHtml = "";
      lastWiredRoot = null;
      if (w.lat != null) {
        win.SalishWaters.openCard(w.id);
        return { mode: "card", spec: lastCardSpec, html: lastCardHtml, root: lastWiredRoot };
      }
      win.SalishWaters.openWater(w.id);
      return { mode: "sheet", spec: lastSheetSpec, html: lastSheetHtml, root: lastWiredRoot };
    },
    openWaterSheet(w) {
      lastSheetSpec = null;
      lastSheetHtml = "";
      lastWiredRoot = null;
      win.SalishWaters.openWater(w.id);
      return { mode: "sheet", spec: lastSheetSpec, html: lastSheetHtml, root: lastWiredRoot };
    },
    simulateRigClick
  };
}

// ---------- Real rigs.js destination verifier ----------
async function createRealRigsVerifier() {
  const elements = [];
  function makeRigsShell() {
    const seg = makeStubElement("div");
    seg.children = ["knots", "salt", "river"].map((tabId) => {
      const b = makeStubElement("button");
      b.setAttribute("data-tab", tabId);
      const countSpan = makeStubElement("span");
      b.querySelector = (s) => (s === ".rg-n" ? countSpan : null);
      return b;
    });
    const chips = makeStubElement("div");
    const list = makeStubElement("div");
    const listv = makeStubElement("div");
    const detail = makeStubElement("div");
    detail.hidden = true;
    const zoomBox = makeStubElement("div");
    zoomBox.clientWidth = 400;
    zoomBox.clientHeight = 300;
    zoomBox.getBoundingClientRect = () => ({ left: 0, top: 0, width: 400, height: 300 });
    const zin = makeStubElement("div");
    const zv = makeStubElement("span");
    zoomBox.querySelector = (s) => (s === ".rg-zv" ? zv : null);
    detail.querySelector = (s) => {
      if (s === ".rg-zoom") return zoomBox;
      if (s === ".rg-zin") return zin;
      if (s === ".rg-car") return null;
      return null;
    };
    const back = makeStubElement("button");
    back.hidden = true;
    const title = makeStubElement("div");
    const inner = makeStubElement("div");
    const closeX = makeStubElement("button");
    const root = makeStubElement("div");
    root.querySelector = (s) => {
      if (s === ".rg-in") return inner;
      if (s === ".rg-seg") return seg;
      if (s === ".rg-chips") return chips;
      if (s === ".rg-list") return list;
      if (s === ".rg-listv") return listv;
      if (s === ".rg-detail") return detail;
      if (s === ".rg-back") return back;
      if (s === ".rg-tt") return title;
      if (s === ".rg-x") return closeX;
      if (s === ".rg-top") return makeStubElement("div");
      return null;
    };
    root._parts = { seg, chips, list, listv, detail, back, title, inner };
    return root;
  }

  let currentShell = null;
  const win = {
    addEventListener() {},
    localStorage: { getItem: () => null, setItem() {} }
  };
  win.window = win;
  const doc = {
    activeElement: null,
    body: {
      appendChild(el) {
        elements.push(el);
      }
    },
    createElement(tag) {
      if (tag === "div") {
        currentShell = makeRigsShell();
        return currentShell;
      }
      return makeStubElement(tag);
    },
    querySelector: () => null,
    addEventListener() {}
  };
  const ctx = {
    window: win,
    document: doc,
    localStorage: win.localStorage,
    DOMParser: class {
      parseFromString() { return null; }
    },
    setTimeout: () => 0,
    clearTimeout() {},
    requestAnimationFrame: (fn) => fn(),
    addEventListener() {},
    fetch: async (u) => {
      if (String(u).includes("rigs.json")) return { ok: true, status: 200, json: async () => rigsDoc };
      return { ok: false, status: 404, text: async () => "" };
    }
  };
  vm.createContext(ctx);
  vm.runInContext(rigsSrc, ctx);

  return {
    async openAndVerify(rigId) {
      await win.SalishRigs.open({ id: rigId });
      assert.equal(win.SalishRigs.isOpen(), true, `SalishRigs must be open for ${rigId}`);
      assert.ok(currentShell, `SalishRigs shell created for ${rigId}`);
      const { listv, detail } = currentShell._parts;
      assert.equal(listv.hidden, true, `SalishRigs list view must be hidden when opening detail ${rigId}`);
      assert.equal(detail.hidden, false, `SalishRigs detail view must be visible for ${rigId}`);
      const expected = RIGS_BY_ID.get(rigId);
      assert.ok(expected, `Rig ${rigId} must exist in data/rigs.json`);
      const h3Match = /<h3>([\s\S]*?)<\/h3>/i.exec(detail.innerHTML);
      assert.ok(h3Match, `SalishRigs detail must render <h3> title for ${rigId}`);
      assert.equal(stripTags(h3Match[1]), expected.name, `SalishRigs detail title must match rigs.json name for ${rigId}`);
    }
  };
}

// ============================================================================
// TEST SUITE
// ============================================================================

test(`[${path.relative(process.cwd(), SITE_DIR) || SITE_DIR}] 1. Primary data audit: 54 waters (18 lakes + 36 rivers) and 33 rig lessons`, () => {
  assert.equal(ALL_WATERS.length, 54, `Expected 54 waters in waters.json, got ${ALL_WATERS.length}`);
  const lakes = ALL_WATERS.filter((w) => w.type === "lake");
  const rivers = ALL_WATERS.filter((w) => w.type === "river");
  assert.equal(lakes.length, 18, `Expected 18 lakes, got ${lakes.length}`);
  assert.equal(rivers.length, 36, `Expected 36 rivers, got ${rivers.length}`);

  for (const w of ALL_WATERS) {
    const runSp = new Set((w.runs || []).map((r) => r.species));
    const wSp = new Set(w.species || []);
    if (w.id === "ballinger-lake") {
      assert.deepEqual([...wSp].sort(), ["bass", "perch", "trout"]);
      assert.equal(runSp.size, 0, "WDFW lists species without a monthly schedule");
      assert.equal(w.coords.point, "lake center");
      assert.equal(w.accessPoint.type, "address");
      continue;
    }
    assert.deepEqual([...wSp].sort(), [...runSp].sort(), `${w.id}: w.species must match w.runs species`);
  }

  const knots = ALL_RIGS.filter((r) => r.kind === "knot");
  const saltOnly = ALL_RIGS.filter((r) => r.kind !== "knot" && isSaltwaterOnly(r));
  const fresh = ALL_RIGS.filter(isFreshwaterCompatible);
  assert.equal(knots.length, 10, `Expected 10 knots in rigs.json, got ${knots.length}`);
  assert.equal(saltOnly.length, 10, `Expected 10 saltwater-only rigs/lures, got ${saltOnly.length}`);
  assert.equal(fresh.length, 13, `Expected 13 freshwater-compatible rigs/lures, got ${fresh.length}`);

  // Independent derivation from primary data: 53 supported (17 lakes + 36 rivers), 1 unsupported (drano-lake)
  assert.equal(EXPECTED_SUPPORTED.length, 53, `Expected 53 supported inland waters, got ${EXPECTED_SUPPORTED.length}`);
  assert.deepEqual(
    EXPECTED_UNSUPPORTED.map((w) => w.id),
    ["drano-lake"],
    "Expected drano-lake to be the sole inland water with 0 matching lake rigs in rigs.json"
  );
});

test("2. All 53 supported inland waters render a valid, target-specific freshwater rig pick (card + sheet)", async (t) => {
  const env = await createWatersEnvironment({ isoDate: "2026-12-27T18:00:00Z" });
  const failures = [];
  let matchedCount = 0;

  for (const w of EXPECTED_SUPPORTED) {
    const allowed = new Set(supportedFreshwaterRigsFor(w).map((r) => r.id));
    const targets = new Set(waterTargetSpecies(w));
    const views = [env.openWaterCard(w)];
    if (w.lat != null) views.push(env.openWaterSheet(w));

    let waterOk = true;
    for (const v of views) {
      if (!v.spec || !v.html) {
        failures.push(`${w.id} (${v.mode}): failed to render Recon Card`);
        waterOk = false;
        continue;
      }
      const rigEls = extractRigElements(v.html);
      const picks = rigEls.filter((el) => el.isPick || el.attrName === "data-rig");
      const firstFoldIdx = v.html.indexOf("<details");
      const primaryPick = picks.find((el) => el.isPick && (firstFoldIdx < 0 || el.index < firstFoldIdx)) || picks[0];

      if (!primaryPick || !primaryPick.rigId) {
        failures.push(`${w.id} (${v.mode}, ${w.type}, species=[${w.species.join(",")}]): missing clickable rig pick (.rb-rig-pick / data-rb-rig / data-rig); allowed=[${[...allowed].join(",")}]`);
        waterOk = false;
        continue;
      }

      for (const el of rigEls) {
        const rid = el.rigId;
        const item = RIGS_BY_ID.get(rid);
        if (!item) {
          failures.push(`${w.id} (${v.mode}): rendered unknown rig id "${rid}" not in data/rigs.json`);
          waterOk = false;
          continue;
        }
        if (item.kind === "knot") {
          failures.push(`${w.id} (${v.mode}): rendered knot "${rid}" instead of a fishing rig/lure`);
          waterOk = false;
          continue;
        }
        if (isSaltwaterOnly(item)) {
          failures.push(`${w.id} (${v.mode}): rendered saltwater-only rig "${rid}" (water=${JSON.stringify(item.water)}) on inland ${w.type}`);
          waterOk = false;
          continue;
        }
        if (!item.water.includes(w.type)) {
          failures.push(`${w.id} (${v.mode}): rig "${rid}" water=${JSON.stringify(item.water)} does not match water type "${w.type}"`);
          waterOk = false;
          continue;
        }
        if (!item.for.some((sp) => targets.has(sp))) {
          failures.push(`${w.id} (${v.mode}): rig "${rid}" for=${JSON.stringify(item.for)} matches none of water species ${JSON.stringify(w.species)}`);
          waterOk = false;
          continue;
        }
        if (!allowed.has(rid)) {
          failures.push(`${w.id} (${v.mode}): rig "${rid}" not in independently derived supported set`);
          waterOk = false;
        }
      }

      const sugSlot = extractSuggestedRigSlotHtml(v.html);
      if (/class="rb-unknown"[^>]*>[^<]*Unknown/i.test(sugSlot)) {
        failures.push(`${w.id} (${v.mode}): Suggested rig slot still shows Unknown despite supported match`);
        waterOk = false;
      }
    }
    if (waterOk) matchedCount++;
  }

  t.diagnostic(`Supported freshwater rig coverage: ${matchedCount}/${EXPECTED_SUPPORTED.length} supported waters (${matchedCount}/${ALL_WATERS.length} total)`);
  assert.equal(
    failures.length,
    0,
    `Supported freshwater rig coverage: ${matchedCount}/${EXPECTED_SUPPORTED.length} passed (${failures.length} failure(s)):\n  - ${failures.slice(0, 20).join("\n  - ")}${failures.length > 20 ? `\n  ... and ${failures.length - 20} more` : ""}`
  );
});

test("3. Clicking every rendered rig pick invokes SalishRigs.open with exact valid id and opens real rigs.js detail", async (t) => {
  const env = await createWatersEnvironment({ isoDate: "2026-12-27T18:00:00Z" });
  const realRigs = await createRealRigsVerifier();
  const failures = [];
  const distinctRigIds = new Set();
  let clickVerified = 0;

  for (const w of EXPECTED_SUPPORTED) {
    const v = env.openWaterCard(w);
    const rigEls = extractRigElements(v.html);
    if (!rigEls.length) {
      failures.push(`${w.id}: no clickable rig element rendered to test destination`);
      continue;
    }

    let allClicksOk = true;
    for (const el of rigEls) {
      if (el.attrs["data-rb-rig"]) {
        const beforeCount = env.rigOpenCalls.length;
        env.simulateRigClick(v.root, el);
        const afterCount = env.rigOpenCalls.length;
        if (afterCount !== beforeCount + 1) {
          failures.push(`${w.id}: clicking [data-rb-rig="${el.rigId}"] invoked SalishRigs.open ${afterCount - beforeCount} time(s), expected 1`);
          allClicksOk = false;
          continue;
        }
        const callArg = env.rigOpenCalls[afterCount - 1];
        const openedId = typeof callArg === "string" ? callArg : callArg && callArg.id;
        if (openedId !== el.rigId) {
          failures.push(`${w.id}: clicking rig "${el.rigId}" opened "${openedId}" instead`);
          allClicksOk = false;
          continue;
        }
      } else if (el.attrs["data-rig"]) {
        // Verified directly through real rigs.js document [data-rig] handler semantics below
        if (!RIGS_BY_ID.has(el.rigId)) {
          failures.push(`${w.id}: [data-rig="${el.rigId}"] does not exist in data/rigs.json`);
          allClicksOk = false;
          continue;
        }
      } else {
        failures.push(`${w.id}: clickable rig pick lacks both data-rb-rig and data-rig attributes`);
        allClicksOk = false;
        continue;
      }
      if (!RIGS_BY_ID.has(el.rigId)) {
        failures.push(`${w.id}: SalishRigs.open target "${el.rigId}" does not exist in data/rigs.json`);
        allClicksOk = false;
        continue;
      }
      distinctRigIds.add(el.rigId);
    }
    if (allClicksOk) clickVerified++;
  }

  for (const rigId of distinctRigIds) {
    try {
      await realRigs.openAndVerify(rigId);
    } catch (err) {
      failures.push(`real rigs.js destination failed for "${rigId}": ${err.message}`);
    }
  }

  t.diagnostic(`Destination clicks verified: ${clickVerified}/${EXPECTED_SUPPORTED.length} supported waters, ${distinctRigIds.size} distinct rigs opened in real rigs.js`);
  assert.equal(
    failures.length,
    0,
    `Destination verification: ${clickVerified}/${EXPECTED_SUPPORTED.length} waters click-verified, ${distinctRigIds.size} distinct rigs resolved (${failures.length} failure(s)):\n  - ${failures.slice(0, 20).join("\n  - ")}${failures.length > 20 ? `\n  ... and ${failures.length - 20} more` : ""}`
  );
});

test("4. Unsupported water (drano-lake) shows clear Unknown and never fabricates/forces an unsupported rig", async () => {
  const env = await createWatersEnvironment({ isoDate: "2026-12-27T18:00:00Z" });
  for (const w of EXPECTED_UNSUPPORTED) {
    const v = env.openWaterCard(w);
    assert.ok(v.spec && v.html, `${w.id}: Recon Card rendered`);
    const rigEls = extractRigElements(v.html);
    assert.equal(
      rigEls.length,
      0,
      `${w.id} (${w.type}, species=[${w.species.join(",")}]): has 0 supported lake rigs in rigs.json, must NOT fabricate/force rig(s): ${rigEls.map((e) => e.rigId).join(", ")}`
    );
    const sugSlot = extractSuggestedRigSlotHtml(v.html);
    assert.match(
      sugSlot,
      /class="rb-unknown"[^>]*>[^<]*Unknown/i,
      `${w.id}: Suggested rig slot must clearly show Unknown`
    );
  }
});

test("5. Honesty & isolation across all 54 waters + 6 closure/viewing/tribal waters (Dec & Sep active months)", async (t) => {
  const failures = [];
  const checkDates = [
    { label: "Dec 2026", iso: "2026-12-27T18:00:00Z" },
    { label: "Sep 2026", iso: "2026-09-15T18:00:00Z" }
  ];
  const restrictedSet = new Set(RESTRICTED_WATER_IDS);

  for (const { label, iso } of checkDates) {
    const env = await createWatersEnvironment({ isoDate: iso });

    for (const w of ALL_WATERS) {
      const views = [env.openWaterCard(w)];
      if (restrictedSet.has(w.id) && w.lat != null) {
        views.push(env.openWaterSheet(w));
      }

      for (const v of views) {
        if (!v.spec || !v.html) {
          failures.push(`[${label}] ${w.id} (${v.mode}): failed to render`);
          continue;
        }

        // Marine slack / tidal current / creel / beach access isolation on ALL 53 inland waters
        if (/Next slack current|Slack current|data-tap-station|class="rb-station"|WDFW catch reports/i.test(v.html)) {
          failures.push(`[${label}] ${w.id} (${v.mode}): leaked marine slack/station/creel onto inland ${w.type}`);
        }
        if (/class="rb-access-note"/i.test(v.html)) {
          failures.push(`[${label}] ${w.id} (${v.mode}): leaked beach .rb-access-note onto inland ${w.type}`);
        }

        // Never suggest saltwater-only rigs or knots on any inland water
        for (const el of extractRigElements(v.html)) {
          const item = RIGS_BY_ID.get(el.rigId);
          if (item && (item.kind === "knot" || isSaltwaterOnly(item))) {
            failures.push(`[${label}] ${w.id} (${v.mode}): leaked forbidden rig/knot "${el.rigId}"`);
          }
        }

        // Closure / viewing / tribal contract (Chico Creek, Elwha, Deschutes, Kennedy Creek, Nisqually, Quinault)
        const banner = v.spec.when && v.spec.when.banner;
        const isRestricted = restrictedSet.has(w.id) || !!(banner && (banner.closed || v.spec.demoteDirections));
        if (isRestricted) {
          const ans = extractAnswerBlock(v.html);
          if (/\bIn now:/i.test(ans.text)) {
            failures.push(`[${label}] ${w.id} (${v.mode}): restricted water answer claims "${ans.text}" ("In now:" implies legal open status)`);
          }
          if (/\b(open now|legal to fish)\b/i.test(ans.text)) {
            failures.push(`[${label}] ${w.id} (${v.mode}): restricted water answer implies open status ("${ans.text}")`);
          }
          if (v.spec.answerTone === "active" || ans.classes.includes("active")) {
            failures.push(`[${label}] ${w.id} (${v.mode}): restricted water emitted green .rb-answer.active (answerTone="${v.spec.answerTone}", text="${ans.text}")`);
          }
          if (!banner || !/Closure & access note|Tribal & access note/i.test(banner.title || "")) {
            failures.push(`[${label}] ${w.id} (${v.mode}): restricted water missing Closure/Tribal banner`);
          }
          if (w.lat != null) {
            const dirs = getDirLinks(v.html);
            const bannerPos = v.html.indexOf('class="rb-banner');
            const actionPos = v.html.indexOf('data-rb-wp=');
            if (dirs.length || bannerPos < 0 || bannerPos >= actionPos || bannerPos !== v.html.lastIndexOf('class="rb-banner')) {
              failures.push(w.id + " " + v.mode + " must show one restriction before the waypoint, without a route to the water marker");
            }
          }
        }
      }
    }
  }

  t.diagnostic(`Honesty & isolation check across 54 waters x 2 months (Dec/Sep) + card/sheet parity on 6 restricted waters: ${failures.length} violation(s)`);
  assert.equal(
    failures.length,
    0,
    `Freshwater honesty & isolation violations (${failures.length}):\n  - ${failures.join("\n  - ")}`
  );
});
