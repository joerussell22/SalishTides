import assert from "node:assert/strict";
import test from "node:test";
import fs from "node:fs";
import vm from "node:vm";
const source = p => fs.readFileSync(new URL("../" + p, import.meta.url), "utf8");
const lake = JSON.parse(source("data/waters/ballinger-lake.json"));
const {waters} = JSON.parse(source("site/data/waters.json"));
const entry = waters.find(w => w.id === lake.id);
const facility = "https://www.cityofmlt.com/Facilities/Facility/Details/Ballinger-Park-Boat-and-Fishing-Access-1";

test("all three Ballinger queries select one freshwater record", () => {
  const window = {};
  vm.runInNewContext(source("site/search-match.js"), {window});
  for (const query of ["Ballinger","Lake Ballinger","Ballinger Lake"]) {
    const hits = waters.filter(w => window.SalishSearchMatch.score(query,w.name,w.type + " " + w.region));
    assert.deepEqual(hits.map(w => w.id), ["ballinger-lake"]);
  }
  for (const p of ["data/units/units.json","site/data/units.json"]) {
    const units = JSON.parse(source(p)).units.filter(u => u.id === "water:ballinger-lake");
    assert.equal(units.length,1);
    assert.equal(units[0].source_url, lake.coords_url);
    assert.equal(units[0].water_type,"lake");
  }
  assert.deepEqual(entry.accessPoint,lake.accessPoint);
  assert.equal(entry.accessPoint.source.url,facility);
  assert.ok(!("lat" in entry.accessPoint || "lon" in entry.accessPoint));
  assert.equal(entry.coords.url,lake.coords_url);
  assert.equal(entry.coords.point,"lake center");
  assert.equal(entry.runs.length,0);
});

test("the city fishing facility is address-only, including if the center is mistakenly copied into access data", () => {
  const window = {addEventListener() {}, SalishTap: {directionsUrl() { assert.fail("No route for the lake marker"); }}};
  const document = {createElement() {return {};},head:{appendChild() {}}};
  vm.runInNewContext(source("site/recon.js"),{window,document});
  for (const accessPoint of [entry.accessPoint, {...entry.accessPoint,lat:entry.lat,lon:entry.lon}]) {
    const html = window.SalishRecon.render({...entry,kind:"lake",id:"water:"+entry.id,accessPoint});
    assert.match(html,/Fishing pier on the northeast shore/);
    assert.match(html,/23600 Lakeview Drive, Mountlake Terrace/);
    assert.ok(html.includes('href="'+facility+'"'));
    assert.match(html,/Driving entrance coordinates unverified/);
    assert.match(html,/map marker shows the lake center/);
    assert.doesNotMatch(html,/23000 Lakeview|No public access point is verified|maps\/dir|Directions|data-rb-station|slack current/i);
  }
});
