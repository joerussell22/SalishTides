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
  const code = 'var COMPASS = ["N", "NNE", "NE", "ENE", "E", "ESE", "SE", "SSE", "S", "SSW", "SW", "WSW", "W", "WNW", "NW", "NNW"];\n' +
    ["clockMs", "pt", "compass", "slackWin", "ptDay", "spanPT", "slackCopy"].map(fn).join("\n") + "\nthis.slackCopy = slackCopy;";
  const sb = { window: { SalishTime: { live: () => live } }, Date, Math, isFinite };
  vm.runInNewContext(code, sb);
  return sb.slackCopy;
}
// Tacoma Narrows-shaped slack: 11:52 AM PST turn, NOAA Table 4 window 11:38 AM–12:06 PM (28 min).
const ST = { spot: "Tacoma Narrows", station_name: "The Narrows, 0.3 miles North of Bridge" };
const SL = { time_utc: "2026-12-25T19:52:00Z", type: "slack", label: "before ebb", weak_min: 28, win_start_utc: "2026-12-25T19:38:00Z", win_end_utc: "2026-12-25T20:06:00Z" };
const SL2 = { time_utc: "2026-12-25T20:52:00Z", type: "slack", label: "before flood", weak_min: 28, win_start_utc: "2026-12-25T20:38:00Z", win_end_utc: "2026-12-25T21:06:00Z" };

test("active slack: 'Slack water now · [start–end] (~N min ≤X kt)' + 'Exact turn [t] before [ebb] · [Station] (NOAA)'", () => {
  const c = load()(ST, { phase: "slack", activeSlack: SL, nextSlack: SL }, Date.parse("2026-12-25T19:45:00Z"), null, 0.2, 0.5);
  assert.equal(c.line, "Slack water now · 11:38 AM–12:06 PM (~28 min ≤0.5 kt)");
  assert.equal(c.sub, "Exact turn 11:52 AM before ebb · Tacoma Narrows (NOAA)");
  assert.equal(c.pop, "Fishable slack window (≤0.5 kt) calculated from predicted peak current velocity per NOAA Tidal Current Tables Table 4; exact 0.0 kt turn is 11:52 AM.");
});

test("upcoming slack: 'Next slack [t] · Window [start–end] (~N min ≤X kt)' + 'Turns to [flood] · Now [ebbing NNE 1.4 kt] · [Station] (NOAA)'", () => {
  const c = load()(ST, { phase: "ebb", activeSlack: null, nextSlack: SL2 }, Date.parse("2026-12-25T20:20:00Z"), 22, 1.4, 0.5);
  assert.equal(c.line, "Next slack 12:52 PM · Window 12:38–1:06 PM (~28 min ≤0.5 kt)");
  assert.equal(c.sub, "Turns to flood · Now ebbing NNE 1.4 kt · Tacoma Narrows (NOAA)");
  assert.match(c.pop, /exact 0\.0 kt turn is 12:52 PM\.$/);
});

test("missing values are left out, never invented", () => {
  const f = load();
  const bare = { time_utc: SL2.time_utc, type: "slack" };
  const c = f({ spot: "Tacoma Narrows" }, { phase: "ebb", nextSlack: bare }, Date.parse("2026-12-25T20:20:00Z"), null, null, undefined);
  assert.equal(c.line, "Next slack 12:52 PM", "no window: no Window part, no (~N min)");
  assert.equal(c.sub, "Now ebbing · Tacoma Narrows (NOAA)", "no label, no direction, no speed");
  assert.equal(c.pop, "", "no window: no window popover");
  const noX = f(ST, { phase: "ebb", nextSlack: SL2 }, Date.parse("2026-12-25T20:20:00Z"), 22, 1.4, undefined);
  assert.equal(noX.line, "Next slack 12:52 PM · Window 12:38–1:06 PM (~28 min)", "no feed threshold: no ≤X kt");
  assert.ok(noX.pop.startsWith("Fishable slack window calculated"));
  const noN = f(ST, { phase: "ebb", nextSlack: Object.assign({}, SL2, { weak_min: undefined }) }, Date.parse("2026-12-25T20:20:00Z"), 22, 1.4, 0.5);
  assert.equal(noN.line, "Next slack 12:52 PM · Window 12:38–1:06 PM");
  assert.equal(f(ST, { phase: "flood", nextSlack: null }, Date.now(), 0, 1, 0.5), null);
});

test("a slack on another day carries its weekday; viewing another moment drops 'now'", () => {
  const c = load()(ST, { phase: "ebb", nextSlack: SL2 }, Date.parse("2026-12-24T20:20:00Z"), 22, 1.4, 0.5);
  assert.equal(c.line, "Next slack Fri 12:52 PM · Window Fri 12:38–1:06 PM (~28 min ≤0.5 kt)");
  const away = load(false)(ST, { phase: "slack", activeSlack: SL, nextSlack: SL }, Date.parse("2026-12-25T19:45:00Z"), null, 0.2, 0.5);
  assert.equal(away.line, "Slack water · 11:38 AM–12:06 PM (~28 min ≤0.5 kt)");
  const awayUp = load(false)(ST, { phase: "ebb", nextSlack: SL2 }, Date.parse("2026-12-25T20:20:00Z"), 22, 1.4, 0.5);
  assert.equal(awayUp.sub, "Turns to flood · Ebbing NNE 1.4 kt · Tacoma Narrows (NOAA)");
});

test("the card renders the copy, the (?) source and the sub-line; threshold comes from the feed's slack_window", () => {
  assert.ok(app.includes("slackCopy(st, s, now, dir, kt, predData && predData.slack_window && predData.slack_window.weak_kt)"));
  assert.ok(app.includes('<details class="tkey slk-q"><summary aria-label="Where the slack window comes from">(?)</summary>'));
  assert.equal(/Slack window now \(|Next slack window /.test(app), false, "old card copy gone");
});

test("West Point: a time-only NOAA turn takes precedence over the half-hour series at its exact instant", () => {
  const st = JSON.parse(fs.readFileSync(path.join(ROOT, "scripts/fixtures/ao0291_predictions.json"), "utf8")).currents.PUG1515;
  const now = Date.parse("2026-12-24T03:46:00Z"); // The interpolated sample still has a slight ebb.
  const sb = { HOUR: 3600000 };
  vm.runInNewContext(["covers", "valueAt", "cosSeries", "currentFromEvents", "inRange", "slackWin", "inSlackWin", "currentState"].map(fn).join("\n"), sb);
  assert.ok(sb.valueAt(st.series_kt, now) < 0);
  const state = sb.currentState(st, now);
  assert.equal(state.phase, "slack");
  assert.equal(state.speed, 0);
  assert.equal(state.activeSlack.time_utc, "2026-12-24T03:46:00Z");
  assert.equal(state.nextSlack.time_utc, "2026-12-24T12:27:00Z");
  for (const live of [true, false]) {
    const c = load(live)(st, state, now, null, state.speed, 0.5);
    assert.equal(c.line, "Predicted slack 7:46 PM");
    assert.equal(c.sub, "Turns to flood · West Point (NOAA)");
    assert.equal(c.pop, "");
  }
  for (const t of [now - 1, now + 1]) assert.equal(sb.currentState(st, t).activeSlack, null);
});
