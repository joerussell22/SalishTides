// Guard (NAV-AUDIT, Joe 6:06 PM "lots of errors in fish guide"): on a 390 px iPhone the Fish guide header is 110 px tall
// (the subtitle wraps to three lines) but the species tabs stuck at a hard-coded 82 px, so the tab row slid half under the
// header and covered the first line of every section while scrolling. Rigs & knots had the same hard-coded 79 px.
// The fix measures the header and writes its height to a CSS custom property. Run: node --test scripts/test_nav_sticky_offsets.mjs
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import vm from "node:vm";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const read = (p) => fs.readFileSync(path.join(ROOT, "site", p), "utf8");

test("sticky rows under a panel header read the measured header height, not a fixed pixel offset", () => {
  const species = read("species.js"), css = read("app.css");
  assert.match(species, /\.spf \.sp-tabs\{position:sticky;top:var\(--spf-top-h,/, "Fish guide tabs stick at the measured header height");
  assert.match(css, /\.rg-seg\{position:sticky;top:var\(--rg-top-h,/, "Rigs & knots Kind row sticks at the measured header height");
  assert.match(css, /\.rg-split\.has-parts>\.rg-fig\{[^}]*position:sticky;top:calc\(var\(--rg-top-h,79px\) \+ 9px\)/, "the sticky rig drawing clears the measured header");
  assert.equal(/\.rg-fig\{[^}]*position:sticky;top:\d+px/.test(css), false, "no sticky rig drawing goes back to a fixed pixel offset");
  assert.equal(/\.rg-seg\{top:\d+px\}/.test(css), false, "the desktop Rigs & knots override reads the measured height too");
  // no other sticky row in these panels may go back to a bare env()+px offset
  for (const [name, src] of [["species.js", species], ["app.css", css]]) {
    for (const m of src.matchAll(/(\.spf[^{]*|\.rg-[^{]*)\{[^}]*position:sticky;top:calc\(env\(safe-area-inset-top\) \+ \d+px\)/g)) {
      assert.fail(`${name}: ${m[1]} sticks at a fixed offset under a header whose height varies`);
    }
  }
  assert.match(species, /pinBelow\(full\.querySelector\("\.spf-top"\), inner, "--spf-top-h"\)/, "the Fish guide measures its header");
  assert.match(read("rigs.js"), /pinBelow\(el\.querySelector\("\.rg-top"\), ui\.inner, "--rg-top-h"\)/, "Rigs & knots measures its header");
});

test("SalishFetch.pinBelow writes the header height and follows resizes", () => {
  const listeners = {}, observed = [];
  class RO { constructor(fn) { this.fn = fn; } observe(el) { observed.push([el, this.fn]); } }
  const win = { addEventListener: (k, f) => { (listeners[k] = listeners[k] || []).push(f); }, dispatchEvent() {}, ResizeObserver: RO, navigator: { onLine: true } };
  const doc = { addEventListener() {}, createElement: () => ({ style: {}, setAttribute() {}, classList: { add() {}, remove() {}, toggle() {} } }), body: { appendChild() {} }, readyState: "complete", getElementById: () => null, querySelector: () => null };
  const ctx = { window: win, document: doc, ResizeObserver: RO, navigator: win.navigator, console, setTimeout, clearTimeout, Event: class {}, CustomEvent: class {}, fetch: () => Promise.reject(new Error("no net")) };
  win.window = win; win.document = doc;
  vm.createContext(ctx);
  vm.runInContext(read("fetch.js"), ctx);
  const pin = win.SalishFetch && win.SalishFetch.pinBelow;
  assert.equal(typeof pin, "function", "SalishFetch exposes pinBelow");
  let h = 110.17;
  const header = { getBoundingClientRect: () => ({ height: h }) };
  const props = {};
  const host = { style: { setProperty: (k, v) => { props[k] = v; } } };
  pin(header, host, "--spf-top-h");
  assert.equal(props["--spf-top-h"], "110.17px", "phone header height is written at once");
  assert.equal(observed.length, 1, "the header is watched for size changes");
  h = 78.3; observed[0][1]();
  assert.equal(props["--spf-top-h"], "78.3px", "a resize (desktop, rotation, font load) updates the offset");
  h = 0; observed[0][1]();
  assert.equal(props["--spf-top-h"], "78.3px", "a hidden header (0 px) keeps the last good offset");
  pin(null, host, "--x"); pin(header, null, "--x"); // missing pieces are a no-op, not a crash
});
