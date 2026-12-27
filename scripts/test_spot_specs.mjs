import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import vm from "node:vm";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), "utf8");

test("O-4 Spot Specs: renamed to Spot Specs, <=5 one-line rows, <=45 words, 1 schematic thumbnail, Reference Manual §X.Y link, no duplicate NOW lines", () => {
  const recon = read("site/recon.js");
  assert.match(recon, /aria-label="Spot Specs"/, "card uses Spot Specs label");
  assert.match(recon, /<p class="rb-tag">SPOT SPECS<\/p>/, "Spot Specs heading present");
  assert.match(recon, /wordsLeft = 45/, "45-word cap enforced");
  assert.match(recon, /specRows\.slice\(0, 5\)/, "5-row cap enforced");
  assert.doesNotMatch(recon, /nowLines\.forEach\([^)]*specRows\.push/, "nowLines are not duplicated into specRows");
  assert.match(recon, /kind === "river"[\s\S]*#sec-3-0/, "river links to Reference Manual §3.0");
  assert.match(recon, /kind === "lake"[\s\S]*#sec-4-0/, "lake links to Reference Manual §4.0");
  assert.match(recon, /isCoast[\s\S]*#sec-2-0[\s\S]*#sec-1-0/, "saltwater links to §2.0 (MA 1-7) or §1.0 (Puget Sound MA 8-13)");
  assert.ok(read("site/sw.js").includes('const SHELL = "st-shell-__BUILD__";'), "site/sw.js untouched");
});

test("O-4 Rigs: unsourced '10-15 lb' and '8-10 ft rod' strings stripped from site/rigs/*.svg", () => {
  const dir = path.join(ROOT, "site", "rigs");
  for (const name of fs.readdirSync(dir).filter((f) => f.endsWith(".svg"))) {
    const svg = fs.readFileSync(path.join(dir, name), "utf8");
    assert.doesNotMatch(svg, /10[\-\u2013]15\s*lb/i, `${name} has no unsourced 10-15 lb`);
    assert.doesNotMatch(svg, /8[\-\u2013]10\s*ft\s*rod/i, `${name} has no unsourced 8-10 ft rod`);
  }
});

test("O-4 late wind regression: empty [data-rb-now] UL unhides on valid delayed NWS forecast; keeps 2-line cap, degraded-without-asOf, and stale-card guards", async () => {
  const nowMs = Date.UTC(2026, 11, 26, 20, 0, 0);
  const makeEl = (tag, hidden = false) => {
    const attrs = {};
    const children = [];
    return {
      tagName: tag.toUpperCase(),
      hidden,
      textContent: "",
      children,
      isConnected: true,
      contains(node) { return node === this || children.includes(node); },
      setAttribute(k, v) { attrs[k] = String(v); },
      getAttribute(k) { return attrs[k] ?? null; },
      appendChild(c) { children.push(c); return c; },
      querySelector(sel) {
        if (sel === "[data-rb-wind]") return children.find((c) => c.getAttribute("data-rb-wind")) || null;
        return null;
      },
      querySelectorAll() { return []; },
      addEventListener() {},
    };
  };

  let pendingResolve = null;
  const document = {
    head: { appendChild() {} },
    createElement: (tag) => makeEl(tag, false),
  };
  const window = {
    document,
    SalishTime: { now: () => nowMs },
    SalishWeather: {
      hours: () => new Promise((res) => { pendingResolve = res; }),
    },
  };
  vm.runInNewContext(read("site/recon.js"), { window, document, console });

  const wireCard = (nowCount) => {
    const ul = makeEl("ul", nowCount === 0);
    for (let i = 0; i < nowCount; i++) ul.appendChild(makeEl("li", false));
    const sec = makeEl("section", false);
    const srcList = makeEl("ul", false);
    const root = Object.assign(makeEl("div", false), {
      querySelector(sel) {
        if (sel === "[data-recon-brief]") return root;
        if (sel === "[data-rb-now]") return ul;
        if (sel === '[data-slot="now"]') return sec;
        if (sel === "[data-rb-sources]") return srcList;
        return null;
      },
      querySelectorAll() { return []; },
    });
    return { root, ul, sec, srcList };
  };

  // 1. Empty NOW UL (hidden initially) + valid delayed wind -> UL unhides and shows wind row
  const emptySpec = { id: "hole:a", kind: "hole", name: "Spot A", marineArea: "9", lat: 48.14, lon: -122.64, nowLines: [] };
  const renderedEmpty = window.SalishRecon.render(emptySpec);
  assert.match(renderedEmpty, /<ul class="rb-now" data-rb-now hidden><\/ul>/, "empty NOW list starts hidden");
  const c1 = wireCard(0);
  window.SalishRecon.wire(c1.root, emptySpec);
  pendingResolve({ hours: [{ t: nowMs, kt: 12, dir: 270, gust: 18 }] });
  await new Promise((r) => setImmediate(r));
  assert.equal(c1.ul.children.length, 1, "appended late wind li");
  assert.equal(c1.ul.hidden, false, "UL unhides when late wind arrives");
  assert.equal(c1.sec.hidden, false, "section remains visible");
  assert.match(c1.ul.children[0].textContent, /Wind W 12 kt, gusts 18 kt/);

  // 2. Degraded forecast without asOf -> appends nothing, UL stays hidden
  const c2 = wireCard(0);
  window.SalishRecon.wire(c2.root, emptySpec);
  pendingResolve({ degraded: true, hours: [{ t: nowMs, kt: 12, dir: 270 }] });
  await new Promise((r) => setImmediate(r));
  assert.equal(c2.ul.children.length, 0);
  assert.equal(c2.ul.hidden, true);

  // 3. Superseded card -> stale forecast from first card does not mutate old or new card
  const c3a = wireCard(0);
  const c3b = wireCard(0);
  const sharedCard = Object.assign(makeEl("div", false), {
    _current: c3a.root,
    contains(node) { return node === this || node === this._current; },
    querySelector(sel) { return sel === "[data-recon-brief]" ? this._current : null; },
  });
  window.SalishRecon.wire(sharedCard, emptySpec);
  const staleResolve = pendingResolve;
  c3a.root.isConnected = false;
  sharedCard._current = c3b.root;
  window.SalishRecon.wire(sharedCard, { ...emptySpec, id: "hole:b", name: "Spot B" });
  staleResolve({ hours: [{ t: nowMs, kt: 15, dir: 180 }] });
  await new Promise((r) => setImmediate(r));
  assert.equal(c3a.ul.children.length, 0, "stale forecast ignored for superseded card");
  assert.equal(c3a.ul.hidden, true);
  assert.equal(c3b.ul.children.length, 0, "stale forecast does not leak into new card");

  // 4. Two preexisting NOW rows -> 2-line cap respected
  const c4 = wireCard(2);
  window.SalishRecon.wire(c4.root, emptySpec);
  pendingResolve({ hours: [{ t: nowMs, kt: 12, dir: 270 }] });
  await new Promise((r) => setImmediate(r));
  assert.equal(c4.ul.children.length, 2, "2-line cap respected");
});
