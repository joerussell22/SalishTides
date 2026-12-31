// Offline regression checks for partial WDFW coverage. Set SALISH_EMERGENCY_FIXTURE
// to the unmodified 2026-12-29 FR-01 emergency_rules.json for the archive replay.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";
import test from "node:test";

const read = f => readFileSync(new URL("../site/" + f, import.meta.url), "utf8");
const now = Date.parse("2026-12-29T19:30:00Z");
const target = {unit_id:"ma:10"}, options = {now, targetDate:"2026-12-29"};
const spec = {id:"hole:example", kind:"hole", name:"Example", lat:47, lon:-122, marineArea:"10"};
const row = (guid, extra={}) => ({guid, title:guid + " advisory", hash:"h", scope:{unit_ids:["ma:10"]},
  link:"https://wdfw.wa.gov/fishing/regulations/emergency-rules/" + guid,
  effective_start:"2026-12-20", effective_end:"2026-12-31", ...extra});
const feed = notices => ({notices, status:"ok", coverage:"advisory_only", fetched_ok_at:new Date(now-600000).toISOString(),
  snapshot_hash:"sha256:"+"1".repeat(64), feed_url:"https://wdfw.wa.gov/fishing/regulations/emergency-rules/rss"});
const unknown = row("other", {scope:{unresolved:true}});
const active = row("current"), future = row("later", {effective_start:"2026-12-31"});
const partial = row("undated", {effective_end:null});
const mixed = feed([unknown, partial, future, active, row("also-current"), row("unrelated",{scope:{unit_ids:["ma:9"]}})]);

function setup() {
  const events = {}, navigator = {onLine:true};
  const document = {createElement:()=>({}),head:{appendChild(){}},addEventListener(){}};
  const window = {addEventListener(type,fn){events[type]=fn;}};
  const ctx = vm.createContext({window, navigator, document, URL, URLSearchParams, setTimeout, clearTimeout,
    Date:class extends Date {static now(){return now;}}});
  for (const f of ["emergency.js","recon.js","finder-rules.js"]) vm.runInContext(read(f),ctx);
  return {api:window.SalishEmergency, recon:window.SalishRecon, rules:window.SalishFinderRules, window, events, navigator, ctx};
}

test("unmapped, ambiguous and partial rows never erase valid dated notices or permit an opening", () => {
  const {api} = setup();
  for (const notices of [mixed.notices, [...mixed.notices].reverse()]) {
    const r = api.evaluate(target,feed(notices),options);
    assert.equal(r.status,"active_rule");
    assert.equal(r.verified,false);
    assert.equal(r.suppressOpen,true);
    assert.equal(api.canShowOpen(target,feed(notices),options),false);
    assert.deepEqual(Array.from(r.active,n=>n.guid).sort(),["also-current","current"]);
    assert.equal(r.scheduled[0].guid,"later");
    assert.equal(r.unresolved[0].guid,"undated");
    assert.equal(r.unmappedCount,1);
    const html = api.renderBannerHTML(r);
    for (const x of [active,future,partial]) assert.ok(html.includes(x.link));
    assert.match(html,/dates unverified/);
    assert.match(html,/unresolved locations or dates/);
    assert.doesNotMatch(html,/unrelated advisory|other advisory/);
  }
  const river = row("general",{scope:{unit_ids:["water:green-river"]}});
  const reach = row("narrow",{scope:{reach_ids:["water:green-river/kent"]}});
  const r = api.evaluate({water_id:"green-river"},feed([reach,river]),options);
  assert.equal(r.active.length,1);
  assert.equal(r.active[0].guid,"general");
  assert.ok(r.coverageWarning);
});

test("unknown endpoints stay unverified, even if the known start is in the future", () => {
  const {api} = setup();
  for (const x of [partial,row("missing",{effective_end:undefined}),row("next",{effective_start:"2027-01-05",effective_end:null}),
    row("invalid",{effective_end:"2026-02-30"}),row("backwards",{effective_end:"2026-01-01"})]) {
    const r = api.summarizeForFinder(target,feed([x]),options);
    assert.equal(r.status,"unverified");
    assert.equal(r.allowOpen,false);
    assert.equal(r.active.length + r.scheduled.length,0);
    assert.equal(r.unresolved[0].guid,x.guid);
  }
  const later = api.summarizeForFinder(target,feed([future,unknown]),options);
  assert.equal(later.status,"scheduled_change");
  assert.equal(later.allowOpen,false);
  assert.equal(later.scheduled.length,1);
  assert.ok(later.coverageWarning);
  for (const f of [{...mixed,__fromCache:true},{...mixed,fetched_ok_at:new Date(now-86400000).toISOString()}]) {
    const r=api.evaluate(target,f,options);
    assert.equal(r.status,"unverified");
    assert.equal(r.active.length + r.scheduled.length + r.unresolved.length,0);
  }
});

test("async feed hydration updates all three Recon slots, resets on time change and ignores detached cards", async () => {
  const {api,recon,window,events,navigator} = setup();
  const html = recon.render(spec);
  const nodes = {};
  for (const k of ["rules-chip","cond-alert","emergency-host","rules-date"]) {
    assert.ok(html.includes("data-rb-"+k));
    nodes["[data-rb-"+k+"]"] = {};
  }
  const [chip,alert,host,date] = Object.values(nodes);
  const root = {querySelector:q=>nodes[q]||null,isConnected:true};
  const requests=[];
  window.fetch=async url=>{
    requests.push(url);
    return {status:200, json:async()=>url.endsWith("boot.json")?{available_feeds:["emergency_rules.json"]}:mixed};
  };
  api.hydrateReconCard(root,spec,()=>true);
  assert.match(chip.innerHTML,/Check/);
  await new Promise(resolve=>setImmediate(resolve));
  assert.deepEqual(requests,["./data/boot.json","./data/emergency_rules.json"]);
  assert.match(chip.innerHTML,/Active/);
  assert.match(chip.className,/alert/);
  assert.match(alert.textContent,/current advisory/);
  assert.match(alert.textContent,/unresolved locations or dates/);
  assert.match(host.innerHTML,/later advisory/);
  assert.match(host.innerHTML,/undated advisory/);
  assert.match(date.textContent,/2026-12-29/);
  window.SalishTime={now:()=>Date.parse("2026-12-18T18:00:00Z")};
  events["salish:time"]();
  assert.match(chip.innerHTML,/Scheduled/);
  assert.match(date.textContent,/2026-12-18/);
  assert.doesNotMatch(host.innerHTML,/data-rb-emergency="active"/);
  navigator.onLine=false;
  events.offline();
  assert.match(chip.innerHTML,/Offline/);
  assert.doesNotMatch(alert.textContent,/current advisory/);
  assert.doesNotMatch(date.textContent,/2026-12-18/);
  root.isConnected=false;
  navigator.onLine=true;
  api.setFeed(mixed);
  assert.match(chip.innerHTML,/Offline/);
});

test("Finder renders active, scheduled and undated source links with the coverage warning", () => {
  const {ctx,rules}=setup(), rendered=[];
  const dest = {name:"Example Pier",kind:"pier",spot:"pier:example",unit:"ma:10"};
  const report = rules.screen({},[options.targetDate],"shore",30,[dest],{rules:[]},mixed,now,()=>({minutes:10,via:"example"}));
  assert.equal(report.open.length,0);
  assert.equal(report.verify.length,1);
  Object.assign(ctx,{rules,results:{},filters:()=>({}),mode:{value:"shore"},
    add(parent,tag,label,href){rendered.push({label,href});return {};}});
  const js=read("finder.js");
  vm.runInContext(js.slice(js.indexOf("  function group("),js.indexOf('  q("form").onsubmit')),ctx);
  ctx.group("Verify first",report.verify,true);
  for (const n of [active,future,partial]) assert.ok(rendered.some(x=>x.href===n.link));
  assert.ok(rendered.some(x=>/unresolved locations or dates/.test(x.label)));
  assert.ok(!rendered.some(x=>x.href===unknown.link));
});

if (process.env.SALISH_EMERGENCY_FIXTURE) test("frozen 29-notice snapshot retains scoped notices and uncertainty on December 29", () => {
  const {api}=setup(), f=JSON.parse(readFileSync(process.env.SALISH_EMERGENCY_FIXTURE,"utf8"));
  assert.equal(f.notices.length,29);
  for (const [unit_id,activeCount,partialCount] of [["ma:10",2,0],["ma:9",1,1],["ma:12",2,1],["ma:2-1",0,1],["ma:2-2",0,1],["water:ballinger-lake",0,0]]) {
    const r=api.evaluate({unit_id},f,options);
    assert.equal(r.active.length,activeCount,unit_id);
    assert.equal(r.unresolved.length,partialCount,unit_id);
    assert.equal(r.suppressOpen,true);
    assert.equal(r.verified,false);
    assert.ok(r.coverageWarning);
    const html=api.renderBannerHTML(r);
    for (const n of [...r.active,...r.unresolved]) assert.ok(html.includes(n.link));
  }
});
