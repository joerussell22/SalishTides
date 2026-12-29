// Real map controls, no live network. Delay window.load independently from MapLibre.
import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import vm from "node:vm";
import {spawnSync} from "node:child_process";

test("WA town reference points stay local, unique, usable and under 4 KB", () => {
  const src=readFileSync(new URL("../site/towns.js",import.meta.url),"utf8");
  assert.ok(Buffer.byteLength(src)<4000);
  assert.ok(src.includes("2024_gaz_place_53.txt"));
  const window={};
  vm.runInNewContext(src,{window});
  const rows=Array.from(window.SalishTowns);
  assert.equal(rows.length,95);
  assert.equal(new Set(rows.map(t=>t[0])).size,rows.length);
  for(const [name,lat,lon] of rows){
    assert.ok(name && Number.isFinite(lat) && lat>45 && lat<49.1);
    assert.ok(Number.isFinite(lon) && lon>-125 && lon<-116);
  }
  for(const [city,y,x] of [["SeaTac",47.4434,-122.2983],["Sequim",48.0737,-123.0878],["Chelan",47.8443,-120.0136]]){
    assert.deepEqual(Array.from(rows.find(t=>t[0]===city)),[city,y,x]);
  }
});

test("first-stage search survives absent map idle and the optional group runs once", () => {
  const src=readFileSync(new URL("../site/loader.js",import.meta.url),"utf8");
  const loaded=[], jobs=[];
  let idle;
  const window={SalishMap:{once(k,fn){assert.equal(k,"idle");idle=fn;},off(){}},
    requestIdleCallback(fn){jobs.push(fn);}};
  const document={createElement(){return {};},body:{appendChild(s){loaded.push(s.src);}}};
  vm.runInNewContext(src,{window,document,requestAnimationFrame:fn=>fn(),setTimeout:fn=>jobs.push(fn),clearTimeout(){}});
  assert.ok(loaded.includes("./discover.js") && loaded.includes("./weather.js"));
  assert.ok(loaded.indexOf("./search-match.js")<loaded.indexOf("./discover.js"));
  assert.ok(!loaded.includes("./analytics.js"));
  jobs.shift()(); // No idle signal. Deadline must suffice.
  assert.ok(loaded.includes("./analytics.js"));
  idle();
  jobs.forEach(fn=>fn());
  assert.equal(new Set(loaded).size,loaded.length);
});

test("late startup cannot overwrite a newer mode, Clear, or an inland contour reset", () => {
  const py=String.raw`
import json
from scripts.map_start import preview
from pathlib import Path
from urllib.parse import urlsplit
from playwright.sync_api import sync_playwright

base="https://salish.test/SalishTides/"
site=Path("site").resolve()
assert (site/"map-preview.js").read_text(encoding="utf8")==preview()
assert (site/"map-preview.js").stat().st_size<35000
def serve(r):
    u=r.request.url
    cors={"access-control-allow-origin":"*"}
    if u=="https://tiles.openfreemap.org/planet":
        return r.fulfill(json={"tilejson":"3.0.0","tiles":["https://tiles.openfreemap.org/test/{z}/{x}/{y}.pbf"],"minzoom":0,"maxzoom":14},headers=cors)
    if not u.startswith(base):
        return r.fulfill(status=204,body="",headers=cors)
    path=urlsplit(u).path[len("/SalishTides/"):]
    if path=="data/shellfish_zones.geojson":
        return r.fulfill(status=404,body="missing test layer")
    if path=="data/boot.json":
        payload=json.loads((site/path).read_text(encoding="utf-8"))
        payload["available_feeds"]=["predictions.json"]
        return r.fulfill(json=payload)
    if path=="data/predictions.json":
        return r.fulfill(json={"currents":{},"tides":{}})
    f=(site/("map.html" if path=="map" else path)).resolve()
    if site in f.parents and f.is_file() and f.suffix!=".pmtiles":
        return r.fulfill(path=f)
    return r.fulfill(status=404,body="")

def check(browser,mode):
    with browser.new_context(viewport={"width":1440,"height":960},reduced_motion="reduce",service_workers="block") as c:
        p=c.new_page()
        p.set_default_timeout(10000)
        held=[]
        p.route("**/*",serve)
        p.route(base+"hold.js",lambda r:held.append(r))
        p.add_init_script("""addEventListener("DOMContentLoaded",()=>{let s=document.createElement("script");s.src="./hold.js";document.body.appendChild(s)},{once:true})""")
        with p.expect_request(base+"hold.js"):
            p.goto(base+"map?activity="+mode,wait_until="domcontentloaded")
        p.wait_for_function("()=>window.SalishModes&&window.SalishIntent&&!!document.querySelector('[data-activity=rivers]')")
        assert p.evaluate("document.readyState")=="interactive"
        p.evaluate("window.initialIntent=SalishIntent.read()")
        if mode=="shore":
            p.evaluate("document.querySelector('[data-activity=rivers]').click()")
        else:
            p.evaluate("document.getElementById('layersClear').click()")
        assert not p.evaluate("SalishIntent.current(initialIntent)")
        held.pop().fulfill(content_type="application/javascript",body="")
        p.wait_for_load_state()
        p.wait_for_function("()=>window.SalishReady&&document.getElementById('wLayer')")
        values="""()=>[document.documentElement.dataset.stActivity,...['depth','currents','wLayer','bands'].map(k=>(document.getElementById(k)||document.querySelector('[data-layer='+k+']')).checked)]"""
        actual=p.evaluate(values)
        assert actual==(["rivers",False,False,True,False] if mode=="shore" else ["all",True,True,True,False]),actual
        p.evaluate("""SalishModes.setActivity('boat');document.querySelector('[data-layer=bands]').click();SalishModes.setActivity('rivers')""")
        assert p.evaluate(values)==["rivers",False,False,True,False]
        assert p.evaluate("!SalishDepth.state.visible&&!SalishDepth.state.depth")
        assert p.evaluate("!SalishMap.getLayer('contours')||SalishMap.getLayoutProperty('contours','visibility')==='none'")
        p.wait_for_function("()=>!!document.getElementById('shLayer')")
        p.evaluate("SalishModes.setActivity('clam')")
        # The mock has no closure feed. Wait for the failure to settle, then
        # require an unchecked, retryable layer on both visits to Clam.
        retryable="""()=>{const b=document.getElementById('shLayer');
            return !b.disabled && !b.checked && !document.getElementById("shellWarning").hidden &&
                /Shellfish data unavailable.*retry/i.test(b.parentElement.title)}"""
        p.wait_for_function(retryable)
        p.evaluate("SalishModes.setActivity('boat');SalishModes.setActivity('clam')")
        p.wait_for_function(retryable)
        assert p.evaluate("""()=>document.documentElement.dataset.stActivity==='clam' &&
            document.querySelector('[data-place=beach]').checked && !document.getElementById('shLayer').disabled &&
            !document.getElementById('shLayer').checked""")

def check_towns(browser):
    with browser.new_context(viewport={"width":390,"height":844},reduced_motion="reduce",service_workers="block") as c:
        p=c.new_page()
        p.set_default_timeout(12000)
        held=[]
        p.route("**/*",serve)
        p.route(base+"vendor/maplibre-gl.js",lambda r:held.append(r))
        p.add_init_script("window.visited=[];addEventListener('salish:town',e=>visited.push(e.detail))")
        p.goto(base+"map#search",wait_until="commit")
        p.wait_for_function("()=>window.SalishReady && window.SalishStart")
        p.locator("#searchWait input").fill("seatac")
        p.locator("#searchWait .ds-item").filter(has_text="SeaTac").click()
        assert p.evaluate("!window.SalishMap && visited.length===0")
        held.pop().fulfill(path=site/"vendor/maplibre-gl.js")
        p.wait_for_function("()=>visited.length===1 && window.SalishSearch")
        assert p.evaluate("visited[0]")==dict(name="SeaTac",lat=47.4434,lon=-122.2983)
        for i,town in enumerate(["Sequim","Chelan"],2):
            p.locator("#searchBtn").click()
            p.locator(".ds.show input").fill(town)
            p.locator(".ds.show .ds-item").filter(has_text="Town center").filter(has_text=town).first.click()
            p.wait_for_function("i=>visited.length===i",arg=i)
            assert p.evaluate("visited.at(-1).name")==town
        assert p.evaluate("!SalishStart.openTown('47.0,-122.0') && visited.length===3")
        assert "?" not in p.url and "wp=" not in p.url

def check_early_controls(browser, width, adopt):
    # Hold the parser before nav, then before MapLibre. No synthetic clicks or map mocks.
    phone = width < 900
    with browser.new_context(viewport={"width":width,"height":844}, has_touch=phone,
            reduced_motion="reduce", service_workers="block") as c:
        p=c.new_page()
        p.set_default_timeout(10000)
        errors, vendor, nav = [], [], []
        p.on("pageerror",lambda e:errors.append(str(e)))
        p.route("**/*",serve)
        p.route(base+"nav.js",lambda r:nav.append(r))
        p.route(base+"vendor/maplibre-gl.js",lambda r:vendor.append(r))
        p.add_init_script("window.readyCount=0;addEventListener('salish:ready',()=>readyCount++)")
        p.goto(base+"map?activity=shore#search",wait_until="commit")
        p.locator("#searchWait input").fill("West Point")
        p.keyboard.press("Escape")
        p.locator("#searchWait").wait_for(state="hidden")
        assert p.url==base+"map?activity=shore",p.url
        p.locator("#sheetGrip" if phone else "#hotToggle").wait_for(state="attached")
        assert len(nav)==1
        nav.pop().fulfill(path=site/"nav.js")
        grip="#sheetGrip" if phone else "#hotToggle"
        def hit(sel):
            el=p.locator(sel)
            el.tap() if phone else el.click()
        def state(layers,drawer):
            assert p.locator("#layers").is_visible()==layers
            for sel,opened in (("#layersBtn",layers),(grip,drawer)):
                assert p.locator(sel).get_attribute("aria-expanded")==str(opened).lower(),sel
            assert p.locator("#sheet").evaluate("s=>s.classList.contains('half')||s.classList.contains('open')||s.classList.contains('desk-open')")==drawer
        hit("#layersBtn")
        state(True,False)
        assert p.locator("#layersClear").is_disabled()
        hit("#layersClose")
        state(False,False)
        hit(grip)
        state(False,True)
        if phone:
            hit(grip)
            assert p.locator("#sheet").evaluate("s=>s.classList.contains('open')")
        p.keyboard.press("Escape")
        state(False,False)
        hit(grip)
        hit("#layersBtn")
        state(True,False)
        if adopt=="sheet":
            hit("#layersClose")
            hit(grip)
        if adopt=="closed": p.keyboard.press("Escape")
        state(adopt=="layers",adopt=="sheet")
        assert len(vendor)==1 and p.evaluate("!window.SalishMap && readyCount===1")
        vendor.pop().fulfill(path=site/"vendor/maplibre-gl.js")
        p.wait_for_load_state()
        p.wait_for_function("()=>window.SalishSearch&&window.SalishLayers&&window.SalishSheet&&window.SalishEngineReady")
        state(adopt=="layers",adopt=="sheet")
        assert p.locator("#layersClear").is_enabled()
        assert p.evaluate("readyCount===1 && !window.takeSalishPanels && document.documentElement.dataset.stActivity==='shore'")
        assert p.get_by_role("searchbox").count()==0
        if adopt=="layers": hit("#layersBtn")
        if adopt=="sheet": hit(grip)
        if phone and adopt=="sheet": hit(grip)
        state(False,False)
        hit("#layersBtn")
        state(True,False)
        hit("#layersBtn")
        state(False,False)
        assert not errors,errors

def check_outage(browser):
    with browser.new_context(viewport={"width":390,"height":844},reduced_motion="reduce",service_workers="block") as c:
        p=c.new_page()
        p.set_default_timeout(12000)
        held=[]
        errors=[]
        p.on("pageerror",lambda e:errors.append(str(e)))
        p.route("**/*",serve)
        p.route("https://tiles.openfreemap.org/planet",lambda r:r.abort())
        p.route(base+"vendor/maplibre-gl.js",lambda r:held.append(r))
        p.add_init_script("window.nReady=0;addEventListener('salish:ready',()=>nReady++)")
        p.goto(base+"map",wait_until="commit")
        p.wait_for_function("()=>window.SalishReady && window.SalishStart")
        assert p.evaluate("nReady===1 && !!document.getElementById('mapOverview') && !window.SalishMap")
        p.locator("#searchBtn").click()
        p.locator("#searchWait input").fill("Lake Chelan")
        hit=p.locator("#searchWait .ds-item").filter(has_text="Lake Chelan")
        hit.click()
        assert p.evaluate("document.getElementById('mapStatus').textContent.includes('Lake Chelan')")
        held.pop().fulfill(path=site/"vendor/maplibre-gl.js")
        p.wait_for_function("()=>window.SalishEngineReady && !!SalishMap.getLayer('st-overview')")
        p.locator("#waters").wait_for(state="visible")
        assert p.evaluate("nReady===1 && !document.getElementById('mapOverview')")
        assert not errors,errors

with sync_playwright() as pw:
    with pw.chromium.launch(args=["--enable-unsafe-swiftshader"]) as browser:
        for mode in ("shore","clam"):check(browser,mode)
        check_outage(browser)
        check_towns(browser)
        for width,adopt in [(345,"layers"), (390,"sheet"), (1440,"sheet"), (1440,"closed")]:
            check_early_controls(browser,width,adopt)
`;
  const r=spawnSync(process.platform==="win32"?"python":"python3",["-B","-c",py],
    {cwd:new URL("../",import.meta.url),encoding:"utf8",timeout:90000});
  assert.equal(r.status,0,String(r.error||r.stderr));
});
