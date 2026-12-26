// Guard test for SCRUB R2-B: no interactive control in app.css or discover.css may suppress
// :focus-visible with outline:none (WCAG 2.2 SC 2.4.7 Focus Visible / SC 1.4.11).
// Run: node --test scripts/test_r2b_focus_rings.mjs
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const appCss = fs.readFileSync(path.join(ROOT, "site", "app.css"), "utf8");
const discoverCss = fs.readFileSync(path.join(ROOT, "site", "discover.css"), "utf8");

test(".grip:focus-visible renders a visible token-based focus ring and Light-mode handle contrast", () => {
  assert.doesNotMatch(appCss, /\.grip:focus-visible\s*\{[^}]*outline\s*:\s*(?:none|0)/,
    ".grip:focus-visible must never suppress its focus outline");
  assert.match(appCss, /\.grip:focus-visible\s*\{[^}]*outline\s*:\s*2px\s+solid\s+var\(--st-focus-ring/,
    ".grip:focus-visible must use the canonical --st-focus-ring token");
  assert.match(appCss, /html\[data-theme="light"\]\s+body\s+\.grip:hover::before\s*,\s*html\[data-theme="light"\]\s+body\s+\.grip:focus-visible::before\s*\{[^}]*rgba\(18,32,43,\.45\)/,
    "Light-mode .grip:focus-visible::before must keep dark handle ink on parchment");
});

test("discover.css interactive controls (.ds-back, .ds-clear, .ds-chip, .ds-item, .wp-name input) never suppress focus rings", () => {
  for (const sel of [".ds-back", ".ds-clear", ".ds-chip", ".ds-item", ".wp-name input"]) {
    const escaped = sel.replace(".", "\\.").replace(" ", "\\s+");
    const banRe = new RegExp(`${escaped}:focus(?:-visible)?\\s*\\{[^}]*outline\\s*:\\s*(?:none|0)`);
    assert.doesNotMatch(discoverCss, banRe, `${sel} must not suppress focus ring with outline:none`);
    const requireRe = new RegExp(`${escaped}:focus-visible\\s*\\{[^}]*outline\\s*:\\s*2px\\s+solid\\s+var\\(--st-focus-ring`);
    assert.match(discoverCss, requireRe, `${sel}:focus-visible must use canonical --st-focus-ring token`);
  }
});
