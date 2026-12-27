import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
import { test } from "node:test";
import { runInNewContext } from "node:vm";

const read = (path) => readFileSync(new URL("../site/" + path, import.meta.url), "utf8");
const evaluate = (name, env) => runInNewContext(read(name), env);
function element() {
  const listeners = {}, classes = new Set(), children = {};
  return {
    listeners, hidden: true, dataset: {}, style: {}, innerHTML: "", textContent: "",
    addEventListener(name, f) { listeners[name] = f; },
    querySelector(q) { return children[q] || (children[q] = element()); },
    classList: { add: (v) => classes.add(v), remove: (v) => classes.delete(v), contains: (v) => classes.has(v) },
    setAttribute() {}, focus() {}, appendChild() {}, contains() { return false; }
  };
}
function harness() {
  const cards = [], document = {
    createElement: element, head: element(), body: element(), getElementById: () => null,
    querySelector: () => null, addEventListener() {}, activeElement: null
  };
  const window = { addEventListener() {}, SalishOpenCard() {}, SalishRecon: { open(spec, coords) { cards.push({ spec, coords }); } } };
  const env = { window, document, requestAnimationFrame: (f) => f(), setTimeout: (f) => f() };
  evaluate("water-profiles.js", env);
  return { window, document, cards, env, profiles: window.SalishWaterProfiles };
}
const ids = (h, q, filter) => Array.from(h.profiles.search(q, filter), (p) => p.id);

test("species and geography use locally sourced matches", () => {
  const h = harness();
  assert.deepEqual(ids(h, "Eastern Washington channel catfish"), ["moses-lake", "liberty-lake", "i-82-pond-6", "banks-lake"]);
  assert.deepEqual(ids(h, "Seattle channel catfish"), ["green-lake-king"]);
  assert.deepEqual(ids(h, "Angle Lake smallmouth bass"), []);
  assert.deepEqual(ids(h, "Green Lake crappie"), []);
  assert.deepEqual(ids(h, "triploid"), ["franklin-roosevelt-lake"]);
  assert.deepEqual(ids(h, "white sturgeon"), ["franklin-roosevelt-lake"]);
  assert.deepEqual(ids(h, "halibut"), []);
  assert.deepEqual(ids(h, "Angle Lake", ["bass"]), ["angle-lake"]);
  assert.deepEqual(ids(h, "Angle Lake", ["steelhead"]), []);
  assert.equal(ids(h, "bagre de canal").length, 5);
  assert.equal(ids(h, "panfish").length, 8);
  assert.deepEqual(ids(h, ""), []);
});

test("fish names cannot borrow words from other species or geography", () => {
  const h = harness(), provider = h.window.SalishSearchPending[0];
  for (const q of ["lake trout", "Eastern Washington lake trout", "Lake Dolloff brown trout", "white perch", "Lake Roosevelt triploid sturgeon"]) {
    assert.deepEqual(ids(h, q), [], q);
    assert.equal(provider.search(q).length, 0, q);
  }
  assert.deepEqual(ids(h, "", ["lake-trout"]), []);
  assert.deepEqual(ids(h, "brown trout"), ["liberty-lake", "green-lake-king", "franklin-roosevelt-lake"]);
  assert.deepEqual(ids(h, "lake whitefish"), ["moses-lake", "banks-lake", "franklin-roosevelt-lake"]);
});

test("location names and prefixes do not supply a missing fish modifier", () => {
  const h = harness(), provider = h.window.SalishSearchPending[0];
  for (const q of ["green sunfish", "Green Lake green sunfish", "sea trout", "SeaTac sea trout", "green sunf", "SEA-TROUT", "lake trout"]) {
    assert.deepEqual(ids(h, q), [], q);
    assert.equal(provider.search(q).length, 0, q);
  }
  for (const q of ["Green Lake", "Green Lake trout", "Green Lake pumpkinseed sunfish", "Seattle sunfish"]) {
    assert.deepEqual(ids(h, q), ["green-lake-king"], q);
    assert.equal(provider.search(q)[0].title, "Green Lake (King County)", q);
  }
  assert.deepEqual(ids(h, "SeaTac trout"), ["angle-lake"]);
});

test("shared water search requires evidence for the entire species", () => {
  const { matchesWater } = harness().profiles;
  const match = (q, fish) => matchesWater(q, ["Baker Lake"], ["lake", "King County"], fish);
  assert.equal(match("lake trout", ["Rainbow trout"]), false);
  assert.equal(match("cutthroat trout", ["Trout"]), false);
  assert.equal(match("smallmouth bass", ["Bass"]), false);
  assert.equal(match("green sunfish", ["Green sturgeon", "Pumpkinseed sunfish"]), false);
  assert.equal(matchesWater("white salmon", ["Salmon River"], [], ["White sturgeon"]), false);
  const drano = "Drano Lake (Little White Salmon mouth)";
  assert.equal(matchesWater(drano, [drano], ["lake"], ["Chinook"]), true);
  assert.equal(matchesWater("Drano Lake white salmon", [drano], ["lake"], ["Chinook"]), false);
  assert.equal(match("Baker Lake trout", ["Rainbow trout"]), true);
  assert.equal(match("King County trout", ["Rainbow trout"]), true);
  assert.equal(matchesWater("lake trout", ["Lake Chelan"], ["lake"], ["Lake trout"]), true);
  assert.equal(matchesWater("green sunfish", ["Green Lake"], [], ["Green sunfish"]), true);
  assert.equal(matchesWater("", [], [], []), true);
});

test("water names, partial words and local aliases still narrow a single listing", () => {
  const h = harness();
  assert.deepEqual(ids(h, "Green Lake trout"), ["green-lake-king"]);
  assert.deepEqual(ids(h, "Lake Dolloff trout"), ["lake-dolloff"]);
  assert.deepEqual(ids(h, "Ang La larg ba"), ["angle-lake"]);
  assert.deepEqual(ids(h, "Moses Lake chan cat"), ["moses-lake"]);
  assert.deepEqual(ids(h, "SeaTac panfish"), ["angle-lake"]);
  assert.deepEqual(ids(h, "Buena Pond bagre de canal"), ["i-82-pond-6"]);
  assert.deepEqual(ids(h, "Banks Lake lobina boca pequeña"), ["banks-lake"]);
  assert.deepEqual(ids(h, "Angle Lake lobina boca pequeña"), []);
  assert.deepEqual(ids(h, "Lake Roosevelt triploid rainbow"), ["franklin-roosevelt-lake"]);
});

test("global discovery opens the sourced profile, with coverage limits and no marine catch hydration", () => {
  const h = harness(), provider = h.window.SalishSearchPending[0];
  assert.equal(provider.name, "Agency lake profiles");
  provider.search("white sturgeon")[0].action();
  const { spec, coords } = h.cards[0];
  assert.deepEqual(Array.from(coords), [-118.172461, 47.901889]);
  assert.match(spec.answer, /Water-center map point, not an access point/);
  assert.match(spec.when.banner.text, /Special sturgeon rules/);
  assert.equal(Object.keys(spec.stockedCreel).length, 0);
  assert.equal(spec.marineArea, undefined);
  let removed = false;
  spec.onWire({ querySelector: () => ({ remove: () => { removed = true; } }) });
  assert.equal(removed, true);
  evaluate("recon.js", h.env);
  const html = h.window.SalishRecon.render(spec);
  assert.match(html, /White sturgeon/);
  assert.match(html, /triploid rainbow trout/);
  assert.match(html, /reference checked 2026-12-26/);
  assert.match(html, /Fish-consumption advisories/);
  assert.match(html, /data-slot="now" hidden/);
  assert.match(html, /data-slot="stocked" hidden/);
  assert.match(html, /https:\/\/wdfw\.wa\.gov\/fishing\/regulations\/emergency-rules/);
});

test("all profile references are distinct and open at agency water centers", () => {
  const h = harness();
  const rows = h.profiles.search("Washington");
  assert.equal(rows.length, 8);
  assert.equal(new Set(Array.from(rows, p => p.id)).size, 8);
  for (const p of rows) {
    assert.equal(p.url, "https://wdfw.wa.gov/fishing/locations/lowland-lakes/" + p.id);
    h.profiles.open(p.id);
    const { spec, coords } = h.cards[h.cards.length - 1];
    assert.equal(coords[0], spec.lon);
    assert.equal(coords[1], spec.lat);
    assert.ok(spec.lon < -116 && spec.lon > -125 && spec.lat > 45 && spec.lat < 50);
    assert.ok(p.shore);
    assert.equal(p.checked, "2026-12-26");
  }
});

test("Rivers & Lakes existing panel lists and opens profiles without fabricating calendar runs", async () => {
  const h = harness(), { window, document } = h;
  let panel;
  document.body.appendChild = (el) => { panel = el; };
  window.fetchOnce = async (path) => {
    if (path.includes("stocking")) return { status: "ok", waters: [] };
    return { waters: [{ id: "generic-bass", name: "Example Lake", region: "King County", type: "lake", species: ["bass"], runs: [] }] };
  };
  evaluate("waters.js", h.env);
  await window.SalishWaters.ready;
  window.SalishWaters.open();
  const input = panel.querySelector("input"), list = panel.querySelector(".wl-list");
  input.value = "smallmouth bass";
  input.listeners.input();
  assert.match(list.innerHTML, /Agency lake profiles/);
  assert.doesNotMatch(list.innerHTML, /Example Lake/);
  for (const q of ["green sunfish", "Green Lake green sunfish", "sea trout", "lake trout", "Lake Dolloff brown trout", "white perch"]) {
    input.value = q;
    input.listeners.input();
    assert.doesNotMatch(list.innerHTML, /data-profile=/, q);
  }
  for (const q of ["Green Lake", "Green Lake trout", "Green Lake pumpkinseed sunfish"]) {
    input.value = q;
    input.listeners.input();
    assert.match(list.innerHTML, /data-profile="green-lake-king"/, q);
  }
  input.value = "Seattle channel catfish";
  input.listeners.input();
  assert.match(list.innerHTML, /data-profile="green-lake-king"/);
  assert.doesNotMatch(list.innerHTML, /No rivers or lakes match/);
  const button = element();
  button.tagName = "BUTTON";
  button.dataset.profile = "green-lake-king";
  panel.listeners.click({ target: { closest: () => button } });
  assert.equal(h.cards[0].spec.name, "Green Lake (King County)");
  assert.equal(panel.hidden, true);
  assert.equal(window.SalishWaters.waters().length, 1);
});

test("loader registers source profiles ahead of the existing search and water consumers", () => {
  const loader = read("loader.js");
  assert.ok(loader.indexOf('"./water-profiles.js"') >= 0);
  assert.ok(loader.indexOf('"./water-profiles.js"') < loader.indexOf('"./waters.js"'));
  assert.ok(loader.indexOf('"./water-profiles.js"') < loader.indexOf('"./discover.js"'));
});

test("the Rivers & Lakes panel keeps a species query within one calendar run", async () => {
  const h = harness(), { window, document } = h;
  let panel;
  document.body.appendChild = el => { panel = el; };
  const lake = (id, name, entries) => ({
    id, name, type: "lake", region: "Washington",
    species: entries.map(([species]) => species),
    runs: entries.map(([species, name]) => ({ species, name, months: [] }))
  });
  const waters = [
    lake("baker", "Baker Lake", [["trout", "Rainbow trout"], ["bass", "Largemouth bass"]]),
    lake("chelan", "Lake Chelan", [["lake-trout", "Mackinaw"], ["trout", "Rainbow & cutthroat"]]),
    lake("banks", "Banks Lake", [["trout", "Rainbow trout"], ["bass", "Smallmouth bass"]])
  ];
  window.fetchOnce = async path => ({ waters: path.includes("stocking") ? [] : waters });
  evaluate("waters.js", h.env);
  await window.SalishWaters.ready;
  window.SalishWaters.open();
  const input = panel.querySelector("input"), list = panel.querySelector(".wl-list");
  function calendars(q) {
    input.value = q;
    input.listeners.input();
    return Array.from(list.innerHTML.matchAll(/class="wl-row" data-water="([^"]+)"/g), m => m[1]).sort();
  }
  assert.deepEqual(calendars("lake trout"), ["chelan"]);
  assert.deepEqual(calendars("cutthroat trout"), ["chelan"]);
  assert.deepEqual(calendars("mackinaw"), ["chelan"]);
  assert.deepEqual(calendars("Baker Lake trout"), ["baker"]);
  assert.deepEqual(calendars("Baker Lake lake trout"), []);
  assert.deepEqual(calendars("smallmouth bass"), ["banks"]);
  assert.deepEqual(calendars("rainbow bass"), []);
  assert.deepEqual(calendars("rainbow trout"), ["baker", "banks", "chelan"]);
  delete window.SalishWaterProfiles;
  assert.deepEqual(calendars("Baker Lake"), ["baker"]);
  assert.deepEqual(calendars("lake trout"), ["chelan"]);
});
