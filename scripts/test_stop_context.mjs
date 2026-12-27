import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";

const read = path => readFileSync(new URL("../site/" + path, import.meta.url), "utf8");
const data = name => JSON.parse(read("data/" + name));
const script = read("stop-context.js");
const ctx = { module: { exports: {} } };
vm.runInNewContext(script, ctx);
const { areaAt, nearby } = ctx.module.exports;
const areas = data("marine_areas.geojson"), waters = data("waters.json"), places = data("places.geojson");
const box = (x,y,w) => [[x,y],[x+w,y],[x+w,y+w],[x,y+w],[x,y]];
const feature = (area, ...rings) => ({ properties: {area, name:"Unit " + area}, geometry:{type:"Polygon",coordinates:rings} });
const set = (...features) => ({status:"ok",features});

test("shared lines, near edges, overlapping units and uncertainty never resolve by array order", () => {
  const a = feature("a",box(-124,47,1)), b = feature("b",box(-123,47,1));
  for (const fc of [set(a,b),set(b,a)]) {
    assert.equal(areaAt([-123,47.45],fc),"boundary");
    assert.equal(areaAt([-123.0005,47.45],fc),"boundary");
    assert.equal(areaAt([-123.002,47.45],fc,150),"boundary");
    assert.equal(areaAt([-123.002,47.45],fc).area,"a");
    assert.equal(areaAt([-122.998,47.45],fc).area,"b");
  }
  assert.equal(areaAt([-123.5,47.5],set(a,a)),"boundary");
});

test("holes, separate islands and data failures have distinct outcomes", () => {
  const a = feature("a",box(-124,47,1),box(-123.8,47.2,0.2));
  a.geometry = {type:"MultiPolygon", coordinates:[a.geometry.coordinates,[box(-122,47,0.5)]]};
  assert.equal(areaAt([-123.7,47.3],set(a)),"unmatched");
  assert.equal(areaAt([-123.8,47.3],set(a)),"boundary");
  assert.equal(areaAt([-121.8,47.3],set(a)).area,"a");
  for (const bad of [null,set(),{...set(a),status:"unavailable"},set(a,feature("b",[])),set({geometry:null})])
    assert.equal(areaAt([-121.8,47.3],bad),"unavailable");
  assert.equal(areaAt([null,47],set(a)),"unavailable");
});

test("real ocean, inlet and child locations resolve on their own coordinates", () => {
  assert.equal(areaAt([-126.5,47],areas).area,"2");
  assert.equal(areaAt([-122.637419,48.143078],areas).area,"9");
  const spots = data("hotspots.json").spots.flatMap(s => [s, ...(s.sub_holes || [])]);
  const child = spots.find(s => s.name === "Bait Box Hole");
  assert.equal(areaAt([child.lon,child.lat],areas).area,"8-2");
  for (const s of spots) {
    const result = areaAt([s.lon,s.lat],areas);
    assert.notEqual(result,"unavailable",s.name);
    if (typeof result === "object" && s.marine_area) assert.equal(result.area,s.marine_area,s.name);
  }
});

test("Kent remains a park reference, mouth-only river records never become bank stops", () => {
  const pin = Object.freeze([-122.2642856,47.4222351]);
  assert.equal(areaAt(pin,areas),"unmatched");
  const k = nearby(pin,places,waters);
  assert.equal(k.name,"Three Friends Fishing Hole");
  assert.equal(k.kind,"park center");
  assert.match(k.url,/kentwa\.gov/);
  const river = waters.waters.find(w=>w.id==="green-river");
  assert.equal(nearby([river.lon,river.lat],null,{waters:[river]}),undefined);
  const lake = waters.waters.find(w=>w.id==="lake-washington");
  assert.equal(nearby([lake.lon,lake.lat],null,waters).kind,"lake reference");
  assert.equal(nearby([-126.5,47],places,waters),undefined);
});

test("source requests use only shared static exports and stale responses cannot change a replacement card", async () => {
  const handlers = {}, calls = [], pending = [];
  const window = {navigator:{onLine:true}, addEventListener(k,f){handlers[k]=f;},
    fetchOnce(url){calls.push(url);return new Promise(resolve => pending.push(resolve));}};
  const make = () => ({children:[], appendChild(x){this.children.push(x);}, append(x){this.children.push(x);}, setAttribute(){},
    replaceChildren(...nodes){this.children=nodes;}, remove(){}});
  let host, coords = {after(node){host=node;}};
  const el = {contains(node){return node===host;},querySelector(s){
    return s===".wp-top"?{}:s===".body .wp-coord"?coords:s===".wp-context"?host:null;
  }};
  vm.runInNewContext(script,{window,document:{createElement:make},setTimeout,clearTimeout});
  const show = (lon,lat) => handlers["salish:card"]({detail:{lon,lat,el}});
  const flush = () => new Promise(resolve=>setImmediate(resolve));
  show(-122.637419,48.143078); await flush();
  show(-126.5,47); await flush();
  const urls=["marine_areas.geojson","places.geojson","waters.json"].map(f=>"./data/"+f);
  assert.deepEqual(calls,[...urls,...urls]);
  const reply = i => pending.slice(i,i+3).forEach((resolve,j)=>resolve([areas,places,waters][j]));
  reply(3); await flush(); reply(0); await flush();
  assert.match(host.children[0].textContent,/Marine Area 2 ·/);
  window.navigator.onLine = false;
  window.fetchOnce = () => Promise.reject(Error("offline"));
  show(-122.4,47.5); await flush();
  assert.match(host.children[0].textContent,/Area lookup unavailable/);
  assert.doesNotMatch(host.children[0].textContent,/copy|cached|Marine Area/i);
  const loader = read("loader.js");
  assert.ok(loader.includes('"./stop-context.js"') && loader.indexOf('"./stop-context.js"') < loader.indexOf('"./discover.js"'));
});

function reconnectFixture() {
  const window = Object.assign(new EventTarget(), {navigator:{onLine:false}});
  const calls = [], pending = [];
  const fetch = url => new Promise((resolve,reject) => {
    calls.push(url);
    pending.push({fail:()=>reject(Error("offline")), ok:(data,cached=false)=>resolve({
      ok:true, headers:{get:()=>cached?"1":"0"}, json:async()=>data
    })});
  });
  const make = () => ({children:[], textContent:"", setAttribute(){}, appendChild(x){this.children.push(x);},
    append(s){this.textContent+=s;}, replaceChildren(...nodes){this.children=nodes;}, remove(){}});
  const document = {createElement:make,addEventListener(){}};
  vm.runInNewContext(read("fetch.js")+"\n"+script,{window,document,fetch,Event,setTimeout,clearTimeout});
  const open = () => {
    const el = {contains(node){return node===this.host;},querySelector(s){
      return s===".wp-top"?{}:s===".body .wp-coord"?{after:node=>{this.host=node;}}:null;
    }};
    window.dispatchEvent(Object.assign(new Event("salish:card"), {detail:{el,lon:-123.5,lat:47.5}}));
    return el;
  };
  const online = () => {window.navigator.onLine=true; window.dispatchEvent(new Event("online"));};
  return {open,online,calls,pending};
}
const flushNetwork = () => new Promise(resolve=>setImmediate(resolve));
const unit = () => set(feature("A",box(-124,47,1)));

test("browser online restores an open pin without reopening it or repeating successful exports", async () => {
  const {open,online,calls,pending} = reconnectFixture();
  const {host} = open(); await flushNetwork();
  pending.forEach(p=>p.fail()); await flushNetwork();
  assert.match(host.children[0].textContent,/unavailable.*Offline/);
  online(); online(); await flushNetwork();
  const urls = ["marine_areas.geojson","places.geojson","waters.json"].map(f=>"./data/"+f);
  assert.deepEqual(calls,[...urls,...urls]);
  pending[3].ok(unit()); pending[4].ok({features:[]}); pending[5].ok({waters:[]}); await flushNetwork();
  assert.equal(host.children[0].textContent,"Marine Area A · Unit A");
  online(); await flushNetwork();
  assert.equal(calls.length,6);
});

test("reconnect during a pending request retries only its failure and retains cache attribution", async () => {
  const {open,online,calls,pending} = reconnectFixture();
  const {host} = open(); await flushNetwork();
  pending[1].ok({features:[]},true); pending[2].ok({waters:[]});
  online(); await flushNetwork();
  pending[0].fail(); await flushNetwork();
  assert.deepEqual(calls.slice(3),["./data/marine_areas.geojson"]);
  pending[3].ok(unit()); await flushNetwork();
  assert.match(host.children[0].textContent,/Unit A.*Cached map/);
  assert.doesNotMatch(host.children[0].textContent,/Offline/);
});

test("reconnecting with fully cached exports clears Offline without a new request", async () => {
  const {open,online,calls,pending} = reconnectFixture();
  const {host} = open(); await flushNetwork();
  pending[0].ok(unit(),true); pending[1].ok({features:[]},true); pending[2].ok({waters:[]},true);
  await flushNetwork();
  assert.match(host.children[0].textContent,/Unit A.*Offline/);
  online(); await flushNetwork();
  assert.equal(calls.length,3);
  assert.match(host.children[0].textContent,/Unit A.*Cached map/);
  assert.doesNotMatch(host.children[0].textContent,/Offline/);
});

test("hidden, detached and superseded pins ignore late retries", async () => {
  for (const action of ["hide","detach","replace"]) {
    const {open,online,calls,pending} = reconnectFixture();
    const el = open(); await flushNetwork();
    pending.forEach(p=>p.fail()); await flushNetwork();
    online(); await flushNetwork();
    assert.equal(calls.length,6);
    const before = el.host.children;
    if (action==="hide") el.hidden=true;
    if (action==="detach") el.host.isConnected=false;
    if (action==="replace") open();
    pending.slice(3).forEach(p=>p.fail()); await flushNetwork();
    assert.equal(el.host.children,before,action);
    if (action!=="replace") {
      online(); await flushNetwork();
      assert.equal(calls.length,6,action);
    }
  }
});
