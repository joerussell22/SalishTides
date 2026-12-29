// AO-038.12 · Round 1 T5. No external calls or filesystem mutations.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import vm from "node:vm";

const read = name => readFileSync(new URL("../site/" + name, import.meta.url), "utf8");
const app = read("app.js"), helper = read("fetch.js");
const block = (start, end) => {
  const i = app.indexOf(start), j = app.indexOf(end, i);
  assert.ok(i >= 0 && j > i, start);
  return app.slice(i, j);
};
const tick = () => new Promise(resolve => setImmediate(resolve));
const NOW = Date.parse("2026-12-28T18:00:00Z"), MIN = 60000;
const response = (body, cached = false) => new Response(JSON.stringify(body), {
  headers:cached ? {"x-st-from-cache":"1"} : {}
});
const advisory = {event:"Small Craft Advisory", ends:new Date(NOW+MIN).toISOString()};
const boot = { generated_utc:new Date(NOW).toISOString(), alerts:{status:"ok", alerts:[advisory]} };
const makeWindObs = (ts = NOW) => ({
  generated_utc: new Date(ts).toISOString(),
  stations: { WPOW1: { lat: 47.78, lon: -122.48, status: "ok", wind_kt: 10, wind_dir_deg: 180, observed_utc: new Date(ts).toISOString() } }
});

function fixture(fetch, online = true) {
  const events = new EventTarget(), elements = {}, button = new EventTarget(), label = {};
  const center = {lat:47.78, lng:-122.48};
  const ctx = {
    URL, AbortController, Event, CustomEvent, setTimeout, clearTimeout, fetch,
    location:new URL("https://site.test/map"), navigator:{onLine:online},
    Date:class extends Date { static now() { return ctx.now; } }, now:NOW,
    addEventListener:events.addEventListener.bind(events), dispatchEvent:events.dispatchEvent.bind(events),
    setInterval(fn, ms) { assert.equal(ms, MIN); ctx.timer = fn; },
    document:{
      readyState:"complete", addEventListener:events.addEventListener.bind(events),
      getElementById(id) { return elements[id] ||= {}; },
      querySelector() { return {checked:true}; },
      createElement() { return {setAttribute(){}, addEventListener(){}, querySelector:s=>s==="button"?button:label}; },
      body:{appendChild(el) { elements[el.id] = el; }}
    },
    map:{getCenter:()=>center, on:events.addEventListener.bind(events)},
    activeCardRef:null, opening:null, waterPoint:()=>({lat:center.lat, lon:center.lng}),
    markFirstPaint(){}, paintTideAnswer(){}, paintHome(){}, paintMarker(){}, recluster(){},
    SalishStationAffinity:{build:areas=>areas},
    markers:{currents:[],wind:[]}, currentEls:{}, predData:null, openCurrent:null, HOUR:3600000,
    card:{hidden:false, querySelector:()=>null}, mountCardChrome(html){ ctx.card.html=html; },
    groups:{currents:{items:[]}, wind:{items:[], obs:null}},
    maplibregl:{Marker:class {
      setLngLat() { return this; } addTo() { return this; } remove() { this.removed = true; }
    }},
    mountWind(){ ctx.groups.wind.items.push({marker:new ctx.maplibregl.Marker()}); }
  };
  ctx.window = ctx;
  vm.createContext(ctx);
  const run = code => vm.runInContext(code,ctx);
  function alerts() {
    run(block("  function NOW()", "  function short(") +
        block("  var bootData =", "  function markFirstPaint(") +
        block("  function paintBoot(boot)", "  function valueAt(") +
        block("  function kmBetween(", "\n  }") + "\n  }\n" +
        "var isDragging = false;\n" +
        block('  map.on("move", function () { if (!isDragging) invalidateMovedAlerts(); });', "  // First paint: tiny boot.json") +
        block('  window.addEventListener("salish:weather"', '  window.addEventListener("salish:engine"'));
  }
  function data() {
    alerts();
    run(helper);
    run(block("  function getJSON(", "  var bootData =") +
        block("  function setGroup(", "  // Canonical tide source") +
        block("  // ---- wind (markers mount only while Layers > Live wind is on) ----", "  // A wind marker") +
        block("  // First paint: tiny boot.json", '  card.addEventListener("click"') +
        block("  function refreshCurrentCard(", "  // For today.js: open a current"));
  }
  return {ctx, events, elements, button, label, center, alerts, data, network:()=>run(helper),
    emit:(type, detail)=>events.dispatchEvent(new CustomEvent(type,{detail})),
    row:()=>elements.alertNow.textContent};
}

test("boot may not follow a pan, an invalidated zone, an opening pin or a late failed check", () => {
  for (const step of ["move","invalid","deep link","outside","nearby"]) {
    const f=fixture(); f.alerts();
    // The regional snapshot is checked only at fetch_boot.py's home point.
    // The original fixture's buoy location remains an off-point control.
    if (step !== "nearby") Object.assign(f.center, {lat:47.80, lng:-122.46});
    if (step==="deep link") f.ctx.opening = {source:"spot"};
    if (step==="outside") f.center.lng = -126.5;
    f.ctx.paintBoot(boot);
    if (step==="move" || step==="invalid") assert.match(f.row(),/Small Craft/);
    if (step==="move") { f.center.lng = -126.5; f.emit("move"); }
    if (step==="invalid") f.emit("salish:weather",{alerts:[], alertsFailed:true, degraded:true});
    assert.doesNotMatch(f.row(),/Small Craft/,step);
    assert.match(f.row(),/NWS alerts stale/,step);
    f.ctx.renderAlertsRow([], {failed:true});
    f.ctx.paintBoot(boot);
    assert.doesNotMatch(f.row(),/Small Craft/,step);
  }
});

test("end at the clock boundary is purged on paint, 60s timer, Back and visibility resume", () => {
  for(const action of ["paint","timer","pageshow","visibilitychange"]) {
    const f=fixture(); f.alerts();
    f.ctx.SalishWeather = { normalizeAlerts: list => list };
    const detail = {alerts:[advisory,{event:"Gale Warning", expires:advisory.ends}], alertsCurrent:true, alertsCheckedAt:NOW, alertsScope:"marine", alertsZone:"PZZ135"};
    f.emit("salish:weather",detail);
    assert.match(f.row(),/Gale Warning/);
    f.ctx.now += MIN;
    if (action==="timer") f.ctx.timer();
    else if (action==="paint") f.emit("salish:weather", detail);
    else f.emit(action);
    assert.doesNotMatch(f.row(),/Small Craft|Gale Warning|all clear/i);
    assert.match(f.row(),/Marine advisories stale — last checked Mon 10:00 AM PT \(verify NWS\)/);
    assert.equal(f.ctx.alertSnapshot.list.length,0);
  }
});

test("TTL, offline and unverified failures never present an all-clear", () => {
  const f=fixture(); f.alerts();
  f.emit("salish:weather",{alerts:[],alertsCurrent:true,alertsCheckedAt:NOW,alertsScope:"marine",alertsZone:"PZZ135"});
  assert.equal(f.elements.alertRow.hidden,true);
  f.ctx.navigator.onLine=false; f.emit("offline");
  assert.match(f.row(),/Marine advisories stale/);
  f.ctx.navigator.onLine=true; f.ctx.now+=30*MIN; f.ctx.timer();
  assert.match(f.row(),/last checked Mon 10:00 AM PT/);
  f.emit("salish:weather",{alerts:[],alertsFailed:true,degraded:true});
  assert.match(f.row(),/last check unknown/);
  assert.doesNotMatch(f.row(),/10:00|all clear/i);
});

test("Retry while offline rejects SW copies and captive portals and emits only after a network response", async () => {
  let mode="down", count=0, requests=0;
  const f=fixture(async (url,opts)=>{
    if(opts.cache!=="no-store") return response(boot,true);
    requests++;
    assert.equal(url,"./data/boot.json");
    if(mode==="down") throw new Error("offline");
    if(mode==="portal") return new Response("<html>Sign in</html>");
    return response(boot,mode==="cached");
  },false);
  f.network();
  f.events.addEventListener("salish:online",()=>count++);
  for(mode of ["down","portal","cached","up"]) {
    f.button.dispatchEvent(new Event("click"));
    assert.equal(f.button.disabled,true);
    await tick();
    assert.equal(f.button.disabled,false);
    assert.equal(f.elements.stOfflineBar.hidden,mode==="up");
    assert.equal(count,mode==="up"?1:0);
    if(mode!=="up") assert.match(f.label.textContent,/Still offline/);
  }
  assert.equal(requests,4);
});

test("offline feeds refresh once on recovery and replace old station markers without duplicates", async () => {
  for (const event of ["online","salish:online"]) {
    const calls = {};
    let saved=true;
    const f=fixture(async url=>{
      const key=url.split("/").at(-1);
      calls[key]=(calls[key]||0)+1;
      const station={lat:47.78,lon:-122.48,status:"ok",events:[{}]};
      return response(key==="boot.json"?boot:key==="predictions.json"?{currents:{[saved?"old":"new"]:station}}:key==="live_obs.json"?makeWindObs(saved?NOW-MIN:NOW):{},saved);
    },false);
    f.data(); await tick();
    assert.equal(calls["predictions.json"],undefined,"first paint remains small");
    f.ctx.loadMapData(); await tick();
    assert.equal(f.ctx.predData.__fromCache,true);
    const old = [...f.ctx.markers.currents,...f.ctx.markers.wind];
    assert.equal(old.length,2);
    f.ctx.openCurrent = "old";
    saved=false; f.ctx.navigator.onLine=true; f.emit(event); await tick();
    assert.equal(f.ctx.predData.__fromCache,false);
    assert.equal(f.ctx.bootData.__fromCache,false);
    assert.equal(f.ctx.groups.wind.obs.__fromCache,false);
    assert.equal(f.ctx.stationLookup.__fromCache,false);
    assert.deepEqual(Object.keys(f.ctx.currentEls),["new"]);
    assert.ok(old.every(m=>m.removed));
    assert.match(f.ctx.card.html,/Current predictions unavailable/,"retired station must not keep its old card");
    assert.equal(f.ctx.markers.currents.length,1);
    assert.equal(f.ctx.markers.wind.length,1);
    f.emit(event); await tick();
    assert.deepEqual(calls,{"boot.json":2,"live_obs.json":2,"predictions.json":2,"marine_areas.geojson":2});
  }
});

test("a late saved response cannot displace the new promise or repaint over the recovered map", async () => {
  let release, delay=true;
  const f=fixture(async url=>{
    if(url.endsWith("predictions.json")) {
      if(delay) return new Promise(r=>{release=r;});
      return response({currents:{},version:2});
    }
    return response(url.endsWith("boot.json")?boot:{});
  });
  f.data(); await tick(); f.ctx.loadMapData(); await tick();
  delay=false; f.emit("online"); await tick();
  release(response({currents:{},version:1},true)); await tick();
  assert.equal(f.ctx.predData.version,2);
  assert.equal((await f.ctx.fetchOnce("./data/predictions.json")).version,2);
});

test("a wind-only fallback refreshes even with live predictions, without replacing fresh markers", async () => {
  let saved=true;
  const f=fixture(async url=>{
    if (url.endsWith("boot.json")) return response(boot);
    if (url.endsWith("predictions.json")) return response({currents:{A:{status:"ok",lat:48,lon:-123,events:[{}]}}});
    if (url.endsWith("live_obs.json")) return response(makeWindObs(saved?NOW-MIN:NOW),saved);
    return response({});
  });
  f.data(); await tick(); f.ctx.loadMapData(); await tick();
  assert.equal(f.ctx.groups.wind.obs.__fromCache,true);
  const marker=f.ctx.markers.currents[0];
  assert.ok(marker);
  saved=false; f.emit("salish:online"); await tick();
  assert.equal(f.ctx.groups.wind.obs.__fromCache,false);
  assert.equal(f.ctx.markers.currents[0],marker);
});

test("a live recovered boot can veto a missing feed without claiming an internet outage", async () => {
  let saved=true, hits=0;
  const f=fixture(async url=>{
    if(url.endsWith("boot.json")) return response({...boot,generated_utc:new Date(NOW-4*3600000).toISOString(),available_feeds:["live_obs.json"]},saved);
    if(url.endsWith("predictions.json")) { hits++; throw new Error("network failed"); }
    return response({},saved);
  },false);
  f.data(); await tick(); f.ctx.loadMapData(); await tick();
  assert.match(f.elements.bootAsOf.textContent,/Offline/);
  saved=false; f.ctx.navigator.onLine=true; f.emit("online"); await tick();
  assert.equal(hits,1,"only a fresh network manifest can veto a feed");
  assert.equal(f.elements.bootAsOf.textContent,"Live NOAA predictions unavailable");
});
