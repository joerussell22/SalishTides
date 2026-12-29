// Offline interleavings. Resolve the pending local feed after the second tap.
import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import vm from "node:vm";
const source = name => readFileSync(new URL("../site/" + name + ".js", import.meta.url), "utf8");
const noop = () => {};
function block(file, start, end) {
  const code = source(file), a = code.indexOf(start), b = code.indexOf(end, a);
  assert.ok(a >= 0 && b > a);
  return code.slice(a,b);
}
function events() {
  const handlers = {};
  return {addEventListener(type, fn) { handlers[type] = fn; },
    fire(type, detail) { handlers[type]({detail, key:"Escape"}); }};
}

test("a delayed sea temperature belongs to the last visible marine location", async () => {
  const window = events(), rows = [];
  const body = {querySelector:q => q === ".cx-sea" && rows[0], appendChild:r => rows.push(r)};
  const el = {querySelector:q => q === ".body" && body};
  let resolve;
  const ready = new Promise(done => {resolve = done;});
  vm.runInNewContext(block("conditions", "var THERMO =", "// ---- load ----"), {
    window, ready, document:{createElement:()=>({})}, temps:{}, STALE_H:2, STALE_TEMP_H:2,
    esc:String, ageH:()=>0, isTrulyLive:()=>true, when:()=>"10 AM", safeURL:()=>"",
    seaTempNear:lat=>({km:1,st:{name:lat===48?"Neah Bay":"Tacoma Narrows",water_temp_c:12}})
  });
  window.fire("salish:card",{el,lat:48});
  window.fire("salish:card",{el,lat:47});
  resolve();
  await ready;
  assert.equal(rows.length,1);
  assert.match(rows[0].innerHTML,/Tacoma Narrows/);
  rows.length = 0;
  window.fire("salish:card",{el,lat:48});
  window.fire("salish:card-close");
  await ready;
  assert.equal(rows.length,0);
});

test("delayed Jefferson Head yields to Ballinger, close, Escape and new gestures", async () => {
  for (const type of ["salish:card","salish:card-close","keydown","pointerdown",null]) {
    const window = events();
    let resolve, openings = 0;
    const context = vm.createContext({window, load:()=>new Promise(done=>{resolve=done;}),
      byId:{jefferson:{spot_id:"jefferson"}}, select:noop, reconSpec:()=>({}), fit:noop});
    window.SalishOpenCard = noop;
    window.SalishRecon = {open:()=>openings++};
    vm.runInContext(block("hotspots","var selectionGeneration", "// ---------- map"),context);
    const pending = context.open("jefferson");
    if (type) window.fire(type,{id:"water:ballinger"});
    resolve();
    await pending;
    assert.equal(openings,type?0:1,type || "uninterrupted tap");
  }
});

test("a planning day never selects an hour, Back to now clears every offset", () => {
  const window = events();
  window.SalishPlan = {get:()=>({date:"2090-02-14"})};
  vm.runInNewContext(source("time"), {window,document:{documentElement:{classList:{toggle:noop}}}});
  const t = window.SalishTime, scrub = window.SalishTimeScrubber;
  assert.equal(t.live(),true);
  assert.equal(t.differentTripDay(),true);
  const note = vm.runInNewContext(block("recon","function predictionNote","function sampleSeriesAt") +
      "\npredictionNote(null,null)",{window,nowMs:t.now,ptTime:t.clock,isScrubbed:()=>!t.live(),isOffline:()=>false});
  assert.match(note,/Trip day 2090-02-14.*Viewing now .* PT/);
  scrub.setOffset(18);
  assert.equal(t.live(),false);
  t.set(null);
  assert.equal(t.live(),true);
  assert.equal(scrub.getState().offsetHours,0);
  assert.equal(scrub.getState().isNow,true);
});
