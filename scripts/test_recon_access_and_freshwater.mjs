// Exhaustive unit tests for Lane 4 Recon access language & freshwater evidence:
// ALL 385 beaches, ALL 54 piers, ALL 91 launches (fresh + stale), ALL 54 waters
// (18 lakes + 36 rivers), plus synthetic stocked lake & river parity and defense-in-depth guards.
// Run: node --test scripts/test_recon_access_and_freshwater.mjs
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import vm from "node:vm";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const reconSrc = fs.readFileSync(path.join(ROOT, "site", "recon.js"), "utf8");
const placesSrc = fs.readFileSync(path.join(ROOT, "site", "places.js"), "utf8");
const watersSrc = fs.readFileSync(path.join(ROOT, "site", "waters.js"), "utf8");
const stockingSrc = fs.readFileSync(path.join(ROOT, "site", "stocking.js"), "utf8");

const placesGeo = JSON.parse(fs.readFileSync(path.join(ROOT, "site", "data", "places.geojson"), "utf8"));
const launchDetailsRaw = JSON.parse(fs.readFileSync(path.join(ROOT, "site", "data", "launch_details.json"), "utf8"));
const watersDoc = JSON.parse(fs.readFileSync(path.join(ROOT, "site", "data", "waters.json"), "utf8"));

const beaches = placesGeo.features.filter(f => f.properties?.kind === "beach");
const piers = placesGeo.features.filter(f => f.properties?.kind === "pier");
const launches = placesGeo.features.filter(f => f.properties?.kind === "launch");

const searchSrc = fs.readFileSync(path.join(ROOT, "site", "discover.js"), "utf8");
const mapHtml = fs.readFileSync(path.join(ROOT, "site", "map.html"), "utf8");

test("Search and Layers avoid promising public access or a free launch from summary data", () => {
  assert.doesNotMatch(mapHtml, /Public beaches/i);
  assert.doesNotMatch(searchSrc, /Public beach/i);
  const why = searchSrc.slice(searchSrc.indexOf("function placeWhy"), searchSrc.indexOf("function capWord"));
  assert.ok(why.includes("function placeWhy"));
  assert.doesNotMatch(why, /free launch/i);
});

for (const instant of [true, false]) {
  test("Search opens the selected place exactly once without rendered tiles, instant=" + instant, () => {
    const open = searchSrc.slice(searchSrc.indexOf("function openPlace("), searchSrc.indexOf("function placeWhy"));
    const record = beaches[0], seen = [], timers = [];
    let finish;
    const map = {
      once(event, fn) { assert.equal(event, "moveend"); finish = fn; },
      flyTo() { if (instant && finish) finish(); },
      project() { return { x: 30, y: 40 }; },
      getLayer() { return null; }
    };
    vm.runInNewContext(open + "\nopenPlace(record);", {
      window: { matchMedia: () => ({ matches: instant }), SalishPlaces: { openFeature: f => seen.push(f) } },
      map: () => map, setBox() {}, phone: () => true, record,
      setTimeout(fn) { timers.push(fn); return timers.length; }, clearTimeout() {}
    });
    if (instant) assert.deepEqual(seen, [record]);
    for (const fn of timers) fn();
    if (finish) finish();
    assert.deepEqual(seen, [record]);
  });
}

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

function extractTier1Text(html) {
  const start = html.indexOf('data-recon-tier1>');
  if (start < 0) return "";
  const after = html.slice(start + 'data-recon-tier1>'.length);
  const end = after.indexOf('<div class="rb-slot');
  return stripTags(end >= 0 ? after.slice(0, end) : after);
}

function wordCount(text) {
  const t = String(text || "").trim();
  return t ? t.split(/\s+/).filter(Boolean).length : 0;
}

function getDirLinks(html) {
  const re = /<a\b([^>]*href="https:\/\/www\.google\.com\/maps\/dir\/[^"]*"[^>]*)>([\s\S]*?)<\/a>/gi;
  const out = [];
  let m;
  while ((m = re.exec(html)) !== null) {
    const attrs = m[1];
    const clsMatch = /\bclass="([^"]*)"/i.exec(attrs);
    const classes = clsMatch ? clsMatch[1].split(/\s+/).filter(Boolean) : [];
    out.push({ attrs, classes, text: stripTags(m[2]), isPrimary: classes.includes("go") });
  }
  return out;
}

function createBaseSandbox(extra = {}) {
  const listeners = new Map();
  const win = {
    addEventListener(type, fn) {
      if (!listeners.has(type)) listeners.set(type, []);
      listeners.get(type).push(fn);
    },
    dispatchEvent(ev) {
      for (const fn of (listeners.get(ev.type) || [])) fn(ev);
    },
    CustomEvent: class CustomEvent { constructor(type, init) { this.type = type; this.detail = init?.detail; } },
    SalishTime: { now: () => Date.parse("2026-12-27T18:00:00Z"), live: () => true, onChange() {} },
    ...extra.window
  };
  win.window = win;
  const doc = {
    head: { appendChild() {} },
    body: { appendChild() {}, classList: { add() {}, remove() {} }, contains: () => false },
    documentElement: { dataset: {} },
    createElement: () => ({
      classList: { add() {}, remove() {}, toggle() {}, contains: () => false },
      setAttribute() {}, getAttribute: () => null, hasAttribute: () => false,
      addEventListener() {}, appendChild() {}, remove() {},
      querySelector: () => null, querySelectorAll: () => [],
      insertBefore() {}, insertAdjacentElement() {},
      style: {}, children: []
    }),
    getElementById: () => null,
    querySelector: () => null,
    querySelectorAll: () => [],
    addEventListener() {},
    ...extra.document
  };
  const ctx = {
    window: win,
    document: doc,
    navigator: { onLine: true },
    URL,
    Date,
    Math,
    Number,
    String,
    Array,
    Object,
    RegExp,
    Promise,
    JSON,
    console,
    setTimeout,
    clearTimeout,
    requestAnimationFrame: fn => fn(),
    ...extra.globals
  };
  vm.createContext(ctx);
  return { ctx, win, doc, listeners };
}

async function setupPlacesEnv({ stale = false, withRecon = true } = {}) {
  const ldCopy = JSON.parse(JSON.stringify(launchDetailsRaw));
  ldCopy.generated_utc = stale ? "2026-12-10T00:00:00Z" : new Date().toISOString();
  let lastSpec = null;
  let lastHtml = "";
  // Keep this snapshot clock fixed. test_activity_scope.mjs advances the expiry timer.
  const timers = [];
  const { ctx, win } = createBaseSandbox({
    window: {
      setTimeout(fn, delay) { return timers.push({ fn, delay }); },
      SalishOpenCard(html) { lastHtml = html; }
    },
    globals: {
      fetch: async (u) => {
        if (String(u).includes("places.geojson")) return { ok: true, json: async () => placesGeo };
        if (String(u).includes("launch_details.json")) return { ok: true, json: async () => ldCopy };
        throw new Error("unexpected fetch: " + u);
      }
    }
  });
  if (withRecon) {
    vm.runInContext(reconSrc, ctx);
    const origOpen = win.SalishRecon.open;
    win.SalishRecon.open = (spec, lngLat) => {
      lastSpec = spec;
      lastHtml = win.SalishRecon.render(spec);
      return origOpen(spec, lngLat);
    };
  }
  vm.runInContext(placesSrc, ctx);
  // Trigger initial data load via openFirst
  await win.SalishPlaces.openFirst("launch");
  return {
    win,
    openFeature(f) {
      lastSpec = null;
      lastHtml = "";
      win.SalishPlaces.openFeature(f);
      return { spec: lastSpec, html: lastHtml };
    }
  };
}

test("All 385 beaches have demoted Directions, access note, and Tier 1 <= 45 words (Recon + fallback)", async () => {
  assert.equal(beaches.length, 385, "expected 385 beaches in places.geojson");
  const env = await setupPlacesEnv({ stale: false, withRecon: true });
  const fallbackEnv = await setupPlacesEnv({ stale: false, withRecon: false });
  let maxWords = 0;
  for (const f of beaches) {
    const { spec, html } = env.openFeature(f);
    assert.equal(spec.kind, "beach");
    assert.equal(spec.accessUnknown, true, `${f.properties.name}: accessUnknown`);
    const dirs = getDirLinks(html);
    assert.equal(dirs.length, 1, `${f.properties.name}: exactly 1 Directions link`);
    assert.equal(dirs[0].isPrimary, false, `${f.properties.name}: beach Directions must be demoted`);
    assert.match(html, /class="rb-access-note"/, `${f.properties.name}: missing .rb-access-note`);
    const wc = wordCount(extractTier1Text(html));
    if (wc > maxWords) maxWords = wc;
    assert.ok(wc <= 45, `${f.properties.name}: Tier 1 word count ${wc} > 45`);

    const fb = fallbackEnv.openFeature(f);
    const fbDirs = getDirLinks(fb.html);
    assert.equal(fbDirs.length, 1, `${f.properties.name}: fallback Directions`);
    assert.equal(fbDirs[0].isPrimary, false, `${f.properties.name}: fallback beach Directions must omit .go`);
  }
  assert.ok(maxWords <= 45, `max beach Tier 1 words = ${maxWords}`);
});

test("All 54 piers enforce uncertain-access demotion & Tier 1 <= 45 words (Recon + fallback)", async () => {
  assert.equal(piers.length, 54, "expected 54 piers in places.geojson");
  const env = await setupPlacesEnv({ stale: false, withRecon: true });
  const fallbackEnv = await setupPlacesEnv({ stale: false, withRecon: false });
  for (const f of piers) {
    const { spec, html } = env.openFeature(f);
    const dirs = getDirLinks(html);
    assert.equal(dirs.length, 1, `${f.properties.name}: 1 Directions link`);
    const wc = wordCount(extractTier1Text(html));
    assert.ok(wc <= 45, `${f.properties.name}: Tier 1 words ${wc} > 45`);
    const fb = fallbackEnv.openFeature(f);
    const fbDirs = getDirLinks(fb.html);
    assert.equal(fbDirs.length, 1);
    if (spec.accessUnknown) {
      assert.equal(dirs[0].isPrimary, false, `${f.properties.name}: uncertain pier Directions must be demoted`);
      assert.match(html, /class="rb-access-note"/);
      assert.equal(fbDirs[0].isPrimary, false, `${f.properties.name}: fallback uncertain pier Directions must omit .go`);
    } else {
      assert.equal(dirs[0].isPrimary, true, `${f.properties.name}: public pier Directions stays primary`);
      assert.doesNotMatch(html, /class="rb-access-note"/);
    }
  }
});

test("All 91 launches (fresh + stale) obey restriction detection, Tier 1 <= 45w, closed/caution demotion, and stale passBadge guard", async () => {
  assert.equal(launches.length, 91, "expected 91 launches in places.geojson");
  const freshEnv = await setupPlacesEnv({ stale: false, withRecon: true });
  const staleEnv = await setupPlacesEnv({ stale: true, withRecon: true });
  const fallbackEnv = await setupPlacesEnv({ stale: false, withRecon: false });

  const mustBeRestricted = new Set([
    "Suquamish (old Man House)",
    "Chico Boat Launch",
    "Grapeview Boat Launch",
    "Hadlock Lions Park",
    "Port Plaza / Visitor Morage",
    "Northwest Maritime Center",
    "Illahee State Park",
    "Alki Beach East Boat Launch",
    "Alki Beach West Boat Launch",
    "Summer Tide Resort And Marina",
    "Westbay Marina",
    "Dock Street Marina",
    "Johnny’s Dock and Marina",
    "Quilcene Beach"
  ]);
  const mustNotBeRestricted = new Set([
    "Dave Mackie Memorial County Park",
    "Mats Mats Bay Boat Launch",
    "Union Public Boat Launch",
    "Boston Harbor Boat Ramp",
    "Seacrest Park"
  ]);
  const closedNames = new Set([
    "Fort Worden State Park - Main Entrance",
    "Mutiny Bay Boat Launch (Road End)"
  ]);

  let restrictedCount = 0;
  let maxRestrictedWords = 0;

  for (const f of launches) {
    const name = f.properties.name;
    const { spec, html } = freshEnv.openFeature(f);
    const dirs = getDirLinks(html);
    assert.equal(dirs.length, 1, `${name}: exactly 1 Directions link`);
    const wc = wordCount(extractTier1Text(html));
    assert.ok(wc <= 45, `${name}: fresh Tier 1 word count ${wc} > 45 (${extractTier1Text(html)})`);

    if (mustBeRestricted.has(name)) {
      assert.equal(spec.accessUnknown, true, `${name}: must be flagged accessUnknown`);
      assert.equal(dirs[0].isPrimary, false, `${name}: restricted launch Directions must be demoted`);
      assert.match(html, /class="rb-access-note"/, `${name}: restricted launch must show .rb-access-note`);
    }
    if (mustNotBeRestricted.has(name)) {
      assert.equal(spec.accessUnknown, false, `${name}: must NOT false-positive as restricted`);
      assert.doesNotMatch(html, /class="rb-access-note"/, `${name}: public launch must not show .rb-access-note`);
    }
    if (closedNames.has(name)) {
      assert.equal(spec.answerTone, "closed", `${name}: closed tone`);
      assert.equal(spec.accessUnknown, false, `${name}: closed launch is confirmed closed, not accessUnknown`);
      assert.equal(dirs[0].isPrimary, false, `${name}: closed launch Directions must be demoted`);
      assert.doesNotMatch(html, /class="rb-access-note"/, `${name}: closed launch must NOT falsely say entry rights unconfirmed`);
      assert.equal(spec.when.passBadge, "", `${name}: closed launch has no passBadge`);
    }
    if (name === "Illahee State Park") {
      assert.equal(spec.demoteDirections, true, "Illahee road closed sets demoteDirections");
      assert.equal(dirs[0].isPrimary, false, "Illahee Directions demoted");
    }
    if (name === "Seacrest Park") {
      assert.equal(spec.when.passBadge, "Hand-carry free", "Seacrest hand-carry free badge");
    }
    if (spec.accessUnknown) {
      restrictedCount++;
      if (wc > maxRestrictedWords) maxRestrictedWords = wc;
      assert.equal(dirs[0].isPrimary, false, `${name}: accessUnknown launch must demote Directions`);
    }

    // Stale launch_details.json invariants
    const staleRes = staleEnv.openFeature(f);
    assert.equal(staleRes.spec.when.passBadge, "", `${name}: stale launch_details must never print Free/Hand-carry free/Discover Pass badge`);
    assert.doesNotMatch(staleRes.html, /WHEN &amp; GO<span>(?:Free|Hand-carry free|Discover Pass)<\/span>/i, `${name}: stale badge leaked in HTML`);
    const staleWc = wordCount(extractTier1Text(staleRes.html));
    assert.ok(staleWc <= 45, `${name}: stale Tier 1 word count ${staleWc} > 45`);

    // Non-Recon fallback card (unconfirmed status) omits .go
    const fb = fallbackEnv.openFeature(f);
    const fbDirs = getDirLinks(fb.html);
    assert.equal(fbDirs.length, 1, `${name}: fallback launch Directions`);
    assert.equal(fbDirs[0].isPrimary, false, `${name}: fallback launch Directions omits .go when status unconfirmed`);
  }

  assert.ok(restrictedCount >= 14, `expected >= 14 restricted launches, got ${restrictedCount}`);
  assert.ok(maxRestrictedWords <= 45, `max restricted launch Tier 1 words = ${maxRestrictedWords}`);
});

test("All 54 waters (18 lakes + 36 rivers) enforce freshwater isolation, river/tribal/closure demotion, zero duplicate Directions, and single conditions listener", async () => {
  const lakes = watersDoc.waters.filter(w => w.type === "lake");
  const rivers = watersDoc.waters.filter(w => w.type === "river");
  assert.equal(lakes.length, 18, "expected 18 lakes in waters.json");
  assert.equal(rivers.length, 36, "expected 36 rivers in waters.json");

  let lastSpec = null;
  let lastHtml = "";
  const sheetStub = {
    hidden: true, innerHTML: "", scrollTop: 0,
    classList: { add() {}, remove() {}, contains: () => false },
    querySelector: () => null
  };
  const { ctx, win, listeners } = createBaseSandbox({
    window: {
      SalishOpenCard(html) { lastHtml = html; },
      SalishConditions: {
        waterHTML(id) { return `<div class="cx-slot" data-cx-id="${id}"><p>USGS flow</p></div>`; }
      }
    },
    document: {
      createElement: () => ({
        id: "", className: "", hidden: true, innerHTML: "", style: {}, children: [],
        classList: { add() {}, remove() {}, toggle() {}, contains: () => false },
        setAttribute() {}, getAttribute: () => null, hasAttribute: () => false,
        addEventListener() {}, appendChild() {}, insertBefore() {}, insertAdjacentElement() {}, remove() {},
        querySelector(sel) {
          if (sel === ".wl-sheet") return sheetStub;
          if (sel === "input" || sel === ".rc-scroll" || sel === ".wl-close") return { addEventListener() {}, focus() {}, value: "" };
          if (sel === ".wl-sum" || sel === ".rc-seg" || sel === ".wl-list") return { textContent: "", innerHTML: "" };
          return null;
        },
        querySelectorAll: () => []
      })
    },
    globals: {
      fetch: async (u) => {
        if (String(u).includes("waters.json")) return { ok: true, json: async () => watersDoc };
        if (String(u).includes("stocking.json")) return { ok: false, status: 404 };
        throw new Error("unexpected fetch: " + u);
      }
    }
  });
  vm.runInContext(reconSrc, ctx);
  const origOpen = win.SalishRecon.open;
  win.SalishRecon.open = (spec, lngLat) => {
    lastSpec = spec;
    lastHtml = win.SalishRecon.render(spec);
    return origOpen(spec, lngLat);
  };
  win.SalishRecon.wire = (_el, spec) => {
    lastSpec = spec;
    lastHtml = win.SalishRecon.render(spec);
  };
  vm.runInContext(watersSrc, ctx);
  await win.SalishWaters.ready;

  const condListenersBefore = (listeners.get("salish:conditions") || []).length;
  assert.equal(condListenersBefore, 1, "waters.js registers exactly one module-level salish:conditions listener");

  let checkedWaters = 0;
  for (const w of watersDoc.waters) {
    lastSpec = null;
    lastHtml = "";
    if (w.lat != null) {
      win.SalishWaters.openCard(w.id);
    } else {
      win.SalishWaters.openWater(w.id);
    }
    checkedWaters++;
    assert.ok(lastSpec, `${w.id}: spec generated`);
    assert.equal(lastSpec.kind, w.type, `${w.id}: kind matches type`);

    // Simulate onWire with minimal DOM node to verify zero duplicate Directions & zero listener leak
    const appendedDirs = [];
    const nowSec = { hidden: true, querySelector: () => null, appendChild() {} };
    let wpRemoved = false;
    const acts = {
      children: w.lat != null ? [{ tag: "wp" }, { tag: "ddm" }, { tag: "dir" }] : [],
      querySelector: () => null,
      appendChild(el) { appendedDirs.push(el); },
      insertBefore() {},
      remove() {}
    };
    const fakeRoot = {
      querySelector(sel) {
        if (sel === '[data-slot="now"]') return nowSec;
        if (sel === ".rb-acts") return acts;
        if (sel === "[data-rb-wp]") return { remove() { wpRemoved = true; } };
        if (sel === ".rb-meta") return { insertAdjacentElement() {} };
        return null;
      },
      querySelectorAll: () => []
    };
    lastSpec.onWire({ querySelector: (sel) => sel === "[data-recon-brief]" ? fakeRoot : null });
    assert.equal(appendedDirs.length, 0, `${w.id}: onWire must NEVER inject duplicate Directions`);

    const dirs = getDirLinks(lastHtml);
    if (w.lat != null) {
      assert.equal(dirs.length, 0, `${w.id}: a water marker cannot provide road access`);
      assert.match(lastHtml, /data-rb-wp=/);
      assert.match(lastHtml, /data-rb-ddm=/);
      if (w.id === "ballinger-lake") {
        assert.match(lastHtml, /23600 Lakeview Drive/);
        assert.match(lastHtml, /Fishing pier on the northeast shore/);
        assert.match(lastHtml, /Driving entrance coordinates unverified/);
        assert.match(lastHtml, /cityofmlt\.com\/Facilities\/Facility\/Details\/Ballinger-Park-Boat-and-Fishing-Access-1/);
        assert.doesNotMatch(lastHtml, /23000 Lakeview|No public access point is verified|Run months \(Typical\)/);
      } else assert.match(lastHtml, /No public access point is verified/);
      if (w.note) assert.equal(lastSpec.when.banner.text, w.note.trim(), w.id + ": preserve full water note");
    } else {
      assert.equal(dirs.length, 0, `${w.id}: unmapped water must have 0 Directions links`);
      assert.equal(wpRemoved, true, `${w.id}: unmapped water removes waypoint button`);
    }
    assert.doesNotMatch(lastHtml, /class="rb-access-note"/, `${w.id}: freshwater must not render beach access note`);
    assert.doesNotMatch(lastHtml, /Next slack current|Slack current unknown|data-tap-station|WDFW catch reports/i, `${w.id}: zero marine slack/station/creel on inland water`);

    if (w.id === "quinault-river") {
      assert.equal(lastSpec.when.banner?.title, "Tribal & access note");
      assert.equal(lastSpec.demoteDirections, true);
      assert.ok(lastHtml.indexOf("Tribal &amp; access note") < lastHtml.indexOf("data-rb-wp="));
    }
    if (w.id === "deschutes-river" || w.id === "elwha-river" || w.id === "nisqually-river") {
      assert.equal(lastSpec.when.banner?.title, "Closure & access note");
      assert.equal(lastSpec.when.banner?.closed, true);
      assert.equal(lastSpec.demoteDirections, true);
      assert.match(lastHtml, /class="rb-banner closed"/);
    }
    if (w.id === "chico-creek" || w.id === "kennedy-creek") {
      assert.equal(lastSpec.when.banner?.title, "Closure & access note");
      assert.equal(lastSpec.demoteDirections, true);
    }
    if (w.id === "green-river") assert.match(stripTags(lastHtml), /A run being present doesn.*mean fishing is open.*Green River chinook seasons/i);
  }
  assert.equal(checkedWaters, 54, "must test all 54 waters (48 mapped + 6 unmapped)");

  const condListenersAfter = (listeners.get("salish:conditions") || []).length;
  assert.equal(condListenersAfter, 1, "opening all 54 water cards must NOT leak salish:conditions listeners");
});

test("waters.js sheet 'Show on map' button calls stopPropagation so showOnMap fires only once", async () => {
  let openCardCalls = 0;
  let sheetWiredSpec = null;
  const { ctx, win } = createBaseSandbox({
    window: {
      SalishOpenCard() { openCardCalls++; }
    },
    globals: {
      fetch: async (u) => {
        if (String(u).includes("waters.json")) return { ok: true, json: async () => watersDoc };
        return { ok: false, status: 404 };
      }
    }
  });
  vm.runInContext(reconSrc, ctx);
  vm.runInContext(watersSrc, ctx);
  await win.SalishWaters.ready;

  // Inspect onWire directly by intercepting SalishRecon.wire during openWater
  const origWire = win.SalishRecon.wire;
  win.SalishRecon.wire = (_el, spec) => { sheetWiredSpec = spec; };
  // Minimal panel/sheet mock on document.createElement to let openSheet run
  let clickHandler = null;
  let stopped = false;
  const mbNode = {
    className: "",
    setAttribute() {},
    addEventListener(ev, fn) { if (ev === "click") clickHandler = fn; }
  };
  const actsNode = {
    children: [],
    firstChild: null,
    querySelector: () => null,
    insertBefore(el) { this.inserted = el; }
  };
  const fakeSheet = {
    querySelector(sel) {
      if (sel === "[data-recon-brief]") return {
        querySelector(s) {
          if (s === ".rb-acts") return actsNode;
          return null;
        },
        querySelectorAll: () => []
      };
      return null;
    }
  };
  // Call openWater which builds panel & invokes openSheet -> SalishRecon.wire(sheet, spec)
  ctx.document.createElement = (tag) => {
    if (tag === "button") return mbNode;
    return {
      id: "", className: "", hidden: true, innerHTML: "", style: {}, children: [],
      classList: { add() {}, remove() {}, toggle() {}, contains: () => false },
      setAttribute() {}, getAttribute: () => null, hasAttribute: () => false,
      addEventListener() {}, appendChild() {}, insertBefore() {}, remove() {},
      querySelector(sel) {
        if (sel === ".wl-sheet") return {
          hidden: true, innerHTML: "", scrollTop: 0,
          classList: { add() {}, remove() {}, contains: () => false },
          querySelector: () => null
        };
        if (sel === "input" || sel === ".rc-scroll" || sel === ".wl-close") return { addEventListener() {}, focus() {}, value: "" };
        if (sel === ".wl-sum" || sel === ".rc-seg" || sel === ".wl-list") return { textContent: "", innerHTML: "" };
        return null;
      },
      querySelectorAll: () => []
    };
  };
  win.SalishWaters.openWater("lake-washington");
  assert.ok(sheetWiredSpec, "openWater wired a sheet spec");
  sheetWiredSpec.onWire(fakeSheet);
  assert.ok(clickHandler, "Show on map button attached click handler");
  clickHandler({ stopPropagation() { stopped = true; } });
  assert.equal(stopped, true, "Show on map click MUST call e.stopPropagation() to prevent double showOnMap");
  win.SalishRecon.wire = origWire;
});

test("recon.js defense-in-depth blocks marine creel on lake/river even when stockedCreel is omitted, and labels NWS wind as (NWS fcst)", async () => {
  let windText = "";
  let creelSet = false;
  const nowSec = { hidden: true };
  const stockedSec = { hidden: true };
  const nowUl = {
    children: [],
    querySelector: () => null,
    appendChild(li) { this.children.push(li); windText = li.textContent; }
  };
  const creelEl = {
    set textContent(v) { if (v) creelSet = true; }
  };
  const nowMs = Date.parse("2026-12-27T18:00:00Z");
  const { ctx, win } = createBaseSandbox({
    window: {
      SalishTime: { now: () => nowMs, live: () => true, onChange() {} },
      SalishWeather: {
        hours: async () => ({ hours: [{ t: nowMs, kt: 12, gust: 18, dir: 225 }] })
      },
      SalishReports: {
        ready: Promise.resolve(),
        rows: () => [{ date: "2026-12-20", area: "MA 10", anglers: 50, catch: { chinook: 10 } }]
      }
    }
  });
  vm.runInContext(reconSrc, ctx);

  for (const kind of ["lake", "river"]) {
    windText = "";
    creelSet = false;
    nowUl.children = [];
    const attrs = {};
    const fakeRoot = {
      isConnected: true,
      _rbWired: false,
      setAttribute(k, v) { attrs[k] = v; },
      getAttribute(k) { return attrs[k]; },
      addEventListener() {},
      querySelector(sel) {
        if (sel === "[data-rb-now]") return nowUl;
        if (sel === '[data-slot="now"]') return nowSec;
        if (sel === '[data-slot="stocked"]') return stockedSec;
        if (sel === "[data-rb-creel]") return creelEl;
        return null;
      }
    };
    const cardAttrs = {};
    const fakeCard = {
      isConnected: true,
      contains: el => el === fakeRoot,
      setAttribute(k, v) { cardAttrs[k] = v; },
      getAttribute(k) { return cardAttrs[k]; },
      querySelector: sel => sel === "[data-recon-brief]" ? fakeRoot : null
    };
    // Deliberately omit stockedCreel (null) to verify recon.js defense-in-depth!
    win.SalishRecon.wire(fakeCard, { id: kind + ":test", kind, name: "Test " + kind, lat: 47.6, lon: -122.2, stockedCreel: null });
    await new Promise(r => setTimeout(r, 30));
    assert.equal(creelSet, false, `${kind}: marine creel MUST NEVER hydrate onto inland water`);
    assert.match(windText, /\(NWS fcst\)/, `${kind}: NWS forecast wind must be explicitly labeled (NWS fcst)`);
  }
});

test("stocking.js matched waters.json parity (conditions NOW, caveat banner, deduplicated run sources, lake/river no-pos note)", async () => {
  const syntheticStocking = {
    status: "ok",
    generated_utc: "2026-12-27T18:00:00Z",
    since: "2026-09-01",
    days: 120,
    report_url: "https://wdfw.wa.gov/fishing/reports/stocking/trout-plants",
    source_url: "https://data.wa.gov/d/6fex-3r7d",
    waters: [
      {
        id: "stock-sammamish",
        kind: "lake",
        name: "Lake Sammamish",
        wdfw_name: "SAMMAMISH LK (KING)",
        county: "King",
        lat: 47.6,
        lon: -122.1,
        last_date: "2026-12-20",
        total_fish: 2500,
        plants: [{ date: "2026-12-20", count: 2500, species: "Rainbow Trout", fish_per_lb: 2.5 }]
      },
      {
        id: "stock-quinault",
        kind: "river",
        water_id: "quinault-river",
        name: "Quinault River",
        wdfw_name: "QUINAULT R (GRAYS HARBOR)",
        county: "Grays Harbor",
        lat: 47.35,
        lon: -124.29,
        last_date: "2026-12-18",
        total_fish: 1200,
        plants: [{ date: "2026-12-18", count: 1200, species: "Steelhead", fish_per_lb: 4 }]
      },
      {
        id: "stock-river-nopos",
        kind: "river",
        name: "Unmapped Creek",
        wdfw_name: "UNMAPPED CR",
        county: "King",
        lat: null,
        lon: null,
        last_date: "2026-12-19",
        total_fish: 500,
        plants: [{ date: "2026-12-19", count: 500, species: "Rainbow Trout", fish_per_lb: 3 }]
      },
      {
        id: "stock-lake-nopos",
        kind: "lake",
        name: "Unmapped Pond",
        wdfw_name: "UNMAPPED POND",
        county: "King",
        lat: null,
        lon: null,
        last_date: "2026-12-19",
        total_fish: 300,
        plants: [{ date: "2026-12-19", count: 300, species: "Rainbow Trout", fish_per_lb: 3 }]
      }
    ]
  };

  let lastSpec = null;
  let lastHtml = "";
  const { ctx, win } = createBaseSandbox({
    window: {
      SalishOpenCard(html) { lastHtml = html; },
      SalishConditions: {
        waterHTML(id) { return `<div class="cx-slot" data-cx-id="${id}"><p>Live gauge for ${id}</p></div>`; }
      }
    },
    globals: {
      fetch: async (u) => {
        if (String(u).includes("waters.json")) return { ok: true, json: async () => watersDoc };
        if (String(u).includes("stocking.json")) return { ok: true, json: async () => syntheticStocking };
        throw new Error("unexpected fetch: " + u);
      }
    }
  });
  vm.runInContext(reconSrc, ctx);
  const origOpen = win.SalishRecon.open;
  win.SalishRecon.open = (spec, lngLat) => {
    lastSpec = spec;
    lastHtml = win.SalishRecon.render(spec);
    return origOpen(spec, lngLat);
  };
  vm.runInContext(watersSrc, ctx);
  vm.runInContext(stockingSrc, ctx);
  await Promise.all([win.SalishWaters.ready, win.SalishStocking.ready]);

  // 1. Matched stocked lake (Lake Sammamish)
  win.SalishStocking.openWater("stock-sammamish");
  assert.ok(lastSpec, "Lake Sammamish spec");
  assert.equal(lastSpec.kind, "lake");
  assert.ok(lastSpec.when.banner, "matched lake includes caveat banner");
  assert.match(lastSpec.when.banner.text, /kokanee/i);
  const urls = lastSpec.sources.map(s => s.url).filter(Boolean);
  assert.equal(new Set(urls).size, urls.length, "run sources must be deduplicated");
  assert.ok(lastSpec.sources.length > 3, "matched lake appends run sources from waters.json");
  const sammDirs = getDirLinks(lastHtml);
  assert.equal(sammDirs.length, 0, "a stocking point is not road access");

  // Verify onWire injects SalishConditions.waterHTML(matchedWater.id) into Slot 2 NOW
  let injectedHtml = "";
  const nowSec = {
    hidden: true,
    querySelector: () => null,
    appendChild(node) { injectedHtml = node._html; }
  };
  ctx.document.createElement = (tag) => {
    const el = {
      tag, className: "", textContent: "", _html: "", children: [{}],
      set innerHTML(v) { this._html = v; this.firstChild = { _html: v, children: [{}] }; }
    };
    return el;
  };
  lastSpec.onWire({ querySelector: sel => sel === '[data-slot="now"]' ? nowSec : null });
  assert.match(injectedHtml, /Live gauge for lake-sammamish/, "matched stocked lake surfaces SalishConditions.waterHTML in Slot 2 NOW");
  assert.equal(nowSec.hidden, false, "Slot 2 NOW unhidden when conditions present");

  // 2. Matched stocked river (Quinault River) - tribal banner without a road destination
  win.SalishStocking.openWater("stock-quinault");
  assert.equal(lastSpec.kind, "river");
  assert.equal(lastSpec.when.banner?.title, "Tribal & access note");
  assert.equal(lastSpec.demoteDirections, true);
  const qDirs = getDirLinks(lastHtml);
  assert.equal(qDirs.length, 0, "stocked river must not route to its mouth");

  // 3. Unmapped stocked river (lat == null) says "WDFW river point" (not "lake point") and omits Directions
  win.SalishStocking.openWater("stock-river-nopos");
  assert.equal(getDirLinks(lastHtml).length, 0, "unmapped stocked river has 0 Directions");
  let riverNoteText = "";
  lastSpec.onWire({
    querySelector(sel) {
      if (sel === ".rb-meta") return { insertAdjacentElement(_pos, el) { riverNoteText = el.textContent; } };
      return null;
    }
  });
  assert.equal(riverNoteText, "No map position: not matched to a WDFW river point, listed only.");

  // 4. Unmapped stocked lake (lat == null) says "WDFW lake point"
  win.SalishStocking.openWater("stock-lake-nopos");
  assert.equal(getDirLinks(lastHtml).length, 0, "unmapped stocked lake has 0 Directions");
  let lakeNoteText = "";
  lastSpec.onWire({
    querySelector(sel) {
      if (sel === ".rb-meta") return { insertAdjacentElement(_pos, el) { lakeNoteText = el.textContent; } };
      return null;
    }
  });
  assert.equal(lakeNoteText, "No map position: not matched to a WDFW lake point, listed only.");
});

test("waters.js syncPillClearance enforces zero-collision with HUD/edges and phone 'all' z<10.2 dot cutoff", async () => {
  const twoWaters = {
    waters: watersDoc.waters.filter(w => w.lat != null).slice(0, 3)
  };
  let zoom = 9.5;
  let activity = "all";
  let innerWidth = 390;
  const mapHandlers = {};
  const map = {
    getZoom: () => zoom,
    on(ev, fn) { (mapHandlers[ev] = mapHandlers[ev] || []).push(fn); }
  };
  const pillEls = [];
  // HUD rect simulating bottom-left 3 nm scale bar: [10, 760, 110, 785]
  let hudNodes = [{
    hidden: false,
    getBoundingClientRect: () => ({ left: 10, top: 760, right: 110, bottom: 785, width: 100, height: 25 })
  }];
  // Positions per pill index:
  // 0: dot sits directly on scale bar (x=40, y=770) -> hud-dot AND hud-hide
  // 1: dot sits at x=122, y=770 (label extends right, or dot sits left of HUD at x=0? Better: dot at x=2, y=500 clips left edge -> hud-dot, no hud-hide)
  // 2: pill sits clear in middle (x=180, y=300) -> neither hud-dot nor hud-hide
  let pillCoords = [
    { x: 40, y: 770 },
    { x: 2, y: 500 },
    { x: 180, y: 300 }
  ];

  function makeClassList() {
    const set = new Set();
    return {
      add(...cs) { cs.forEach(c => set.add(c)); },
      remove(...cs) { cs.forEach(c => set.delete(c)); },
      toggle(c, force) {
        const on = force === undefined ? !set.has(c) : !!force;
        if (on) set.add(c); else set.delete(c);
        return on;
      },
      contains: c => set.has(c)
    };
  }

  let btnIdx = 0;
  const { ctx, win } = createBaseSandbox({
    window: {
      SalishMap: map,
      get innerWidth() { return innerWidth; },
      getComputedStyle: () => ({ display: "block", visibility: "visible", opacity: "1" }),
      maplibregl: {
        Marker: class {
          constructor({ element }) { this._el = element; }
          setLngLat() { return this; }
          addTo() { return this; }
          getElement() { return this._el; }
        }
      }
    },
    document: {
      documentElement: {
        dataset: {},
        getAttribute: k => k === "data-st-activity" ? activity : null
      },
      getElementById: id => id === "wLayer" ? { checked: true } : null,
      querySelectorAll: sel => sel.includes("maplibregl-ctrl-bottom-left") ? hudNodes : [],
      createElement(tag) {
        const cl = makeClassList();
        const idx = tag === "button" ? btnIdx++ : -1;
        const el = {
          tag, className: "", style: {}, children: [], classList: cl,
          setAttribute() {}, getAttribute: () => null, hasAttribute: () => false,
          addEventListener() {}, appendChild() {}, remove() {},
          getBoundingClientRect() {
            const p = pillCoords[idx] || { x: 200, y: 200 };
            const compact = cl.contains("dot") || cl.contains("hud-dot");
            const w = compact ? 16 : 120;
            const h = compact ? 16 : 24;
            return { left: p.x, top: p.y, right: p.x + w, bottom: p.y + h, width: w, height: h };
          }
        };
        if (tag === "button") pillEls.push(el);
        return el;
      }
    },
    globals: {
      fetch: async (u) => {
        if (String(u).includes("waters.json")) return { ok: true, json: async () => twoWaters };
        return { ok: false, status: 404 };
      }
    }
  });
  ctx.maplibregl = win.maplibregl;
  vm.runInContext(watersSrc, ctx);
  await win.SalishWaters.ready;
  win.SalishWaters.show(true);
  await new Promise(r => setTimeout(r, 20));

  assert.equal(pillEls.length, 3, "mounted 3 water pills");
  // On phone (390px) in 'all' mode at zoom 9.5 (< 10.2), zoom-based .dot is active
  assert.equal(pillEls[2].classList.contains("dot"), true, "phone 'all' mode collapses pills to .dot below z=10.2");

  // Switch activity to 'rivers' at zoom 9.5 (>= 8.3) -> .dot clears, HUD clearance runs
  activity = "rivers";
  win.dispatchEvent(new win.CustomEvent("salish:activity"));
  await new Promise(r => setTimeout(r, 20));
  assert.equal(pillEls[2].classList.contains("dot"), false, "'rivers' mode keeps full pills at z=9.5 (>= 8.3)");
  assert.equal(pillEls[0].classList.contains("hud-dot"), true, "pill on scale bar gets hud-dot");
  assert.equal(pillEls[0].classList.contains("hud-hide"), true, "pill whose compact dot still hits scale bar gets hud-hide");
  assert.equal(pillEls[1].classList.contains("hud-dot"), true, "pill clipping viewport left edge gets hud-dot");
  assert.equal(pillEls[1].classList.contains("hud-hide"), false, "edge-clipping pill outside HUD stays visible as hud-dot");
  assert.equal(pillEls[2].classList.contains("hud-dot"), false, "clear pill has no hud-dot");
  assert.equal(pillEls[2].classList.contains("hud-hide"), false, "clear pill has no hud-hide");

  // Pan pill 0 clear of HUD -> moveend restores full label automatically
  pillCoords[0] = { x: 200, y: 400 };
  (mapHandlers.moveend || []).forEach(fn => fn());
  await new Promise(r => setTimeout(r, 20));
  assert.equal(pillEls[0].classList.contains("hud-dot"), false, "panning clear removes hud-dot");
  assert.equal(pillEls[0].classList.contains("hud-hide"), false, "panning clear removes hud-hide");
});

test("recon.js extends auto-height hero/title wrapping to all Recon Cards and raises light-mode .rb-plate border contrast", () => {
  let injectedCss = "";
  const { ctx } = createBaseSandbox({
    document: {
      head: { appendChild(el) { if (el && el.textContent) injectedCss += el.textContent; } },
      createElement: () => ({ id: "", textContent: "" })
    }
  });
  vm.runInContext(reconSrc, ctx);
  assert.match(injectedCss, /\.rb-head-hero\{position:relative;height:auto;min-height:104px;display:flex;align-items:flex-end;/);
  assert.match(injectedCss, /\.rb-head-hero \.rb-htitle\{position:relative;inset:auto;padding:10px 64px 10px 16px;overflow-wrap:anywhere;/);
  assert.match(injectedCss, /@media\(max-width:899px\)\{\.card-scroll \.rb-card \.rb-head-hero \.rb-htitle\{padding-right:16px\}\.card-scroll \.rb-card \.rb-head-hero\{min-height:84px\}/);
  assert.match(injectedCss, /html\[data-theme="light"\] \.rb-plate\{background:var\(--st-board-pill,#EFE6D0\);border-color:rgba\(27,43,39,\.42\)\}/);
});
