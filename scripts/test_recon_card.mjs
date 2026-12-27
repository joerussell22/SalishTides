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
  return { render: () => window.SalishRecon.render(spec), station, event, spec, prediction };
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
    x => x.station.distance_nm = null,
    x => x.station.note = "Remote",
    x => x.station.id = "unmapped",
    x => x.prediction.__fromCache = true,
    x => x.prediction.currents.local.events = [],
    x => x.event.type = "low",
    x => x.event.time_utc = "2026-12-27T17:59:00Z"
  ]) {
    const x = sample();
    change(x);
    assert.match(x.render(), /Slack current unknown here/);
    assert.doesNotMatch(x.render(), /Next slack current/);
  }
});
test("No marine prediction on an inland lake", () => {
  const x = sample();
  x.spec.kind = "lake";
  assert.doesNotMatch(x.render(), /slack current|Example Station/i);
});
