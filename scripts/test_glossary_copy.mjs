// Zero-dependency unit tests for DESIGN.md §25.11 canonical glossary & copy sweep.
// Run: node --test scripts/test_glossary_copy.mjs
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const designMd = fs.readFileSync(path.join(ROOT, "DESIGN.md"), "utf8");
const conditionsJs = fs.readFileSync(path.join(ROOT, "site", "conditions.js"), "utf8");
const guidesHtml = fs.readFileSync(path.join(ROOT, "site", "guides.html"), "utf8");
const sponsorsHtml = fs.readFileSync(path.join(ROOT, "site", "sponsors.html"), "utf8");
const supportJs = fs.readFileSync(path.join(ROOT, "site", "support.js"), "utf8");
const affiliateJs = fs.readFileSync(path.join(ROOT, "site", "affiliate.js"), "utf8");

test("DESIGN.md §25.11 documents the canonical glossary and copy tone rules", () => {
  assert.ok(designMd.includes("### 25.11 Canonical glossary & copy consistency"));
  assert.ok(designMd.includes("**Marine Area 10**"));
  assert.ok(designMd.includes("**MA 10**"));
  assert.ok(designMd.includes("Planning only — not for navigation."));
  assert.ok(designMd.includes("Sources (N)"));
});

test("site/conditions.js follows §25.1 12px floor, §25.9 external ↗, and nautical nm units", () => {
  assert.equal(/font-size:\s*11px/.test(conditionsJs), false, "no sub-12px font size in conditions.js");
  assert.equal(/font-size:\s*(13|15|17)px/.test(conditionsJs), false, "no off-scale font sizes in conditions.js");
  assert.ok(conditionsJs.includes("USGS gauge ↗"), "USGS gauge external link has ↗");
  assert.ok(conditionsJs.includes("WDFW dataset ↗"), "WDFW dataset external link has ↗");
  assert.ok(conditionsJs.includes("WDFW counts ↗"), "WDFW counts external link has ↗");
  assert.ok(conditionsJs.includes("DART ↗"), "DART external link has ↗");
  assert.ok(conditionsJs.includes("Source ↗"), "sea temp source link has ↗");
  assert.equal(conditionsJs.includes(" km away"), false, "saltwater sea-temp uses nm, not km");
  assert.ok(conditionsJs.includes(' + " nm"'), "saltwater sea-temp displays nm");
});

test("directory pages use canonical safety line and remove placeholder jargon", () => {
  assert.ok(guidesHtml.includes("Planning only — not for navigation."));
  assert.ok(sponsorsHtml.includes("Planning only — not for navigation."));
  assert.equal(sponsorsHtml.includes("Sponsor tiers (placeholder)"), false, "no placeholder jargon in heading");
  assert.equal(sponsorsHtml.includes(">Placeholder<"), false, "no Placeholder badge text");
});

test("support.js and affiliate.js follow §25.9 external ↗ and Paid link disclosure", () => {
  assert.equal(supportJs.includes('esc(LABEL) + "</a>"'), false, "every external PayPal link carries ↗");
  assert.ok(affiliateJs.includes("Paid link · "), "affiliate disclosure includes Paid link tag");
});
