// Fast release constraints. Browser flows, third-party reviews and branch policy are independent checks.
import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";
import {fileURLToPath} from "node:url";
const root=fileURLToPath(new URL("../",import.meta.url));
const read=p=>fs.readFileSync(root+p,"utf8");
const data=p=>JSON.parse(read("site/data/"+p));
const boot=data("boot.json");
assert.ok(Buffer.byteLength(read("site/data/boot.json")) <= 15360);
assert.ok(Array.isArray(boot.available_feeds));
for (const name of boot.available_feeds) {
  assert.match(name,/^[a-z0-9_-]+\.(geo)?json$/i);
  assert.ok(fs.existsSync(root+"site/data/"+name), "Missing advertised feed "+name);
}
const map=read("site/map.html");
for (const script of ["map-intent.js","fetch.js","station-affinity.js"]) {
  assert.ok(map.includes('src="./'+script+'"') && map.indexOf('src="./'+script+'"') < map.indexOf('src="./app.js"'),script);
}
const api={window:{}};
vm.runInNewContext(read("site/station-affinity.js"),api);
const station=(lat,lon)=>({lat,lon,status:"ok",events:[{}]});
const lookup=api.window.SalishStationAffinity.build(data("marine_areas.geojson"),{
 currents:{PUG1603:station(47.854740,-122.629417),PUG1509:station(47.744469,-122.468018),
           PUG1515:station(47.662071,-122.441681)},
 tides:{"9447130":station(47.60264,-122.3393)}
});
const park=data("places.geojson").features.find(f=>f.properties.name==="American Legion Park"&&f.properties.marine_area==="10");
const [lon,lat]=park.geometry.coordinates;
const answer=lookup({lat,lon,marine_area:park.properties.marine_area});
assert.equal(answer.current.id,"PUG1509");
assert.ok(Math.abs(answer.current.km-13.58)<0.02);
const lake=data("waters.json").waters.find(w=>w.id==="lake-washington");
assert.ok(lake);
for (const p of [lake,{...lake,marine_area:"10"}, {lat:47.78,lon:-122.48,water_type:"river"},
                 {lat:47.78,lon:-122.48,water_type:"pond"}, {lat:47.78,lon:-122.48,water_type:"reservoir"}]) {
  const result=lookup(p);
  assert.equal(result.tide,null);
  assert.equal(result.current,null);
}
assert.equal(lookup({lat:47.78,lon:-122.48}).tide.id,"9447130");
assert.equal(lookup({lat:47.78,lon:-122.48,marine_area:"12"}).tide,null);
assert.equal(lookup({lat:47.78,lon:-122.48,marine_area:"unknown"}).current,null);
assert.equal(lookup({lat:48.5,lon:-122.48,marine_area:"10"}).current,null);

const channel=api.window.SalishStationAffinity.build(data("marine_areas.geojson"),{
  currents:{PUG1605:station(47.8993,-122.3601)}, tides:{"9447659":station(47.98,-122.223)}
});
const entrance=channel({lat:47.8993,lon:-122.3601});
assert.equal(entrance.current?.id,"PUG1605");
assert.equal(entrance.tide,null,"Possession Sound must not take Everett across the area boundary");
assert.equal(channel({lat:48.03069,lon:-120.34547}).current,null,"no lake fallback across the Cascades");
assert.match(read("site/map-modes.css"),/max-width:2160px;overflow-x:clip/);

console.log("Boot inventory, core loading order and WDFW station isolation passed.");
