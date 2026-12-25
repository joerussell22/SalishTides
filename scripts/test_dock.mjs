// Zero-dependency unit tests for the Right Inspector dock (Run 3 lane Z1c, master design §4.4). Run: node --test scripts/test_dock.mjs
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import vm from "node:vm";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const read = (p) => fs.readFileSync(path.join(ROOT, "site", p), "utf8");

// dock.js in a sandbox with just enough of a page to boot it, flip the panels' hidden state, drag the handle and resize.
function dock(width, saved) {
  const mk = (id) => ({ id, hidden: true, attrs: {}, tabIndex: 0, listeners: {}, contains() { return false; }, style: { setProperty() {} },
    classList: { toggle() {}, add() {}, remove() {} }, setAttribute(k, v) { this.attrs[k] = String(v); }, getAttribute(k) { return this.attrs[k] ?? null; }, hasAttribute(k) { return k in this.attrs; },
    addEventListener(t, f) { (this.listeners[t] ||= []).push(f); } });
  const fire = (el, t, e = {}) => (el.listeners[t] || []).forEach((f) => f({ preventDefault() {}, ...e }));
  const panels = { card: mk("card"), layers: mk("layers") }, tabEls = ["recon", "layers"].map((pane) => Object.assign(mk(pane), { attrs: { "data-pane": pane } }));
  const gripEl = mk("rdock-h"), dockEl = Object.assign(mk("rdock"), { querySelector: () => gripEl, querySelectorAll: () => tabEls });
  const body = mk("body"), css = {}, store = new Map(Object.entries(saved || {})), observers = [];
  let cardSeen = false, layersOpens = [];
  const win = { innerWidth: width, listeners: {}, SalishDockHost: { hasCard: () => cardSeen, reopenCard() { panels.card.hidden = false; }, resizing() {}, reframe() {}, syncMax() {} }, SalishLayers: { setOpen(o) { layersOpens.push(o); panels.layers.hidden = !o; } },
    addEventListener(t, f) { (this.listeners[t] ||= []).push(f); } };
  const Observer = class { constructor(fn) { this.fn = fn; observers.push(this); } observe(el) { this.el = el; } };
  vm.runInNewContext(read("dock.js"), { window: win, MutationObserver: Observer, document: { body, documentElement: { style: { setProperty: (k, v) => { css[k] = v; } } }, getElementById: (id) => (id === "rdock" ? dockEl : id === "rdockReset" ? mk("rdockReset") : panels[id] || null), activeElement: body },
    localStorage: { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, v) }, setTimeout, clearTimeout, requestAnimationFrame: (f) => f(), getComputedStyle: () => ({ cursor: "col-resize" }) }, { filename: "site/dock.js" });
  return { win, dockEl, panels, gripEl, css, store, layersOpens, fire: (el, t, e) => fire(el, t, e), pick: () => { cardSeen = true; },
    flip: () => observers.filter((o) => o.el).forEach((o) => o.fn([{ target: o.el, attributeName: "hidden", oldValue: "" }])), // MutationObserver: every panel still un-hidden reports it
    sel: () => tabEls.map((b) => b.attrs["aria-selected"]), dis: () => tabEls.map((b) => b.attrs["aria-disabled"]), saved: () => JSON.parse(store.get("st_rdock_v1") || "null") };
}
const settle = () => new Promise((r) => setTimeout(r, 220)); // longer than the 150 ms save debounce

test("Z1c 1: map.html carries the dock before the two panels, its tab strip, Reset Dock and the width handle; dock.css stays on tokens and desktop-only", () => {
  const html = read("map.html"), css = read("dock.css");
  assert.ok(html.indexOf('id="rdock"') < html.indexOf('id="layers"') && html.indexOf('./dock.js') > html.indexOf('./app.js') && html.includes('href="./dock.css"'), "strip before the panels so Tab reads strip then panel; dock.css in the head; dock.js after app.js");
  assert.match(html, /<section id="rdock" class="rdock" hidden aria-label="Right inspector">/);
  assert.match(html, /<button type="button" class="rdock-tab" role="tab" data-pane="recon" aria-controls="card" aria-selected="false" aria-disabled="true" tabindex="-1">Recon brief<\/button>/);
  assert.match(html, /<button type="button" class="rdock-tab" role="tab" data-pane="layers" aria-controls="layers" aria-selected="false">Layers<\/button>/);
  assert.match(html, /id="rdockReset" aria-label="Reset dock width"/);
  assert.match(html, /<div class="rdock-h" role="separator" tabindex="0" aria-orientation="vertical" aria-label="Resize dock width" aria-valuemin="320" aria-valuemax="560"/);
  assert.ok(!/#[0-9a-f]{3,8}\b/i.test(css) && css.includes("@media (min-width:900px){") && css.includes("html body #layers > .st-resize-grip,html body #card > .st-resize-grip{display:none}"), "zero hex, nothing below 900 px, the panels' own grips give way to the dock's handle");
  assert.match(read("dock.js"), /W_MIN = 320, W_MAX = 560, VW = 0\.45/); // master design §4.4: 320–560 px, never more than 45vw
  assert.ok(read("app.js").includes("window.SalishDockHost = {") && read("app.js").includes("window.SalishDock.toggleMax();"), "app.js hands the dock its card hooks");
});

test("Z1c 1: a desktop boots on Layers inside the dock; a pick makes it Recon brief; closing the card returns the strip to Layers; the state is saved and st_layers_v2 follows", async () => {
  const d = dock(1440, null);
  d.panels.layers.hidden = false; d.fire(d.win, "load"); d.flip(); // app.js's own boot opens Layers first
  assert.deepEqual([d.sel(), d.dis()], [["false", "true"], ["true", "false"]]); assert.equal(d.css["--rdock-w"], "360px"); assert.equal(d.dockEl.hidden, false);
  d.pick(); d.panels.card.hidden = false; d.panels.layers.hidden = true; d.flip();
  assert.deepEqual([d.sel(), d.dis()], [["true", "false"], ["false", "false"]]);
  d.panels.card.hidden = true; d.panels.layers.hidden = false; d.flip();
  assert.deepEqual(d.sel(), ["false", "true"]);
  await settle();
  assert.deepEqual(d.saved(), { v: 1, w: 360, open: 1 }); assert.equal(d.store.get("st_layers_v2"), "1");
  d.panels.layers.hidden = true; d.flip();
  await settle();
  assert.deepEqual([d.sel(), d.saved()], [["false", "false"], { v: 1, w: 360, open: 0 }]); assert.equal(d.store.get("st_layers_v2"), "0"); // nothing up: the dock slides away
});

test("Z1c 1: the saved width clamps to 320–560 px and to 45vw, a bad value falls back to the default, a dock left closed stays closed, and a phone never shows it", () => {
  const wide = dock(1440, { st_rdock_v1: '{"v":1,"w":5000,"open":0}' });
  wide.panels.layers.hidden = false; wide.fire(wide.win, "load");
  assert.deepEqual([wide.css["--rdock-w"], wide.layersOpens], ["560px", [false]]); // boot closes the Layers app.js opened
  const narrow = dock(1000, { st_rdock_v1: '{"v":1,"w":900,"open":1}' });
  narrow.fire(narrow.win, "load");
  assert.equal(narrow.css["--rdock-w"], "450px"); // 45vw at 1000 px
  const bad = dock(1440, { st_rdock_v1: '{"v":1,"w":"wide","open":"no"}' });
  bad.panels.layers.hidden = false; bad.fire(bad.win, "load");
  assert.deepEqual([bad.css["--rdock-w"], bad.dockEl.hidden], ["360px", false]);
  const phone = dock(390, null);
  phone.panels.layers.hidden = false; phone.fire(phone.win, "load");
  assert.deepEqual([phone.win.SalishDock.width(), phone.dockEl.hidden, phone.css["--rdock-w"]], [0, true, undefined]);
  phone.win.innerWidth = 1440; phone.fire(phone.win, "resize"); // turned landscape
  assert.deepEqual([phone.win.SalishDock.width(), phone.dockEl.hidden], [360, false]);
});

test("Z1c 1: the handle drags the width, and its keys step 16 px (64 with Shift), jump to the limits, and reset", () => {
  const d = dock(1440, null);
  d.panels.layers.hidden = false; d.fire(d.win, "load");
  d.fire(d.gripEl, "pointerdown", { pointerId: 1, pointerType: "mouse", button: 0, clientX: 1000 });
  d.fire(d.gripEl, "pointermove", { pointerId: 1, clientX: 820 }); d.fire(d.gripEl, "pointerup", { pointerId: 1 });
  assert.equal(d.css["--rdock-w"], "540px");
  for (const [key, shiftKey, w] of [["ArrowRight", false, "524px"], ["ArrowLeft", true, "560px"], ["Home", false, "320px"], ["End", false, "560px"], ["Enter", false, "360px"]]) {
    d.fire(d.gripEl, "keydown", { key, shiftKey });
    assert.equal(d.css["--rdock-w"], w, key);
  }
  assert.deepEqual([d.gripEl.attrs["aria-valuenow"], d.gripEl.attrs["aria-valuemax"]], ["360", "560"]);
});
