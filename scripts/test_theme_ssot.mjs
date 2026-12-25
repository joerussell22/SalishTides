import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

const SITE = path.resolve("site");

test("Only theme.js and app.js may reference legacy st-theme key (single theme SSOT)", () => {
  const allowed = new Set(["theme.js", "app.js"]);
  const files = fs.readdirSync(SITE).filter((f) => f.endsWith(".js"));
  const offenders = [];
  for (const f of files) {
    if (allowed.has(f)) continue;
    const txt = fs.readFileSync(path.join(SITE, f), "utf8");
    if (/["']st-theme["']/.test(txt)) offenders.push(f);
  }
  assert.deepEqual(offenders, [], `Secondary scripts must not read legacy st-theme: ${offenders.join(", ")}`);
});

test("derbies.html loads pre-paint theme.js and derbies.js never mutates dataset.theme", () => {
  const html = fs.readFileSync(path.join(SITE, "derbies.html"), "utf8");
  assert.match(html, /<script\s+src="\.\/theme\.js"><\/script>/, "derbies.html must load theme.js");
  const js = fs.readFileSync(path.join(SITE, "derbies.js"), "utf8");
  assert.doesNotMatch(js, /dataset\.theme\s*=/, "derbies.js must not overwrite documentElement.dataset.theme");
});
