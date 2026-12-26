import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

const ROOT = path.resolve(import.meta.dirname, "..");
const speciesJs = fs.readFileSync(path.join(ROOT, "site/species.js"), "utf8");

test("SCRUB S2: species.js triggers SalishFetch.needDetails in open() and render()", () => {
  const renderBlock = speciesJs.slice(speciesJs.indexOf("function render(cardEl)"), speciesJs.indexOf("function close()"));
  const openBlock = speciesJs.slice(speciesJs.indexOf("function open()"), speciesJs.indexOf("document.addEventListener(\"keydown\""));
  assert.match(renderBlock, /window\.SalishFetch\.needDetails\(\)/);
  assert.match(openBlock, /window\.SalishFetch\.needDetails\(\)/);
});

test("SCRUB S2: species.js generates unique SVG pattern IDs per depth chart instance", () => {
  assert.doesNotMatch(speciesJs, /id="st-pd-water"/);
  assert.match(speciesJs, /var patId = "st-pd-water-" \+ \(\+\+uid\);/);
  assert.match(speciesJs, /fill="url\(#" \+ patId \+ "\)"|fill="url\(#' \+ patId \+ '\)"/);
});
