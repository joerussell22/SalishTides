// node --test scripts/test_map_intent.mjs
import test from "node:test";
import assert from "node:assert/strict";
import {createRequire} from "node:module";
import fs from "node:fs";
import vm from "node:vm";
const M = createRequire(import.meta.url)("../site/map-intent.js");
const lake = {kind:"water", id:"lake-wenatchee"};
const hole = {kind:"hole", id:"jefferson-head"};
const place = {kind:"place", id:"pier:Edmonds Fishing Pier"};
const rows = [lake, hole, place, {kind:"station",id:"PUG1518"}];
const path = "/SalishTides/map", search = "?spot=hole:jefferson-head&activity=boat";
const camera = {path:path+search,lon:-122.39,lat:47.78,zoom:11,bearing:0,pitch:0};

test("browser API initialization is passive and works without DOM, location or storage", () => {
  const self = {};
  vm.runInNewContext(fs.readFileSync(new URL("../site/map-intent.js",import.meta.url),"utf8"),{self,URLSearchParams});
  assert.equal(self.SalishMapIntent.create().read().plan.activity,"all");
});
test("planner carries allowlisted choices, with pier as a distinct shore mode", () => {
  const g=M.create(), t=g.begin("?mode=pier&area=point-defiance&month=mar&skill=first-day&target=steelhead&view=season");
  assert.deepEqual(t.plan,{mode:"pier",activity:"shore",view:"seasons",area:"point-defiance",month:"mar",skill:"first-day",target:"steelhead"});
  assert.equal(t.source,"area");
  assert.deepEqual(M.parse(g.query()).plan,t.plan);
  assert.equal(M.parse("?activity=lake&mode=boat").plan.mode,undefined);
  assert.equal(M.parse("?activity=clam-beach").plan.activity,"clam");
  assert.equal(M.parse("?area=ma-8-2").plan.area,"ma-8-2");
  assert.equal(M.parse("?area=ma-8-3").plan.area,undefined);
  assert.equal(M.parse("?view=species",{storedActivity:"crabbing"}).plan.activity,"crab");
});
test("unrecognized data, arbitrary modes, coordinates and duplicate keys cannot enter a share URL", () => {
  for(const bad of ["wp:home","waypoint","private:secret","pin:home","-122.7,48.81","47.1/-122.3","water:WP_hidden","unknown$","a".repeat(121)]){
    const g=M.create(),t=g.begin("?spot="+encodeURIComponent(bad)+"&skill=custom&month=sep&month=oct&view=next&area=home&lat=47&lon=-122&activity=constructor#wp=secret");
    assert.equal(t.request,null,bad);
    assert.equal(g.query(),"?activity=all&view=live");
  }
  for (const q of ["?spot=a&spot=b","?spot=a&kind=station&kind=water","?spot=a&kind=wp","?spot=a&kind=__proto__"]) assert.equal(M.parse(q).request,null);
});
test("no spot serialization until an exact public record resolves, and private metadata stays local", () => {
  const g=M.create(), t=g.begin("?spot=lake-wenatchee&kind=water&area=alki&private=1");
  assert.equal(t.source,"spot");
  assert.doesNotMatch(g.query(),/spot|private/);
  assert.equal(g.resolve(t,[{...lake,private:true},{...lake,public:false}]),null);
  assert.deepEqual(g.resolve(t,[{...lake,lat:47.79,lon:-122.43,note:"secret"}]),lake);
  assert.equal(g.resolve(t,rows),null);
  assert.doesNotMatch(g.query(),/47|122|note|secret/);
  assert.deepEqual(M.parse(g.query()).request,lake);
});
test("typed spot selection disambiguates across kinds, never between duplicate records of the same kind", () => {
  const g=M.create(), other={kind:"hole",id:lake.id};
  assert.equal(g.resolve(g.begin("?spot="+lake.id),[lake,other]),null);
  assert.deepEqual(g.resolve(g.begin("?spot=water:"+lake.id),[other,lake]),lake);
  assert.equal(g.resolve(g.select(place),[place,place]),null);
  assert.deepEqual(g.resolve(g.begin("?spot="+encodeURIComponent(place.id)),rows),place);
  assert.equal(g.resolve(g.begin("?spot=LAKE-WENATCHEE"),rows),null);
});
test("explicit spot wins on a new visit. Only deliberate Back to the same entry restores the card and camera", () => {
  const g=M.create(), historyState={stMapCamera:camera,stMapCard:lake};
  assert.deepEqual(g.resolve(g.begin(search,{path,historyState}),rows),hole);
  const back=g.begin(search,{path,back:true,historyState});
  assert.equal(back.source,"back");
  assert.equal(back.camera.zoom,11);
  assert.deepEqual(g.resolve(back,rows),lake);
  assert.doesNotMatch(g.query(),/lat|lon|bearing|47.78|122.39/);
  for(const patch of [{path:"/map"},{zoom:22},{bearing:181},{lat:NaN},{pitch:-1}]){
    const t=g.begin(search,{path,back:true,historyState:{...historyState,stMapCamera:{...camera,...patch}}});
    assert.equal(t.camera,null);
    assert.deepEqual(g.resolve(t,rows),hole);
  }
});
test("session-only st_return_selection alias requires a matching visit and never supersedes stMapCard", () => {
  const g=M.create(), options={path,back:true,historyState:{stMapCamera:camera},legacy:JSON.stringify({...lake,path:camera.path})};
  assert.deepEqual(g.resolve(g.begin(search,options),rows),lake);
  assert.deepEqual(g.resolve(g.begin(search,{...options,historyState:{stMapCamera:camera,stMapCard:place}}),rows),place);
  assert.deepEqual(g.resolve(g.begin(search,{...options,back:false}),rows),hole);
  for(const legacy of ["{",lake,{...lake,path:"/else"},{kind:"private",id:lake.id,path:camera.path}]){
    assert.equal(g.begin(search,{...options,legacy}).request,null);
  }
  assert.equal(g.begin("?st_return_selection="+encodeURIComponent(options.legacy)).request,null);
});
test("slow lookups and delayed presets yield to later choices, including a return to the same value", async () => {
  const g=M.create(), first=g.begin(search), opened=[];
  const stale=Promise.resolve(rows).then(r=>{if(g.current(first)) opened.push(g.resolve(first,r));});
  const river=g.activity("rivers"),again=g.activity("boat");
  assert.equal(g.current(first),false);
  assert.equal(g.current(river),false);
  assert.equal(g.current(again),true);
  assert.equal(g.resolve(first,rows),null);
  const one=g.select(hole),two=g.select(lake);
  assert.equal(g.resolve(one,rows),null);
  assert.deepEqual(g.resolve(two,rows),lake);
  await stale;
  assert.deepEqual(opened,[]);
  assert.equal(g.current(M.create().begin(search)),false);
});
test("late species data cannot re-enable contours after a new target, depth-off, inland activity or Clear", () => {
  const g=M.create(), range=[60,90],first=g.target("coho"),next=g.target("chinook");
  assert.equal(g.highlight(first,"coho",range),null);
  assert.equal(g.highlight(next,"coho",range),null);
  assert.deepEqual(g.highlight(next,"chinook",range),range);
  for (const bad of [[20,10],[1,1],[-1,22],[0,NaN],[0,Infinity],["1",10],[0,2,4]]) assert.equal(g.highlight(next,"chinook",bad),null);
  g.contours(false);
  assert.equal(g.highlight(next,"chinook",range),null);
  assert.equal(g.target("coho"),null);
  g.contours(true);
  const third=g.target("coho");
  for(const action of ["rivers","clam"]){
    assert.equal(g.activity(action).depth,false);
    assert.equal(g.contours(true).depth,false);
    assert.equal(g.target("coho"),null);
  }
  assert.equal(g.highlight(third,"coho",range),null);
  g.activity("shore");
  const fourth=g.target("coho");
  const reset=g.clear();
  assert.equal(g.highlight(fourth,"coho",range),null);
  assert.equal(reset.species,null);
  assert.equal(reset.depth,true);
  assert.deepEqual(reset.plan,{activity:"all",view:"live"});
});
test("clear also retires unfinished selection and any shareable spot", () => {
  const g=M.create(), t=g.begin(search);
  g.clear();
  assert.equal(g.resolve(t,rows),null);
  g.resolve(g.select(lake),rows);
  assert.match(g.query(),/spot=/);
  g.clear();
  assert.doesNotMatch(g.query(),/spot|kind/);
});
