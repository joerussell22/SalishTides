import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import vm from "node:vm";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const STOCKING_SRC = fs.readFileSync(path.join(ROOT, "site", "stocking.js"), "utf8");
const NOW_ISO = "2026-12-28T18:00:00Z";
const NOW_MS = Date.parse(NOW_ISO);

function makeValidPayload(overrides = {}) {
  return Object.assign({
    generated_utc: "2026-12-28T12:00:00Z",
    status: "ok",
    days: 120,
    since: "2026-08-30",
    source_url: "https://data.wa.gov/d/6fex-3r7d",
    report_url: "https://wdfw.wa.gov/fishing/reports/stocking/trout-plants",
    plant_count: 2,
    waters: [
      {
        id: "w0",
        name: "Green Lake",
        wdfw_name: "GREEN LK (KING)",
        county: "King",
        kind: "lake",
        lat: 47.679,
        lon: -122.33,
        last_date: "2026-12-26",
        total_fish: 2500,
        plants: [
          { date: "2026-12-26", count: 1500, species: "Rainbow Trout", fish_per_lb: 2.5, lifestage: "Catchable" },
          { date: "2026-12-24", count: 1000, species: "Kokanee", fish_per_lb: 120, lifestage: "Fry" }
        ]
      }
    ]
  }, overrides);
}

function makeFakeElement(tag, id = "") {
  const listeners = new Map();
  const attrs = new Map();
  const classes = new Set();
  const el = {
    tagName: tag.toUpperCase(),
    id,
    className: "",
    type: "",
    checked: false,
    disabled: false,
    hidden: false,
    textContent: "",
    _innerHTML: "",
    children: [],
    dataset: {},
    style: {},
    classList: {
      add(c) { classes.add(c); },
      remove(c) { classes.delete(c); },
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
      const e = Object.assign({ target: el, currentTarget: el, preventDefault() {} }, evt);
      for (const fn of listeners.get(e.type) || []) fn(e);
      return true;
    },
    appendChild(child) {
      el.children.push(child);
      return child;
    },
    focus() {},
    closest() { return null; },
    querySelector(sel) {
      if (sel === ".st-count" && el._countSpan) return el._countSpan;
      if (sel === ".st-x" && el._closeBtn) return el._closeBtn;
      if (sel === ".st-sum" && el._sumEl) return el._sumEl;
      if (sel === ".st-rows" && el._rowsEl) return el._rowsEl;
      if (sel === "select" && el._selEl) return el._selEl;
      if (sel === ".st-seg" && el._segEl) return el._segEl;
      if (sel === "h2" && el._h2El) return el._h2El;
      return null;
    },
    querySelectorAll() { return []; },
    get innerHTML() { return el._innerHTML; },
    set innerHTML(html) {
      el._innerHTML = String(html);
      if (el.className === "st-group") {
        const box = makeFakeElement("input", "stLayer");
        box.type = "checkbox";
        box.checked = /\bid="stLayer"[^>]*\bchecked\b/.test(html);
        box.disabled = /\bid="stLayer"[^>]*\bdisabled\b/.test(html);
        const btn = makeFakeElement("button", "stListBtn");
        btn.disabled = /\bid="stListBtn"[^>]*\bdisabled\b/.test(html);
        const span = makeFakeElement("span");
        const m = html.match(/<span class="st-count">([^<]*)<\/span>/);
        span.textContent = m ? m[1] : "";
        btn._countSpan = span;
        el._stLayer = box;
        el._stListBtn = btn;
      }
      if (el.className === "st-list") {
        el._closeBtn = makeFakeElement("button");
        el._sumEl = makeFakeElement("p");
        el._rowsEl = makeFakeElement("ol");
        el._selEl = makeFakeElement("select");
        el._segEl = makeFakeElement("div");
        el._h2El = makeFakeElement("h2");
      }
    }
  };
  return el;
}

function createHarness({ fetchImpl, fetchOnceImpl, savedLayers = null, salishReady = true, deferFetch = false } = {}) {
  const winListeners = new Map();
  const docListeners = new Map();
  const panel = makeFakeElement("div", "layers");
  const body = makeFakeElement("body");
  body.contains = () => true;

  let stLayer = null;
  let stListBtn = null;
  const origAppend = panel.appendChild.bind(panel);
  panel.appendChild = (wrap) => {
    origAppend(wrap);
    if (wrap._stLayer) stLayer = wrap._stLayer;
    if (wrap._stListBtn) stListBtn = wrap._stListBtn;
    return wrap;
  };

  const mapLayers = new Map();
  const mapSources = new Map();
  const reconOpened = [];

  const map = {
    addImage() {},
    addSource(id, cfg) { mapSources.set(id, cfg); },
    getSource(id) { return mapSources.get(id) || null; },
    addLayer(cfg) { mapLayers.set(cfg.id, Object.assign({}, cfg.layout || {})); },
    getLayer(id) { return mapLayers.has(id) ? { id } : null; },
    setLayoutProperty(id, prop, val) {
      if (!mapLayers.has(id)) mapLayers.set(id, {});
      mapLayers.get(id)[prop] = val;
    },
    on() {},
    isMoving() { return false; },
    getCanvas() { return { style: {} }; }
  };

  const storage = new Map();
  if (savedLayers != null) storage.set("st-layers-v1", typeof savedLayers === "string" ? savedLayers : JSON.stringify(savedLayers));

  const timeListeners = [];
  let detailsCallbacks = [];
  let detailsTriggered = false;

  const win = {
    SalishReady: salishReady,
    SalishMap: salishReady ? map : null,
    SalishRecon: { open(spec, lngLat) { reconOpened.push({ spec, lngLat }); } },
    SalishTime: {
      now: () => NOW_MS,
      onChange(fn) { timeListeners.push(fn); }
    },
    addEventListener(type, fn) {
      if (!winListeners.has(type)) winListeners.set(type, []);
      winListeners.get(type).push(fn);
    },
    dispatchEvent(evt) {
      for (const fn of winListeners.get(evt.type) || []) fn(evt);
      return true;
    }
  };
  if (fetchOnceImpl) win.fetchOnce = fetchOnceImpl;
  if (deferFetch) {
    win.SalishFetch = {
      whenDetails(fn) { detailsCallbacks.push(fn); },
      needDetails() {
        if (detailsTriggered) return;
        detailsTriggered = true;
        const cbs = detailsCallbacks.splice(0);
        cbs.forEach((fn) => fn());
      },
      afterFirstPaint(fn) { fn(); }
    };
  }

  const doc = {
    body,
    activeElement: null,
    getElementById(id) {
      if (id === "layers") return panel;
      if (id === "stLayer") return stLayer;
      if (id === "stListBtn") return stListBtn;
      return null;
    },
    querySelector(sel) {
      if (sel === "#stListBtn .st-count") return stListBtn ? stListBtn._countSpan : null;
      return null;
    },
    querySelectorAll() { return []; },
    createElement(tag) {
      if (tag === "canvas") {
        return {
          width: 0,
          height: 0,
          getContext: () => ({
            beginPath() {}, arc() {}, fill() {}, stroke() {}, save() {}, restore() {},
            translate() {}, scale() {}, ellipse() {}, moveTo() {}, lineTo() {}, closePath() {},
            getImageData: () => ({ data: new Uint8ClampedArray(4) })
          })
        };
      }
      return makeFakeElement(tag);
    },
    addEventListener(type, fn) {
      if (!docListeners.has(type)) docListeners.set(type, []);
      docListeners.get(type).push(fn);
    }
  };

  class FakeEvent {
    constructor(type, opts = {}) {
      this.type = type;
      this.bubbles = !!opts.bubbles;
    }
  }
  class FakeCustomEvent extends FakeEvent {
    constructor(type, opts = {}) {
      super(type, opts);
      this.detail = opts.detail;
    }
  }

  const ctx = vm.createContext({
    window: win,
    document: doc,
    Event: FakeEvent,
    CustomEvent: FakeCustomEvent,
    localStorage: {
      getItem: (k) => (storage.has(k) ? storage.get(k) : null),
      setItem: (k, v) => storage.set(k, String(v))
    },
    requestAnimationFrame: (fn) => fn(),
    setTimeout: (fn) => { fn(); return 0; },
    fetch: fetchImpl || (async () => ({ ok: false, status: 404, json: async () => ({}) }))
  });

  vm.runInContext(STOCKING_SRC, ctx);

  return {
    win,
    doc,
    map,
    mapLayers,
    mapSources,
    reconOpened,
    get stLayer() { return stLayer; },
    get stListBtn() { return stListBtn; },
    get stCountText() { return stListBtn && stListBtn._countSpan ? stListBtn._countSpan.textContent : ""; },
    emitActivity(activity, stWant) {
      win.dispatchEvent(new FakeCustomEvent("salish:activity", { detail: { activity, layers: { stLayer: stWant } } }));
    },
    // Simulates legacy app.js:1492 (WITHOUT W7 glue) trying to restore stLayer:true on a disabled checkbox
    simulateLegacyRestore(want) {
      stLayer.checked = !!want;
      stLayer.dispatchEvent(new FakeEvent("change", { bubbles: true }));
    },
    // Simulates W7 app.js:1492 consumer glue
    simulateGluedRestore(want) {
      win.SalishStocking.setDesired(!!want);
      win.SalishStocking.syncControl(stLayer);
    },
    // Simulates legacy app.js:1563 (WITHOUT W7 glue) trying to reset DEFAULT_ON.stLayer = true
    simulateLegacyLayersClear() {
      stLayer.checked = true;
      stLayer.dispatchEvent(new FakeEvent("change", { bubbles: true }));
    },
    // Simulates W7 app.js:1563 consumer glue
    simulateGluedLayersClear() {
      win.SalishStocking.setDesired(true);
      win.SalishStocking.syncControl(stLayer);
    },
    async flush() {
      await Promise.resolve();
      await new Promise((r) => setImmediate(r));
    }
  };
}

test("All unavailable failure modes disable controls, uncheck #stLayer, and block all 3 Atlas paths + activity switch", async () => {
  const cases = [
    { name: "HTTP 404", fetchImpl: async () => ({ ok: false, status: 404, json: async () => ({}) }) },
    { name: "HTTP 500", fetchImpl: async () => ({ ok: false, status: 500, json: async () => ({}) }) },
    { name: "Offline / network error", fetchImpl: async () => { throw new TypeError("Failed to fetch"); } },
    { name: "Invalid JSON", fetchImpl: async () => ({ ok: true, status: 200, json: async () => { throw new SyntaxError("Unexpected token"); } }) },
    { name: "Explicit unavailable payload", fetchImpl: async () => ({ ok: true, status: 200, json: async () => ({ status: "unavailable", error: "WDFW down", waters: [] }) }) },
    { name: "Empty-unavailable payload", fetchImpl: async () => ({ ok: true, status: 200, json: async () => ({ status: "ok", waters: [] }) }) },
    { name: "Non-ok status payload", fetchImpl: async () => ({ ok: true, status: 200, json: async () => ({ status: "error", waters: makeValidPayload().waters }) }) },
    { name: "Stale cached payload (>30d old)", fetchImpl: async () => ({ ok: true, status: 200, json: async () => makeValidPayload({ generated_utc: "2026-10-01T00:00:00Z" }) }) },
    { name: "Flagged stale payload", fetchImpl: async () => ({ ok: true, status: 200, json: async () => makeValidPayload({ stale: true }) }) }
  ];

  for (const tc of cases) {
    const h = createHarness({ fetchImpl: tc.fetchImpl, savedLayers: { stLayer: true } });
    const resolved = await h.win.SalishStocking.ready;
    await h.flush();

    assert.equal(resolved, null, `${tc.name}: ready resolves null`);
    assert.equal(h.win.SalishStocking.isAvailable(), false, `${tc.name}: isAvailable false`);
    assert.equal(h.win.SalishStocking.getAvailability().state, "unavailable", `${tc.name}: state unavailable`);
    assert.equal(h.stLayer.disabled, true, `${tc.name}: checkbox disabled`);
    assert.equal(h.stLayer.checked, false, `${tc.name}: checkbox unchecked`);
    assert.equal(h.stListBtn.disabled, true, `${tc.name}: list button disabled`);
    assert.equal(h.stCountText, "Unavailable", `${tc.name}: list button shows Unavailable`);

    // Path (1): Restoring a saved selection (both legacy and W7 glued)
    h.simulateLegacyRestore(true);
    assert.equal(h.stLayer.checked, false, `${tc.name}: legacy restore cannot check unavailable box`);
    assert.equal(h.stLayer.disabled, true, `${tc.name}: legacy restore keeps box disabled`);
    h.simulateGluedRestore(true);
    assert.equal(h.stLayer.checked, false, `${tc.name}: glued restore cannot check unavailable box`);
    assert.equal(h.stLayer.disabled, true, `${tc.name}: glued restore keeps box disabled`);

    // Path (2): Resetting layers (both legacy and W7 glued)
    h.simulateLegacyLayersClear();
    assert.equal(h.stLayer.checked, false, `${tc.name}: legacy layersClear cannot check unavailable box`);
    assert.equal(h.stLayer.disabled, true, `${tc.name}: legacy layersClear keeps box disabled`);
    h.simulateGluedLayersClear();
    assert.equal(h.stLayer.checked, false, `${tc.name}: glued layersClear cannot check unavailable box`);
    assert.equal(h.stLayer.disabled, true, `${tc.name}: glued layersClear keeps box disabled`);

    // Path (3): Calling SalishStocking.show(true)
    const showResult = h.win.SalishStocking.show(true);
    await h.flush();
    assert.equal(showResult, false, `${tc.name}: show(true) suppressed`);
    assert.equal(h.stLayer.checked, false, `${tc.name}: show(true) cannot check unavailable box`);
    assert.equal(h.stLayer.disabled, true, `${tc.name}: show(true) keeps box disabled`);
    assert.equal(h.mapSources.has("st-lakes"), false, `${tc.name}: no map source added`);

    // Activity-mode switch to rivers (stLayer: true)
    h.emitActivity("rivers", true);
    assert.equal(h.stLayer.checked, false, `${tc.name}: activity switch cannot check unavailable box`);
    assert.equal(h.stLayer.disabled, true, `${tc.name}: activity switch keeps box disabled`);

    // Entry points fail closed
    assert.equal(h.win.SalishStocking.stockReconSpec(makeValidPayload().waters[0]), null, `${tc.name}: stockReconSpec fails closed`);
    assert.equal(h.win.SalishStocking.openWater("w0"), false, `${tc.name}: openWater fails closed`);
    assert.equal(h.win.SalishStocking.open(), false, `${tc.name}: open() fails closed`);
    assert.equal(h.win.SalishStocking.recent(7).length, 0, `${tc.name}: recent() empty`);
    assert.equal(h.reconOpened.length, 0, `${tc.name}: Recon never opened`);
  }
});

test("Delayed/slow-load pending state blocks optimistic UI, pre-resolution clicks, show(true), and stockReconSpec, then resolves cleanly to unavailable", async () => {
  let resolveFetch;
  const pendingFetch = new Promise((resolve) => { resolveFetch = resolve; });
  const h = createHarness({ fetchImpl: () => pendingFetch });

  // While pending: no optimistic checked box or "Open ▸"
  assert.equal(h.win.SalishStocking.isAvailable(), false);
  assert.equal(h.win.SalishStocking.getAvailability().state, "pending");
  assert.equal(h.stLayer.disabled, true);
  assert.equal(h.stLayer.checked, false);
  assert.equal(h.stLayer.getAttribute("aria-busy"), "true");
  assert.equal(h.stListBtn.disabled, true);
  assert.equal(h.stCountText, "Loading…");

  // Pre-resolution stockReconSpec, openWater, open, recent must fail closed without throwing
  assert.equal(h.win.SalishStocking.stockReconSpec(makeValidPayload().waters[0]), null);
  assert.equal(h.win.SalishStocking.openWater("w0"), false);
  assert.equal(h.win.SalishStocking.open(), false);
  assert.equal(h.win.SalishStocking.recent(7).length, 0);

  // Pre-resolution checkbox click / change and show(true) cannot make checkbox appear checked
  h.simulateLegacyRestore(true);
  assert.equal(h.stLayer.checked, false);
  assert.equal(h.stLayer.disabled, true);
  assert.equal(h.win.SalishStocking.show(true), false);
  assert.equal(h.stLayer.checked, false);
  assert.equal(h.stLayer.disabled, true);

  // Late response resolves as 500 unavailable
  resolveFetch({ ok: false, status: 500, json: async () => ({}) });
  await h.win.SalishStocking.ready;
  await h.flush();

  assert.equal(h.win.SalishStocking.getAvailability().state, "unavailable");
  assert.equal(h.stLayer.disabled, true);
  assert.equal(h.stLayer.checked, false);
  assert.equal(h.stLayer.getAttribute("aria-busy"), null);
  assert.equal(h.stListBtn.disabled, true);
  assert.equal(h.stCountText, "Unavailable");
  assert.equal(h.mapSources.has("st-lakes"), false);
});

test("Delayed/slow-load preserves user intent (saved off & activity mode switch while pending) when valid data resolves", async () => {
  let resolveFetch;
  const pendingFetch = new Promise((resolve) => { resolveFetch = resolve; });
  const h = createHarness({ fetchImpl: () => pendingFetch, savedLayers: { stLayer: false } });

  assert.equal(h.win.SalishStocking.getAvailability().state, "pending");
  assert.equal(h.win.SalishStocking.getAvailability().desired, false);
  assert.equal(h.stLayer.disabled, true);
  assert.equal(h.stLayer.checked, false);

  // Valid data resolves -> saved off intent is respected, but controls are enabled!
  resolveFetch({ ok: true, status: 200, json: async () => makeValidPayload() });
  await h.win.SalishStocking.ready;
  await h.flush();

  assert.equal(h.win.SalishStocking.isAvailable(), true);
  assert.equal(h.stLayer.disabled, false);
  assert.equal(h.stLayer.checked, false, "saved off preference preserved");
  assert.equal(h.stListBtn.disabled, false, "list button enabled when data is available");
  assert.equal(h.stCountText, "1 ▸", "real 7-day count rendered");

  // Switching to rivers activity mode turns stocking layer on cleanly
  h.emitActivity("rivers", true);
  assert.equal(h.stLayer.checked, true);
  assert.equal(h.mapSources.has("st-lakes"), true);
  assert.equal(h.mapLayers.get("st-pt").visibility, "visible");

  // Switching to shore turns it off cleanly
  h.emitActivity("shore", false);
  assert.equal(h.stLayer.checked, false);
  assert.equal(h.mapLayers.get("st-pt").visibility, "none");

  // show(true) / show(false) work cleanly when available
  assert.equal(h.win.SalishStocking.show(true), true);
  assert.equal(h.stLayer.checked, true);
  assert.equal(h.mapLayers.get("st-pt").visibility, "visible");
  assert.equal(h.win.SalishStocking.show(false), false);
  assert.equal(h.stLayer.checked, false);
  assert.equal(h.mapLayers.get("st-pt").visibility, "none");
});

test("Activity-mode switch while pending is honored when valid data arrives later", async () => {
  let resolveFetch;
  const pendingFetch = new Promise((resolve) => { resolveFetch = resolve; });
  const h = createHarness({ fetchImpl: () => pendingFetch });

  // Default desired is true, but user switches to shore (stLayer: false) while pending
  h.emitActivity("shore", false);
  assert.equal(h.stLayer.disabled, true);
  assert.equal(h.stLayer.checked, false);

  resolveFetch({ ok: true, status: 200, json: async () => makeValidPayload() });
  await h.win.SalishStocking.ready;
  await h.flush();

  assert.equal(h.win.SalishStocking.isAvailable(), true);
  assert.equal(h.stLayer.disabled, false);
  assert.equal(h.stLayer.checked, false, "shore activity intent honored after resolution");
});

test("SALISH-STOCK-TYPE-01: catchable (<= 3.5/lb) vs fry separation preserved in classifyPlant, recent(), and stockReconSpec()", async () => {
  const h = createHarness({ fetchImpl: async () => ({ ok: true, status: 200, json: async () => makeValidPayload() }) });
  await h.win.SalishStocking.ready;
  await h.flush();

  const { classifyPlant, recent, stockReconSpec, openWater } = h.win.SalishStocking;
  assert.equal(classifyPlant({ fish_per_lb: 0.5 }), "catchable");
  assert.equal(classifyPlant({ fish_per_lb: 2.5 }), "catchable");
  assert.equal(classifyPlant({ fish_per_lb: 3.5 }), "catchable", "boundary 3.5/lb is catchable");
  assert.equal(classifyPlant({ fish_per_lb: 3.51 }), "fry", "> 3.5/lb is fry");
  assert.equal(classifyPlant({ fish_per_lb: 120 }), "fry");
  assert.equal(classifyPlant({ lifestage: "Fry" }), "fry");
  assert.equal(classifyPlant({ lifestage: "Fingerling" }), "fry");
  assert.equal(classifyPlant({ lifestage: "Catchable" }), "catchable");
  assert.equal(classifyPlant({}), "unknown");

  const rec = recent(7);
  assert.equal(rec.length, 1);
  assert.equal(rec[0].catchable, true);
  assert.equal(rec[0].fry, true);

  const spec = stockReconSpec(makeValidPayload().waters[0]);
  assert.ok(spec, "stockReconSpec returns spec when available");
  assert.match(spec.stockedCreel.detailsHtml, /Catchable · 2\.5 fish\/lb/);
  assert.match(spec.stockedCreel.detailsHtml, /Fry · 120 fish\/lb/);

  assert.equal(openWater("w0"), true);
  assert.equal(h.reconOpened.length, 1);
});
