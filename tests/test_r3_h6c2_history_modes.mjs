import assert from "node:assert/strict";
import trips from "../site/trip-pair.js";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import vm from "node:vm";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const MODES_SRC = fs.readFileSync(path.join(ROOT, "site", "map-modes.js"), "utf8");
const INTENT_SRC = fs.readFileSync(path.join(ROOT, "site", "map-intent.js"), "utf8");

const LAYER_KEYS = [
  "launch", "pier", "beach", "hsLayer", "wLayer", "stLayer",
  "wind", "currents", "depth", "maLayer", "shLayer", "bands",
  "shoreAccess", "placeNames"
];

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

class FakePopStateEvent extends FakeEvent {
  constructor(state) {
    super("popstate");
    this.state = state;
  }
}

function makeFakeElement(tag, id = "") {
  const attrs = new Map();
  const listeners = new Map();
  const el = {
    tagName: tag.toUpperCase(),
    id,
    className: "",
    type: "",
    value: "",
    checked: false,
    disabled: false,
    hidden: false,
    tabIndex: 0,
    textContent: "",
    _innerHTML: "",
    children: [],
    parentNode: null,
    nextSibling: null,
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
    click() {
      this.dispatchEvent(new FakeEvent("click", { bubbles: true }));
    },
    focus() {},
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
      return null;
    },
    querySelectorAll(sel) {
      if (sel === 'input[type="checkbox"]') {
        const out = [];
        const walk = (node) => {
          for (const c of node.children || []) {
            if (c.tagName === "INPUT" && c.type === "checkbox") out.push(c);
            walk(c);
          }
        };
        walk(el);
        return out;
      }
      return [];
    },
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

function findButtonsByAttr(root, attr) {
  const out = [];
  const walk = (node) => {
    if (node.getAttribute && node.getAttribute(attr) != null) out.push(node);
    for (const c of node.children || []) walk(c);
  };
  walk(root);
  return out;
}

function findSelect(root) {
  if (root.tagName === "SELECT") return root;
  for (const c of root.children || []) {
    const found = findSelect(c);
    if (found) return found;
  }
  return null;
}

function createModesHarness({
  search = "",
  hash = "",
  pathname = "/map",
  initialStorage = {},
  initialHistoryState = null,
  denyPush = false,
  denyReplace = false,
  denyStateGetter = false,
  pushErrorFactory = () => new DOMException("The operation is insecure.", "SecurityError"),
  replaceErrorFactory = () => new DOMException("The operation is insecure.", "SecurityError"),
  withIntent = false,
  realClockAt = null
} = {}) {
  const winListeners = new Map();
  const docListeners = new Map();
  const storage = new Map(Object.entries(initialStorage));
  const trace = [];
  const activityEvents = [];
  const viewEvents = [];
  const stockingDesiredCalls = [];
  const layerChanges = [];
  const historyCalls = [];

  const panel = makeFakeElement("div", "layers");
  const boxes = {};
  for (const k of LAYER_KEYS) {
    const b = makeFakeElement("input", k);
    b.type = "checkbox";
    b.checked = k !== "shLayer";
    b.addEventListener("change", () => {
      layerChanges.push({ key: k, checked: b.checked, search: location.search });
      trace.push(`layer:${k}=${b.checked}`);
    });
    boxes[k] = b;
    panel.appendChild(b);
  }
  const layersClear = makeFakeElement("button", "layersClear");
  const runsBtn = makeFakeElement("button", "runsBtn");
  runsBtn.setAttribute("aria-expanded", "false");
  const mapEl = makeFakeElement("div", "map");
  const body = makeFakeElement("body");
  const docEl = makeFakeElement("html");

  const location = {
    pathname,
    search,
    hash,
    href: "https://salish.test" + pathname + search + hash
  };

  let policy = {
    denyPush,
    denyReplace,
    denyStateGetter,
    pushErrorFactory,
    replaceErrorFactory
  };

  const stack = [{
    pathname: location.pathname,
    search: location.search,
    hash: location.hash,
    href: location.href,
    state: initialHistoryState ? JSON.parse(JSON.stringify(initialHistoryState)) : null
  }];
  let stackIndex = 0;

  function applyUrl(url) {
    const u = new URL(url, "https://salish.test" + location.pathname);
    location.pathname = u.pathname;
    location.search = u.search;
    location.hash = u.hash;
    location.href = u.href;
  }

  const history = {
    get state() {
      if (policy.denyStateGetter) throw new DOMException("The operation is insecure.", "SecurityError");
      return stack[stackIndex].state;
    },
    pushState(data, _title, url) {
      historyCalls.push({ method: "pushState", data, url, denied: policy.denyPush });
      trace.push(`pushState:${url}:${policy.denyPush ? "denied" : "ok"}`);
      if (policy.denyPush) throw policy.pushErrorFactory();
      const next = {
        pathname: location.pathname,
        search: location.search,
        hash: location.hash,
        href: location.href,
        state: data ? JSON.parse(JSON.stringify(data)) : null
      };
      if (typeof url === "string") {
        applyUrl(url);
        next.pathname = location.pathname;
        next.search = location.search;
        next.hash = location.hash;
        next.href = location.href;
      }
      stack.splice(stackIndex + 1);
      stack.push(next);
      stackIndex = stack.length - 1;
    },
    replaceState(data, _title, url) {
      historyCalls.push({ method: "replaceState", data, url, denied: policy.denyReplace });
      trace.push(`replaceState:${url ?? ""}:${policy.denyReplace ? "denied" : "ok"}`);
      if (policy.denyReplace) throw policy.replaceErrorFactory();
      if (typeof url === "string") applyUrl(url);
      stack[stackIndex] = {
        pathname: location.pathname,
        search: location.search,
        hash: location.hash,
        href: location.href,
        state: data ? JSON.parse(JSON.stringify(data)) : null
      };
    }
  };

  let clockNow = Date.parse("2026-12-28T18:00:00Z");
  let clockLive = true;
  const clockCalls = [];
  const runsCalls = [];

  const win = {
    location,
    history,
    URLSearchParams,
    SalishRuns: {
      open() {
        runsCalls.push("open");
        trace.push("runs:open");
        runsBtn.setAttribute("aria-expanded", "true");
      },
      close() {
        runsCalls.push("close");
        trace.push("runs:close");
        runsBtn.setAttribute("aria-expanded", "false");
      }
    },
    SalishTime: {
      live: () => clockLive,
      now: () => clockNow,
      set(ts) {
        clockCalls.push(ts);
        if (ts == null) {
          clockLive = true;
        } else {
          clockLive = false;
          clockNow = ts;
        }
      }
    },
    SalishStocking: {
      setDesired(v) {
        stockingDesiredCalls.push({ want: !!v, search: location.search });
        trace.push(`stocking:setDesired=${!!v}`);
        boxes.stLayer.checked = !!v;
      },
      syncControl() {}
    },
    addEventListener(type, fn) {
      if (!winListeners.has(type)) winListeners.set(type, []);
      winListeners.get(type).push(fn);
    },
    dispatchEvent(evt) {
      for (const fn of (winListeners.get(evt.type) || []).slice()) fn(evt);
      return true;
    }
  };
  win.self = win.window = win;

  win.addEventListener("salish:activity", (e) => {
    activityEvents.push({ detail: e.detail, search: location.search, href: location.href });
    trace.push(`event:activity:${e.detail.activity}`);
  });
  win.addEventListener("salish:view", (e) => {
    viewEvents.push({ detail: e.detail, search: location.search, href: location.href });
    trace.push(`event:view:${e.detail.view}`);
  });

  const doc = {
    readyState: "complete",
    body,
    documentElement: docEl,
    activeElement: null,
    getElementById(id) {
      if (id === "layers") return panel;
      if (id === "layersClear") return layersClear;
      if (id === "runsBtn") return runsBtn;
      if (id === "map") return mapEl;
      if (id === "stModes") return body.children.find((c) => c.id === "stModes") || null;
      if (boxes[id]) return boxes[id];
      return null;
    },
    querySelector() { return null; },
    createElement: (tag) => makeFakeElement(tag),
    addEventListener(type, fn) {
      if (!docListeners.has(type)) docListeners.set(type, []);
      docListeners.get(type).push(fn);
    }
  };
  win.document = doc;

  const localStorageObj = {
    getItem: (k) => (storage.has(k) ? storage.get(k) : null),
    setItem: (k, v) => { storage.set(k, String(v)); },
    removeItem: (k) => { storage.delete(k); }
  };

  const ctx = vm.createContext({
    window: win,
    self: win,
    document: doc,
    location,
    history,
    URL,
    URLSearchParams,
    DOMException,
    Event: FakeEvent,
    CustomEvent: FakeCustomEvent,
    localStorage: localStorageObj,
    sessionStorage: { getItem: () => null, setItem() {} }
  });

  if (realClockAt != null) {
    ctx.Date = class extends Date { static now() { return realClockAt; } };
    docEl.classList = { toggle() {} };
    vm.runInContext(fs.readFileSync(path.join(ROOT, "site", "time.js"), "utf8"), ctx);
  }
  if (withIntent) vm.runInContext(INTENT_SRC, ctx);
  vm.runInContext(MODES_SRC, ctx);

  function snapshotLayers() {
    const out = {};
    for (const k of LAYER_KEYS) out[k] = boxes[k].checked;
    return out;
  }

  function clickActivity(id) {
    const bar = doc.getElementById("stModes");
    const btn = findButtonsByAttr(bar, "data-activity").find((b) => b.getAttribute("data-activity") === id);
    assert.ok(btn, `activity button ${id} must exist`);
    btn.click();
  }

  function clickView(id) {
    const bar = doc.getElementById("stModes");
    const btn = findButtonsByAttr(bar, "data-view").find((b) => b.getAttribute("data-view") === id);
    assert.ok(btn, `view button ${id} must exist`);
    btn.click();
  }

  function back() {
    assert.ok(stackIndex > 0, "cannot go back past index 0");
    stackIndex--;
    const entry = stack[stackIndex];
    location.pathname = entry.pathname;
    location.search = entry.search;
    location.hash = entry.hash;
    location.href = entry.href;
    const poppedState = entry.state ? JSON.parse(JSON.stringify(entry.state)) : null;
    win.dispatchEvent(new FakePopStateEvent(poppedState));
  }

  function storageObject() {
    return Object.fromEntries(storage.entries());
  }

  return {
    win,
    doc,
    boxes,
    panel,
    layersClear,
    runsBtn,
    location,
    history,
    storage,
    policy,
    stack,
    get stackIndex() { return stackIndex; },
    trace,
    activityEvents,
    viewEvents,
    stockingDesiredCalls,
    layerChanges,
    historyCalls,
    clockCalls,
    runsCalls,
    snapshotLayers,
    clickActivity,
    clickView,
    back,
    storageObject,
    setClockTime(ts) {
      clockLive = ts == null;
      if (ts != null) clockNow = ts;
      win.dispatchEvent(new FakeEvent("salish:time"));
    },
    getSelect() { return findSelect(doc.getElementById("stModes")); }
  };
}

function plain(o) { return Object.assign({}, o); }

for (const version of ["current", "untagged", "no-flag"]) test("Back restores forecast controls and save after filter change / " + version, () => {
  const hour = 3600000, base = Date.parse("2026-12-30T00:00:00.123Z");
  const h = createModesHarness({ withIntent: true, realClockAt: base });
  const { SalishTime: clock, SalishTimeScrubber: slider } = h.win;
  // Only the native range, Now button and label are needed from the generated markup.
  const controls = { "[data-scrub-label]": makeFakeElement("span"),
    "[data-scrub-range]": makeFakeElement("input"), "[data-scrub-now]": makeFakeElement("button") };
  const create = h.doc.createElement;
  h.doc.createElement = tag => ({ ...create(tag), querySelector: sel => controls[sel] || null });
  slider.mount(makeFakeElement("div"));
  h.doc.createElement = create;
  slider.setOffset(6);
  h.clickActivity("boat");
  slider.setOffset(9);
  const later = slider.getState();
  assert.equal(later.targetMs, base + 9 * hour);
  assert.match(controls["[data-scrub-label]"].textContent, /Wed 1:00 AM \(\+9h\)/);
  const index = h.stackIndex;
  const previous = h.stack[index - 1].state.stModes;
  if (version === "untagged") delete previous.forecast;
  if (version === "no-flag") previous.forecast = false;
  h.back();
  const target = base + 6 * hour;
  assert.equal(h.stackIndex, index - 1);
  assert.equal(h.history.state.stModes.at, target);
  assert.equal(clock.now(), target);
  assert.equal(slider.getState().targetMs, target);
  assert.equal(controls["[data-scrub-range]"].value, "6");
  assert.equal(controls["[data-scrub-label]"].textContent, "10:00 PM (+6h)");
  assert.equal(controls["[data-scrub-now]"].getAttribute("aria-pressed"), "false");
  const saved = trips.timing({}, slider.getState(), clock, base);
  assert.equal(saved.forecast, target);
  assert.equal(saved.day, "2026-12-29", "Pacific day follows the restored time across midnight");
  assert.equal(trips.timing({}, later, clock, base).forecast, target, "ignore a stale slider snapshot");
  h.back();
  assert.equal(clock.live(), true);
  assert.equal(slider.getState().isNow, true);
  assert.equal(controls["[data-scrub-label]"].textContent, "Now");
  assert.equal(controls["[data-scrub-now]"].getAttribute("aria-pressed"), "true");
  assert.equal(trips.timing({}, later, clock, base).forecast, null);
});

test("Fresh + Shore or Boat are independent on the toolbar and survive Back and reload", () => {
  const h = createModesHarness({ withIntent:true, search:"?month=feb&date=2028-02-29" });
  const choose = key => {
    const sel = h.getSelect();
    sel.value = key;
    sel.dispatchEvent(new FakeEvent("change"));
  };
  h.clickActivity("rivers");
  h.clickActivity("shore");
  function check(page, water, access) {
    const plan = page.win.SalishIntent.read().plan;
    assert.equal(plan.water, water);
    assert.equal(plan.access, access);
    const expected = water === "fresh" ? "rivers" : access;
    assert.equal(plan.activity, expected);
    const prefs = page.win.SalishModes.get();
    assert.equal(prefs.water, water);
    assert.equal(prefs.access, access);
    assert.equal(page.boxes.wLayer.checked, water === "fresh");
    assert.equal(page.boxes.stLayer.checked, false, "Stocking alone is not proof of shore or launch access");
    assert.equal(plan.mode, access, "the Home control should reflect the selected method");
    assert.equal(page.boxes.depth.checked, water === "salt");
    assert.equal(page.boxes.launch.checked, water === "salt" && access === "boat");
    assert.equal(page.boxes.pier.checked, water === "salt" && access === "shore");
  }
  check(h,"fresh","shore");
  assert.equal(h.storage.get("st_water"),"fresh");
  assert.equal(h.storage.get("st_access"),"shore");
  assert.equal(h.history.state.stModes.access,"shore");
  choose("boat");
  check(h,"fresh","boat");
  choose("salt");
  check(h,"salt","boat");
  choose("shore");
  check(h,"salt","shore");
  h.back();
  check(h,"salt","boat");
  h.back();
  check(h,"fresh","boat");
  assert.equal(new URLSearchParams(h.location.search).get("date"),"2028-02-29");
  h.back();
  check(h,"fresh","shore");
  const reload=createModesHarness({withIntent:true, initialStorage:h.storageObject()});
  check(reload,"fresh","shore");
  reload.layersClear.click();
  assert.equal(reload.storage.has("st_access"),false);
  assert.equal(reload.storage.has("st_water"),false);
  assert.equal(reload.win.SalishModes.get().activity,"all");
});

test("1. Denied pushState/replaceState (SecurityError & QuotaExceededError) on activity change applies shore layers, emits exactly one salish:activity event, and never invents a URL", () => {
  const h = createModesHarness({ denyPush: true, denyReplace: true });
  const initialSearch = h.location.search;
  const initialHref = h.location.href;

  assert.equal(h.activityEvents.length, 0);
  assert.doesNotThrow(() => h.clickActivity("shore"));

  // Preference and UI state updated
  assert.equal(h.storage.get("st_activity"), "shore");
  assert.deepEqual(plain(h.win.SalishModes.get()), { activity: "shore", view: "live" });
  assert.equal(h.doc.documentElement.getAttribute("data-st-activity"), "shore");
  assert.equal(h.getSelect().value, "shore");

  // Layers actually applied (including SalishStocking.setDesired)
  const expectedShore = plain(h.win.SalishModes.layersFor("shore"));
  const actualLayers = h.snapshotLayers();
  for (const [k, v] of Object.entries(expectedShore)) {
    assert.equal(actualLayers[k], v, `layer ${k} must match shore preset`);
  }
  assert.equal(h.stockingDesiredCalls.length, 1);
  assert.equal(h.stockingDesiredCalls[0].want, false);

  // Exactly ONE salish:activity event fired, and URL not falsely mutated
  assert.equal(h.activityEvents.length, 1);
  assert.equal(h.activityEvents[0].detail.activity, "shore");
  assert.deepEqual(plain(h.activityEvents[0].detail.layers), expectedShore);
  assert.equal(h.location.search, initialSearch, "URL search must not be falsely mutated when pushState is denied");
  assert.equal(h.location.href, initialHref, "URL href must not be falsely mutated when pushState is denied");
  assert.equal(h.history.state, null, "history.state must remain unmutated when history writes are denied");

  // Non-SecurityError DOMException (e.g. QuotaExceededError / Safari rate-limit) on select change -> rivers
  h.policy.pushErrorFactory = () => new DOMException("Rate limit exceeded", "QuotaExceededError");
  const sel = h.getSelect();
  sel.value = "rivers";
  assert.doesNotThrow(() => sel.dispatchEvent(new FakeEvent("change", { bubbles: true })));

  assert.equal(h.storage.get("st_activity"), "rivers");
  assert.equal(h.boxes.wLayer.checked, true);
  assert.equal(h.boxes.stLayer.checked, true);
  assert.equal(h.boxes.pier.checked, false);
  assert.equal(h.boxes.depth.checked, false);
  assert.equal(h.boxes.bands.checked, false, "bands turned off when depth is false");
  assert.equal(h.activityEvents.length, 2, "exactly one additional salish:activity event");
  assert.equal(h.activityEvents[1].detail.activity, "rivers");
  assert.equal(h.location.search, initialSearch, "URL still unmutated after second denied pushState");
});

test("2. Denied pushState/replaceState on view mode changes (pick & sync) applies view/runs/clock and emits exactly one salish:view event per change without mutating URL", () => {
  const h = createModesHarness({ denyPush: true, denyReplace: true });
  const bootViewCount = h.viewEvents.length;
  assert.equal(bootViewCount, 1, "boot emits initial salish:view once");
  assert.equal(h.viewEvents[0].detail.view, "live");

  // Switch live -> seasons via pill click
  assert.doesNotThrow(() => h.clickView("seasons"));
  assert.equal(h.win.SalishModes.get().view, "seasons");
  assert.equal(h.doc.documentElement.getAttribute("data-st-view"), "seasons");
  assert.equal(h.runsBtn.getAttribute("aria-expanded"), "true");
  assert.equal(h.viewEvents.length, bootViewCount + 1, "exactly one salish:view event for seasons");
  assert.equal(h.viewEvents[h.viewEvents.length - 1].detail.view, "seasons");
  assert.equal(h.location.search, "", "URL not mutated when view pushState is denied");

  // Switch seasons -> live via SalishModes.setView
  assert.doesNotThrow(() => h.win.SalishModes.setView("live"));
  assert.equal(h.win.SalishModes.get().view, "live");
  assert.equal(h.doc.documentElement.getAttribute("data-st-view"), "live");
  assert.equal(h.runsBtn.getAttribute("aria-expanded"), "false");
  assert.equal(h.clockCalls[h.clockCalls.length - 1], null, "switching to live resets clock to null");
  assert.equal(h.viewEvents.length, bootViewCount + 2, "exactly one salish:view event for live");
  assert.equal(h.viewEvents[h.viewEvents.length - 1].detail.view, "live");
  assert.equal(h.location.search, "", "URL still unmutated");

  // Sync path via salish:time (non-live time triggers reflect -> setView("seasons", "sync") -> pushUrl + emit)
  assert.doesNotThrow(() => h.setClockTime(Date.parse("2026-09-15T12:00:00Z")));
  assert.equal(h.win.SalishModes.get().view, "seasons");
  assert.equal(h.viewEvents.length, bootViewCount + 3, "exactly one salish:view event on sync view change");
  assert.equal(h.viewEvents[h.viewEvents.length - 1].detail.view, "seasons");

  // Subsequent salish:time while already in seasons triggers reflect -> remember() (replaceState denied) with ZERO extra view events
  assert.doesNotThrow(() => h.setClockTime(Date.parse("2026-10-01T12:00:00Z")));
  assert.equal(h.viewEvents.length, bootViewCount + 3, "remember() under replaceState SecurityError must emit zero extra events");
});

test("3. Denied history.state getter + replaceState during boot still mounts UI and applies initial URL/stored state cleanly", () => {
  const h = createModesHarness({
    search: "?activity=clam&view=seasons",
    denyPush: true,
    denyReplace: true,
    denyStateGetter: true
  });

  assert.ok(h.doc.getElementById("stModes"), "toolbar mounted despite history.state SecurityError");
  assert.deepEqual(plain(h.win.SalishModes.get()), { activity: "clam", view: "seasons" });
  assert.equal(h.storage.get("st_activity"), "clam");
  assert.equal(h.boxes.beach.checked, true);
  assert.equal(h.boxes.shLayer.checked, true);
  assert.equal(h.boxes.launch.checked, false);
  assert.equal(h.boxes.depth.checked, false);
  assert.equal(h.boxes.bands.checked, false);
  assert.equal(h.viewEvents.length, 1);
  assert.equal(h.viewEvents[0].detail.view, "seasons");
});

test("4. Allowed history writes preserve exact URL/event/layer sequence and history.state preservation verbatim", () => {
  const h = createModesHarness({
    hash: "#fish",
    initialHistoryState: { stMapCamera: { lat: 47.6, lon: -122.4 } }
  });

  // Boot remember() preserved existing history.state keys via replaceState
  assert.deepEqual(h.history.state.stMapCamera, { lat: 47.6, lon: -122.4 });
  assert.equal(h.history.state.stModes.activity, "all");
  assert.equal(h.history.state.stModes.view, "live");

  h.trace.length = 0;
  h.clickActivity("boat");

  // Exact allowed sequence: pushState BEFORE layer updates BEFORE salish:activity event
  const pushIdx = h.trace.indexOf("pushState:/map?activity=boat#fish:ok");
  const stockIdx = h.trace.indexOf("stocking:setDesired=false");
  const eventIdx = h.trace.indexOf("event:activity:boat");
  assert.ok(pushIdx >= 0, "pushState called with preserved allowed hash #fish");
  assert.ok(stockIdx > pushIdx, "layers applied after allowed pushState");
  assert.ok(eventIdx > stockIdx, "salish:activity emitted after layers applied");
  assert.equal(h.location.search, "?activity=boat");
  assert.equal(h.location.hash, "#fish");
  assert.equal(h.activityEvents.length, 1);
  assert.equal(h.activityEvents[0].search, "?activity=boat", "activity listener sees updated URL when allowed");

  // View change updates URL before salish:view
  h.trace.length = 0;
  h.clickView("seasons");
  const runsIdx = h.trace.indexOf("runs:open");
  const viewPushIdx = h.trace.indexOf("pushState:/map?activity=boat&view=seasons#fish:ok");
  const viewEventIdx = h.trace.indexOf("event:view:seasons");
  assert.ok(runsIdx >= 0 && viewPushIdx > runsIdx && viewEventIdx > viewPushIdx);
  assert.equal(h.location.search, "?activity=boat&view=seasons");
  assert.equal(h.viewEvents[h.viewEvents.length - 1].search, "?activity=boat&view=seasons");
});

test("5. Allowed -> Denied -> Back (popstate) -> Reload sequence preserves preference/layers, reload precedence, zero invented URLs, and exact event counts", () => {
  // Initial boot at /map (Entry 0: activity=all, view=live)
  const h = createModesHarness({ search: "" });
  assert.equal(h.stack.length, 1);
  assert.equal(h.location.search, "");
  assert.equal(h.viewEvents.length, 1);
  assert.equal(h.activityEvents.length, 0);

  // Step A (Allowed): switch to boat -> Entry 1 at /map?activity=boat
  h.clickActivity("boat");
  assert.equal(h.stack.length, 2);
  assert.equal(h.location.search, "?activity=boat");
  assert.equal(h.storage.get("st_activity"), "boat");
  assert.equal(h.boxes.launch.checked, true);
  assert.equal(h.boxes.hsLayer.checked, true);
  assert.equal(h.boxes.pier.checked, false);
  assert.equal(h.activityEvents.length, 1);
  assert.equal(h.activityEvents[0].detail.activity, "boat");

  // Step B (Denied): deny BOTH pushState and replaceState with SecurityError
  h.policy.denyPush = true;
  h.policy.denyReplace = true;

  // Switch to shore under denial -> layers apply, preference saved, 1 event, URL stays ?activity=boat
  h.clickActivity("shore");
  assert.equal(h.win.SalishModes.get().activity, "shore");
  assert.equal(h.storage.get("st_activity"), "shore");
  assert.equal(h.location.search, "?activity=boat", "URL must NOT be invented/mutated on denied activity switch");
  assert.equal(h.stack.length, 2, "no bogus history entry pushed");
  assert.equal(h.history.state.stModes.activity, "boat", "prior allowed history.state stays consistent with URL");
  assert.equal(h.boxes.pier.checked, true);
  assert.equal(h.boxes.beach.checked, true);
  assert.equal(h.boxes.launch.checked, false);
  assert.equal(h.boxes.hsLayer.checked, false);
  assert.equal(h.activityEvents.length, 2, "exactly 1 event for allowed boat + 1 event for denied shore");
  assert.equal(h.activityEvents[1].detail.activity, "shore");

  // Switch to seasons under denial -> runs opens, 1 view event, URL STILL ?activity=boat
  const viewBeforeDenied = h.viewEvents.length;
  h.clickView("seasons");
  assert.equal(h.win.SalishModes.get().view, "seasons");
  assert.equal(h.runsBtn.getAttribute("aria-expanded"), "true");
  assert.equal(h.location.search, "?activity=boat", "URL must NOT be invented/mutated on denied view switch");
  assert.equal(h.viewEvents.length, viewBeforeDenied + 1, "exactly 1 salish:view event for denied seasons switch");
  assert.equal(h.viewEvents[h.viewEvents.length - 1].detail.view, "seasons");

  // Reload check BEFORE Back: reloading current URL (?activity=boat) with localStorage=shore preserves URL > localStorage precedence
  const reloadAtBoatUrl = createModesHarness({
    search: h.location.search,
    initialStorage: h.storageObject()
  });
  assert.deepEqual(plain(reloadAtBoatUrl.win.SalishModes.get()), { activity: "boat", view: "live" });
  assert.equal(reloadAtBoatUrl.location.search, "?activity=boat");
  assert.equal(reloadAtBoatUrl.boxes.launch.checked, true, "URL ?activity=boat wins over localStorage shore on reload");
  assert.equal(reloadAtBoatUrl.boxes.pier.checked, false);

  // Step C (Back / popstate): navigate Back from Entry 1 (?activity=boat) to Entry 0 (/map, stModes: all/live)
  const historyCallsBeforeBack = h.historyCalls.length;
  const actBeforeBack = h.activityEvents.length;
  const viewBeforeBack = h.viewEvents.length;
  h.back();

  assert.equal(h.stackIndex, 0);
  assert.equal(h.location.search, "");
  assert.deepEqual(plain(h.win.SalishModes.get()), { activity: "all", view: "live" });
  assert.equal(h.storage.get("st_activity"), "all", "popstate restores Entry 0 preference");
  assert.equal(h.runsBtn.getAttribute("aria-expanded"), "false");
  assert.equal(h.boxes.launch.checked, true);
  assert.equal(h.boxes.pier.checked, true);
  assert.equal(h.boxes.beach.checked, true);
  assert.equal(h.boxes.hsLayer.checked, true);
  assert.equal(h.boxes.wLayer.checked, true);
  assert.equal(h.boxes.stLayer.checked, true);
  assert.equal(h.boxes.shLayer.checked, false);
  assert.equal(h.activityEvents.length, actBeforeBack + 1, "exactly 1 salish:activity event on Back");
  assert.equal(h.activityEvents[h.activityEvents.length - 1].detail.activity, "all");
  assert.equal(h.viewEvents.length, viewBeforeBack + 1, "exactly 1 salish:view event on Back");
  assert.equal(h.viewEvents[h.viewEvents.length - 1].detail.view, "live");
  assert.equal(h.historyCalls.length, historyCallsBeforeBack, "popstate must not push/invent URLs");

  // Step D (Reload after Back): fresh reload at /map preserves restored preference & layers with no invented URL
  const reloadAfterBack = createModesHarness({
    search: h.location.search,
    initialStorage: h.storageObject()
  });
  assert.equal(reloadAfterBack.location.search, "");
  assert.deepEqual(plain(reloadAfterBack.win.SalishModes.get()), { activity: "all", view: "live" });
  assert.equal(reloadAfterBack.boxes.launch.checked, true);
  assert.equal(reloadAfterBack.boxes.pier.checked, true);
  assert.equal(reloadAfterBack.boxes.stLayer.checked, true);
  assert.equal(reloadAfterBack.boxes.shLayer.checked, false);
});

test("6. Denied switch from bare /map (no URL param) -> Reload applies saved localStorage preference without inventing URL, including with SalishIntent loaded", () => {
  const h = createModesHarness({
    search: "",
    denyPush: true,
    denyReplace: true,
    withIntent: true
  });

  h.clickActivity("shore");
  assert.equal(h.location.search, "", "no invented URL even with SalishIntent present");
  assert.equal(h.storage.get("st_activity"), "shore");
  assert.equal(h.activityEvents.length, 1);
  assert.equal(h.boxes.pier.checked, true);
  assert.equal(h.boxes.launch.checked, false);

  // Reload at bare /map -> localStorage preference ("shore") applies cleanly
  const reloaded = createModesHarness({
    search: h.location.search,
    initialStorage: h.storageObject(),
    denyPush: true,
    denyReplace: true,
    withIntent: true
  });
  assert.equal(reloaded.location.search, "");
  assert.deepEqual(plain(reloaded.win.SalishModes.get()), { activity: "shore", view: "live" });
  assert.equal(reloaded.boxes.pier.checked, true);
  assert.equal(reloaded.boxes.beach.checked, true);
  assert.equal(reloaded.boxes.launch.checked, false);
  assert.equal(reloaded.boxes.hsLayer.checked, false);
  assert.equal(reloaded.boxes.stLayer.checked, false);
});

test("7. Denied pushState alone (replaceState allowed) does NOT fall back to replaceState to overwrite previous URL or emit duplicate events", () => {
  const h = createModesHarness({ search: "" });
  h.clickActivity("boat");
  assert.equal(h.location.search, "?activity=boat");

  // Deny ONLY pushState; keep replaceState allowed to verify we never abuse replaceState as an URL-mutating fallback
  h.policy.denyPush = true;
  const replaceCallsBefore = h.historyCalls.filter((c) => c.method === "replaceState").length;

  h.clickActivity("shore");
  const replaceCallsAfter = h.historyCalls.filter((c) => c.method === "replaceState").length;

  assert.equal(replaceCallsAfter, replaceCallsBefore, "denied pushState must not fall back to replaceState");
  assert.equal(h.location.search, "?activity=boat", "prior URL must not be overwritten by fallback");
  assert.equal(h.history.state.stModes.activity, "boat", "prior history.state entry stays intact");
  assert.equal(h.win.SalishModes.get().activity, "shore");
  assert.equal(h.boxes.pier.checked, true);
  assert.equal(h.boxes.launch.checked, false);
  assert.equal(h.activityEvents.length, 2, "exact event count (no double emit)");
});
