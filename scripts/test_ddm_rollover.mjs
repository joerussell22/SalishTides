// discover.js ddm1: degrees-decimal-minutes must carry a minute that rounds to 60 into the next degree.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
const src = readFileSync(new URL("../site/discover.js", import.meta.url), "utf8");
const body = src.match(/function ddm1\(v, pos, neg\) \{([\s\S]*?)\n  \}/)[1];
const ddm1 = new Function("v", "pos", "neg", body);
test("a minute that rounds to 60.000 carries into the degree", () => {
  assert.equal(ddm1(46.999999, "N", "S"), "47° 00.000′ N");
  assert.equal(ddm1(-122.9999995, "E", "W"), "123° 00.000′ W");
});
test("ordinary values are unchanged and minutes are two-digit", () => {
  assert.equal(ddm1(47.6026, "N", "S"), "47° 36.156′ N");
  assert.equal(ddm1(47.05, "N", "S"), "47° 03.000′ N");
  assert.doesNotMatch(ddm1(46.9999999, "N", "S"), /60\.000/);
});
