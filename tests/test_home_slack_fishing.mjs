import assert from "node:assert/strict";
import fs from "node:fs";
import test from "node:test";
import vm from "node:vm";

const read = file => fs.readFileSync(new URL("../site/" + file + ".js", import.meta.url), "utf8");
const minute = 60000, now = Date.parse("2026-12-29T20:00:00Z");
const at = minutes => new Date(now + minutes * minute).toISOString();
const event = offset => ({ type: "slack", time_utc: at(offset), win_start_utc: at(offset - 14), win_end_utc: at(offset + 14) });
function context(shared = true) {
  const sb = { document: {querySelector: () => null, getElementById: () => null, addEventListener() {}}, URLSearchParams, addEventListener() {} };
  sb.window = sb;
  for (const file of ["time", ...(shared ? ["slack"] : []), "home", "verdict"]) vm.runInNewContext(read(file), sb, {filename: file + ".js"});
  return sb;
}
const station = (speed, events = []) => ({
  status: "ok", spot: "Jefferson Head", lat: 47.7, lon: -122.4, events, slacks: events,
  flood_dir_deg: 220, ebb_dir_deg: 40, series: [[at(-30),speed], [at(30),speed]]
});
test("zero or a speed rounding to zero has no direction, regardless of tide height", () => {
  const P = context().SalishPulse;
  for (const speed of [0, -0, 0.03, -0.03]) {
    const v = P.current({ current: station(speed), tide: {status: "ok", series: [[at(-30),1], [at(0),0], [at(30),1]]} }, now);
    assert.equal(v.word, "Current near zero");
    assert.equal(v.deg, undefined);
    assert.equal(v.fishing, undefined);
    assert.doesNotMatch(P.peek(null, v).flat().join(" "), /ebb|flood|slack/i);
  }
  for (const speed of [null, NaN, Infinity, "0", undefined]) assert.equal(P.current({current:station(speed)},now), null);
  assert.equal(P.current({current:{status: "ok"}},now), null);
});
test("strong predicted current defeats a conflicting weak-current estimate without changing the planning interval", () => {
  const P = context().SalishPulse;
  for (const speed of [1.4, -1.4]) {
    const value = P.current({current:station(speed,[event(0)])},now);
    assert.equal(value.weak, undefined);
    assert.equal(value.fishing, "11:30 AM–12:30 PM");
    assert.equal(value.word, speed > 0 ? "Flooding" : "Ebbing");
  }
});
test("missing helper, invalid current events and tide-only rows never supply a fishing time", () => {
  for (const shared of [true, false]) {
    const {SalishPulse: P, SalishVerdict: V} = context(shared);
    for (const e of [{type:"high", time_utc:at(1)}, {type:"low", time_utc:at(2)}, {type:"slack", time_utc:"bad"}, null]) {
      assert.equal(P.current({current:station(0, [e])}, now).fishing, undefined);
      assert.equal(V.slackEvent({events:[e]}, now), null);
    }
    const ev = event(5);
    const result = V.build({slack:{ev},live:true, now}).text;
    assert.equal(result.includes("Slack fishing window"), shared);
    assert.equal(!!P.current({current:station(0,[ev])},now).fishing,shared);
    assert.match(result, /Estimated weak current/);
  }
});

// Exercise the actual pure helpers without starting the map, timers or any network requests.
function part(file, start, end) {
  const source = read(file);
  const i = source.indexOf(start), j = source.indexOf(end, i);
  assert.ok(i >= 0 && j > i, start);
  return source.slice(i, j);
}
function discovery(st) {
  const sb = context();
  Object.assign(sb, {HOUR:3600000, NOW:()=>now, pt:t=>sb.SalishTime.clock(typeof t === "number" ? t : Date.parse(t)), esc:String,
    SalishPredictions:{currents:{PUG1509:st}}});
  vm.runInNewContext(part("discover","  function currentSummary(", '  register({ name: "Current stations"') +
    part("discover", "  function bbFrame(", "  function previewDepth("), sb);
  return sb;
}
test("Discovery requires finite current and a known state for a direction, and only confirmed events for the mini-chart", () => {
  const st = station(0);
  st.series_kt = [[at(-60),1], [at(-30),0.5], [at(0),0], [at(30),-0.5], [at(60),-1]];
  const D = discovery(st);
  for (const phase of ["flood", "ebb", "unknown", "slack"]) {
    assert.match(D.currentSummary({phase, speed:0},st), /near zero/);
    assert.doesNotMatch(D.currentSummary({phase, speed:0},st), /flood|ebb|slack/i);
    assert.match(D.currentSummary({phase, speed:null},st), /unavailable/i);
  }
  assert.match(D.currentSummary(null,st), /unavailable/i);
  assert.match(D.currentSummary({phase:"unknown",speed:-1},st), /unavailable/i);
  assert.doesNotMatch(D.previewCurrent(), />SLACK</);
  st.events = [event(0)];
  assert.match(D.currentSummary({phase:"slack",speed:0.1},st), /Estimated weak current.*Slack fishing window 11:30 AM–12:30 PM/);
  const svg = D.previewCurrent();
  assert.match(svg, /role="img" aria-label="Jefferson Head predicted current.*Sunset/);
  assert.match(svg, /solar-bands[\s\S]*width="17\.6"[^>]*class="chalk-cyan"[\s\S]*>SLACK</);
});
test("Today picks daylight predictions per station and keeps a turn through the 30-minute boundary", () => {
  const sb = context(), st = station(1,[event(90),event(-30),event(-300)]);
  Object.assign(sb,{HOUR:3600000, DAY:86400000, T:sb.SalishTime, SalishPredictions:{currents:{PUG1509:st}}});
  vm.runInNewContext(part("today","  function esc(", "  // ---- moon") + part("today","  function stations(", "  function parseMarineUnits(") +
    part("today","  function slackText(", "  // reports.js"), sb);
  const sl = sb.slacks(now).PUG1509;
  assert.equal(sl.t, now - 30*minute);
  assert.match(sb.slackText(sl, true), /Jefferson Head.*Slack fishing window 11:00 AM–12:00 PM.*Estimated weak current 11:16 AM–11:44 AM/);
  assert.equal(sb.slacks(now+1).PUG1509.t, now+90*minute);
  st.events = [event(360), {type:"high", time_utc:at(15)}];
  assert.equal(sb.slacks(now).PUG1509, undefined);
});
