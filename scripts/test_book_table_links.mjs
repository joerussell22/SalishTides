// Run with the same Python Playwright + Chromium installation as test_directory_clicks.mjs.
import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const script = fileURLToPath(new URL("./book_table_links.py", import.meta.url));
const run = spawnSync(process.platform === "win32" ? "python" : "python3", ["-B", script], {
  encoding: "utf8", timeout: 120000, env: { ...process.env, PYTHONUTF8: "1" }
});
if (run.error) throw run.error;
assert.equal(run.status, 0, run.stderr || run.stdout);
const cases = JSON.parse(run.stdout);
assert.equal(cases.length, 11);
for (const { name, error } of cases) {
  test("Field Book / " + name, () => assert.equal(error, "", error));
}
