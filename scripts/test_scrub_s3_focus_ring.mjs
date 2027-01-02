// SCRUB S3: the focus indicator has its own tokens and shows on every surface each theme paints on.
// Run: node --test scripts/test_scrub_s3_focus_ring.mjs
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const read = (p) => fs.readFileSync(path.join(ROOT, "site", p), "utf8");
const tokens = read("tokens.css");
const [darkPart, lightPart] = tokens.split('html[data-theme="light"] {');

// Each theme's custom properties, by name. A theme block redefines what it changes and inherits the rest from the base block.
const props = (text) => Object.fromEntries([...text.matchAll(/(--[\w-]+)\s*:\s*([^;]+);/g)].map((m) => [m[1], m[2].trim()]));
const base = props(darkPart), light = { ...base, ...props(lightPart) };
// A property's value down to its colour: every var() in these tokens ends at a hex.
const colour = (map, name) => {
  let v = map[name];
  for (let i = 0; i < 12 && v && v.startsWith("var("); i++) v = map[v.slice(4, -1).trim()];
  assert.match(v || "", /^#[0-9A-Fa-f]{6}$/, name + " resolves to a hex colour");
  return v;
};
// The band is a box-shadow (`0 0 0 2px <colour>`): its colour is the one var() or hex inside it.
const bandColour = (map) => { const m = /var\((--[\w-]+)\)|#[0-9A-Fa-f]{6}/.exec(map["--st-focus-halo"]); assert.ok(m, "the band names a colour"); return m[1] ? colour(map, m[1]) : m[0]; };
// WCAG relative luminance and contrast ratio (https://www.w3.org/WAI/WCAG22/Understanding/non-text-contrast.html).
const lin = (v) => { v /= 255; return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; };
const lum = (hex) => [0.2126, 0.7152, 0.0722].reduce((n, k, i) => n + k * lin(parseInt(hex.slice(1 + 2 * i, 3 + 2 * i), 16)), 0);
const contrast = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };

test("the focus indicator is three tokens, defined in both themes: the ring, the band's width, the band", () => {
  for (const t of ["--st-focus-ring", "--st-focus-gap", "--st-focus-halo"]) {
    assert.ok(t in base, "Dark defines " + t);
    assert.ok(t in props(lightPart), "Light defines " + t);
  }
  // Dark paints on dark surfaces only, so its ring resolves to --focus (#D9B44A) and the band is absent.
  assert.equal(base["--st-focus-gap"], "0px");
  assert.equal(base["--st-focus-halo"], "none");
  assert.equal(colour(base, "--st-focus-ring"), colour(base, "--focus"), "Dark's ring resolves to --focus");
  assert.equal(colour(base, "--st-focus-ring"), "#D9B44A");
  // Light's ring resolves to --focus (#684D09) and the band is the on-pine ink.
  assert.equal(colour(light, "--st-focus-ring"), colour(light, "--focus"), "Light's ring resolves to --focus");
  assert.equal(colour(light, "--st-focus-ring"), "#684D09");
  assert.equal(bandColour(light), colour(light, "--st-ink-on-pine"));
});

test("the page's focus rule reads the tokens and borrows no link ink for the ring", () => {
  const css = read("directory.css");
  const rule = /a:focus-visible, button:focus-visible, input:focus-visible, select:focus-visible \{([^}]*)\}/.exec(css);
  assert.ok(rule, "directory.css has the page's focus rule");
  assert.match(rule[1], /outline: 2px solid var\(--st-focus-ring, var\(--teal\)\);/);
  assert.match(rule[1], /outline-offset: calc\(2px \+ var\(--st-focus-gap, 0px\)\);/);
  assert.match(rule[1], /box-shadow: var\(--st-focus-halo, none\);/);
  // --teal survives only as the fallback of the ring token, for a page that loads directory.css without tokens.css.
  for (const [f, text] of [["directory.css", css.replace(rule[0], "")], ["nav.css", read("nav.css")], ["home.css", read("home.css")]]) {
    assert.equal(/outline(?:-color)?:[^;]*var\(--teal\)/.test(text), false, f + " paints no outline in --teal");
  }
});

test("Light: on every surface the theme paints on, the ring or the band under it clears 3:1 (WCAG 1.4.11; technique C40)", () => {
  const ring = colour(light, "--st-focus-ring"), band = bandColour(light);
  assert.ok(contrast(ring, band) >= 3, "the ring and the band tell each other apart: " + contrast(ring, band).toFixed(2));
  const surfaces = { "the paper canvas": "--bg", "the pine masthead": "--st-nav-bg", "Home's moss panel": "--st-panel-moss", "a parchment card": "--card", "an ivory control": "--card-2", "the chart's land": "--st-map-land", "the chart's water": "--st-map-water" };
  const seen = [];
  for (const [name, token] of Object.entries(surfaces)) {
    const on = colour(light, token), best = Math.max(contrast(ring, on), contrast(band, on));
    seen.push(name + " " + contrast(ring, on).toFixed(2) + " / " + contrast(band, on).toFixed(2));
    assert.ok(best >= 3, "on " + name + " (" + on + ") the ring shows " + contrast(ring, on).toFixed(2) + ":1 and the band " + contrast(band, on).toFixed(2) + ":1");
  }
  // The failure this replaces: the ring alone, on the two dark surfaces.
  for (const token of ["--st-nav-bg", "--st-panel-moss"]) assert.ok(contrast(band,colour(light,token)) >= 3, "the band clears pine and moss");
});

test("Dark: the ring alone clears 3:1 on each dark surface", () => {
  const ring = colour(base, "--st-focus-ring");
  for (const [name, token] of Object.entries({ "the canvas": "--bg", "a card": "--card", "a pill": "--card-2" })) assert.ok(contrast(ring, colour(base, token)) >= 3, "on " + name);
});

test("the bar, the dock and the More sheet keep their own single inset ring (no band from the page rule)", () => {
  const css = read("nav.css");
  for (const selector of [".stnav :focus-visible", ".zdock :focus-visible,.zmore :focus-visible"]) {
    const rule = new RegExp("^" + selector.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + "\\{([^}]*)\\}", "m").exec(css);
    assert.ok(rule, "nav.css has " + selector);
    assert.match(rule[1], /outline:2px solid var\(--st-nav-accent/);
    assert.match(rule[1], /outline-offset:-2px;box-shadow:none/, selector + " opts out of the band");
  }
  // Their accent shows on the bar in both themes: the pine bar in Light, the obsidian bar in Dark.
  assert.ok(contrast(colour(light, "--st-nav-accent"), colour(light, "--st-nav-bg")) >= 3, "Light bar");
  assert.ok(contrast(colour(base, "--st-nav-accent"), colour(base, "--st-nav-bg")) >= 3, "Dark bar");
});
