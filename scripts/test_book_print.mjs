// Field Book print edition guard (book.html / book-print.css / book.js): "I want that in a printable visual book" (Joe).
// The print stylesheet must hide the web chrome, break one chapter per page, keep plates and table rows whole, print
// source URLs, and carry the planning-only footer; book.js must open every <details> on beforeprint and put them back
// on afterprint; the page must offer a Print / Save as PDF button that is itself hidden on paper.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
const ROOT = path.resolve(import.meta.dirname, "..");
const read = (p) => fs.readFileSync(path.join(ROOT, p), "utf8");
const html = read("site/book.html"), css = read("site/book-print.css"), js = read("site/book.js"), screen = read("site/book.css");
const flat = css.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\s+/g, " ");
// every rule whose selector list names `sel` exactly, as "selectors{declarations}"
const rules = [...flat.matchAll(/([^{}]+)\{([^{}]*)\}/g)].map((m) => ({ sels: m[1].split(",").map((x) => x.trim()), body: m[2] }));
const ruleFor = (sel) => rules.filter((r) => r.sels.includes(sel)).map((r) => r.body).join(";");

test("book.html links the print stylesheet for print media", () => {
  assert.match(html, /<link rel="stylesheet" href="\.\/book-print\.css" media="print">/);
});

test("print hides the web chrome", () => {
  for (const sel of [".stnav", ".zdock", ".bk-rail", ".bk-pill.pri", ".bk-zoom", ".stnav-theme", ".bk-print-btn"]) {
    assert.match(ruleFor(sel), /display:none!important/, sel + " is display:none in print");
  }
});

test("print forces Light/parchment with exact colour", () => {
  assert.match(flat, /print-color-adjust:exact/);
  assert.match(flat, /html,body\{background:var\(--st-board-elevated\)!important/);
  assert.match(js, /setAttribute\("data-theme", "light"\)/, "beforeprint switches to the Light tokens");
});

test("page-break rules: chapter per page, plates and rows whole", () => {
  assert.match(ruleFor(".bk-ch"), /break-before:page/);
  assert.match(ruleFor(".bk-plate"), /break-inside:avoid/);
  assert.match(flat, /\.bk-tbl tr[^{]*\{[^}]*break-inside:avoid/);
  assert.match(flat, /\.bk-cover\{[^}]*break-after:page/);
});

test("source links print their URL and the running footer is set", () => {
  assert.match(flat, /\.bk-src a\[href\^="http"\]::after\{content:attr\(href\);display:block;font:400 8\.5pt\/1\.35 var\(--st-font-mono\)/);
  assert.match(flat, /@bottom-left\{content:"SalishTides Field Book · Planning only, not navigation · joerussell22\.github\.io\/SalishTides"/);
  assert.match(flat, /counter\(page\)/);
});

test("every <details> opens on beforeprint and is restored on afterprint", () => {
  assert.match(js, /addEventListener\("beforeprint", enterPrint\)/);
  assert.match(js, /addEventListener\("afterprint", exitPrint\)/);
  assert.match(js, /details:not\(\[open\]\)"\)\.forEach\(function \(d\) \{ d\.open = true;/);
  assert.match(js, /st\.opened\.forEach\(function \(d\) \{ d\.open = false; \}\)/);
});

test("Print / Save as PDF button exists, is labelled, 44 px, and calls window.print()", () => {
  assert.match(html, /<button type="button" class="bk-print-btn" id="bkPrintBtn" aria-label="[^"]+">Print \/ Save as PDF<\/button>/);
  assert.match(screen, /\.bk-print-btn\{[^}]*min-height:44px/);
  assert.match(js, /getElementById\("bkPrintBtn"\)/);
  assert.match(js, /window\.print\(\)/);
});

test("print cover: title, brand, print date, chapter list matches the TOC, disclaimer", () => {
  const cover = (html.match(/<section class="bk-cover"[\s\S]*?<\/section>/) || [""])[0];
  assert.ok(cover, "cover section exists");
  assert.match(cover, /<p class="bk-cover-title">SalishTides Field Book<\/p>/);
  assert.match(cover, /<p class="bk-cover-sub">Illustrated Reference Manual · Sections §1\.0–§6\.2<\/p>/);
  assert.match(cover, /SalishTides/);
  assert.match(cover, /Printed on <span id="bkEdition"><\/span>/);
  assert.match(js, /getElementById\("bkEdition"\);\s*if \(el\) el\.textContent = new Date\(\)\.toLocaleDateString\("en-US", \{ year: "numeric", month: "long", day: "numeric" \}\)/);
  assert.match(js, /function enterPrint\(\) \{[\s\S]*?editionDate\(\);/, "refresh the print date when printing");
  assert.match(cover, /Planning only, not navigation\./);
  const toc = [...html.matchAll(/<a href="#ch-[a-z]+"[^>]*><span class="bk-num">(\d+)<\/span>([^<]+)<\/a>/g)].map((m) => m[1] + " " + m[2]);
  const list = [...cover.matchAll(/<li><span class="bk-num">(\d+)<\/span> · ([^<]+)<\/li>/g)].map((m) => m[1] + " " + m[2]);
  assert.equal(toc.length, 6);
  assert.deepEqual(list, toc, "cover chapter list matches the on-screen TOC");
  assert.match(screen, /\.bk-cover\{display:none\}/, "cover is print-only");
});

test("plates stay fact-gated in print: not-CLEAR plates print as an 'in progress' frame", () => {
  assert.match(js, /facts\[id\]\.status === "CLEAR"/);
  assert.match(flat, /\.bk-plate\.is-pending::before\{content:"Plate " attr\(data-plate\) " · illustration in progress"/);
});

test("Fix C (AO-033): adipose wording says marked/unmarked, never 'intact adipose = wild'", () => {
  assert.doesNotMatch(html, /intact adipose\s*=\s*wild/i);
  assert.match(html, /Healed fin-clip scar = marked hatchery; intact adipose = unmarked \(verify <a href="https:\/\/wdfw\.wa\.gov\/fishing\/regulations"[^>]*>WDFW mark-selective rules ↗<\/a>\)\./);
});

test("Fix B (AO-033): the book says 'Rigs & Knots', not 'Blackboard Rigs & Knots'", () => {
  assert.doesNotMatch(html, /Blackboard Rigs/);
  assert.equal((html.match(/>(?:<span class="bk-num">06<\/span>(?: · )?)?Rigs &amp; Knots</g) || []).length, 3, "TOC, cover and chapter heading");
});

test("Fix D (AO-033): print shows URLs only in Sources, never for relative links; no localhost in the print output", () => {
  const urlRules = rules.filter((r) => /attr\(href\)/.test(r.body));
  assert.equal(urlRules.length, 1, "exactly one URL-printing rule");
  assert.deepEqual(urlRules[0].sels, ['.bk-src a[href^="http"]::after'], "scoped to http links inside Sources");
  assert.doesNotMatch(css + html, /127\.0\.0\.1|localhost/);
  assert.match(js, /querySelectorAll\('\.bk-spread a\[href\]:not\(\[href\^="http"\]\)'\)/, "beforeprint drops relative hrefs (no host-relative PDF links)");
  assert.match(js, /p\[0\]\.setAttribute\("href", p\[1\]\)/, "afterprint restores them");
  assert.match(js, /li\.setAttribute\("data-print-added", ""\)/, "URLs cited outside Sources are listed in Sources once");
  assert.match(js, /li\.remove\(\)/);
});
