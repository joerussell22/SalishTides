// Synthetic current events exercise the chart and fallback without a map or a network.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import vm from "node:vm";

const read = name => readFileSync(new URL("../site/" + name + ".js", import.meta.url), "utf8");
const app = read("app"), holes = read("hotspots");
const piece = (source, from, until) => {
  const start = source.indexOf(from), end = source.indexOf(until, start + from.length);
  assert.ok(start >= 0 && end > start, from);
  return source.slice(start, end);
};
const minute = 60000, turn = Date.parse("2026-12-30T00:47:00Z");
const iso = offset => new Date(turn + offset * minute).toISOString();
const slack = { type: "slack", time_utc: iso(0), label: "before flood",
  win_start_utc: iso(-17), win_end_utc: iso(17) };

function fixture(offset, velocity, events = [slack]) {
  const station = { status: "ok", events, series_kt: [[iso(-90), velocity], [iso(90), velocity]] };
  const now = turn + offset * minute;
  const ctx = {
    HOUR: 3600000, SLACK_SOON: 45 * minute, NOW: () => now, esc: String, pt: String, inWords: String,
    predData: { currents: { test: station } }
  };
  ctx.window = ctx;
  ctx.SalishPredictions = ctx.predData;
  vm.createContext(ctx);
  vm.runInContext(read("slack"), ctx);
  vm.runInContext([
    piece(app, "  var TS_MIN_MS =", "  function resolveAlertEnd("),
    piece(app, "  function valueAt(", "  // ---- charts"),
    piece(app, "  var WEAK_KT =", "  var TIDE_KEY ="),
    piece(app, "  function currentState(", "  function hero("),
    piece(holes, "  function val(", "  function inSeason(")
  ].join("\n"), ctx);
  ctx.SalishCurrentState = () => ctx.currentState(station, now);
  return {
    state: ctx.SalishCurrentState(),
    status: prime => ctx.status({ nearest_current_station: { id: "test", spot: "Test" }, prime_tide_phase: prime })
  };
}

test("a strong series wins over a weak-current estimate without changing the fishing hour", () => {
  for (const [v, phase] of [[-0.60, "ebb"], [0.51, "flood"]]) {
    const x = fixture(10, v);
    assert.equal(x.state.phase, phase);
    assert.equal(x.state.activeSlack, null);
    assert.equal(x.state.activeFishing, slack);
    assert.match(x.status("slack").text, /slack fishing window/i);
  }
  assert.equal(fixture(-10, 0.5).state.phase, "slack");
});

test("the fallback includes both 30-minute boundaries, excludes the former one-hour shoulders", () => {
  for (const m of [-30, 0, 30]) assert.equal(fixture(m, 1).status("slack").cls, "in");
  for (const m of [-39, -31, 31, 45]) {
    const x = fixture(m, -1.33);
    assert.equal(x.state.phase, "ebb");
    assert.notEqual(x.status("slack").cls, "in");
    assert.doesNotMatch(x.status("slack").text, /in the slack fishing window/i);
  }
});

test("a zero without a known turn, tide extremes and missing predictions cannot invent slack", () => {
  for (const events of [[], [{ type: "high", time_utc: iso(0), height_ft_mllw: 0 }],
    [{ type: "low", time_utc: iso(0), height_ft_mllw: 0 }]]) {
    const x = fixture(0, 0, events);
    assert.equal(x.state.phase, "unknown");
    assert.equal(x.state.activeFishing, null);
    assert.match(x.status("either").text, /unknown/i);
    assert.doesNotMatch(x.status("either").text, /slack/i);
  }
});

test("a present prediction can support the fishing interval without any Table 4 estimate", () => {
  const event = { type: "slack", time_utc: iso(0) };
  const x = fixture(20, 0.08, [event]);
  assert.equal(x.state.phase, "flood");
  assert.equal(x.state.activeFishing, event);
  assert.equal(x.state.activeSlack, null);
  assert.equal(x.state.upcoming.length, 0);
});
