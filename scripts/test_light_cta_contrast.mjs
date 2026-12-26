import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

const SITE = path.resolve("site");

function parseHex(hex) {
  const h = hex.replace("#", "").trim();
  return [
    parseInt(h.slice(0, 2), 16),
    parseInt(h.slice(2, 4), 16),
    parseInt(h.slice(4, 6), 16),
  ];
}

function relLum([r, g, b]) {
  const f = (v) => {
    const x = v / 255;
    return x <= 0.03928 ? x / 12.92 : Math.pow((x + 0.055) / 1.055, 2.4);
  };
  return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
}

function contrast(h1, h2) {
  const l1 = relLum(parseHex(h1));
  const l2 = relLum(parseHex(h2));
  return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
}

test("Light and Dark --st-cta-bg / --st-cta-ink token pairs meet WCAG 2.2 AA (>= 4.5:1)", () => {
  const css = fs.readFileSync(path.join(SITE, "tokens.css"), "utf8");
  const lightBlock = css.slice(css.indexOf('html[data-theme="light"]'));
  const darkBlock = css.slice(0, css.indexOf('html[data-theme="light"]'));

  const resolveVar = (block, name, depth = 0) => {
    if (depth > 5) return null;
    const m = block.match(new RegExp(`${name}\\s*:\\s*([^;]+);`));
    if (!m) return null;
    const val = m[1].trim();
    if (val.startsWith("#")) return val;
    const vm = val.match(/^var\((--[a-z0-9-]+)\)$/i);
    return vm ? resolveVar(block, vm[1], depth + 1) : null;
  };

  const darkBg = resolveVar(darkBlock, "--st-cta-bg");
  const darkInk = resolveVar(darkBlock, "--st-cta-ink");
  const lightBg = resolveVar(lightBlock, "--st-cta-bg");
  const lightInk = resolveVar(lightBlock, "--st-cta-ink");

  assert.ok(darkBg && darkInk, "Dark CTA tokens must resolve to hex");
  assert.ok(lightBg && lightInk, "Light CTA tokens must resolve to hex");
  assert.ok(contrast(darkBg, darkInk) >= 4.5, `Dark CTA contrast ${contrast(darkBg, darkInk).toFixed(2)} < 4.5`);
  assert.ok(contrast(lightBg, lightInk) >= 4.5, `Light CTA contrast ${contrast(lightBg, lightInk).toFixed(2)} < 4.5`);
});

test("No site stylesheet or component pairs background:var(--teal) with hardcoded dark #0F141A/#0B0E13 ink", () => {
  const files = fs.readdirSync(SITE).filter((f) => f.endsWith(".css") || f.endsWith(".js"));
  const bad = [];
  const ruleRe = /\{[^{}]*background\s*:\s*var\((?:--c\s*,\s*)?--teal\)[^{}]*color\s*:\s*#(?:0f141a|0b0e13)\b[^{}]*\}/gi;
  const revRe = /\{[^{}]*color\s*:\s*#(?:0f141a|0b0e13)\b[^{}]*background\s*:\s*var\((?:--c\s*,\s*)?--teal\)[^{}]*\}/gi;
  for (const f of files) {
    const txt = fs.readFileSync(path.join(SITE, f), "utf8");
    if (ruleRe.test(txt) || revRe.test(txt)) bad.push(f);
  }
  assert.deepEqual(bad, [], `Found dark-ink-on---teal rules (2.40:1 in Light): ${bad.join(", ")}`);
});

test("Migrated CTA/chip/badge selectors use --st-cta-bg and --st-cta-ink tokens", () => {
  const checks = [
    ["today.js", /\.tm-day\[aria-pressed=true\]\{background:var\(--st-cta-bg,var\(--teal\)\);color:var\(--st-cta-ink,#0F141A\)/],
    ["hotspots.js", /\.hs-btns button\.go\{background:var\(--st-cta-bg,var\(--teal\)\);border-color:var\(--st-cta-bg,var\(--teal\)\);color:var\(--st-cta-ink,#0F141A\)/],
    ["places.js", /\.pl-links a\.go\{background:var\(--st-cta-bg,var\(--teal\)\);border-color:var\(--st-cta-bg,var\(--teal\)\);color:var\(--st-cta-ink,#0F141A\)/],
    ["species.js", /\.sp-badge\.here\{background:var\(--st-cta-bg,var\(--teal\)\);color:var\(--st-cta-ink,#0F141A\)/],
    ["app.css", /\.cr-sp button\[aria-pressed="true"\]\{background:var\(--c,var\(--st-cta-bg,var\(--teal\)\)\);border-color:var\(--c,var\(--st-cta-bg,var\(--teal\)\)\);color:var\(--st-cta-ink,#0F141A\)/],
  ];
  for (const [file, re] of checks) {
    const txt = fs.readFileSync(path.join(SITE, file), "utf8");
    assert.match(txt, re, `${file} must use --st-cta-bg / --st-cta-ink`);
  }
});
