import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";

function sample() {
  const now = Date.parse("2026-12-27T18:00:00Z");
  const station = { id: "local", distance_nm: 1.4, name: "Example Station" };
  const event = { type: "slack", time_utc: "2026-12-27T21:18:00Z" };
  const prediction = { currents: { local: { status: "ok", events: [event] } } };
  const window = {
    SalishPredictions: prediction, SalishTime: { now: () => now },
    SalishCurrentState: () => ({ phase: "ebb", nextSlack: event })
  };
  const document = { createElement: () => ({}), head: { appendChild() {} } };
  vm.runInNewContext(readFileSync(new URL("../site/recon.js", import.meta.url), "utf8"), { window, document });
  const spec = { kind: "hole", name: "Example", currentStation: station, lat: 47, lon: -122,
    fish: { species: [{ label: "Chinook" }], rigs: ["downrigger-trolling"] } };
  return { render: () => window.SalishRecon.render(spec), station, event, spec, prediction, window };
}

test("Recon Card puts a named prediction, local fish and rig before the first fold", () => {
  const {render} = sample();
  const card = render();
  const first = card.split("<details")[0];
  assert.match(first, /Recon Card/);
  assert.match(first, /Next slack current.*1:18.*PT.*prediction/i);
  assert.match(first, /Example Station.*1.4 nm away/);
  assert.match(first, /Chinook/);
  assert.match(first, /data-rb-rig="downrigger-trolling"/);
  assert.doesNotMatch(card, /<select|type="date"/);
});
test("No local slack claim from remote, missing, cached or expired events", () => {
  for (const change of [
    x => x.station.distance_nm = 5.1,
    x => x.station.distance_nm = -1,
    x => x.station.distance_nm = null,
    x => x.station.note = "Remote",
    x => x.station.id = "unmapped",
    x => x.prediction.__fromCache = true,
    x => x.window.SalishPredictions = null,
    x => x.window.SalishPredictions = { tides: x.prediction.currents },
    x => x.prediction.currents.local.status = "unavailable",
    x => x.window.SalishCurrentState = () => ({ phase: "none", nextSlack: x.event }),
    x => x.window.SalishCurrentState = () => { throw new Error("Unavailable"); },
    x => x.prediction.currents.local.events = [],
    x => x.event.type = "low",
    x => x.event.time_utc = "2026-12-27T17:59:00Z"
  ]) {
    const x = sample();
    change(x);
    assert.match(x.render(), /Slack current unknown here/);
    assert.doesNotMatch(x.render(), /Next slack current|data-tap-station|Example Station/);
  }
});
test("Inland waters never inherit a station link, even with legacy row metadata", () => {
  for (const kind of ["lake", "river"]) {
    const x = sample();
    x.spec.kind = kind;
    x.spec.nowLines = [{ text: "River flow", stationId: "local", stationName: "Example Station" }];
    assert.doesNotMatch(x.render(), /slack current|Example Station|data-tap-station/i);
    assert.match(x.render(), /River flow/);
  }
});

test("A late station becomes tappable once, then disappears as soon as the prediction expires", () => {
  const x = sample();
  const win = x.window;
  win.SalishPredictions = null;
  assert.doesNotMatch(x.render(), /data-tap-station/);
  const line = { textContent: "" };
  let button = null, updates = 0;
  const host = {
    querySelector: () => button,
    set innerHTML(html) {
      assert.match(html, /data-tap-station="local".*Example Station/);
      button = { getAttribute: () => "local" };
      updates++;
    },
    set textContent(text) { assert.equal(text, ""); button = null; }
  };
  const root = { _rbCurrentStation: x.station, querySelector: s => s === "[data-rb-answer]" ? line : host };
  const refresh = () => win.SalishRecon.refreshCurrent({ querySelector: () => root });
  refresh();
  assert.match(line.textContent, /unknown/);
  assert.equal(button, null);
  win.SalishPredictions = x.prediction;
  refresh();
  refresh();
  assert.equal(updates, 1);
  assert.match(line.textContent, /1:18.*PT/);
  const now = win.SalishTime.now;
  win.SalishTime.now = () => Date.parse(x.event.time_utc);
  refresh();
  assert.equal(button, null);
  assert.match(line.textContent, /unknown/);
  win.SalishTime.now = now;
  refresh();
  assert.equal(updates, 2);
  x.prediction.__fromCache = true;
  refresh();
  assert.equal(button, null);
});

test("A short station label at exactly five miles retains the valid link", () => {
  const x = sample();
  x.station.spot = "WA";
  x.station.distance_nm = 5;
  assert.match(x.render(), /data-tap-station="local"[^>]*>WA<\/button> · 5\.0 nm away/);
});

test("Nearby fishing notes do not generate three repeated unknown rows", () => {
  const x = sample();
  x.spec.kind = "launch";
  x.spec.fish = { lines: [{ k: "Nearby water", v: "Park & pier" }], foldLabel: "Nearby fishing" };
  x.spec.nowLines = ["Tide · Seattle 7 ft"];
  const html = x.render();
  assert.equal(html.match(/Unknown here/g)?.length, 1);
  assert.match(html, /slack current, fish and suggested rig/);
  assert.match(html, /<summary[^>]*>.*Nearby fishing.*<\/summary>.*Park &amp; pier/);
  assert.match(html, /Tide · Seattle 7 ft/);
  assert.doesNotMatch(html, /data-tap-station|Next slack current/);
});
