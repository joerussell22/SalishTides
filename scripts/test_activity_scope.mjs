// Offline fixtures for AO-037. The feature, run and clock remain within this test.
import {test} from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import vm from "node:vm";

const read = file => readFileSync(new URL("../site/" + file, import.meta.url), "utf8");
const tick = () => new Promise(resolve => setImmediate(resolve));
const at = Date.parse("2026-12-28T17:00:00Z");
const dose = JSON.parse(read("data/places.geojson")).features.find(f => f.properties.kind === "beach" && f.properties.name === "Dosewallips State Park");
function fixture() {
  const els = {}, events = {};
  function el() {
    const attrs = {};
    return {
      isConnected:true, innerHTML:"", textContent:"", style:{setProperty(){}}, dataset:{},
      classList:{add(){},remove(){},toggle(){},contains(){return false;}},
      addEventListener(k,f){this[k]=f;}, setAttribute(k,v){attrs[k]=v;}, getAttribute(k){return attrs[k];},
      querySelector:()=>null, querySelectorAll:()=>[], appendChild(){}, insertBefore(){}
    };
  }
  const byId=id=>els[id] ||= el();
  const doc={head:el(),body:el(),createElement:el,getElementById:id=>id==='card'?null:byId(id),addEventListener(){},querySelector:()=>null};
  const c = {document:doc, URL, Intl, Date, navigator:{onLine:true}, setInterval:()=>1,clearInterval(){},
    SalishTime:{now:()=>at,live:()=>true,onChange(){},pt:t=>{const d=new Date(t);return {y:d.getUTCFullYear(),m:d.getUTCMonth()+1,d:d.getUTCDate(),h:d.getUTCHours()};},fromPT: (y,m,d,h)=>Date.UTC(y,m-1,d,h)},
    addEventListener(k,f){events[k]=f;}, SalishOpenCard(html){c.html=html;}
  };
  c.window=c;
  vm.createContext(c);
  const load=name=>vm.runInContext(read(name+".js"),c,{filename:name+".js"});
  return {c,load,byId,events,el};
}

test("Dosewallips carries the exact park, species and year restrictions before the route in either renderer",()=>{
  assert.ok(dose);
  for (const recon of [false,true]) {
    const {c,load}=fixture();
    c.SalishTide={at(){throw Error("wrong basin");}};
    if(recon) load("recon");
    load("places");
    c.SalishPlaces.openFeature(dose);
    const top=c.html.split(">Directions")[0];
    assert.ok(top.length < c.html.length);
    assert.match(top,/shellfish-beaches\/270200/);
    assert.match(top,/clam or mussel harvest in 2027/);
    assert.match(top,/South of the marked boundary.*closed year-round/);
    assert.match(top,/parks\.wa\.gov.*dosewallips-state-park/);
    assert.match(top,/Winter hours.*day-use area and part of the campground/);
    assert.match(top,/WA DOH.*status unknown/);
    assert.match(top,/Minus tide unverified/);
    assert.doesNotMatch(c.html,/fish per angler|creel|slack current|suggested rig|data-tap-species/i);
  }
});

test("A different beach has no borrowed closure or unverified tide interval",()=>{
  const {c,load}=fixture();
  load("recon");load("places");
  const beach={...dose,properties:{...dose.properties,name:"Test Park",species:["Chinook"]}};
  const info={name:"A & B",st:{status:"ok",series_ft:[-1,-.3,.1,-.5].map((h,i)=>[new Date(at+i*1800000).toISOString(),h])}};
  c.SalishTide={at:()=>info};
  c.SalishPlaces.openFeature(beach);
  assert.doesNotMatch(c.html,/270200|harvest in 2027|Chinook|State Parks.*Winter hours/);
  assert.match(c.html,/NOAA samples below 0 ft MLLW.*9:00 AM.*9:30 AM PT/);
  assert.doesNotMatch(c.html,/10:30 AM/);
  info.stale=true;
  c.SalishPlaces.openFeature(beach);
  assert.doesNotMatch(c.html,/NOAA samples below/);
});

test("A shellfish zone file cannot establish beach safety, and late updates cannot hydrate another card",async()=>{
  const {c,load,el}=fixture();load("recon");
  let rows=0, resolve;
  c.SalishReports={ready:Promise.resolve(),rows(){rows++;return [{anglers:100,catch:{chinook:22},date:new Date().toISOString()}];}};
  const host=el(), root=el(), status=el();
  host.contains=n=>n===root;
  host.querySelector=()=>root;
  root.querySelector=q=>q==="[data-rb-biotoxin]"?status:null;
  const data={status:"ok",generated_utc:new Date(Date.now()-25*3600000).toISOString(),zones:[{biotoxin_closure:false}]};
  c.fetchOnce=async()=>data;
  const spec={kind:"beach",name:"Beach",lat:47,lon:-122};
  c.SalishRecon.wire(host,spec);
  await tick();
  assert.equal(rows,0);
  assert.match(status.textContent,/status unknown.*Check WA DOH today.*Regional data read/);
  root._rbWired=false;
  c.fetchOnce=()=>new Promise(done=>{resolve=done;});
  c.SalishRecon.wire(host,spec);
  status.textContent="Other place";
  host.setAttribute("data-rb-place-id","new");
  resolve(data);await tick();
  assert.equal(status.textContent,"Other place");
});

test("Legacy inland input cannot attach marine conditions, green opening status or an unsourced road route",()=>{
  const {c,load}=fixture();load("recon");
  for(const kind of ["river","lake","reservoir"]){
    const html=c.SalishRecon.render(Object.freeze({kind,lat:47,lon:-122,name:"Test water",
      marineArea:10,meta:"MA 10 · King County",answer:"In now: Chinook",answerTone:"active",
      nowLines:["Slack current","Tide 4 ft MLLW","USGS gauge"],recon:{plate:{mode:"band",band:[40,60]},facts:[{k:"Connects to",v:"Marine Area 10"}]},
      fish:{species:[{label:"Chinook",inSeason:true,waterSp:"chinook"}]},when:{banner:{title:"Access",text:"Check reach",closed:true}}
    }));
    assert.match(html,/King County/);
    assert.match(html,/USGS gauge/);
    assert.match(html,/WA DOH fish advisories/);
    assert.ok(html.indexOf("Check reach")<html.indexOf("data-rb-wp"));
    assert.doesNotMatch(html,/slack current|MLLW|Marine Area|MA 10|data-tap-species|rb-answer active|rb-pill now|In now|>Directions/i);
  }
});

test("Today responds to activity changes, blocks late creel data, and filters before choosing a run per species",async()=>{
  const {c,load,events,byId}=fixture();
  let mode="all", finish, hits=0;
  c.SalishModes={get:()=>({activity:mode})};
  const salt=[{id:"river",name:"Fresh run",species:"pink",strength:3,units:["water:local"]},{id:"salt",name:"Salt run",species:"pink",strength:3,units:["ma:10"]}];
  c.SalishRuns={runs:()=>salt,activeNow:()=>salt};
  c.SalishReports={ready:new Promise(r=>{finish=r;}),hot(){hits++;return {top:[{species:"coho",per_angler:.22,anglers:100,fish:22,area:"10"}]};}};
  const waters=[{id:"one",name:"Open reach example",runs:[{id:"a",species:"pink",name:"Fresh pattern",strength:3}]},{id:"two",name:"Restricted reach",runs:[{id:"b",species:"coho",name:"Closed run",strength:3}]}];
  c.SalishWaters={waters:()=>waters,caveatBanner:w=>w.id==="two"?{closed:true}:null,inNow:id=>waters.find(w=>w.id===id).runs};
  load("today");
  const change=async value=>{mode=value;events["salish:activity"]();await tick();return byId("hotCards").innerHTML;};
  const fresh=await change("rivers");
  assert.match(fresh,/Fresh pattern/);
  assert.doesNotMatch(fresh,/Restricted reach|Closed run|Slack|Salt run|creel|Area 10/i);
  finish();await tick();
  assert.equal(byId("hotCards").innerHTML,fresh);
  for(const m of ["boat","shore"]){
    const html=await change(m);
    assert.match(html,/Salt run/);assert.match(html,/WDFW creel/);assert.doesNotMatch(html,/Fresh run|Fresh pattern/);
  }
  const before=hits;
  for(const m of ["clam","crab"]){
    const html=await change(m);
    assert.match(html,/wdfw\.wa\.gov/);
    assert.doesNotMatch(html,/per angler|creel|run calendar|Chinook|pink|stocked|Coho|Slack/i);
    assert.equal(byId("hotRunsBtn").hidden,true);
  }
  assert.equal(hits,before);
  assert.match(await change("all"),/Fresh run/);
  assert.equal(byId("hotRunsBtn").hidden,false);
});
