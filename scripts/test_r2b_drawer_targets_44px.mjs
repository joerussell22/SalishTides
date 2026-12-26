// Guard test for SCRUB R2-B: interactive controls inside map drawers/modals (Rigs, Weather, Run Calendar,
// Stocking, Waters, Catch Reports, MapLibre popups) must meet the >= 44 px target floor on all viewports.
// Run: node --test scripts/test_r2b_drawer_targets_44px.mjs
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const appCss = fs.readFileSync(path.join(ROOT, "site", "app.css"), "utf8");

function ruleBody(css, selector) {
  const esc = selector.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const m = css.match(new RegExp(`(?:^|\\n)${esc}\\s*\\{([^}]*)\\}`));
  assert.ok(m, `Expected CSS rule for ${selector} in site/app.css`);
  return m[1];
}

test("square icon/dot drawer controls meet >= 44x44 px target floor", () => {
  for (const sel of [".maplibregl-popup-close-button", ".wxp-x", ".rg-zc button", ".rg-dots button"]) {
    const body = ruleBody(appCss, sel);
    const w = body.match(/(?:min-)?width\s*:\s*(\d+)px/);
    const h = body.match(/(?:min-)?height\s*:\s*(\d+)px/);
    assert.ok(w && +w[1] >= 44, `${sel} width must be >= 44px (got ${w ? w[1] : "none"})`);
    assert.ok(h && +h[1] >= 44, `${sel} height must be >= 44px (got ${h ? h[1] : "none"})`);
  }
});

test("drawer filter, segment, and action controls meet >= 44 px min-height on all viewports", () => {
  const selectors = [
    ".rc-seg button",
    ".st-seg button",
    ".st-sel select",
    ".rc-wbtn",
    ".ws-map",
    ".cr-seg button",
    ".cr-sel select",
    ".cr-sp button",
    ".cr-more",
    ".rg-segb",
    ".rg-fish",
    ".rg-clear",
  ];
  for (const sel of selectors) {
    const body = ruleBody(appCss, sel);
    const h = body.match(/min-height\s*:\s*(\d+)px/);
    assert.ok(h && +h[1] >= 44, `${sel} min-height must be >= 44px (got ${h ? h[1] : "none"})`);
  }
});

test("44 px step dots wrap inside the inline .rg-nav row instead of pushing the Next arrow off a 390 px phone", () => {
  // Main's #157 put the arrows and dots in one .rg-nav row; 7 dots at 44 px + two 44 px arrows is ~424 px,
  // wider than a 390 px phone's content box, so the dot strip must be allowed to shrink and wrap.
  const body = ruleBody(appCss, ".rg-dots");
  assert.match(body, /flex-wrap:wrap/, ".rg-dots wraps");
  assert.match(body, /min-width:0/, ".rg-dots can shrink inside .rg-nav");
});
