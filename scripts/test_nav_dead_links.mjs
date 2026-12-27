// Guard (NAV-AUDIT #213): the map's "WDFW Puget Sound creel reports" link and the What's hot fallback source
// pointed at https://wdfw.wa.gov/fishing/reports/creel/puget-sound, which WDFW answers with "Page not found" (404,
// checked in a browser 2026-12-25). WDFW's creel index links Puget Sound reports at /fishing/reports/creel/puget,
// which recon.js and fetch_creel.py already used. Every creel link the site ships must be one of the pages that
// WDFW's creel index lists. Run: node --test scripts/test_nav_dead_links.mjs
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const SITE = path.join(ROOT, "site");
function walk(dir) {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((d) => {
    const p = path.join(dir, d.name);
    if (d.isDirectory()) return ["vendor", "tiles", "fonts", "rigs", "emblems", "assets"].includes(d.name) ? [] : walk(p);
    return /\.(html|js|json)$/.test(d.name) && d.name !== "sw.js" ? [p] : [];
  });
}
// Pages linked from https://wdfw.wa.gov/fishing/reports/creel (checked 2026-12-25), plus the index itself.
const CREEL_OK = new Set(["", "/puget", "/southwest", "/buoy10", "/north-coast-surveys", "/pikeminnow", "/coastal-bottomfish", "/willapa-bay", "/ocean", "/seasonal", "/sturgeon"]);
const DEAD = ["https://wdfw.wa.gov/fishing/reports/creel/puget-sound"];

test("no shipped page, script or data file links a WDFW page known to be dead", () => {
  for (const f of walk(SITE)) {
    const s = fs.readFileSync(f, "utf8");
    for (const d of DEAD) {
      for (const m of s.matchAll(new RegExp(d.replace(/[.*+?^${}()|[\]\\/]/g, "\\$&") + "(?![\\w/-])", "g"))) assert.fail(`${path.relative(ROOT, f)} links the dead ${m[0]}`);
    }
  }
});

test("every WDFW creel-report link is a page WDFW's creel index lists", () => {
  let n = 0;
  for (const f of walk(SITE)) {
    const s = fs.readFileSync(f, "utf8");
    for (const m of s.matchAll(/https:\/\/wdfw\.wa\.gov\/fishing\/reports\/creel(\/[\w-]+)?(?![\w-])/g)) {
      n++;
      assert.ok(CREEL_OK.has(m[1] || ""), `${path.relative(ROOT, f)}: ${m[0]} is not on WDFW's creel index`);
    }
  }
  assert.ok(n >= 3, "the map, What's hot and the catch-report sources all link WDFW creel pages");
});
