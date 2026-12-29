import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");

const BORDER_SRC = fs.readFileSync(path.join(ROOT, "site", "border.js"), "utf8");
const TAP_SRC = fs.readFileSync(path.join(ROOT, "site", "tap.js"), "utf8");
const FETCH_SRC = fs.readFileSync(path.join(ROOT, "site", "fetch.js"), "utf8");

const BORDER_GEO = JSON.parse(fs.readFileSync(path.join(ROOT, "site", "data", "border.geojson"), "utf8"));
const BORDER_RULES = JSON.parse(fs.readFileSync(path.join(ROOT, "site", "data", "border.json"), "utf8"));
const UNITS_DOC = JSON.parse(fs.readFileSync(path.join(ROOT, "site", "data", "units.json"), "utf8"));
const MA_DOC = JSON.parse(fs.readFileSync(path.join(ROOT, "site", "data", "marine_areas.geojson"), "utf8"));
const PLACES_DOC = JSON.parse(fs.readFileSync(path.join(ROOT, "site", "data", "places.geojson"), "utf8"));
const HOTSPOTS_DOC = JSON.parse(fs.readFileSync(path.join(ROOT, "site", "data", "hotspots.json"), "utf8"));
const RIGS_DOC = JSON.parse(fs.readFileSync(path.join(ROOT, "site", "data", "rigs.json"), "utf8"));

// Exact vertex on NOAA US-Canada boundary LineString in site/data/border.geojson
const POINT_ON_LINE = { lat: 48.422831, lon: -123.115138 };
// Far-away synthetic line (shifted south to Oregon) used to verify obsolete responses never overwrite fresher geometry
const STALE_BORDER_GEO = {
  type: "FeatureCollection",
  source: "STALE-NOAA",
  features: [{
    type: "Feature",
    properties: { segment: "stale-fake" },
    geometry: { type: "LineString", coordinates: [[-124.0, 45.0], [-123.0, 45.0]] }
  }]
};
const POINT_ON_STALE_LINE = { lat: 45.0, lon: -123.5 };

async function flush(n = 10) {
  for (let i = 0; i < n; i++) await new Promise((r) => setImmediate(r));
}

function deferred() {
  let resolve, reject;
  const promise = new Promise((res, rej) => { resolve = res; reject = rej; });
  return { promise, resolve, reject };
}

function okResp(data, headersMap = {}) {
  const lower = {};
  for (const [k, v] of Object.entries(headersMap)) lower[k.toLowerCase()] = v;
  return Promise.resolve({
    ok: true,
    status: 200,
    redirected: false,
    headers: { get: (k) => lower[String(k).toLowerCase()] ?? null },
    json: () => Promise.resolve(JSON.parse(JSON.stringify(data)))
  });
}

function makeClassList(initial = []) {
  const s = new Set(initial);
  return {
    add: (...xs) => xs.forEach((x) => s.add(x)),
    remove: (...xs) => xs.forEach((x) => s.delete(x)),
    contains: (x) => s.has(x)
  };
}

function failResp(status = 503) {
  return Promise.resolve({
    ok: false,
    status,
    redirected: false,
    headers: { get: () => null },
    json: () => Promise.resolve({ error: "unavailable" })
  });
}

function createBorderHarness(fetchImpl, { withFetchOnce = false } = {}) {
  const winListeners = {};
  const docListeners = {};
  const elements = {};
  let retryBtn = null;
  let closeBtn = null;
  let openCardCount = 0;

  const mkEl = (tag) => {
    const attrs = {};
    const el = {
      tagName: tag.toUpperCase(),
      id: "",
      className: "",
      innerHTML: "",
      textContent: "",
      hidden: false,
      checked: false,
      isConnected: true,
      scrollTop: 0,
      style: {},
      classList: makeClassList(),
      _ev: {},
      children: [],
      setAttribute(k, v) { attrs[k] = String(v); },
      getAttribute(k) { return Object.prototype.hasOwnProperty.call(attrs, k) ? attrs[k] : null; },
      appendChild(c) {
        this.children.push(c);
        if (c.id) elements[c.id] = c;
        if (typeof c.innerHTML === "string") {
          if (c.innerHTML.includes('id="bdLayer"')) {
            elements.bdLayer = mkEl("input");
            elements.bdLayer.id = "bdLayer";
          }
          if (c.innerHTML.includes('id="bdStatus"')) {
            elements.bdStatus = mkEl("small");
            elements.bdStatus.id = "bdStatus";
            elements.bdStatus.textContent = "NOAA boundary";
          }
          if (c.innerHTML.includes('id="bdRulesBtn"')) {
            elements.bdRulesBtn = mkEl("button");
            elements.bdRulesBtn.id = "bdRulesBtn";
          }
        }
        return c;
      },
      insertBefore(c) { return this.appendChild(c); },
      addEventListener(t, fn) { (this._ev[t] = this._ev[t] || []).push(fn); },
      querySelector(sel) {
        if (sel === '[data-group="rules"] .ly-list') return elements.rulesList;
        if (sel === "[data-bd-sheet]") return this.innerHTML.includes('data-bd-sheet="1"') ? {} : null;
        if (sel === "[data-st-retry]") return this.innerHTML.includes("data-st-retry") ? retryBtn : null;
        if (sel === ".x") return closeBtn;
        if (sel === ".body") return this._body || null;
        if (sel === ".bd-near") return (this._body && this._body.children.find((c) => c.className === "bd-near")) || null;
        if (sel === ":scope > .src") return null;
        return null;
      }
    };
    return el;
  };

  elements.layers = mkEl("div");
  elements.layers.id = "layers";
  elements.rulesList = mkEl("div");
  elements.card = mkEl("div");
  elements.card.id = "card";
  elements.card.hidden = true;

  const sources = {};
  const layers = {};
  const map = {
    getSource: (id) => sources[id],
    addSource: (id, s) => { sources[id] = s; },
    getLayer: (id) => layers[id],
    addLayer: (l) => { layers[l.id] = { vis: l.layout && l.layout.visibility }; },
    setLayoutProperty: (id, k, v) => { if (layers[id]) layers[id].vis = v; },
    on() {},
    getCanvas: () => ({ style: {} })
  };

  let lastCardHtml = "";
  const bodyEl = mkEl("body");
  const doc = {
    readyState: "complete",
    head: mkEl("head"),
    body: bodyEl,
    createElement: (tag) => mkEl(tag),
    getElementById: (id) => elements[id] || null,
    addEventListener(t, fn) { (docListeners[t] = docListeners[t] || []).push(fn); }
  };

  const ctx = {
    console, Date, Math, Object, Array, String, Number, RegExp, Promise, Set, JSON, Error, URL,
    setTimeout, clearTimeout,
    location: { href: "https://salishtides.test/map.html" },
    Event: class { constructor(t) { this.type = t; } },
    navigator: { onLine: true },
    document: doc,
    addEventListener(t, fn) { (winListeners[t] = winListeners[t] || []).push(fn); },
    dispatchEvent(ev) { (winListeners[ev.type] || []).forEach((fn) => fn(ev)); },
    fetch: fetchImpl,
    SalishMap: map,
    SalishReady: true,
    SalishState: {
      box(opts) {
        return `<div class="st-state st-state-${opts.kind}"><p>${opts.title}</p>${opts.retryLabel ? '<button data-st-retry="1">' + opts.retryLabel + "</button>" : ""}</div>`;
      }
    },
    SalishOpenCard(html) {
      openCardCount++;
      lastCardHtml = html;
      elements.card.innerHTML = html;
      elements.card.hidden = false;
      elements.card.classList.add("open");
      bodyEl.classList.add("card-open");
      retryBtn = html.includes("data-st-retry") ? mkEl("button") : null;
      closeBtn = html.includes('class="x"') ? mkEl("button") : null;
    },
    SalishCloseCard() {
      // Mirrors site/app.js 260ms close delay: removes .open & body.card-open immediately; card.hidden stays false for 260ms
      elements.card.classList.remove("open");
      bodyEl.classList.remove("card-open");
    },
    window: null
  };
  ctx.window = ctx;
  vm.createContext(ctx);
  if (withFetchOnce) {
    vm.runInContext(FETCH_SRC, ctx, { filename: "site/fetch.js" });
  }
  vm.runInContext(BORDER_SRC, ctx, { filename: "site/border.js" });

  return {
    ctx,
    api: ctx.SalishBorder,
    sources,
    layers,
    elements,
    bodyEl,
    mkEl,
    getLastCardHtml: () => lastCardHtml,
    getOpenCardCount: () => openCardCount,
    clickRetry() {
      if (retryBtn && retryBtn._ev.click) retryBtn._ev.click.forEach((fn) => fn());
    },
    clickCloseX() {
      if (closeBtn && closeBtn._ev.click) closeBtn._ev.click.forEach((fn) => fn());
      elements.card.classList.remove("open");
      bodyEl.classList.remove("card-open");
    },
    pressEscape() {
      (docListeners.keydown || []).forEach((fn) => fn({ key: "Escape" }));
      elements.card.classList.remove("open");
      bodyEl.classList.remove("card-open");
    },
    simulateInternalCloseDelay() {
      // Simulates app.js internal closeCard() without invoking window.SalishCloseCard
      elements.card.classList.remove("open");
      bodyEl.classList.remove("card-open");
    },
    toggleCheckbox(checked) {
      elements.bdLayer.checked = checked;
      (elements.bdLayer._ev.change || []).forEach((fn) => fn({ target: elements.bdLayer }));
    },
    goOffline() {
      ctx.navigator.onLine = false;
      ctx.dispatchEvent({ type: "offline" });
    },
    async reconnect({ dualEvent = true } = {}) {
      ctx.navigator.onLine = true;
      ctx.dispatchEvent({ type: "online" });
      if (dualEvent) ctx.dispatchEvent({ type: "salish:online" });
      await flush();
    }
  };
}

function createTapHarness(fetchImpl, { withDetailsGate = false, withFetchOnce = false } = {}) {
  const winListeners = {};
  const dispatched = [];
  let coreCb = null;
  let detailsCb = null;

  const doc = {
    readyState: "complete",
    head: { appendChild() {} },
    body: { appendChild() {} },
    createElement: () => ({
      style: {},
      setAttribute() {},
      addEventListener() {},
      querySelector: () => ({ addEventListener() {} })
    }),
    getElementById: () => null,
    addEventListener() {}
  };

  const ctx = {
    console, Date, Math, Object, Array, String, Number, RegExp, Promise, Set, JSON, Error, URL,
    setTimeout, clearTimeout,
    location: { href: "https://salishtides.test/map.html" },
    Event: class { constructor(t) { this.type = t; } },
    navigator: { onLine: true },
    document: doc,
    addEventListener(t, fn) { (winListeners[t] = winListeners[t] || []).push(fn); },
    dispatchEvent(ev) {
      dispatched.push(ev.type);
      (winListeners[ev.type] || []).forEach((fn) => fn(ev));
    },
    fetch: fetchImpl,
    window: null
  };
  ctx.window = ctx;
  vm.createContext(ctx);
  if (withFetchOnce) {
    vm.runInContext(FETCH_SRC, ctx, { filename: "site/fetch.js" });
  }
  if (withDetailsGate) {
    ctx.SalishFetch = {
      afterFirstPaint(fn) { coreCb = fn; },
      whenDetails(fn) { detailsCb = fn; }
    };
  }
  vm.runInContext(TAP_SRC, ctx, { filename: "site/tap.js" });

  return {
    ctx,
    api: ctx.SalishTap,
    dispatched,
    tapReadyCount: () => dispatched.filter((t) => t === "salish:tap-ready").length,
    triggerCore: () => coreCb && coreCb(),
    triggerDetails: () => detailsCb && detailsCb(),
    goOffline() {
      ctx.navigator.onLine = false;
      ctx.dispatchEvent({ type: "offline" });
    },
    async reconnect({ dualEvent = true } = {}) {
      ctx.navigator.onLine = true;
      ctx.dispatchEvent({ type: "online" });
      if (dualEvent) ctx.dispatchEvent({ type: "salish:online" });
      await flush();
    }
  };
}

// ============================================================================
// 1. border.js — Partial failure EACH way
// ============================================================================
test("border.js: border.geojson fails once while border.json succeeds -> truthful unavailable -> reconnect recovers visible line & near() without refetching rules", async () => {
  const counts = { geo: 0, rules: 0 };
  let failGeo = true;

  const h = createBorderHarness((u) => {
    if (u.includes("border.geojson")) {
      counts.geo++;
      return failGeo ? failResp(503) : okResp(BORDER_GEO);
    }
    if (u.includes("border.json")) {
      counts.rules++;
      return okResp(BORDER_RULES);
    }
    throw new Error("Unexpected URL: " + u);
  });

  // Enable border toggle while geometry fails and rules succeed
  h.toggleCheckbox(true);
  await flush();

  assert.equal(counts.geo, 1);
  assert.equal(counts.rules, 1);
  assert.equal(h.sources.border, undefined, "no fake/empty border source while geometry unavailable");
  assert.equal(h.layers["bd-line"], undefined, "no border line layer while geometry unavailable");
  assert.equal(h.api.distanceNm(POINT_ON_LINE.lat, POINT_ON_LINE.lon), null, "distanceNm is null while unavailable");
  assert.equal(h.api.near(POINT_ON_LINE.lat, POINT_ON_LINE.lon), false, "near(onLine) is false while unavailable");
  assert.match(h.elements.bdStatus.textContent, /unavailable/i, "status copy truthfully reports unavailable");

  // Reconnect with dual online + salish:online events -> retries ONLY border.geojson once
  failGeo = false;
  await h.reconnect({ dualEvent: true });

  assert.equal(counts.geo, 2, "only failed border.geojson is retried once");
  assert.equal(counts.rules, 1, "healthy border.json must NOT be refetched");
  assert.ok(h.sources.border, "border source added after recovery");
  assert.equal(h.layers["bd-halo"].vis, "visible");
  assert.equal(h.layers["bd-line"].vis, "visible");
  assert.equal(h.layers["bd-hit"].vis, "visible");
  assert.equal(h.api.near(POINT_ON_LINE.lat, POINT_ON_LINE.lon), true, "near(point on line) recovers to true");
  assert.ok(h.api.distanceNm(POINT_ON_LINE.lat, POINT_ON_LINE.lon) < 0.01);
  assert.equal(h.elements.bdStatus.textContent, "NOAA boundary", "status copy restores after recovery");
});

test("border.js: border.geojson fails once while border.json succeeds -> next intentional re-enable recovers without needing online event", async () => {
  const counts = { geo: 0, rules: 0 };
  let failGeo = true;

  const h = createBorderHarness((u) => {
    if (u.includes("border.geojson")) {
      counts.geo++;
      return failGeo ? failResp(503) : okResp(BORDER_GEO);
    }
    if (u.includes("border.json")) {
      counts.rules++;
      return okResp(BORDER_RULES);
    }
    throw new Error("Unexpected URL: " + u);
  }, { withFetchOnce: true });

  h.toggleCheckbox(true);
  await flush();
  assert.equal(h.api.near(POINT_ON_LINE.lat, POINT_ON_LINE.lon), false);
  assert.equal(counts.geo, 1);
  assert.equal(counts.rules, 1);

  // User unchecks then intentionally enables again after network recovers (no online event)
  failGeo = false;
  h.toggleCheckbox(false);
  h.toggleCheckbox(true);
  await flush();

  assert.equal(counts.geo, 2, "re-enable retries failed border.geojson");
  assert.equal(counts.rules, 1, "healthy border.json NOT refetched");
  assert.equal(h.layers["bd-line"].vis, "visible");
  assert.equal(h.api.near(POINT_ON_LINE.lat, POINT_ON_LINE.lon), true);
});

test("border.js: border.json fails once while border.geojson succeeds -> truthful fallback in checklist -> retry/reconnect fetches ONLY border.json and preserves healthy geometry", async () => {
  const counts = { geo: 0, rules: 0 };
  let failRules = true;

  const h = createBorderHarness((u) => {
    if (u.includes("border.geojson")) {
      counts.geo++;
      return okResp(BORDER_GEO);
    }
    if (u.includes("border.json")) {
      counts.rules++;
      return failRules ? failResp(503) : okResp(BORDER_RULES);
    }
    throw new Error("Unexpected URL: " + u);
  });

  h.toggleCheckbox(true);
  await flush();
  assert.equal(counts.geo, 1);
  assert.equal(counts.rules, 1);
  assert.equal(h.layers["bd-line"].vis, "visible", "healthy border line renders even when rules failed");
  assert.equal(h.api.near(POINT_ON_LINE.lat, POINT_ON_LINE.lon), true);

  // Open checklist while rules are unavailable -> truthful unavailable box with Retry
  h.api.open();
  await flush();
  assert.equal(counts.geo, 1, "opening checklist must NOT refetch healthy border.geojson");
  assert.equal(counts.rules, 2, "opening checklist retries failed border.json");
  assert.match(h.getLastCardHtml(), /Crossing checklist unavailable right now/);
  assert.match(h.getLastCardHtml(), /data-st-retry/);

  // Restore rules and click Retry -> fetches ONLY border.json, preserves healthy geometry
  failRules = false;
  h.clickRetry();
  await flush();

  assert.equal(counts.geo, 1, "healthy border.geojson still NOT refetched");
  assert.equal(counts.rules, 3, "only failed border.json retried");
  assert.doesNotMatch(h.getLastCardHtml(), /Crossing checklist unavailable right now/);
  assert.match(h.getLastCardHtml(), /When you must report to Canada \(CBSA\)/);
  assert.equal(h.api.near(POINT_ON_LINE.lat, POINT_ON_LINE.lon), true, "healthy geometry remained intact");
});

test("border.js: HTTP 200 unavailable/empty border.geojson stays truthfully unavailable until valid LineString arrives", async () => {
  const counts = { geo: 0, rules: 0 };
  let geoPayload = { type: "FeatureCollection", status: "unavailable", features: [] };

  const h = createBorderHarness((u) => {
    if (u.includes("border.geojson")) { counts.geo++; return okResp(geoPayload); }
    if (u.includes("border.json")) { counts.rules++; return okResp(BORDER_RULES); }
    throw new Error("Unexpected URL: " + u);
  });

  h.toggleCheckbox(true);
  await flush();
  assert.equal(h.sources.border, undefined, "empty/unavailable GeoJSON must NOT mount border source");
  assert.equal(h.api.near(POINT_ON_LINE.lat, POINT_ON_LINE.lon), false);

  geoPayload = BORDER_GEO;
  await h.reconnect();
  assert.equal(counts.geo, 2);
  assert.equal(counts.rules, 1);
  assert.equal(h.layers["bd-line"].vis, "visible");
  assert.equal(h.api.near(POINT_ON_LINE.lat, POINT_ON_LINE.lon), true);
});

// ============================================================================
// 2. border.js — Coalescing & Monotonic Generations
// ============================================================================
test("border.js: rapid repeated enable/open/ready coalesces to zero duplicate requests", async () => {
  const counts = { geo: 0, rules: 0 };
  const geoDef = deferred();
  const rulesDef = deferred();

  const h = createBorderHarness((u) => {
    if (u.includes("border.geojson")) { counts.geo++; return geoDef.promise; }
    if (u.includes("border.json")) { counts.rules++; return rulesDef.promise; }
    throw new Error("Unexpected URL: " + u);
  });

  // Rapid repeated intents while initial requests are in flight
  h.toggleCheckbox(true);
  h.api.setVisible(true);
  h.api.ready();
  h.api.ready();
  h.api.open();
  h.api.open("cbsa_when");
  await flush();

  assert.equal(counts.geo, 1, "rapid intents must coalesce to 1 border.geojson fetch");
  assert.equal(counts.rules, 1, "rapid intents must coalesce to 1 border.json fetch");

  geoDef.resolve({ ok: true, status: 200, json: () => Promise.resolve(BORDER_GEO) });
  rulesDef.resolve({ ok: true, status: 200, json: () => Promise.resolve(BORDER_RULES) });
  await flush();

  assert.equal(h.layers["bd-line"].vis, "visible");
  assert.equal(h.api.near(POINT_ON_LINE.lat, POINT_ON_LINE.lon), true);
  assert.equal(counts.geo, 1);
  assert.equal(counts.rules, 1);
});

test("border.js: monotonic generation discards late obsolete success AND late obsolete error after reconnect", async () => {
  // Part A: late obsolete success after fresher success does NOT overwrite fresher geometry;
  //         late obsolete error after fresher success does NOT corrupt loaded state
  {
    const counts = { geo: 0, rules: 0 };
    const staleGeoDef = deferred();
    const staleRulesDef = deferred();

    const h = createBorderHarness((u) => {
      if (u.includes("border.geojson")) {
        counts.geo++;
        return counts.geo === 1 ? staleGeoDef.promise : okResp(BORDER_GEO);
      }
      if (u.includes("border.json")) {
        counts.rules++;
        return counts.rules === 1 ? staleRulesDef.promise : okResp(BORDER_RULES);
      }
      throw new Error("Unexpected URL: " + u);
    });

    h.toggleCheckbox(true);
    await flush();
    assert.equal(counts.geo, 1);
    assert.equal(counts.rules, 1);

    h.goOffline();
    await h.reconnect({ dualEvent: true });

    assert.equal(counts.geo, 2, "reconnect starts fresh generation for border.geojson");
    assert.equal(counts.rules, 2, "reconnect starts fresh generation for border.json");
    assert.equal(h.api.near(POINT_ON_LINE.lat, POINT_ON_LINE.lon), true);
    assert.equal(h.api.near(POINT_ON_STALE_LINE.lat, POINT_ON_STALE_LINE.lon), false);

    // Now settle obsolete gen-1 geo with STALE Oregon geometry, and obsolete gen-1 rules with rejection
    staleGeoDef.resolve({ ok: true, status: 200, json: () => Promise.resolve(STALE_BORDER_GEO) });
    staleRulesDef.reject(new Error("late network error"));
    await flush();

    // Fresher gen-2 state MUST remain intact!
    assert.equal(h.api.near(POINT_ON_LINE.lat, POINT_ON_LINE.lon), true, "late stale geo must NOT overwrite fresher boundary");
    assert.equal(h.api.near(POINT_ON_STALE_LINE.lat, POINT_ON_STALE_LINE.lon), false);
    // And ready() must NOT refetch healthy rules despite late obsolete rejection
    await h.api.ready();
    assert.equal(counts.geo, 2);
    assert.equal(counts.rules, 2, "late obsolete error must NOT mark healthy rules as failed");
  }

  // Part B: late obsolete success settling AFTER a fresher reconnect failure must NOT overwrite unavailable state
  {
    const counts = { geo: 0, rules: 0 };
    const staleGeoDef = deferred();

    const h = createBorderHarness((u) => {
      if (u.includes("border.geojson")) {
        counts.geo++;
        return counts.geo === 1 ? staleGeoDef.promise : failResp(503);
      }
      if (u.includes("border.json")) {
        counts.rules++;
        return okResp(BORDER_RULES);
      }
      throw new Error("Unexpected URL: " + u);
    });

    h.toggleCheckbox(true);
    await flush();
    h.goOffline();
    await h.reconnect({ dualEvent: true });

    assert.equal(counts.geo, 2);
    assert.equal(h.sources.border, undefined);
    assert.equal(h.api.near(POINT_ON_LINE.lat, POINT_ON_LINE.lon), false);

    // Late obsolete gen-1 geo resolves with valid BORDER_GEO -> MUST be discarded!
    staleGeoDef.resolve({ ok: true, status: 200, json: () => Promise.resolve(BORDER_GEO) });
    await flush();

    assert.equal(h.sources.border, undefined, "obsolete success must NOT mount layer after newer reconnect failed");
    assert.equal(h.api.near(POINT_ON_LINE.lat, POINT_ON_LINE.lon), false, "obsolete success must NOT overwrite failed state");
  }
});

// ============================================================================
// 3. tap.js — Partial failure EACH way
// ============================================================================
test("tap.js: marine_areas.geojson fails once while others succeed -> truthful plain-text fallback -> next ready() retries ONLY marine_areas and recovers clickable tags", async () => {
  const counts = { units: 0, ma: 0, places: 0, hotspots: 0, rigs: 0 };
  let failMa = true;

  const h = createTapHarness((u) => {
    if (u.includes("units.json")) { counts.units++; return okResp(UNITS_DOC); }
    if (u.includes("marine_areas.geojson")) { counts.ma++; return failMa ? failResp(503) : okResp(MA_DOC); }
    if (u.includes("places.geojson")) { counts.places++; return okResp(PLACES_DOC); }
    if (u.includes("hotspots.json")) { counts.hotspots++; return okResp(HOTSPOTS_DOC); }
    if (u.includes("rigs.json")) { counts.rigs++; return okResp(RIGS_DOC); }
    throw new Error("Unexpected URL: " + u);
  }, { withFetchOnce: true });

  await h.api.ready();
  assert.deepEqual(counts, { units: 1, ma: 1, places: 1, hotspots: 1, rigs: 1 });
  assert.equal(h.api._store.ready, false, "store.ready stays false while marine_areas failed");
  assert.equal(h.api.resolvePlace("Marine Area 10"), null, "fails closed while marine_areas unavailable");
  assert.match(h.api.placeTagHTML("Marine Area 10"), /<span class="tap-plain">Marine Area 10<\/span>/);
  // Healthy sibling datasets STILL work!
  assert.equal(h.api.resolvePlace("West Point").kind, "point", "healthy places still resolve");

  // Restore network and call ready() -> retries ONLY marine_areas.geojson
  failMa = false;
  const readyEventsBefore = h.tapReadyCount();
  await h.api.ready();

  assert.deepEqual(counts, { units: 1, ma: 2, places: 1, hotspots: 1, rigs: 1 }, "ONLY failed marine_areas.geojson is retried");
  assert.equal(h.api._store.ready, true);
  assert.equal(h.api.resolvePlace("Marine Area 10").kind, "area");
  const tagHtml = h.api.placeTagHTML("Marine Area 10");
  assert.match(tagHtml, /<button type="button" class="tap-tag"/, "recovered tag is a clickable button");
  assert.doesNotMatch(tagHtml, /tap-plain/, "recovered tag is no longer stranded plain text");
  assert.equal(h.tapReadyCount(), readyEventsBefore + 1, "dispatches salish:tap-ready on recovery");
});

test("tap.js: places.geojson fails once while core & other secondary succeed -> online/salish:online retries ONLY places and recovers clickable tags", async () => {
  const counts = { units: 0, ma: 0, places: 0, hotspots: 0, rigs: 0 };
  let failPlaces = true;

  const h = createTapHarness((u) => {
    if (u.includes("units.json")) { counts.units++; return okResp(UNITS_DOC); }
    if (u.includes("marine_areas.geojson")) { counts.ma++; return okResp(MA_DOC); }
    if (u.includes("places.geojson")) { counts.places++; return failPlaces ? failResp(503) : okResp(PLACES_DOC); }
    if (u.includes("hotspots.json")) { counts.hotspots++; return okResp(HOTSPOTS_DOC); }
    if (u.includes("rigs.json")) { counts.rigs++; return okResp(RIGS_DOC); }
    throw new Error("Unexpected URL: " + u);
  });

  await h.api.ready();
  assert.equal(h.api._store.ready, false);
  assert.equal(h.api.resolvePlace("West Point"), null);
  assert.match(h.api.placeTagHTML("West Point"), /<span class="tap-plain">West Point<\/span>/);
  // Healthy Marine Area still resolves!
  assert.equal(h.api.resolvePlace("Marine Area 10").kind, "area");

  // Restore network and fire dual online + salish:online -> retries ONLY places.geojson once
  failPlaces = false;
  const readyEventsBefore = h.tapReadyCount();
  await h.reconnect({ dualEvent: true });

  assert.deepEqual(counts, { units: 1, ma: 1, places: 2, hotspots: 1, rigs: 1 }, "ONLY failed places.geojson is retried");
  assert.equal(h.api._store.ready, true);
  const wp = h.api.resolvePlace("West Point");
  assert.equal(wp.kind, "point");
  assert.match(h.api.placeTagHTML("West Point"), /<button type="button" class="tap-tag"/);
  assert.equal(h.tapReadyCount(), readyEventsBefore + 1);
});

test("tap.js: secondary hotspots.json & rigs.json fail while core & places succeed -> recovery retries ONLY failed secondary resources", async () => {
  const counts = { units: 0, ma: 0, places: 0, hotspots: 0, rigs: 0 };
  let failHotspots = true;
  let failRigs = true;
  const sampleRig = RIGS_DOC.items.find((it) => it.name && it.name.length >= 6);

  const h = createTapHarness((u) => {
    if (u.includes("units.json")) { counts.units++; return okResp(UNITS_DOC); }
    if (u.includes("marine_areas.geojson")) { counts.ma++; return okResp(MA_DOC); }
    if (u.includes("places.geojson")) { counts.places++; return okResp(PLACES_DOC); }
    if (u.includes("hotspots.json")) { counts.hotspots++; return failHotspots ? failResp(503) : okResp(HOTSPOTS_DOC); }
    if (u.includes("rigs.json")) { counts.rigs++; return failRigs ? failResp(503) : okResp(RIGS_DOC); }
    throw new Error("Unexpected URL: " + u);
  });

  await h.api.ready();
  assert.equal(h.api._store.ready, false);
  assert.equal(h.api.resolvePlace("Hat Island"), null);
  assert.match(h.api.placeTagHTML("Hat Island"), /tap-plain/);
  assert.equal(h.api.matchRigByText(sampleRig.name), null);
  // Core & places are healthy
  assert.equal(h.api.resolvePlace("Marine Area 10").kind, "area");
  assert.equal(h.api.resolvePlace("West Point").kind, "point");

  // Recover hotspots first while rigs still fails -> only hotspots & rigs attempted; core & places untouched
  failHotspots = false;
  await h.api.ready();
  assert.deepEqual(counts, { units: 1, ma: 1, places: 1, hotspots: 2, rigs: 2 });
  assert.equal(h.api.resolvePlace("Hat Island").kind, "hotspot");
  assert.match(h.api.placeTagHTML("Hat Island"), /<button type="button" class="tap-tag"/);
  assert.equal(h.api.matchRigByText(sampleRig.name), null);
  assert.equal(h.api._store.ready, false);

  // Now recover rigs -> ONLY rigs retried (hotspots stays at 2, core/places stay at 1!)
  failRigs = false;
  await h.reconnect({ dualEvent: true });
  assert.deepEqual(counts, { units: 1, ma: 1, places: 1, hotspots: 2, rigs: 3 }, "ONLY still-failed rigs.json is retried");
  assert.equal(h.api.matchRigByText(sampleRig.name).id, sampleRig.id);
  assert.equal(h.api._store.ready, true);
});

test("tap.js: units.json fails once while marine_areas & secondary succeed -> recovery retries ONLY units.json", async () => {
  const counts = { units: 0, ma: 0, places: 0, hotspots: 0, rigs: 0 };
  let failUnits = true;

  const h = createTapHarness((u) => {
    if (u.includes("units.json")) { counts.units++; return failUnits ? failResp(503) : okResp(UNITS_DOC); }
    if (u.includes("marine_areas.geojson")) { counts.ma++; return okResp(MA_DOC); }
    if (u.includes("places.geojson")) { counts.places++; return okResp(PLACES_DOC); }
    if (u.includes("hotspots.json")) { counts.hotspots++; return okResp(HOTSPOTS_DOC); }
    if (u.includes("rigs.json")) { counts.rigs++; return okResp(RIGS_DOC); }
    throw new Error("Unexpected URL: " + u);
  });

  await h.api.ready();
  assert.equal(Object.keys(h.api._store.units).length, 0);
  assert.equal(h.api.resolvePlace("", { unitId: "ma:10" }), null);
  assert.equal(h.api._store.ready, false);

  failUnits = false;
  await h.api.ready();
  assert.deepEqual(counts, { units: 2, ma: 1, places: 1, hotspots: 1, rigs: 1 });
  assert.equal(h.api.resolvePlace("", { unitId: "ma:10" }).kind, "area");
  assert.equal(h.api._store.ready, true);
});

test("tap.js: lazy SalishFetch core/details gating does NOT eagerly fetch unattempted secondary files on core online recovery", async () => {
  const counts = { units: 0, ma: 0, places: 0, hotspots: 0, rigs: 0 };
  let failMa = true;

  const h = createTapHarness((u) => {
    if (u.includes("units.json")) { counts.units++; return okResp(UNITS_DOC); }
    if (u.includes("marine_areas.geojson")) { counts.ma++; return failMa ? failResp(503) : okResp(MA_DOC); }
    if (u.includes("places.geojson")) { counts.places++; return okResp(PLACES_DOC); }
    if (u.includes("hotspots.json")) { counts.hotspots++; return okResp(HOTSPOTS_DOC); }
    if (u.includes("rigs.json")) { counts.rigs++; return okResp(RIGS_DOC); }
    throw new Error("Unexpected URL: " + u);
  }, { withDetailsGate: true });

  // First paint runs loadCore() only
  h.triggerCore();
  await flush();
  assert.deepEqual(counts, { units: 1, ma: 1, places: 0, hotspots: 0, rigs: 0 });
  assert.equal(h.api.resolvePlace("Marine Area 10"), null);

  // Reconnect before details requested -> retries ONLY failed marine_areas, keeps secondary lazy
  failMa = false;
  await h.reconnect({ dualEvent: true });
  assert.deepEqual(counts, { units: 1, ma: 2, places: 0, hotspots: 0, rigs: 0 });
  assert.equal(h.api.resolvePlace("Marine Area 10").kind, "area");

  // Later details requested -> loads secondary without refetching healthy core
  h.triggerDetails();
  await flush();
  assert.deepEqual(counts, { units: 1, ma: 2, places: 1, hotspots: 1, rigs: 1 });
  assert.equal(h.api.resolvePlace("West Point").kind, "point");
});

// ============================================================================
// 4. tap.js — Coalescing & Monotonic Generations
// ============================================================================
test("tap.js: rapid repeated ready() calls coalesce to zero duplicate requests", async () => {
  const counts = { units: 0, ma: 0, places: 0, hotspots: 0, rigs: 0 };
  let failPlaces = true;
  let retryPlacesDef = null;

  const h = createTapHarness((u) => {
    if (u.includes("units.json")) { counts.units++; return okResp(UNITS_DOC); }
    if (u.includes("marine_areas.geojson")) { counts.ma++; return okResp(MA_DOC); }
    if (u.includes("places.geojson")) {
      counts.places++;
      if (failPlaces) return failResp(503);
      retryPlacesDef = deferred();
      return retryPlacesDef.promise;
    }
    if (u.includes("hotspots.json")) { counts.hotspots++; return okResp(HOTSPOTS_DOC); }
    if (u.includes("rigs.json")) { counts.rigs++; return okResp(RIGS_DOC); }
    throw new Error("Unexpected URL: " + u);
  });

  await h.api.ready();
  assert.deepEqual(counts, { units: 1, ma: 1, places: 1, hotspots: 1, rigs: 1 });

  // Now network is slow on retry; fire 6 rapid ready() calls simultaneously
  failPlaces = false;
  const calls = [
    h.api.ready(),
    h.api.ready(),
    h.api.ready(),
    h.api.ready(),
    h.api.ready(),
    h.api.ready()
  ];
  await flush();
  assert.deepEqual(counts, { units: 1, ma: 1, places: 2, hotspots: 1, rigs: 1 }, "6 rapid ready() calls must coalesce to 1 places retry and 0 healthy refetches");

  retryPlacesDef.resolve({ ok: true, status: 200, json: () => Promise.resolve(PLACES_DOC) });
  await Promise.all(calls);

  assert.equal(h.api.resolvePlace("West Point").kind, "point");
  assert.equal(h.api._store.ready, true);
  assert.deepEqual(counts, { units: 1, ma: 1, places: 2, hotspots: 1, rigs: 1 });
});

test("tap.js: monotonic generation discards late obsolete success AND late obsolete error after reconnect", async () => {
  // Part A: late obsolete stale payload & late obsolete error do NOT overwrite fresher post-reconnect data
  {
    const counts = { ma: 0, places: 0 };
    const staleMaDef = deferred();
    const stalePlacesDef = deferred();

    const staleMaDoc = {
      type: "FeatureCollection",
      features: [{
        type: "Feature",
        properties: { area: "99", name: "Stale Bogus Area" },
        geometry: { type: "Polygon", coordinates: [[[-125, 44], [-124, 44], [-124, 45], [-125, 45], [-125, 44]]] }
      }]
    };

    const h = createTapHarness((u) => {
      if (u.includes("units.json")) return okResp(UNITS_DOC);
      if (u.includes("marine_areas.geojson")) {
        counts.ma++;
        return counts.ma === 1 ? staleMaDef.promise : okResp(MA_DOC);
      }
      if (u.includes("places.geojson")) {
        counts.places++;
        return counts.places === 1 ? stalePlacesDef.promise : okResp(PLACES_DOC);
      }
      if (u.includes("hotspots.json")) return okResp(HOTSPOTS_DOC);
      if (u.includes("rigs.json")) return okResp(RIGS_DOC);
      throw new Error("Unexpected URL: " + u);
    });

    await flush();
    assert.equal(counts.ma, 1);
    assert.equal(counts.places, 1);

    h.goOffline();
    await h.reconnect({ dualEvent: true });

    assert.equal(counts.ma, 2, "reconnect launches fresh generation for marine_areas");
    assert.equal(counts.places, 2, "reconnect launches fresh generation for places");
    assert.equal(h.api.resolvePlace("Marine Area 10").kind, "area");
    assert.equal(h.api.resolvePlace("West Point").kind, "point");

    // Settle obsolete gen-1 marine_areas with stale bogus area "99", and obsolete gen-1 places with rejection
    staleMaDef.resolve({ ok: true, status: 200, json: () => Promise.resolve(staleMaDoc) });
    stalePlacesDef.reject(new Error("late network abort"));
    await flush();

    // Fresher gen-2 data MUST stay intact!
    assert.equal(h.api.resolvePlace("Marine Area 10").kind, "area", "late obsolete MA must NOT overwrite real MA 10");
    assert.equal(h.api.resolvePlace("Marine Area 99"), null, "stale bogus area 99 must be discarded");
    assert.equal(h.api.resolvePlace("West Point").kind, "point", "late obsolete error must NOT wipe healthy places");
    assert.equal(h.api._store.ready, true);

    // Next ready() must NOT refetch anything
    await h.api.ready();
    assert.equal(counts.ma, 2);
    assert.equal(counts.places, 2);
  }

  // Part B: late obsolete success settling AFTER fresher reconnect failure MUST be discarded (truthful unavailable)
  {
    const counts = { ma: 0 };
    const staleMaDef = deferred();

    const h = createTapHarness((u) => {
      if (u.includes("units.json")) return okResp(UNITS_DOC);
      if (u.includes("marine_areas.geojson")) {
        counts.ma++;
        return counts.ma === 1 ? staleMaDef.promise : failResp(503);
      }
      if (u.includes("places.geojson")) return okResp(PLACES_DOC);
      if (u.includes("hotspots.json")) return okResp(HOTSPOTS_DOC);
      if (u.includes("rigs.json")) return okResp(RIGS_DOC);
      throw new Error("Unexpected URL: " + u);
    });

    await flush();
    h.goOffline();
    await h.reconnect({ dualEvent: true });

    assert.equal(counts.ma, 2);
    assert.equal(h.api.resolvePlace("Marine Area 10"), null, "failed reconnect stays unavailable");
    assert.match(h.api.placeTagHTML("Marine Area 10"), /tap-plain/);

    // Late obsolete gen-1 resolves with valid MA_DOC -> MUST be discarded!
    staleMaDef.resolve({ ok: true, status: 200, json: () => Promise.resolve(MA_DOC) });
    await flush();

    assert.equal(h.api.resolvePlace("Marine Area 10"), null, "obsolete gen-1 response must NOT resurrect after gen-2 failed");
    assert.match(h.api.placeTagHTML("Marine Area 10"), /tap-plain/);
    assert.equal(h.api._store.ready, false);
  }
});

test("tap.js: HTTP 200 unavailable/empty payload keeps truthful plain-text fallback until valid payload arrives", async () => {
  const counts = { ma: 0, places: 0 };
  let maPayload = { type: "FeatureCollection", status: "unavailable", features: [] };

  const h = createTapHarness((u) => {
    if (u.includes("units.json")) return okResp(UNITS_DOC);
    if (u.includes("marine_areas.geojson")) { counts.ma++; return okResp(maPayload); }
    if (u.includes("places.geojson")) { counts.places++; return okResp(PLACES_DOC); }
    if (u.includes("hotspots.json")) return okResp(HOTSPOTS_DOC);
    if (u.includes("rigs.json")) return okResp(RIGS_DOC);
    throw new Error("Unexpected URL: " + u);
  });

  await h.api.ready();
  assert.equal(h.api.resolvePlace("Marine Area 10"), null);
  assert.match(h.api.placeTagHTML("Marine Area 10"), /tap-plain/);
  assert.equal(h.api._store.ready, false);

  maPayload = MA_DOC;
  await h.api.ready();
  assert.equal(counts.ma, 2);
  assert.equal(counts.places, 1);
  assert.equal(h.api.resolvePlace("Marine Area 10").kind, "area");
  assert.match(h.api.placeTagHTML("Marine Area 10"), /<button type="button" class="tap-tag"/);
  assert.equal(h.api._store.ready, true);
});

// ============================================================================
// 5. Atlas #42 Follow-up Acceptance Tests (border.js & tap.js)
// ============================================================================
test("border.js (Atlas #42-1): partial failure retry renders border sheet ONCE (no double render)", async () => {
  const counts = { geo: 0, rules: 0 };
  let failRules = true;

  const h = createBorderHarness((u) => {
    if (u.includes("border.geojson")) { counts.geo++; return okResp(BORDER_GEO); }
    if (u.includes("border.json")) { counts.rules++; return failRules ? failResp(503) : okResp(BORDER_RULES); }
    throw new Error("Unexpected URL: " + u);
  });

  h.api.open();
  await flush();
  assert.equal(h.getOpenCardCount(), 1, "initial unavailable sheet renders once");
  assert.match(h.getLastCardHtml(), /Crossing checklist unavailable right now/);

  // Click Retry after rules recover -> MUST render EXACTLY ONCE (not twice!)
  failRules = false;
  h.clickRetry();
  await flush();
  assert.equal(h.getOpenCardCount(), 2, "retry must render border sheet exactly ONCE (total 2, not 3)");
  assert.match(h.getLastCardHtml(), /When you must report to Canada \(CBSA\)/);
  assert.equal(counts.geo, 1, "healthy border.geojson not refetched");
  assert.equal(counts.rules, 2);
});

test("border.js (Atlas #42-2): online during 260ms close delay NEVER reopens dismissed sheet; open sheet DOES refresh once", async () => {
  // Negative tests across all dismiss paths during 260ms close delay (card.hidden === false)
  for (const dismissKind of ["SalishCloseCard", "clickX", "Escape", "internalCloseDelay"]) {
    let failRules = true;
    const h = createBorderHarness((u) => {
      if (u.includes("border.geojson")) return okResp(BORDER_GEO);
      if (u.includes("border.json")) return failRules ? failResp(503) : okResp(BORDER_RULES);
      throw new Error("Unexpected URL: " + u);
    });

    h.api.open();
    await flush();
    assert.equal(h.getOpenCardCount(), 1);
    assert.equal(h.elements.card.hidden, false);

    // Dismiss card -> enters 260ms close delay (card.hidden is STILL false!)
    if (dismissKind === "SalishCloseCard") h.ctx.SalishCloseCard();
    else if (dismissKind === "clickX") h.clickCloseX();
    else if (dismissKind === "Escape") h.pressEscape();
    else h.simulateInternalCloseDelay();
    assert.equal(h.elements.card.hidden, false, `${dismissKind}: still in 260ms close delay`);

    // Network recovers during 260ms close delay
    failRules = false;
    await h.reconnect({ dualEvent: true });

    assert.equal(h.getOpenCardCount(), 1, `${dismissKind}: online during 260ms close delay MUST NOT reopen dismissed sheet`);
    assert.equal(h.elements.card.classList.contains("open"), false, `${dismissKind}: card stays dismissed`);
  }

  // Positive control: sheet still OPEN (not dismissed) DOES refresh exactly once on online recovery
  {
    let failRules = true;
    const h = createBorderHarness((u) => {
      if (u.includes("border.geojson")) return okResp(BORDER_GEO);
      if (u.includes("border.json")) return failRules ? failResp(503) : okResp(BORDER_RULES);
      throw new Error("Unexpected URL: " + u);
    });

    h.api.open();
    await flush();
    assert.equal(h.getOpenCardCount(), 1);
    assert.match(h.getLastCardHtml(), /Crossing checklist unavailable right now/);

    failRules = false;
    await h.reconnect({ dualEvent: true });

    assert.equal(h.getOpenCardCount(), 2, "open unavailable sheet refreshes exactly once on reconnect");
    assert.match(h.getLastCardHtml(), /When you must report to Canada \(CBSA\)/);
  }
});

test("border.js (Atlas #42-3): late Spot A border result NEVER attaches near-border warning to swapped Spot B or dismissed card, while valid current Spot A alert IS preserved", async () => {
  // Negative 1: delay geometry on Spot A (49.0, -122.9 near 49th parallel), swap to Spot B (47.0, -122.5) reusing #card
  {
    const geoDef = deferred();
    const h = createBorderHarness((u) => {
      if (u.includes("border.geojson")) return geoDef.promise;
      if (u.includes("border.json")) return okResp(BORDER_RULES);
      throw new Error("Unexpected URL: " + u);
    });

    const card = h.elements.card;
    card.hidden = false;
    card.classList.add("open");
    h.bodyEl.classList.add("card-open");
    card._body = h.mkEl("div");
    card.setAttribute("data-rb-place-id", "spot-A");
    card.setAttribute("data-rb-token", "tok-A");
    h.ctx.dispatchEvent({ type: "salish:card", detail: { lat: 49.0, lon: -122.9, el: card } });
    await flush();

    // Swap to Spot B far from border (reusing same #card element)
    card._body = h.mkEl("div");
    card.setAttribute("data-rb-place-id", "spot-B");
    card.setAttribute("data-rb-token", "tok-B");
    h.ctx.dispatchEvent({ type: "salish:card", detail: { lat: 47.0, lon: -122.5, el: card } });
    await flush();

    // Delayed Spot A geometry finally resolves
    geoDef.resolve({ ok: true, status: 200, json: () => Promise.resolve(BORDER_GEO) });
    await flush();

    assert.equal(card.querySelector(".bd-near"), null, "late Spot A result MUST NOT attach near-border warning to Spot B");
  }

  // Negative 2: delay geometry on Spot A (49.0, -122.9), dismiss card (260ms close delay) before geometry resolves
  {
    const geoDef = deferred();
    const h = createBorderHarness((u) => {
      if (u.includes("border.geojson")) return geoDef.promise;
      if (u.includes("border.json")) return okResp(BORDER_RULES);
      throw new Error("Unexpected URL: " + u);
    });

    const card = h.elements.card;
    card.hidden = false;
    card.classList.add("open");
    h.bodyEl.classList.add("card-open");
    card._body = h.mkEl("div");
    h.ctx.dispatchEvent({ type: "salish:card", detail: { lat: 49.0, lon: -122.9, el: card } });
    await flush();

    // Dismiss card during 260ms close delay
    h.simulateInternalCloseDelay();
    geoDef.resolve({ ok: true, status: 200, json: () => Promise.resolve(BORDER_GEO) });
    await flush();

    assert.equal(card.querySelector(".bd-near"), null, "late Spot A result MUST NOT attach to dismissed card");
  }

  // Negative 3: Spot A stays open but SalishOpenCard replaces card content without salish:card
  {
    const geoDef = deferred();
    const h = createBorderHarness((u) => {
      if (u.includes("border.geojson")) return geoDef.promise;
      if (u.includes("border.json")) return okResp(BORDER_RULES);
      throw new Error("Unexpected URL: " + u);
    });

    const card = h.elements.card;
    card.hidden = false;
    card.classList.add("open");
    h.bodyEl.classList.add("card-open");
    card._body = h.mkEl("div");
    h.ctx.dispatchEvent({ type: "salish:card", detail: { lat: 49.0, lon: -122.9, el: card } });
    await flush();

    h.ctx.SalishOpenCard('<div class="other-card"><div class="body">Other</div></div>');
    card._body = h.mkEl("div");
    geoDef.resolve({ ok: true, status: 200, json: () => Promise.resolve(BORDER_GEO) });
    await flush();

    assert.equal(card.querySelector(".bd-near"), null, "late Spot A result MUST NOT attach after another SalishOpenCard");
  }

  // Positive control: staying on Spot A (49.0, -122.9) preserves valid near-border warning (delayed load AND post-failure online recovery)
  {
    const geoDef = deferred();
    const h = createBorderHarness((u) => {
      if (u.includes("border.geojson")) return geoDef.promise;
      if (u.includes("border.json")) return okResp(BORDER_RULES);
      throw new Error("Unexpected URL: " + u);
    });

    const card = h.elements.card;
    card.hidden = false;
    card.classList.add("open");
    h.bodyEl.classList.add("card-open");
    card._body = h.mkEl("div");
    h.ctx.dispatchEvent({ type: "salish:card", detail: { lat: 49.0, lon: -122.9, el: card } });
    await flush();

    geoDef.resolve({ ok: true, status: 200, json: () => Promise.resolve(BORDER_GEO) });
    await flush();

    assert.ok(card.querySelector(".bd-near"), "valid current Spot A MUST receive near-border warning");
    assert.equal(card._body.children.filter((c) => c.className === "bd-near").length, 1);
  }
});

test("tap.js (Atlas #42-4): cached/stale places response revalidates ONLY cached/stale resource on online + ready() with coalescing and zero request storms", async () => {
  const stalePlaces = {
    type: "FeatureCollection",
    features: [{
      type: "Feature",
      properties: { name: "Old Cached Dock", kind: "pier", marine_area: "10" },
      geometry: { type: "Point", coordinates: [-122.4, 47.6] }
    }]
  };

  // Test all 4 cached/stale signals: x-st-from-cache header, X-Salish-Cached header, body __fromCache, body stale: true
  const cases = [
    { name: "x-st-from-cache header (raw fetch)", withFetchOnce: false, headers: { "x-st-from-cache": "1" }, extraBody: {} },
    { name: "X-Salish-Cached header (real fetchOnce)", withFetchOnce: true, headers: { "X-Salish-Cached": "1" }, extraBody: {} },
    { name: "body __fromCache: true (real fetchOnce)", withFetchOnce: true, headers: {}, extraBody: { __fromCache: true } },
    { name: "body stale: true (raw fetch)", withFetchOnce: false, headers: {}, extraBody: { stale: true } }
  ];

  for (const tc of cases) {
    const counts = { units: 0, ma: 0, places: 0, hotspots: 0, rigs: 0 };
    let serveCached = true;
    let revalidateDef = null;

    const h = createTapHarness((u) => {
      if (u.includes("units.json")) { counts.units++; return okResp(UNITS_DOC); }
      if (u.includes("marine_areas.geojson")) { counts.ma++; return okResp(MA_DOC); }
      if (u.includes("places.geojson")) {
        counts.places++;
        if (serveCached) return okResp({ ...stalePlaces, ...tc.extraBody }, tc.headers);
        revalidateDef = deferred();
        return revalidateDef.promise;
      }
      if (u.includes("hotspots.json")) { counts.hotspots++; return okResp(HOTSPOTS_DOC); }
      if (u.includes("rigs.json")) { counts.rigs++; return okResp(RIGS_DOC); }
      throw new Error("Unexpected URL: " + u);
    }, { withFetchOnce: tc.withFetchOnce });

    await h.api.ready();
    assert.deepEqual(counts, { units: 1, ma: 1, places: 1, hotspots: 1, rigs: 1 }, tc.name);
    assert.equal(h.api.resolvePlace("Old Cached Dock").kind, "point", `${tc.name}: cached fallback works while cached`);
    assert.equal(h.api.resolvePlace("West Point"), null, `${tc.name}: stale cache missing West Point`);
    assert.equal(h.api._store.ready, false, `${tc.name}: store.ready stays false while places is cached/stale`);

    // While offline, ready() does NOT storm offline fetches
    h.goOffline();
    await h.api.ready();
    assert.equal(counts.places, 1, `${tc.name}: offline ready() does not storm fetches`);

    // Reconnect (online + salish:online) AND fire rapid ready() x4 concurrently -> coalesces to ONE revalidation of ONLY places!
    serveCached = false;
    const readyEventsBefore = h.tapReadyCount();
    h.ctx.navigator.onLine = true;
    h.ctx.dispatchEvent({ type: "online" });
    h.ctx.dispatchEvent({ type: "salish:online" });
    const readyCalls = [h.api.ready(), h.api.ready(), h.api.ready(), h.api.ready()];
    await flush();

    assert.deepEqual(counts, { units: 1, ma: 1, places: 2, hotspots: 1, rigs: 1 }, `${tc.name}: ONLY cached/stale places revalidated once (0 fresh refetches, 0 duplicate requests)`);

    // Resolve fresh live places.geojson
    revalidateDef.resolve({
      ok: true,
      status: 200,
      redirected: false,
      headers: { get: () => null },
      json: () => Promise.resolve(JSON.parse(JSON.stringify(PLACES_DOC)))
    });
    await Promise.all(readyCalls);

    assert.equal(h.api.resolvePlace("West Point").kind, "point", `${tc.name}: West Point resolves after live revalidation`);
    assert.match(h.api.placeTagHTML("West Point"), /<button type="button" class="tap-tag"/, `${tc.name}: clickable tag recovered`);
    assert.equal(h.api._store.ready, true, `${tc.name}: store.ready becomes true once fresh live`);
    assert.equal(h.tapReadyCount(), readyEventsBefore + 1, `${tc.name}: salish:tap-ready emitted once on revalidation`);

    // Subsequent online + ready() causes ZERO refetches (zero request storms!)
    await h.reconnect({ dualEvent: true });
    await h.api.ready();
    assert.deepEqual(counts, { units: 1, ma: 1, places: 2, hotspots: 1, rigs: 1 }, `${tc.name}: zero request storms after fresh live revalidation`);
  }
});

// ============================================================================
// 6. B-FOLLOW Regressions: Real Recon .rb-body & legacy .body near-border badge
// ============================================================================
const RECON_SRC = fs.readFileSync(path.join(ROOT, "site", "recon.js"), "utf8");
const MIDDLE_BANK = HOTSPOTS_DOC.spots
  .find((s) => s.spot_id === "hein-bank")
  .sub_holes.find((h) => h.spot_id === "middle-bank");
const BROWNS_POINT = { id: "pier:browns-point", name: "Browns Point Lighthouse Park", lat: 47.3054, lon: -122.4426 };

class ReconMiniEl {
  constructor(tag) {
    this.tagName = tag.toUpperCase();
    this.attrs = {};
    this.children = [];
    this.parentNode = null;
    this.style = {};
    this.hidden = false;
    this.isConnected = true;
    this.scrollTop = 0;
    this._ev = {};
    this._text = "";
    this._rawInner = "";
    this._classes = new Set();
    const self = this;
    this.classList = {
      add(...xs) { xs.forEach((x) => self._classes.add(x)); self.attrs.class = [...self._classes].join(" "); },
      remove(...xs) { xs.forEach((x) => self._classes.delete(x)); self.attrs.class = [...self._classes].join(" "); },
      toggle(x, f) { const on = f === undefined ? !self._classes.has(x) : !!f; if (on) this.add(x); else this.remove(x); },
      contains(x) { return self._classes.has(x); }
    };
  }
  get className() { return this.attrs.class || ""; }
  set className(v) {
    this._classes = new Set(String(v || "").split(/\s+/).filter(Boolean));
    this.attrs.class = [...this._classes].join(" ");
  }
  get id() { return this.attrs.id || ""; }
  set id(v) { this.attrs.id = String(v || ""); }
  get innerHTML() { return this._rawInner; }
  set innerHTML(html) {
    this._rawInner = String(html || "");
    this.children = [];
    parseReconHTML(this._rawInner, this);
  }
  get textContent() { return this._text + this.children.map((c) => c.textContent).join(""); }
  set textContent(v) { this._text = String(v || ""); this.children = []; }
  setAttribute(k, v) {
    this.attrs[k] = String(v);
    if (k === "class") this.className = v;
    if (k === "hidden") this.hidden = true;
  }
  getAttribute(k) { return Object.prototype.hasOwnProperty.call(this.attrs, k) ? this.attrs[k] : null; }
  hasAttribute(k) { return Object.prototype.hasOwnProperty.call(this.attrs, k); }
  appendChild(c) {
    if (c.parentNode) {
      const i = c.parentNode.children.indexOf(c);
      if (i >= 0) c.parentNode.children.splice(i, 1);
    }
    c.parentNode = this;
    this.children.push(c);
    return c;
  }
  insertBefore(c, ref) {
    if (!ref) return this.appendChild(c);
    const i = this.children.indexOf(ref);
    if (i < 0) return this.appendChild(c);
    c.parentNode = this;
    this.children.splice(i, 0, c);
    return c;
  }
  contains(node) {
    let cur = node;
    while (cur) { if (cur === this) return true; cur = cur.parentNode; }
    return false;
  }
  addEventListener(t, fn) { (this._ev[t] = this._ev[t] || []).push(fn); }
  click() { (this._ev.click || []).forEach((fn) => fn({ target: this, preventDefault() {}, stopPropagation() {} })); }
  matches(sel) {
    const s = sel.trim();
    if (s.startsWith(".")) return this._classes.has(s.slice(1));
    if (s.startsWith("#")) return this.id === s.slice(1);
    const am = /^\[([^=\]]+)(?:="([^"]*)")?\]$/.exec(s);
    if (am) return am[2] === undefined ? this.hasAttribute(am[1]) : this.getAttribute(am[1]) === am[2];
    return this.tagName === s.toUpperCase();
  }
  querySelectorAll(sel) {
    const parts = sel.split(",").map((p) => p.trim()).filter(Boolean);
    const out = [];
    const visit = (node, directOnly, matchSel) => {
      for (const ch of node.children) {
        if (ch.matches(matchSel) && !out.includes(ch)) out.push(ch);
        if (!directOnly) visit(ch, false, matchSel);
      }
    };
    for (const part of parts) {
      if (part.startsWith(":scope >")) visit(this, true, part.slice(8).trim());
      else visit(this, false, part);
    }
    return out;
  }
  querySelector(sel) { return this.querySelectorAll(sel)[0] || null; }
}

const RECON_VOID_TAGS = new Set(["area", "base", "br", "col", "embed", "hr", "img", "input", "link", "meta", "path", "circle", "source"]);
function parseReconHTML(html, root) {
  const stack = [root];
  const re = /<\/?([a-zA-Z0-9-]+)([^>]*)>|([^<]+)/g;
  let m;
  while ((m = re.exec(html))) {
    const parent = stack[stack.length - 1];
    if (m[3]) { parent._text += m[3]; continue; }
    const raw = m[0];
    const tag = m[1].toLowerCase();
    if (raw.startsWith("</")) {
      for (let i = stack.length - 1; i > 0; i--) {
        if (stack[i].tagName === tag.toUpperCase()) { stack.length = i; break; }
      }
      continue;
    }
    const el = new ReconMiniEl(tag);
    const attrStr = m[2] || "";
    const are = /([a-zA-Z0-9:-]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>/]+)))?/g;
    let am;
    while ((am = are.exec(attrStr))) {
      const k = am[1];
      if (!k || k === "/") continue;
      el.setAttribute(k, am[2] ?? am[3] ?? am[4] ?? "");
    }
    parent.appendChild(el);
    if (!RECON_VOID_TAGS.has(tag) && !raw.endsWith("/>")) stack.push(el);
  }
}

function isVisiblyAttached(node) {
  let cur = node;
  while (cur) {
    if (cur.hidden === true || cur.getAttribute("hidden") !== null || cur.style.display === "none") return false;
    cur = cur.parentNode;
  }
  return true;
}

function createReconBorderHarness(fetchImpl) {
  const winListeners = {};
  const docListeners = {};
  const head = new ReconMiniEl("head");
  const body = new ReconMiniEl("body");
  const layers = new ReconMiniEl("div"); layers.id = "layers";
  const card = new ReconMiniEl("div"); card.id = "card"; card.hidden = true;
  const scroll = new ReconMiniEl("div"); scroll.className = "card-scroll";
  card.appendChild(scroll);
  body.appendChild(layers);
  body.appendChild(card);

  const byId = (node, id) => {
    if (node.id === id) return node;
    for (const ch of node.children) { const r = byId(ch, id); if (r) return r; }
    return null;
  };

  let lastCardHtml = "";
  const ctx = {
    console, Date, Math, Object, Array, String, Number, RegExp, Promise, Set, JSON, Error, URL,
    setTimeout, clearTimeout,
    Event: class { constructor(t) { this.type = t; } },
    CustomEvent: class { constructor(t, o) { this.type = t; this.detail = o && o.detail; } },
    navigator: { onLine: true },
    localStorage: { getItem: () => null, setItem() {} },
    document: {
      head,
      body,
      createElement: (tag) => new ReconMiniEl(tag),
      getElementById: (id) => byId(body, id) || byId(head, id),
      addEventListener(t, fn) { (docListeners[t] = docListeners[t] || []).push(fn); }
    },
    addEventListener(t, fn) { (winListeners[t] = winListeners[t] || []).push(fn); },
    dispatchEvent(ev) { (winListeners[ev.type] || []).forEach((fn) => fn(ev)); },
    fetch: fetchImpl || ((u) => {
      if (u.includes("border.geojson")) return okResp(BORDER_GEO);
      if (u.includes("border.json")) return okResp(BORDER_RULES);
      return failResp(404);
    }),
    SalishMap: { getSource: () => null, addSource() {}, getLayer: () => null, addLayer() {}, setLayoutProperty() {}, on() {}, getCanvas: () => ({ style: {} }) },
    SalishReady: true,
    SalishOpenCard(html, lngLat) {
      lastCardHtml = html;
      scroll.innerHTML = html;
      card.hidden = false;
      card.classList.add("open");
      body.classList.add("card-open");
      if (lngLat) {
        ctx.dispatchEvent({ type: "salish:card", detail: { lat: lngLat[1], lon: lngLat[0], el: card } });
      }
    },
    SalishCloseCard() {
      card.classList.remove("open");
      body.classList.remove("card-open");
    },
    window: null
  };
  ctx.window = ctx;
  vm.createContext(ctx);
  vm.runInContext(RECON_SRC, ctx, { filename: "site/recon.js" });
  vm.runInContext(BORDER_SRC, ctx, { filename: "site/border.js" });

  return { ctx, card, scroll, getLastCardHtml: () => lastCardHtml };
}

test("border.js (B-FOLLOW): real Middle Bank (~0.136 nm) Recon .rb-body and legacy .body both get ONE visible clickable .bd-near badge; repaint/reopen has zero duplicates", async () => {
  const h = createReconBorderHarness();
  await h.ctx.SalishBorder.ready();
  const dist = h.ctx.SalishBorder.distanceNm(MIDDLE_BANK.lat, MIDDLE_BANK.lon);
  assert.ok(dist > 0.1 && dist < 0.2, `Middle Bank distance expected ~0.136 nm, got ${dist}`);

  const mbSpec = {
    kind: "hole",
    id: "hole:middle-bank",
    name: MIDDLE_BANK.name,
    lat: MIDDLE_BANK.lat,
    lon: MIDDLE_BANK.lon,
    marineArea: "7",
    answer: "Salmon & halibut edge"
  };

  // 1. Real SalishRecon.open() (.rb-body, no .body) -> ONE visible clickable .bd-near inside .rb-body
  h.ctx.SalishRecon.open(mbSpec, [MIDDLE_BANK.lon, MIDDLE_BANK.lat]);
  await flush();
  assert.equal(h.card.querySelector(".body"), null, "Recon card renders .rb-body, not .body");
  let badges = h.card.querySelectorAll(".bd-near");
  assert.equal(badges.length, 1, "Middle Bank Recon card gets exactly 1 .bd-near badge");
  assert.equal(isVisiblyAttached(badges[0]), true, "badge is visible (not inside hidden container)");
  assert.equal(badges[0].parentNode, h.card.querySelector(".rb-body"), "badge attached directly in .rb-body");

  // 2. Reopen Middle Bank via SalishRecon.open() (wire() bumps data-rb-token 1 -> 2 after salish:card) -> still 1 visible badge
  h.ctx.SalishRecon.open(mbSpec, [MIDDLE_BANK.lon, MIDDLE_BANK.lat]);
  await flush();
  badges = h.card.querySelectorAll(".bd-near");
  assert.equal(badges.length, 1, "reopened Middle Bank Recon card gets exactly 1 .bd-near badge");
  assert.equal(isVisiblyAttached(badges[0]), true);

  // 3. In-place repaint salish:card on same mounted Recon DOM -> zero duplicate .bd-near
  h.ctx.dispatchEvent({ type: "salish:card", detail: { lat: MIDDLE_BANK.lat, lon: MIDDLE_BANK.lon, el: h.card } });
  await flush();
  assert.equal(h.card.querySelectorAll(".bd-near").length, 1, "in-place repaint never duplicates .bd-near");

  // 4. Clicking the Recon .bd-near badge opens the US-Canada crossing checklist
  badges[0].click();
  await flush();
  assert.match(h.getLastCardHtml(), /Crossing into Canadian waters/, "clicking .bd-near opens crossing checklist");
  assert.match(h.getLastCardHtml(), /When you must report to Canada \(CBSA\)/);

  // 5. Legacy exact-coordinates card (.body) also gets ONE visible clickable .bd-near before .src
  h.ctx.SalishOpenCard(
    '<div class="title"><h3>Middle Bank</h3></div><div class="body"><p>Legacy spot</p><p class="src">Source</p></div>',
    [MIDDLE_BANK.lon, MIDDLE_BANK.lat]
  );
  await flush();
  badges = h.card.querySelectorAll(".bd-near");
  assert.equal(badges.length, 1, "legacy .body card gets exactly 1 .bd-near badge");
  assert.equal(isVisiblyAttached(badges[0]), true);
  const legacyBody = h.card.querySelector(".body");
  assert.equal(legacyBody.children[legacyBody.children.length - 2], badges[0], "legacy badge placed before .src");
});

test("border.js (B-FOLLOW): delayed Middle Bank Recon card switched to far Browns Point gets ZERO stale .bd-near; hidden .body skipped for visible .rb-body", async () => {
  // 1. Delayed geometry on Middle Bank (Spot A), switch to far Browns Point (Spot B) reusing #card
  const geoDef = deferred();
  const h = createReconBorderHarness((u) => {
    if (u.includes("border.geojson")) return geoDef.promise;
    if (u.includes("border.json")) return okResp(BORDER_RULES);
    return failResp(404);
  });

  h.ctx.SalishRecon.open({
    kind: "hole",
    id: "hole:middle-bank",
    name: MIDDLE_BANK.name,
    lat: MIDDLE_BANK.lat,
    lon: MIDDLE_BANK.lon,
    marineArea: "7",
    answer: "Near border"
  }, [MIDDLE_BANK.lon, MIDDLE_BANK.lat]);
  await flush();

  // Switch to far Browns Point (~66 nm south of border) reusing #card
  h.ctx.SalishRecon.open({
    kind: "pier",
    id: BROWNS_POINT.id,
    name: BROWNS_POINT.name,
    lat: BROWNS_POINT.lat,
    lon: BROWNS_POINT.lon,
    marineArea: "11",
    answer: "Far from border"
  }, [BROWNS_POINT.lon, BROWNS_POINT.lat]);
  await flush();

  // Now release delayed Middle Bank geometry
  geoDef.resolve({ ok: true, status: 200, json: () => Promise.resolve(BORDER_GEO) });
  await flush();

  assert.equal(h.card.querySelectorAll(".bd-near").length, 0, "stale Middle Bank callback MUST NOT attach .bd-near to Browns Point");

  // 2. Hidden .body alongside visible .rb-body: attaches ONLY ONE visible badge in .rb-body (zero hidden/duplicate targets)
  h.ctx.SalishOpenCard(
    '<div class="body" hidden><p>Hidden legacy</p></div><div class="rb-card" data-recon-brief="hole" data-rb-place-id="hole:middle-bank"><div class="rb-body"><p>Visible Recon</p><p class="rb-safe">Safe</p></div></div>',
    [MIDDLE_BANK.lon, MIDDLE_BANK.lat]
  );
  await flush();
  const allBadges = h.card.querySelectorAll(".bd-near");
  assert.equal(allBadges.length, 1, "attaches exactly ONE .bd-near target (no hidden or duplicate targets)");
  assert.equal(isVisiblyAttached(allBadges[0]), true, "attached badge is visible");
  assert.equal(allBadges[0].parentNode, h.card.querySelector(".rb-body"), "skipped hidden .body and bound visible .rb-body");

  // 3. All-hidden body -> zero hidden .bd-near attached
  h.ctx.SalishOpenCard(
    '<div class="rb-body" hidden><p>All hidden</p></div>',
    [MIDDLE_BANK.lon, MIDDLE_BANK.lat]
  );
  await flush();
  assert.equal(h.card.querySelectorAll(".bd-near").length, 0, "never attaches a hidden .bd-near target");
});
