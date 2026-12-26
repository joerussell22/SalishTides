import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), "utf8");

test("O-4 Spot Specs: renamed to Spot Specs, <=5 one-line rows, <=45 words, 1 schematic thumbnail, Reference Manual §X.Y link", () => {
  const recon = read("site/recon.js");
  assert.match(recon, /aria-label="Spot Specs"/, "card uses Spot Specs label");
  assert.match(recon, /<p class="rb-tag">SPOT SPECS<\/p>/, "Spot Specs heading present");
  assert.match(recon, /wordsLeft = 45/, "45-word cap enforced");
  assert.match(recon, /specRows\.slice\(0, 5\)/, "5-row cap enforced");
  assert.match(recon, /Reference Manual ' \+ manualRef\.sec/, "Reference Manual §X.Y link rendered");
  assert.match(recon, /\.\/book\.html#sec-1-0/, "links to Reference Manual section anchors");
  assert.ok(read("site/sw.js").includes('const SHELL = "st-shell-__BUILD__";'), "site/sw.js untouched");
});

test("O-4 Rigs: unsourced '10-15 lb' and '8-10 ft rod' strings stripped from site/rigs/*.svg", () => {
  const dir = path.join(ROOT, "site", "rigs");
  for (const name of fs.readdirSync(dir).filter((f) => f.endsWith(".svg"))) {
    const svg = fs.readFileSync(path.join(dir, name), "utf8");
    assert.doesNotMatch(svg, /10[\-\u2013]15\s*lb/i, `${name} has no unsourced 10-15 lb`);
    assert.doesNotMatch(svg, /8[\-\u2013]10\s*ft\s*rod/i, `${name} has no unsourced 8-10 ft rod`);
  }
});
