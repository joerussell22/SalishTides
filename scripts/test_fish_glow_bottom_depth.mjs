// VALIDATE: the map's "Depth bands (glow follows your fish)" lights chart
// bands, which are bottom depths (feet of water, MLLW). A species depth band is
// either a bottom depth (near_bottom: true, "within 10 ft of the bottom in
// 60-200 ft of water") or feet below the surface ("coho in the top 50 ft",
// sockeye lake depths). Only bottom depths may drive the glow.
// Run: node --test scripts/test_fish_glow_bottom_depth.mjs
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import vm from "node:vm";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const speciesJs = fs.readFileSync(path.join(ROOT, "site", "species.js"), "utf8");
const discoverJs = fs.readFileSync(path.join(ROOT, "site", "discover.js"), "utf8");
const doc = JSON.parse(fs.readFileSync(path.join(ROOT, "site", "data", "species.json"), "utf8"));

function fnSource(src, name) {
  const start = src.indexOf("function " + name + "(");
  assert.ok(start >= 0, name + " not found in species.js");
  let i = src.indexOf("{", start), depth = 0;
  for (; i < src.length; i++) {
    if (src[i] === "{") depth++;
    else if (src[i] === "}" && --depth === 0) break;
  }
  return src.slice(start, i + 1);
}
const ctx = { data: doc };
vm.createContext(ctx);
vm.runInContext(fnSource(speciesJs, "bottomRange") + "; this.bottomRange = bottomRange;", ctx);
const bottomRange = ctx.bottomRange;

test("bottomRange uses near_bottom bands only", () => {
  for (const [id, g] of Object.entries(doc.species)) {
    const nb = (g.depth || []).filter((d) => d.near_bottom && (typeof d.min_ft === "number" || typeof d.max_ft === "number"));
    const r = bottomRange(id);
    if (!nb.length) { assert.equal(r, null, id + " has no near_bottom band, so it must light no chart band"); continue; }
    const nums = nb.flatMap((d) => [d.min_ft, d.max_ft]).filter((v) => typeof v === "number");
    assert.deepEqual([...r], [Math.min(...nums), Math.max(...nums)], id);
  }
});

test("fish that suspend (coho, pink) or live in lakes (sockeye) light no chart band", () => {
  for (const id of ["coho", "pink", "sockeye", "chum"]) {
    if (!doc.species[id]) continue;
    assert.equal(bottomRange(id), null, id + ": below-surface depths are not water depths");
  }
});

test("the summer-king surface band does not widen the Chinook bottom glow", () => {
  const r = bottomRange("chinook");
  assert.ok(r, "chinook has near_bottom blackmouth bands");
  const nb = doc.species.chinook.depth.filter((d) => d.near_bottom).flatMap((d) => [d.min_ft, d.max_ft]).filter((v) => typeof v === "number");
  assert.equal(r[0], Math.min(...nb));
});

test("the glow, the empty-map hint and the public API all read bottomRange", () => {
  assert.match(speciesJs, /ids\.map\(bottomRange\)/, "tuneMap must highlight bottom depths only");
  assert.doesNotMatch(speciesJs, /ids\.map\(depthRange\)/, "tuneMap must not highlight below-surface depths");
  assert.match(speciesJs, /bottomRange: bottomRange/, "SalishSpecies.bottomRange exported");
  assert.match(discoverJs, /S\.bottomRange \? S\.bottomRange\(id\)/, "empty-map hint names bottom depths only");
});
