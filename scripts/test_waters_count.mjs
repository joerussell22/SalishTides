// Guard (ZCODE-SCRUB-R2-A, tracking issue #203): the Layers panel's "Rivers & lakes" row printed "53 WA waters" as a
// constant in site/waters.js, a copy of waters.json's count that nothing kept true (the feed is 53 today; the next water
// added would leave the page saying 53). The count is now the feed's, written in when it loads, and no number is printed
// when the feed cannot be read.
// Run: node --test scripts/test_waters_count.mjs
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import vm from "node:vm";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const watersJs = fs.readFileSync(path.join(ROOT, "site/waters.js"), "utf8");

// A document with only what waters.js touches at start: elements appear as they are asked for, and every one made is kept.
function page(answer) {
  const byId = {}, made = [];
  const el = () => {
    const e = { className: "", innerHTML: "", textContent: "", disabled: false, checked: false, style: {}, found: {},
      classList: { add() {}, remove() {}, toggle() {}, contains: () => false }, setAttribute() {}, addEventListener() {},
      appendChild(c) { return c; }, insertBefore(c) { return c; },
      querySelector: (sel) => (e.found[sel] ||= el()), querySelectorAll: () => [] };
    made.push(e);
    return e;
  };
  const built = () => made.some((e) => /id="wSub"/.test(e.innerHTML));
  // "layers" is the panel; an id inside the row exists once the row has been built, as in a page.
  const document = { getElementById: (id) => id === "layers" ? panel : built() ? (byId[id] ||= el()) : null, createElement: el, querySelector: () => null, querySelectorAll: () => [], body: el(), addEventListener() {} };
  const panel = el();
  const ctx = { document, console, Promise, Array, Object, JSON, Math, Date, Error, String, Number,
    setTimeout, clearTimeout, fetch: (url) => (url.endsWith("waters.json") ? answer : Promise.resolve({ ok: false })) };
  ctx.window = ctx; ctx.addEventListener = () => {};
  vm.runInNewContext(watersJs, ctx, { filename: "site/waters.js" });
  const row = () => { const r = made.find((e) => /id="wSub"/.test(e.innerHTML)); assert.ok(r, "the row is built for the Layers panel"); return r.innerHTML; };
  return { byId, row };
}
const feed = (n) => Promise.resolve({ ok: true, json: () => Promise.resolve({ generated_utc: "2026-12-26T04:00:00Z", count: n, run_count: 400,
  waters: Array.from({ length: n }, (_, i) => ({ id: "w" + i, name: "Water " + i, type: "lake", lat: 47.5, lon: -122.3, runs: [], species: [] })) }) });
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

test("the row prints the feed's count when waters.json loads", async () => {
  const p = page(feed(61));
  await wait(20);
  assert.equal(p.byId.wSub.textContent, "61 WA waters · WDFW · USGS");
  assert.match(p.row(), /<small id="wSub">WA waters · WDFW · USGS<\/small>/, "the row is built without a number");
});

test("no number is printed before the feed loads, or when it cannot be read", async () => {
  const never = page(new Promise(() => {})); // the feed never answers
  await wait(10);
  assert.doesNotMatch(never.row(), /\d+ WA waters/, "the row carries no number of its own");

  const failed = page(Promise.reject(new Error("offline")));
  await wait(20);
  assert.doesNotMatch(failed.row(), /\d+ WA waters/, "a feed that cannot be read leaves no count behind");
  assert.equal(failed.byId.wLayer.disabled, true);
});

test("no copy of the count is kept in the page code", () => {
  assert.doesNotMatch(watersJs, /\d+ WA waters/, "the count is the feed's, not a number written in the source");
  assert.match(watersJs, /if \(sb\) sb\.textContent = d\.waters\.length \+ " WA waters · WDFW · USGS";/);
});
