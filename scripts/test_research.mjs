// Zero-dependency unit tests for Research Library (Run 3 Lane R2-N).
// Run: node --test scripts/test_research.mjs
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const read = (...parts) => fs.readFileSync(path.join(ROOT, ...parts), "utf8");

test("only status: published docs are rendered; hypothesis-only files stay unpublished", () => {
  assert.ok(fs.existsSync(path.join(ROOT, "site", "research", "index.html")), "site/research/index.html exists");
  assert.ok(fs.existsSync(path.join(ROOT, "site", "research", "thermal-line.html")), "thermal-line.html exists");
  assert.equal(
    fs.existsSync(path.join(ROOT, "site", "research", "small-tide-swings.html")),
    false,
    "small-tide-swings.md stays unpublished"
  );
  const idx = read("site", "research", "index.html");
  assert.ok(idx.includes("./thermal-line.html"), "index links to The Thermal Line");
  assert.equal(idx.includes("small-tide-swings"), false, "index does not list unpublished hypothesis file");
});

test("research pages use global .stnav bar, §25 tokens, print CSS, and canonical safety line", () => {
  for (const file of ["index.html", "thermal-line.html"]) {
    const html = read("site", "research", file);
    assert.match(html, /<header class="stnav">/, `${file} has global .stnav`);
    assert.match(html, /href="\.\.\/home\.html"/, `${file} uses ../ relative nav paths`);
    assert.match(html, /href="\.\.\/nav\.css"/, `${file} loads ../nav.css`);
    assert.match(html, /src="\.\.\/nav\.js"/, `${file} loads ../nav.js`);
    assert.match(html, /href="\.\/research\.css"/, `${file} loads ./research.css`);
    assert.match(html, /Planning only — not for navigation\./, `${file} keeps canonical safety line`);
  }
  const css = read("site", "research", "research.css");
  assert.match(css, /@media print/, "research.css includes print-friendly layout");
  assert.match(css, /svg\.st-chalk-plate\.plate-phone\s*\{\s*display:\s*none;\s*\}/, "phone plate selector matches svg.st-chalk-plate specificity");
  assert.match(css, /svg\.st-chalk-plate\.plate-desktop\s*\{\s*display:\s*none;\s*\}/, "desktop plate hidden on phone with matching specificity");
  const allowed = new Set([12, 14, 16, 20, 28]);
  for (const m of css.matchAll(/font-size:\s*([0-9.]+)px/g)) {
    const px = Number(m[1]);
    assert.ok(px >= 12, `sub-12px font-size found in research.css: ${px}px`);
    assert.ok(allowed.has(px), `off-scale font-size found in research.css: ${px}px`);
  }
});

test("The Thermal Line includes provenance badges, Blackboard SVG diagram, and required sections", () => {
  const html = read("site", "research", "thermal-line.html");
  for (const cls of ["prov-measured", "prov-model", "prov-estimate", "prov-unverified"]) {
    assert.ok(html.includes(cls), `thermal-line.html renders ${cls} badge`);
  }
  assert.match(html, /<svg class="st-chalk-plate plate-desktop"/, "includes desktop §25.7 Blackboard Blueprint SVG diagram");
  assert.match(html, /<svg class="st-chalk-plate plate-phone"/, "includes phone 360-wide SVG diagram so labels stay >= 12 px on 390 px phones");
  assert.equal(html.includes("GLM-ARCH"), false, "no internal seat names in public article");
  assert.equal(html.includes("10 sigma"), false, "no unsupported SSCOFS layer count");
  for (const kw of ["King County", "SSCOFS", "ORCA", "USGS", "Lake Washington", "Puget Sound", "1,592", "2026-03-26", "2026-12-09", "10.4319/lo.2004.49.1.0256", "Hasnain", "50–59 °F", "Wismer", "Bevelhimer", "Berge"]) {
    assert.ok(html.includes(kw), `thermal-line.html covers ${kw}`);
  }
  assert.match(html, /Print \/ Save PDF/, "includes print button");
});

test("home.html and footers link to ./research/ and pages.yml wires build_research.py", () => {
  for (const page of ["home.html", "guides.html", "sponsors.html", "coming-soon.html"]) {
    const html = read("site", page);
    assert.ok(html.includes('href="./research/"'), `${page} links to ./research/`);
  }
  const wf = read(".github", "workflows", "pages.yml");
  assert.ok(wf.includes("python3 scripts/build_research.py"), "pages.yml runs build_research.py");
});
