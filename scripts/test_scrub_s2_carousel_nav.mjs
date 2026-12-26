import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

const ROOT = path.resolve(import.meta.dirname, "..");
const rigsJs = fs.readFileSync(path.join(ROOT, "site/rigs.js"), "utf8");
const appCss = fs.readFileSync(path.join(ROOT, "site/app.css"), "utf8");

test("SCRUB S2: carousel prev/next buttons live in .rg-nav outside .rg-stage", () => {
  assert.match(rigsJs, /<div class="rg-nav"><button type="button" class="rg-arr prev"/);
  assert.doesNotMatch(rigsJs, /<div class="rg-stage"><button type="button" class="rg-arr prev"/);
  const stageIdx = rigsJs.indexOf('<div class="rg-stage">');
  const navIdx = rigsJs.indexOf('<div class="rg-nav">');
  assert.ok(stageIdx > 0 && navIdx > stageIdx, ".rg-nav appears after .rg-stage closes");
});

test("SCRUB S2: .rg-arr is no longer position:absolute or tied to 23vh", () => {
  assert.doesNotMatch(appCss, /\.rg-arr\{[^}]*position:absolute/);
  assert.doesNotMatch(appCss, /23vh/);
  assert.match(appCss, /\.rg-nav\{display:flex;align-items:center;justify-content:center/);
  assert.match(appCss, /\.rg-arr\{flex:0 0 44px;width:44px;height:44px/);
});
