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
  vm.runInNewContext(read("site/derbies.js"), sb);
  return sb.window.SalishDerbies;
}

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
