import test from "node:test";
import assert from "node:assert/strict";
import vm from "node:vm";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(__dirname, "..");

const EMERGENCY_SRC = readFileSync(resolve(ROOT, "site/emergency.js"), "utf8");
const OVERLAYS_SRC = readFileSync(resolve(ROOT, "site/overlays.js"), "utf8");
const RECON_SRC = readFileSync(resolve(ROOT, "site/recon.js"), "utf8");

const UNAVAILABLE_COPY = "Emergency status unavailable \u2014 check WDFW Emergency Rules \u2197 now";
const START_MS = Date.parse("2026-12-28T18:00:00Z");
const HASH = "sha256:" + "a".repeat(64);
const MINUTE = 60 * 1000;
const HOUR = 60 * MINUTE;

function makeEmitter() {
  const map = Object.create(null);
  return {
    addEventListener(type, fn) {
      (map[type] = map[type] || []).push(fn);
    },
    dispatch(type, evt = { type }) {
      const list = map[type] || [];
      for (const fn of list) fn(evt);
    }
  };
}

function makeFeed(notices, nowMs, overrides = {}) {
  const iso = new Date(nowMs).toISOString().replace(/\.\d+Z$/, "Z");
  return {
    status: "ok",
    coverage: "advisory_only",
    feed_url: "https://wdfw.wa.gov/fishing/regulations/emergency-rules/rss",
    fetched_ok_at: iso,
    snapshot_hash: HASH,
    notices,
    ...overrides
  };
}

function makeNotice(overrides = {}) {
  return {
    guid: "ma10-emergency-1",
    title: "Marine Area 10 emergency salmon closure",
    link: "https://wdfw.wa.gov/fishing/regulations/emergency-rules/ma10-emergency-1",
    pub_date: "2026-12-28T18:00:00Z",
    hash: "sha256:" + "b".repeat(64),
    effective_start: "2026-12-01",
    effective_end: "2026-12-31",
    scope: {
      unit_ids: ["ma:10"],
      water_ids: [],
      reach_ids: [],
      sub_area_ids: [],
      marine_area_codes: ["10"],
      wsr_numbers: [],
      scope_level: "marine_area",
      unresolved: false
    },
    flags: { units: ["ma:10"], species: ["chinook"] },
    ...overrides
  };
}

// isFeedFresh() fails closed on empty notices arrays; a valid "clear for MA 10/9" feed carries an unrelated statewide notice.
function makeUnrelatedNotice() {
  return makeNotice({
    guid: "ma13-unrelated-1",
    title: "Marine Area 13 routine rule notice",
    link: "https://wdfw.wa.gov/fishing/regulations/emergency-rules/ma13-unrelated-1",
    scope: {
      unit_ids: ["ma:13"],
      water_ids: [],
      reach_ids: [],
      sub_area_ids: [],
      marine_area_codes: ["13"],
      wsr_numbers: [],
      scope_level: "marine_area",
      unresolved: false
    },
    flags: { units: ["ma:13"], species: ["coho"] }
  });
}

function makeFakeCard({ answerText = "Open for coho", connected = true } = {}) {
  const host = { innerHTML: "" };
  const classes = new Set();
  const ans = {
    textContent: answerText,
    classList: {
      toggle(name, force) {
        if (force) classes.add(name);
        else classes.delete(name);
      },
      contains(name) { return classes.has(name); }
    }
  };
  const rootEl = {
    isConnected: connected,
    querySelector(sel) {
      if (sel === "[data-rb-emergency-host]") return host;
      if (sel === "[data-rb-answer]") return ans;
      return null;
    }
  };
  return { rootEl, host, ans };
}

function createEmergencyHarness({ initialOnline = true, fetchImpl } = {}) {
  let nowMs = START_MS;
  const RealDate = Date;
  class FakeDate extends RealDate {
    constructor(...args) {
      super(...(args.length ? args : [nowMs]));
    }
    static now() { return nowMs; }
  }

  const winEvents = makeEmitter();
  const docEvents = makeEmitter();
  const navigator = { onLine: initialOnline };
  const doc = {
    visibilityState: "visible",
    get hidden() { return this.visibilityState === "hidden"; },
    addEventListener: docEvents.addEventListener
  };

  let nextTimerId = 1;
  const intervals = new Map();
  function fakeSetInterval(fn, ms) {
    const id = nextTimerId++;
    intervals.set(id, { fn, ms });
    return id;
  }
  function fakeClearInterval(id) {
    intervals.delete(id);
  }

  const windowObj = {
    document: doc,
    navigator,
    addEventListener: winEvents.addEventListener,
    setInterval: fakeSetInterval,
    clearInterval: fakeClearInterval
  };

  const ctx = {
    window: windowObj,
    globalThis: windowObj,
    document: doc,
    navigator,
    fetch: fetchImpl,
    URL,
    Intl,
    Date: FakeDate,
    Promise,
    console,
    setInterval: fakeSetInterval,
    clearInterval: fakeClearInterval
  };
  vm.runInNewContext(EMERGENCY_SRC, ctx, { filename: "site/emergency.js" });

  async function flush(n = 4) {
    for (let i = 0; i < n; i++) await new Promise((r) => setImmediate(r));
  }

  async function tick(minutes = 1) {
    for (let m = 0; m < minutes; m++) {
      nowMs += MINUTE;
      for (const entry of Array.from(intervals.values())) {
        entry.fn();
      }
      await flush();
    }
  }

  return {
    api: windowObj.SalishEmergency,
    window: windowObj,
    doc,
    navigator,
    intervals,
    now: () => nowMs,
    advanceMs(ms) { nowMs += ms; },
    flush,
    tick,
    goOffline() {
      navigator.onLine = false;
      winEvents.dispatch("offline");
    },
    async reconnect({ dualEvent = true } = {}) {
      navigator.onLine = true;
      winEvents.dispatch("online");
      if (dualEvent) winEvents.dispatch("salish:online");
      await flush();
    },
    async hideTab() {
      doc.visibilityState = "hidden";
      docEvents.dispatch("visibilitychange");
      await flush();
    },
    async showTab() {
      doc.visibilityState = "visible";
      docEvents.dispatch("visibilitychange");
      await flush();
    }
  };
}

function makeOkResponse(payload) {
  return {
    status: 200,
    ok: true,
    redirected: false,
    headers: new Map(),
    json: async () => JSON.parse(JSON.stringify(payload))
  };
}

function makeFailResponse(status = 500) {
  return {
    status,
    ok: false,
    redirected: false,
    headers: new Map(),
    json: async () => ({ error: "server error" })
  };
}

test("1. Atlas 60-tick (1-hour) control vs disconnect+reconnect: immediate update on reconnect and 5-min interval remains intact", async () => {
  // ---- Control: 60 ticks with no disconnect -> 5-minute refresh fires 12 times ----
  let controlEmergencyFetches = 0;
  const control = createEmergencyHarness({
    fetchImpl: async (url) => {
      if (url.endsWith("boot.json")) return makeOkResponse({ available_feeds: ["emergency_rules.json"] });
      if (url.endsWith("emergency_rules.json")) {
        controlEmergencyFetches++;
        return makeOkResponse(makeFeed([makeUnrelatedNotice()], control.now()));
      }
      throw new Error("Unexpected URL " + url);
    }
  });
  control.api.setFeed(makeFeed([makeUnrelatedNotice()], control.now()));
  const ctrlCard = makeFakeCard({ answerText: "Open for coho" });
  control.api.hydrateReconCard(ctrlCard.rootEl, { kind: "pier", id: "pier:seattle", marineArea: "10", answer: "Open for coho" });
  await control.flush();
  assert.equal(controlEmergencyFetches, 0, "warm cache skips initial fetch");
  await control.tick(60);
  assert.equal(controlEmergencyFetches, 12, "control fires 5-minute refresh 12 times in 60 ticks");

  // ---- Disconnect + Reconnect: restriction activates offline -> reconnect updates IMMEDIATELY + 5-min interval stays intact ----
  let reconFetches = 0;
  const fetchTicks = [];
  let currentTick = 0;
  let serverNotices = [makeUnrelatedNotice()];
  const recon = createEmergencyHarness({
    fetchImpl: async (url, init) => {
      assert.equal(init && init.cache, "no-store", "live fetch must use cache: no-store");
      if (url.endsWith("boot.json")) return makeOkResponse({ available_feeds: ["emergency_rules.json"] });
      if (url.endsWith("emergency_rules.json")) {
        reconFetches++;
        fetchTicks.push(currentTick);
        return makeOkResponse(makeFeed(serverNotices, recon.now()));
      }
      throw new Error("Unexpected URL " + url);
    }
  });

  recon.api.setFeed(makeFeed([makeUnrelatedNotice()], recon.now()));
  const card = makeFakeCard({ answerText: "Open for coho" });
  recon.api.hydrateReconCard(card.rootEl, { kind: "pier", id: "pier:seattle", marineArea: "10", answer: "Open for coho" });
  await recon.flush();
  assert.equal(card.host.innerHTML, "", "initially clear");
  assert.equal(card.ans.textContent, "Open for coho");

  // Tick 1: go offline, emergency restriction activates on WDFW feed
  currentTick = 1;
  await recon.tick(1);
  recon.goOffline();
  serverNotices = [makeNotice()];

  // Tick 2: reconnect with both native online + salish:online events
  currentTick = 2;
  await recon.tick(1);
  await recon.reconnect({ dualEvent: true });

  // Must fire ONE deduplicated fetch and update card IMMEDIATELY (not 1 hour later)
  assert.equal(reconFetches, 1, "dual online + salish:online deduplicates to ONE reconnect fetch");
  assert.match(card.host.innerHTML, /data-rb-emergency="active"/, "open card shows active emergency banner immediately on reconnect");
  assert.match(card.host.innerHTML, /Marine Area 10 emergency salmon closure/);
  assert.equal(card.ans.textContent, "Emergency rule active \u2014 check WDFW \u2197", "open claim is immediately suppressed");

  // Advance remaining 58 ticks (ticks 3..60) -> 5-min refresh MUST remain intact (ticks 7, 12, 17, ..., 57 = 11 more fetches)
  for (let t = 3; t <= 60; t++) {
    currentTick = t;
    await recon.tick(1);
  }
  assert.equal(reconFetches, 12, "5-minute refresh interval remains intact after reconnect (1 reconnect + 11 five-min ticks = 12)");
  assert.deepEqual(fetchTicks, [2, 7, 12, 17, 22, 27, 32, 37, 42, 47, 52, 57]);
});

test("2. Warm cache multi-card re-hydration and empty-cache offline start -> reconnect", async () => {
  // Multi-card warm cache: both open cards re-hydrated; only matching MA 10 gets notice
  let notices = [makeUnrelatedNotice()];
  let fetches = 0;
  const h = createEmergencyHarness({
    fetchImpl: async (url) => {
      if (url.endsWith("boot.json")) return makeOkResponse({ available_feeds: ["emergency_rules.json"] });
      if (url.endsWith("emergency_rules.json")) {
        fetches++;
        return makeOkResponse(makeFeed(notices, h.now()));
      }
      throw new Error("Unexpected URL " + url);
    }
  });
  h.api.setFeed(makeFeed([makeUnrelatedNotice()], h.now()));
  const cardMA10 = makeFakeCard({ answerText: "Open for chinook" });
  const cardMA9 = makeFakeCard({ answerText: "Open for coho" });
  h.api.hydrateReconCard(cardMA10.rootEl, { kind: "pier", id: "pier:seattle", marineArea: "10", answer: "Open for chinook" });
  h.api.hydrateReconCard(cardMA9.rootEl, { kind: "pier", id: "pier:edmonds", marineArea: "9", answer: "Open for coho" });
  await h.flush();

  h.goOffline();
  notices = [makeNotice()];
  await h.reconnect();

  assert.equal(fetches, 1);
  assert.match(cardMA10.host.innerHTML, /data-rb-emergency="active"/, "matching MA 10 card shows active notice");
  assert.equal(cardMA10.ans.textContent, "Emergency rule active \u2014 check WDFW \u2197");
  assert.equal(cardMA9.host.innerHTML, "", "non-matching MA 9 card stays clear");
  assert.equal(cardMA9.ans.textContent, "Open for coho");

  // Empty cache: opened while offline, then reconnects
  let emptyFetches = 0;
  const hEmpty = createEmergencyHarness({
    initialOnline: false,
    fetchImpl: async (url) => {
      if (url.endsWith("boot.json")) return makeOkResponse({ available_feeds: ["emergency_rules.json"] });
      if (url.endsWith("emergency_rules.json")) {
        emptyFetches++;
        return makeOkResponse(makeFeed([makeNotice()], hEmpty.now()));
      }
      throw new Error("Unexpected URL " + url);
    }
  });
  const emptyCard = makeFakeCard({ answerText: "Open for chinook" });
  hEmpty.api.hydrateReconCard(emptyCard.rootEl, { kind: "pier", id: "pier:seattle", marineArea: "10", answer: "Open for chinook" });
  await hEmpty.flush();
  assert.match(emptyCard.host.innerHTML, /data-rb-emergency="unverified"/, "offline empty cache fails closed as unverified");

  await hEmpty.reconnect();
  assert.equal(emptyFetches, 1, "reconnect fetches immediately when cache was empty");
  assert.match(emptyCard.host.innerHTML, /data-rb-emergency="active"/, "empty-cache card updates to active restriction on reconnect");
});

test("3. Failed reconnect refresh fails closed with un-dismissable warning and does NOT suppress next scheduled refresh", async () => {
  let failServer = true;
  let fetches = 0;
  const h = createEmergencyHarness({
    fetchImpl: async (url) => {
      if (url.endsWith("boot.json")) {
        return failServer ? makeFailResponse(500) : makeOkResponse({ available_feeds: ["emergency_rules.json"] });
      }
      if (url.endsWith("emergency_rules.json")) {
        fetches++;
        return failServer ? makeFailResponse(500) : makeOkResponse(makeFeed([makeNotice()], h.now()));
      }
      throw new Error("Unexpected URL " + url);
    }
  });

  // Start with warm clear cache showing open / no restriction
  h.api.setFeed(makeFeed([makeUnrelatedNotice()], h.now()));
  const openCard = makeFakeCard({ answerText: "Open for coho" });
  const clearCard = makeFakeCard({ answerText: "No restriction listed" });
  h.api.hydrateReconCard(openCard.rootEl, { kind: "pier", id: "pier:seattle", marineArea: "10", answer: "Open for coho" });
  h.api.hydrateReconCard(clearCard.rootEl, { kind: "launch", id: "launch:shilshole", marineArea: "10", answer: "No restriction listed" });
  await h.flush();
  assert.equal(openCard.ans.textContent, "Open for coho");
  assert.equal(clearCard.ans.textContent, "No restriction listed");

  // Go offline -> reconnect fails (HTTP 500)
  h.goOffline();
  await h.reconnect();

  // Fail closed: clear cached open/no-restriction state and show un-dismissable warning
  assert.equal(h.api.getFeed(), null, "cached clear feed is purged on failed reconnect");
  for (const c of [openCard, clearCard]) {
    assert.match(c.host.innerHTML, /data-rb-emergency="unavailable"/);
    assert.match(c.host.innerHTML, /role="alert"/);
    assert.ok(c.host.innerHTML.includes(UNAVAILABLE_COPY), "renders exact unavailable warning copy");
    assert.ok(!c.host.innerHTML.includes("<button"), "warning banner is un-dismissable");
    assert.equal(c.ans.textContent, UNAVAILABLE_COPY, "cached open/no-restriction answer is cleared");
  }

  // Server recovers -> next scheduled refresh MUST still fire (not suppressed!)
  failServer = false;
  await h.tick(5);
  assert.ok(fetches >= 1, "subsequent scheduled refresh still fires after failed reconnect");
  assert.match(openCard.host.innerHTML, /data-rb-emergency="active"/, "recovers immediately to active emergency notice");
  assert.equal(openCard.ans.textContent, "Emergency rule active \u2014 check WDFW \u2197");
});

test("4. Hidden tab returning (visibilitychange -> visible) bypasses TTL cache and forces ONE immediate re-fetch", async () => {
  let fetches = 0;
  let notices = [makeUnrelatedNotice()];
  const h = createEmergencyHarness({
    fetchImpl: async (url) => {
      if (url.endsWith("boot.json")) return makeOkResponse({ available_feeds: ["emergency_rules.json"] });
      if (url.endsWith("emergency_rules.json")) {
        fetches++;
        return makeOkResponse(makeFeed(notices, h.now()));
      }
      throw new Error("Unexpected URL " + url);
    }
  });

  h.api.setFeed(makeFeed([makeUnrelatedNotice()], h.now()));
  const card = makeFakeCard({ answerText: "Open for coho" });
  h.api.hydrateReconCard(card.rootEl, { kind: "pier", id: "pier:seattle", marineArea: "10", answer: "Open for coho" });
  await h.flush();

  // Tab hidden: advance 2 minutes (well under 5-min TTL) while restriction activates
  await h.hideTab();
  notices = [makeNotice()];
  await h.tick(2);
  assert.equal(fetches, 0, "no background fetch while tab is hidden");

  // Tab becomes visible -> bypasses TTL, fetches immediately, updates open card
  await h.showTab();
  assert.equal(fetches, 1, "visibilitychange to visible forces ONE immediate re-fetch");
  assert.match(card.host.innerHTML, /data-rb-emergency="active"/, "open card updates immediately on tab resume");
  assert.equal(card.ans.textContent, "Emergency rule active \u2014 check WDFW \u2197");
});

test("5. Notice removal clears obsolete notice and closed/changed cards are pruned cleanly", async () => {
  let notices = [makeNotice()];
  const h = createEmergencyHarness({
    fetchImpl: async (url) => {
      if (url.endsWith("boot.json")) return makeOkResponse({ available_feeds: ["emergency_rules.json"] });
      if (url.endsWith("emergency_rules.json")) return makeOkResponse(makeFeed(notices, h.now()));
      throw new Error("Unexpected URL " + url);
    }
  });

  h.api.setFeed(makeFeed(notices, h.now()));
  let card1Current = true;
  const card1 = makeFakeCard({ answerText: "Open for coho" });
  h.api.hydrateReconCard(card1.rootEl, { kind: "pier", id: "pier:seattle", marineArea: "10", answer: "Open for coho" }, () => card1Current);
  await h.flush();
  assert.match(card1.host.innerHTML, /data-rb-emergency="active"/);
  assert.equal(card1.ans.textContent, "Emergency rule active \u2014 check WDFW \u2197");

  // Notice removed from WDFW feed -> reconnect clears obsolete banner and restores base answer
  notices = [makeUnrelatedNotice()];
  await h.reconnect();
  assert.equal(card1.host.innerHTML, "", "obsolete notice banner is cleared when notice is removed");
  assert.equal(card1.ans.textContent, "Open for coho", "base answer is restored after notice removal");

  // Card 1 is superseded/closed and Card 2 opens -> reconnect updates only Card 2, never mutates closed Card 1
  const card1BannerBefore = card1.host.innerHTML;
  card1Current = false;
  card1.rootEl.isConnected = false;
  const card2 = makeFakeCard({ answerText: "Open for chinook" });
  h.api.hydrateReconCard(card2.rootEl, { kind: "pier", id: "pier:alki", marineArea: "10", answer: "Open for chinook" }, () => true);
  notices = [makeNotice()];
  await h.reconnect();

  assert.equal(card1.host.innerHTML, card1BannerBefore, "closed card is not mutated");
  assert.match(card2.host.innerHTML, /data-rb-emergency="active"/, "new open card receives active notice");

  // Closing last remaining card stops the background interval cleanly
  card2.rootEl.isConnected = false;
  await h.tick(1);
  assert.equal(h.intervals.size, 0, "sweep timer stops cleanly when no open cards remain");
});

test("6. WA DOH shellfish open-card reconnect refresh & fail-closed (site/overlays.js + site/recon.js)", async () => {
  // ---- site/overlays.js: open shellfish sheet updates to closure on reconnect, fails closed on 500 ----
  const now = Date.parse("2026-12-28T18:00:00Z");
  let closedNow = false;
  let failShellFetch = false;
  let liveFetchCount = 0;

  function makeShellFiles() {
    const iso = new Date(now - 30 * MINUTE).toISOString();
    return {
      "./data/shellfish_zones.geojson": {
        type: "FeatureCollection",
        status: "ok",
        generated_utc: iso,
        features: [{ type: "Feature", properties: { zone_id: "Z1", name: "Hood Canal North", biotoxin_closure: closedNow }, geometry: null }]
      },
      "./data/shellfish.json": {
        status: "ok",
        generated_utc: iso,
        source_url: "https://fortress.wa.gov/doh/biotoxin/biotoxin.html",
        layer_last_edit_utc: "2026-12-28T12:00:00Z"
      }
    };
  }

  const initialFiles = makeShellFiles();
  const win = makeEmitter();
  const doc = makeEmitter();
  const scroll = { innerHTML: "", scrollTop: 0, querySelectorAll: () => [] };
  const cardEl = {
    hidden: true,
    scrollTop: 0,
    querySelectorAll: () => [],
    querySelector(sel) {
      if (sel === ".card-scroll") return scroll;
      const m = sel === "[data-sh-zone]" && scroll.innerHTML.match(/data-sh-zone="(\d+)"/);
      return m ? { getAttribute: () => m[1] } : null;
    }
  };
  let clickHandler = null;
  const sources = {}, layers = {}, setDataStates = [];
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
    queryRenderedFeatures: (pt, o) => (o.layers.includes("sh-hit") ? [{ layer: { id: "sh-hit" }, properties: { _i: 0 } }] : [])
  };
  const navigator = { onLine: true };
  const RealDate = Date;
  class FakeDate extends RealDate {
    constructor(...a) { super(...(a.length ? a : [now])); }
    static now() { return now; }
  }

  const ovCtx = {
    navigator,
    Date: FakeDate,
    Promise,
    console,
    setTimeout: () => 1,
    clearTimeout: () => {},
    document: {
      head: el(),
      documentElement: { dataset: {} },
      visibilityState: "visible",
      createElement: el,
      getElementById: (id) => (id === "card" ? cardEl : null),
      addEventListener: doc.addEventListener
    },
    addEventListener: win.addEventListener,
    // fetchOnce simulates stale in-memory cache returning the initial open snapshot forever
    fetchOnce: (u) => Promise.resolve(JSON.parse(JSON.stringify(initialFiles[u]))),
    // live fetch returns current server state (or HTTP 500 when failShellFetch=true)
    fetch: async (u, init) => {
      assert.equal(init && init.cache, "no-store", "shellfish reconnect must bypass cache with no-store");
      if (u.endsWith("shellfish_zones.geojson")) liveFetchCount++;
      if (failShellFetch) return makeFailResponse(500);
      const current = makeShellFiles();
      return makeOkResponse(current[u]);
    },
    SalishReady: true,
    SalishMap: map,
    SalishFetch: { afterFirstPaint() {} },
    SalishOpenCard: (html) => { scroll.innerHTML = html; cardEl.hidden = false; }
  };
  ovCtx.window = ovCtx;
  vm.createContext(ovCtx);
  vm.runInContext(OVERLAYS_SRC, ovCtx, { filename: "site/overlays.js" });

  ovCtx.SalishOverlays.setShellfish(true);
  for (let i = 0; i < 6; i++) await Promise.resolve();

  // Open shellfish sheet -> initially open
  clickHandler({ point: { x: 1, y: 1 } });
  assert.match(scroll.innerHTML, /No biotoxin closure listed/);

  // Go offline -> open sheet flips to unknown
  navigator.onLine = false;
  win.dispatch("offline");
  assert.match(scroll.innerHTML, /Status unknown · Check WA DOH today/);

  // While offline, DOH activates a biotoxin closure -> reconnect (online + salish:online)
  closedNow = true;
  navigator.onLine = true;
  win.dispatch("online");
  win.dispatch("salish:online");
  for (let i = 0; i < 8; i++) await Promise.resolve();

  assert.equal(liveFetchCount, 1, "dual online + salish:online deduplicates shellfish reconnect fetch");
  assert.match(scroll.innerHTML, /Biotoxin closure/, "open shellfish sheet updates immediately to closure (not stale open)");
  assert.deepEqual(setDataStates.at(-1), ["closed"], "map layer updates to closed");

  // Reconnect failure (HTTP 500) -> fails closed to unknown (never shows cached open/closed)
  failShellFetch = true;
  ovCtx.document.visibilityState = "visible";
  doc.dispatch("visibilitychange");
  for (let i = 0; i < 8; i++) await Promise.resolve();
  assert.match(scroll.innerHTML, /Status unknown · Check WA DOH today/, "failed shellfish refresh fails closed");
  assert.deepEqual(setDataStates.at(-1), ["unknown"], "map layer fails closed on refresh error");

  // ---- site/recon.js: open beach card biotoxin timestamp refreshes on reconnect and clears on offline ----
  const rWin = makeEmitter();
  const rDoc = makeEmitter();
  const rNav = { onLine: true };
  let beachFeedTime = new Date(now - 2 * HOUR).toISOString();
  let beachLiveFetches = 0;
  const rCtx = {
    window: null,
    globalThis: null,
    navigator: rNav,
    Date: FakeDate,
    Promise,
    console,
    setTimeout: () => 1,
    clearTimeout: () => {},
    document: {
      head: { appendChild() {} },
      createElement: () => ({}),
      visibilityState: "visible",
      addEventListener: rDoc.addEventListener
    },
    addEventListener: rWin.addEventListener,
    fetchOnce: async () => ({ status: "ok", generated_utc: beachFeedTime }),
    fetch: async (u, init) => {
      assert.equal(init && init.cache, "no-store");
      beachLiveFetches++;
      return makeOkResponse({ status: "ok", generated_utc: beachFeedTime });
    }
  };
  rCtx.window = rCtx;
  rCtx.globalThis = rCtx;
  vm.runInNewContext(RECON_SRC, rCtx, { filename: "site/recon.js" });

  const biotoxinEl = { textContent: "Biotoxin status unknown. Check WA DOH today." };
  const attrs = Object.create(null);
  const beachRoot = {
    isConnected: true,
    _rbWired: false,
    setAttribute(k, v) { attrs["r:" + k] = v; },
    getAttribute(k) { return attrs["r:" + k] || ""; },
    querySelector(sel) { return sel === "[data-rb-biotoxin]" ? biotoxinEl : null; },
    addEventListener() {}
  };
  const beachCard = {
    isConnected: true,
    setAttribute(k, v) { attrs["c:" + k] = v; },
    getAttribute(k) { return attrs["c:" + k] || ""; },
    contains(el2) { return el2 === beachRoot; },
    querySelector(sel) { return sel === "[data-recon-brief]" ? beachRoot : null; }
  };
  rCtx.SalishRecon.wire(beachCard, { kind: "beach", id: "beach:test", name: "Test Beach", lat: 47.6, lon: -122.4 });
  for (let i = 0; i < 6; i++) await Promise.resolve();
  assert.match(biotoxinEl.textContent, /Regional data read/, "initial beach biotoxin timestamp hydrated");

  // Offline clears regional timestamp to fail-closed fallback
  rNav.onLine = false;
  rWin.dispatch("offline");
  assert.equal(biotoxinEl.textContent, "Biotoxin status unknown. Check WA DOH today.");

  // Reconnect fetches fresh shellfish.json and updates open beach card
  beachFeedTime = new Date(now - 5 * MINUTE).toISOString();
  rNav.onLine = true;
  rWin.dispatch("online");
  rWin.dispatch("salish:online");
  for (let i = 0; i < 8; i++) await Promise.resolve();
  assert.equal(beachLiveFetches, 1, "beach reconnect fetch is deduplicated");
  assert.match(biotoxinEl.textContent, /Regional data read/, "beach biotoxin timestamp refreshes on reconnect");
});
