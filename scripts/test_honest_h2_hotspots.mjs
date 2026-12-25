import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";

const ROOT = path.resolve(import.meta.dirname, "..");

test("HONEST H2: build_hotspots.py validates rules_note, prime_depth_band_ft_mllw, fish_depth_note, and summary sources", () => {
  const src = fs.readFileSync(path.join(ROOT, "scripts/build_hotspots.py"), "utf8");
  assert.match(src, /PLAN_KEYS\s*=\s*\([^)]*"rules_note"/);
  assert.match(src, /prime_depth_band_ft_mllw.*invalid or missing depth_source/);
  assert.match(src, /fish_depth_note has no valid fish_depth_src/);
  assert.match(src, /summary has no valid summary_src/);
});

test("HONEST H2: check_data.check_hotspots_json rejects unsourced depths, summaries, and rules_note", () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "st-hs-gate-"));
  const badPath = path.join(tmpDir, "bad-spot.json");
  fs.writeFileSync(badPath, JSON.stringify({
    spot_id: "bad-spot",
    name: "Bad Spot",
    sources: [{ n: 1, title: "WDFW", url: "https://wdfw.wa.gov/fishing/regulations" }],
    prime_depth_band_ft_mllw: [150, 90],
    fish_depth_note: "Fish at 50 ft",
    summary: "Great spot",
    rules_note: { text: "Check rules", src: [99] },
  }));
  const py = `import sys, json; sys.path.insert(0, ${JSON.stringify(path.join(ROOT, "scripts"))}); import check_data; print(json.dumps(check_data.check_hotspots_json(${JSON.stringify(badPath)})))`;
  const probs = JSON.parse(execFileSync("python", ["-c", py], { encoding: "utf8" }));
  fs.rmSync(tmpDir, { recursive: true, force: true });
  assert.ok(probs.some((p) => /invalid prime_depth_band_ft_mllw/.test(p)), "rejects inverted depth band");
  assert.ok(probs.some((p) => /missing depth_source/.test(p)), "rejects depth band without depth_source");
  assert.ok(probs.some((p) => /fish_depth_note missing valid fish_depth_src/.test(p)), "rejects unsourced fish_depth_note");
  assert.ok(probs.some((p) => /summary missing valid summary_src/.test(p)), "rejects unsourced summary");
  assert.ok(probs.some((p) => /rules_note missing valid src/.test(p)), "rejects unsourced rules_note");
});
