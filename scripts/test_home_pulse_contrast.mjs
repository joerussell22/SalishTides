// WCAG 2.2 SC 1.4.3 contrast for the Home pulse bar: .pulse text and .pulse-arrow
// in Light and Dark. Parses site/tokens.css and site/home.css and fails below 4.5:1.
// Run: node --test scripts/test_home_pulse_contrast.mjs
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), "utf8").replace(/\r\n/g, "\n");
const MIN_RATIO = 4.5;

function stripComments(css) {
  return css.replace(/\/\*[\s\S]*?\*\//g, "");
}

function extractRules(css) {
  const rules = [];
  const s = stripComments(css);
  let i = 0;
  while (i < s.length) {
    const open = s.indexOf("{", i);
    if (open < 0) break;
    const selector = s.slice(i, open).trim();
    let depth = 1, j = open + 1;
    while (j < s.length && depth) {
      if (s[j] === "{") depth += 1;
      else if (s[j] === "}") depth -= 1;
      j += 1;
    }
    const body = s.slice(open + 1, j - 1);
    if (selector.startsWith("@")) rules.push(...extractRules(body));
    else if (selector) rules.push({ selector, body });
    i = j;
  }
  return rules;
}

function parseDecls(body) {
  const decls = {};
  for (const part of body.split(";")) {
    const idx = part.indexOf(":");
    if (idx < 0) continue;
    const prop = part.slice(0, idx).trim();
    const value = part.slice(idx + 1).trim();
    if (prop && value) decls[prop] = value;
  }
  return decls;
}

function selectorList(selector) {
  return selector.split(",").map((s) => s.trim()).filter(Boolean);
}

function collectTokens(css, theme) {
  const tokens = {};
  for (const rule of extractRules(css)) {
    const sels = selectorList(rule.selector);
    const isDark = sels.some((s) => s === ":root" || s === 'html[data-theme="dark"]');
    const isLight = sels.some((s) => s === 'html[data-theme="light"]');
    if (theme === "dark" && !isDark) continue;
    if (theme === "light" && !isDark && !isLight) continue;
    const decls = parseDecls(rule.body);
    for (const [prop, value] of Object.entries(decls)) {
      if (prop.startsWith("--")) tokens[prop] = value;
    }
  }
  return tokens;
}

function resolveValue(value, tokens, seen = new Set()) {
  const raw = value.trim();
  const m = raw.match(/^var\(\s*(--[\w-]+)\s*(?:,\s*(.+))?\)$/);
  if (!m) return raw;
  const name = m[1];
  if (seen.has(name)) throw new Error(`cyclic token ${name}`);
  seen.add(name);
  if (tokens[name] != null) return resolveValue(tokens[name], tokens, seen);
  if (m[2]) return resolveValue(m[2], tokens, seen);
  throw new Error(`unresolved token ${name}`);
}

function parseColor(value) {
  const v = value.trim();
  const hex = v.match(/^#([0-9a-f]{6})$/i);
  if (hex) {
    const h = hex[1];
    return [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16));
  }
  const rgb = v.match(/^rgba?\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)/i);
  if (rgb) return [Number(rgb[1]), Number(rgb[2]), Number(rgb[3])];
  throw new Error(`unsupported colour ${value}`);
}

function channel(c) {
  const s = c / 255;
  return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
}

function luminance(rgb) {
  const [r, g, b] = rgb.map(channel);
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrastRatio(fg, bg) {
  const l1 = luminance(fg), l2 = luminance(bg);
  return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
}

function applyRule(target, rule, matchers) {
  if (!selectorList(rule.selector).some((s) => matchers.includes(s))) return;
  Object.assign(target, parseDecls(rule.body));
}

function pulseDecls(homeCss, theme) {
  const decls = {};
  for (const rule of extractRules(homeCss)) {
    applyRule(decls, rule, [".pulse"]);
    if (theme === "light") applyRule(decls, rule, ['html[data-theme="light"] .pulse']);
  }
  return decls;
}

function elementColor(homeCss, theme, className, pulse) {
  const decls = { ...pulse };
  for (const rule of extractRules(homeCss)) {
    applyRule(decls, rule, [`.${className}`]);
    if (theme === "light") {
      applyRule(decls, rule, [
        `html[data-theme="light"] .${className}`,
        `html[data-theme="light"] .pulse .${className}`,
      ]);
    }
  }
  return decls.color || decls["--pulse-ink"];
}

function themePairs(theme) {
  const tokens = collectTokens(read("site/tokens.css"), theme);
  const homeCss = read("site/home.css");
  const pulse = pulseDecls(homeCss, theme);
  const merged = { ...tokens, ...pulse };
  const bg = parseColor(resolveValue(pulse.background, merged));
  const pairs = [
    [".pulse text (--pulse-ink)", pulse.color || pulse["--pulse-ink"]],
    [".pulse-word", elementColor(homeCss, theme, "pulse-word", pulse)],
    [".pulse-arrow", elementColor(homeCss, theme, "pulse-arrow", pulse)],
  ];
  return pairs.map(([label, color]) => {
    const fg = parseColor(resolveValue(color, merged));
    return { theme, label, fg, bg, ratio: contrastRatio(fg, bg) };
  });
}

test("Home pulse text and arrows meet WCAG 2.2 4.5:1 in Light and Dark", () => {
  const results = [...themePairs("dark"), ...themePairs("light")];
  assert.equal(results.length, 6, "three text pairs in each theme");
  for (const row of results) {
    const shown = row.ratio.toFixed(2);
    assert.ok(
      row.ratio >= MIN_RATIO,
      `${row.theme} ${row.label} is ${shown}:1, below ${MIN_RATIO}:1 ` +
        `(rgb(${row.fg.join(", ")}) on rgb(${row.bg.join(", ")}))`,
    );
  }
});
