import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";
import { spawnSync } from "node:child_process";
const read = name => readFileSync(new URL("../site/" + name,import.meta.url),"utf8");
const app = read("app.js");
const a = app.indexOf("var VALID_CARD_KINDS");
const b = app.indexOf("function writeCardState", a);
assert.ok(a>=0 && b>a);
const clean = vm.runInNewContext(app.slice(a,b)+"\ncleanCardRef");
const places = JSON.parse(read("data/places.geojson")).features;
const ids = places.map(({properties:p}) => p.kind+":"+p.name);
test("every public launch, pier and beach history ID preserves exact name and type", () => {
  assert.ok(ids.length>=530);
  assert.equal(new Set(ids).size, ids.length);
  for (const id of ids) {
    const card = clean({kind:"place",id});
    assert.equal(card?.id,id,"cannot restore "+id);
    assert.equal(card.kind,"place");
  }
});
test("public facility punctuation is scoped and private coordinates and waypoints stay out", () => {
  for (const id of ["launch:<bad>", "beach:waypoint","launch:47.652,-122.765","pier:47.6541 / -123.987","pier:wp/1","pier:wp_1","launch:foo\nbar","launch:"+"a".repeat(114),"place:O'Brien", "beach:foo?bar", "pier:hello@example.org"]) {
    assert.equal(clean({kind:"place",id}),null,id);
  }
  for (const kind of ["hole","water","station","waypoint","__proto__","constructor","toString"]) {
    assert.equal(clean({kind,id:"launch:O'Brien (Beach)"}),null,kind);
  }
  assert.equal(clean({kind:"constructor",id:"station"}),null);
  assert.equal(clean({kind:"station",id:"PUG1509"}).id,"PUG1509");
});

function delayed(features = places) {
  let release;
  const details = new Promise(resolve => { release = resolve; });
  const opens = [], events = {}, state = {stMapCard: {kind:"place", id:ids[0]}};
  const window = {
    addEventListener(type, cb) { (events[type] ||= []).push(cb); },
    SalishOpenCard() {}, SalishRecon: {open: (s, point, opts) => opens.push({s,point,opts})},
    fetchOnce: url => url.endsWith("geojson") ? Promise.resolve({features}) : details
  };
  const document = {head:{appendChild(){}},createElement(){return {}},addEventListener(){},getElementById(){return null}};
  const context = vm.createContext({window, document, navigator:{onLine:true}, URL, camera:{}, opening:null,
    history:{state}, returnCamera:()=>true, card:{hidden:true}});
  const end = app.indexOf("var cardTrigger", a);
  assert.ok(end > b);
  vm.runInContext(app.slice(a,end), context);
  const emit = type => (events[type] || []).forEach(fn => fn({key:"Escape"}));
  // Register before the map loads without starting the renderer or any extra network calls.
  vm.runInContext(read("places.js").replace('else window.addEventListener("salish:ready", start);',''), context);
  emit("salish:engine");
  emit("salish:ready");
  return { opens, emit, P:window.SalishPlaces, complete:async () => {
    release({launches:{}, generated_utc:new Date().toISOString()});
    await new Promise(setImmediate);
  }};
}
test("exact inventory matches only, never a nearby or ambiguous place", async () => {
  for (const features of [places.slice(1), [...places, places[0]]]) {
    const v = delayed(features);
    await v.complete();
    assert.equal(v.opens.length,0);
  }
  const v = delayed();
  await v.complete();
  assert.equal(v.opens.length,1);
  assert.equal(v.opens[0].opts.ref.id,ids[0]);
  assert.equal(v.opens[0].opts.preserveCamera,true);
  assert.deepEqual(Array.from(v.opens[0].point),places[0].geometry.coordinates);
  for (const [i, id] of ids.entries()) {
    await v.P.openById(id);
    const {s,opts} = v.opens.at(-1);
    assert.equal(s.name,places[i].properties.name);
    assert.equal(opts.ref.id,id);
    assert.equal(opts.preserveCamera,false);
  }
});
test("late catalogue results yield to user input, navigation and newer selections", async () => {
  for (const event of ["pointerdown","wheel","keydown","pagehide","popstate","hashchange"]) {
    const v = delayed();
    v.emit(event);
    await v.complete();
    assert.equal(v.opens.length,0,event);
  }
  const v = delayed();
  v.P.openFeature(places[1]);
  await v.complete();
  assert.deepEqual(v.opens.map(x => x.opts.ref.id),[ids[1]]);
});
test("Field Book Back restores the selected pin and view, while Close keeps it dismissed", () => {
  const r = spawnSync(process.platform === "win32" ? "python" : "python3", ["-B", "scripts/public_card_return.py"],
    {cwd:new URL("../",import.meta.url), encoding:"utf8", timeout:120000});
  assert.equal(r.status,0,String(r.error || r.stderr || r.stdout));
});
