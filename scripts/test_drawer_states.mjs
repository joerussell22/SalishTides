// Zero-dependency tests for Run 2 Lane 10b: card/drawer retries & online recovery.
// Run: node --test scripts/test_drawer_states.mjs
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import vm from "node:vm";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const read = (p) => fs.readFileSync(path.join(ROOT, p), "utf8");
const appJs = read("site/app.js");
const reportsJs = read("site/reports.js");
const rigsJs = read("site/rigs.js");
const speciesJs = read("site/species.js");
const runsJs = read("site/runs.js");
const borderJs = read("site/border.js");

test("app.js NO DATA Back to now uses SalishTime.set(null) and scopes click handler to [data-st-nodata]", () => {
  assert.ok(appJs.includes("No NOAA current prediction is loaded for this station right now."));
  assert.ok(appJs.includes('data-st-nodata="1"'));
  assert.ok(appJs.includes('closest("[data-st-nodata] [data-st-retry]")'));
  assert.ok(appJs.includes("window.SalishTime.set(null)"));
  assert.equal(appJs.includes("SalishTime.reset"), false, "SalishTime has no reset() method");
  assert.ok(appJs.includes('addEventListener("salish:online"'));
});

test("reports/rigs/species/runs/border recover from failures and keep §25 copy", () => {
  assert.equal(reportsJs.includes("<small>Loading…</small>"), false, "no stuck Loading… before details load");
  assert.ok(reportsJs.includes("WDFW creel reports ↗"));
  assert.ok(reportsJs.includes('addEventListener("salish:online"'));
  assert.ok(rigsJs.includes("loadFailed = true;"));
  assert.ok(speciesJs.includes("Species guide unavailable right now"));
  assert.ok(runsJs.includes('addEventListener("salish:online"'));
  assert.ok(borderJs.includes("Planning only — not for navigation."));
  assert.equal(borderJs.includes("Display only, not for navigation."), false);
});

test("reports.js offline -> salish:online auto-recovery -> tap opens Latest catch reports", async () => {
  const listeners = {}, els = {};
  const mkEl = (tag) => {
    const el = {
      tagName: tag.toUpperCase(), id: "", className: "", hidden: false, disabled: false, textContent: "", _ev: {},
      classList: { s: new Set(), add(c) { this.s.add(c); }, remove(c) { this.s.delete(c); }, contains(c) { return this.s.has(c); }, toggle(c, on) { if (on) this.s.add(c); else this.s.delete(c); } },
      setAttribute() {}, focus() {}, appendChild(c) { if (c.id) els[c.id] = c; if (c.className === "cr-list") els.crList = c; return c; },
      insertBefore(c) { return this.appendChild(c); },
      addEventListener(t, fn) { (this._ev[t] = this._ev[t] || []).push(fn); },
      querySelector(sel) {
        if (sel === "small") return (this._sm = this._sm || mkEl("small"));
        if (sel === ".cr-seg" || sel === ".cr-sp" || sel === ".cr-rows") return (this._q = this._q || {})[sel] || (this._q[sel] = mkEl("div"));
        return mkEl("div");
      },
      querySelectorAll() { return []; }
    };
    return el;
  };
  els.sheet = mkEl("aside");
  let failNext = true;
  const sample = {
    status: "ok", days: 30, latest_date: "2026-12-19", note: "Raw WDFW creel",
    source_url: "https://wdfw.wa.gov/", dataset_url: "https://data.wa.gov/",
    species: ["coho"], sites: { S1: { name: "Edmonds", area: "9", places: [] } },
    rows: [{ date: "2026-12-19", site: "S1", area: "9", anglers: 4, catch: { coho: 2 } }]
  };
  const ctx = {
    window: null, console, Date, Math, Array, Object, Promise, Set, JSON, Error, Intl,
    CustomEvent: class { constructor(t, o) { this.type = t; this.detail = o && o.detail; } },
    requestAnimationFrame: (fn) => fn(), setTimeout: (fn) => fn(),
    localStorage: { getItem() { return null; } },
    document: {
      activeElement: null, body: mkEl("body"), documentElement: mkEl("html"),
      getElementById: (id) => els[id] || null,
      createElement: mkEl, addEventListener() {}
    },
    addEventListener(t, fn) { (listeners[t] = listeners[t] || []).push(fn); },
    dispatchEvent(ev) { (listeners[ev.type] || []).forEach((fn) => fn(ev)); },
    fetch: () => failNext ? Promise.reject(new Error("offline")) : Promise.resolve({ ok: true, json: () => Promise.resolve(sample) })
  };
  ctx.window = ctx;
  // reports.js reads the app's one clock (time.js); hold it on Dec 24, five days after the sample.
  vm.runInNewContext(read("site/time.js"), ctx, { filename: "site/time.js" });
  ctx.SalishTime.set(Date.UTC(2026, 11, 25, 4, 0, 0));
  vm.runInNewContext(reportsJs, ctx, { filename: "site/reports.js" });
  await new Promise((r) => setTimeout(r, 20));
  assert.equal(els.crBtn.disabled, false);
  assert.ok(els.crBtn.querySelector("small").textContent.includes("tap to retry"));

  failNext = false;
  ctx.dispatchEvent({ type: "salish:online" });
  await new Promise((r) => setTimeout(r, 20));
  assert.equal(els.crBtn.disabled, false);
  assert.ok(els.crBtn.querySelector("small").textContent.includes("Dec 19"));

  (els.crBtn._ev.click || []).forEach((fn) => fn());
  await new Promise((r) => setTimeout(r, 20));
  assert.ok(els.crList && els.crList.hidden === false, "tapping #crBtn after salish:online recovery must open Latest catch reports");
});
