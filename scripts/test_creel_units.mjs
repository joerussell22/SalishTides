// Guard (ZCODE-SCRUB-R2-A, tracking issue #203): the Latest catch reports list printed each sample as
// "N anglers · M interviews · X/boat". That count is WDFW's "# interviews (Boat or Shore)" (the dataset's boats
// column): a shore site has interviews and no boats. Hoodsport Shore, 2026-11-01, printed
// "12 anglers · 6 interviews · 1.3/boat" for 12 shore anglers in 6 interviews. A rate's unit must be its divisor's
// noun, and the list must define the figure it prints.
// Run: node --test scripts/test_creel_units.mjs
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import vm from "node:vm";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const read = (p) => fs.readFileSync(path.join(ROOT, p), "utf8");
const reportsJs = read("site/reports.js");
const NOW = Date.UTC(2026, 11, 26, 12); // 2026-12-26, 04:00 Pacific

// The feed rows as fetch_creel.py writes them (dataset read 2026-12-26).
const SHORE = { date: "2026-11-01", site: "2100", area: "12", catch_area: "26", interviews: 6, anglers: 12, catch: { chum: 8 } };
const SHORE2 = { date: "2026-10-29", site: "2100", area: "12", catch_area: "26", interviews: 11, anglers: 20, catch: { chum: 17 } };
const RAMP = { date: "2026-12-19", site: "1126", area: "13", catch_area: "13", interviews: 1, anglers: 2, catch: {} };
const ONE = { date: "2026-12-16", site: "1270", area: "13", catch_area: "13", interviews: 1, anglers: 1, catch: {} };
const OLDER_FEED = { date: "2026-12-13", site: "1126", area: "13", catch_area: "13", anglers: 4, catch: { coho: 2 } };
const FEED = {
  status: "ok", days: 60, latest_date: "2026-12-19", generated_utc: "2026-12-26T03:40:45Z",
  note: "WDFW sampled a subset of anglers at the ramp; numbers are a sample, not total catch",
  source_url: "https://wdfw.wa.gov/fishing/reports/creel/puget", dataset_url: "https://data.wa.gov/d/baxp-it9f",
  species: ["chinook", "coho", "pink", "chum", "sockeye", "cutthroat", "halibut", "lingcod"],
  fields: { interviews: "WDFW '# interviews (Boat or Shore)' (the dataset's boats column)", anglers: "anglers interviewed", catch: "fish counted in the interviews, per species" },
  row_count: 5,
  sites: { "2100": { name: "Hoodsport Shore", places: [] }, "1126": { name: "Luhr Beach Ramp", places: [] }, "1270": { name: "Wauna Shore", places: [] } },
  rows: [RAMP, ONE, SHORE, SHORE2, OLDER_FEED]
};

function strip(html) { return html.replace(/<[^>]+>/g, "").replace(/\s+/g, " "); }

async function openList(feed) {
  const els = {};
  class FixedDate extends Date {
    constructor(...a) { super(...(a.length ? a : [NOW])); }
    static now() { return NOW; }
  }
  const mkEl = (tag) => {
    const el = {
      tagName: tag.toUpperCase(), id: "", className: "", hidden: false, disabled: false, textContent: "", innerHTML: "", _ev: {}, _q: {},
      classList: { s: new Set(), add(c) { this.s.add(c); }, remove(c) { this.s.delete(c); }, contains(c) { return this.s.has(c); } },
      setAttribute() {}, focus() {}, appendChild(c) { if (c.id) els[c.id] = c; if (c.className === "cr-list") els.crList = c; return c; },
      insertBefore(c) { return this.appendChild(c); },
      addEventListener(t, fn) { (this._ev[t] = this._ev[t] || []).push(fn); },
      querySelector(sel) {
        if (sel === "small") return (this._sm = this._sm || mkEl("small"));
        return (this._q[sel] = this._q[sel] || mkEl("div"));
      },
      querySelectorAll() { return []; }
    };
    return el;
  };
  els.sheet = mkEl("aside");
  const ctx = {
    window: null, console, Date: FixedDate, Math, Array, Object, Promise, Set, JSON, Error,
    CustomEvent: class { constructor(t, o) { this.type = t; this.detail = o && o.detail; } },
    requestAnimationFrame: (fn) => fn(), setTimeout: (fn) => fn(),
    localStorage: { getItem() { return null; } },
    document: { activeElement: null, body: mkEl("body"), getElementById: (id) => els[id] || null, createElement: mkEl, addEventListener() {} },
    addEventListener() {}, dispatchEvent() {},
    fetch: () => Promise.resolve({ ok: true, json: () => Promise.resolve(feed) })
  };
  ctx.window = ctx;
  vm.runInNewContext(reportsJs, ctx, { filename: "site/reports.js" });
  await ctx.SalishReports.ready;
  ctx.SalishReports.open({ days: 60 });
  assert.ok(els.crList && els.crList.hidden === false, "the list opens");
  return { list: els.crList, rows: strip(els.crList.querySelector(".cr-rows").innerHTML), raw: els.crList.querySelector(".cr-rows").innerHTML, ctx };
}

test("a shore sample prints its rate per interview, never per boat", async () => {
  const { rows } = await openList(FEED);
  assert.ok(rows.includes("Hoodsport Shore"), rows);
  assert.ok(rows.includes("12 anglers · 6 interviews · 1.3/interview"), rows);
  assert.ok(rows.includes("20 anglers · 11 interviews · 1.5/interview"), rows);
  assert.ok(rows.includes("1 angler · 1 interview · 0/interview"), rows);
  assert.equal(rows.includes("boat"), false, `nothing in the list says "boat": ${rows}`);
});

test("a boat ramp and a row without an interview count print as before", async () => {
  const { rows } = await openList(FEED);
  assert.ok(rows.includes("2 anglers · 1 interview · 0/interview"), rows);
  assert.ok(rows.includes("4 anglers2 Coho"), "an older feed row without interviews prints anglers, then its chips");
  assert.equal(rows.includes("4 anglers ·"), false);
  assert.ok(rows.includes("0.5fish/angler"), "fish per angler is unchanged");
});

test("the list defines fish per interview next to fish per angler", async () => {
  const { list } = await openList(FEED);
  const fine = strip(list.innerHTML);
  assert.ok(fine.includes("Fish per angler = fish counted ÷ anglers interviewed in that sample."), fine);
  assert.ok(fine.includes("Fish per interview = fish counted ÷ interviews (WDFW's \"# interviews (Boat or Shore)\")."), fine);
});

test("a rate's unit is its divisor's noun: one table for the counts a row carries", () => {
  const from = reportsJs.indexOf("var NOUN"), to = reportsJs.indexOf("function siteName");
  assert.ok(from > 0 && to > from, "reports.js keeps NOUN, count() and per() together");
  const ctx = {};
  vm.runInNewContext(reportsJs.slice(from, to) + "\nthis.out = { count, per };", ctx);
  const { count, per } = ctx.out;
  assert.equal(per("interviews"), "/interview");
  assert.equal(per("anglers"), "/angler");
  assert.equal(count(1, "interviews"), "1 interview");
  assert.equal(count(6, "interviews"), "6 interviews");
  assert.equal(count(1, "anglers"), "1 angler");
  assert.equal(count(12, "anglers"), "12 anglers");
  assert.throws(() => per("boats"), "there is no 'boats' count to divide by");
});

test("no shipped page or script labels a rate per boat", () => {
  const SKIP = new Set(["vendor", "tiles", "fonts", "emblems", "node_modules", "sw.js"]);
  const walk = (dir) => fs.readdirSync(dir, { withFileTypes: true }).flatMap((d) => {
    if (SKIP.has(d.name)) return [];
    const p = path.join(dir, d.name);
    return d.isDirectory() ? walk(p) : /\.(js|html)$/.test(d.name) ? [p] : [];
  });
  let n = 0;
  for (const f of walk(path.join(ROOT, "site"))) {
    n++;
    const s = fs.readFileSync(f, "utf8");
    assert.equal(/\/boat(?=[<"'])/g.test(s), false, `${path.relative(ROOT, f)} prints "/boat"`);
    // Derby entry fees (e.g. "$100 per boat") are fees, not creel catch rates.
    const creelScan = s.replace(/Entry fee<\/dt><dd>[^<]*\bper boat\b[^<]*<\/dd>/gi, "");
    assert.equal(/\bper boat\b/gi.test(creelScan), false, `${path.relative(ROOT, f)} prints "per boat"`);
  }
  assert.ok(n > 20, `walked ${n} files`);
});

test("the collector reads the dataset's boats column as interviews and names it", () => {
  const src = read("scripts/fetch_creel.py");
  assert.ok(src.includes('"interviews": interviews'), "the row's field is interviews");
  assert.ok(src.includes('count(r.get("boats"))'), "read from the dataset's boats column");
  assert.ok(src.includes("WDFW '# interviews (Boat or Shore)' (the dataset's boats column)"), "the feed says what the count is");
  assert.equal(/"boats"\s*:/.test(src), false, "the feed never writes a boats field");
});
