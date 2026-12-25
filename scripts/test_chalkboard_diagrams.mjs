import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const read = (p) => fs.readFileSync(path.join(ROOT, "site", p), "utf8");

test("AO-029 §2.5: tokens.css defines Matte Naturalist Chalkboard Slab tokens in Dark and Light", () => {
  const [dark, light] = read("tokens.css").split('html[data-theme="light"]');
  assert.ok(dark && light, "both dark and light blocks present");
  for (const tok of [
    "--st-slab-bg: #0F1622;",
    "--st-slab-border: 1px solid rgba(241, 245, 249, 0.14);",
    "--st-slab-radius-nested: 8px;",
    "--st-slab-radius-standalone: 8px;",
    "--st-slab-pad: 20px 24px;",
    "--st-slab-pad-mobile: 16px;"
  ]) {
    assert.ok(dark.includes(tok), "dark missing " + tok);
  }
  for (const tok of [
    "--st-slab-bg: #0F1622;",
    "--st-slab-border: 1.5px solid #3A4C46;",
    "--st-slab-outline: 1px solid rgba(26, 43, 42, 0.10);",
    "--st-slab-shadow: inset 0 1px 0 rgba(241, 245, 249, 0.06), 0 4px 14px rgba(26, 43, 42, 0.10);",
    "--st-slab-radius-nested: 14px;",
    "--st-slab-radius-standalone: 16px;",
    "--st-slab-pad: 20px 24px;",
    "--st-slab-pad-mobile: 16px;"
  ]) {
    assert.ok(light.includes(tok), "light missing " + tok);
  }
});

test("AO-029 §2.5: rigs/print swap is withdrawn; rigs.js loads chalk SVGs", () => {
  const rigsJs = read("rigs.js");
  assert.equal(/rigs\/print\//.test(rigsJs), false, "rigs.js must not swap to rigs/print/");
  assert.ok(rigsJs.includes('fetch("./" + path)'), "rigs.js fetches chalk SVGs directly");
});

test("AO-029 §2.5: Light diagram surfaces stay on chalkboard slab (no white-paper invert on non-chart plates)", () => {
  const app = read("app.css");
  assert.ok(app.includes(".rg-zoom{") && app.includes("var(--st-slab-bg,#0F1622)"), ".rg-zoom uses slab bg");
  assert.ok(app.includes("var(--st-slab-radius-standalone,8px)"), ".rg-zoom uses standalone radius");
  assert.ok(app.includes('html[data-theme="light"] body .rg-sv{background:var(--st-slab-bg);'), "Light .rg-sv uses slab");
  assert.ok(app.includes("svg.st-chalk-plate:not(.chart)"), "non-chart st-chalk-plate uses slab");
  assert.ok(app.includes(".bk-plate-btn") && app.includes(".bk-zoom"), "/book plate & zoom selectors covered");
  assert.equal(/html\[data-theme="light"\]\s+body\s+svg\.st-chalk-plate\s*\{/.test(app), false, "no blanket Light white-paper invert on svg.st-chalk-plate");
  assert.equal(/html\[data-theme="light"\]\s+body\s+\.sp-depth\s+text/.test(app), false, "no Light dark-ink override on .sp-depth");
  const speciesJs = read("species.js");
  assert.equal(/html\[data-theme=light\]\s+\.sp-depth/.test(speciesJs), false, "species.js does not invert .sp-depth in Light");
});

test("AO-029 §2.5: all 167 rig/knot SVGs have valid expanded viewBox and sw.js is untouched", () => {
  const rigsDir = path.join(ROOT, "site", "rigs");
  const svgs = fs.readdirSync(rigsDir).filter((f) => f.endsWith(".svg"));
  assert.equal(svgs.length, 167, "expected 167 rig/knot SVGs");
  for (const name of svgs) {
    const raw = fs.readFileSync(path.join(rigsDir, name), "utf8");
    const m = /viewBox="(-?\d+(?:\.\d+)?)\s+(-?\d+(?:\.\d+)?)\s+(\d+(?:\.\d+)?)\s+(\d+(?:\.\d+)?)"/.exec(raw);
    assert.ok(m, `${name} missing valid viewBox`);
    const vw = Number(m[3]), vh = Number(m[4]);
    assert.ok(vw >= 360 && vh >= 100, `${name} unexpected viewBox size ${vw}x${vh}`);
  }
  assert.ok(read("sw.js").includes('const SHELL = "st-shell-__BUILD__";'), "site/sw.js untouched");
});
