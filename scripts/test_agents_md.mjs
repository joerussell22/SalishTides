// Guards Joe's motto file: AGENTS.md must exist, keep his words, and stay pointed to by CLAUDE.md and GEMINI.md.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, existsSync } from "node:fs";
const read = (p) => readFileSync(new URL("../" + p, import.meta.url), "utf8");
test("AGENTS.md carries Joe's motto and rules word for word", () => {
  assert.ok(existsSync(new URL("../AGENTS.md", import.meta.url)), "AGENTS.md exists");
  const a = read("AGENTS.md");
  for (const line of [
    "DW is a team. Our goal is world-class products.",
    "until we have built something that has never been built.",
    "find the root, even for design",
    "trace down the root cause, then the root cause of that and fix all of them on the whole system.. the right change the right way no bandaids",
    "Joe gives the dream; you weave the path.",
    "docs/coordination/MOTTO.md",
  ]) assert.ok(a.includes(line), "AGENTS.md keeps: " + line);
  for (const f of ["CLAUDE.md", "GEMINI.md"]) assert.match(read(f), /AGENTS\.md/, f + " points to AGENTS.md");
});
