// Run node --test tests/test_chart_continuity.mjs. No network or browser required.
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {createRequire} from "node:module";
import test from "node:test";
import vm from "node:vm";

const site = new URL("../site/", import.meta.url);
const read = file => readFileSync(new URL(file, site), "utf8");
const intent = createRequire(site)("./map-intent.js");
const nav = read("nav.js"), book = read("book.js");
const root = "https://test.invalid/guide/";
const day = "2028-02-29";
const noop = () => {};
function element() {
  return {hasAttribute:()=>false, parentElement:{}, children:[], append(child){this.children.push(child)},
    appendChild(child){this.append(child)}, replaceChildren(){this.children=[]},
    addEventListener(event, fn){this[event]=fn}, setAttribute(k,v){this[k]=v}};
}

// Execute the actual shared planner and Book return handlers with narrow DOM stubs.
function visit(path, state={}) {
  const location = new URL(path, root), history = {state,
    replaceState(next){this.state=next}, pushState(next, _, url){this.saved={next,url}}};
  const title = element(), toc = element(), events = {};
  const document = {getElementById: id => id==="map" ? /\/map(?:\.html)?$/.test(location.pathname)
      : id==="planArea" && location.pathname.endsWith("/"),
    querySelector: q => q==="#bookSpread .bk-title" ? title : q===".bk-toc-head" ? toc : q.startsWith(".plan,"),
    createElement:element, querySelectorAll:()=>[]};
  const window = {location, history, addEventListener:(k,f)=>events[k]=f,
    matchMedia:()=>({matches:false, addEventListener:noop}), dispatchEvent:noop};
  const ctx = vm.createContext({window, document, history, location, URL, URLSearchParams,
    CustomEvent:class {}, MutationObserver:class {observe(){}}});
  vm.runInContext(nav.slice(nav.indexOf("// Shared trip context.")),ctx);
  if (location.searchParams.has("from_map")) {
    location.reload = noop;
    if (location.pathname.endsWith("/read.html")) {
      const link = element();
      window.SalishPlan.bindMapReturn(link);
      toc.append(link);
    } else vm.runInContext(book.slice(book.indexOf("function initMapReturn()"),book.indexOf("function initScrollSpy()"))
       + "\ninitMapReturn()", ctx);
  }
  return {plan:window.SalishPlan, events, history, back:toc.children[0], title:title.children[0]};
}

async function find(plan,access) {
  const nodes = {}, links = [];
  const q = sel => nodes[sel] ??= element();
  const document = {getElementById:()=>({querySelector:q}), createElement(tag) {
    const el=element(); if(tag==="a") links.push(el); return el;
  }};
  const ctx=vm.createContext({document, URL, URLSearchParams, AbortController, clearTimeout:noop, setTimeout:noop,
    Date:class extends Date {static now(){return Date.parse("2028-02-28T20:00:00Z")}},
    fetch:async file=>({status:200, headers:{has:()=>false}, json:async()=>JSON.parse(read(file))}),
    SalishPlan:plan, addEventListener:noop});
  ctx.window=ctx;
  for(const js of ["towns","drive-screen","travel_barriers","finder-rules","finder"])
    vm.runInContext(read(js+".js"),ctx);
  if (plan) return {when:q("#lfWhen").value, date:q("#lfDate").value, from:q("#lfFrom").value};
  q("#lfFrom").value="Issaquah";
  q("#lfMode").value=access || "rivers";
  if (access) q("#lfWater").value="fresh";
  q("#lfWhen").value="pick";
  q("#lfWhen").onchange();
  q("#lfDate").value=day;
  q("#lfWithin").value="90";
  await q("form").onsubmit({preventDefault:noop});
  if (access) {
    assert.match(q("[role=status]").textContent,/do not confirm/);
    const buckets=q(".lf-results").children.filter(e=>e.children.length);
    assert.ok(buckets.some(e => e.open && e.children[0].textContent.includes("Verify first")));
    assert.ok(!links.some(a=>a.href?.includes("spot=place")));
  }
  const lake = links.find(a=>a.textContent==="Lake Sammamish");
  assert.ok(lake, q("[role=status]").textContent);
  return new URL(lake.href, root);
}

test("Finder -> chart -> Book -> dated entry with its selected water and camera", async () => {
  const map = await find();
  assert.equal(map.searchParams.get("date"),day);
  assert.equal(map.searchParams.get("month"),"feb");
  const parsed=intent.parse(map.search);
  assert.deepEqual(parsed.request,{kind:"water",id:"lake-sammamish"});
  assert.equal(parsed.plan.date,day);
  assert.equal(parsed.plan.view,"live");
  const chart=visit(map);
  assert.deepEqual(await find(chart.plan),{when:"pick", date:day, from:undefined});
  const dest=chart.plan.url("./book.html?from_map=1");
  assert.equal(dest,"./book.html?from_map=1&month=feb&activity=rivers&date="+day);
  for(const hash of ["#ch-rigs","#salmon-id","#slack-current","#tides-vs-currents"]){
    const chip={...element(),hash};
    chart.events["salish:card"]({detail:{el:{querySelectorAll:()=>[chip]}}});
    assert.equal(chip.href,dest+hash);
  }
  const path=map.pathname+map.search;
  const saved={stMapCamera:{path,lat:47.6,lon:-122.1,zoom:11,bearing:0,pitch:0}, stMapCard:parsed.request};
  const b=visit(dest,{stBookMap:saved});
  assert.ok(b.title.textContent.includes(day));
  assert.equal(b.back.href,"./map?month=feb&activity=rivers&date="+day);
  b.back.click({button:0,preventDefault:noop});
  assert.equal(b.history.saved.url,path);
  const restored=intent.parse(map.search,{path:map.pathname,back:true,historyState:b.history.saved.next});
  assert.equal(restored.source,"back");
  assert.equal(restored.plan.date,day);
  assert.deepEqual(restored.request,parsed.request);
  assert.equal(restored.camera.zoom,11);
  for (const other of [path+"&date="+day, path+"&gps=47", path.replace("sammamish","other"),
      path.replace(day,"2028-02-12"),path.replace("&date="+day,"")]){
    const bad=visit(dest,{stBookMap:{...saved,stMapCamera:{path:other}}});
    bad.back.click({button:0,preventDefault:noop});
    assert.equal(bad.history.saved,undefined);
  }
});

test("invalid, ambiguous and month-conflicting days stay out of links", () => {
  for(const value of ["2027-02-29","2028-04-31","2099-13-01","2028-2-29","2028-01-01T12:00Z",
      "2028-02-29%20","2028-02-29&date=2028-02-29","2028-02-29&month=mar","2100-01-01"]){
    const query="?date="+value;
    assert.equal(intent.parse(query).plan.date,undefined);
    assert.ok(!visit("./map"+query).plan.url("./book.html").includes("date="),value);
  }
  assert.equal(visit("./map?month=mar").plan.url("./book.html#ch-salt"),"./book.html?month=mar#ch-salt");
});

test("date-only links infer month, activity preserves date, month change clears it", () => {
  const chart=intent.create();
  chart.begin("?date="+day);
  chart.activity("boat");
  assert.equal(chart.read().plan.month,"feb");
  assert.equal(new URLSearchParams(chart.query()).get("date"),day);
  const {plan}=visit("./?date="+day+"&lat=47&lon=-122");
  assert.equal(plan.url("./map"),"./map?month=feb&date="+day);
  plan.set({month:"mar"});
  assert.equal(plan.url("./map"),"./map?month=mar");
});

test("dated Book fallback permits a matching public pier and rejects private or unrelated locations", () => {
  for (const [id, allowed] of [["pier:Edmonds Fishing Pier", true], ["pier:private", false],
      ["pier:47.255,-122.555", false], ["pier:Waypoint", false], ["custom:secret", false]]){
    const params = new URLSearchParams({spot:"place:"+id,month:"feb",date:day,activity:"shore"});
    const path="/guide/map.html?"+params;
    const saved={stMapCard:{kind:"place",id},stMapCamera:{path}};
    const dest=visit(path).plan.url("./book.html?from_map=1");
    assert.equal(new URL(dest,root).searchParams.has("spot"),false);
    const bookPage=visit(dest,{stBookMap:saved});
    bookPage.back.click({button:0,preventDefault:noop});
    assert.equal(bookPage.history.saved?.url,allowed ? path : undefined);
  }
});

test("Finder -> chart -> reader -> chart carries both filters and the planning day", async () => {
  for (const access of ["shore", "boat"]) {
    const map = await find(null,access);
    const chart = visit(map);
    const parsed = intent.parse(map.search);
    assert.equal(parsed.plan.activity,"rivers");
    assert.equal(parsed.plan.access,access);
    assert.equal(parsed.plan.water,"fresh");
    const dest = chart.plan.url("./read.html?from_map=1#ch-lakes");
    for (const chapter of ["salt","coast","lakes","rivers"]) {
      assert.ok(chart.plan.readingDestination(dest.replace("ch-lakes","ch-"+chapter)));
    }
    assert.equal(chart.plan.readingDestination(new URL(dest,"https://wrong.invalid/").href),false);
    assert.equal(chart.plan.readingDestination(dest.replace("ch-lakes","gps")),false);
    assert.equal(chart.plan.readingDestination(dest.replace("date=", "lat=48&date=")),false);
    const path = map.pathname + map.search;
    const saved = {stMapCard:parsed.request,stMapCamera:{path,lat:47.5,lon:-122,zoom:12,bearing:0,pitch:0}};
    const reader = visit(dest,{stBookMap:saved});
    const clean = new URL(reader.back.href,root);
    assert.equal(clean.searchParams.has("spot"),false);
    for (const key of ["water","access","activity","date","month"]) {
      assert.equal(clean.searchParams.get(key),parsed.plan[key]);
    }
    reader.back.click({button:0,preventDefault:noop});
    assert.equal(reader.history.saved.url,path);
    assert.equal(reader.history.saved.next.stMapCard.id,"lake-sammamish");
  }
});

const app = read("app.js");
function exercise(name, next, context) {
  const source = app.slice(app.indexOf("function "+name+"("),app.indexOf("function "+next+"("));
  return vm.runInNewContext(source + "\n" + name,context);
}
test("West Point winds and currents have separate hit areas at low zoom and reset when apart", () => {
  const separate = exercise("separateWindTargets","recluster",{});
  const current={x:120,y:225};
  let offset = {x:0,y:0};
  const style = {setProperty(k,v){ this[k] = v; }};
  const pin={x:120+0.006681*512*2**9/360,y:225,marker:{
    getOffset:()=>offset,setOffset:([x,y])=>offset={x,y},getElement:()=>({style})
  }};
  separate([current],[pin]);
  const centerDistance = Math.max(Math.abs(pin.x+offset.x-current.x),Math.abs(pin.y+offset.y-current.y));
  assert.ok(centerDistance>=44);
  assert.equal(style["--wind-link"],Math.hypot(offset.x,offset.y)+"px");
  assert.equal(style["--wind-heading"],Math.atan2(-offset.y,-offset.x)+"rad");
  assert.deepEqual(current,{x:120,y:225});
  separate([], [pin]);
  assert.deepEqual(offset,{x:0,y:0});
  assert.equal(style["--wind-link"],"0px");
  separate([current],[{...pin,x:300}]);
  assert.deepEqual(offset,{x:0,y:0});
});

test("Tapped holes keep zoom and move only enough to clear a sheet", () => {
  let p={x:350,y:300}, mobile=false;
  const moves=[];
  const reveal=exercise("revealTappedHole","mountCardChrome",{
    cardLngLat:[-122,47], map:{project:()=>p,panBy:xy=>moves.push(Array.from(xy))},
    window:{innerWidth:1000,innerHeight:800}, animMs:()=>0, phone:()=>mobile,
    cardMapPadding:()=>({left:32,right:300,top:95,bottom:40}),cardSnap:1,snapHeight:()=>300,dockPx:()=>50
  });
  reveal();
  assert.deepEqual(moves,[]);
  p={x:730,y:84}; reveal();
  mobile=true; p={x:256,y:528}; reveal();
  assert.deepEqual(moves,[[30,-11],[0,100]]);
});

test("Startup search matches names with Lake on either side", () => {
  const script = read("map-start.js");
  const context = {towns:[],anchors:[],rows:[["id1","Ballinger Lake"],["id2","Lake Sammamish"]]};
  const search=vm.runInNewContext(script.slice(script.indexOf("function search(q)"),script.indexOf("function openTown("))+"\nsearch",context);
  assert.equal(search("lake   Ballinger")[0][0],"id1");
  assert.equal(search("sammamish LAKE")[0][0],"id2");
  assert.equal(search("unrelated lake").length,0);
});
