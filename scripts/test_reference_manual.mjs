// Field Book guard (GEMINI-GENERAL AO-035 §1, Joe OK 5:57 AM; reverses AO-034 §1's rename): the public name is "SalishTides Field Book",
// subtitled "Illustrated Reference Manual · Sections §1.0–§6.2". Every page's tab 3 reads "Field Book" and opens /book (from the map:
// book.html?from_map=1). No "Field Guide" / lower-case "Field book" in site/*.html|js. The manual keeps its stable § anchors
// (#sec-1-0 … #sec-6-2, #sec-a-0) beside its old #ch-* ids, and every Home chapter card opens one of them.
// Run: node --test scripts/test_reference_manual.mjs
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

const ROOT = path.resolve(import.meta.dirname, "..");
const read = (p) => fs.readFileSync(path.join(ROOT, p), "utf8");
const OLD = /field[\s-]*guide|field[\s-]*book(?<!Field Book)/i;

// Comments are for builders, not anglers: drop HTML comments, CSS/JS block comments and JS line comments (not "://" in URLs).
const stripHtml = (s) => s.replace(/<!--[\s\S]*?-->/g, "").replace(/\/\*[\s\S]*?\*\//g, "");
const stripJs = (s) => s.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:"'\\])\/\/[^\n]*/g, "$1");

test('the name is "Field Book" everywhere: no "Field Guide" or "Field book" in site/*.html|js, and every bar\'s tab 3 opens /book', () => {
  const files = fs.readdirSync(path.join(ROOT, "site")).filter((n) => /\.(html|js)$/.test(n) && n !== "sw.js");
  assert.ok(files.includes("book.html") && files.includes("index.html") && files.includes("nav.js"));
  for (const f of files) {
    const src = read("site/" + f), text = f.endsWith(".js") ? stripJs(src) : stripHtml(src);
    const m = text.match(OLD);
    assert.equal(m, null, `site/${f} shows "${m && m[0]}"`);
    if (/<header class="stnav/.test(src)) assert.match(src, /<li><a href="\.\/book\.html(\?from_map=1)?"( aria-current="page")?>Field Book<\/a><\/li>/, `site/${f} tab 3`);
  }
});

test("the book is titled SalishTides Field Book on screen, in the tab and in print, subtitled Illustrated Reference Manual", () => {
  const html = read("site/book.html");
  assert.match(html, /<title>SalishTides Field Book<\/title>/);
  assert.equal((html.match(/<h1[\s>]/g) || []).length, 1, "one h1");
  assert.match(html, /<h1 id="bkTitle">SalishTides Field Book<\/h1><p class="bk-subtitle">Illustrated Reference Manual · Sections §1\.0–§6\.2<\/p>/);
  assert.match(html, /<p class="bk-cover-title">SalishTides Field Book<\/p>/);
  assert.match(read("site/book-print.css"), /@bottom-left\{content:"SalishTides Field Book · /);
  assert.match(read("site/index.html"), /<a class="cta-sec" id="planBook" href="\.\/book\.html">Read Field Book<\/a>/);
  assert.match(read("site/book.js"), /from_map=1[\s\S]{0,400}"← Back to Map"/, "?from_map=1 shows ← Back to Map");
});

const SECS = [1, 2, 3, 4, 5, 6].flatMap((n) => [0, 1, 2].map((k) => `sec-${n}-${k}`)).concat("sec-a-0");
const CH = { 1: "ch-salt", 2: "ch-coast", 3: "ch-rivers", 4: "ch-lakes", 5: "ch-species", 6: "ch-rigs" };

test("§ section anchors exist once each, inside the right chapter, and the old #ch-* anchors still work", () => {
  const html = read("site/book.html");
  for (const id of SECS) assert.equal((html.match(new RegExp(`id="${id}"`, "g")) || []).length, 1, `#${id} exists once`);
  const ids = [...html.matchAll(/\sid="([^"]+)"/g)].map((m) => m[1]);
  assert.equal(new Set(ids).size, ids.length, "no duplicate ids");
  for (const [n, ch] of Object.entries(CH)) {
    assert.ok(ids.includes(ch), `#${ch} kept`);
    const a = html.indexOf(`id="${ch}"`), body = html.slice(a, html.indexOf("</article>", a));
    for (const k of [0, 1, 2]) assert.ok(body.includes(`id="sec-${n}-${k}"`), `#sec-${n}-${k} sits in #${ch}`);
    assert.ok(body.includes(`<span class="bk-sec">§${n}.0</span>`), `#${ch} is labelled §${n}.0`);
  }
  // §5.2 is the salmon ID table, §1.2 the shellfish dig table, §6.2 the knot table; §A the agency data & datum group.
  assert.match(html, /<details class="bk-ref" id="sec-5-2"><summary><span class="bk-sec">§5\.2<\/span> Reference table: P06 5-Species Salmon ID/);
  assert.match(html, /<details class="bk-ref" id="sec-1-2"><summary><span class="bk-sec">§1\.2<\/span> Reference table: P01 Intertidal Zones/);
  assert.match(html, /<details class="bk-ref" id="sec-6-2"><summary><span class="bk-sec">§6\.2<\/span> Reference table: P02 Flasher\/Hoochie &amp; P09 Knot Match/);
  assert.match(html, /<div class="bk-side-grp" id="sec-a-0"><p class="bk-eyebrow"><span class="bk-sec">§A<\/span> · Agency Data &amp; Datum<\/p>/);
  assert.match(read("site/book.js"), /function openSection\(\)[\s\S]*?d\.open = true/, "a § link into a closed reference table opens it");
});

test("every Home chapter card opens an existing Field Book section", () => {
  const home = read("site/index.html"), book = read("site/book.html");
  const sec = home.match(/<section class="chapters"[^>]*>([\s\S]*?)<\/section>/)[1];
  const cards = [...sec.matchAll(/<a class="chapter" href="([^"]+)" data-book-href="([^"]+)"/g)];
  assert.equal(cards.length, 3);
  for (const [, href, bookHref] of cards) {
    assert.equal(href, bookHref, "the card opens the section data-book-href names");
    const m = href.match(/^\.\/book\.html#(sec-[1-6a]-\d)$/);
    assert.ok(m, `${href} points into the Field Book`);
    assert.ok(book.includes(`id="${m[1]}"`), `${href} resolves to an anchor in book.html`);
  }
  // The other way in: TOC links to #ch-* and every in-page # link in book.html resolves.
  for (const [, id] of book.matchAll(/href="#([^"]+)"/g)) assert.ok(book.includes(`id="${id}"`), `book.html #${id} resolves`);
});

// CODEX-REVIEW #234, 1: on Home, pick Point Defiance, then click Read Field Book. It must open book.html?area=point-defiance,
// never /map, after the pick and again after Back (pageshow with the browser's restored form). The links are Home's own anchors,
// read from site/index.html, and the click follows the href the browser would follow. Failed on 8555931f (home.js rewrote #planBook to ./map).
test("Home: Point Defiance, then a click on Read Field Book opens book.html?area=point-defiance, after the pick and after Back", async () => {
  const vm = await import("node:vm");
  const html = read("site/index.html"), base = "https://example.test/", on = {};
  const anchor = (id, href) => {
    const el = { id, h: href, handlers: [], getAttribute(n) { return n === "href" ? this.h : n === "id" ? this.id : null; }, setAttribute(n, v) { if (n === "href") this.h = v; },
      addEventListener(t, f) { if (t === "click") this.handlers.push(f); },
      click() { // what a left click does: run the page's handlers, then follow the href unless one stopped it
        const e = { defaultPrevented: false, preventDefault() { this.defaultPrevented = true; }, target: this, button: 0 };
        this.handlers.forEach((f) => f(e));
        return e.defaultPrevented ? null : new URL(this.h, base);
      } };
    return el;
  };
  const authored = [...html.matchAll(/<a\b[^>]*\bid="([^"]+)"[^>]*\bhref="([^"]*)"|<a\b[^>]*\bhref="([^"]*)"[^>]*\bid="([^"]+)"/g)]
    .map((m) => [m[1] || m[4], m[2] != null ? m[2] : m[3]]);
  assert.ok(authored.some(([id, h]) => id === "planBook" && h === "./book.html"), "Home's #planBook is the Field Book CTA");
  const links = authored.map(([id, h]) => anchor(id, h)), byId = (id) => links.find((a) => a.id === id) || null;
  const opt = (value, def) => ({ value, defaultSelected: def });
  const select = (v, opts) => ({ value: v, get selectedOptions() { return [opts.find((o) => o.value === this.value) || opts[0]]; }, addEventListener(t, f) { if (t === "change") this.fire = f; } });
  const area = select("edmonds", [opt("edmonds", true), opt("point-defiance", false)]);
  const sel = { "#planMode": select("shore", [opt("shore", true)]), "#planTarget": select("coho", [opt("coho", true)]), "#planMonth": select("dec", [opt("dec", true)]), "#planArea": area };
  const form = { querySelector: (q) => sel[q] || null, querySelectorAll: () => [] };
  const sb = { console, URLSearchParams, URL, location: new URL(base), CustomEvent: class { constructor(n, o) { this.type = n; this.detail = o && o.detail; } },
    setTimeout: () => 0, setInterval: () => 0, Intl,
    document: { querySelector: (q) => (q === ".plan" ? form : q === "#planArea" ? area : q[0] === "#" ? byId(q.slice(1)) : null), querySelectorAll: (q) => (/^a/.test(q) ? links : []) } };
  sb.window = sb; sb.addEventListener = (n, f) => { (on[n] = on[n] || []).push(f); }; sb.dispatchEvent = () => {};
  vm.runInNewContext(read("site/home.js"), sb);
  const follow = () => byId("planBook").click();
  area.value = "point-defiance"; area.fire();
  let to = follow();
  assert.equal(to && to.pathname, "/book.html", "after the pick: " + (to && to.href));
  assert.equal(to.searchParams.get("area"), "point-defiance");
  // Back: the browser draws Home afresh from index.html and restores the form's pick without a change event, then fires pageshow.
  links.forEach((a) => { a.h = authored.find(([id]) => id === a.id)[1]; });
  (on.pageshow || []).forEach((f) => f({ persisted: true }));
  to = follow();
  assert.equal(to && to.pathname, "/book.html", "after Back: " + (to && to.href));
  assert.equal(to.searchParams.get("area"), "point-defiance");
  assert.equal(new URL(byId("planMap").h, base).pathname, "/map", "Open Live Map still opens the map");
});
