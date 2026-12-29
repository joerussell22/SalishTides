// AO-037. Run from the checkout with node --test scripts/test_ao37_trust.mjs.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";
import { fileURLToPath } from "node:url";
import { execFileSync } from "node:child_process";
const root=fileURLToPath(new URL("../",import.meta.url));
const read=path=>fs.readFileSync(new URL("../site/"+path,import.meta.url),"utf8");
const python=code=>execFileSync(process.platform==="win32"?"python":"python3",["-B","-c",code],{cwd:root,encoding:"utf8",timeout:45000});
const gap="Latest USGS readings unavailable in SalishTides";
async function conditions(response) {
  const W={waters:()=>[{id:"skagit-river",type:"river"},{id:"lake-washington",type:"lake"}]};
  const window={SalishWaters:W,addEventListener(){},fetchOnce:async path=>{
    if (!path.endsWith("/rivers.json")||response==null) throw new Error("offline");
    return response;
  }};
  const document={createElement:()=>({}),head:{appendChild(){}},querySelectorAll:()=>[]};
  vm.runInNewContext(read("conditions.js"),{window,document});
  await window.SalishConditions.ready;
  return window.SalishConditions.waterHTML;
}
const river=(g,extra)=>({status:"ok",waters:{"skagit-river":{primary:"A",gauges:["A","B"]}},gauges:{A:g,B:extra}});
const known={name:"Skagit River",page_url:"https://waterdata.usgs.gov/monitoring-location/USGS-12200500/",status:"ok"};
test("USGS fetch, cache, primary and timestamp gaps use neutral copy on river cards alone",async()=>{
  for(const failed of [null,{}, {status:"unavailable"},river(null),river(known),river({...known,readings:{flow_cfs:{value:5,observed_utc:"bad"}}})]){
    const html=await conditions(failed);
    const r=html("skagit-river");
    assert.ok(r.includes(gap));assert.ok(r.includes("waterdata.usgs.gov"));
    assert.doesNotMatch(r,/isn't reporting|Invalid Date|NaN/);
    assert.ok(!html("lake-washington").includes(gap));
    assert.ok(!html("unknown").includes(gap));
  }
});
test("a reach gap preserves valid, stale and zero flow with the correct gauge link",async()=>{
  const html=await conditions(river({...known,readings:{flow_cfs:{value:0,observed_utc:"2020-01-01T08:00:00Z"}}},known));
  const r=html("skagit-river");
  assert.match(r,/<b>0<\/b> <small>cfs/);assert.match(r,/Last reading/);
  assert.ok(r.includes(known.page_url));assert.equal(r.split(gap).length,2);
});
test("saved IDs distinguish archived, missing and active items without guessing a date",()=>{
  const window={};vm.runInNewContext(read("derbies.js"),{window});
  const rows=JSON.parse(read("data/derbies/derbies.json")), {section,planSummary}=window.SalishDerbies;
  const count=key=>rows.filter(d=>section(d,2026)===key).length;
  assert.deepEqual(["confirmed","awaiting","archive"].map(count),[6,21,18]);
  assert.equal(section(rows.find(d=>d.id==="sclckj-kokanee-shootout"),2026),"awaiting");
  const saved={"brewster-king-salmon-derby":1,"everett-coho-derby":1,"dawg-derby":1,"unknown-derby":1};
  assert.deepEqual({...planSummary(rows,saved,2026)},{calendar:2,archive:1,missing:1});
  assert.deepEqual({...planSummary(rows,saved,2028)},{calendar:1,archive:2,missing:1});
});
test("directory builder rejects raw credentials and requires both marine checks",()=>{
  python(String.raw`
import sys,json
from copy import deepcopy
sys.path.insert(0,"scripts")
import check_guides as g
doc=json.load(open(g.GUIDES_SRC,encoding="utf-8"))
def verify(item):
    return g.check_guides_doc(dict(doc,listings=[item]),g.load_unit_ids())
v=dict(status="verified",wdfw_verified=True,uscg_verified=True,checked_on="2026-01-15",checked_by="PRIVATE_REVIEWER",license_lookup_url=g.WDFW_LOOKUP)
boat=dict(id="test-only",business_name="Test fixture",contact_url="https://example.org/",service_type="charter",water_type="marine",port="Seattle",home_waters=["Puget Sound"],units=["ma:9"],species=["chinook"],sponsored=False,verification=v)
assert not verify(boat),verify(boat)
for delta in [dict(uscg_verified=False),dict(wdfw_verified=False),dict(uscg_verified="true"),dict(checked_on="2026-02-30"),dict(uscg_captain_license="PRIVATE"),dict(wdfw_guide_license="PRIVATE"),dict(credential="PRIVATE")]:
    assert verify(dict(boat,verification=dict(v,**delta))),delta
inland=dict(boat,water_type="freshwater",service_type="guide",units=["water:lake-washington"],home_waters=["Lake Washington"],verification=dict(v,uscg_verified=False))
assert not verify(inland),verify(inland)
for delta in [dict(service_type="both"),dict(water_type="marine"),dict(units=["ma:9"]),dict(home_waters=["Puget Sound"]),dict(units=None),dict(summary="MMC #123456")]:
    assert verify(dict(inland,**delta)),delta
pending=dict(boat,id="pending-only",verification=dict(status="pending"))
public=g.public_directory(dict(doc,listings=[boat,pending]))
assert len(public["listings"])==1
encoded=json.dumps(public)
assert "PRIVATE" not in encoded and "checked_by" not in encoded and "pending-only" not in encoded
assert json.load(open(g.GUIDES_OUT,encoding="utf-8"))==g.public_directory(doc)
`);
});
test("phone and desktop My plan separates archive, missing and filtered results without deleting IDs",()=>{
  python(String.raw`
from pathlib import Path
from urllib.parse import urlsplit
from playwright.sync_api import sync_playwright, expect
site=Path("site").resolve()
origin="http://127.0.0.1:8123"
def serve(route):
    f=(site/urlsplit(route.request.url).path.lstrip("/")).resolve()
    if route.request.url.startswith(origin+"/") and site in f.parents and f.is_file():
        return route.fulfill(path=str(f))
    return route.abort()
with sync_playwright() as pw:
    b=pw.chromium.launch()
    for width in [390,1440]:
        p=b.new_page(viewport={"width":width,"height":844},is_mobile=width==390,has_touch=width==390,service_workers="block")
        p.set_default_timeout(3400)
        p.route("**/*",serve)
        p.add_init_script("""if(!localStorage.getItem("st-derby-plan")) localStorage.setItem("st-derby-plan",JSON.stringify(["everett-coho-derby","dawg-derby","missing-event"]));""")
        p.goto(origin+"/derbies.html#derby-dawg-derby")
        expect(p.locator("#planCount")).to_have_text("1")
        expect(p.locator("#pastFold")).to_have_attribute("open","")
        expect(p.locator("#planBreakdown")).to_contain_text("1 on calendar · 1 archived · 1 unavailable")
        p.locator("#planBtn").click()
        expect(p.locator("#calendarList [data-derby-id]")).to_have_count(1)
        p.locator("#showArchive").click()
        expect(p.locator("#pastList [data-derby-id]")).to_have_count(1)
        p.locator('#pastList [data-plan-id="dawg-derby"]').click()
        expect(p.locator("#planBreakdown")).to_contain_text("1 on calendar · 0 archived · 1 unavailable")
        p.locator("#monthFilter").select_option("0")
        expect(p.locator("#derbyCount")).to_have_text("0 derbies shown")
        expect(p.locator("#planCount")).to_have_text("1")
        p.locator("#resetBtn").click()
        expect(p.locator("#derbyCount")).to_have_text("27 derbies shown")
        assert p.evaluate('JSON.parse(localStorage.getItem("st-derby-plan"))')==["everett-coho-derby","missing-event"]
        p.close()
    b.close()
`);
});
