// Zero-dependency unit tests for Run 2 Lane 4 (Fish guides / species pages).
// Run: node --test scripts/test_fish_guides.mjs
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const speciesJs = fs.readFileSync(path.join(ROOT, "site", "species.js"), "utf8");
const runsJs = fs.readFileSync(path.join(ROOT, "site", "runs.js"), "utf8");
const tapJs = fs.readFileSync(path.join(ROOT, "site", "tap.js"), "utf8");
const appCss = fs.readFileSync(path.join(ROOT, "site", "app.css"), "utf8");
const speciesDoc = JSON.parse(fs.readFileSync(path.join(ROOT, "site", "data", "species.json"), "utf8"));

test("all 7 species guides ship with verified sources, valid source citations, and WDFW rules links", () => {
  const expected = ["chinook", "coho", "pink", "chum", "sockeye", "halibut", "lingcod"];
  for (const id of expected) {
    const g = speciesDoc.species[id];
    assert.ok(g, `missing species guide for ${id}`);
    assert.ok(Array.isArray(g.sources) && g.sources.length > 0, `${id} must have sources`);
    assert.ok(Array.isArray(g.rules_links) && g.rules_links.length > 0, `${id} must have rules_links`);
    const nums = new Set(g.sources.map((s) => s.n));
    for (const key of ["when", "depth", "where", "methods", "gear", "tide_current", "id_tips", "pro_tips"]) {
      for (const item of g[key] || []) {
        const refs = Array.isArray(item.source) ? item.source : [item.source];
        assert.ok(refs.length > 0 && refs.every((n) => nums.has(n)), `${id}.${key} cites unknown source ${JSON.stringify(refs)}`);
      }
    }
  }
});

test("species.js uses §25 type scale (12/14/16/20/28 px) and §25.9/§25.11 copy conventions", () => {
  const allowed = new Set([12, 14, 16, 20, 28]);
  for (const m of speciesJs.matchAll(/font-size:\s*([0-9.]+)px/g)) {
    const px = Number(m[1]);
    assert.ok(px >= 12, `sub-12px font-size in species.js: ${px}px`);
    assert.ok(allowed.has(px), `off-scale font-size in species.js: ${px}px`);
  }
  assert.equal(speciesJs.includes("Guide coming soon"), false, "no 'coming soon' teaser (§25.11)");
  assert.equal(speciesJs.includes("At this spot"), false, "use canonical 'Place' instead of 'spot' (§25.11)");
  assert.equal(speciesJs.includes("THIS SPOT"), false, "use 'THIS PLACE' instead of 'THIS SPOT' (§25.11)");
  assert.equal(speciesJs.includes("Other spots"), false, "use 'Other places' instead of 'Other spots' (§25.11)");
  assert.ok(speciesJs.includes("Planning only — not for navigation."), "canonical safety line present");
  assert.ok(speciesJs.includes('esc(matchedRig.name) + " ▸</button>"'), "in-app rig links use ▸, not ↗");
  assert.ok(speciesJs.includes('esc(s.title || s.url) + " ↗</a>"'), "external source links end with ↗");
});

test("species guides link to map, species run calendar, and species rigs; phone keeps Rigs label", () => {
  assert.ok(speciesJs.includes('data-sp-act="map"'), "Show on map action present");
  assert.ok(speciesJs.includes('data-sp-act="runs"'), "Run calendar / Running now action present");
  assert.ok(speciesJs.includes('data-sp-act="rigs"'), "Species rigs action present");
  assert.ok(speciesJs.includes('window.addEventListener("salish:tap-ready"'), "re-paints place links when tap.js finishes loading");
  assert.ok(runsJs.includes("function open(speciesId)"), "SalishRuns.open accepts optional speciesId filter");
  assert.equal(tapJs.includes("if (phone && window.SalishSpecies && window.SalishSpecies.close)"), false, "desktop Fish guide also closes when flying to a place");
  assert.equal(appCss.includes(".spf-rigs span{display:none}"), false, "phone keeps Rigs & knots label visible");
});
