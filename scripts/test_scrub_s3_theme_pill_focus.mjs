// SCRUB S3: the lit half of the theme pill shows keyboard focus in a colour other than its own fill.
// Run: node --test scripts/test_scrub_s3_theme_pill_focus.mjs
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const read = (p) => fs.readFileSync(path.join(ROOT, "site", p), "utf8");
const nav = read("nav.css"), tokens = read("tokens.css");

// Every custom property a text sets. A declaration ends at a semicolon, at a closing brace, or at the end of the text (a rule
// body read on its own has lost its closing brace, so its last declaration simply stops).
const props = (text) => Object.fromEntries([...text.matchAll(/(--[\w-]+)\s*:\s*([^;}]+?)(?=\s*[;}]|$)/gm)].map((m) => [m[1], m[2].trim()]));
// Every rule's body for a selector at the start of a line (a selector may be set in more than one rule).
const bodies = (css, selector) => { const re = new RegExp("^" + selector.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + "\\{([^}]*)\\}", "gm"); const all = [...css.matchAll(re)].map((m) => m[1]); assert.ok(all.length, "has a rule for " + selector); return all.join(";"); };
// (ids, classes + attributes + pseudo-classes, elements): the order two rules of the same origin are decided by.
const specificity = (selector) => selector.split(/[\s>+~]+/).filter(Boolean).reduce((n, part) => {
  const noIds = part.replace(/#[\w-]+/g, ""), attrs = (noIds.match(/\[[^\]]*\]/g) || []).length, noAttrs = noIds.replace(/\[[^\]]*\]/g, "");
  const pseudo = (noAttrs.match(/:[\w-]+/g) || []).length, bare = noAttrs.replace(/\.[\w-]+/g, "").replace(/:[\w-]+/g, "").trim();
  return [n[0] + (part.length - noIds.length ? 1 : 0), n[1] + (part.match(/\.[\w-]+/g) || []).length + attrs + pseudo, n[2] + (bare ? 1 : 0)];
}, [0, 0, 0]);
const beats = (a, b) => { const [x, y] = [specificity(a), specificity(b)]; return x[0] !== y[0] ? x[0] > y[0] : x[1] !== y[1] ? x[1] > y[1] : x[2] > y[2]; };

// Each theme's colour table: tokens.css, then the bar's own two rules that set the pill's tokens.
const [darkPart, lightPart] = tokens.split('html[data-theme="light"] {');
const maps = {
  Dark: { ...props(darkPart), ...props(bodies(nav, ".stnav")) },
  Light: { ...props(darkPart), ...props(lightPart), ...props(bodies(nav, ".stnav")), ...props(bodies(nav, 'html[data-theme="light"] .stnav')) },
};
const colour = (map, name) => { let v = map[name]; assert.ok(v, name + " is set"); for (let i = 0; /^var\(/.test(v) && i < 12; i++) v = map[v.slice(4, -1).trim()]; assert.match(v, /^#[0-9A-Fa-f]{6}$/, name + " ends at a hex"); return v; };
const lin = (v) => { v /= 255; return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; };
const lum = (hex) => [0.2126, 0.7152, 0.0722].reduce((n, k, i) => n + k * lin(parseInt(hex.slice(1 + 2 * i, 3 + 2 * i), 16)), 0);
const contrast = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };

test("why the ring vanished: in both themes the bar's ring colour is the very colour of the lit half's fill", () => {
  for (const [theme, map] of Object.entries(maps)) assert.equal(colour(map, "--st-nav-accent"), colour(map, "--nav-pill"), theme + ": the accent ring and the lit fill are one colour");
});

test("the lit half's focus ring takes the pill's ink, and its rule outranks the bar's ring", () => {
  const LIT = '.stnav-theme button[aria-pressed="true"]:focus-visible', BAR = ".stnav :focus-visible";
  assert.match(bodies(nav, LIT), /outline-color:var\(--nav-pill-ink\)/);
  assert.match(bodies(nav, ".stnav-theme button[aria-pressed=\"true\"]"), /background:var\(--nav-pill\)/, "the fill is the pill's colour");
  assert.ok(beats(LIT, BAR), LIT + " outranks " + BAR);
});

test("in both themes the lit half's ring clears 3:1 against the fill it is painted on", () => {
  for (const [theme, map] of Object.entries(maps)) {
    const fill = colour(map, "--nav-pill"), ink = colour(map, "--nav-pill-ink"), accent = colour(map, "--st-nav-accent");
    assert.ok(contrast(ink, fill) >= 3, theme + ": the ink ring shows on the fill, " + contrast(ink, fill).toFixed(2) + ":1 (the accent ring was " + contrast(accent, fill).toFixed(2) + ":1)");
  }
});
