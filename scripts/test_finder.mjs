import test from "node:test";
import assert from "node:assert/strict";
import vm from "node:vm";
import {readFileSync} from "node:fs";
const read = file => readFileSync(new URL("../site/"+file,import.meta.url),"utf8");
const window = {};
for (const file of ["towns.js","drive-screen.js","travel_barriers.js","emergency.js","finder-rules.js"]) vm.runInNewContext(read(file),{window,URL});
const api = window.SalishFinderRules, stamp = "2026-12-28T17:00:00Z", now = Date.parse(stamp);
const row = {id:"fixture",unit:"ma:10",species:"coho",start:"2026-12-01",end:"2027-01-01",
  status:"open",place_type:"any"};
const dest = {name:"Fixture",spot:"place:pier:Fixture",unit:"ma:10",kind:"pier"};
const feed = {status:"ok",coverage:"advisory_only",fetched_ok_at:stamp,
  feed_url:"https://wdfw.wa.gov/fishing/regulations/emergency-rules/rss",
  notices:[{title:"Fixture",hash:"1",guid:"A",link:"https://wdfw.wa.gov/fishing",
    effective_start:"2026-12-28",effective_end:"2026-12-31",scope:{unit_ids:["ma:9"]}}],snapshot_hash:"sha256:"+"7".repeat(64)};
const evidence = domain => ({source_url:"https://"+domain+"/evidence",checked_at:stamp,decision:"clear"});
const trip = {spot:dest.spot,unit:dest.unit,date:"2026-12-28",species:"coho",reviewer:"test",rule_id:row.id,
  snapshot_hash:feed.snapshot_hash,conditions:"Fixture only",valid_from:stamp,valid_until:"2026-12-28T19:00:00Z",
  statewide:evidence("wdfw.wa.gov"),reach:evidence("app.leg.wa.gov"),emergency:evidence("wdfw.wa.gov"),health:evidence("doh.wa.gov")};
function run(checks, notices=feed, rows=[row], date=trip.date, mode="all") {
  return api.screen({},[date],mode,30,[dest],{rules:rows,checks},notices,now,()=>({minutes:25}));
}
test("Pacific dates include Sunday, never a past Saturday, and reject overflow",()=>{
  assert.equal(api.day(Date.parse("2026-12-28T01:00:00Z")),"2026-12-27");
  assert.equal(api.dates("weekend","",Date.parse("2026-12-28T01:00:00Z")).join(),"2026-12-27");
  assert.equal(api.dates("weekend","",now).join(),"2027-01-02,2027-01-03");
  for (const date of ["2026-12-26","2027-02-30",""]) assert.equal(api.dates("pick",date,now).length,0);
});
test("positive fixture requires exactly one spot/day/species match and all four independent records",()=>{
  assert.equal(run([trip]).open.length,1);
  for (const key of ["statewide","reach","emergency","health"]) {
    for (const proof of [null,{...trip[key],decision:"restricted"},{...trip[key],source_url:"https://example.org/"},
      {...trip[key],checked_at:"2026-12-27T16:59:59Z"}]) assert.equal(run([{...trip,[key]:proof}]).open.length,0);
  }
  for(const bad of [[],[trip,trip],...[{spot:"other"},{unit:"ma:10/subreach"},{date:"2026-12-27"},
    {rule_id:"other"},{species:"chinook"},{reviewer:""},{snapshot_hash:""},{valid_until:stamp}].map(x=>[{...trip,...x}])])
    assert.equal(run(bad).open.length,0);
});
test("RSS absence, outages, future timestamps, age >=24 hours, a changed snapshot and conflicts fail closed",()=>{
  for (const bad of [null,{}, {...feed,notices:[]},{...feed,status:"unavailable"},{...feed,fetched_ok_at:"2026-12-28T17:00:01Z"},
    {...feed,fetched_ok_at:"2026-12-27T16:59:59Z"},{...feed,snapshot_hash:"sha256:"+"1".repeat(64)}])
    assert.equal(run([trip],bad).open.length,0);
  assert.equal(api.current({...feed,fetched_ok_at:"2026-12-27T17:00:00Z"},now),false);
  assert.ok(api.current({...feed,fetched_ok_at:"2026-12-27T17:00:01Z"},now));
  const conflict=run([trip],feed,[row,{...row,status:"closed"}]);
  assert.equal(conflict.excluded,1); assert.equal(conflict.open.length,0);assert.equal(conflict.verify.length,0);
  assert.equal(run([trip],feed,[row],"2026-12-29").scheduled.length,1);
  assert.equal(run([trip],feed,[row],"2026-12-29").open.length,0);
  assert.equal(run([trip],feed,[{...row,start_time:"13:00"}]).open.length,0);
  assert.equal(run([trip],feed,[row],trip.date,"crab").open.length,0);
  assert.equal(run([trip],feed,[row],trip.date,"clam").open.length,0);
  assert.equal(run([trip],feed,[{...row,weekdays:["tue"]}]).open.length,0);
});
test("both entry points load in order, GPS stays in memory and the feed request depends on the boot inventory",()=>{
  for (const page of ["index.html","map.html"]) {
    const html=read(page);
    assert.equal(html.split('id="legalFinder"').length,2);
    assert.match(html,/towns\.js[\s\S]*drive-screen\.js[\s\S]*travel_barriers\.js[\s\S]*finder-rules\.js[\s\S]*finder\.js/);
    assert.ok(html.indexOf("emergency.js") >= 0 && html.indexOf("emergency.js") < html.indexOf("finder-rules.js"));
  }
  const js=read("finder.js");
  assert.doesNotMatch(js,/localStorage|sessionStorage|fetch\(.*(lat|lon|gps|from\.value)/);
  assert.ok(js.includes('available("emergency_rules.json")'));
  assert.ok(js.includes('params.set("activity",mode.value)'));
  assert.ok(js.includes('params.set("skill",skill)'));
  assert.match(js,/URLSearchParams\(\{spot:dest.spot/);
});

test("a matching advisory, unresolved scope or missing matcher cannot be overridden by a saved review",()=>{
  for (const scope of [{unit_ids:["ma:10"]},{unmapped:true}]) {
    const result = run([trip],{...feed,notices:[{...feed.notices[0],scope}]});
    assert.equal(result.open.length,0);
    assert.equal(result.verify.length,1);
  }
  const original=window.SalishEmergency;
  try { delete window.SalishEmergency; assert.equal(run([trip]).open.length,0); }
  finally { window.SalishEmergency=original; }
});

test("screen passes each Pacific trip date into the drive-time filter",()=>{
  const dates=["2027-03-31","2027-04-01"];
  const calls=[];
  const result=api.screen({},dates,"all",90,[dest],{rules:[]},null,now,(_from,_to,opts)=>{
    calls.push(opts.date);
    return {minutes:window.SalishTravelBarriers.isWinterDate(opts.date)?105:75};
  });
  assert.deepEqual(calls,dates);
  assert.deepEqual(Array.from(result.verify, x=>x.date),["2027-04-01"]);
});

test("the same name can select different public origins without substituting a fishing spot",()=>{
  const towns = [{name:"Lake Stevens"}];
  const places = [{name:"Lake Stevens",kind:"water"},{name:"Joemma Beach State Park",kind:"beach"},
    {name:"Joemma Beach State Park",kind:"launch"}];
  const js=read("finder.js");
  const labels=vm.runInNewContext(js.slice(js.indexOf("function choices("),js.indexOf("function load()"))+
    "choices(places).map(x=>x.label)",{towns,places});
  assert.deepEqual(Array.from(labels),["Lake Stevens (town)","Lake Stevens (water)",
    "Joemma Beach State Park (beach)","Joemma Beach State Park (launch)"]);
});
