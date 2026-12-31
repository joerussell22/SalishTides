import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";

const slackSrc = readFileSync(new URL("../site/slack.js", import.meta.url), "utf8");
const reconSrc = readFileSync(new URL("../site/recon.js", import.meta.url), "utf8");
const timeSrc = readFileSync(new URL("../site/time.js", import.meta.url), "utf8");
const emergencySrc = readFileSync(new URL("../site/emergency.js", import.meta.url), "utf8");

function makeDom() {
  const styles = [];
  const makeEl = (tag = "div") => {
    const attrs = new Map();
    const listeners = new Map();
    const classes = new Set();
    const el = {
      tagName: tag.toUpperCase(),
      innerHTML: "",
      textContent: "",
      value: "",
      hidden: false,
      disabled: false,
      children: [],
      parentNode: null,
      className: "",
      style: {},
      classList: {
        add: (...cs) => cs.forEach((c) => classes.add(c)),
        remove: (...cs) => cs.forEach((c) => classes.delete(c)),
        toggle: (c, force) => {
          const on = force === undefined ? !classes.has(c) : !!force;
          if (on) classes.add(c); else classes.delete(c);
          return on;
        },
        contains: (c) => classes.has(c)
      },
      setAttribute: (k, v) => attrs.set(k, String(v)),
      getAttribute: (k) => (attrs.has(k) ? attrs.get(k) : null),
      hasAttribute: (k) => attrs.has(k),
      appendChild: (child) => {
        if (child && typeof child === "object") {
          child.parentNode = el;
          el.children.push(child);
        }
        return child;
      },
      removeChild: (child) => {
        el.children = el.children.filter((c) => c !== child);
        if (child) child.parentNode = null;
      },
      addEventListener: (type, fn) => {
        if (!listeners.has(type)) listeners.set(type, []);
        listeners.get(type).push(fn);
      },
      removeEventListener: (type, fn) => {
        if (!listeners.has(type)) return;
        listeners.set(type, listeners.get(type).filter((x) => x !== fn));
      },
      dispatch: (type, ev = {}) => {
        for (const fn of (listeners.get(type) || [])) fn(ev);
      },
      querySelector: () => null,
      querySelectorAll: () => []
    };
    return el;
  };
  return {
    styles,
    makeEl,
    document: {
      head: { appendChild: (s) => styles.push(s) },
      documentElement: { classList: { toggle() {} } },
      createElement: makeEl,
      getElementById: () => null,
      querySelector: () => null,
      querySelectorAll: () => [],
      addEventListener() {}
    }
  };
}

function makeSandbox({ online = true, withEmergency = false, predictions = null, depth = null, openCard = null, closeCard = null } = {}) {
  const dom = makeDom();
  const events = [];
  const listeners = new Map();
  const win = {
    addEventListener(type, fn) {
      if (!listeners.has(type)) listeners.set(type, []);
      listeners.get(type).push(fn);
    },
    removeEventListener(type, fn) {
      if (!listeners.has(type)) return;
      listeners.set(type, listeners.get(type).filter((x) => x !== fn));
    },
    dispatchEvent(ev) {
      events.push(ev);
      for (const fn of (listeners.get(ev.type) || [])) fn(ev);
    },
    CustomEvent: class CustomEvent {
      constructor(type, init) { this.type = type; this.detail = init?.detail; }
    },
    SalishPredictions: predictions,
    SalishCurrentState: predictions ? () => ({
      phase: "ebb",
      nextSlack: {
        type: "slack",
        time_utc: "2026-12-29T20:30:00Z",
        win_start_utc: "2026-12-29T20:15:00Z",
        win_end_utc: "2026-12-29T20:45:00Z"
      }
    }) : undefined,
    SalishDepth: depth || undefined,
    SalishOpenCard: openCard || undefined,
    SalishCloseCard: closeCard || undefined
  };
  win.window = win;
  const ctx = {
    window: win,
    globalThis: win,
    document: dom.document,
    navigator: { onLine: online },
    CustomEvent: win.CustomEvent,
    URL,
    Date,
    Math,
    Number,
    String,
    Array,
    Object,
    RegExp,
    JSON,
    Intl,
    Promise,
    console,
    setTimeout,
    clearTimeout,
    isFinite
  };
  vm.createContext(ctx);
  vm.runInContext(timeSrc, ctx);
  vm.runInContext(slackSrc, ctx);
  if (withEmergency) vm.runInContext(emergencySrc, ctx);
  vm.runInContext(reconSrc, ctx);
  return { ctx, win, dom, events };
}

function sampleHoleSpec(overrides = {}) {
  return {
    id: "hole:point-no-point",
    kind: "hole",
    water_type: "marine",
    name: "Point No Point",
    marineArea: "9",
    lat: 47.912,
    lon: -122.525,
    primeTidePhase: "ebb",
    depthBand: [90, 150],
    currentStation: { id: "PUG1618", name: "Point No Point", spot: "Point No Point", distance_nm: 0.9 },
    fish: {
      species: [{ label: "Chinook", inSeason: true }],
      rigs: ["downrigger-trolling"]
    },
    speciesCalendar: [
      { species: "chinook", months: [1, 2, 3, 7, 8, 12], note: "Typical blackmouth and summer window." },
      { species: "coho", months: [8, 9, 10], note: "Typical late-summer return." }
    ],
    floodPlan: { text: "Work the north side contour line on the incoming flood." },
    ebbPlan: { text: "Drop into the south back-eddy on the outgoing ebb." },
    slackPlan: { text: "Keep gear near bottom through the slack." },
    shoreAccess: { text: "Point No Point Lighthouse beach; Discovery/Discover Pass check." },
    when: { hazards: ["Strong tide rips and commercial ship lane nearby."] },
    asOf: "2026-12-23",
    verificationStatus: "cited_local_guide",
    sources: [{ title: "NOAA CO-OPS", url: "https://tidesandcurrents.noaa.gov/" }],
    ...overrides
  };
}

function samplePredictions() {
  return {
    generated_utc: "2026-12-29T17:00:00Z",
    tides: {
      "9447130": {
        status: "ok",
        station_name: "Seattle",
        lat: 47.602,
        lon: -122.339,
        series: [
          ["2026-12-29T17:00:00Z", 5.2],
          ["2026-12-29T20:00:00Z", 8.9],
          ["2026-12-29T23:00:00Z", 11.4]
        ]
      }
    },
    currents: {
      "PUG1618": {
        status: "ok", lat: 47.92, lon: -122.52,
        events: [
          {
            type: "slack",
            time_utc: "2026-12-29T20:30:00Z",
            win_start_utc: "2026-12-29T20:15:00Z",
            win_end_utc: "2026-12-29T20:45:00Z"
          }
        ],
        series: [
          ["2026-12-29T17:00:00Z", -1.4],
          ["2026-12-29T20:30:00Z", 0.0],
          ["2026-12-29T23:00:00Z", 1.8]
        ]
      }
    }
  };
}

test("Hole card renders the 12-slot answer-first hierarchy in strict order", () => {
  const { win } = makeSandbox({ predictions: samplePredictions() });
  win.SalishTime.set(Date.parse("2026-12-29T18:00:00Z"));
  const html = win.SalishRecon.render(sampleHoleSpec());

  const expectedSlots = [
    [1, "header"],
    [2, "answer"],
    [3, "live-strip"],
    [4, "months"],
    [5, "play"],
    [6, "facts"],
    [7, "book-chips"],
    [8, "curves"],
    [9, "conditions"],
    [10, "hazards"],
    [11, "rules"],
    [12, "footer"]
  ];
  let prevIdx = -1;
  for (const [num, name] of expectedSlots) {
    const marker = `data-slot="${name}" data-slot-num="${num}"`;
    const idx = html.indexOf(marker);
    assert.ok(idx > prevIdx, `slot ${num} (${name}) must exist in strict order after index ${prevIdx}`);
    prevIdx = idx;
  }

  // Relative Field Book links only
  assert.match(html, /href="\.\/book\.html#ch-rigs"/);
  assert.match(html, /href="\.\/book\.html#tides-vs-currents"/);
  assert.doesNotMatch(html, /href="\/book\.html/);

  // Explicit Planning only + Sources <details>
  assert.match(html, /<details[^>]*data-sources="1"/);
  assert.match(html, /Planning only — not for navigation\./);
});

test("Slot 4 labels typical month strips explicitly as Typical with current month ringed", () => {
  const { win } = makeSandbox({ predictions: samplePredictions() });
  win.SalishTime.set(Date.parse("2026-12-29T18:00:00Z"));
  const html = win.SalishRecon.render(sampleHoleSpec());
  assert.match(html, /Typical months/);
  assert.match(html, /Typical patterns only — not a live opening\./);
  assert.match(html, /aria-current="true"/);
});

test("Slot 5 Flood / Ebb play toggle switches paragraphs cleanly", () => {
  const { win } = makeSandbox({ predictions: samplePredictions() });
  const spec = sampleHoleSpec();
  const html = win.SalishRecon.render(spec);
  assert.match(html, /role="tablist"/);
  assert.match(html, /data-rb-play="flood" aria-selected="false"/);
  assert.match(html, /data-rb-play="ebb" aria-selected="true"/);
  assert.match(html, /south back-eddy on the outgoing ebb/);

  let clickHandler;
  const playText = { textContent: "" };
  const floodTab = {
    attrs: { "aria-selected": "false" },
    getAttribute: (k) => (k === "data-rb-play" ? "flood" : null),
    setAttribute(k, v) { this.attrs[k] = v; }
  };
  const ebbTab = {
    attrs: { "aria-selected": "true" },
    getAttribute: (k) => (k === "data-rb-play" ? "ebb" : null),
    setAttribute(k, v) { this.attrs[k] = v; }
  };
  const root = {
    _rbWired: false,
    setAttribute() {},
    getAttribute: () => null,
    addEventListener(type, fn) { if (type === "click") clickHandler = fn; },
    querySelector: (sel) => (sel === "[data-rb-play-text]" ? playText : null),
    querySelectorAll: (sel) => (sel === "[data-rb-play]" ? [floodTab, ebbTab] : [])
  };
  const cardEl = { setAttribute() {}, getAttribute: () => null, querySelector: () => root };
  win.SalishRecon.wire(cardEl, spec);
  clickHandler({ target: { closest: (sel) => (sel === "[data-rb-play]" ? floodTab : null) } });
  assert.equal(floodTab.attrs["aria-selected"], "true");
  assert.equal(ebbTab.attrs["aria-selected"], "false");
  assert.match(playText.textContent, /north side contour line on the incoming flood/);
});

test("Slot 8 keeps fishing and estimated weak current separate from daylight and tide", () => {
  const predictions = samplePredictions();
  const tideStation = predictions.tides["9447130"];
  Object.assign(tideStation, { station_name: "Local test tide", lat: 47.91, lon: -122.53 });
  for (const st of [tideStation, predictions.currents.PUG1618]) {
    st.series.unshift(["2026-12-29T14:00:00Z", 1]);
    st.series.push(["2026-12-30T02:00:00Z", 1]);
  }
  const { win } = makeSandbox({ predictions });
  win.SalishTime.set(Date.parse("2026-12-29T18:00:00Z"));
  const html = win.SalishRecon.render(sampleHoleSpec());
  assert.match(html, /Tide height \(ft MLLW\)/);
  assert.match(html, /Current speed &amp; direction \(kt\)/);
  assert.match(html, /NOAA Table 4 slack windows/);
  const tide = html.split('data-curve="tide"')[1].split('data-curve="current"')[0];
  const flow = html.split('data-curve="current"')[1];
  assert.match(flow, /<rect [^>]*stroke-dasharray="3 3"/);
  assert.match(flow, /<rect [^>]*fill-opacity="\.24"/);
  assert.match(flow, /estimated weak current/i);
  assert.match(html, /Slack fishing window 12:00 PM–1:00 PM PT/);
  assert.doesNotMatch(tide, /slack fishing|estimated weak current|fill-opacity="\.24"/i);
  for (const section of [tide, flow]) {
    const label = section.match(/data-rb-daylight>([^<]+)<\/p>/)?.[1];
    assert.match(label, /Sunrise .*Sunset .* PT/, "visible solar timing");
    assert.match(section, /class="solar-edge sunrise"/);
    assert.match(section, /class="solar-edge sunset"/);
    assert.ok(section.split('aria-label="').some(s => s.split('"')[0].includes(label)), "solar timing announced with the curve");
  }
});

test("Strict freshwater guard hides tide, MLLW, and marine current on rivers, lakes, ponds, and reservoirs", () => {
  const { win } = makeSandbox({ predictions: samplePredictions() });
  for (const variant of [
    { kind: "river", name: "Skagit River" },
    { kind: "lake", name: "Lake Stevens" },
    { kind: "pond", name: "Green Pond" },
    { kind: "reservoir", name: "Banks Lake" },
    { kind: "hole", water_type: "river", name: "River Hole Guard" },
    { kind: "hole", water_type: "lake", name: "Lake Hole Guard" },
    { kind: "hole", is_marine: false, name: "Inland Flag Guard" }
  ]) {
    const html = win.SalishRecon.render({
      lat: 48.0,
      lon: -122.0,
      marineArea: "9",
      currentStation: { id: "PUG1618", spot: "Point No Point", distance_nm: 0.9 },
      nowLines: ["Tide +5.2 ft MLLW", "USGS flow 2,400 cfs"],
      ...variant
    });
    assert.doesNotMatch(html, /Tide height|Current speed|Next slack current|data-tap-station|Point No Point|MA 9|MLLW/i, variant.name);
    assert.match(html, /USGS flow 2,400 cfs/, variant.name);
  }
});

test("SalishTimeScrubber covers 0..36h, dispatches salish:timechange, and NEVER extrapolates live observations", () => {
  const preds = samplePredictions();
  const { win, dom, events } = makeSandbox({ predictions: preds });
  const S = win.SalishTimeScrubber;
  assert.equal(typeof S.mount, "function");
  assert.equal(typeof S.setOffset, "function");
  assert.equal(typeof S.reset, "function");
  assert.equal(typeof S.getState, "function");
  assert.equal(S.isObservationExtrapolated(), false);

  const container = dom.makeEl("div");
  const handle = S.mount(container, { step: 0.5, predictions: preds });
  assert.ok(handle.el.innerHTML.includes('min="0" max="36"'));
  assert.ok(handle.el.innerHTML.includes("Now"));
  assert.ok(handle.el.innerHTML.includes("current observation only"));

  const baseMs = Date.parse("2026-12-29T17:00:00Z");
  const st = S.setOffset(6.5, { baseMs, predictions: preds });
  assert.equal(st.offsetHours, 6.5);
  assert.equal(st.isNow, false);
  assert.equal(st.targetMs, baseMs + 6.5 * 3600000);
  assert.equal(st.observationExtrapolated, false);

  const ev = events.filter((e) => e.type === "salish:timechange").at(-1);
  assert.ok(ev, "salish:timechange event fired");
  assert.equal(ev.detail.offsetHours, 6.5);
  assert.equal(ev.detail.isNow, false);
  assert.equal(ev.detail.targetMs, baseMs + 6.5 * 3600000);

  // Clamping above 36h
  assert.equal(S.setOffset(99, { baseMs }).offsetHours, 36);
  // Clamping below 0h
  assert.equal(S.setOffset(-5, { baseMs }).offsetHours, 0);

  const resetSt = S.reset();
  assert.equal(resetSt.offsetHours, 0);
  assert.equal(resetSt.isNow, true);
  assert.equal(S.isObservationExtrapolated(), false);
  handle.destroy();
});

test("Rules keep unverified, active emergency, and offline warnings ALWAYS visible", () => {
  // 1. Unverified emergency feed
  const unv = makeSandbox({ withEmergency: true, predictions: samplePredictions() });
  const unvHtml = unv.win.SalishRecon.render(sampleHoleSpec());
  assert.match(unvHtml, /Emergency rules unverified/);
  assert.match(unvHtml, /https:\/\/wdfw\.wa\.gov\/fishing\/regulations\/emergency-rules/);

  // 2. Active emergency rule with date
  const act = makeSandbox({ withEmergency: true, predictions: samplePredictions() });
  const nowIso = new Date().toISOString();
  const todayPT = new Intl.DateTimeFormat("sv-SE", { timeZone: "America/Los_Angeles" }).format(new Date());
  const feed = {
    status: "ok",
    coverage: "advisory_only",
    feed_url: "https://wdfw.wa.gov/fishing/regulations/emergency-rules/rss",
    fetched_ok_at: nowIso,
    snapshot_hash: "sha256:" + "a".repeat(64),
    notices: [{
      guid: "n1",
      title: "MA 9 Chinook retention closure",
      link: "https://wdfw.wa.gov/fishing/regulations/emergency-rules/ma9-test",
      hash: "h1",
      effective_start: todayPT,
      effective_end: todayPT,
      scope: { marine_area_codes: ["9"] }
    }]
  };
  const actHtml = act.win.SalishRecon.render(sampleHoleSpec({ emergencyFeed: feed }));
  assert.match(actHtml, /Emergency rule active/);
  assert.match(actHtml, /MA 9 Chinook retention closure/);
  assert.match(actHtml, new RegExp(todayPT));

  // 3. Offline state
  const off = makeSandbox({ online: false, predictions: null });
  const offHtml = off.win.SalishRecon.render(sampleHoleSpec());
  assert.match(offHtml, /Offline/);
  assert.match(offHtml, /https:\/\/wdfw\.wa\.gov\/fishing\/regulations\/emergency-rules/);
});

test("SalishRecon open/close safely wires SalishDepth.setTargetBand and clearTargetBand", () => {
  const calls = [];
  const depth = {
    setTargetBand: (b) => calls.push(["set", b]),
    clearTargetBand: () => calls.push(["clear"])
  };
  const { win } = makeSandbox({
    depth,
    openCard: () => {},
    closeCard: () => {}
  });
  win.SalishRecon.open(sampleHoleSpec({ depthBand: [90, 150] }), [-122.525, 47.912]);
  assert.equal(JSON.stringify(calls), JSON.stringify([["set", [90, 150]]]));

  win.SalishRecon.close();
  assert.equal(JSON.stringify(calls), JSON.stringify([["set", [90, 150]], ["clear"]]));

  // Freshwater open MUST clear target band, never set it
  win.SalishRecon.open({ kind: "river", name: "Skagit River", depthBand: [10, 20] }, [-122.3, 48.4]);
  assert.equal(JSON.stringify(calls), JSON.stringify([["set", [90, 150]], ["clear"], ["clear"]]));
});
