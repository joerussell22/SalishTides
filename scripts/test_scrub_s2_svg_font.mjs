import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

const ROOT = path.resolve(import.meta.dirname, "..");
const polishCss = fs.readFileSync(path.join(ROOT, "site/polish.css"), "utf8");

test("SCRUB S2: polish.css does not override SVG user-space font-size in rig/knot diagrams", () => {
  assert.doesNotMatch(polishCss, /\.rg-zin svg text/);
  assert.doesNotMatch(polishCss, /\.rg-sv svg text/);
});
