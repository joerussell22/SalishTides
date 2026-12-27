// LOOP R1: one slack window for the whole site. NOAA's slack time is an instant; how long the current stays weak around it
// is estimated from NOAA Table 4 (Duration of slack) when both adjacent peaks are in range (scripts/slack_window.py).
// Every reader must use that window, never a fixed hour or 20 minutes of its own. Run: node --test scripts/test_slack_window.mjs
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const read = (p) => fs.readFileSync(path.join(ROOT, p), "utf8").replace(/\r\n/g, "\n");
const READERS = ["site/app.js", "site/verdict.js", "site/today.js", "site/home.js"];

test("no reader invents its own slack window (it was ±1 h in four places and 20 min in two)", () => {
  for (const f of READERS) {
    const s = read(f);
    assert.match(s, /win_start_utc/, `${f} reads the feed's window`);
    assert.doesNotMatch(s, /time_utc\) [-+] HOUR\)|\.t [-+] HOUR|sl\.t - view\) <= HOUR/, `${f}: no slack window built from a fixed hour`);
    assert.doesNotMatch(s, /slack[^\n]*20 \* 60000|NEAR_SLACK|SLACK_KT/, `${f}: no 20-minute or 0.15 kt slack rule`);
    const code = s.split("\n").filter((l) => !/^\s*\/\//.test(l)).join("\n"); // copy, not comments (the tide-turn band is its own item)
    assert.doesNotMatch(code, /±1 h slack window|\\u00b11 h\./, `${f}: no copy promising a fixed ±1 h slack window`);
  }
});

test("both feeds write the window, from one module", () => {
  assert.match(read("scripts/fetch_predictions.py"), /slack_window\.annotate\(events, station_name\)/);
  assert.match(read("scripts/fetch_predictions.py"), /"slack_window": slack_window\.feed_rule\(\)/);
  assert.match(read("scripts/fetch_boot.py"), /slack_window\.annotate\(events, r\["station_name"\]\)/, "the NOAA fallback path too");
  assert.match(read("scripts/fetch_boot.py"), /\*\*window_of\(ev\)\}/, "Home's pulse slacks carry it");
});

test("the Python window and feed tests run in the PR checks, including unsupported peaks at West Point", () => {
  execFileSync("python3", ["-I", "-B", "scripts/test_slack_window.py"], { cwd: ROOT });
});

test("the window is NOAA Table 4's: about 2 h at a 1 kt station, under half an hour in the Narrows", () => {
  const py = `import sys; sys.path.insert(0, "scripts"); import slack_window as s
ev = lambda k, t, v=0: {"time_utc": "2026-12-25T" + t + ":00Z", "type": k, "speed_kt": v}
weak = s.annotate([ev("ebb", "10:00", 1.0), ev("slack", "13:23"), ev("flood", "16:00", 1.0)])[1]["weak_min"]
narrows = s.annotate([ev("flood", "11:00", 6.37), ev("slack", "15:07"), ev("ebb", "18:00", 3.04)], "The Narrows")[1]["weak_min"]
print(weak, narrows)`;
  const out = execFileSync("python3", ["-I", "-c", py], { cwd: ROOT, encoding: "utf8" }).trim();
  assert.equal(out, "120 28");
});
