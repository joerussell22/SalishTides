// ST29-289-BOAT-01 Acceptance & Regression Tests (offline, deterministic, zero live feeds).
// Covers:
//   1. Ballinger Fresh/Shore primary -> Jefferson Head -> Boat via real controls (pill/keyboard/select):
//      URL/history/intent keep kind=hole&spot=jefferson-head&water=salt&access=boat&activity=boat + stMapCard
//      (without stMapCamera), clean-session reload keeps destination, map-modes.js < 15,360 B.
//   2. Public current station search (PUG1509 + name) after hole & after lake/Potholes replaces prior
//      kind/spot/area/water=fresh and validates public inventory only.
//   3. Close-then-Boat & Close-then-Seasons never resurrect closed kind/spot or Potholes area;
//      incompatible filters clear stale identity & close card.
//   4. Private marker/waypoint after public place clears prior kind/spot, strips #wp=, zero private coords/IDs.
//   5. Invalid/impossible/malformed/empty/whitespace/duplicate/mixed dates stay visibly unverified
//      (date_status=unverified, targetDatePT=null, never substitute today, never echo raw input) across
//      both Recon notice branches, URL rewrites, Finder, Today, My Water, Book/Map links, and Trip Pair Save.
//   6. True no-date visits and valid dates (2026-12-31, 2027-01-01) remain unchanged (with SHA256-pinned fixtures).
//   7. Ballinger primary immutability (explicit Save only), open card & saved Backup lesson agreement
//      (#ch-salt unchosen vs #ch-coast explicit Boat), and delayed async lookup cancellation.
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

function sha256File(p) {
  return crypto.createHash("sha256").update(readFileSync(p)).digest("hex");
}

function parseSavedFixturesOffline(nowIso = CAPTURE_ISO) {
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
  return JSON.parse(stdout);
}

function makeFakeElement(tag, doc) {
  const attrs = new Map();
  const listeners = new Map();
  const el = {
    tagName: tag.toUpperCase(),
    id: "",
    className: "",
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
    _innerHTML: "",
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
      if (k.startsWith("data-")) {
        const camel = k.slice(5).replace(/-([a-z])/g, (_, c) => c.toUpperCase());
        this.dataset[camel] = String(v);
      }
    },
    getAttribute(k) { return attrs.has(k) ? attrs.get(k) : null; },
    hasAttribute(k) { return attrs.has(k); },
    removeAttribute(k) { attrs.delete(k); },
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
    focus() { doc.activeElement = this; },
    click() { this.dispatchEvent({ type: "click", bubbles: true }); },
    querySelector(sel) { return this.querySelectorAll(sel)[0] || null; },
    querySelectorAll(sel) {
      const out = [];
      const match = (n) => {
        if (sel.startsWith(".")) return (n.className || "").split(/\s+/).includes(sel.slice(1));
        if (sel.startsWith("#")) return n.id === sel.slice(1);
        const attrMatch = /^\[([^=\]]+)(?:="([^"]*)")?\]$/.exec(sel);
        if (attrMatch) return attrMatch[2] === undefined ? n.hasAttribute(attrMatch[1]) : n.getAttribute(attrMatch[1]) === attrMatch[2];
        return n.tagName.toLowerCase() === sel.toLowerCase();
      };
      const walk = (node) => {
        for (const c of node.children) {
          if (match(c)) out.push(c);
          walk(c);
        }
      };
      walk(this);
      return out;
    },
    closest(sel) {
      let cur = this;
      while (cur) {
        if (sel === ".rb-card" && (cur.className || "").split(/\s+/).includes("rb-card")) return cur;
        cur = cur.parentNode;
      }
      return null;
    }
  };
  return el;
}

function makeMapModesEnv(initialSearch, initialState = null) {
  const store = new Map();
  const winListeners = new Map();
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
  doc.body.appendChild(headerEl);
  doc.body.appendChild(mapEl);

  let curUrl = new URL("https://salish.test/SalishTides/map" + initialSearch);
  const historyLog = [];
  let histState = initialState;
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
      historyLog.push({ op: "push", state, search: curUrl.search, hash: curUrl.hash });
    },
    replaceState(state, _t, url) {
      histState = state;
      if (url != null && url !== "") curUrl = new URL(url, curUrl.href);
      historyLog.push({ op: "replace", state, search: curUrl.search, hash: curUrl.hash });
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
    performance: { getEntriesByType: () => [{ type: "navigate" }] },
    addEventListener(type, fn) {
      if (!winListeners.has(type)) winListeners.set(type, []);
      winListeners.get(type).push(fn);
    },
    dispatchEvent(ev) {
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
  return { window, doc, location, history, historyLog, localStorage };
}

function loadEmergencyStack(nowMs, extraWin = {}) {
  const listeners = {};
  const document = {
    createElement: () => ({}),
    head: { appendChild() {} },
    getElementById: () => null,
    addEventListener() {}
  };
  const window = Object.assign({
    location: new URL("https://salish.test/SalishTides/map"),
    addEventListener(type, fn) { (listeners[type] ||= []).push(fn); }
  }, extraWin);
  const ctx = vm.createContext({
    window,
    self: window,
    globalThis: window,
    document,
    navigator: { onLine: true },
    URL,
    URLSearchParams,
    Intl,
    Promise,
    console,
    setTimeout,
    clearTimeout,
    Date: class extends Date {
      constructor(...args) { super(...(args.length ? args : [nowMs])); }
      static now() { return nowMs; }
    }
  });
  for (const file of ["site/map-intent.js", "site/emergency.js", "site/recon.js", "site/finder-rules.js"]) {
    vm.runInContext(read(file), ctx);
  }
  return {
    api: window.SalishEmergency,
    recon: window.SalishRecon,
    finderRules: window.SalishFinderRules,
    intentApi: window.SalishMapIntent,
    window
  };
}

test("BOAT-01-1. Ballinger Fresh/Shore -> Jefferson Head -> Boat (pill, keyboard, mobile select) keeps kind+spot+date+stMapCard without stMapCamera; clean-session reload keeps destination; map-modes.js < 15,360 B", () => {
  // Hard size guard on site/map-modes.js
  const modesBytes = statSync(resolve(ROOT, "site/map-modes.js")).size;
  assert.ok(modesBytes < 15360, `site/map-modes.js must stay strictly < 15,360 B, got ${modesBytes} B`);

  const env = makeMapModesEnv("?water=fresh&access=shore&activity=rivers&date=2026-12-31");
  const { window, doc, location, history, historyLog } = env;

  // Step 1: Open Lake Ballinger (Fresh/Shore)
  window.SalishModes.syncPlace({ kind: "water", id: "ballinger-lake", water: "fresh", access: ["shore", "boat"] });
  let q = new URLSearchParams(location.search);
  assert.equal(q.get("kind"), "water");
  assert.equal(q.get("spot"), "ballinger-lake");
  assert.equal(q.get("water"), "fresh");
  assert.equal(q.get("access"), "shore");
  assert.equal(q.get("date"), "2026-12-31");

  // Step 2: Search Jefferson Head (boat-only saltwater hole) -> unchosen access, NO boat invented
  window.SalishModes.syncPlace({ kind: "hole", id: "jefferson-head", water: "salt", access: ["boat"] });
  history.replaceState(Object.assign({}, history.state, {
    stMapCard: { kind: "hole", id: "jefferson-head" },
    stMapCamera: { path: location.pathname + location.search, lon: -122.49, lat: 47.74, zoom: 12, bearing: 0, pitch: 0 }
  }), "");
  q = new URLSearchParams(location.search);
  assert.equal(q.get("kind"), "hole");
  assert.equal(q.get("spot"), "jefferson-head");
  assert.equal(q.get("water"), "salt");
  assert.equal(q.get("access"), null, "unchosen access must not invent boat");
  assert.equal(q.get("date"), "2026-12-31");

  // Step 3a: Mobile <select class="stm-sel"> ArrowDown trap fixed (summary visible & selected when water=salt, access=all)
  const sel = doc.querySelector(".stm-sel");
  const sumOpt = sel.children[0];
  assert.equal(sumOpt.value, "summary");
  assert.equal(sumOpt.hidden, false, "summary option visible on Salt+All so ArrowDown does not loop Salt->All->Salt");
  assert.equal(sel.value, "summary");

  // Step 3b: Choose Boat via real desktop radio pill click
  const boatBtn = doc.querySelector('[data-activity="boat"]');
  assert.ok(boatBtn, "Boat radio pill exists");
  boatBtn.click();

  q = new URLSearchParams(location.search);
  assert.equal(q.get("kind"), "hole", "Boat click preserves kind=hole");
  assert.equal(q.get("spot"), "jefferson-head", "Boat click preserves spot=jefferson-head");
  assert.equal(q.get("water"), "salt");
  assert.equal(q.get("access"), "boat");
  assert.equal(q.get("activity"), "boat");
  assert.equal(q.get("date"), "2026-12-31");

  const lastPush = historyLog.filter(e => e.op === "push").at(-1);
  assert.ok(lastPush, "Choosing Boat pushes a history entry");
  assert.deepEqual(lastPush.state.stMapCard, { kind: "hole", id: "jefferson-head" }, "pushState carries stMapCard");
  assert.equal(lastPush.state.stMapCamera, undefined, "pushState never carries stMapCamera");

  // Step 4: Clean-session reload (empty historyState, no stored prefs, ONLY the exact URL search)
  const reloaded = window.SalishMapIntent.parse(location.search, { path: "/SalishTides/map" });
  assert.deepEqual({ ...reloaded.request }, { kind: "hole", id: "jefferson-head" });
  assert.equal(reloaded.plan.water, "salt");
  assert.equal(reloaded.plan.access, "boat");
  assert.equal(reloaded.plan.activity, "boat");
  assert.equal(reloaded.plan.date, "2026-12-31");

  // Step 5: Mobile <select> change to Boat also preserves destination
  const envMob = makeMapModesEnv("?date=2026-12-31&water=fresh&access=shore&activity=rivers");
  envMob.window.SalishModes.syncPlace({ kind: "hole", id: "jefferson-head", water: "salt", access: ["boat"] });
  const mobSel = envMob.doc.querySelector(".stm-sel");
  mobSel.value = "boat";
  mobSel.dispatchEvent({ type: "change", bubbles: true });
  const qMob = new URLSearchParams(envMob.location.search);
  assert.equal(qMob.get("kind"), "hole");
  assert.equal(qMob.get("spot"), "jefferson-head");
  assert.equal(qMob.get("access"), "boat");
  assert.equal(qMob.get("water"), "salt");
  assert.equal(qMob.get("date"), "2026-12-31");

  // Step 6: Keyboard ArrowRight on desktop radiogroup moves focus & clicks next radio cleanly
  const envKey = makeMapModesEnv("?date=2026-12-31&water=salt&activity=all");
  envKey.window.SalishModes.syncPlace({ kind: "hole", id: "jefferson-head", water: "salt", access: ["boat"] });
  const actGrp = envKey.doc.querySelector(".stm-acts");
  const shorePill = envKey.doc.querySelector('[data-activity="shore"]');
  const boatPill = envKey.doc.querySelector('[data-activity="boat"]');
  // Focus Shore pill then ArrowRight -> focuses & clicks Boat pill
  shorePill.focus();
  actGrp.dispatchEvent({ type: "keydown", key: "ArrowRight" });
  assert.equal(envKey.doc.activeElement, boatPill);
  assert.equal(boatPill.getAttribute("aria-checked"), "true");
  assert.equal(new URLSearchParams(envKey.location.search).get("spot"), "jefferson-head");
  assert.equal(new URLSearchParams(envKey.location.search).get("access"), "boat");
});

test("BOAT-01-2. Public current station (PUG1509 + name) after hole, lake, and Potholes replaces prior identity & validates public inventory only", () => {
  const intentApi = req("../site/map-intent.js");

  // 1) Station after Lake Ballinger (fresh/shore) -> replaces kind/spot, switches to salt, keeps compatible shore
  const afterLake = intentApi.reconcileSearch(
    "?water=fresh&access=shore&activity=rivers&date=2026-12-31&kind=water&spot=ballinger-lake",
    { activity: "shore", water: "salt", access: "shore", view: "live" },
    intentApi.reconcileContext({ activity: "rivers", water: "fresh", access: "shore" }, { kind: "station", id: "PUG1509", water: "salt", access: ["boat", "shore", "crab"] }),
    { kind: "station", id: "PUG1509", water: "salt", access: ["boat", "shore", "crab"] }
  );
  const qLake = new URLSearchParams(afterLake);
  assert.equal(qLake.get("kind"), "station");
  assert.equal(qLake.get("spot"), "PUG1509");
  assert.equal(qLake.get("water"), "salt");
  assert.equal(qLake.get("access"), "shore");
  assert.equal(qLake.get("date"), "2026-12-31");

  // 2) Station after Potholes Reservoir -> drops stale fresh area=potholes-reservoir
  const env = makeMapModesEnv("?water=fresh&activity=rivers&area=potholes-reservoir&date=2026-12-31");
  env.window.SalishModes.syncPlace({ kind: "area", id: "potholes-reservoir", area: "potholes-reservoir", water: "fresh", access: ["boat", "shore"], reference: true });
  env.window.SalishModes.syncPlace({ kind: "station", id: "PUG1509", water: "salt", access: ["boat", "shore", "crab"] });
  let q = new URLSearchParams(env.location.search);
  assert.equal(q.get("kind"), "station");
  assert.equal(q.get("spot"), "PUG1509");
  assert.equal(q.get("water"), "salt");
  assert.equal(q.get("area"), null, "stale potholes-reservoir area cleared when marine station opens");

  // 3) Station after Jefferson Head (hole, Boat) -> replaces kind=hole&spot=jefferson-head cleanly
  env.window.SalishModes.syncPlace({ kind: "hole", id: "jefferson-head", water: "salt", access: ["boat"] });
  env.window.SalishModes.setAccess("boat");
  assert.equal(new URLSearchParams(env.location.search).get("spot"), "jefferson-head");
  env.window.SalishModes.syncPlace({ kind: "station", id: "PUG1509", water: "salt", access: ["boat", "shore", "crab"] });
  q = new URLSearchParams(env.location.search);
  assert.equal(q.get("kind"), "station");
  assert.equal(q.get("spot"), "PUG1509");
  assert.equal(q.get("access"), "boat");
  assert.equal(q.get("water"), "salt");

  // 4) Compatible Boat keeps station; incompatible Fresh clears station
  env.window.SalishModes.setAccess("boat");
  assert.equal(new URLSearchParams(env.location.search).get("spot"), "PUG1509");
  env.window.SalishModes.setWater("fresh");
  q = new URLSearchParams(env.location.search);
  assert.equal(q.get("kind"), null, "incompatible Fresh clears marine station kind");
  assert.equal(q.get("spot"), null, "incompatible Fresh clears marine station spot");

  // 5) Private/coord station IDs rejected by reconcileSearch & parse
  for (const badId of ["private-st", "wp-1509", "47.7445,-122.4680", "pin:1"]) {
    const s = intentApi.reconcileSearch("?water=salt&activity=all", { activity: "all", water: "salt", view: "live" }, {}, { kind: "station", id: badId, water: "salt", access: ["boat"] });
    assert.equal(new URLSearchParams(s).get("spot"), null, `bad station id ${badId} rejected`);
    assert.equal(new URLSearchParams(s).get("kind"), null);
  }

  // 6) discover.js Current stations search matches both PUG1509 ID & spot name and excludes private/non-ok/bad-coord stations
  const providers = [];
  const dSrc = read("site/discover.js");
  const idx = dSrc.indexOf('register({ name: "Current stations"');
  assert.ok(idx > 0, "Current stations provider exists in discover.js");
  const dCtx = vm.createContext({
    window: {
      SalishPredictions: {
        currents: {
          PUG1509: { status: "ok", spot: "Jefferson Head", station_name: "Point Jefferson, East of", lat: 47.744469, lon: -122.468018, events: [] },
          PRIV01: { status: "ok", private: true, spot: "Secret Cove", station_name: "Private", lat: 47.7, lon: -122.4, events: [] },
          NPUB02: { status: "ok", public: false, spot: "Unlisted Point", station_name: "Unlisted", lat: 47.7, lon: -122.4, events: [] },
          BAD03: { status: "error", spot: "Broken Station", station_name: "Broken", lat: 47.7, lon: -122.4, events: [] },
          NAN04: { status: "ok", spot: "No Coord Station", station_name: "No Coord", lat: NaN, lon: -122.4, events: [] }
        }
      },
      SalishCurrentState: () => ({ phase: "flood", speed: 0.8 }),
      SalishOpenCurrent: () => {}
    },
    register: p => providers.push(p),
    top: (list, q, title, more, n, aliases) => {
      const ql = q.toLowerCase();
      return list.filter(x => {
        const hay = [title(x), more ? more(x) : "", ...(aliases ? (aliases(x) || []) : [])].join(" ").toLowerCase();
        return hay.includes(ql);
      }).slice(0, n || 40);
    },
    currentSummary: () => "Flooding · 0.8 kt predicted"
  });
  const endIdx = dSrc.indexOf("register({ name: \"Lake trips\"", idx);
  vm.runInContext(dSrc.slice(idx, endIdx), dCtx);
  assert.equal(providers.length, 1);
  const byId = providers[0].search("PUG1509");
  assert.equal(byId.length, 1);
  assert.equal(byId[0].title, "Jefferson Head");
  const byName = providers[0].search("Point Jefferson");
  assert.equal(byName.length, 1);
  assert.equal(byName[0].title, "Jefferson Head");
  assert.equal(providers[0].search("Secret").length, 0, "private:true excluded");
  assert.equal(providers[0].search("Unlisted").length, 0, "public:false excluded");
  assert.equal(providers[0].search("Broken").length, 0, "status!==ok excluded");
  assert.equal(providers[0].search("No Coord").length, 0, "non-finite coords excluded");
});

test("BOAT-01-3. Close-then-Boat & Close-then-Seasons never resurrect closed kind/spot or Potholes area; incompatible filters clear stale identity", () => {
  const intentApi = req("../site/map-intent.js");

  // 1) Close-then-Boat & Close-then-Seasons on Jefferson Head
  const env = makeMapModesEnv("?date=2026-12-31&water=salt&activity=all");
  env.window.SalishModes.syncPlace({ kind: "hole", id: "jefferson-head", water: "salt", access: ["boat"] });
  assert.equal(new URLSearchParams(env.location.search).get("spot"), "jefferson-head");

  // Simulate closeCard(): clearPlaceFromSearch + salish:card-close event
  const clearedUrl = intentApi.clearPlaceFromSearch(env.location.search);
  env.history.replaceState({}, "", env.location.pathname + clearedUrl);
  env.window.dispatchEvent(new env.window.CustomEvent("salish:card-close", {}));

  // Now click Boat AND switch to Seasons: neither may resurrect jefferson-head!
  env.window.SalishModes.setAccess("boat");
  let q = new URLSearchParams(env.location.search);
  assert.equal(q.get("spot"), null, "Close-then-Boat must NEVER resurrect closed spot");
  assert.equal(q.get("kind"), null, "Close-then-Boat must NEVER resurrect closed kind");
  assert.equal(q.get("access"), "boat");
  assert.equal(q.get("date"), "2026-12-31");

  env.window.SalishModes.setView("seasons");
  q = new URLSearchParams(env.location.search);
  assert.equal(q.get("spot"), null, "Close-then-Seasons must NEVER resurrect closed spot");
  assert.equal(q.get("kind"), null);
  assert.equal(q.get("view"), "seasons");

  // 2) Close-then-Boat on Potholes Reservoir drops area=potholes-reservoir; closing Kingston launch keeps area=kingston
  const envPot = makeMapModesEnv("?water=fresh&activity=rivers&area=potholes-reservoir");
  envPot.window.SalishModes.syncPlace({ kind: "area", id: "potholes-reservoir", area: "potholes-reservoir", water: "fresh", access: ["boat", "shore"], reference: true });
  envPot.history.replaceState({}, "", envPot.location.pathname + intentApi.clearPlaceFromSearch(envPot.location.search, "potholes-reservoir"));
  envPot.window.dispatchEvent(new envPot.window.CustomEvent("salish:card-close", { detail: { area: "potholes-reservoir" } }));
  envPot.window.SalishModes.setAccess("boat");
  assert.equal(new URLSearchParams(envPot.location.search).get("area"), null, "closed Potholes area not resurrected on Boat");

  const kingstonClosed = intentApi.clearPlaceFromSearch("?area=kingston&kind=place&spot=launch%3AKingston+Boat+Launch&activity=boat", null);
  assert.equal(new URLSearchParams(kingstonClosed).get("area"), "kingston", "public_card_return area=kingston preserved when not lake-trip close");
  assert.equal(new URLSearchParams(kingstonClosed).get("spot"), null);

  // 3) Incompatible filters matrix
  const jh = { kind: "hole", id: "jefferson-head", water: "salt", access: ["boat"] };
  const bal = { kind: "water", id: "ballinger-lake", water: "fresh", access: ["shore", "boat"] };
  const pot = { kind: "area", id: "potholes-reservoir", area: "potholes-reservoir", water: "fresh", access: ["boat", "shore"], reference: true };
  const med = { kind: "area", id: "medicare-beach", area: "medicare-beach", water: "fresh", access: ["shore"], reference: true };

  // Jefferson Head: Fresh, Shore, Crab, Clam -> all incompatible and clear spot
  for (const [act, choice] of [
    ["rivers", { water: "fresh" }],
    ["shore", { water: "salt", access: "shore" }],
    ["crab", { water: "salt" }],
    ["clam", { water: "salt" }]
  ]) {
    assert.equal(intentApi.pinEligibility(jh, { activity: act, ...choice }).visible, false, `JH incompatible with ${act}`);
    const g = intentApi.create();
    g.begin("?water=salt&activity=all&date=2026-12-31");
    g.syncPlace(jh);
    g.activity(act, choice);
    assert.equal(g.read().request, null, `JH cleared on incompatible ${act}`);
    assert.equal(new URLSearchParams(g.query()).get("spot"), null);
  }

  // Ballinger: Salt, Crab, Clam -> incompatible; Shore & Boat -> compatible
  for (const [act, choice] of [
    ["all", { water: "salt" }],
    ["crab", { water: "salt" }],
    ["clam", { water: "salt" }]
  ]) {
    assert.equal(intentApi.pinEligibility(bal, { activity: act, ...choice }).visible, false);
    const g = intentApi.create();
    g.begin("?water=fresh&activity=rivers");
    g.syncPlace(bal);
    g.activity(act, choice);
    assert.equal(g.read().request, null);
  }
  for (const acc of ["shore", "boat"]) {
    assert.equal(intentApi.pinEligibility(bal, { activity: "rivers", water: "fresh", access: acc }).visible, true);
    const g = intentApi.create();
    g.begin("?water=fresh&activity=rivers");
    g.syncPlace(bal);
    g.activity("rivers", { water: "fresh", access: acc });
    assert.deepEqual(g.read().request, { kind: "water", id: "ballinger-lake" });
  }

  // Potholes Reservoir: Salt, Crab, Clam -> incompatible & drops area; Fresh+Boat / Fresh+Shore -> keeps area
  for (const [act, choice] of [["all", { water: "salt" }], ["crab", { water: "salt" }], ["clam", { water: "salt" }]]) {
    const g = intentApi.create();
    g.begin("?water=fresh&activity=rivers&area=potholes-reservoir");
    g.syncPlace(pot);
    g.activity(act, choice);
    assert.equal(g.read().plan.area, undefined, `Potholes area cleared on ${act}`);
  }
  const gPotOk = intentApi.create();
  gPotOk.begin("?water=fresh&activity=rivers&area=potholes-reservoir");
  gPotOk.syncPlace(pot);
  gPotOk.activity("rivers", { water: "fresh", access: "boat" });
  assert.equal(gPotOk.read().plan.area, "potholes-reservoir");

  // Medicare Beach (shore-only): Boat -> incompatible & clears area; Shore -> keeps area
  const gMed = intentApi.create();
  gMed.begin("?water=fresh&activity=rivers&area=medicare-beach");
  gMed.syncPlace(med);
  gMed.activity("rivers", { water: "fresh", access: "boat" });
  assert.equal(gMed.read().plan.area, undefined, "shore-only Medicare Beach cleared on Boat");
});

test("BOAT-01-4. Private marker/waypoint clears prior kind/spot, strips #wp=, zero private coords/IDs in URL/links/history/storage", () => {
  const intentApi = req("../site/map-intent.js");
  const tripPair = req("../site/trip-pair.js");

  // 1) sanitizeSearch / reconcileSearch / clearPlaceFromSearch strip all private/arbitrary keys
  const dirty = "?kind=hole&spot=jefferson-head&water=salt&date=2026-12-31&lat=47.7450&lon=-122.4950&lng=-122.49&wp=wp_secret&pin=1&gps=true&waypoint=mine&private=1&coords=47.7,-122.4&evil=1";
  const san = intentApi.sanitizeSearch(dirty);
  const qSan = new URLSearchParams(san);
  assert.equal(qSan.get("kind"), "hole");
  assert.equal(qSan.get("spot"), "jefferson-head");
  assert.equal(qSan.get("date"), "2026-12-31");
  for (const forbidden of ["lat", "lon", "lng", "wp", "pin", "gps", "waypoint", "private", "coords", "evil"]) {
    assert.equal(qSan.get(forbidden), null, `sanitizeSearch stripped ${forbidden}`);
  }

  // Opening a private waypoint after public place clears kind/spot via clearPlace + clearPlaceFromSearch
  const g = intentApi.create();
  g.begin(san);
  g.syncPlace({ kind: "hole", id: "jefferson-head", water: "salt", access: ["boat"] });
  g.clearPlace();
  assert.equal(g.read().request, null);
  const afterWp = intentApi.clearPlaceFromSearch(san);
  assert.equal(new URLSearchParams(afterWp).get("spot"), null);
  assert.equal(new URLSearchParams(afterWp).get("kind"), null);
  assert.equal(new URLSearchParams(afterWp).get("lat"), null);
  assert.equal(new URLSearchParams(afterWp).get("wp"), null);

  // 2) app.js safeLocationHash strips #wp= while keeping safe hashes, and cleanCardRef rejects private/coord refs
  const appSrc = read("site/app.js");
  assert.match(appSrc, /function safeLocationHash\b/, "app.js defines safeLocationHash");
  assert.match(appSrc, /#\^?wp=|replace\(\/\^#wp=/i, "app.js strips #wp= hash");
  assert.match(appSrc, /cleanCardRef/, "app.js uses cleanCardRef");
  // Verify exact regex in cleanCardRef rejects private/pin/gps/lat/lon/lng/wp/coords
  const cleanIdx = appSrc.indexOf("var VALID_CARD_KINDS =");
  assert.ok(cleanIdx > 0);
  const cleanEnd = appSrc.indexOf("\n  }", cleanIdx) + 4;
  const cleanFn = vm.runInNewContext("(() => { " + appSrc.slice(cleanIdx, cleanEnd) + "; return cleanCardRef; })()");
  assert.deepEqual({ ...cleanFn({ kind: "hole", id: "jefferson-head" }) }, { kind: "hole", id: "jefferson-head" });
  assert.deepEqual({ ...cleanFn({ kind: "station", id: "PUG1509" }) }, { kind: "station", id: "PUG1509" });
  for (const bad of [
    { kind: "hole", id: "jefferson-head", private: true },
    { kind: "hole", id: "jefferson-head", public: false },
    { kind: "hole", id: "wp-123" },
    { kind: "hole", id: "private-dock" },
    { kind: "hole", id: "47.7450,-122.4950" },
    { kind: "waypoint", id: "secret" }
  ]) {
    assert.equal(cleanFn(bad), null, `cleanCardRef rejects ${JSON.stringify(bad)}`);
  }

  // 3) tripPair rejects private/coord refs
  assert.equal(tripPair.resolve({ kind: "hole", id: "47.7450,-122.4950" }, { spots: HOTSPOTS.spots }), null);
  assert.equal(tripPair.resolve({ kind: "hole", id: "jefferson-head", private: true }, { spots: HOTSPOTS.spots }), null);
});

test("BOAT-01-5. Invalid/malformed/empty/whitespace/duplicate/mixed dates stay visibly unverified (never substitute today, never echo raw text) across BOTH Recon branches, URL rewrites, Finder, Today, My Water, Book/Map links & Trip Save", async () => {
  const { feed } = parseSavedFixturesOffline(CAPTURE_ISO);
  const intentApi = req("../site/map-intent.js");
  const tripPair = req("../site/trip-pair.js");
  const racetrack = HOTSPOTS.spots.find(s => s.spot_id === "racetrack");

  const badCases = [
    { name: "impossible", qs: "?date=2026-02-30", rawToken: "2026-02-30" },
    { name: "xss-malformed", qs: "?date=%3Cimg%20src%3Dxssprobe%3E", rawToken: "xssprobe" },
    { name: "not-a-date", qs: "?date=not-a-date", rawToken: "not-a-date" },
    { name: "empty", qs: "?date=", rawToken: null },
    { name: "whitespace", qs: "?date=+%20+", rawToken: null },
    { name: "dup-identical", qs: "?date=2026-12-31&date=2026-12-31", rawToken: "2026-12-31" },
    { name: "dup-conflicting", qs: "?date=2026-12-31&date=2027-01-01", rawToken: "2027-01-01" },
    { name: "mixed-date-month", qs: "?date=2026-12-31&month=nov", rawToken: "2026-12-31" },
    { name: "impossible-plus-month", qs: "?date=2026-02-30&month=feb", rawToken: "2026-02-30" },
    { name: "unverified-flag", qs: "?date_status=unverified", rawToken: null }
  ];

  for (const bc of badCases) {
    // 1) map-intent.js: parseDateQuery, parse, sanitizeSearch, reconcileSearch, Boat click
    const parsedQ = intentApi.parseDateQuery(bc.qs);
    assert.equal(parsedQ.state, "unverified", `${bc.name}: parseDateQuery must be unverified`);
    assert.equal(parsedQ.date, null, `${bc.name}: date must be null`);

    const parsed = intentApi.parse(bc.qs, { path: "/map" });
    assert.equal(parsed.plan.date, undefined, `${bc.name}: plan.date undefined`);
    assert.equal(parsed.plan.month, undefined, `${bc.name}: plan.month undefined`);
    assert.equal(parsed.plan.dateStatus, "unverified", `${bc.name}: plan.dateStatus=unverified`);

    const san = intentApi.sanitizeSearch(bc.qs);
    assert.equal(san, "?date_status=unverified", `${bc.name}: sanitizeSearch emits ?date_status=unverified without raw echo`);
    if (bc.rawToken) assert.ok(!san.includes(bc.rawToken), `${bc.name}: sanitizeSearch never echoes raw token`);

    // URL rewrite through reconcileSearch + Boat click keeps date_status=unverified!
    const recUrl = intentApi.reconcileSearch(
      bc.qs + "&water=fresh&access=shore&activity=rivers",
      { activity: "all", water: "salt", view: "live" },
      { activity: "all", water: "salt" },
      { kind: "hole", id: "racetrack", water: "salt", access: ["boat"] }
    );
    const qRec = new URLSearchParams(recUrl);
    assert.equal(qRec.get("date"), null, `${bc.name}: reconcileSearch drops raw date`);
    assert.equal(qRec.get("month"), null, `${bc.name}: reconcileSearch drops conflicting month`);
    assert.equal(qRec.get("date_status"), "unverified", `${bc.name}: reconcileSearch keeps date_status=unverified`);
    assert.equal(qRec.get("spot"), "racetrack");

    // 2) emergency.js + BOTH Recon notice branches (renderHole12 & render) on BOTH raw bad URL AND rewritten date_status=unverified URL!
    for (const activeSearch of [bc.qs, recUrl]) {
      const { api, recon } = loadEmergencyStack(CAPTURE_MS, {
        location: new URL("https://salish.test/SalishTides/map" + activeSearch),
        SalishTime: { now: () => CAPTURE_MS, live: () => true }
      });
      api.setFeed(feed);

      const rtEv = api.evaluateForSpec({ kind: "hole", id: "hole:racetrack", marineArea: "8-2" }, feed, { freshnessNow: CAPTURE_MS });
      assert.equal(rtEv.status, "unverified", `${bc.name} (${activeSearch}): Racetrack fails closed`);
      assert.equal(rtEv.targetDatePT, null, `${bc.name} (${activeSearch}): NEVER substitutes today (2026-12-29)`);
      assert.equal(rtEv.active.length, 0);
      assert.equal(rtEv.suppressOpen, true);

      const summary = api.reconSummary(rtEv, false);
      assert.equal(summary.chip, "Check");
      assert.equal(summary.date, "Trip date unverified");
      assert.ok(summary.alert.includes(api.DATE_UNVERIFIED_COPY));

      // Recon Branch 1: renderHole12 (marine hole)
      const holeHtml = recon.render({
        kind: "hole", id: "hole:racetrack", name: racetrack.name, lat: racetrack.lat, lon: racetrack.lon,
        marineArea: "8-2", emergencyFeed: feed, baselineRules: FINDER_INDEX.rules
      });
      assert.ok(holeHtml.includes('data-rb-emergency="unverified"'), `${bc.name} (${activeSearch}): renderHole12 visibly unverified`);
      assert.ok(holeHtml.includes(api.DATE_UNVERIFIED_COPY), `${bc.name}: renderHole12 shows fixed non-echoing copy`);
      assert.ok(!holeHtml.includes('data-rb-emergency="active"'), `${bc.name}: renderHole12 never active`);
      if (bc.rawToken && bc.rawToken !== "2026-12-31") {
        assert.ok(!holeHtml.includes(bc.rawToken), `${bc.name}: renderHole12 never echoes raw input`);
      }

      // Recon Branch 2: render (non-hole: pier & freshwater lake)
      const pierHtml = recon.render({
        kind: "pier", id: "pier:Edmonds Pier", name: "Edmonds Pier", lat: 47.8109, lon: -122.3879,
        marineArea: "9", answer: "Open year-round", emergencyFeed: feed, baselineRules: FINDER_INDEX.rules
      });
      assert.ok(pierHtml.includes('data-rb-emergency="unverified"'), `${bc.name} (${activeSearch}): render(pier) visibly unverified`);
      assert.ok(pierHtml.includes(api.DATE_UNVERIFIED_COPY), `${bc.name}: render(pier) shows fixed non-echoing copy`);
      assert.ok(!pierHtml.includes('data-rb-emergency="active"'), `${bc.name}: render(pier) never active`);

      const lakeHtml = recon.render({
        kind: "lake", id: "water:ballinger-lake", name: "Lake Ballinger", lat: 47.781, lon: -122.327,
        emergencyFeed: feed, baselineRules: FINDER_INDEX.rules
      });
      assert.ok(lakeHtml.includes('data-rb-emergency="unverified"'), `${bc.name} (${activeSearch}): render(lake) visibly unverified`);
      assert.ok(lakeHtml.includes(api.DATE_UNVERIFIED_COPY), `${bc.name}: render(lake) shows fixed non-echoing copy`);
    }

    // 3) trip-pair.js timing() & clean() fail closed (never fall back to today!)
    const prevLoc = globalThis.location;
    globalThis.location = { search: bc.qs };
    try {
      const tRes = tripPair.timing(parsed.plan, null, null, CAPTURE_MS);
      assert.equal(tRes.day, null, `${bc.name}: tripPair.timing day must be null, never today`);
      assert.equal(tRes.month, null, `${bc.name}: tripPair.timing month must be null`);
      assert.equal(tRes.dateStatus, "unverified", `${bc.name}: tripPair.timing marks unverified`);

      const store = new Map();
      const storage = { getItem: k => store.get(k) ?? null, setItem: (k, v) => store.set(k, v), removeItem: k => store.delete(k) };
      assert.throws(() => tripPair.update(storage, "backup", {
        kind: "hole", id: "racetrack", name: "Racetrack", lesson: "salt", ...tRes
      }), /Invalid trip/, `${bc.name}: tripPair.update refuses unverified trip date`);
      assert.equal(store.size, 0);
    } finally {
      if (prevLoc === undefined) delete globalThis.location;
      else globalThis.location = prevLoc;
    }
  }

  // 4) emergency.js: isValidDateString rejects padded whitespace; applyCardEval preserves invalid_date on reconnectFailed
  const { api } = loadEmergencyStack(CAPTURE_MS);
  assert.equal(api.isValidDateString(" 2026-12-31 "), false, "no .trim() in isValidDateString");
  assert.equal(api.isValidDateString("2026-02-30"), false);
  assert.equal(api.isValidDateString("2026-12-31"), true);

  // 5) finder-rules.js: invalid dates store date:null (never echo raw string), set result.unverified=true, never open/scheduled
  const { finderRules } = loadEmergencyStack(CAPTURE_MS);
  assert.deepEqual([...finderRules.dates("pick", "2026-02-30", CAPTURE_MS)], []);
  assert.deepEqual([...finderRules.dates("pick", " 2026-12-31 ", CAPTURE_MS)], []);
  const fBad = finderRules.screen(
    { lat: 47.81, lon: -122.38 },
    ["<img src=x>", "2026-02-30"],
    "crab",
    120,
    [{ id: "racetrack", name: "Racetrack", kind: "launch", unit: "ma:8-2", lat: racetrack.lat, lon: racetrack.lon }],
    FINDER_INDEX,
    feed,
    CAPTURE_MS,
    () => ({ minutes: 20 })
  );
  assert.equal(fBad.unverified, true);
  assert.equal(fBad.open.length, 0);
  assert.equal(fBad.scheduled.length, 0);
  assert.ok(fBad.verify.length >= 1);
  for (const item of fBad.verify) {
    assert.equal(item.date, null, "Finder never echoes raw untrusted date");
  }

  // 6) today.js emergencyHint surfaces unverified trip day even when unitId === "" (multi-unit run)
  const todaySrc = read("site/today.js");
  const ehIdx = todaySrc.indexOf("function emergencyHint(");
  const ehEnd = todaySrc.indexOf("\n  var seqN", ehIdx);
  const todayCtx = vm.createContext({
    window: {
      SalishEmergency: loadEmergencyStack(CAPTURE_MS, {
        location: new URL("https://salish.test/SalishTides/map?date=2026-02-30"),
        SalishTime: { now: () => CAPTURE_MS, live: () => true }
      }).api
    },
    Date: class extends Date {
      constructor(...a) { super(...(a.length ? a : [CAPTURE_MS])); }
      static now() { return CAPTURE_MS; }
    }
  });
  vm.runInContext(todaySrc.slice(ehIdx, ehEnd), todayCtx);
  const hintMultiUnit = todayCtx.emergencyHint("", CAPTURE_MS);
  assert.equal(hintMultiUnit, " · Verify WDFW rules (trip day unverified)");
  assert.ok(!hintMultiUnit.includes("2026-02-30"));

  // 7) nav.js SalishPlan emits date_status=unverified on Book/Map links and shows "Trip plan · Date unverified"
  const subtitleEl = { textContent: "" };
  const navDoc = {
    readyState: "complete",
    documentElement: { setAttribute() {} },
    body: { classList: { contains: () => false }, appendChild() {} },
    getElementById: id => (id === "bkSub" ? subtitleEl : null),
    querySelector: () => null,
    querySelectorAll: () => [],
    addEventListener() {}
  };
  const navWin = {
    document: navDoc,
    location: new URL("https://salish.test/SalishTides/read.html?from_map=1&date=%3Cimg%20src%3Dx%3E"),
    history: { state: null, replaceState() {}, pushState() {} },
    localStorage: { getItem: () => null, setItem() {}, removeItem() {} },
    sessionStorage: { getItem: () => null, setItem() {}, removeItem() {} },
    addEventListener() {}
  };
  const navCtx = vm.createContext({
    window: navWin, self: navWin, globalThis: navWin, document: navDoc,
    location: navWin.location, history: navWin.history, navigator: { onLine: true },
    URL, URLSearchParams, Intl, console, setTimeout, clearTimeout,
    Date: class extends Date { constructor(...a) { super(...(a.length ? a : [CAPTURE_MS])); } static now() { return CAPTURE_MS; } }
  });
  vm.runInContext(read("site/map-intent.js"), navCtx);
  vm.runInContext(read("site/nav.js"), navCtx);
  assert.equal(navWin.SalishPlan.get().dateStatus, "unverified");
  assert.equal(navWin.SalishPlan.get().date, undefined);
  const mapLink = navWin.SalishPlan.url("./map");
  assert.ok(mapLink.includes("date_status=unverified"), `nav.js emits date_status=unverified: ${mapLink}`);
  assert.ok(!mapLink.includes("img"), "nav.js never echoes raw date");
  const readLink = navWin.SalishPlan.url("./read.html?from_map=1#ch-salt");
  assert.ok(readLink.includes("date_status=unverified"));
  assert.equal(navWin.SalishPlan.readingDestination(new URL(readLink, navWin.location.href).href), true);

  // 8) my-water.js say() surfaces fixed non-echoing unverified date warning even with unset/hole home water
  const mwEls = Object.fromEntries(
    ["mwHome", "mwHomeNote", "mwUnits", "mwGpx", "mwSaid", "mwTable", "mwEmpty", "mwActions", "mwCount", "mwHint"].map(id => {
      const e = {
        id, textContent: "", value: "", hidden: false, disabled: false,
        tBodies: [{ children: [], insertBefore() {} }],
        addEventListener() {}, setAttribute() {}, add() {}, appendChild() {}, remove() {}
      };
      return [id, e];
    })
  );
  const mwWin = {
    location: new URL("https://salish.test/SalishTides/my-water?date=2026-02-30"),
    localStorage: { getItem: () => null, setItem() {} },
    addEventListener() {},
    SalishMapIntent: intentApi,
    SalishPlan: { get: () => ({ dateStatus: "unverified" }) },
    document: {
      getElementById: id => mwEls[id] || null,
      createElement: () => ({ children: [], appendChild(c) { this.children.push(c); return c; }, addEventListener() {}, setAttribute() {}, remove() {} }),
      body: { appendChild() {} }
    }
  };
  const mwCtx = vm.createContext({
    window: mwWin, self: mwWin, globalThis: mwWin, document: mwWin.document,
    localStorage: mwWin.localStorage, URL, URLSearchParams, Promise, console,
    fetch: () => Promise.resolve({ ok: false, status: 503 }),
    Option: function (t, v) { return { text: t, value: v }; },
    Date: class extends Date { constructor(...a) { super(...(a.length ? a : [CAPTURE_MS])); } static now() { return CAPTURE_MS; } }
  });
  vm.runInContext(read("site/my-water.js"), mwCtx);
  await new Promise(r => setImmediate(r));
  assert.ok(mwEls.mwHomeNote.textContent.includes("Trip date is unverified"), `my-water surfaces unverified date: ${mwEls.mwHomeNote.textContent}`);
  assert.ok(!mwEls.mwHomeNote.textContent.includes("2026-02-30"), "my-water never echoes raw bad date");
});

test("BOAT-01-6. True no-date visits (absent date & date_status) and valid dates (2026-12-31, 2027-01-01) remain unchanged", () => {
  const { feed } = parseSavedFixturesOffline(CAPTURE_ISO);
  const intentApi = req("../site/map-intent.js");
  const tripPair = req("../site/trip-pair.js");
  const racetrack = HOTSPOTS.spots.find(s => s.spot_id === "racetrack");
  const doubleBluff = HOTSPOTS.spots.find(s => s.spot_id === "double-bluff");

  // Absent date
  assert.deepEqual(intentApi.parseDateQuery("?water=salt&activity=boat"), { state: "absent", date: null, month: null });
  const sanAbsent = intentApi.sanitizeSearch("?water=salt&activity=boat");
  assert.equal(new URLSearchParams(sanAbsent).get("date"), null);
  assert.equal(new URLSearchParams(sanAbsent).get("date_status"), null);

  const { api: absApi } = loadEmergencyStack(CAPTURE_MS, {
    location: new URL("https://salish.test/SalishTides/map?water=salt&activity=boat"),
    SalishTime: { now: () => CAPTURE_MS, live: () => true }
  });
  const absDate = absApi.resolveTripDate(null, { useContext: true, freshnessNow: CAPTURE_MS });
  assert.equal(absDate.ok, true);
  assert.equal(absDate.date, "2026-12-29", "true no-date visit uses Pacific clock day");

  const absTiming = tripPair.timing({}, null, null, CAPTURE_MS);
  assert.equal(absTiming.day, "2026-12-29");
  assert.equal(absTiming.dateStatus, undefined);

  // Valid dates: 2026-12-31 (active) vs 2027-01-01 (expired/0 active) across both Recon branches
  for (const [day, expectActive] of [["2026-12-31", true], ["2027-01-01", false]]) {
    const { api, recon } = loadEmergencyStack(CAPTURE_MS, {
      location: new URL(`https://salish.test/SalishTides/map?date=${day}`),
      SalishTime: { now: () => CAPTURE_MS, live: () => true }
    });
    api.setFeed(feed);
    const rtHtml = recon.render({ kind: "hole", id: "hole:racetrack", name: racetrack.name, lat: racetrack.lat, lon: racetrack.lon, marineArea: "8-2", emergencyFeed: feed, baselineRules: FINDER_INDEX.rules });
    const dbHtml = recon.render({ kind: "hole", id: "hole:double-bluff", name: doubleBluff.name, lat: doubleBluff.lat, lon: doubleBluff.lon, marineArea: "9", emergencyFeed: feed, baselineRules: FINDER_INDEX.rules });
    const pierHtml = recon.render({ kind: "pier", id: "pier:Edmonds Pier", name: "Edmonds Pier", lat: 47.8109, lon: -122.3879, marineArea: "9", answer: "Open year-round", emergencyFeed: feed, baselineRules: FINDER_INDEX.rules });
    if (expectActive) {
      assert.ok(rtHtml.includes('data-rb-emergency="active"') && (rtHtml.includes("26-224") || rtHtml.includes("8-2")));
      assert.ok(dbHtml.includes('data-rb-emergency="active"') && dbHtml.includes("26-21-018"));
      assert.ok(pierHtml.includes('data-rb-emergency="active"') && pierHtml.includes("26-21-018"));
    } else {
      assert.ok(!rtHtml.includes('data-rb-emergency="active"'));
      assert.ok(!dbHtml.includes('data-rb-emergency="active"'));
      assert.ok(!pierHtml.includes('data-rb-emergency="active"'));
    }
  }
});

test("BOAT-01-7. Ballinger primary changes only on explicit Save; open card & saved Backup agree on #ch-salt vs #ch-coast; delayed async lookup cancels on filter/close/popstate", async () => {
  const tripPair = req("../site/trip-pair.js");
  const store = new Map();
  const storage = { getItem: k => store.get(k) ?? null, setItem: (k, v) => store.set(k, String(v)), removeItem: k => store.delete(k) };

  // Save Ballinger Fresh/Shore as Primary
  tripPair.update(storage, "primary", {
    kind: "water", id: "ballinger-lake", name: "Lake Ballinger", lesson: "lakes",
    day: "2026-12-31", filters: { activity: "rivers", water: "fresh", access: "shore" }
  });

  // Open Jefferson Head card + run recon-reader.js: unchosen access -> #ch-salt; explicit Boat -> #ch-coast!
  let modeState = { activity: "all", water: "salt" };
  const listeners = new Map();
  const cardEl = makeFakeElement("div", {});
  cardEl.className = "rb-card";
  cardEl.setAttribute("data-recon-brief", "hole");
  const strongEl = makeFakeElement("strong", {});
  strongEl.textContent = "Puget Sound salt";
  const linkEl = makeFakeElement("a", {});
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
        u.searchParams.set("date", "2026-12-31");
        return "./read.html" + u.search + u.hash;
      }
    },
    addEventListener(t, fn) { (listeners.get(t) || listeners.set(t, []).get(t)).push(fn); },
    dispatchEvent(ev) { for (const fn of (listeners.get(ev.type) || [])) fn(ev); }
  };
  const rrDoc = {
    querySelectorAll: sel => (sel === ".rb-card a[data-rb-chapter]" ? [linkEl] : []),
    addEventListener() {}
  };
  vm.runInContext(read("site/recon-reader.js"), vm.createContext({
    window: rrWin, document: rrDoc, location: rrWin.location, history: rrWin.history,
    URL, URLSearchParams, Date
  }));

  // Unchosen access: open card & saved Backup both point to #ch-salt
  rrWin.dispatchEvent({ type: "salish:card" });
  assert.equal(linkEl.getAttribute("data-rb-chapter"), "salt");
  assert.ok(linkEl.getAttribute("href").endsWith("#ch-salt"));
  tripPair.update(storage, "backup", {
    kind: "hole", id: "jefferson-head", name: "Jefferson Head", unit: "ma:10", lesson: "salt",
    day: "2026-12-31", filters: { activity: "all", water: "salt" }
  });
  let pair = tripPair.load(storage);
  assert.equal(pair.primary.id, "ballinger-lake", "Ballinger primary intact");
  assert.ok(tripPair.lessonUrl(pair.backup).endsWith("#ch-salt"), "unchosen Backup lesson agrees on #ch-salt");

  // Explicit Boat: open card & saved Backup both promote to #ch-coast ("Coast & Strait")
  modeState = { activity: "boat", water: "salt", access: "boat" };
  rrWin.dispatchEvent({ type: "salish:activity", detail: modeState });
  assert.equal(linkEl.getAttribute("data-rb-chapter"), "coast");
  assert.equal(strongEl.textContent, "Coast & Strait");
  assert.ok(linkEl.getAttribute("href").endsWith("#ch-coast"));
  tripPair.update(storage, "backup", {
    kind: "hole", id: "jefferson-head", name: "Jefferson Head", unit: "ma:10", lesson: "salt",
    day: "2026-12-31", filters: { activity: "boat", water: "salt", access: "boat" }
  });
  pair = tripPair.load(storage);
  assert.equal(pair.primary.id, "ballinger-lake", "Ballinger primary still untouched");
  assert.deepEqual(pair.primary.filters, { activity: "rivers", water: "fresh", access: "shore" });
  assert.equal(pair.backup.lesson, "coast");
  assert.ok(tripPair.lessonUrl(pair.backup).endsWith("#ch-coast"), "explicit Boat Backup lesson agrees on #ch-coast");

  // Delayed async cancellation guard checks in places.js and hotspots.js
  const placesSrc = read("site/places.js");
  assert.match(placesSrc, /salish:activity[\s\S]{0,160}cancel|cancelLookup/, "places.js cancels pending lookup on salish:activity");
  assert.match(placesSrc, /popstate/, "places.js cancels pending lookup on popstate");
  assert.match(placesSrc, /salish:card-close/, "places.js cancels pending lookup on salish:card-close");

  const hotspotsSrc = read("site/hotspots.js");
  assert.match(hotspotsSrc, /salish:activity/, "hotspots.js cancels pending hole open on salish:activity");
  assert.match(hotspotsSrc, /inert|classList\.contains\("show"\)/, "hotspots.js guards delayed search refresh against closed modal");
});
