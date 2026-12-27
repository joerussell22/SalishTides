// Real clicks, not a DOM-only link crawl. Reuse Chromium from Checks.
import assert from "node:assert/strict";
import test from "node:test";
import { spawnSync } from "node:child_process";

test("deferred station data updates an open West Point query on desktop and phone", () => {
  const r = spawnSync(process.platform === "win32" ? "python" : "python3", ["-B", "scripts/deferred_station.py"],
    { cwd: new URL("../", import.meta.url), encoding: "utf8", timeout: 165000 });
  console.log(r.stdout);
  assert.equal(r.status, 0, String(r.error || r.stderr));
});
