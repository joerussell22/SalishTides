// SCRUB S3: the scrollport is inset for the sticky bar and the fixed dock, so focus and anchors never land under them.
// Run: node --test scripts/test_scrub_s3_scrollport.mjs
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const read = (p) => fs.readFileSync(path.join(ROOT, "site", p), "utf8");
const css = read("nav.css");

// A rule's body by its selector at the start of a line (indented or not), so `html body .zdock{…}` is not taken for `.zdock{…}`.
const body = (selector) => {
  const m = new RegExp("^[ \\t]*" + selector.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + "\\{([^}]*)\\}", "m").exec(css);
  assert.ok(m, "nav.css has a rule for " + selector);
  return m[1];
};
// A property's value inside a rule body, read to its semicolon: a calc() holds many brackets and never a semicolon.
// A declaration may start its own line inside the rule, so whitespace before the name is allowed.
const value = (ruleBody, prop) => {
  const m = new RegExp("(?:^|;)\\s*" + prop + ":([^;]*)").exec(ruleBody);
  assert.ok(m, ruleBody.slice(0, 40) + "… sets " + prop);
  return m[1];
};

test("the scrollport keeps the bar's height clear at the top, by the bar's own height expression", () => {
  assert.equal(value(body("html"), "scroll-padding-top"), value(body(".stnav"), "height"));
});

test("the scrollport keeps the dock's room clear at the bottom, only where the dock is drawn, in both dock heights", () => {
  // Each bottom inset on the root, with the media condition its line sits under.
  const insets = [...css.matchAll(/^(?:@media ([^{]+)\{)?html\{scroll-padding-bottom:([^}]*)\}/gm)].map((m) => [m[1] || "", m[2]]);
  // The page already pads its own end by the dock's height so the last content can scroll clear of it.
  const rooms = [...css.matchAll(/html body\.zdock-body\{padding-bottom:([^}]*)\}/g)].map((m) => m[1]);
  assert.deepEqual(insets.map((x) => x[1]), rooms, "the bottom insets are the dock's two rooms, in order");
  for (const [where] of insets) assert.match(where, /max-width:899px/, "no bottom inset outside the dock's range: " + where);
});

test("the dock's room adds up from the dock's own box: 4 px above + a 44 px item + 4 px below + the 1 px border, and 4 px of air", () => {
  const dock = body(".zdock"), padding = value(dock, "padding");
  const above = parseInt(padding, 10), below = +/\+ (\d+)px\) max\(8px/.exec(padding)[1];
  const border = parseInt(value(dock, "border-top"), 10), tall = parseInt(value(body(".zdock a,.zdock button"), "min-height"), 10);
  assert.equal(above + tall + below + border, 53, "the dock is 53 px tall");
  assert.match(body("html body.zdock-body"), /^padding-bottom:calc\(57px \+/, "the page keeps 57 px: the dock and 4 px of air above it");
});
