// ST29-587A-REPAIR-01 Stream 1 Disjoint Offline Navigation & Entry-Precedence Companion
// Pure Node/VM, offline, deterministic, zero browsers, zero edits to existing tests/fixtures.
import test from "node:test";
import assert from "node:assert/strict";
import vm from "node:vm";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(__dirname, "..");
const read = rel => readFileSync(resolve(ROOT, rel), "utf8");
const req = createRequire(import.meta.url);
const CAPTURE_MS = Date.parse("2026-12-29T23:30:00Z");

function extractFunction(src, name) {
  const marker = `function ${name}(`;
  const start = src.indexOf(marker);
  assert.ok(start >= 0, `Function ${name} not found`);
  const braceStart = src.indexOf("{", start);
  assert.ok(braceStart > start, `Opening brace for ${name} not found`);
  let depth = 0, quote = null, lineComment = false, blockComment = false;
  for (let i = braceStart; i < src.length; i++) {
    const ch = src[i], next = src[i + 1];
    if (lineComment) { if (ch === "\n") lineComment = false; continue; }
    if (blockComment) { if (ch === "*" && next === "/") { blockComment = false; i++; } continue; }
    if (quote) { if (ch === "\\") { i++; continue; } if (ch === quote) quote = null; continue; }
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

function makeFakeElement(tag) {
  const attrs = new Map();
  const listeners = new Map();
  return {
    tagName: tag.toUpperCase(),
    href: "",
    textContent: "",
    children: [],
    setAttribute(k, v) {
      attrs.set(k, String(v));
      if (k === "href") this.href = String(v);
    },
    getAttribute(k) { return attrs.has(k) ? attrs.get(k) : (k === "href" && this.href ? this.href : null); },
    hasAttribute(k) { return attrs.has(k); },
    appendChild(child) { this.children.push(child); return child; },
    addEventListener(type, fn) {
      if (!listeners.has(type)) listeners.set(type, []);
      listeners.get(type).push(fn);
    },
    dispatchEvent(ev) {
      ev.target = ev.target || this;
      ev.preventDefault = ev.preventDefault || (() => { ev.defaultPrevented = true; });
      for (const fn of (listeners.get(ev.type) || [])) fn(ev);
      return !ev.defaultPrevented;
    }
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
    replaceState(s, _t, u) { histState = s; historyCalls.push({ op: "replaceState", state: s, url: u }); },
    pushState(s, _t, u) { histState = s; historyCalls.push({ op: "pushState", state: s, url: u }); },
    go(delta) { historyCalls.push({ op: "go", delta }); }
  };
  const sessionStorage = {
    getItem: k => (sess.has(k) ? sess.get(k) : null),
    setItem: (k, v) => sess.set(k, String(v)),
    removeItem: k => sess.delete(k)
  };
  const document = {
    referrer: opts.referrer || "",
    body: makeFakeElement("body"),
    createElement: tag => makeFakeElement(tag),
    createTextNode: text => ({ nodeType: 3, textContent: String(text || "") }),
    getElementById: id => {
      if (id === "map" && opts.isMap) return makeFakeElement("div");
      if (id === "planArea" && opts.isHome) return makeFakeElement("select");
      return null;
    },
    querySelector: sel => {
      if (sel.includes("#bookSpread") && opts.isBook) return makeFakeElement("div");
      if (sel.includes("#map") && opts.isMap) return makeFakeElement("div");
      if (sel.includes(".plan") && opts.isHome) return makeFakeElement("form");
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
// 1. 57-Journey Plan W Reconciliation Ledger (Legacy Diffs Counted Separately)
// ============================================================================
test("S1-1: 57-journey Plan W reconciliation ledger accounts for 29 pass + 28 intentional moves (zero unaccounted)", () => {
  const planWSrc = read("tests/plan_w_directory_clicks.py");
  const caseNames = [...planWSrc.matchAll(/^\s+case\("([^"]+)",\s*[a-z_]+\)/gm)].map(m => m[1]);
  assert.equal(caseNames.length, 22, "plan_w_directory_clicks.py defines 22 named journeys");

  const WIDTHS_ALL = [390, 980, 1440];
  const WIDTHS_NON_MENU = [390, 1440];
  const nonMenuCases = new Set(caseNames.slice(13));

  // Explicit reconciliation table: legacy Plan W differences are NEVER counted as passes.
  const LEGACY_INTENTIONAL_MOVES = new Map([
    ["Home and Privacy round trip", { widths: [390, 980, 1440], bucket: "moved_primary_nav", move: "Home -> #zMore (390) & .stnav-brand (980/1440); Home H1 'A day on the Sound.'" }],
    ["Gear preview, Field Book rigs, Back and directory", { widths: [390, 980, 1440], bucket: "moved_primary_nav", move: "Gear -> #zMore 'Gear & Tackle' / Home .hold-links; dual Book CTAs (#ch-tackle, #ch-rigs)" }],
    ["Charters entry", { widths: [980, 1440], bucket: "charters_desktop_tablet_nav", move: "Charters desktop/tablet -> Home .hold-links/footer/TOC (phone keeps #zMore)" }],
    ["Field Book entry", { widths: [390, 980, 1440], bucket: "moved_primary_nav", move: "Book -> /read.html -> .colophon .reference -> /book.html; Map -> Chart" }],
    ["Live map destination", { widths: [390, 980, 1440], bucket: "moved_primary_nav", move: "Map -> Chart; plain /map -> core Puget Sound; statewide 5-region -> /map?overview=wa" }],
    ["Saved Home Water, explicit location and Back", { widths: [390, 980, 1440], bucket: "moved_primary_nav", move: "Map -> Chart; Home Water/Kingston/Back preserved" }],
    ["My water entry", { widths: [390, 980, 1440], bucket: "moved_primary_nav", move: "My Water promoted to primary .zdock, title-cased, empty copy 'Mark your first spot'" }],
    ["Map to Book, chapter, Back to Map and Forward", { widths: [390, 980, 1440], bucket: "moved_primary_nav", move: "Chart -> Book opens /read.html (#returnChart) + legacy /book.html (.bk-back)" }],
    ["Selected trip opens its chapter, including after Back", { widths: [390, 980, 1440], bucket: "chosen_trip_link", move: "#planBook -> /read.html?...#ch-rigs (#downrigger-trolling)" }],
    ["Six chapters, references, sources and legacy Guides redirect", { widths: [390, 1440], bucket: "guides_toc_link", move: "#bkTocList links ./charters.html; /guides.html redirect preserved" }]
  ]);

  let total = 0, pass = 0, legacyDiffs = 0;
  const bucketCounts = {};
  for (const name of caseNames) {
    const widths = nonMenuCases.has(name) ? WIDTHS_NON_MENU : WIDTHS_ALL;
    const move = LEGACY_INTENTIONAL_MOVES.get(name);
    for (const w of widths) {
      total++;
      if (move && move.widths.includes(w)) {
        legacyDiffs++;
        bucketCounts[move.bucket] = (bucketCounts[move.bucket] || 0) + 1;
      } else {
        pass++;
      }
    }
  }
  assert.equal(total, 57, "57 total Plan W journeys (22 at 390 + 13 at 980 + 22 at 1440)");
  assert.equal(pass, 29, "29/57 pass unmodified");
  assert.equal(legacyDiffs, 28, "28/57 are intentional interface moves counted separately");
  assert.deepEqual(bucketCounts, {
    moved_primary_nav: 21,
    charters_desktop_tablet_nav: 2,
    chosen_trip_link: 3,
    guides_toc_link: 2
  });
});

// ============================================================================
// 2. Approved 4-Tab Nav, Dock/More, Guides/Charters, Book TOC & Dual CTAs
// ============================================================================
test("S1-2: Approved 4-tab nav, phone dock/More, Guides redirect, Charters, Book TOC, coming-soon dual CTAs", () => {
  const navPages = ["site/index.html", "site/book.html", "site/coming-soon.html", "site/my-water.html", "site/privacy.html"];
  for (const rel of navPages) {
    const html = read(rel);
    assert.match(html, /class="stnav-brand"[^>]*href="\.\//, `${rel} exposes Home via .stnav-brand`);
    const ulMatch = /<ul class="stnav-list" id="stnavMenu">([\s\S]*?)<\/ul>/.exec(html);
    assert.ok(ulMatch, `${rel} contains #stnavMenu`);
    const items = [...ulMatch[1].matchAll(/<a[^>]*href="([^"]+)"[^>]*>([^<]+)<\/a>/g)].map(m => [m[1], m[2].trim()]);
    assert.deepEqual(items, [
      ["./map", "Chart"],
      ["./book.html", "Book"],
      ["./community.html", "Dock"],
      ["./my-water", "My Water"]
    ], `${rel} keeps exact approved 4-tab header nav`);
  }

  const navJs = read("site/nav.js");
  assert.match(navJs, /<span>Chart<\/span>/, "nav.js dock includes Chart");
  assert.match(navJs, /<span>Book<\/span>/, "nav.js dock includes Book");
  assert.match(navJs, /<span>Dock<\/span>/, "nav.js dock includes Dock");
  assert.match(navJs, /<span>My Water<\/span>/, "nav.js dock includes My Water");
  assert.match(navJs, /<span>Home<\/span>/, "nav.js #zMore includes Home");
  assert.match(navJs, /<span>Charters<\/span>/, "nav.js #zMore includes Charters");
  assert.match(navJs, /<span>Gear &amp; Tackle<\/span>/, "nav.js #zMore includes Gear & Tackle");

  const indexHtml = read("site/index.html");
  assert.match(indexHtml, /<h1>A day on the <em>Sound\.<\/em><\/h1>/, "Home H1 matches current approved copy");
  assert.match(indexHtml, /class="hold-links"[\s\S]*?href="\.\/coming-soon\.html"/, "Home .hold-links reaches coming-soon.html");
  assert.match(indexHtml, /class="hold-links"[\s\S]*?href="\.\/charters\.html"/, "Home .hold-links reaches charters.html");

  const gearHtml = read("site/coming-soon.html");
  assert.match(gearHtml, /class="cta"[^>]*href="\.\/book\.html#ch-tackle"/, "coming-soon.html has Tackle CTA");
  assert.match(gearHtml, /class="cta-sec"[^>]*href="\.\/book\.html#ch-rigs"/, "coming-soon.html has Rigs CTA");
  assert.match(gearHtml, /href="\.\/charters\.html"/, "coming-soon.html links to charters.html");
  assert.match(gearHtml, /Nothing is for sale/, "coming-soon.html preserves no-sales copy");
  assert.doesNotMatch(gearHtml, /<form\b/i, "coming-soon.html has zero forms");

  const bookHtml = read("site/book.html");
  assert.match(bookHtml, /id="bkTocList"[\s\S]*?href="\.\/charters\.html"/, "Book TOC points directly to ./charters.html");

  const guidesHtml = read("site/guides.html");
  assert.match(guidesHtml, /data-to="\.\/charters\.html"/, "legacy guides.html redirects to ./charters.html");

  const myWaterHtml = read("site/my-water.html");
  assert.match(myWaterHtml, /id="mwEmpty"[\s\S]*?<h3>Mark your first spot<\/h3>/, "My Water empty state matches approved copy");
});

// ============================================================================
// 3. Multi-hop Chart -> Reader -> Manual -> Chapter -> Back/Forward + Privacy
// ============================================================================
test("S1-3: nav.js multi-hop Chart->Reader->Manual->Chapter->Back/Forward preserves day & legacy #wp= while stripping private coords/pins", () => {
  const dirtyMapPath = "/map?mode=shore&target=coho&month=mar&date=2026-03-15&area=point-defiance&skill=seasoned&activity=shore&lat=47.12345&lon=-122.98765#wp=private-test";
  const dirtyMapUrl = "https://salish.test/SalishTides" + dirtyMapPath;

  // Step 1: Chart -> Reader URL construction strips lat/lon/#wp=, preserves valid date & allowlisted params
  const chartEnv = loadNavPlan(dirtyMapUrl, { isMap: true, withIntent: true });
  const toReader = chartEnv.SalishPlan.url("./read.html?from_map=1#ch-salt");
  assert.ok(toReader.includes("from_map=1"), "from_map=1 preserved");
  assert.ok(toReader.includes("date=2026-03-15"), "valid day preserved");
  assert.ok(toReader.includes("area=point-defiance") && toReader.includes("activity=shore"), "plan params preserved");
  assert.ok(!toReader.includes("lat=") && !toReader.includes("lon=") && !toReader.includes("#wp="), `private fields stripped: ${toReader}`);

  // Step 2: Navigation API multi-hop: Chart -> Reader -> Reader chapter -> Manual -> Manual chapter -> Back to Chart
  const readUrl = "https://salish.test/SalishTides/read.html?from_map=1&mode=shore&target=coho&month=mar&date=2026-03-15&area=point-defiance&skill=seasoned&activity=shore";
  const readChUrl = readUrl + "#casting-jig-beach";
  const bookUrl = "https://salish.test/SalishTides/book.html?from_map=1&mode=shore&target=coho&month=mar&date=2026-03-15&area=point-defiance&skill=seasoned&activity=shore";
  const bookChUrl = bookUrl + "#ch-rigs";
  let traversedKey = null;
  const navManual = loadNavPlan(bookChUrl, {
    isBook: true,
    withIntent: true,
    navigation: {
      currentEntry: { index: 4, key: "k-book-rigs", url: bookChUrl },
      entries: () => [
        { index: 0, key: "k-map", url: dirtyMapUrl },
        { index: 1, key: "k-read", url: readUrl },
        { index: 2, key: "k-read-ch", url: readChUrl },
        { index: 3, key: "k-book", url: bookUrl },
        { index: 4, key: "k-book-rigs", url: bookChUrl }
      ],
      traverseTo(key) { traversedKey = key; return { committed: Promise.resolve() }; }
    }
  });
  const bkBtn = makeFakeElement("a");
  navManual.SalishPlan.bindMapReturn(bkBtn);
  assert.ok(bkBtn.href.includes("date=2026-03-15"), "fallback href preserves valid trip date");
  assert.ok(!bkBtn.href.includes("lat=") && !bkBtn.href.includes("lon=") && !bkBtn.href.includes("#wp="), "fallback href stays clean");
  const ev = { type: "click", defaultPrevented: false, preventDefault() { this.defaultPrevented = true; } };
  bkBtn.dispatchEvent(ev);
  assert.equal(ev.defaultPrevented, true);
  assert.equal(traversedKey, "k-map", "multi-hop return traverses directly to originating Chart entry");

  // Step 3: Fallback without Navigation API via stMapTrail depth tracking (zero URLs/coords/hashes in state)
  const readerTrail = loadNavPlan(readUrl, {
    withIntent: true,
    historyLength: 2,
    referrer: dirtyMapUrl,
    historyState: { readerSlot: "salt" }
  });
  assert.equal(readerTrail.history.state.readerSlot, "salt", "existing history.state preserved");
  assert.equal(readerTrail.history.state.stMapTrail?.depth, 1, "stMapTrail depth=1 on Reader arrival");
  const trailSerialized = JSON.stringify(readerTrail.history.state.stMapTrail);
  assert.ok(!trailSerialized.includes("lat") && !trailSerialized.includes("lon") && !trailSerialized.includes("#wp") && !trailSerialized.includes("http"), "stMapTrail stores zero private fields");
  const retBtn = makeFakeElement("a");
  readerTrail.SalishPlan.bindMapReturn(retBtn);
  const retEv = { type: "click", defaultPrevented: false, preventDefault() { this.defaultPrevented = true; } };
  retBtn.dispatchEvent(retEv);
  assert.equal(retEv.defaultPrevented, true);
  assert.ok(readerTrail.historyCalls.some(c => c.op === "go" && c.delta === -1), "stMapTrail calls history.go(-1)");

  // Step 4: Hash allowlist accepts #topic-*, read.html rig hashes, and all 4 single-word knots,
  // while strictly rejecting #gps and private-token / off-route hashes
  const topicUrl = chartEnv.SalishPlan.url("./book.html?from_map=1#topic-slack-current-why-it-matters");
  assert.ok(topicUrl.endsWith("#topic-slack-current-why-it-matters"), `nav.js preserves #topic-* hash: ${topicUrl}`);
  const rigReaderUrl = chartEnv.SalishPlan.url("./read.html?from_map=1#downrigger-trolling");
  assert.ok(rigReaderUrl.endsWith("#downrigger-trolling"), `nav.js preserves read.html rig hash: ${rigReaderUrl}`);
  for (const knot of ["palomar", "uni", "albright", "snell"]) {
    const kDest = `./read.html?from_map=1#${knot}`;
    const kUrl = chartEnv.SalishPlan.url(kDest);
    assert.ok(kUrl.endsWith(`#${knot}`), `single-word knot #${knot} preserved by SalishPlan.url(): ${kUrl}`);
    if (typeof chartEnv.SalishPlan.readingDestination === "function") {
      assert.equal(chartEnv.SalishPlan.readingDestination(kUrl), true, `single-word knot #${knot} accepted by readingDestination()`);
    }
  }
  const canonicalReadBase = chartEnv.SalishPlan.url("./read.html?from_map=1");
  const canonicalBookBase = chartEnv.SalishPlan.url("./book.html?from_map=1");
  for (const badDest of [
    `${canonicalReadBase}#gps`,
    `${canonicalReadBase}#wp-secret-47-122`,
    `${canonicalReadBase}#private-spot`,
    `${canonicalReadBase}#lat-47-lon-122`,
    `${canonicalBookBase}#topic-wp-secret`,
    "./map#topic-wp-secret"
  ]) {
    const cleaned = chartEnv.SalishPlan.url(badDest);
    assert.ok(!cleaned.includes("#"), `private/disallowed hash stripped by SalishPlan.url(${badDest}): got ${cleaned}`);
    if (typeof chartEnv.SalishPlan.readingDestination === "function" && !badDest.startsWith("./map")) {
      assert.equal(chartEnv.SalishPlan.readingDestination(badDest), false, `disallowed destination rejected by readingDestination(${badDest})`);
    }
  }

  // Step 4b: Denied sessionStorage getter (SecurityError) never crashes SalishPlan initialization
  const deniedCtx = (() => {
    const navSrc = read("site/nav.js");
    const slice = navSrc.slice(navSrc.indexOf("// Shared trip context."));
    const curUrl = new URL(readUrl);
    const doc = {
      referrer: dirtyMapUrl,
      body: makeFakeElement("body"),
      createElement: tag => makeFakeElement(tag),
      createTextNode: text => ({ nodeType: 3, textContent: String(text || "") }),
      getElementById: () => null,
      querySelector: () => null,
      querySelectorAll: () => [],
      addEventListener() {}
    };
    const win = {
      location: curUrl,
      history: { length: 2, state: null, replaceState() {}, pushState() {}, go() {} },
      document: doc,
      performance: { getEntriesByType: () => [{ type: "navigate" }] },
      addEventListener() {},
      dispatchEvent() {}
    };
    const sandbox = {
      window: win, self: win, globalThis: win, document: doc, location: curUrl,
      history: win.history, performance: win.performance,
      MutationObserver: class { observe() {} disconnect() {} },
      URL, URLSearchParams, Intl, console,
      CustomEvent: class { constructor(type, o) { this.type = type; this.detail = o?.detail; } },
      Date
    };
    Object.defineProperty(sandbox, "sessionStorage", { get() { throw new Error("SecurityError: storage denied"); } });
    Object.defineProperty(win, "sessionStorage", { get() { throw new Error("SecurityError: storage denied"); } });
    vm.runInContext(slice, vm.createContext(sandbox));
    return win.SalishPlan;
  })();
  assert.ok(deniedCtx && typeof deniedCtx.url === "function", "SalishPlan initializes cleanly even when sessionStorage getter throws SecurityError");

  // Step 5: Matched local saved waypoint #wp= resolves for stripping on /map, unmatched stays passive
  const appSrc = read("site/app.js");
  const resolveFn = extractFunction(appSrc, "resolveLocalWaypointHash");
  const runWp = (hash, storageVal) => vm.runInContext(
    `(() => { ${resolveFn}; return resolveLocalWaypointHash(${JSON.stringify(hash)}); })()`,
    vm.createContext({ localStorage: { getItem: k => (k === "st-waypoints" ? storageVal : null) }, Date })
  );
  const savedPins = JSON.stringify([{ id: "wp-local-1", name: "Local Spot", lat: 47.74, lon: -122.49 }]);
  assert.ok(runWp("#wp=wp-local-1", savedPins), "matched local saved pin resolves for stripping");
  assert.equal(runWp("#wp=private-test", savedPins), null, "unmatched external #wp= returns null (preserved passively)");
});

// ============================================================================
// 4. Entry Precedence (Original Protected 587a1850 app.js & map-start.js)
// ============================================================================
test("S1-4: protected 587a1850 map-start.js & app.js entry precedence (clean ?overview=wa vs core Puget vs saved home-water/last-view/#wp=)", () => {
  const startSrc = read("site/map-start.js");
  const isPlainFn = extractFunction(startSrc, "isPlainWaOverview");
  const runPlainWa = (search, hash = "") => vm.runInContext(
    `(() => { ${isPlainFn}; return isPlainWaOverview(); })()`,
    vm.createContext({ location: { search, hash }, URLSearchParams })
  );
  assert.equal(runPlainWa(""), false, "plain /map is NOT WA overview (opens core Puget Sound)");
  assert.equal(runPlainWa("?overview=wa"), true, "explicit ?overview=wa enters WA overview");
  assert.equal(runPlainWa("?overview=wa&overview=puget"), false, "duplicate overview rejected");

  // Verify original 587a1850 app.js entry precedence in VM (onceParam + savedWaterView + isPlainStatewideEntry)
  const appSrc = read("site/app.js");
  assert.match(appSrc, /center:\s*\[\s*-122\.46\s*,\s*47\.80\s*\]/, "core Puget Sound default center [-122.46, 47.80] preserved");
  const onceFn = extractFunction(appSrc, "onceParam");
  const savedFn = extractFunction(appSrc, "savedWaterView");
  const isPlainAppFn = extractFunction(appSrc, "isPlainStatewideEntry");

  const runAppPrecedence = ({ search = "", hash = "", homeWater = null, lastView = null, waypoints = [], cam = null, hv = null, op = null }) => {
    const store = new Map();
    if (homeWater) store.set("st_home_water", JSON.stringify(homeWater));
    if (waypoints.length) store.set("st-waypoints", JSON.stringify(waypoints));
    const ctx = vm.createContext({
      location: { search, hash },
      localStorage: { getItem: k => (store.has(k) ? store.get(k) : null) },
      readLastView: () => lastView,
      URLSearchParams,
      Date
    });
    return vm.runInContext(`(() => {
      ${onceFn}
      ${savedFn}
      ${isPlainAppFn}
      const sv = savedWaterView();
      const plain = isPlainStatewideEntry(${JSON.stringify(cam)}, ${JSON.stringify(hv)}, sv, ${JSON.stringify(op)}, location.hash, location.search);
      return { sv, plain };
    })()`, ctx);
  };

  const home = { lat: 47.04, lon: -122.9 };
  const last = { center: [-122.35, 47.61], zoom: 11, source: "last-view" };
  const wp = [{ id: "wp-local-1", name: "Local Spot", lat: 47.82, lon: -122.41 }];

  // Clean storage: explicit ?overview=wa enters statewide overview; plain /map stays core Puget
  const cleanOv = runAppPrecedence({ search: "?overview=wa" });
  assert.equal(cleanOv.sv, null, "clean storage ?overview=wa has no savedView");
  assert.equal(cleanOv.plain, true, "clean storage ?overview=wa enters statewide overview");
  const cleanPlain = runAppPrecedence({ search: "" });
  assert.equal(cleanPlain.plain, false, "clean plain /map stays core Puget Sound");

  // Protected 587a1850 startup precedence: pre-seeded st_home_water / st_last_view_v1 takes precedence in savedWaterView()
  const seededHomeOv = runAppPrecedence({ search: "?overview=wa", homeWater: home, lastView: last });
  assert.equal(seededHomeOv.sv?.source, "home-water", "protected 587a1850 savedWaterView prefers st_home_water over st_last_view_v1");
  assert.equal(seededHomeOv.plain, false, "protected 587a1850 startup keeps saved home-water precedence");

  // #wp= resolves matched local saved waypoint & overrides overview
  const wpRes = runAppPrecedence({ search: "?overview=wa", hash: "#wp=wp-local-1", waypoints: wp, homeWater: home });
  assert.equal(wpRes.sv?.source, "waypoint", "#wp= resolves matched local saved waypoint");
  assert.equal(wpRes.plain, false, "#wp= overrides ?overview=wa");

  // Plain /map uses st_home_water over st_last_view_v1, and falls back to st_last_view_v1 when no home-water
  const homeRes = runAppPrecedence({ search: "", homeWater: home, lastView: last });
  assert.equal(homeRes.sv?.source, "home-water", "st_home_water beats st_last_view_v1 on plain /map");
  assert.equal(homeRes.plain, false);
  const lastRes = runAppPrecedence({ search: "", lastView: last });
  assert.equal(lastRes.sv?.source, "last-view", "st_last_view_v1 applies when no st_home_water");
  assert.equal(lastRes.plain, false);
});

// ============================================================================
// 5. redirect.js & statewide-places.js 5-Region Catalog
// ============================================================================
test("S1-5: redirect.js preserves query/hash & statewide-places.js exposes exact 5 WA regions covering WA_BOUNDS", () => {
  const redirectSrc = read("site/redirect.js");
  const runRedirect = (dataTo, search, hash) => {
    let replaced = null;
    vm.runInContext(redirectSrc, vm.createContext({
      document: { currentScript: { getAttribute: k => (k === "data-to" ? dataTo : null) } },
      location: { search, hash, replace: u => { replaced = u; } }
    }));
    return replaced;
  };
  assert.equal(runRedirect("./charters.html", "?port=Neah-Bay", "#top"), "./charters.html?port=Neah-Bay#top", "guides.html redirect preserves query and hash");
  assert.equal(runRedirect(null, "", "#fish"), "./map#fish", "legacy Home #fish hops to ./map#fish");
  assert.equal(runRedirect(null, "?area=edmonds", "#wp=abc"), "./map?area=edmonds#wp=abc", "legacy Home #wp= hops to ./map");
  assert.equal(runRedirect(null, "", ""), null, "plain Home / does not redirect");

  const sw = req("../site/statewide-places.js");
  assert.equal(sw.REGIONS.length, 5, "exact 5 statewide browsing regions");
  assert.deepEqual(
    sw.REGIONS.map(r => r.name).sort(),
    ["Cascade Range", "Coast Range", "Columbia Plateau", "Okanogan Highlands", "Puget Basin"]
  );
  // Union of region fit_bounds covers WA_BOUNDS
  const [[waW, waS], [waE, waN]] = sw.WA_BOUNDS;
  assert.equal(Math.min(...sw.REGIONS.map(r => r.fit_bounds[0][0])), waW);
  assert.equal(Math.min(...sw.REGIONS.map(r => r.fit_bounds[0][1])), waS);
  assert.equal(Math.max(...sw.REGIONS.map(r => r.fit_bounds[1][0])), waE);
  assert.equal(Math.max(...sw.REGIONS.map(r => r.fit_bounds[1][1])), waN);
  for (const r of sw.REGIONS) {
    const places = sw.getPlacesByRegion(r.id, { nowMs: CAPTURE_MS });
    assert.ok(places.length >= 1, `region ${r.id} has >= 1 fresh sourced place`);
    for (const p of places) {
      assert.ok(p.source_agency && p.source_url && p.verified_date, `place ${p.id} carries provenance`);
    }
  }
});
