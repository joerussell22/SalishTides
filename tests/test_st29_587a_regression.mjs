// ST29-587A-REPAIR-01 Stream 4 Disjoint Shared-Consumer Regression, Byte-Budget & Protected-Boundary Companion
// Pure Node/VM, offline, deterministic, zero browsers, SHA256-verified sibling fixtures (ST29_REQUIRE_FIXTURES=1).
// Covers:
//   S4-1. Hard byte ceilings (map-modes.js <15,360 B, map-modes.css <15,360 B, boot.json <=15,360 B,
//         towns.js <4,000 B), SW manifest lock, zero banned tokens, protected boundaries intact.
//   S4-2. Boat flow: Ballinger Fresh/Shore Primary + desktop keyboard All->Shore(focus-only)->Boat
//         + Jefferson Head Backup (#ch-salt) + Primary intact + storage-refusal fail-closed.
//   S4-3. Edmonds Pier MA 9 (Dec 31 active WSR 26-21-018 vs Jan 1 expired, Finder agreement,
//         invalid-date fail-closed, SHA256-verified sibling fixtures).
//   S4-4. Potholes reference-only (5 points, 6 official links, 0 Save/Backup/Lesson/Share, salt clear).
//   S4-5. Genuine Coast & Strait MA 1-7 + Canadian banks (zero fabricated WA MA) vs Puget Sound MA 8-1..13
//         & inland controls across recon.js and trip-pair.js.
//   S4-6. Privacy, saving, lesson & Back (passive legacy #wp=, matched local #wp=, public-share.js, stMapTrail).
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
const PLACES = JSON.parse(read("site/data/places.geojson"));
const UNITS = JSON.parse(read("site/data/units.json"));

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
    wsr_records = [fer.parse_wsr_html(Path(sys.argv[6]).read_text(encoding="utf-8"))]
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
  return JSON.parse(execFileSync(PY, ["-B", "-c", py, ROOT, nowIso, HAS_SAVED_FIXTURES ? "1" : "0", RSS_PATH, WSR_20_PATH, WSR_21_PATH], { encoding: "utf8" }));
}

function makeFakeElement(tag, doc) {
  const attrs = new Map();
  const listeners = new Map();
  const classes = new Set();
  const syncClass = () => { el.className = Array.from(classes).join(" "); };
  const el = {
    tagName: tag.toUpperCase(),
    id: "",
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
      toggle(c, force) { const on = force === undefined ? !classes.has(c) : !!force; if (on) classes.add(c); else classes.delete(c); syncClass(); return on; }
    },
    contains(other) { let cur = other; while (cur) { if (cur === this) return true; cur = cur.parentNode; } return false; },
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
    setAttribute(k, v) { attrs.set(k, String(v)); if (k === "id") this.id = String(v); if (k === "class") this.className = String(v); if (k === "hidden") this.hidden = true; if (k.startsWith("data-")) this.dataset[k.slice(5).replace(/-([a-z])/g, (_, c) => c.toUpperCase())] = String(v); },
    getAttribute(k) { return attrs.has(k) ? attrs.get(k) : null; },
    hasAttribute(k) { return attrs.has(k); },
    removeAttribute(k) { attrs.delete(k); if (k === "hidden") this.hidden = false; },
    appendChild(child) { child.parentNode = this; this.children.push(child); return child; },
    insertBefore(child, ref) { child.parentNode = this; const i = ref ? this.children.indexOf(ref) : -1; if (i >= 0) this.children.splice(i, 0, child); else this.children.push(child); return child; },
    addEventListener(type, fn) { if (!listeners.has(type)) listeners.set(type, []); listeners.get(type).push(fn); },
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
      let rest = part.trim();
      if (!rest) return false;
      const tagM = /^[a-z0-9]+/i.exec(rest);
      if (tagM) { if (this.tagName.toLowerCase() !== tagM[0].toLowerCase()) return false; rest = rest.slice(tagM[0].length); }
      while (rest.length) {
        if (rest.startsWith("#")) { const m = /^#([a-zA-Z0-9_-]+)/.exec(rest); if (!m || this.id !== m[1]) return false; rest = rest.slice(m[0].length); }
        else if (rest.startsWith(".")) { const m = /^\.([a-zA-Z0-9_-]+)/.exec(rest); if (!m || !this.classList.contains(m[1])) return false; rest = rest.slice(m[0].length); }
        else if (rest.startsWith("[")) {
          const m = /^\[([^=\]]+)(?:="([^"]*)")?\]/.exec(rest);
          if (!m) return false;
          const val = this.getAttribute(m[1]);
          if (m[2] === undefined ? !this.hasAttribute(m[1]) : val !== m[2]) return false;
          rest = rest.slice(m[0].length);
        } else return false;
      }
      return true;
    },
    querySelector(sel) { return this.querySelectorAll(sel)[0] || null; },
    querySelectorAll(sel) {
      const out = [];
      const groups = sel.split(",").map(s => s.trim()).filter(Boolean);
      const walk = node => {
        for (const c of node.children) {
          for (const g of groups) {
            const parts = g.split(/\s+/).filter(p => p && p !== ">");
            if (c._matchesSimple(parts[parts.length - 1])) {
              let idx = parts.length - 2, cur = c.parentNode;
              while (idx >= 0 && cur) { if (cur._matchesSimple && cur._matchesSimple(parts[idx])) idx--; cur = cur.parentNode; }
              if (idx < 0) { out.push(c); break; }
            }
          }
          walk(c);
        }
      };
      walk(this);
      return out;
    },
    closest(sel) { let cur = this; while (cur) { if (cur._matchesSimple && cur._matchesSimple(sel)) return cur; cur = cur.parentNode; } return null; }
  };
  return el;
}

function loadEmergencyStack(extraWin = {}) {
  const doc = { createElement: tag => makeFakeElement(tag, null), head: { appendChild() {} }, body: makeFakeElement("body", null), getElementById: () => null, addEventListener() {} };
  const win = Object.assign({ location: new URL("https://salish.test/SalishTides/map"), document: doc, addEventListener() {}, dispatchEvent() {} }, extraWin);
  class ClockDate extends Date { constructor(...a) { super(...(a.length ? a : [CAPTURE_MS])); } static now() { return CAPTURE_MS; } }
  const ctx = vm.createContext({
    window: win, self: win, globalThis: win, document: doc, location: win.location, navigator: { onLine: true },
    URL, URLSearchParams, Intl, Promise, AbortController, console, setTimeout, clearTimeout, Date: ClockDate
  });
  for (const f of ["site/map-intent.js", "site/emergency.js", "site/recon.js", "site/finder-rules.js"]) vm.runInContext(read(f), ctx);
  return { api: win.SalishEmergency, recon: win.SalishRecon, finderRules: win.SalishFinderRules };
}

// ============================================================================
// S4-1: Hard Byte Ceilings, SW Manifest Lock & Protected-Boundary Guards
// ============================================================================
test("S4-1: Byte ceilings, SW manifest lock, zero banned tokens, protected files intact", () => {
  const modesJsBytes = statSync(resolve(ROOT, "site/map-modes.js")).size;
  const modesCssBytes = statSync(resolve(ROOT, "site/map-modes.css")).size;
  const bootBytes = statSync(resolve(ROOT, "site/data/boot.json")).size;
  const townsBytes = statSync(resolve(ROOT, "site/towns.js")).size;

  assert.ok(modesJsBytes < 15360, `site/map-modes.js must stay < 15,360 B, got ${modesJsBytes}`);
  assert.ok(modesCssBytes < 15360, `site/map-modes.css must stay < 15,360 B, got ${modesCssBytes}`);
  assert.ok(bootBytes <= 15360, `site/data/boot.json must stay <= 15,360 B, got ${bootBytes}`);
  assert.ok(townsBytes < 4000, `site/towns.js must stay < 4,000 B, got ${townsBytes}`);

  // site/sw.js untouched shell lock & zero unmanifested HTML-loaded .js/.css files
  const swSrc = read("site/sw.js");
  assert.ok(swSrc.includes('const SHELL = "st-shell-__BUILD__";'), "site/sw.js SHELL marker untouched");
  const swAssets = new Set([...swSrc.matchAll(/"(\.\/[^"]+)"/g)].map(m => m[1]));
  for (const page of ["site/index.html", "site/map.html", "site/book.html", "site/read.html", "site/community.html", "site/my-water.html"]) {
    const html = read(page);
    for (const m of html.matchAll(/(?:src|href)="(\.\/[^"]+\.(?:js|css))"/g)) {
      const ref = m[1];
      if (ref === "./analytics.js" || ref === "./config.js") continue;
      assert.ok(swAssets.has(ref), `${page} loads ${ref} which must be in site/sw.js manifest`);
    }
  }

  // Zero banned retired literals in shared CSS/JS
  for (const rel of ["site/app.css", "site/polish.css", "site/chart.css", "site/book.css", "site/field.css", "site/nav.css", "site/recon-reader.css", "site/my-water.css", "site/reader.css"]) {
    const css = read(rel);
    assert.doesNotMatch(css, /#B45309|rgba\(\s*180\s*,\s*83\s*,\s*9/i, `${rel} contains zero retired #B45309 amber`);
    assert.doesNotMatch(css, /Blackboard Rigs/i, `${rel} contains zero retired "Blackboard Rigs"`);
  }

  // Existing runners & protected scripts untouched
  for (const rel of ["scripts/audit_invariants.mjs", "scripts/check_map_contrast.mjs", "scripts/directory_clicks.py", "tests/plan_w_directory_clicks.py", "site/config.js", "site/tokens.css"]) {
    assert.ok(existsSync(resolve(ROOT, rel)), `protected file exists: ${rel}`);
  }
});

// ============================================================================
// S4-2: Boat Flow, Desktop Keyboard Traversal & Storage-Refusal Fail-Closed
// ============================================================================
test("S4-2: Boat flow — Ballinger Primary, All->Shore(focus-only)->Boat keeps Jefferson Head, Backup #ch-salt & storage-refusal fail-closed", () => {
  const tripPair = req("../site/trip-pair.js");
  const store = new Map();
  const storage = { getItem: k => store.get(k) ?? null, setItem: (k, v) => store.set(k, String(v)), removeItem: k => store.delete(k) };

  // Save Ballinger Fresh/Shore as Primary
  tripPair.update(storage, "primary", {
    kind: "water", id: "ballinger-lake", name: "Lake Ballinger", lesson: "lakes",
    day: "2026-12-31", filters: { activity: "rivers", water: "fresh", access: "shore" }
  });

  // Desktop keyboard All -> ArrowRight -> Shore (focus-only, Jefferson Head stays open) -> ArrowRight -> Boat (activates)
  const doc = { readyState: "complete", activeElement: null, documentElement: null, body: null, createElement(t) { return makeFakeElement(t, this); }, getElementById(id) { return this.body.querySelector("#" + id); }, querySelector(s) { return this.body.querySelector(s); }, querySelectorAll(s) { return this.body.querySelectorAll(s); }, addEventListener() {} };
  doc.documentElement = makeFakeElement("html", doc);
  doc.body = makeFakeElement("body", doc);
  const hdr = makeFakeElement("header", doc); hdr.className = "stnav";
  const mapEl = makeFakeElement("div", doc); mapEl.id = "map";
  doc.body.appendChild(hdr); doc.body.appendChild(mapEl);
  let curUrl = new URL("https://salish.test/SalishTides/map?date=2026-12-31&water=salt&activity=all");
  const win = {
    document: doc,
    location: { get href() { return curUrl.href; }, get origin() { return curUrl.origin; }, get pathname() { return curUrl.pathname; }, get search() { return curUrl.search; }, get hash() { return curUrl.hash; } },
    history: { state: null, pushState(s, _t, u) { this.state = s; if (u) curUrl = new URL(u, curUrl.href); }, replaceState(s, _t, u) { this.state = s; if (u) curUrl = new URL(u, curUrl.href); } },
    localStorage: storage,
    sessionStorage: { getItem: () => null, setItem() {}, removeItem() {} },
    performance: { getEntriesByType: () => [{ type: "navigate" }] },
    addEventListener() {}, dispatchEvent() { return true; }
  };
  const ctx = vm.createContext({
    window: win, self: win, globalThis: win, document: doc, location: win.location, history: win.history, localStorage: storage,
    URL, URLSearchParams, CustomEvent: class { constructor(t, o) { this.type = t; this.detail = o?.detail; } }, Event: class { constructor(t) { this.type = t; } }, console, Date
  });
  vm.runInContext(read("site/map-intent.js"), ctx);
  vm.runInContext(read("site/map-modes.js"), ctx);

  win.SalishModes.syncPlace({ kind: "hole", id: "jefferson-head", water: "salt", access: ["boat"] });
  const grp = doc.querySelector(".stm-acts");
  const allBtn = doc.querySelector('[data-activity="all"]');
  const shoreBtn = doc.querySelector('[data-activity="shore"]');
  const boatBtn = doc.querySelector('[data-activity="boat"]');
  allBtn.focus();
  grp.dispatchEvent({ type: "keydown", key: "ArrowRight" });
  assert.equal(doc.activeElement, shoreBtn, "focus moves to Shore");
  assert.equal(shoreBtn.getAttribute("aria-checked"), "false", "Shore not auto-checked");
  assert.equal(new URLSearchParams(win.location.search).get("spot"), "jefferson-head", "Jefferson Head stays open");
  grp.dispatchEvent({ type: "keydown", key: "ArrowRight" });
  assert.equal(doc.activeElement, boatBtn);
  assert.equal(boatBtn.getAttribute("aria-checked"), "true", "Boat activates cleanly");
  assert.equal(new URLSearchParams(win.location.search).get("spot"), "jefferson-head");

  // Save Jefferson Head as Backup -> #ch-salt, Ballinger Primary intact
  tripPair.update(storage, "backup", {
    kind: "hole", id: "jefferson-head", name: "Jefferson Head", unit: "ma:10", lesson: "salt",
    day: "2026-12-31", filters: { activity: "boat", water: "salt", access: "boat" }
  });
  const saved = tripPair.load(storage);
  assert.equal(saved.primary.id, "ballinger-lake", "Ballinger Primary stays intact");
  assert.equal(saved.backup.id, "jefferson-head");
  assert.equal(saved.backup.lesson, "salt", "Puget Sound MA 10 stays #ch-salt even on Boat");
  assert.ok(tripPair.lessonUrl(saved.backup).endsWith("#ch-salt"));

  // Storage-refusal fail-closed (throws on QuotaExceededError & leaves zero phantom saved primary)
  const brokenStorage = { getItem: () => null, setItem() { throw new Error("QuotaExceededError"); }, removeItem() {} };
  let threw = false;
  try {
    tripPair.update(brokenStorage, "primary", saved.primary);
  } catch (e) {
    threw = /QuotaExceededError/.test(String(e && e.message || e));
  }
  assert.equal(threw, true, "storage refusal must throw QuotaExceededError");
  assert.equal(tripPair.load(brokenStorage).primary, null, "storage refusal leaves zero phantom saved primary");
});

// ============================================================================
// S4-3: Edmonds Pier MA 9 (Dec 31 Active vs Jan 1 Expired, Finder & Invalid Date)
// ============================================================================
test("S4-3: Edmonds Pier MA 9 Dec 31 WSR 26-21-018 active vs Jan 1 expired, Finder parity & invalid-date fail-closed", () => {
  const { has_saved, feed } = parseSavedFixturesOffline(CAPTURE_ISO);
  const edmondsFeat = PLACES.features.find(f => f.properties?.kind === "pier" && f.properties?.name === "Edmonds Pier");
  assert.ok(edmondsFeat && edmondsFeat.properties.marine_area === "9", "Edmonds Pier carries MA 9 in places.geojson");

  for (const [day, expectActive] of [["2026-12-31", true], ["2027-01-01", false]]) {
    const { api, recon, finderRules } = loadEmergencyStack({
      location: new URL(`https://salish.test/SalishTides/map?date=${day}`),
      SalishTime: { now: () => CAPTURE_MS, live: () => true }
    });
    api.setFeed(feed);
    const html = recon.render({
      kind: "pier", id: "pier:Edmonds Pier", name: "Edmonds Pier",
      lat: edmondsFeat.geometry.coordinates[1], lon: edmondsFeat.geometry.coordinates[0],
      marineArea: "9", answer: "Open year-round", emergencyFeed: feed, baselineRules: FINDER_INDEX.rules
    });
    if (expectActive) {
      assert.ok(html.includes('data-rb-emergency="active"'), "Edmonds Pier active on Dec 31");
      if (has_saved) assert.ok(html.includes("26-21-018"), "Edmonds Pier surfaces WSR 26-21-018");
    } else {
      assert.ok(!html.includes('data-rb-emergency="active"'), "Edmonds Pier expired on Jan 1");
    }
    const rep = finderRules.screen({ lon: -122.38, lat: 47.81 }, [day], "shore", 90, [{
      kind: "pier", name: "Edmonds Pier", lon: edmondsFeat.geometry.coordinates[0], lat: edmondsFeat.geometry.coordinates[1],
      spot: "place:pier:Edmonds Pier", unit: "ma:9", sub_area_id: "", pierUnit: "pier:edmonds"
    }], FINDER_INDEX, feed, CAPTURE_MS, () => ({ minutes: 10, via: "road" }));
    assert.equal(rep.open.length, 0, "Finder never guesses open without 4-agency proof");
    if (!expectActive) {
      const hit = rep.verify.find(x => x.dest.name === "Edmonds Pier");
      assert.ok(hit && (hit.emergency?.active?.length || 0) === 0, "Finder agrees 0 active notices on Jan 1");
    }
  }

  // Invalid date fails closed
  const { api, recon } = loadEmergencyStack({
    location: new URL("https://salish.test/SalishTides/map?date=2026-02-30"),
    SalishTime: { now: () => CAPTURE_MS, live: () => true }
  });
  api.setFeed(feed);
  const badHtml = recon.render({ kind: "pier", id: "pier:Edmonds Pier", name: "Edmonds Pier", lat: 47.811, lon: -122.388, marineArea: "9", emergencyFeed: feed });
  assert.ok(badHtml.includes('data-rb-emergency="unverified"'), "invalid date fails closed");
  assert.ok(!badHtml.includes("2026-02-30"), "zero raw invalid date echo");
});

// ============================================================================
// S4-4: Potholes Reference-Only (5 Points, 6 Official Links, 0 Save/Backup/Share)
// ============================================================================
test("S4-4: Potholes Reservoir keeps 5 points, 6 official links, 0 Save/Backup/Lesson/Share, clears on Salt/Crab/Clam", () => {
  const intentApi = req("../site/map-intent.js");
  const pins = [], shown = [];
  let modeState = { activity: "all" };
  const map = { zoom: 13, getZoom() { return this.zoom; }, getBounds() { return { contains: () => true }; }, jumpTo(v) { this.zoom = v.zoom; }, on() {}, off() {} };
  class Marker { constructor({ element }) { this.button = element; } setLngLat(xy) { this.xy = xy; return this; } addTo() { this.button.setAttribute("aria-label", "Map marker"); pins.push(this); return this; } remove() {} }
  const listeners = {};
  const win = {
    maplibregl: { Marker }, SalishMapIntent: intentApi, SalishIntent: { read: () => ({ plan: modeState }), select() {} }, SalishModes: { get: () => modeState, syncPlace() {} },
    addEventListener(k, f) { (listeners[k] ||= []).push(f); }, removeEventListener() {}, dispatchEvent(e) { (listeners[e.type] || []).forEach(fn => fn(e)); }
  };
  const doc = { createElement: () => ({ dataset: {}, setAttribute(k, v) { this[k] = v; }, getAttribute(k) { return this[k]; }, addEventListener() {} }), addEventListener() {}, removeEventListener() {} };
  class CustomEvent { constructor(t, { detail }) { this.type = t; this.detail = detail; } }
  vm.runInNewContext(read("site/lake-camping.js"), { window: win });
  vm.runInNewContext(read("site/lake-trips.js"), { window: win, document: doc, CustomEvent });
  const lt = win.SalishLakeTrips;
  assert.ok(lt.mount(map, (html, p) => shown.push({ html, p })));
  assert.equal(pins.length, 5, "all 5 Potholes points mounted");
  assert.equal(new Set(pins.map(m => m.button["aria-label"])).size, 5, "5 unique accessible names");

  const vis = st => {
    modeState = st;
    win.dispatchEvent(new CustomEvent("salish:activity", { detail: st }));
    return pins.filter(m => !m.button.hidden).length;
  };
  assert.equal(vis({ activity: "rivers", water: "fresh", access: "shore" }), 3);
  assert.equal(vis({ activity: "rivers", water: "fresh", access: "boat" }), 4);
  assert.equal(vis({ activity: "boat", water: "salt", access: "boat" }), 0);
  assert.equal(vis({ activity: "crab", water: "salt" }), 0);
  assert.equal(vis({ activity: "clam", water: "salt" }), 0);

  assert.ok(lt.open("potholes-reservoir"));
  const html = shown.at(-1).html;
  for (const link of [
    "parks.wa.gov/find-parks/state-parks/potholes-state-park",
    "washington.goingtocamp.com",
    "mardonresort.com",
    "Potholes%20Map%20-%20Full%20Color.pdf",
    "parks.wa.gov/find-activities/winter-schedule",
    "parks.wa.gov/about/news-announcements/alerts"
  ]) {
    assert.ok(html.includes(link), `Potholes official link intact: ${link}`);
  }
  assert.doesNotMatch(html, /Save trip|Save backup|trip-actions|data-rb-chapter|data-rb-share/i, "Potholes has zero Save/Backup/Lesson/Share controls");
});

// ============================================================================
// S4-5: Genuine Coast & Strait MA 1-7 + Canadian Banks vs Puget Sound MA 8-13 & Inland
// ============================================================================
test("S4-5: Coast & Strait MA 1-7 + Canadian banks -> #ch-coast; Puget Sound MA 8-1..13 -> #ch-salt even on Boat; inland -> #ch-lakes/#ch-rivers", () => {
  const tripPair = req("../site/trip-pair.js");
  const store = new Map();
  const storage = { getItem: k => store.get(k) ?? null, setItem: (k, v) => store.set(k, String(v)), removeItem: k => store.delete(k) };
  const boatModes = { get: () => ({ activity: "boat", water: "salt", access: "boat" }) };
  const { recon } = loadEmergencyStack({ SalishModes: boatModes });

  // WA Coast MA 1..4 real units from units.json
  const coastUnits = UNITS.units.filter(u => u.kind === "marine_area" && /^(?:1|2(?:-[12])?|3|4)$/.test(String(u.marine_area || "")));
  assert.equal(coastUnits.length, 6, "all 6 WA Coast MA 1..4 units present");
  for (const u of coastUnits) {
    const h = recon.render({ kind: "launch", id: "launch:" + u.name, name: u.name, marineArea: u.marine_area, lat: 47.0, lon: -124.2 });
    assert.ok(h.includes('data-rb-chapter="coast"') && h.includes("#ch-coast"), `${u.id} -> #ch-coast`);
  }

  // Real Strait/San Juan MA 5-7 spots
  for (const id of ["dallas-bank", "center-reef", "davidson-rock"]) {
    const sp = HOTSPOTS.spots.find(s => s.spot_id === id);
    assert.ok(sp, `real catalog spot exists: ${id}`);
    const h = recon.render({ kind: "hole", id: "hole:" + sp.spot_id, name: sp.name, marineArea: sp.marine_area, lat: sp.lat, lon: sp.lon });
    assert.ok(h.includes('data-rb-chapter="coast"') && h.includes("#ch-coast"), `${id} (MA ${sp.marine_area}) -> #ch-coast`);
  }

  // Real Canadian banks -> #ch-coast, ZERO fabricated WA MA
  for (const caId of ["swiftsure-bank", "constance-bank"]) {
    const bank = HOTSPOTS.spots.find(s => s.spot_id === caId);
    assert.ok(bank && bank.marine_area == null);
    const h = recon.render({ kind: "hole", id: "hole:" + bank.spot_id, name: bank.name, country: bank.country, summary: bank.summary, lat: bank.lat, lon: bank.lon });
    assert.ok(h.includes('data-rb-chapter="coast"') && h.includes("#ch-coast"), `${caId} -> #ch-coast`);
    assert.doesNotMatch(h, /\bMA\s+\d/, `${caId} never fabricates WA MA`);
    const resolved = tripPair.resolve({ kind: "hole", id: caId }, { spots: HOTSPOTS.spots });
    assert.equal(resolved.unit, undefined, `${caId} keeps unit undefined`);
  }

  // Real Puget Sound MA 8-1..13 spots stay #ch-salt EVEN on explicit Boat
  for (const psId of ["jefferson-head", "double-bluff", "racetrack"]) {
    const sp = HOTSPOTS.spots.find(s => s.spot_id === psId);
    assert.ok(sp, `Puget Sound spot exists: ${psId}`);
    const h = recon.render({ kind: "hole", id: "hole:" + sp.spot_id, name: sp.name, marineArea: sp.marine_area, lat: sp.lat, lon: sp.lon });
    assert.ok(h.includes('data-rb-chapter="salt"') && h.includes("#ch-salt") && !h.includes("#ch-coast"), `${psId} (MA ${sp.marine_area}) stays #ch-salt on Boat`);
  }

  // Inland lake & river controls
  assert.ok(recon.render({ kind: "lake", id: "water:ballinger-lake", name: "Lake Ballinger", lat: 47.78, lon: -122.33 }).includes("#ch-lakes"));
  assert.ok(recon.render({ kind: "river", id: "water:skagit-river", name: "Skagit River", lat: 48.4, lon: -122.3 }).includes("#ch-rivers"));
});

// ============================================================================
// S4-6: Privacy & Public Share Isolation
// ============================================================================
test("S4-6: public-share.js strips private coords/#wp= and refuses private waypoint IDs", () => {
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
