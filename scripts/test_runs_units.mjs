// Zero-dependency unit tests for PR-B (runs -> units) and RFC #11 §6 row 3.
// Run: node --test scripts/test_runs_units.mjs
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import vm from "node:vm";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const runsDoc = JSON.parse(fs.readFileSync(path.join(ROOT, "data", "runs.json"), "utf8"));
const siteRunsDoc = JSON.parse(fs.readFileSync(path.join(ROOT, "site", "data", "runs.json"), "utf8"));
const unitsDoc = JSON.parse(fs.readFileSync(path.join(ROOT, "data", "units", "units.json"), "utf8"));
const todaySrc = fs.readFileSync(path.join(ROOT, "site", "today.js"), "utf8");
const timeSrc = fs.readFileSync(path.join(ROOT, "site", "time.js"), "utf8");
const runsJsSrc = fs.readFileSync(path.join(ROOT, "site", "runs.js"), "utf8");

function loadTodayHelpers() {
  const noopEl = {
    innerHTML: "",
    textContent: "",
    hidden: false,
    className: "",
    style: { setProperty() {} },
    dataset: {},
    classList: { toggle() {}, add() {}, remove() {}, contains() { return false; } },
    addEventListener() {},
    setAttribute() {},
    querySelector() { return null; },
    querySelectorAll() { return []; },
    appendChild() {},
    insertBefore() {},
    remove() {},
  };
  const ctx = {
    console,
    Date,
    Math,
    Object,
    Array,
    String,
    Number,
    RegExp,
    setInterval() { return 1; },
    clearInterval() {},
    setTimeout() { return 1; },
    Promise,
    window: null,
    addEventListener() {},
    document: {
      hidden: false,
      head: { appendChild() {} },
      body: { appendChild() {} },
      getElementById() { return noopEl; },
      querySelector() { return noopEl; },
      querySelectorAll() { return []; },
      createElement() { return Object.assign({}, noopEl); },
      addEventListener() {},
    },
    localStorage: { getItem() { return null; }, setItem() {} },
    Intl,
  };
  ctx.window = ctx;
  vm.runInNewContext(timeSrc, ctx, { filename: "site/time.js" });
  vm.runInNewContext(todaySrc, ctx, { filename: "site/today.js" });
  return ctx.SalishToday;
}

function loadRunsModule() {
  let readyData = null;
  const ctx = {
    console,
    Date,
    Math,
    Object,
    Array,
    String,
    Number,
    RegExp,
    Promise,
    CustomEvent: function (name, opts) { this.type = name; this.detail = opts && opts.detail; },
    fetch() {
      return Promise.resolve({
        ok: true,
        json() { return Promise.resolve(siteRunsDoc); },
      });
    },
    window: null,
    addEventListener() {},
    document: {
      getElementById() { return null; },
      querySelector() { return null; },
      querySelectorAll() { return []; },
      createElement() { return { className: "", innerHTML: "", style: {}, dataset: {}, classList: { toggle() {}, add() {}, remove() {} }, setAttribute() {}, addEventListener() {}, appendChild() {}, querySelector() { return null; } }; },
      addEventListener() {},
      dispatchEvent(ev) { if (ev && ev.type === "salishruns:ready") readyData = true; },
      body: { appendChild() {} },
      documentElement: { classList: { toggle() {} } },
    },
    Intl,
  };
  ctx.window = ctx;
  // runs.js reads the app's one clock (time.js), not a stub: hold it at Dec 23, 2026, noon Pacific.
  vm.runInNewContext(timeSrc, ctx, { filename: "site/time.js" });
  ctx.SalishTime.set(Date.UTC(2026, 11, 23, 20, 0, 0));
  vm.runInNewContext(runsJsSrc, ctx, { filename: "site/runs.js" });
  return { api: ctx.SalishRuns, waitReady: () => new Promise((r) => setTimeout(r, 20)) };
}

test("site/today.js no longer regex-matches 'Marine Area N'", () => {
  assert.equal(/\/Marine Area/.test(todaySrc), false, "site/today.js must not regex-match 'Marine Area N'");
});

test("every run in data/runs.json has valid units[] in data/units/units.json and keeps where[]", () => {
  const validIds = new Set(unitsDoc.units.map((u) => u.id));
  assert.equal(runsDoc.runs.length, 14);
  for (const r of runsDoc.runs) {
    assert.ok(Array.isArray(r.where) && r.where.length > 0, `${r.id}: keep where[] for display`);
    assert.ok(Array.isArray(r.units) && r.units.length > 0, `${r.id}: non-empty units[]`);
    for (const u of r.units) {
      assert.ok(validIds.has(u), `${r.id}: unit ${u} missing from units.json`);
    }
    assert.ok(["any", "odd", "even"].includes(r.year_parity), `${r.id}: valid year_parity`);
    assert.equal(r.year_parity === "odd", r.odd_years_only === true, `${r.id}: parity matches odd_years_only`);
  }
});

test("areasText snapshot across all 14 runs + sub-area + Puget Sound-wide rules", () => {
  const { areasText, bestSlackFor } = loadTodayHelpers();
  const expected = {
    "chinook-winter-blackmouth": "Puget Sound-wide + Strait",
    "chinook-summer-kings": "Areas 5, 7, 9, 10",
    "chinook-south-sound-fall": "Area 13 · South Puget Sound",
    "coho-resident": "Areas 10, 11, 13",
    "coho-ocean": "Puget Sound-wide + Strait",
    "coho-south-sound-netpen": "Area 13 · South Puget Sound",
    "pink-saltwater": "Puget Sound-wide + Strait",
    "pink-rivers": "Snohomish",
    "chum-hood-canal-summer": "Area 12 · Hood Canal",
    "chum-fall": "Areas 10, 12, 13",
    "chum-nisqually-winter": "Area 13 · South Puget Sound",
    "sockeye-lake-washington": "Ballard Locks",
    "sockeye-baker": "Skagit River",
    "sockeye-san-juans": "Area 7 · San Juan Islands",
  };
  for (const r of runsDoc.runs) {
    assert.equal(areasText(r.units, r.where), expected[r.id], `areasText mismatch for ${r.id}`);
  }
  // 4+ Sound areas without Strait -> "Puget Sound-wide"
  assert.equal(areasText(["ma:9", "ma:10", "ma:11", "ma:13"]), "Puget Sound-wide");
  // Single sub-area -> "Area # · Sub-area Name" (RFC-11 §2)
  assert.equal(areasText(["ma:10/east-elliott-bay"]), "Area 10 · East Elliott Bay");
  // Two areas -> "Area # · Name / Area # · Name", in WDFW's own words (data/marine_areas.csv)
  assert.equal(areasText(["ma:10", "ma:11"]), "Area 10 · Seattle-Bremerton Area / Area 11 · Tacoma-Vashon Island");
  // A regulation area keeps its whole name: 8-1 had lost "Hope Island" here while the rules page had it
  assert.equal(areasText(["ma:8-1"]), "Area 8-1 · Deception Pass, Hope Island, and Skagit Bay");
  // Water-only without where -> readable fallback
  assert.equal(areasText(["water:skagit-river"]), "Skagit River");

  // bestSlackFor resolves parent MA from both whole MA and sub-area units
  const fakeSlacks = {
    PUG1606: { id: "PUG1606", spot: "Admiralty Inlet", t: 200 },
    PUG1509: { id: "PUG1509", spot: "Agate Pass", t: 150 },
    PUG1515: { id: "PUG1515", spot: "Rich Passage", t: 100 },
  };
  assert.equal(bestSlackFor(["ma:10/east-elliott-bay"], fakeSlacks).id, "PUG1515");
  assert.equal(bestSlackFor(["ma:9"], fakeSlacks).id, "PUG1606");
  assert.equal(bestSlackFor(["water:skagit-river"], fakeSlacks), null);
});

test("year_parity across Dec 2026 -> Nov 2027 range (odd-year pinks hidden in 2026, shown in 2027)", async () => {
  const { api, waitReady } = loadRunsModule();
  await waitReady();
  // Walk all 12 months from Dec 2026 through Nov 2027
  const months = [
    [2026, 12], [2027, 1], [2027, 2], [2027, 3], [2027, 4], [2027, 5],
    [2027, 6], [2027, 7], [2027, 8], [2027, 9], [2027, 10], [2027, 11],
  ];
  for (const [y, m] of months) {
    const active = api.activeNow(new Date(Date.UTC(y, m - 1, 15, 20, 0, 0)));
    const ids = active.map((r) => r.id);
    if (y === 2026 && m === 12) {
      assert.deepEqual(ids, ["chum-nisqually-winter", "chinook-winter-blackmouth", "coho-resident"]);
    }
    if (y === 2027 && m === 8) {
      assert.ok(ids.includes("pink-saltwater"), "odd-year pink-saltwater active Aug 2027");
      assert.ok(ids.includes("pink-rivers"), "odd-year pink-rivers active Aug 2027");
    }
    if (y === 2027 && m === 9) {
      assert.ok(ids.includes("pink-saltwater"), "odd-year pink-saltwater active Sep 2027");
      assert.ok(ids.includes("pink-rivers"), "odd-year pink-rivers active Sep 2027");
    }
  }
  // Confirm even-year August/September 2026 excludes odd-year pinks
  const aug2026 = api.activeNow(new Date(Date.UTC(2026, 7, 15, 20, 0, 0))).map((r) => r.id);
  assert.equal(aug2026.includes("pink-saltwater"), false, "pink-saltwater hidden in even year 2026");
  assert.equal(aug2026.includes("pink-rivers"), false, "pink-rivers hidden in even year 2026");
});

test("R2-C: upcomingRuns, biological wording only, odd-year pink WDFW citation, WDFW row links, no duplicated drawer chips", async () => {
  const { api, waitReady } = loadRunsModule();
  await waitReady();

  // Dec 2026 -> soonest upcoming runs are June 2027 (including odd-year pinks)
  const decNext = api.upcomingRuns(new Date(Date.UTC(2026, 11, 15, 20, 0, 0)));
  assert.ok(decNext.length > 0, "upcomingRuns returns upcoming runs");
  assert.equal(decNext[0].month, 6);
  assert.equal(decNext[0].year, 2027);
  assert.equal(decNext.some((r) => r.id === "chinook-winter-blackmouth"), false, "active run excluded from upcomingRuns");

  // May 2026 (even year) -> pinks skip 2026 and next return in 2027
  const mayNext = api.upcomingRuns(new Date(Date.UTC(2026, 4, 15, 20, 0, 0)));
  const pinkSalt = mayNext.find((r) => r.id === "pink-saltwater");
  assert.ok(pinkSalt, "pink-saltwater listed in upcomingRuns");
  assert.equal(pinkSalt.year, 2027, "pink-saltwater skips even year 2026");
  assert.equal(pinkSalt.month, 6);

  // Source contract checks (biological run timing only; never imply legal status)
  assert.ok(runsJsSrc.includes("Running now · "), "leads with Running now");
  assert.ok(runsJsSrc.includes('<p class="rc-nextlab">Next</p>'), "leads with Next");
  assert.equal(/\b(open today|opening|open now)\b/i.test(runsJsSrc), false, "no wording implying legal opening status");
  assert.equal(runsJsSrc.includes('class="rc-seg"'), false, "duplicated drawer species chips removed");
  assert.ok(runsJsSrc.includes("Pink salmon: odd-year run.") && runsJsSrc.includes("WDFW source ↗"), "pink salmon flagged as odd-year run with WDFW source");
  assert.ok(runsJsSrc.includes("https://wdfw.wa.gov/fishing/regulations/emergency-rules"), "emergency rules URL linked");
  assert.ok(runsJsSrc.includes("rc-rowmeta") && runsJsSrc.includes("Emergency rules ↗"), "every season row links WDFW rules and emergency rules");
});
