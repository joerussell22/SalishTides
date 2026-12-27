// Field Book labels must lead to the matching interactive guide, even before add-ons load.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import vm from "node:vm";

const read = file => readFileSync(new URL("../site/" + file, import.meta.url), "utf8");
const links = [...read("book.html").matchAll(/<a\b[^>]*href="([^"]+)"[^>]*>(.*?)<\/a>/gs)];
const nav = read("nav.js");
const start = nav.indexOf("function deepLink()");
const end = nav.indexOf("if (document.readyState", start);
assert.ok(start >= 0 && end > start);
const handler = new vm.Script(nav.slice(start, end) + "\ndeepLink();", { filename: "site/nav.js" });

function open(hash, delayed = false) {
  const calls = [], pending = [], location = { hash };
  const button = label => ({ click: () => calls.push(label) });
  const window = { SalishSheet: {}, SalishSpecies: {}, SalishSearch: {} };
  const rigs = { open: () => calls.push("rigs") };
  if (!delayed) window.SalishRigs = rigs;
  handler.runInNewContext({
    window, location, water: button("water"), fish: button("fish"),
    document: { getElementById: id => id === "searchBtn" ? button("search") : null },
    setTimeout: fn => pending.push(fn)
  });
  return { calls, location, ready() {
    window.SalishRigs = rigs;
    for (const retry of pending.splice(0)) retry();
  } };
}

test("both rig catalog links and both fish guide links open their own guide", () => {
  for (const [label, target] of [[/Interactive Rigs &amp; Knots/, "rigs"], [/Interactive Fish Guide/, "fish"]]) {
    const group = links.filter(([, , name]) => label.test(name));
    assert.equal(group.length, 2);
    for (const [, href, name] of group) {
      assert.equal(href, "./map#" + target, name);
      assert.deepEqual(open(href.slice(href.indexOf("#"))).calls, [target], name);
    }
  }
});

test("a delayed rig catalog opens once and respects a changed destination", () => {
  const same = open("#rigs", true), left = open("#rigs", true);
  assert.deepEqual(same.calls, []);
  left.location.hash = "#search";
  same.ready();
  left.ready();
  assert.deepEqual(same.calls, ["rigs"]);
  assert.deepEqual(left.calls, []);
});

test("existing map shortcuts retain their destinations", () => {
  for (const name of ["water", "search", "fish"]) assert.deepEqual(open("#" + name).calls, [name]);
  assert.deepEqual(open("#map=11/47.63/-122.26").calls, []);
});
