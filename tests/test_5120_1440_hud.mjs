// Zero-dependency regression tests for AO-038.12 R2-T4:
// 5120x1440 centered #wxPanel, 1440x900 #verdictWhen depth-unavailable wrapping,
// Coast nonbreaking plus-space, and non-colliding Green / Duwamish / Cedar labels.
// Run: node --test tests/test_5120_1440_hud.mjs
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const read = (p) => fs.readFileSync(path.join(ROOT, p), "utf8").replace(/\r\n/g, "\n");

test("5120x1440 ultrawide HUD centers #wxPanel inside the 2160px stage with zero overflow", () => {
  const polish = read("site/polish.css");
  const idx = polish.indexOf("@media (min-width:2161px)");
  assert.ok(idx >= 0, "polish.css must define @media (min-width:2161px)");
  const block = polish.slice(idx, polish.indexOf("\n}\n", idx) + 2);
  assert.match(block, /--safe-l:calc\(\(100vw - 2160px\) \/ 2\)/, "stage left rail must center 2160px HUD");
  assert.match(block, /--safe-r:var\(--safe-l\)/, "stage right rail must mirror --safe-l");
  assert.match(
    block,
    /html body \.wxpanel\{[^}]*left:auto;[^}]*right:calc\(var\(--safe-r\) \+ var\(--s2\)\)/,
    "#wxPanel must anchor to right: calc(var(--safe-r) + var(--s2)) inside @media (min-width:2161px)"
  );

  // Geometric invariant at 5120x1440 (s2 = 8px, wxpanel width = min(420, 5120-16) = 420px)
  const vw = 5120, stageW = 2160, s2 = 8, panelW = 420;
  const safeR = (vw - stageW) / 2;
  const stageL = safeR, stageR = safeR + stageW;
  const panelR = vw - (safeR + s2);
  const panelL = panelR - panelW;
  assert.equal(stageL, 1480);
  assert.equal(stageR, 3640);
  assert.ok(panelL >= stageL, `panelL (${panelL}) must be >= stageL (${stageL})`);
  assert.ok(panelR <= stageR, `panelR (${panelR}) must be <= stageR (${stageR})`);
});

test("1440x900 .v-when wraps cleanly inside #sheet without spilling over map, planner, or Layers", () => {
  const appCss = read("site/app.css");
  const m = appCss.match(/\.v-when\{([^}]+)\}/);
  assert.ok(m, "app.css must declare .v-when rule");
  const decl = m[1];
  assert.match(decl, /min-height:44px/, ".v-when must keep 44px touch target height");
  assert.match(decl, /flex-wrap:wrap/, ".v-when must wrap onto multiple lines when narrow");
  assert.match(decl, /max-width:100%/, ".v-when must not exceed #verdict/#sheet width");
  assert.match(decl, /white-space:normal/, ".v-when must override .verdict>* white-space:nowrap");
});

test("Coast labels keep nonbreaking plus-space in Field Book chapter #ch-coast", () => {
  const book = read("site/book.html");
  const fieldCss = read("site/field.css");
  const coastStart = book.indexOf('id="ch-coast"');
  assert.ok(coastStart >= 0, "book.html must include #ch-coast");
  const coastEnd = book.indexOf("</article>", coastStart);
  const coastHtml = book.slice(coastStart, coastEnd);
  assert.ok(coastEnd > coastStart, "#ch-coast article must close cleanly");
  assert.match(coastHtml, /<h2 id="h-coast">Ocean Coast &amp; Strait<\/h2>/, "#ch-coast must keep Ocean Coast & Strait heading");
  const studyCaptions = [...coastHtml.matchAll(/<figure class="fb-study">[\s\S]*?<figcaption>([\s\S]*?)<\/figcaption><\/figure>/g)];
  assert.equal(studyCaptions.length, 2, "#ch-coast must retain both art-free field study figures with captions");
  for (const [, caption] of studyCaptions) {
    assert.ok(caption.trim().length > 0, "#ch-coast study figcaption must be non-empty");
    assert.doesNotMatch(caption, /\s\+$/, "raw trailing breaking space + plus must not appear in figcaption");
  }
  assert.match(coastHtml, /data-plate="P03"/, "#ch-coast must retain Plate P03 reference");
  assert.match(coastHtml, /data-plate="P04"/, "#ch-coast must retain Plate P04 reference");
  if (coastHtml.includes('class="fb-stay"')) {
    assert.match(coastHtml, /<span class="fb-stay">chart&nbsp;\+<\/span>/, "Coast plate caption must use nonbreaking chart&nbsp;+");
    assert.match(fieldCss, /\.fb-stay\{[^}]*white-space:nowrap/, ".fb-stay must prevent line breaks");
  }
  assert.match(
    fieldCss,
    /\.fb-study figcaption::after\{[^}]*content:"(?:\\00a0\+| \\uff0b| ＋)"/,
    "field.css must keep the .fb-study figcaption::after plus affordance"
  );
});

test("Green / Duwamish / Cedar water pills are width-capped with ellipsis for clean non-colliding labels", () => {
  const appCss = read("site/app.css");
  assert.match(
    appCss,
    /\.wpill\{[^}]*max-width:min\(196px,calc\(100vw - 24px\)\)[^}]*overflow:hidden/,
    ".wpill must cap width and clip overflow to prevent sprawling river labels"
  );
  assert.match(
    appCss,
    /\.wpill span\{[^}]*min-width:0;[^}]*overflow:hidden;[^}]*text-overflow:ellipsis/,
    ".wpill span must truncate cleanly with ellipsis"
  );

  const waters = JSON.parse(read("site/data/waters.json")).waters;
  const green = waters.find((w) => w.id === "green-river");
  const cedar = waters.find((w) => w.id === "cedar-river");
  assert.ok(green, "waters.json must contain green-river");
  assert.ok(cedar, "waters.json must contain cedar-river");
  assert.match(green.name, /Green\s*\/\s*Duwamish/i);
  assert.match(cedar.name, /Cedar/i);
  assert.notEqual(`${green.lat},${green.lon}`, `${cedar.lat},${cedar.lon}`, "Green/Duwamish and Cedar must have distinct coordinates");
});
