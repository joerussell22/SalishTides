// SW-FRESH-01 (nav.js): reload once when an old service worker hands control to a new one right after load.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";
const src = readFileSync(new URL("../site/nav.js", import.meta.url), "utf8");
const block = src.slice(src.indexOf("// SW-FRESH-01"));
function run({ controller = {}, elapsed = 1000, touched = false, seen = null }) {
  let handler = null, reloads = 0, now = 0;
  const store = new Map(seen ? [["st-sw-fresh", seen]] : []);
  const winL = {};
  const ctx = {
    navigator: { serviceWorker: { controller, addEventListener: (ev, fn) => { if (ev === "controllerchange") handler = fn; } } },
    window: { addEventListener: (ev, fn) => { winL[ev] = fn; } },
    sessionStorage: { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, v) },
    location: { reload: () => { reloads++; } },
    Date: { now: () => now },
  };
  vm.runInNewContext(block, ctx);
  if (!handler) return { reloads, registered: false };
  if (touched) winL.pointerdown();
  now = elapsed; handler(); handler();
  return { reloads, registered: true };
}
test("old worker hands over right after load: reload exactly once", () => {
  assert.equal(run({}).reloads, 1);
});
test("first-ever visit (no controller) never reloads", () => {
  assert.equal(run({ controller: null }).registered, false);
});
test("no reload once the visitor is using the page, late, or already reloaded this session", () => {
  assert.equal(run({ touched: true }).reloads, 0);
  assert.equal(run({ elapsed: 20000 }).reloads, 0);
  assert.equal(run({ seen: "1" }).reloads, 0);
});
test("sw.js untouched", () => {
  assert.ok(readFileSync(new URL("../site/sw.js", import.meta.url), "utf8").includes('const SHELL = "st-shell-__BUILD__";'));
});
