// P0-TRUST-02 (AO-035): the shellfish sheet's badge and map state fail closed.
// Runs site/overlays.js in a sandbox (no network, no browser) and taps a zone
// that DOH lists as having no biotoxin closure. Only fresh data (< 24 h, online,
// known age) may say "No biotoxin closure listed"; stale, offline and unknown-age
// data must read "Status unknown · Check WA DOH today" with the DOH link.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";

const ROOT = path.resolve(import.meta.dirname, "..");
const SRC = fs.readFileSync(path.join(ROOT, "site/overlays.js"), "utf8");
const HOUR = 3600000;
const UNKNOWN = "Status unknown · Check WA DOH today";
const OPEN = "No biotoxin closure listed";
const DOH = "https://fortress.wa.gov/doh/biotoxin/biotoxin.html";

function emitter() {
  const h = {};
  return {
    addEventListener(t, f) { (h[t] = h[t] || []).push(f); },
    dispatch(t) { (h[t] || []).forEach((f) => f({ type: t })); },
  };
}

function boot({ readAgoH, offline = false, zonesAgoH = readAgoH, zonesStatus = "ok", closed = false, species = "Butter clams", flags = {} }) {
  const now = Date.parse("2026-12-26T18:00:00Z");
  const meta = { status: "ok", source_url: DOH, layer_last_edit_utc: "2026-12-20T00:00:00Z" };
  if (readAgoH != null) meta.generated_utc = new Date(now - readAgoH * HOUR).toISOString();
  const zones = {
    type: "FeatureCollection", status: zonesStatus,
    ...(zonesAgoH != null ? { generated_utc: new Date(now - zonesAgoH * HOUR).toISOString() } : {}),
    ...flags,
    features: [{ type: "Feature", properties: { zone_id: "Z1", name: "Test Beach", biotoxin_closure: closed,
      closed_species: closed ? species : null }, geometry: null }],
  };
  const files = { "./data/shellfish_zones.geojson": zones, "./data/shellfish.json": meta };

  const win = emitter(), doc = emitter();
  const sources = {}, layers = {}, setDataStates = [];
  let clickHandler = null;
  // Minimal #card: app.js mounts the sheet HTML inside .card-scroll.
  const scroll = { innerHTML: "", scrollTop: 0, querySelectorAll: () => [] };
  const cardEl = {
    hidden: true, scrollTop: 0, querySelectorAll: () => [],
    querySelector(sel) {
      if (sel === ".card-scroll") return scroll;
      const m = sel === "[data-sh-zone]" && scroll.innerHTML.match(/data-sh-zone="(\d+)"/);
      return m ? { getAttribute: () => m[1] } : null;
    },
  };
  const el = () => ({ style: {}, appendChild() {}, querySelector: () => null, querySelectorAll: () => [], addEventListener() {} });
  const map = {
    on(t, a) { if (t === "click" && typeof a === "function") clickHandler = a; },
    getSource: (id) => sources[id],
    addSource(id, s) { sources[id] = { setData(d) { setDataStates.push(d.features.map((f) => f.properties._state)); }, data: s.data }; },
    addLayer(l) { layers[l.id] = { vis: l.layout && l.layout.visibility }; },
    getLayer: (id) => layers[id],
    setLayoutProperty(id, k, v) { layers[id].vis = v; },
    getLayoutProperty: (id) => layers[id].vis,
    setPaintProperty() {},
    getCanvas: () => ({ style: {} }),
    queryRenderedFeatures: (pt, o) => (o.layers.includes("sh-hit") ? [{ layer: { id: "sh-hit" }, properties: { _i: 0 } }] : []),
  };
  const navigator = { onLine: !offline };
  const RealDate = Date;
  class FakeDate extends RealDate {
    constructor(...a) { super(...(a.length ? a : [FakeDate.now()])); }
    static now() { return now + FakeDate.shift; }
  }
  FakeDate.shift = 0;
  const timers = [];
  const ctx = {
    navigator,
    Date: FakeDate,
    Promise,
    console,
    document: {
      head: el(), documentElement: { dataset: {} }, visibilityState: "visible",
      createElement: el,
      getElementById: (id) => (id === "card" ? cardEl : null),
      addEventListener: doc.addEventListener,
    },
    addEventListener: win.addEventListener,
    setTimeout: (fn, ms) => { timers.push({ fn, at: FakeDate.now() + ms }); return timers.length; },
    clearTimeout: (id) => { if (timers[id - 1]) timers[id - 1].fn = null; },
    fetchOnce: (u) => (files[u] ? Promise.resolve(JSON.parse(JSON.stringify(files[u]))) : Promise.reject(new Error("404"))),
    SalishReady: true,
    SalishMap: map,
    SalishFetch: { afterFirstPaint() {} },
    SalishOpenCard: (html) => { scroll.innerHTML = html; cardEl.hidden = false; },
  };
  ctx.window = ctx;
  vm.createContext(ctx);
  vm.runInContext(SRC, ctx, { filename: "overlays.js" });
  return {
    ctx, navigator, setDataStates, zones, meta,
    async on() { ctx.SalishOverlays.setShellfish(true); for (let i = 0; i < 5; i++) await new Promise((r) => setImmediate(r)); },
    tap() { scroll.innerHTML = ""; clickHandler({ point: { x: 1, y: 1 } }); return scroll.innerHTML; },
    openSheetHTML: () => (cardEl.hidden ? "" : scroll.innerHTML),
    goOffline() { navigator.onLine = false; win.dispatch("offline"); },
    waitVisible(h) {
      FakeDate.shift += h * HOUR;
      for (const t of timers.splice(0)) if (t.fn && t.at <= FakeDate.now()) t.fn(); else timers.push(t);
    },
    resumeAfter(h) { FakeDate.shift += h * HOUR; ctx.document.visibilityState = "visible"; doc.dispatch("visibilitychange"); },
  };
}

function badge(html) {
  const m = html.match(/<span class="ov-stat (\w+)"><i><\/i>([^<]*)<\/span>/);
  assert.ok(m, "sheet has a status badge");
  return { cls: m[1], text: m[2] };
}
function assertUnknown(html) {
  const b = badge(html);
  assert.equal(b.cls, "unknown");
  assert.equal(b.text, UNKNOWN);
  assert.ok(!html.includes(OPEN), "never says 'No biotoxin closure listed'");
  assert.ok(html.includes('href="' + DOH + '"'), "keeps the WA DOH link");
}

test("fresh (2 h) online data may say no biotoxin closure listed", async () => {
  const t = boot({ readAgoH: 2 });
  await t.on();
  const b = badge(t.tap());
  assert.equal(b.cls, "open");
  assert.equal(b.text, OPEN);
  assert.match(t.tap(), /Status on a future trip day is unknown/);
});

test("data read more than 24 h ago (30 h) fails closed", async () => {
  const t = boot({ readAgoH: 30 });
  await t.on();
  assertUnknown(t.tap());
});

test("going offline after a fresh load fails closed on tap and repaints the map", async () => {
  const t = boot({ readAgoH: 2 });
  await t.on();
  assert.equal(badge(t.tap()).cls, "open");
  t.goOffline();
  assert.deepEqual(t.setDataStates.at(-1), ["unknown"], "map zones go unknown when offline");
  assertUnknown(t.tap());
});

test("offline at load fails closed", async () => {
  const t = boot({ readAgoH: 1, offline: true });
  await t.on();
  assertUnknown(t.tap());
});

test("unknown data age fails closed", async () => {
  const t = boot({ readAgoH: null });
  await t.on();
  assertUnknown(t.tap());
});

test("resuming after the data passed 24 h recomputes map state", async () => {
  const t = boot({ readAgoH: 23 });
  await t.on();
  assert.equal(badge(t.tap()).cls, "open");
  t.resumeAfter(2);
  assert.deepEqual(t.setDataStates.at(-1), ["unknown"], "map zones go unknown on resume");
  assertUnknown(t.tap());
});

test("an already-open sheet flips to unknown when the app goes offline", async () => {
  const t = boot({ readAgoH: 2 });
  await t.on();
  assert.equal(badge(t.tap()).text, OPEN);
  t.goOffline(); // no new tap: the sheet on screen must be rebuilt
  assertUnknown(t.openSheetHTML());
});

test("an already-open sheet flips to unknown on resume past 24 h", async () => {
  const t = boot({ readAgoH: 23 });
  await t.on();
  assert.equal(badge(t.tap()).text, OPEN);
  t.resumeAfter(2);
  assertUnknown(t.openSheetHTML());
});

test("drawn polygons older than the summary fail closed (files disagree)", async () => {
  const t = boot({ readAgoH: 2, zonesAgoH: 40 });
  await t.on();
  assertUnknown(t.tap());
});

test("polygon status unavailable with a good summary fails closed", async () => {
  const t = boot({ readAgoH: 2, zonesStatus: "unavailable" });
  await t.on();
  assertUnknown(t.tap());
});

test("a sheet left visible flips to unknown at the 24 h boundary with no tap or event", async () => {
  const t = boot({ readAgoH: 23.99 });
  await t.on();
  assert.equal(badge(t.tap()).text, OPEN);
  t.waitVisible(0.02);
  assertUnknown(t.openSheetHTML());
  assert.deepEqual(t.setDataStates.at(-1), ["unknown"], "map zones go unknown at expiry");
});

function assertHistory(html, stamp, species = "Butter clams") {
  assertUnknown(html);
  assert.match(html, /Previous biotoxin closure/);
  assert.ok(html.includes(stamp), "the history carries its own dated Pacific read time");
  assert.ok(html.includes(species), "retains the affected species");
  assert.match(html, /Do not harvest until/);
}

test("a closed zone keeps its dated warning offline and after a failed refresh, never a current badge", async () => {
  const t = boot({ readAgoH: 2, closed: true });
  await t.on();
  const fresh = t.tap();
  assert.equal(badge(fresh).cls, "closed");
  assert.doesNotMatch(fresh, /Previous biotoxin closure/);
  t.goOffline();
  assert.deepEqual(t.setDataStates.at(-1), ["unknown"]);
  const stamp = "Dec 26, 2026, 8:00 AM PT";
  assertHistory(t.openSheetHTML(), stamp);
  assertHistory(t.tap(), stamp);
  t.navigator.onLine = true;
  t.ctx.fetchOnce = () => Promise.reject(new Error("offline"));
  await t.ctx.SalishOverlays.reloadShell();
  assertHistory(t.openSheetHTML(), stamp);
  assert.deepEqual(t.setDataStates.at(-1), ["unknown"]);
});

test("expiry keeps the original warning date, including the year, and escapes DOH text", async () => {
  const t = boot({ readAgoH: 23, closed: true, species: "Clams & <b>mussels</b>" });
  await t.on();
  assert.equal(badge(t.tap()).cls, "closed");
  t.waitVisible(1);
  assertHistory(t.openSheetHTML(), "Dec 25, 2026, 11:00 AM PT", "Clams &amp; &lt;b&gt;mussels&lt;/b&gt;");
  assert.deepEqual(t.setDataStates.at(-1), ["unknown"]);
});

test("initial stale, offline or cache-marked zones can show history, never stale clearance", async () => {
  for (const opts of [{ readAgoH: 30 }, { offline: true }, { flags: { stale: true } }, { flags: { __fromCache: true } }]) {
    const t = boot({ readAgoH: 2, closed: true, ...opts });
    await t.on();
    assertHistory(t.tap(), opts.readAgoH ? "Dec 25, 2026, 4:00 AM PT" : "Dec 26, 2026, 8:00 AM PT");
    t.goOffline();
    assertHistory(t.openSheetHTML(), opts.readAgoH ? "Dec 25, 2026, 4:00 AM PT" : "Dec 26, 2026, 8:00 AM PT");
    assert.deepEqual(t.setDataStates.at(-1), ["unknown"]);
  }
  const priorClear = boot({ readAgoH: 27 });
  await priorClear.on();
  const html = priorClear.tap();
  assertUnknown(html);
  assert.doesNotMatch(html, /Previous biotoxin closure|None listed by DOH/);
});

test("a missing, future, mismatched or unavailable record cannot create a historical closure", async () => {
  for (const opts of [{ readAgoH: null }, { readAgoH: -2 }, { zonesAgoH: 26 }, { zonesStatus: "unavailable" }]) {
    const t = boot({ readAgoH: 2, closed: true, ...opts });
    await t.on();
    const html = t.tap();
    assertUnknown(html);
    assert.doesNotMatch(html, /Previous biotoxin closure|Butter clams/);
  }
});

test("an unverified clear cannot erase the warning, and a fresh matching read replaces it", async () => {
  const t = boot({ readAgoH: 2, closed: true });
  await t.on();
  t.tap();
  const stamp = "Dec 26, 2026, 8:00 AM PT";
  t.zones.features[0].properties.biotoxin_closure = false;
  t.zones.features[0].properties.closed_species = null;
  await t.ctx.SalishOverlays.reloadShell();
  assertHistory(t.openSheetHTML(), stamp);
  t.zones.generated_utc = "2026-12-26T17:00:00Z";
  await t.ctx.SalishOverlays.reloadShell();
  assertHistory(t.openSheetHTML(), stamp);
  t.meta.generated_utc = t.zones.generated_utc;
  await t.ctx.SalishOverlays.reloadShell();
  assert.equal(badge(t.openSheetHTML()).text, OPEN);
  assert.doesNotMatch(t.openSheetHTML(), /Previous biotoxin closure|Butter clams/);
  t.goOffline();
  assertUnknown(t.openSheetHTML());
  assert.doesNotMatch(t.openSheetHTML(), /Previous biotoxin closure|Butter clams/);
});
