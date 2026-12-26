// Guard (NAV-AUDIT #213, Joe: "wrong or odd info" in the Fish guide): the Fish guide's 12-month runs table showed
// "Pinks in the salt" Jun-Sep with no year note, so in an even year (2026) it read as a run that is coming. The Run
// calendar has always said "odd years only"; the guide now uses the same parity rule. Run: node --test scripts/test_nav_fishguide_run_parity.mjs
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const src = fs.readFileSync(path.join(ROOT, "site", "species.js"), "utf8");
const runs = JSON.parse(fs.readFileSync(path.join(ROOT, "site", "data", "runs.json"), "utf8")).runs;
const grab = (name) => { const m = src.match(new RegExp(`function ${name}\\([^)]*\\) \\{[\\s\\S]*?\\n  \\}`)); assert.ok(m, `species.js defines ${name}`); return m[0]; };
const build = new Function("window", `${grab("esc")}\n${grab("section")}\n${grab("speciesRunsHTML")}\nreturn speciesRunsHTML;`);
const html = (sp, list) => build({ SalishRuns: { runs: () => list, colors: {} }, SalishTime: { now: () => Date.UTC(2026, 11, 25), pt: () => ({ m: 12 }) } })(sp);

test("every parity run in the Fish guide's 12-month table says which years it runs", () => {
  const parity = runs.filter((r) => (r.year_parity && r.year_parity !== "any") || r.odd_years_only);
  assert.ok(parity.length >= 1, "runs.json has odd-year pink runs to check");
  for (const r of parity) {
    const want = (r.year_parity || "odd") === "even" ? "even years only" : "odd years only";
    const out = html(r.species, runs.filter((x) => x.species === r.species));
    const row = out.split("<tr").find((t) => t.includes(`data-sp-run="${r.id}"`));
    assert.ok(row, `${r.id} has a row`);
    assert.ok(row.includes(`<small class="sp-par">${want}</small>`), `${r.id} row says ${want}`);
    assert.ok(row.includes(`aria-label="${r.name}, ${want}"`), `${r.id} button names the parity for screen readers`);
  }
});

test("runs every year get no parity note", () => {
  const every = runs.filter((r) => !r.odd_years_only && (!r.year_parity || r.year_parity === "any"));
  for (const r of every) {
    const out = html(r.species, [r]);
    assert.equal(out.includes("sp-par"), false, `${r.id} carries no parity note`);
  }
  assert.match(src, /\.rb-cal \.sp-par\{[^}]*font-size:12px/, "the note keeps the 12 px floor");
});
