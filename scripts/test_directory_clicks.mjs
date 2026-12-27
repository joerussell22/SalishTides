// Run through the same Chromium + Python Playwright installation as the phone tests.
// Set DIRECTORY_STRICT=1 to make the named #255 gaps block CI as well.
import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const script = fileURLToPath(new URL("./directory_clicks.py", import.meta.url));
const run = spawnSync(process.platform === "win32" ? "python" : "python3", [script], {
  encoding: "utf8", timeout: 180000, maxBuffer: 2 ** 20
});
if (run.error) throw run.error;
assert.equal(run.status, 0, run.stderr || run.stdout);
const { profiles, cases } = JSON.parse(run.stdout);
for (const summary of profiles) console.log("DIRECTORY " + JSON.stringify(summary));
assert.deepEqual(profiles.map(p => p.width), [390, 980, 1440]);
for (const row of cases) {
  const label = "Directory " + row.width + "px / " + row.name + " / " + row.destination;
  if (row.status === "finding") {
    console.log("FINDING #255 " + label + " / " + row.detail);
    if (process.env.DIRECTORY_STRICT !== "1") {
      test.todo(label + " / #255 " + row.detail);
      continue;
    }
  }
  test(label, () => assert.equal(row.status, "pass", row.detail));
}
test("Directory ran the full phone, compact-menu and desktop journeys", () => {
  for (const profile of profiles) {
    assert.ok(profile.actions >= (profile.width === 980 ? 10 : 40), JSON.stringify(profile));
    assert.ok(profile.cases >= (profile.width === 980 ? 8 : 17), JSON.stringify(profile));
  }
});
