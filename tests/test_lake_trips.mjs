import assert from "node:assert/strict";
import fs from "node:fs";
import test from "node:test";
import vm from "node:vm";

const read = p => fs.readFileSync(new URL("../" + p, import.meta.url), "utf8");
function setup() {
  const pins = [], events = [], shown = [], changes = {}, handlers = {};
  const map = {
    zoom:7, getZoom(){return this.zoom;},
    jumpTo(v){this.last = v; this.zoom = v.zoom; changes.moveend();},
    on(k,f){changes[k]=f;}, off(k){delete changes[k];}
  };
  class Marker {
    constructor({element}){this.button=element;}
    setLngLat(xy){this.xy=xy;return this;}
    addTo(){pins.push(this);return this;}
    remove(){this.removed=true;}
  }
  const document = {
    createElement:()=>({setAttribute(k,v){this[k]=v;},addEventListener(k,f){this[k]=f;}}),
    addEventListener(k,f){handlers[k]=f;},removeEventListener(k){delete handlers[k];}
  };
  const window = {maplibregl:{Marker},dispatchEvent:e=>events.push(e)};
  class CustomEvent { constructor(type,{detail}){this.type=type;this.detail=detail;} }
  vm.runInNewContext(read("site/lake-camping.js"),{window});
  vm.runInNewContext(read("site/lake-trips.js"),{window,document,CustomEvent});
  return {api:window.SalishLakeTrips,show:(html,p)=>shown.push({html,p}),pins,map,events,shown,changes,handlers};
}

test("Potholes public points match distinct agency records and never guess a private pin",()=>{
  const {api} = setup();
  const lake = JSON.parse(read("data/lake_recon/potholes-reservoir.json"));
  const parks = JSON.parse(read("data/shore/wa_state_parks.json")).features;
  const access = JSON.parse(read("data/shore/wdfw_water_access_points.json")).features;
  assert.equal(api.points().length,5);
  for(const p of api.points()) {
    assert.equal(p.is_marine,false);
    assert.ok(Object.isFrozen(p));
    if(p.id===lake.lake)assert.deepEqual([p.lat,p.lon],lake.facts.center);
    else if(p.id==="potholes-state-park"){
      const park = parks.find(f=>f.attributes.ParkName==="Potholes").attributes;
      assert.deepEqual([p.lat,p.lon],[park.Lat_Entrance,park.Long_Entrance]);
      assert.equal(p.role,"Park entrance");
      assert.equal(p.source_url,park.WebPage);
    }else{
      const id = Number(p.source_url.split("-").pop());
      const f = access.find(f=>f.attributes.ManagedPlaceOID===id);
      assert.deepEqual([p.lat,p.lon],[f.geometry.y,f.geometry.x]);
      assert.equal(p.name,f.attributes.WaterAccessSiteName);
    }
  }
  for(const id of ["mardon","restaurant","",null,"__proto__","<script>"]) {
    assert.equal(api.find(id),null);
    assert.equal(api.open(id),false);
  }
});
test("Lake, shore, boat and campsite choices preserve freshwater context and separate the entrance from ramp access",()=>{
  const {api,map,show,shown,events,handlers}=setup();
  assert.equal(api.open("potholes-reservoir"),false);
  assert.ok(api.mount(map,show));
  assert.ok(api.open("potholes-reservoir"));
  const lake=shown[0].html;
  for(const phrase of ["Try yellow perch","Where bait is legal","walleye","State Park","Medicare Beach","Glen Williams","USBR lake level","WA reservations","Private · MarDon Resort","Winter facilities","WDFW rules"])assert.ok(lake.includes(phrase),phrase);
  assert.match(lake,/https:\/\/washington\.goingtocamp\.com\//);
  assert.match(lake,/https:\/\/parks\.wa\.gov\/sites\/default\/files\/.*?\.pdf/);
  assert.doesNotMatch(lake,/maps\/dir|[?&]destination=|https?:\/\/[^"]*restaurant|\bonclick=/i);
  handlers.click({target:{closest:()=>({dataset:{ltPoint:"potholes-state-park"}})},preventDefault(){},stopPropagation(){}});
  assert.match(shown[1].html,/Park entrance.*6762 Highway 262 East.*does not identify.*ramp.*designated campsites.*winter supply/i);
  for(const p of api.points()) {
    assert.ok(api.open(p.id));
    assert.deepEqual(Array.from(map.last.center),[p.lon,p.lat]);
    assert.equal(events.at(-1).type,"salish:lake-trip");
    assert.equal(events.at(-1).detail,p);
    const {html}=shown.at(-1);
    assert.ok(html.includes('class="x"'));
    assert.ok(html.includes(p.source_url));
    for(const tag of html.match(/<a [^>]+>/g))assert.match(tag,/href="https:\/\/[^"]+" target="_blank" rel="noopener noreferrer"/);
  }
});
test("Accessible buttons respect zoom and do not duplicate on remount",()=>{
  const {api,map,show,shown,pins,changes}=setup();
  api.mount(map,show); api.mount(map,show);
  assert.equal(pins.length,5);
  assert.equal(pins.filter(m=>!m.button.hidden).length,1);
  map.zoom=5;changes.moveend();
  assert.ok(pins.every(m=>m.button.hidden));
  map.zoom=13;changes.moveend();
  for(const m of pins) {
    assert.equal(m.button.hidden,false);
    assert.equal(m.button.type,"button");
    assert.ok(m.button["aria-label"]);
    m.button.click({stopPropagation(){}});
    assert.equal(shown.at(-1).p.lon,m.xy[0]);
  }
  changes.remove();
  assert.ok(pins.every(m=>m.removed));
  assert.equal(api.open("glen-williams"),false);
});
