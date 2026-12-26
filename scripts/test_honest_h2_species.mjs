import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";

const ROOT = path.resolve(import.meta.dirname, "..");

test("HONEST H2: sockeye guide no longer prints unsourced 20-28 inch length claim", () => {
  const src = JSON.parse(fs.readFileSync(path.join(ROOT, "data/species/sockeye.json"), "utf8"));
  const built = JSON.parse(fs.readFileSync(path.join(ROOT, "site/data/species.json"), "utf8")).species.sockeye;
  const srcTips = src.id_tips.map((x) => x.text).join(" ");
  const builtTips = built.id_tips.map((x) => x.text).join(" ");
  assert.doesNotMatch(srcTips, /20\s*[-–]\s*28\s*inch/i);
  assert.doesNotMatch(builtTips, /20\s*[-–]\s*28\s*inch/i);
  assert.match(builtTips, /4-10 lb.*3-6 lb/);
});

test("HONEST H2: check_data.check_species_json rejects unsourced items, inverted depths, and bad speeds", () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "st-sp-gate-"));
  const badPath = path.join(tmpDir, "bad.json");
  fs.writeFileSync(badPath, JSON.stringify({
    id: "bad",
    name: "Bad Fish",
    sources: [{ n: 1, title: "Example", url: "https://example.com" }],
    depth: [{ label: "Inverted", min_ft: 100, max_ft: 40, source: 1 }],
    methods: [{ name: "Too fast", text: "Fast", troll_speed_kt: [2, 25], source: 1 }],
    id_tips: [{ text: "Unsourced 30 inches", source: 99 }],
  }));
  const py = `import sys, json; sys.path.insert(0, ${JSON.stringify(path.join(ROOT, "scripts"))}); import check_data; print(json.dumps(check_data.check_species_json(${JSON.stringify(badPath)})))`;
  const probs = JSON.parse(execFileSync("python", ["-c", py], { encoding: "utf8" }));
  fs.rmSync(tmpDir, { recursive: true, force: true });
  assert.ok(probs.some((p) => /inverted/i.test(p)), "must reject inverted depth");
  assert.ok(probs.some((p) => /troll_speed_kt/i.test(p)), "must reject out-of-range troll_speed_kt");
  assert.ok(probs.some((p) => /unknown source/i.test(p)), "must reject unknown source on id_tips");
});
