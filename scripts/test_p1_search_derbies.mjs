// AO-035 Release P1: grouped Search (Places · Lessons · Species · Events) and derbies split
// into Confirmed / Awaiting dates / Archive. Run: node --test scripts/test_p1_search_derbies.mjs
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import vm from "node:vm";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const read = (p) => fs.readFileSync(path.join(ROOT, p), "utf8");

const sm = {};
vm.runInNewContext(read("site/search-match.js"), { window: sm });
const SM = sm.SalishSearchMatch;

const hit = (title) => () => [{ title, action() {} }];
const none = () => [];

test("Search groups run in the order Places · Lessons · Species · Events", () => {
  assert.deepEqual(Array.from(SM.GROUPS), ["Places", "Lessons", "Species", "Events"]);
});

test("every provider discover.js and hotspots.js register lands in the right group", () => {
  const want = {
    "My waypoints": "Places", "WDFW rules": "Species", "Current stations": "Places", "Marine areas": "Places",
    "Hotspots & named holes": "Places", "Places": "Places", "Rivers & lakes": "Places", "Stocked lakes": "Places",
    "Fish": "Species", "Run calendar": "Species", "Field Book": "Lessons", "Rigs & knots": "Lessons", "Derbies": "Events"
  };
  const src = read("site/discover.js") + read("site/hotspots.js");
  const registered = [...src.matchAll(/(?:register\(\{\s*|\n\s*)name: "([^"]+)", rank:/g)].map((m) => m[1]);
  assert.deepEqual([...registered].sort(), Object.keys(want).sort(), "provider list changed: update the group table");
  for (const name of registered) assert.equal(SM.group(name), want[name], name);
});

test("groupResults orders groups, keeps provider rank inside a group and hides empty groups", () => {
  const providers = [
    { name: "WDFW rules", search: hit("Crab seasons") },
    { name: "Places", search: hit("Edmonds Pier") },
    { name: "Derbies", search: hit("Edmonds Coho Derby") },
    { name: "Fish", search: hit("Coho salmon") },
    { name: "Rigs & knots", search: none },
    { name: "Hotspots & named holes", search: hit("Edmonds Oil Dock") },
    { name: "Broken", search() { throw new Error("x"); } }
  ];
  const out = JSON.parse(JSON.stringify(SM.groupResults(providers, "edmonds")));
  assert.deepEqual(out.map((g) => g.group), ["Places", "Species", "Events"], "Lessons has no match so it is not drawn");
  assert.deepEqual(out[0].lists.map((l) => l.name), ["Places", "Hotspots & named holes"]);
  assert.deepEqual(out[1].lists.map((l) => l.name), ["WDFW rules", "Fish"]);
  assert.equal(out[0].lists[1].key, "5", "key is the provider index so Show all expands the right list");
  assert.equal(SM.groupResults(providers.slice(4, 5), "x").length, 0);
});

test("the search sheet draws group headings, not one heading per provider", () => {
  const src = read("site/discover.js");
  assert.match(src, /SM\.groupResults\(providers, q\)/);
  assert.match(src, /<section class="ds-grp" data-group="/);
  assert.doesNotMatch(src, /'<h3 class="ds-h">' \+ esc\(p\.name\)/);
  assert.match(src, /"\.\/book\.html#ch-" \+ c\[0\]/);
  for (const ch of ["salt", "coast", "rivers", "lakes", "species", "rigs"]) {
    assert.match(read("site/book.html"), new RegExp(`id="ch-${ch}"`), `Field Book result #ch-${ch} must exist`);
  }
});

function loadDerbies() {
  const sb = { window: {}, document: { getElementById: () => null }, localStorage: { getItem: () => null } };
  vm.runInNewContext(read("site/search-match.js") + "\n" + read("site/derbies.js"), sb);
  return sb.window.SalishDerbies;
}
const DERBIES = JSON.parse(read("site/data/derbies/derbies.json"));

// A bare stub DOM: enough for discover.js to open its search sheet and draw results into a string.
function stubEl(seen) {
  const e = { innerHTML: "", value: "", style: {}, classList: { add() {}, remove() {}, toggle() {}, contains: () => false },
    setAttribute() {}, getAttribute: () => null, addEventListener() {}, querySelector: () => stubEl(seen), querySelectorAll: () => [],
    appendChild() {}, remove() {}, focus() {}, closest: () => null };
  seen.push(e);
  return e;
}
async function searchHtml(q, isoNow) {
  const seen = [], win = { addEventListener() {}, innerWidth: 390, open() {} };
  const RealDate = Date;
  const ctx = vm.createContext({ window: win, console, setTimeout, clearTimeout, setInterval: () => 0, clearInterval() {}, requestAnimationFrame() {},
    Event: function () {}, location: { href: "" }, localStorage: { getItem: () => null, setItem() {} },
    document: { readyState: "loading", addEventListener() {}, createElement: () => stubEl(seen), body: stubEl(seen), querySelector: () => null, querySelectorAll: () => [] },
    fetch: (u) => Promise.resolve(/derbies\.json$/.test(u) ? { ok: true, json: () => Promise.resolve(DERBIES) } : { ok: false }),
    Date: isoNow ? class extends RealDate { constructor(...a) { if (a.length) super(...a); else super(isoNow); } } : RealDate });
  vm.runInContext(read("site/search-match.js") + "\n" + read("site/discover.js"), ctx);
  win.SalishSearch.open(q);
  await new Promise((r) => setTimeout(r, 20));
  return { html: seen.map((e) => e.innerHTML).filter((x) => /ds-grp/.test(x)).pop() || "", ctx };
}

test("searching derby keeps every match reachable through Show all (more than 10)", async () => {
  const { html } = await searchHtml("derby");
  const listed = DERBIES.filter((d) => d.id !== "nw-salmon-derby-series").length;
  assert.ok(listed > 10);
  assert.match(html, new RegExp(`Show all ${listed} · Derbies`));
});

test("search and the calendar share one derby classifier, across a year boundary", async () => {
  const { section } = loadDerbies();
  const brewster = DERBIES.find((d) => d.id === "brewster-king-salmon-derby");
  assert.equal(section(brewster), sm.SalishSearchMatch.derbySection(brewster));
  const now = (await searchHtml("brewster")).html, later = (await searchHtml("brewster", "2028-03-01T20:00:00Z")).html;
  assert.match(now, /Derby · Confirmed · July 30 - August 1, 2027/);
  assert.match(later, /Derby · Archive · July 30 - August 1, 2027/, "simulated 2028: search archives it, as the calendar does");
  assert.equal(section(brewster, 2028), "archive");
});

test("an awaiting derby's published date is labelled as past dates, not shown as the coming one", async () => {
  const { html } = await searchHtml("edmonds coho");
  assert.match(html, /Derby · Awaiting dates · past dates \(2026\): September 12, 2026/);
  assert.doesNotMatch(html, /Awaiting dates · September 12, 2026/);
  assert.match(read("site/discover.js"), /"\.\/derbies\.html#derby-" \+ encodeURIComponent\(d\.id\)/);
});

test("arriving at derbies.html#derby-<id> reveals that card, opening the Archive fold", async () => {
  const calls = [], card = { setAttribute() {}, scrollIntoView: () => calls.push("scroll"), focus: () => calls.push("focus") };
  const fold = { open: false, contains: (x) => x === card }, els = { pastFold: fold };
  const el = (id) => els[id] || (els[id] = { textContent: "", innerHTML: "", value: "", setAttribute() {}, appendChild() {}, onclick: null, onchange: null });
  const win = {};
  const ctx = { window: win, location: { hash: "#derby-dawg-derby" }, localStorage: { getItem: () => null, setItem() {} },
    document: { getElementById: el, addEventListener() {}, createElement: () => ({}), querySelectorAll: () => [],
      querySelector: (sel) => (sel === '[data-derby-id="dawg-derby"]' ? card : null) },
    fetch: (u) => Promise.resolve({ ok: true, json: () => Promise.resolve(/derbies\.json$/.test(u) ? DERBIES : /winners/.test(u) ? [] : { state_records: [] }) }) };
  vm.runInNewContext(read("site/search-match.js") + "\n" + read("site/derbies.js"), ctx);
  await new Promise((r) => setTimeout(r, 20));
  assert.equal(fold.open, true, "Dawg Derby lives in Archive, so the fold opens");
  assert.deepEqual(calls, ["scroll", "focus"]);
  assert.match(el("pastList").innerHTML, /data-derby-id="dawg-derby"/);
});

test("derbies split into Confirmed / Awaiting dates / Archive from the data's own status and year", () => {
  const { section } = loadDerbies();
  assert.equal(typeof section, "function");
  const all = JSON.parse(read("site/data/derbies/derbies.json"));
  const by = (id) => all.find((d) => d.id === id);
  assert.equal(section(by("brewster-king-salmon-derby"), 2026), "confirmed");
  assert.equal(section(by("everett-coho-derby"), 2026), "awaiting");
  assert.equal(section(by("sclckj-kokanee-shootout"), 2026), "awaiting", "a date worked out from a rule is not a confirmed date");
  assert.equal(section(by("king-of-the-reach"), 2026), "archive");
  assert.equal(section(by("brewster-king-salmon-derby"), 2028), "archive", "a confirmed season that has gone by is archived");
  const count = (k) => all.filter((d) => section(d, 2026) === k).length;
  assert.deepEqual([count("confirmed"), count("awaiting"), count("archive")], [6, 21, 18]);
  for (const d of all.filter((x) => section(x, 2026) === "confirmed")) assert.ok(d.year >= 2026 && /confirmed$/.test(d.status), d.id);
});

test("derbies page labels the three sections", () => {
  const js = read("site/derbies.js"), html = read("site/derbies.html");
  assert.match(js, /\["confirmed", "Confirmed"\], \["awaiting", "Awaiting dates"\]/);
  assert.match(js, /"Archive · past or discontinued derbies \("/);
  assert.match(html, /aria-label="Archive"/);
  assert.doesNotMatch(html, /Month-by-month derby calendar/);
});
