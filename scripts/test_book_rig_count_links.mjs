// Field Book guards (GROK-REVIEW on #126):
// 1. Ch 06 said "20 Sourced Rigs & Knots" while site/data/rigs.json holds 33 items. A count typed into the copy goes stale
//    every time a rig is added, so the Field Book must not hardcode one.
// 2. Two Sources links were dead (NWS /pqr/barobs 404; WDFW /fishing/basics/salmon-identification "Page not found").
//    They now point at NWS Portland "Local Bar Observations" and WDFW's Pacific Salmon ID card; the dead URLs must not come back.
// Run: node --test scripts/test_book_rig_count_links.mjs
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
const ROOT = path.resolve(import.meta.dirname, "..");
const read = (p) => fs.readFileSync(path.join(ROOT, p), "utf8");
const bookFiles = fs.readdirSync(path.join(ROOT, "site")).filter((n) => /^book.*\.(html|js)$/.test(n)).map((n) => "site/" + n);

test("Field Book copy carries no hardcoded rig/knot count", () => {
  const items = JSON.parse(read("site/data/rigs.json")).items;
  assert.ok(Array.isArray(items) && items.length > 0, "rigs.json has items");
  for (const f of bookFiles) {
    const s = read(f).replace(/&amp;/g, "&");
    // A decimal current speed such as "0.5 knot" is not an inventory count.
    const m = s.match(/(?<!\d\.)\b\d+\s+(?:sourced\s+)?(?:blackboard\s+)?(?:rigs?|knots?)\b/i);
    assert.equal(m, null, `${f}: hardcoded count "${m && m[0]}" (rigs.json has ${items.length}); drop the number or fill it from the data`);
  }
  assert.match(read("site/book.html"), /<p class="bk-coord">Sourced Rigs &amp; Knots · Step-by-Step<\/p>/);
});

test("Field Book Sources use the live official pages, not the dead ones", () => {
  const html = read("site/book.html");
  assert.doesNotMatch(html, /weather\.gov\/pqr\/barobs/i, "dead NWS barobs link");
  assert.doesNotMatch(html, /wdfw\.wa\.gov\/fishing\/basics\/salmon-identification/i, "dead WDFW salmon-identification link");
  assert.ok(html.includes('href="https://www.weather.gov/pqr/allbars"'), "Ch 02 cites NWS Portland Local Bar Observations");
  assert.ok(html.includes('href="https://wdfw.wa.gov/sites/default/files/2024-08/pacific-salmon-id-card-2024-4.pdf"'), "Ch 05 cites the WDFW Pacific Salmon ID card");
});
