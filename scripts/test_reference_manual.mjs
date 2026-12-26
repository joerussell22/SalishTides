// Reference Manual guard (GEMINI-GENERAL AO-034 §1; Joe: "we can always reference the reference manual.. not a field guide feel to it").
// /book is the SalishTides Reference Manual: no user-visible "Field Book" / "Field Guide" is left in site/*.html|js, the manual carries
// stable § section anchors (#sec-1-0 … #sec-6-2, #sec-a-0) beside its old #ch-* ids, and every Home chapter card opens one of them.
// Run: node --test scripts/test_reference_manual.mjs
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

const ROOT = path.resolve(import.meta.dirname, "..");
const read = (p) => fs.readFileSync(path.join(ROOT, p), "utf8");
const OLD = /field[\s-]*(book|guide)/i;

// Comments are for builders, not anglers: drop HTML comments, CSS/JS block comments and JS line comments (not "://" in URLs).
const stripHtml = (s) => s.replace(/<!--[\s\S]*?-->/g, "").replace(/\/\*[\s\S]*?\*\//g, "");
const stripJs = (s) => s.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:"'\\])\/\/[^\n]*/g, "$1");

test('no user-visible "Field Book" / "Field Guide" in site/*.html or site/*.js', () => {
  const files = fs.readdirSync(path.join(ROOT, "site")).filter((n) => /\.(html|js)$/.test(n) && n !== "sw.js");
  assert.ok(files.includes("book.html") && files.includes("index.html") && files.includes("nav.js"));
  for (const f of files) {
    const src = read("site/" + f), text = f.endsWith(".js") ? stripJs(src) : stripHtml(src);
    const m = text.match(OLD);
    assert.equal(m, null, `site/${f} still shows "${m && m[0]}"`);
  }
});

test("the manual is titled SalishTides Reference Manual on screen, in the tab and in print", () => {
  const html = read("site/book.html");
  assert.match(html, /<title>SalishTides Reference Manual<\/title>/);
  assert.equal((html.match(/<h1[\s>]/g) || []).length, 1, "one h1");
  assert.match(html, /<h1 id="bkTitle">SalishTides Reference Manual<\/h1><p class="bk-subtitle">Washington Marine &amp; Freshwater Technical Reference · Sections §1\.0–§6\.0<\/p>/);
  assert.match(html, /<p class="bk-cover-title">SalishTides Reference Manual<\/p>/);
  assert.match(read("site/book-print.css"), /@bottom-left\{content:"SalishTides Reference Manual · /);
  assert.match(read("site/index.html"), /<a class="cta-sec" id="planBook" href="\.\/book\.html">Open Reference Manual<\/a>/);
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

test("every Home chapter card opens an existing Reference Manual section", () => {
  const home = read("site/index.html"), book = read("site/book.html");
  const sec = home.match(/<section class="chapters"[^>]*>([\s\S]*?)<\/section>/)[1];
  const cards = [...sec.matchAll(/<a class="chapter" href="([^"]+)" data-book-href="([^"]+)"/g)];
  assert.equal(cards.length, 3);
  for (const [, href, bookHref] of cards) {
    assert.equal(href, bookHref, "the card opens the section data-book-href names");
    const m = href.match(/^\.\/book\.html#(sec-[1-6a]-\d)$/);
    assert.ok(m, `${href} points into the Reference Manual`);
    assert.ok(book.includes(`id="${m[1]}"`), `${href} resolves to an anchor in book.html`);
  }
  // The other way in: TOC links to #ch-* and every in-page # link in book.html resolves.
  for (const [, id] of book.matchAll(/href="#([^"]+)"/g)) assert.ok(book.includes(`id="${id}"`), `book.html #${id} resolves`);
});
