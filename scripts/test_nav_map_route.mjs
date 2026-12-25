import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

const SITE = path.resolve("site");

test("nav.js normalizes /map.html to /map so phone dock Map tab gets aria-current on both routes", () => {
  const nav = fs.readFileSync(path.join(SITE, "nav.js"), "utf8");
  assert.match(nav, /if\s*\(\s*here\s*===\s*"\/map\.html"\s*\)\s*here\s*=\s*"\/map"/, "nav.js must normalize /map.html to /map");
});

test("nav.js normalizes both /index.html and /map.html before calling cur()", () => {
  const nav = fs.readFileSync(path.join(SITE, "nav.js"), "utf8");
  const idxIndex = nav.indexOf('if (here === "/index.html") here = "/";');
  const idxMap = nav.indexOf('if (here === "/map.html") here = "/map";');
  const idxCur = nav.indexOf("function cur(p)");
  assert.ok(idxIndex > 0 && idxMap > idxIndex && idxCur > idxMap, "both normalizations must run before cur()");
});
