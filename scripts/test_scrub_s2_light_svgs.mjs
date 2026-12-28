import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

const ROOT = path.resolve(import.meta.dirname, "..");
const rigsJs = fs.readFileSync(path.join(ROOT, "site/rigs.js"), "utf8");
const appCss = fs.readFileSync(path.join(ROOT, "site/app.css"), "utf8");
const rigsJson = JSON.parse(fs.readFileSync(path.join(ROOT, "site/data/rigs.json"), "utf8"));

test("SCRUB S2: every rig/knot diagram and step SVG has a light-theme print counterpart", () => {
  const missing = [];
  for (const item of rigsJson.items) {
    const paths = [item.diagram, ...(item.steps || []).map((s) => s.svg)];
    for (const p of paths) {
      const printPath = p.replace(/^rigs\//, "rigs/print/");
      if (!fs.existsSync(path.join(ROOT, "site", printPath))) missing.push(printPath);
    }
  }
  assert.deepEqual(missing, [], "all rig/knot SVGs must have site/rigs/print/ light counterparts");
});

test("SCRUB S2: rigs.js resolves light-theme print SVGs and refreshes on salish:theme", () => {
  assert.match(rigsJs, /function themedPath\(path\)/);
  assert.match(rigsJs, /path\.replace\(\/\^rigs\\\/\/,\s*"rigs\/print\/"\)/);
  assert.match(rigsJs, /window\.addEventListener\("salish:theme"/);
});

test("SCRUB S2: app.css sets white paper surface and WCAG-contrast controls for rigs in Light mode", () => {
  assert.match(appCss, /html\[data-theme="light"\] body \.rg-zoom,\s*html\[data-theme="light"\] body \.rg-track\{background:#FFFFFF;border-color:var\(--line\)\}/);
  assert.match(appCss, /html\[data-theme="light"\] body \.rg-dots button::before\{background:var\(--st-border-interactive\)\}/);
  assert.match(appCss, /html\[data-theme="light"\] body \.rg-arr\{background:var\(--card\)/);
});
