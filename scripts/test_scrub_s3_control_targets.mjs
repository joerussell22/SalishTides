// SCRUB S3: the shared filter controls hold the 44 px target floor at their source, so every page that uses them gets it.
// Run: node --test scripts/test_scrub_s3_control_targets.mjs
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const site = (p) => fs.readFileSync(path.join(ROOT, "site", p), "utf8");
const css = site("directory.css");
const PAGES = fs.readdirSync(path.join(ROOT, "site")).filter((n) => n.endsWith(".html"));

// A rule's body by its selector; a property's value read to its semicolon.
const body = (selector) => { const m = new RegExp("(^|\\n)" + selector.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + "\\s*\\{([^}]*)\\}").exec(css); assert.ok(m, "directory.css has " + selector); return m[2]; }; // group 1 is the line break the rule starts after
const value = (ruleBody, prop) => { const m = new RegExp("(?:^|;)\\s*" + prop + ":([^;]*)").exec(ruleBody); assert.ok(m, "sets " + prop); return m[1].trim(); };

test("the filter input, the filter select and the segmented buttons are 44 px tall at the source, and a segmented button 44 px wide", () => {
  for (const selector of [".filters input, .filters select", ".seg button"]) assert.equal(value(body(selector), "min-height"), "44px", selector);
  // A short label does not reach the floor on its own: "All" is 41.5 px wide beside its 12 px padding.
  assert.equal(value(body(".seg button"), "min-width"), "44px");
});

test("that is the project's own floor, and the page's other controls already hold it", () => {
  const design = fs.readFileSync(path.join(ROOT, "DESIGN.md"), "utf8");
  assert.match(design, /Touch targets at least 44 px/);
  assert.match(design, /Every interactive control[^\n]*`44×44 px` touch-target floor/);
  assert.equal(value(body(".cta, .cta-sec"), "min-height"), "44px");
  assert.equal(value(body(".foot-links a"), "min-height"), "44px");
});

test("no page has to raise a shared control on its own: any page-local rule that does is now only a repeat of the source", () => {
  // A page's own <style> may still name these selectors (Derbies does, from before the source was fixed); it may not be the
  // only place the height is set, and it may not say something other than the source.
  for (const p of PAGES) {
    const style = /<style>([\s\S]*?)<\/style>/.exec(site(p));
    if (!style) continue;
    for (const m of style[1].matchAll(/([^{}]+)\{([^{}]*min-height:\s*(\d+)px[^{}]*)\}/g)) {
      const sel = m[1].trim();
      if (!/\.filters input|\.filters select|\.seg button/.test(sel)) continue;
      assert.equal(m[3], "44", p + ": " + sel + " says the same as the source");
    }
  }
});

test("every page that uses the shared controls loads the shared stylesheet", () => {
  for (const p of PAGES) {
    const html = site(p);
    // Whole class names only: the map's `ly-seg` is not `seg`.
    if (/class="(?:[^"\s]+\s)*(?:filters|seg)(?:\s[^"\s]+)*"/.test(html)) assert.match(html, /href="\.\/directory\.css"/, p + " loads directory.css");
  }
});
