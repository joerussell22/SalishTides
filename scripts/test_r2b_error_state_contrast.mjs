// Guard test for SCRUB R2-B: Light & Dark error/offline state boxes must composite over an opaque card surface
// so dark pine canvas (#1C343A) never bleeds behind dark-on-parchment error text (WCAG 2.2 SC 1.4.3).
// Run: node --test scripts/test_r2b_error_state_contrast.mjs
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const tokensCss = fs.readFileSync(path.join(ROOT, "site", "tokens.css"), "utf8");
const directoryCss = fs.readFileSync(path.join(ROOT, "site", "directory.css"), "utf8");
const polishCss = fs.readFileSync(path.join(ROOT, "site", "polish.css"), "utf8");

function hexToRgb(hex) {
  const h = hex.replace("#", "").trim();
  return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)];
}
function blend(fgRgba, bgRgb) {
  const a = fgRgba[3];
  return [
    fgRgba[0] * a + bgRgb[0] * (1 - a),
    fgRgba[1] * a + bgRgb[1] * (1 - a),
    fgRgba[2] * a + bgRgb[2] * (1 - a),
  ];
}
function relLum(rgb) {
  const [r, g, b] = rgb.map((v) => {
    const s = v / 255;
    return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
function contrast(c1, c2) {
  const l1 = relLum(c1);
  const l2 = relLum(c2);
  return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
}

test("directory.css .empty.is-error composites --gold-soft over opaque var(--card)", () => {
  const m = directoryCss.match(/\.empty\.is-error\s*\{([^}]*)\}/);
  assert.ok(m, ".empty.is-error rule must exist in site/directory.css");
  const body = m[1];
  assert.match(body, /background\s*:\s*linear-gradient\(\s*var\(--gold-soft\)\s*,\s*var\(--gold-soft\)\s*\)\s*,\s*var\(--card\)/,
    ".empty.is-error must composite var(--gold-soft) over opaque var(--card), not bare translucent var(--gold-soft)");
});

test("polish.css .st-state-error and .st-state-offline composite over opaque card in both themes and keep .st-state-title unboxed", () => {
  assert.match(polishCss, /html body \.st-state-error,html body \.st-state-offline\{[^}]*linear-gradient\([\s\S]*?\),var\(--st-board-elevated\)/,
    "Dark .st-state-error/.st-state-offline must composite over var(--st-board-elevated)");
  assert.match(polishCss, /html\[data-theme="light"\] body \.st-state-error,html\[data-theme="light"\] body \.st-state-offline\{[^}]*linear-gradient\(var\(--gold-soft\),var\(--gold-soft\)\),var\(--card\)/,
    "Light .st-state-error/.st-state-offline must composite var(--gold-soft) over var(--card)");
  const titleMatch = polishCss.match(/html\[data-theme="light"\] body \.st-state-error \.st-state-title,html\[data-theme="light"\] body \.st-state-offline \.st-state-title\{([^}]*)\}/);
  assert.ok(titleMatch, "Light .st-state-error/.st-state-offline .st-state-title must have its own rule separate from .st-offline-bar");
  assert.doesNotMatch(titleMatch[1], /background\s*:/, ".st-state-title must not paint its own box background");
  assert.match(titleMatch[1], /var\(--st-status-biotoxin-deep\)/, "Light .st-state-title must use --st-status-biotoxin-deep for >=4.5:1 contrast");
});

function resolveToken(block, name, depth = 0) {
  if (depth > 8) throw new Error(`cyclic CSS token ${name}`);
  const m = block.match(new RegExp(`${name}:\\s*([^;]+);`));
  assert.ok(m, `${name} must exist in tokens.css`);
  const val = m[1].trim();
  const vm = val.match(/^var\((--[a-zA-Z0-9-]+)\)$/);
  return vm ? resolveToken(block, vm[1], depth + 1) : val;
}

test("composited Light & Dark error state boxes clear WCAG 2.2 AA (>= 4.5:1) for both title and body text", () => {
  // Verify token values from tokens.css (resolving var(...) aliases to true Paper/Cover values)
  const lightBlock = tokensCss.split('html[data-theme="light"]')[1];
  assert.ok(lightBlock, "Light theme block must exist in tokens.css");
  const cardLight = hexToRgb(resolveToken(lightBlock, "--st-board-elevated"));
  const warnDeepLight = hexToRgb(resolveToken(lightBlock, "--st-status-biotoxin-deep"));
  const mutedLight = hexToRgb(resolveToken(lightBlock, "--st-ink-secondary-light"));
  const softLightVal = resolveToken(lightBlock, "--st-signal-warn-soft");
  const softLightM = softLightVal.match(/rgba\((\d+),\s*(\d+),\s*(\d+),\s*([\d.]+)\)/);
  assert.ok(softLightM, `--st-signal-warn-soft rgba must exist in Light theme (got ${softLightVal})`);
  const softLight = [+softLightM[1], +softLightM[2], +softLightM[3], +softLightM[4]];
  const lightBg = blend(softLight, cardLight);

  const lightTitleRatio = contrast(warnDeepLight, lightBg);
  const lightBodyRatio = contrast(mutedLight, lightBg);
  assert.ok(lightTitleRatio >= 4.5, `Light error title contrast ${lightTitleRatio.toFixed(2)}:1 must be >= 4.5:1`);
  assert.ok(lightBodyRatio >= 4.5, `Light error body contrast ${lightBodyRatio.toFixed(2)}:1 must be >= 4.5:1`);

  const darkBlock = tokensCss.split('html[data-theme="light"]')[0];
  const cardDark = hexToRgb(resolveToken(darkBlock, "--st-board-elevated"));
  const warnDark = hexToRgb(resolveToken(darkBlock, "--st-status-biotoxin"));
  const mutedDark = hexToRgb(resolveToken(darkBlock, "--st-ink-muted"));
  const softDarkVal = resolveToken(darkBlock, "--st-signal-warn-soft");
  const softDarkM = softDarkVal.match(/rgba\((\d+),\s*(\d+),\s*(\d+),\s*([\d.]+)\)/);
  const softDark = [+softDarkM[1], +softDarkM[2], +softDarkM[3], +softDarkM[4]];
  const darkBg = blend(softDark, cardDark);

  const darkTitleRatio = contrast(warnDark, darkBg);
  const darkBodyRatio = contrast(mutedDark, darkBg);
  assert.ok(darkTitleRatio >= 4.5, `Dark error title contrast ${darkTitleRatio.toFixed(2)}:1 must be >= 4.5:1`);
  assert.ok(darkBodyRatio >= 4.5, `Dark error body contrast ${darkBodyRatio.toFixed(2)}:1 must be >= 4.5:1`);
});
