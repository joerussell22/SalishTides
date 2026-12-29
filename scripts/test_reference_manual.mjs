// Public Field Book branding, illustrated reading destinations and legacy reference links.
// Preserve the print manual and its section IDs alongside the illustrated reader.
// Run: node --test scripts/test_reference_manual.mjs
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

const ROOT = path.resolve(import.meta.dirname, "..");
const read = (p) => fs.readFileSync(path.join(ROOT, p), "utf8");
const NAMES = /field[\s-]*(?:guide|book)/gi;

// Comments are for builders, not anglers: drop HTML comments, CSS/JS block comments and JS line comments (not "://" in URLs).
const stripHtml = (s) => s.replace(/<!--[\s\S]*?-->/g, "").replace(/\/\*[\s\S]*?\*\//g, "");
const stripJs = (s) => s.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:"'\\])\/\/[^\n]*/g, "$1");

test('all public pages use Field Book consistently and the shared Book tab opens the reader', () => {
  assert.match(read("site/nav.js"), /primaryBook\.setAttribute\("href", "\.\/read\.html" \+ \(MAP \? "\?from_map=1" : ""\)\)/);
  const files = fs.readdirSync(path.join(ROOT, "site")).filter((n) => /\.(html|js)$/.test(n) && n !== "sw.js");
  assert.ok(files.includes("book.html") && files.includes("index.html") && files.includes("nav.js"));
  for (const f of files) {
    const src = read("site/" + f), text = f.endsWith(".js") ? stripJs(src) : stripHtml(src);
    const old = (text.match(NAMES) || []).filter(name => name !== "Field Book");
    assert.deepEqual(old, [], "site/" + f + " shows " + old.join(", "));
    if (!/<header class="stnav/.test(src)) continue;
    const href = f === "read.html" ? "./read.html" : f === "map.html" ? "./book.html?from_map=1" : "./book.html";
    const current = ["read.html", "book.html"].includes(f) ? ' aria-current="page"' : "";
    const header = src.match(/<header class="stnav[\s\S]*?<\/header>/)[0];
    assert.ok(header.includes('<li><a href="' + href + '"' + current + '>Book</a></li>'), "site/" + f + " Book tab");
  }
});

test("Salish Tides Field Book identifies the reference manual onscreen, in the tab and in print", () => {
  const html = read("site/book.html");
  assert.match(html, /<title>Salish Tides Field Book<\/title>/);
  assert.equal((html.match(/<h1[\s>]/g) || []).length, 1, "one h1");
  assert.match(html, /<h1 id="bkTitle">Salish Tides Field Book<\/h1><p class="bk-subtitle">Illustrated Reference Manual · Sections §1\.0–§6\.2 · Events · Charters · 25 Topics<\/p>/);
  assert.match(html, /<p class="bk-cover-title">SalishTides Field Book<\/p>/);
  assert.match(read("site/book-print.css"), /@bottom-left\{content:"SalishTides Field Book · /);
  assert.match(read("site/index.html"), /<a id="planBook" href="\.\/read\.html#ch-salt">Read the Field Book<\/a>/);
  assert.match(read("site/book.js"), /from_map=1[\s\S]+?bk\.textContent = "← Back to Map"/, "?from_map=1 shows ← Back to Map");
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
  assert.match(read("site/book.js"), /function openSection\(quiet\)[\s\S]*?d\.open = true/, "a § link into a closed reference table opens it");
});

test("every Home chapter card opens an existing Field Book section", () => {
  const home = read("site/index.html"), book = read("site/book.html"), reader = read("site/read.html");
  const sec = home.match(/<section class="chapters"[^>]*>([\s\S]*?)<\/section>/)[1];
  const cards = [...sec.matchAll(/<a class="chapter" href="([^"]+)" data-book-href="([^"]+)"/g)];
  assert.equal(cards.length, 3);
  for (const [, href, bookHref] of cards) {
    assert.equal(href, bookHref, "the card opens the section data-book-href names");
    const m = href.match(/^\.\/read\.html#(ch-(?:salt|rivers|rigs))$/);
    assert.ok(m, href + " points into the illustrated book");
    assert.ok(reader.includes('id="' + m[1] + '"'), href + " resolves in read.html");
  }
  const links = [...home.matchAll(/\shref="\.\/(read|book)\.html#([^"]+)"/g)];
  for (const [, file, id] of links) {
    const source = file === "book" ? book : reader;
    assert.equal(source.split('id="' + id + '"').length - 1, 1, file + ".html#" + id + " is unique and reachable");
  }
  const ids = file => new Set(links.filter(link => link[1] === file).map(link => link[2]));
  assert.deepEqual(ids("read"), new Set(Object.values(CH)), "all six lesson categories are reachable");
  assert.deepEqual(ids("book"), new Set(["ch-salt", "ch-coast", "ch-rivers", "ch-lakes", "ch-tackle", "ch-topics"]));
  // The other way in: TOC links to #ch-* and every in-page # link in book.html resolves.
  for (const [, id] of book.matchAll(/href="#([^"]+)"/g)) assert.ok(book.includes(`id="${id}"`), `book.html #${id} resolves`);
});
