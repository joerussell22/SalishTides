// Source coordinates from data/{places,current_stations,tide_stations}.csv
// and site/data/waters.json. All affinity decisions below are test fixtures.
import assert from "node:assert/strict";
import fs from "node:fs";
import test from "node:test";
import vm from "node:vm";

const sandbox = { window: {} };
vm.runInNewContext(fs.readFileSync(new URL("../site/station-affinity.js", import.meta.url), "utf8"), sandbox);
const {resolve} = sandbox.window.SalishStationAffinity;
const now = Date.parse("2026-12-25T17:40:00Z");
const time = new Date(now).toISOString();
const park = { lat: 47.738286, lon: -122.649351, marine_area: "10" };
const point = (lat, lon) => ({lat, lon, status: "ok", events: [{time_utc: time}]});
const review = (basin_id, kind) => ({basin_id, verified: true, kind});
function setup() {
  const predictions = {
    currents: {
      PUG1603: point(47.854740, -122.629417), // Hood Canal Bridge
      PUG1509: point(47.744469, -122.468018), // Jefferson Head
      PUG1515: point(47.662071, -122.441681)  // West Point
    },
    tides: {9447130: point(47.60264, -122.3393)}
  };
  const live = {generated_utc: time, stale_after_h: 1, stations: {
    W: {...point(47.74, -122.65), wind_kt: 0, observed_utc: time}
  }};
  const registry = {
    units: {
      "ma:10": review("central", "marine"),
      "ma:12": review("canal", "marine"),
      "water:lake-washington": review("lake1", "freshwater"),
      "water:lake-sammamish": review("lake2", "freshwater")
    },
    stations: {
      current: { PUG1603: review("canal"), PUG1509: review("central"), PUG1515: review("central") },
      tide: {9447130: review("central")},
      wind: {W: review("central")}
    }
  };
  return {feeds: {predictions, live, now}, registry};
}
function empty(answer) {
  assert.equal(answer.current, null);
  assert.equal(answer.tide, null);
  assert.equal(answer.wind, null);
  assert.equal(answer.pair, false);
}

test("American Legion Park MA10 excludes the closer MA12 bridge before ranking", () => {
  const {feeds, registry} = setup();
  const answer = resolve(park, feeds, registry);
  assert.equal(answer.current.id, "PUG1509");
  assert.ok(Math.abs(answer.current.km - 13.58) < 0.05);
  assert.equal(answer.wind.id, "W");
  assert.equal(answer.tide, null); // no chaining the tide via Jefferson Head
  const other = resolve({...park, marine_area: "12"}, feeds, registry);
  assert.equal(other.current.id, "PUG1603");
  assert.ok(other.current.km < answer.current.km);
  assert.equal(other.wind, null);
});

test("both lakes reject Sound current and tide even inside the 25 km radius", () => {
  const {feeds, registry} = setup();
  for (const lake of [
    {type:"lake", id:"lake-washington", lat:47.61146, lon:-122.27167},
    {type:"lake", id:"lake-sammamish", lat:47.59474, lon:-122.09766}
  ]) {
    empty(resolve({...lake, marine_area:"10"}, feeds, registry));
    empty(resolve({...lake, unit_id:"ma:10"}, feeds, registry));
    assert.equal(resolve({...lake, type:undefined, marine_area:"10"}, feeds, registry).tide.id,"9447130");
  }
});

test("verified local freshwater wind is independent of marine services", () => {
  const {feeds, registry} = setup();
  const lake = {lat:47.61146, lon:-122.27167, water_id:"lake-washington"};
  registry.stations.wind.W = review("lake1");
  feeds.live.stations.W = {...feeds.live.stations.W, ...lake};
  registry.stations.current.PUG1515 = review("lake1");
  const r = resolve(lake, feeds, registry);
  assert.equal(r.wind.id, "W");
  assert.equal(r.current, null);
  assert.equal(r.tide, null);
});

test("no provisional, conflicted, ambiguous or missing identity fallback", () => {
  const {feeds, registry} = setup();
  for (const props of [
    {lat:null}, {lon:181}, {lat:"47.7"}, {lon:NaN}, {ambiguous:true},
    {marine_area:undefined}, {marine_area:"11"}, {unit_id:"ma:12"}, {verified:false},
    {kind:"lake"}, {kind:"water", id:"missing"}, {segment_id:""},
    {basin_id:"canal"}, {segment_id:"ma:10/not-reviewed"}
  ]) empty(resolve({...park, ...props}, feeds, registry));
  empty(resolve(park, feeds, {}));
  const unit = registry.units["ma:10"];
  unit.verified = false;
  empty(resolve(park, feeds, registry));
  unit.verified = true;
  unit.basin_id = "unknown";
  registry.stations.wind.W.basin_id = "unknown";
  empty(resolve(park, feeds, registry));
});

test("a reviewed reach overrides the parent and can deny even a same-basin station", () => {
  const {feeds, registry} = setup();
  const river = {...park, type:"river", id:"example", segment_id:"water:example#low"};
  registry.units["water:example"] = review("river", "freshwater");
  empty(resolve(river, feeds, registry));
  const reach = registry.units[river.segment_id] = {...review("central", "tidal"), current:[]};
  assert.equal(resolve(river, feeds, registry).current, null);
  reach.current = null;
  assert.equal(resolve(river, feeds, registry).current, null);
  reach.current = ["PUG1603", "PUG1509"];
  assert.equal(resolve(river, feeds, registry).current.id, "PUG1509");
  empty(resolve({...river, id:"other"}, feeds, registry));
});

test("a service cap may shrink but cannot extend the inclusive 25 km ceiling", () => {
  const {feeds, registry} = setup();
  const deg = 180 / Math.PI / 6371;
  const origin = {lat:0, lon:0, marine_area:"10"};
  feeds.predictions.currents = {PUG1509: point(25 * deg, 0)};
  assert.equal(resolve(origin, feeds, registry).current.id, "PUG1509");
  assert.equal(resolve(origin, feeds, registry, {current:5*1.852}).current, null);
  feeds.predictions.currents.PUG1509.lat += 0.01 * deg;
  assert.equal(resolve(origin, feeds, registry, {current:250}).current, null);
});

test("select services independently and refuse a chart pair over 25 km apart", () => {
  const {feeds, registry} = setup();
  feeds.predictions.currents = {PUG1509:point(park.lat + 0.16, park.lon)};
  feeds.predictions.tides = {9447130:point(park.lat - 0.16, park.lon)};
  const selection = resolve(park, feeds, registry);
  assert.ok(selection.current && selection.tide && selection.wind);
  assert.equal(selection.pair, false);
  feeds.predictions.tides[9447130].lat = park.lat;
  assert.equal(resolve(park, feeds, registry).pair, true);
});

test("bad feed values, stale data, station identity conflicts and cached predictions fail closed", () => {
  const {feeds, registry} = setup();
  const st = feeds.predictions.currents.PUG1509;
  feeds.predictions.currents = {PUG1509:st};
  for (const patch of [{status:"unavailable"}, {events:[]}, {lat:undefined}, {station_id:"PUG1603"}, {basin_id:"canal"}]) {
    feeds.predictions.currents.PUG1509 = {...st, ...patch};
    assert.equal(resolve(park, feeds, registry).current, null);
  }
  feeds.predictions.currents.PUG1509 = st;
  registry.stations.current.PUG1509.verified = false;
  assert.equal(resolve(park, feeds, registry).current, null);
  registry.stations.current.PUG1509.verified = true;
  feeds.predictions.__fromCache = true;
  assert.equal(resolve(park, feeds, registry).current, null);
  const obs = feeds.live.stations.W;
  for (const patch of [{wind_kt:null}, {wind_kt:-1}, {observed_utc:""}, {observed_utc:new Date(now+1000).toISOString()}]) {
    feeds.live.stations.W = {...obs, ...patch};
    assert.equal(resolve(park, feeds, registry).wind, null);
  }
  feeds.live.stations.W = obs;
  empty(resolve(park, {...feeds, now:now+3600001}, registry));
});
