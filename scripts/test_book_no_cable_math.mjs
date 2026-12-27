// The Field Book must not print straight-cable blowback math as a "true depth" (ruled out in AO-028.4 Q4 / AO-029;
// a real wire bows, so length × cos(angle) is not the ball's depth). Read depth on sonar or a depth probe.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
const ROOT = path.resolve(import.meta.dirname, "..");
test("book.html prints no straight-cable depth math", () => {
  const html = fs.readFileSync(path.join(ROOT, "site/book.html"), "utf8");
  assert.doesNotMatch(html, /×\s*cos\s*\d+\s*°/, "no 'wire × cos(angle)' depth formula");
  assert.doesNotMatch(html, />\s*True Depth\s*</i, "no 'True Depth' column computed from wire angle");
  assert.doesNotMatch(html, /\b(86\.6|70\.7)\s*ft\b/, "no 100 ft × cos 30°/45° results");
});
