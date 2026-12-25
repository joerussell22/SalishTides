// VALIDATE: the Fish guide's troll speed chip must print what the source said.
// "under 2 mph" is stored [0, 1.7] and "0.8 mph" is stored [0.7, 0.7]; the chip
// used to print "Troll 0.0–1.7 kt" and "Troll 0.7–0.7 kt".
// Run: node --test scripts/test_speed_chip.mjs
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import vm from "node:vm";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const speciesJs = fs.readFileSync(path.join(ROOT, "site", "species.js"), "utf8");
const doc = JSON.parse(fs.readFileSync(path.join(ROOT, "site", "data", "species.json"), "utf8"));

function fnSource(src, name) {
  const start = src.indexOf("function " + name + "(");
  assert.ok(start >= 0, name + " not found");
  let i = src.indexOf("{", start), depth = 0;
  for (; i < src.length; i++) { if (src[i] === "{") depth++; else if (src[i] === "}" && --depth === 0) break; }
  return src.slice(start, i + 1);
}
const ctx = {};
vm.createContext(ctx);
vm.runInContext(fnSource(speciesJs, "speedText") + "; this.speedText = speedText;", ctx);
const speedText = ctx.speedText;

test("upper limit, single value and range each print as the source gave them", () => {
  assert.equal(speedText([0, 1.7]), "under 1.7 kt");
  assert.equal(speedText([0.7, 0.7]), "0.7 kt");
  assert.equal(speedText([1.7, 3.5]), "1.7–3.5 kt");
});

test("no chip built from site/data/species.json prints a 0.0 lower bound or an x–x range", () => {
  for (const [id, g] of Object.entries(doc.species)) {
    for (const m of g.methods || []) {
      if (!m.troll_speed_kt) continue;
      const t = speedText(m.troll_speed_kt);
      assert.doesNotMatch(t, /^0\.0/, id + " / " + m.name + ": " + t);
      const r = t.match(/^(\d+\.\d)–(\d+\.\d)/);
      if (r) assert.notEqual(r[1], r[2], id + " / " + m.name + ": fake range " + t);
    }
  }
});

test("the chip calls speedText", () => {
  assert.match(speciesJs, /"Troll " \+ speedText\(ts\)/);
});
