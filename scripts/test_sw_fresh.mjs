// SW-FRESH-01 (nav.js): reload once when an old service worker hands control to a new one right after load.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";
const src = readFileSync(new URL("../site/nav.js", import.meta.url), "utf8");
const start = src.indexOf("// SW-FRESH-01");
const end = src.indexOf("\n})();", start);
assert.ok(start >= 0 && end > start, "service worker handover block is present");
const block = src.slice(start, end + "\n})();".length);
const OLD = { id: "old" }, NEW = { id: "new" };
const field = (tagName, extra = {}) => ({ tagName, isContentEditable: false, ...extra });
const PLAIN = field("DIV"), SEARCH = field("INPUT", { type: "search" });
// One document in a tab. `store` is the tab's sessionStorage, shared across documents. `events` run before the handover:
// [type, target]. `handover` is [ms after navigation, controller after the change], or null for none.
function doc(store, { controller = OLD, events = [], active = PLAIN, handover = [1000, NEW], twice = true } = {}) {
  let handler = null, reloads = 0, now = 0;
  const winL = {}, sw = { controller, addEventListener: (ev, fn) => { if (ev === "controllerchange") handler = fn; } };
  const ctx = {
    navigator: { serviceWorker: sw },
    window: { addEventListener: (ev, fn) => { (winL[ev] = winL[ev] || []).push(fn); } },
    document: { activeElement: active },
    performance: { now: () => now },
    sessionStorage: { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, v) },
    location: { reload: () => { reloads++; } },
  };
  vm.runInNewContext(block, ctx);
  for (const [type, target] of events) (winL[type] || []).forEach((fn) => fn({ type, target }));
  if (handler && handover) { now = handover[0]; sw.controller = handover[1]; handler(); if (twice) handler(); }
  return { reloads, registered: !!handler };
}
const tab = (...docs) => { const store = new Map(); return docs.map((d) => doc(store, d).reloads); };

test("old worker hands over right after load: reload exactly once, even on duplicate events", () => {
  assert.deepEqual(tab({}), [1]);
});
test("first-ever visit (no controller) registers nothing and never reloads", () => {
  assert.equal(doc(new Map(), { controller: null }).registered, false);
});
test("no replacement controller (null, or the same worker) never reloads and keeps the tab's reload", () => {
  assert.deepEqual(tab({ handover: [1000, null] }, {}), [0, 1]);
  assert.deepEqual(tab({ handover: [1000, OLD] }, {}), [0, 1]);
});
test("each gesture suppresses the reload", () => {
  for (const ev of ["pointerdown", "keydown", "wheel", "touchstart"]) assert.deepEqual(tab({ events: [[ev, PLAIN]] }), [0], ev);
});
test("a skipped reload does not use up the tab's one reload (two documents, shared storage)", () => {
  assert.deepEqual(tab({ events: [["keydown", PLAIN]] }, {}), [0, 1]);
  assert.deepEqual(tab({ handover: [15001, NEW] }, {}), [0, 1]);
  assert.deepEqual(tab({ events: [["input", SEARCH]] }, {}), [0, 1]);
});
test("an actual reload is spent once per tab", () => {
  assert.deepEqual(tab({}, {}), [1, 0]);
  assert.deepEqual(tab({ handover: [1000, NEW] }, { handover: null }, {}), [1, 0, 0]);
});
test("active edits are never interrupted: dictation-style input, IME composition, focus into a field", () => {
  assert.deepEqual(tab({ events: [["input", SEARCH]] }), [0], "input with no key or pointer event");
  assert.deepEqual(tab({ events: [["compositionstart", SEARCH]] }), [0]);
  assert.deepEqual(tab({ events: [["focusin", field("TEXTAREA")]] }), [0]);
  assert.deepEqual(tab({ events: [["input", field("DIV", { isContentEditable: true })]] }), [0], "contenteditable");
  assert.deepEqual(tab({ events: [["focusin", field("SELECT")]] }), [0]);
});
test("focus moving onto a non-editable element is not an edit", () => {
  assert.deepEqual(tab({ events: [["focusin", field("A")], ["focusin", field("BUTTON")]] }), [1]);
});
test("map Search (./map#search): discover.js opens and focuses the field; an editable activeElement at handover blocks", () => {
  const ds = readFileSync(new URL("../site/discover.js", import.meta.url), "utf8");
  assert.match(ds, /<input type="search"/);
  assert.match(ds, /ui && ui\.input\.focus\(\)/);
  assert.deepEqual(tab({ active: SEARCH }, {}), [0, 1], "focused search, no events seen (focus came before nav.js listened)");
  assert.deepEqual(tab({ events: [["focusin", SEARCH], ["input", SEARCH]] }), [0]);
});
test("click-only activation of More preserves both the interaction and the next clean reload", () => {
  assert.deepEqual(tab({ events: [["click", field("BUTTON")]] }, {}), [0, 1]);
});
test("the service worker keeps its deploy-time shell stamp", () => {
  assert.ok(readFileSync(new URL("../site/sw.js", import.meta.url), "utf8").includes('const SHELL = "st-shell-__BUILD__";'));
});

test("a warm HTTP cache cannot seed a new shell with old shared files, including offline", async () => {
  const origin = "https://site.test", handlers = {}, saved = new Map(), modes = [];
  const cache = {
    match: async key => saved.get(key.url || key)?.clone(),
    put: async (key, response) => saved.set(key.url || key, response)
  };
  let offline = false;
  vm.runInNewContext(readFileSync(new URL("../site/sw.js", import.meta.url), "utf8"), {
    self: { location: origin + "/sw.js", addEventListener: (name, cb) => { handlers[name] = cb; } },
    location: { origin }, URL, Response, caches: { open: async () => cache, match: cache.match },
    fetch: async (req, init) => {
      if (offline) throw Error("offline");
      modes.push(init?.cache);
      return new Response(init?.cache === "reload" ? "new" : "old");
    }
  });
  async function get(path, headers) {
    let answer;
    handlers.fetch({ request: new Request(origin + path, { headers }), respondWith: p => { answer = p; } });
    return (await answer).text();
  }
  const files = ["/map?area=edmonds", "/nav.js", "/nav.css", "/book.html"];
  for (const path of files) assert.equal(await get(path), "new", path);
  offline = true;
  for (const path of files) assert.equal(await get(path), "new", path);
  offline = false;
  await get("/other.bin");
  await get("/partial.js", { Range: "bytes=0-12" });
  assert.deepEqual(modes, ["reload", "reload", "reload", "reload", undefined, undefined]);
});
