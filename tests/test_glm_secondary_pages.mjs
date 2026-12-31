import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { runInNewContext } from "node:vm";

const read = name => readFileSync(new URL("../site/" + name, import.meta.url), "utf8");

function events() {
  const listeners = {};
  return {
    addEventListener(name, fn) { (listeners[name] ||= []).push(fn); },
    emit(name, event = {}) { (listeners[name] || []).forEach(fn => fn(event)); },
  };
}

test("A full trip opens on the chosen water and lesson even when defaults are untouched", () => {
  const link = () => ({
    setAttribute(name, value) { this[name] = value; },
    get hash() { return new URL(this.href, "https://example.org/").hash; },
  });
  const select = value => ({ ...events(), value, selectedOptions: [{ textContent: value }], selectedIndex: 8 });
  const view = {
    planMode: select("shore"), planArea: select("edmonds"), planTarget: select("coho"),
    planMonth: select("sep"), planBook: link(), tripRules: {}, tripHealth: {},
    tripMap: link(), showPlan: { ...events(), setAttribute() {} }, tripResult: { hidden: true },
    tripTitle: {}, tripTiming: {}, tripNote: {}
  };
  view.planArea.querySelector = () => true;
  const form = { querySelector: q => view[q.slice(1)], querySelectorAll: () => [] };
  const document = {
    ...events(), querySelector: q => q === ".plan" ? form : null,
    querySelectorAll: () => [], getElementById: key => view[key]
  };
  const location = new URL("https://example.org/guide/?lat=47.001&lon=-122.123#wp=private");
  const window = {
    ...events(), document,
    SalishPlan: {
      get: () => ({ mode: "shore", area: "edmonds", month: "sep", target: "coho", skill: "weekend" }),
      sync() {}, url: url => url,
    }
  };
  const context = { window, document, location, history: {}, URL, URLSearchParams,
    fetch: async () => ({ ok: true, json: async () => ({ runs: [] }) }) };
  runInNewContext(read("home.js"), context);
  runInNewContext(read("home-trip.js"), context);
  document.emit("DOMContentLoaded");
  view.showPlan.emit("click");
  assert.equal(view.tripResult.hidden, false);
  assert.equal(view.planBook.hash, "#ch-salt");
  for (const ref of [view.planBook, view.tripMap]) {
    const url = new URL(ref.href, location);
    assert.deepEqual(Object.fromEntries(url.searchParams), {
      mode: "shore", target: "coho", month: "sep", area: "edmonds", activity: "shore",
    });
    assert.doesNotMatch(url.href, /private|lat=|lon=/);
  }
  for (const [mode, target, lesson, activity] of [
    ["boat", "coho", "rigs", "boat"], ["pier", "chinook", "salt", "shore"],
    ["shore", "steelhead", "rivers", "shore"], ["boat", "walleye", "lakes", "boat"],
    ["clam-beach", "shellfish", "salt", "clam"]
  ]) {
    view.planMode.value = mode;
    view.planTarget.value = target;
    view.planArea.value = "kingston";
    window.emit("salish:plan");
    assert.equal(view.planBook.hash, "#ch-" + lesson);
    const chart = new URL(view.tripMap.href, location), book = new URL(view.planBook.href, location);
    assert.equal(chart.searchParams.get("activity"), activity);
    assert.equal(chart.searchParams.get("area"), "kingston");
    assert.equal(book.search, chart.search);
  }
});

test("Home Water works from the chart index without a predictions feed", async () => {
  const node = () => ({
    ...events(), children: [], appendChild(x) { this.children.push(x); },
    add(x) { this.appendChild(x); }, tBodies: [{ children: [] }]
  });
  const nodes = {};
  const document = { getElementById: id => nodes[id] ||= node(), createElement: node };
  const window = { ...events(), document };
  const values = new Map();
  const localStorage = { getItem: k => values.get(k), setItem: (k, v) => values.set(k, v) };
  const requests = [];
  const fetch = async url => {
    requests.push(url);
    return { ok: true, json: async () => ({
      available_feeds: [], search: [
        ["lake-stevens", "Lake Stevens", "water", null, "lake", 48.01, -122.07],
        ["empty", "Missing coordinates", "water", null, "river", null, null]
      ]
    }) };
  };
  class Option { constructor(label, value) { this.label = label; this.value = value; } }
  runInNewContext(read("my-water.js"), { window, document, localStorage, fetch, Option });
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(requests, ["./data/boot.json"]);
  const menu = nodes.mwHome;
  assert.equal(menu.disabled, false);
  assert.equal(menu.children.length, 2);
  assert.equal(menu.children[1].label, "Lakes");
  menu.value = menu.children[1].children[0].value;
  menu.emit("change");
  assert.deepEqual(JSON.parse(values.get("st_home_water")), {
    id: "water-lake-stevens", name: "Lake Stevens", lat: 48.01, lon: -122.07
  });
  localStorage.setItem = () => { throw new Error("Storage unavailable"); };
  menu.value = "";
  menu.emit("change");
  assert.equal(menu.value, "water-lake-stevens");
  assert.match(nodes.mwHomeNote.textContent, /Could not save/);
});

test("The Dock empty state offers a report link and keeps review tooling out of visible copy", () => {
  const window = {};
  runInNewContext(read("community.js"), { window });
  const target = {};
  window.SalishDock.renderReports(target, { reports: [] }, "Rivers");
  const visible = html => html.replace(/<!--[\s\S]*?-->/g, "").replace(/<[^>]+>/g, "");
  assert.match(target.innerHTML, /href="#report"/);
  assert.match(visible(target.innerHTML), /for Rivers/);
  assert.doesNotMatch(visible(target.innerHTML + read("community.html")), /import_dock|--approve|repo datasets|client-side|localStorage|\$0 extra/i);
});
