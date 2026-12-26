import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

const ROOT = path.resolve(import.meta.dirname, "..");
const rigsJs = fs.readFileSync(path.join(ROOT, "site/rigs.js"), "utf8");
const appCss = fs.readFileSync(path.join(ROOT, "site/app.css"), "utf8");

test("SCRUB S2: rigs.js wraps figure and parts in a dedicated .rg-split containing block", () => {
  assert.match(rigsJs, /class="rg-split' \+ \(hasParts \? " has-parts" : ""\) \+ '"/);
  const splitStart = rigsJs.indexOf('class="rg-split');
  const carStart = rigsJs.indexOf('class="rg-sec rg-car"');
  assert.ok(splitStart > 0 && carStart > splitStart, ".rg-split closes before .rg-car");
  const between = rigsJs.slice(splitStart, carStart);
  assert.ok(between.includes('class="rg-fig"'), ".rg-fig lives inside .rg-split");
  assert.ok(between.includes('class="rg-parts"'), "Parts list lives inside .rg-split");
  assert.ok(between.includes('h += "</div>";'), ".rg-split closes before step carousel");
});

test("SCRUB S2: app.css scopes sticky .rg-fig to .rg-split.has-parts instead of .rg-detail", () => {
  assert.doesNotMatch(appCss, /\.rg-detail>\.rg-fig\{[^}]*position:sticky/);
  assert.doesNotMatch(appCss, /\.rg-detail>\.rg-sec:first-of-type\{/);
  assert.match(appCss, /\.rg-split\.has-parts\{display:grid;grid-template-columns:minmax\(0,1\.05fr\) minmax\(0,1fr\)/);
  // #214: the sticky drawing sits 9 px under the measured Rigs & knots header (was a fixed 88 px = 79 + 9).
  assert.match(appCss, /\.rg-split\.has-parts>\.rg-fig\{position:sticky;top:calc\(var\(--rg-top-h,79px\) \+ 9px\)\}/);
});
