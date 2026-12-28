// ZCODE on #209: in print, enterPrint() lists every URL a chapter cites inside its Sources block, but the
// "Sources (N)" summary kept the screen count, so paper undercounted. enterPrint() must set N to what prints and
// exitPrint() must put the screen text back. Runs site/book.js against a tiny fake DOM and fires beforeprint/afterprint.
// Run: node --test scripts/test_book_print_source_count.mjs
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
const ROOT = path.resolve(import.meta.dirname, "..");
const js = fs.readFileSync(path.join(ROOT, "site/book.js"), "utf8");
const html = fs.readFileSync(path.join(ROOT, "site/book.html"), "utf8");

function el(tag, attrs = {}, kids = []) {
  const e = { tag, attrs: { ...attrs }, kids: [], parent: null, nodeType: 1, open: false, textContent: attrs.text || "",
    getAttribute(k) { return k in this.attrs ? this.attrs[k] : null; }, setAttribute(k, v) { this.attrs[k] = String(v); },
    removeAttribute(k) { delete this.attrs[k]; }, appendChild(c) { c.parent = this; this.kids.push(c); return c; },
    remove() { if (this.parent) this.parent.kids = this.parent.kids.filter((k) => k !== this); this.parent = null; },
    get firstChild() { return this.kids[0] || null; },
    set href(v) { this.attrs.href = v; },
    closest(sel) { const cls = sel.replace(/^\./, ""); for (let p = this; p; p = p.parent) if ((p.attrs.class || "").split(" ").includes(cls)) return p; return null; },
    all() { return this.kids.flatMap((k) => (k.nodeType === 1 ? [k, ...k.all()] : [])); },
    querySelectorAll(sel) { return match(this.all(), sel); }, querySelector(sel) { return this.querySelectorAll(sel)[0] || null; } };
  kids.forEach((k) => e.appendChild(k));
  return e;
}
const txt = (v) => ({ nodeType: 3, nodeValue: v, parent: null });
const has = (e, c) => (e.attrs.class || "").split(" ").includes(c);
function match(list, sel) {
  const http = (e) => e.tag === "a" && /^http/.test(e.attrs.href || "");
  const f = {
    "details:not([open])": (e) => e.tag === "details" && !e.open,
    ".bk-ch": (e) => has(e, "bk-ch"),
    ".bk-src ul": (e) => e.tag === "ul" && !!e.parent && has(e.parent, "bk-src"),
    'a[href^="http"]': http,
    ".bk-src > summary": (e) => e.tag === "summary" && has(e.parent, "bk-src"),
    li: (e) => e.tag === "li",
    '.bk-spread a[href]:not([href^="http"])': (e) => e.tag === "a" && "href" in e.attrs && !http(e),
  }[sel];
  return f ? list.filter(f) : [];
}

function chapter() {
  const sum = el("summary"); sum.kids.push(txt("Sources (2) ")); sum.appendChild(el("span", { class: "bk-caret" }));
  const ul = el("ul", {}, [el("li", {}, [el("a", { href: "https://a.example/1" })]), el("li", {}, [el("a", { href: "https://a.example/2" })])]);
  const src = el("details", { class: "bk-src" }, [sum, ul]);
  const pill = el("a", { href: "https://b.example/pill", text: "Gear Rules ↗" });
  const dup = el("a", { href: "https://a.example/1", text: "dup" });
  return { ch: el("article", { class: "bk-ch" }, [el("header", {}, [pill, dup]), src]), sum, ul };
}

test("print Sources (N) counts the URLs enterPrint() lists, and afterprint restores the screen count", () => {
  const { ch, sum, ul } = chapter();
  const root = el("html", { "data-theme": "dark" }, [el("body", {}, [ch])]);
  const listeners = {};
  const doc = { documentElement: root, readyState: "complete", addEventListener() {},
    querySelectorAll: (s) => root.querySelectorAll(s), querySelector: (s) => root.querySelector(s),
    getElementById: () => null, createElement: (t) => el(t) };
  const frames = [];
  const win = { scrollX: 0, scrollY: 10509,
    scrollTo({ left, top }) { this.scrollX = left; this.scrollY = top; },
    requestAnimationFrame(fn) { frames.push(fn); },
    addEventListener: (k, fn) => { (listeners[k] = listeners[k] || []).push(fn); } };
  vm.runInNewContext(js, { window: win, document: doc, fetch: () => Promise.resolve({ ok: false }), Promise, setTimeout,
    MutationObserver: class { observe() {} }, console });
  assert.equal(sum.firstChild.nodeValue, "Sources (2) ");
  listeners.beforeprint.forEach((f) => f());
  assert.equal(ul.querySelectorAll("li").length, 3, "the pill URL is listed once; the duplicate is not");
  assert.equal(sum.firstChild.nodeValue, "Sources (3) ", "printed count matches the printed list");
  assert.equal(sum.kids.length, 2, "the caret span is kept");
  win.scrollY = 11140; // The print layout moved the reader.
  listeners.afterprint.forEach((f) => f());
  win.scrollY = 11000; // One more shift as screen layout returns.
  while (frames.length) frames.shift()();
  assert.equal(win.scrollY, 10509, "printing keeps the reader on the same line");
  assert.equal(ul.querySelectorAll("li").length, 2);
  assert.equal(sum.firstChild.nodeValue, "Sources (2) ", "screen count restored");
});

test("every Sources summary in book.html starts with a 'Sources (N)' text node that matches its list on screen", () => {
  const blocks = [...html.matchAll(/<details class="bk-src"><summary>Sources \((\d+)\)[^<]*(?:<span[^>]*>[^<]*<\/span>)?<\/summary><ul>([\s\S]*?)<\/ul><\/details>/g)];
  assert.ok(blocks.length >= 6, "one Sources block per chapter");
  for (const b of blocks) assert.equal(+b[1], (b[2].match(/<li>/g) || []).length, "screen count = listed sources");
});
