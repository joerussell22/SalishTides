import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), "utf8");

test("O-4 + MAP-DRILL-01 Spot Specs: renamed to Spot Specs, <=6 one-line rows, <=55 words, 1 schematic thumbnail, Field Book §X.Y link, no duplicate NOW lines", () => {
  const recon = read("site/recon.js");
  assert.match(recon, /aria-label="Spot Specs"/, "card uses Spot Specs label");
  assert.match(recon, /<p class="rb-tag">SPOT SPECS<\/p>/, "Spot Specs heading present");
  assert.match(recon, /wordsLeft = 55/, "55-word cap enforced (AO-036 §2(1))");
  assert.match(recon, /specRows\.slice\(0, 6\)/, "6-row cap enforced (AO-036 §2(1))");
  assert.doesNotMatch(recon, /nowLines\.forEach\([^)]*specRows\.push/, "nowLines are not duplicated into specRows");
  assert.match(recon, /kind === "river"[\s\S]*#ch-rivers/, "river links to Field Book #ch-rivers (§3.0)");
  assert.match(recon, /kind === "lake"[\s\S]*#ch-lakes/, "lake links to Field Book #ch-lakes (§4.0)");
  assert.match(recon, /isCoast[\s\S]*#ch-coast[\s\S]*#ch-salt/, "saltwater links to #ch-coast (MA 1-7) or #ch-salt (Puget Sound MA 8-13)");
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
