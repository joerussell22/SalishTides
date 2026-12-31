// AO-029.1 §4.8 (GEMINI-GENERAL): the station card's slack copy, every bracket filled from the feed.
// Run: node --test scripts/test_slack_copy.mjs
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import vm from "node:vm";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const app = fs.readFileSync(path.join(ROOT, "site", "app.js"), "utf8");
// Pull named function declarations out of app.js (brace-matched) so the real code is what runs.
function fn(name) {
  const i = app.indexOf("  function " + name + "(");
  assert.ok(i >= 0, name);
  let d = 0, j = app.indexOf("{", i);
  for (; j < app.length; j++) { if (app[j] === "{") d++; else if (app[j] === "}" && --d === 0) break; }
  return app.slice(i, j + 1);
}
function load(live = true) {
  const start = app.indexOf("  var TS_MIN_MS =");
  const end = app.indexOf("  function parseTsInterval(", start);
  assert.ok(start >= 0 && end > start, "include the app's timestamp parser and bounds");
  const code = 'var COMPASS = ["N", "NNE", "NE", "ENE", "E", "ESE", "SE", "SSE", "S", "SSW", "SW", "WSW", "W", "WNW", "NW", "NNW"];\n' +
    app.slice(start, end) +
    ["clockMs", "pt", "compass", "slackWin", "ptDay", "spanPT", "slackCopy"].map(fn).join("\n") + "\nthis.slackCopy = slackCopy;";
  const sb = { window: { SalishTime: { live: () => live } }, Date, Math, isFinite };
  vm.runInNewContext(fs.readFileSync(path.join(ROOT, "site", "slack.js"), "utf8"), sb);
  vm.runInNewContext(code, sb);
  return sb.slackCopy;
}
// Tacoma Narrows-shaped slack: 11:52 AM PST turn, NOAA Table 4 window 11:38 AM–12:06 PM (28 min).
const ST = { spot: "Tacoma Narrows", station_name: "The Narrows, 0.3 miles North of Bridge" };
const SL = { time_utc: "2026-12-25T19:52:00Z", type: "slack", label: "before ebb", weak_min: 28, win_start_utc: "2026-12-25T19:38:00Z", win_end_utc: "2026-12-25T20:06:00Z" };
const SL2 = { time_utc: "2026-12-25T20:52:00Z", type: "slack", label: "before flood", weak_min: 28, win_start_utc: "2026-12-25T20:38:00Z", win_end_utc: "2026-12-25T21:06:00Z" };

test("the planning hour is independent of the 28-minute weak-current estimate", () => {
  const c = load()(ST, { phase: "slack", activeSlack: SL, nextSlack: SL }, Date.parse("2026-12-25T19:45:00Z"), null, 0.2, 0.5);
  assert.equal(c.line, "Next slack 11:52 AM before ebb");
  assert.equal(c.fishing, "Slack fishing window · 11:22 AM–12:22 PM PT");
  assert.equal(c.weak, "Estimated weak current · 11:38 AM–12:06 PM PT");
  assert.equal(c.sub, "Tacoma Narrows (NOAA)");
  assert.match(c.pop, /30 minutes either side.*can still be strong.*NOAA Table 4 \(0\.5 kt column\)/);
  assert.doesNotMatch(c.pop, /exact 0|safe|fishable/i);
});

test("upcoming slack shows the station and prediction without claiming zero flow", () => {
  const c = load()(ST, { phase: "ebb", nextSlack: SL2 }, Date.parse("2026-12-25T20:20:00Z"), 22, 1.4, 0.5);
  assert.equal(c.line, "Next slack 12:52 PM before flood");
  assert.equal(c.fishing, "Slack fishing window · 12:22–1:22 PM PT");
  assert.equal(c.weak, "Estimated weak current · 12:38–1:06 PM PT");
  assert.equal(c.sub, "Tacoma Narrows (NOAA)");
});

test("a confirmed turn without a weak estimate retains only the fishing window", () => {
  const f = load(), now = Date.parse("2026-12-25T20:20:00Z");
  const bare = { time_utc: SL2.time_utc, type: "slack" };
  const c = f(ST, { phase: "ebb", nextSlack: bare }, now);
  assert.equal(c.line, "Next slack 12:52 PM");
  assert.equal(c.weak, "");
  assert.ok(c.fishing);
  assert.doesNotMatch(c.pop, /Table 4|0\.5 kt/);
  assert.doesNotMatch(f(ST, { nextSlack: SL2 }, now).pop, /0\.5 kt/);
  for (const nextSlack of [null, { ...bare, type: "high" }, { ...bare, time_utc: "bad" }]) {
    assert.equal(f(ST, { phase: "flood", nextSlack }, now), null);
  }
});

test("a post-turn interval spans both Pacific weekdays without claiming live conditions", () => {
  const event = { type: "slack", time_utc: "2026-12-26T08:05:00Z" };
  const c = load(false)(ST, { phase: "ebb", activeFishing: event, nextSlack: null }, Date.parse("2026-12-26T08:25:00Z"));
  assert.equal(c.line, "Predicted slack 12:05 AM");
  assert.equal(c.fishing, "Slack fishing window · Fri 11:35 PM–Sat 12:35 AM PT");
  assert.doesNotMatch(c.line + c.fishing, /now/i);
});

test("the card renders the copy, the (?) source and the sub-line; threshold comes from the feed's slack_window", () => {
  assert.ok(app.includes("slackCopy(st, s, now, dir, kt, predData && predData.slack_window && predData.slack_window.weak_kt)"));
  assert.ok(app.includes('<details class="tkey slk-q"><summary aria-label="Where the slack window comes from">(?)</summary>'));
  assert.ok(app.includes("esc(sc.fishing)") && app.includes("esc(sc.weak)"));
  assert.equal(/Slack window now \(|Next slack window /.test(app), false, "old card copy gone");
});
