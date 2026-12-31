// GLM Field Book redesign verification suite.
// Run: node --test tests/test_glm_fieldbook.mjs scripts/test_book_*.mjs
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

const ROOT = path.resolve(import.meta.dirname, "..");
const read = (p) => fs.readFileSync(path.join(ROOT, p), "utf8");

const html = read("site/book.html");
const bookCss = read("site/book.css");
const bookJs = read("site/book.js");
const printCss = read("site/book-print.css");
const fieldCss = read("site/field.css");
const fieldJs = read("site/field.js");
const topicsDoc = JSON.parse(read("site/data/book_topics.json"));
const guidesDoc = JSON.parse(read("site/data/guides.json"));
const affiliatesDoc = JSON.parse(read("site/data/affiliates.json"));

test("core 6 chapters plus Tackle inside Rigs, Events, Charters, and Topics exist", () => {
  for (const id of ["ch-salt", "ch-coast", "ch-rivers", "ch-lakes", "ch-species", "ch-rigs", "ch-tackle", "ch-events", "ch-charters", "ch-topics"]) {
    assert.ok(html.includes(`id="${id}"`), `missing #${id}`);
  }
  const rigsStart = html.indexOf('id="ch-rigs"');
  const rigsEnd = html.indexOf("</article>", rigsStart);
  const tacklePos = html.indexOf('id="ch-tackle"');
  assert.ok(tacklePos > rigsStart && tacklePos < rigsEnd, "#ch-tackle must live inside #ch-rigs");
});

test("all existing #sec-* anchors are preserved", () => {
  for (let ch = 1; ch <= 6; ch++) {
    for (let s = 0; s <= 2; s++) {
      assert.ok(html.includes(`id="sec-${ch}-${s}"`), `missing #sec-${ch}-${s}`);
    }
  }
  assert.ok(html.includes('id="sec-a-0"'), "missing #sec-a-0");
});

test("book_topics.json contains exactly 25 complete, sourced, plain-English topics", () => {
  assert.equal(topicsDoc.count, 25);
  assert.doesNotMatch(html, /rules \(verified \d{4}|<dt>Verified<\/dt>|submit credentials/i);
  assert.doesNotMatch(bookJs, /\bt\.verified_date\b|\bdata\.verified_date\b/);
  assert.ok(Array.isArray(topicsDoc.topics));
  assert.equal(topicsDoc.topics.length, 25);
  const ids = new Set();
  const validChapters = new Set(["ch-salt", "ch-coast", "ch-rivers", "ch-lakes", "ch-species", "ch-rigs"]);
  const requiredKeys = ["id", "chapter", "title", "lead", "sections", "on_water_note", "rules_links", "sources", "edition_date", "keywords"];

  for (const t of topicsDoc.topics) {
    for (const k of requiredKeys) {
      assert.ok(k in t, `topic ${t.id} missing key ${k}`);
    }
    assert.ok(!ids.has(t.id), `duplicate topic id: ${t.id}`);
    ids.add(t.id);
    assert.ok(validChapters.has(t.chapter), `topic ${t.id} has invalid chapter ${t.chapter}`);
    assert.match(t.id, /^[a-z0-9-]+$/);
    assert.ok(t.title.length >= 8, `topic ${t.id} title too short`);
    assert.ok(t.lead.length >= 20, `topic ${t.id} lead too short`);
    assert.ok(Array.isArray(t.sections) && t.sections.length >= 2, `topic ${t.id} needs >=2 sections`);
    assert.ok(t.on_water_note.length >= 20, `topic ${t.id} needs on_water_note`);
    assert.ok(Array.isArray(t.rules_links) && t.rules_links.length >= 1, `topic ${t.id} needs rules_links`);
    assert.ok(Array.isArray(t.sources) && t.sources.length >= 1, `topic ${t.id} needs sources`);
    assert.match(t.edition_date, /^\d{4}-\d{2}-\d{2}$/, "Edition date must be ISO formatted");
    assert.equal(t.edition_date, topicsDoc.edition_date);
    assert.ok(!t.verified_date, "Edition dates must not masquerade as rules verification");
    assert.ok(Array.isArray(t.keywords) && t.keywords.length >= 3, `topic ${t.id} needs keywords`);

    for (const link of [...t.rules_links, ...t.sources]) {
      assert.match(link.url, /^https:\/\//, `topic ${t.id} non-https url: ${link.url}`);
      assert.doesNotMatch(link.url, /weather\.gov\/pqr\/barobs/i, `dead barobs URL in ${t.id}`);
      assert.doesNotMatch(link.url, /wdfw\.wa\.gov\/fishing\/basics\/salmon-identification/i, `dead salmon-id URL in ${t.id}`);
    }
  }
});

test("zero invented guides and honest empty state for unapproved affiliates", () => {
  assert.deepEqual(guidesDoc.listings, [], "guides.json listings must be empty until human-verified");
  assert.match(html, /No verified guides listed yet/i);
  assert.match(html, /0 verified guides/i);
  assert.match(html, /href="\.\/charters\.html"/);
  assert.match(html, /href="\.\/derbies\.html"/);

  const anyApproved = Object.values(affiliatesDoc.programs || {}).some((p) => p.link_template && p.tag);
  assert.equal(anyApproved, false, "no affiliate programs should be pre-approved");
  assert.match(html, /No approved store links active yet/i);
  assert.doesNotMatch(html, /coming soon/i, "no 'coming soon' noise in book.html");
});

test("printable 6-item Before you go checklist covers all six required checks", () => {
  const sec = (html.match(/<section[^>]*id="sec-before-you-go"[\s\S]*?<\/section>/) || [""])[0];
  assert.ok(sec, "missing #sec-before-you-go");
  const checks = [...sec.matchAll(/data-check="[^"]+"/g)];
  assert.equal(checks.length, 6, "checklist must have exactly 6 items");
  for (const label of [
    /emergency rules/i,
    /season\s*&amp;\s*limits/i,
    /shellfish\s*\/\s*biotoxin closures/i,
    /licence\s*&amp;\s*catch record card/i,
    /marine forecast/i,
    /bar conditions/i
  ]) {
    assert.match(sec, label, `checklist missing ${label}`);
  }
  assert.match(printCss, /\.bk-checklist-card\{[^}]*break-after:page/);
  assert.match(printCss, /\.bk-checklist input\[type="checkbox"\]\{[^}]*appearance:none/);
});

test("editorial, illustration, rig, and safety guardrails hold", () => {
  // Single engraved plate style P01–P12 only (no old .fb-study chalk/pencil images).
  assert.doesNotMatch(html, /class="fb-study"/, "retired chalk/pencil .fb-study illustrations removed");
  assert.doesNotMatch(html, /assets\/field\/(?!cover\.webp)/, "only cover.webp allowed from assets/field/");
  const plates = [...html.matchAll(/data-plate="(P\d\d)"/g)].map((m) => m[1]);
  assert.ok(plates.length >= 12, "all 12 plate slots represented");
  for (const p of plates) assert.match(p, /^P(0[1-9]|1[0-2])$/, `invalid plate id ${p}`);

  // Single factory-barbless hooks & correct rear fin eye rigging.
  assert.match(html, /single factory-barbless hooks/i);
  assert.match(html, /rear fin eye/i);
  assert.match(html, /top eye/i);

  // WAC 220-300-210 & WAC 220-311-030 cited; current emergency rules URL used.
  assert.match(html, /WAC 220-300-210/);
  assert.match(html, /WAC 220-311-030/);
  assert.match(html, /https:\/\/wdfw\.wa\.gov\/fishing\/regulations\/emergency-rules/);

  // No uncited tide-turn windows or retired #B45309 literal across owned files.
  const all = [html, bookCss, bookJs, printCss, fieldCss, fieldJs, JSON.stringify(topicsDoc)].join("\n");
  assert.doesNotMatch(all, /\btide[- ]turn windows?\b|\bturn windows?\b|\bTide turn now\b|\bTide turning\b/i);
  assert.doesNotMatch(all, /(?:hour|1 h) either side of (?:each|the|every) (?:turn|high|low)/i);
  assert.doesNotMatch(all, /#B45309\b/i);
  assert.doesNotMatch(all, /intact adipose\s*=\s*wild/i);
  assert.doesNotMatch(all, /×\s*cos\s*\d+\s*°/);

  // Unified template elements & scroll spy & live search integration.
  assert.match(html, /class="bk-infobox"/);
  assert.match(html, /class="bk-callout"/);
  assert.match(bookJs, /initScrollSpy/);
  assert.match(bookJs, /salish:bookdata/);
  assert.match(fieldJs, /salish:bookdata/);
  assert.match(bookCss, /Fraunces/);
  assert.match(bookCss, /tabular-nums/);
});
