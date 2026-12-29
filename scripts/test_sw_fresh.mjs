// SW-FRESH-01 (nav.js): reload once when an old service worker hands control to a new one right after load.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";
const src = readFileSync(new URL("../site/nav.js", import.meta.url), "utf8");
const start = src.indexOf("// SW-FRESH-01");
const end = src.indexOf("\n})();", start);
assert.ok(start >= 0 && end > start, "service worker handover block is present");
const block = src.slice(start, end + "\n})();".length);
const OLD = { id: "old" }, NEW = { id: "new" };
const field = (tagName, extra = {}) => ({ tagName, isContentEditable: false, ...extra });
const PLAIN = field("DIV"), SEARCH = field("INPUT", { type: "search" });
// One document in a tab. `store` is the tab's sessionStorage, shared across documents. `events` run before the handover:
// [type, target]. `handover` is [ms after navigation, controller after the change], or null for none.
function doc(store, { controller = OLD, events = [], active = PLAIN, handover = [1000, NEW], twice = true } = {}) {
  let handler = null, reloads = 0, now = 0;
  const winL = {}, sw = { controller, addEventListener: (ev, fn) => { if (ev === "controllerchange") handler = fn; } };
  const ctx = {
    navigator: { serviceWorker: sw },
    window: { addEventListener: (ev, fn) => { (winL[ev] = winL[ev] || []).push(fn); } },
    document: { activeElement: active },
    performance: { now: () => now },
    sessionStorage: { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, v) },
    location: { reload: () => { reloads++; } },
  };
  vm.runInNewContext(block, ctx);
  for (const [type, target] of events) (winL[type] || []).forEach((fn) => fn({ type, target }));
  if (handler && handover) { now = handover[0]; sw.controller = handover[1]; handler(); if (twice) handler(); }
  return { reloads, registered: !!handler };
}
const tab = (...docs) => { const store = new Map(); return docs.map((d) => doc(store, d).reloads); };

test("old worker hands over right after load: reload exactly once, even on duplicate events", () => {
  assert.deepEqual(tab({}), [1]);
});
test("first-ever visit (no controller) registers nothing and never reloads", () => {
  assert.equal(doc(new Map(), { controller: null }).registered, false);
});
test("no replacement controller (null, or the same worker) never reloads and keeps the tab's reload", () => {
  assert.deepEqual(tab({ handover: [1000, null] }, {}), [0, 1]);
  assert.deepEqual(tab({ handover: [1000, OLD] }, {}), [0, 1]);
});
test("each gesture suppresses the reload", () => {
  for (const ev of ["pointerdown", "keydown", "wheel", "touchstart"]) assert.deepEqual(tab({ events: [[ev, PLAIN]] }), [0], ev);
});
test("a skipped reload does not use up the tab's one reload (two documents, shared storage)", () => {
  assert.deepEqual(tab({ events: [["keydown", PLAIN]] }, {}), [0, 1]);
  assert.deepEqual(tab({ handover: [15001, NEW] }, {}), [0, 1]);
  assert.deepEqual(tab({ events: [["input", SEARCH]] }, {}), [0, 1]);
});
test("an actual reload is spent once per tab", () => {
  assert.deepEqual(tab({}, {}), [1, 0]);
  assert.deepEqual(tab({ handover: [1000, NEW] }, { handover: null }, {}), [1, 0, 0]);
});
test("active edits are never interrupted: dictation-style input, IME composition, focus into a field", () => {
  assert.deepEqual(tab({ events: [["input", SEARCH]] }), [0], "input with no key or pointer event");
  assert.deepEqual(tab({ events: [["compositionstart", SEARCH]] }), [0]);
  assert.deepEqual(tab({ events: [["focusin", field("TEXTAREA")]] }), [0]);
  assert.deepEqual(tab({ events: [["input", field("DIV", { isContentEditable: true })]] }), [0], "contenteditable");
  assert.deepEqual(tab({ events: [["focusin", field("SELECT")]] }), [0]);
});
test("focus moving onto a non-editable element is not an edit", () => {
  assert.deepEqual(tab({ events: [["focusin", field("A")], ["focusin", field("BUTTON")]] }), [1]);
});
test("map Search (./map#search): discover.js opens and focuses the field; an editable activeElement at handover blocks", () => {
  const ds = readFileSync(new URL("../site/discover.js", import.meta.url), "utf8");
  assert.match(ds, /<input type="search"/);
  assert.match(ds, /if \(!ui \|\| ui\.el !== el\) return;[\s\S]{0,80}ui\.input\.focus\(\)/);
  assert.deepEqual(tab({ active: SEARCH }, {}), [0, 1], "focused search, no events seen (focus came before nav.js listened)");
  assert.deepEqual(tab({ events: [["focusin", SEARCH], ["input", SEARCH]] }), [0]);
});
test("click-only activation of More preserves both the interaction and the next clean reload", () => {
  assert.deepEqual(tab({ events: [["click", field("BUTTON")]] }, {}), [0, 1]);
});
test("the service worker keeps its deploy-time shell stamp", () => {
  assert.ok(readFileSync(new URL("../site/sw.js", import.meta.url), "utf8").includes('const SHELL = "st-shell-__BUILD__";'));
});

const worker = readFileSync(new URL("../site/sw.js", import.meta.url), "utf8");
function workerFixture(base = "https://site.test/SalishTides/") {
  const location=new URL("sw.js",base), handlers={}, stores=new Map(), calls=[];
  const key=k=>new URL(k.url || k, location).href;
  let network=()=>new Response("new");
  const caches={
    keys: async ()=>Array.from(stores.keys()),
    delete: async k=>stores.delete(k),
    open: async name=>{
      if (!stores.has(name)) stores.set(name,new Map());
      const m=stores.get(name);
      return { match:async k=>m.get(key(k))?.clone(), put:async(k,v)=>m.set(key(k),v.clone()),delete:async k=>m.delete(key(k)) };
    }
  };
  const self={location,addEventListener:(name,fn)=>{handlers[name]=fn;},skipWaiting(){},clients:{claim(){}}};
  async function fetch(req,init) {
    calls.push([key(req),init?.cache]);
    return network(req,init);
  }
  vm.runInNewContext(worker,{self,location,URL,caches,fetch,Request,Response,Headers,AbortController,setTimeout,clearTimeout});
  async function event(name,request){
    let response;
    const jobs=[];
    handlers[name]({request,respondWith(p){response=p;},waitUntil(p){jobs.push(p);}});
    const result=await response;
    await Promise.all(jobs);
    return result;
  }
  const get=(path,opts)=>event("fetch",new Request(key(path),opts));
  return {calls,stores,caches,get,event,respond(fn){network=fn;},offline(){network=()=>{throw Error("offline");};}};
}

test("install revalidates all critical public shell files and activation removes only this app's stale scope",async()=>{
  const f=workerFixture();
  await f.event("install");
  assert.equal(f.calls.length,JSON.parse(worker.match(/const FILES = (\[[\s\S]*?\]);/)[1]).length);
  assert.ok(f.calls.every(([url,mode])=>mode==="no-cache" && !url.includes("/data/")));
  const current=Array.from(f.stores.keys())[0];
  const old=current.replace("__BUILD__","abc123");
  for(const n of [old,"other-app","st-shell-current","st-shell-previous:%2Fneighbor%2F"]) await f.caches.open(n);
  await f.event("activate");
  assert.deepEqual(Array.from(f.stores.keys()),[current,"other-app","st-shell-current","st-shell-previous:%2Fneighbor%2F"]);
  f.offline();
  for(const page of ["./","./map?area=edmonds","./index.html","./map.html"]){
    const reply=await f.get(page);
    assert.equal(await reply.text(),"new");
    assert.equal(reply.headers.get("x-st-from-cache"),"1");
  }
});

test("warm shell and public data use fresh network first, with an explicitly marked last good copy offline",async()=>{
  const f=workerFixture();
  const files=["./map?area=edmonds","./book.html","./data/predictions.json","./data/places.geojson"];
  for(const path of files) assert.equal(await (await f.get(path)).text(),"new");
  f.respond(()=>new Response("updated",{headers:{"Content-Type":"application/json","ETag":"old-time"}}));
  for(const path of files) {
    const r=await f.get(path);
    assert.equal(r.headers.has("x-st-from-cache"),false);
    assert.equal(await r.text(),"updated");
  }
  assert.equal(f.calls.length,2*files.length);
  assert.ok(f.calls.every(([,mode])=>mode==="no-cache"));
  f.offline();
  for(const path of files){
    const r=await f.get(path);
    assert.equal(r.headers.get("x-st-from-cache"),"1");
    assert.equal(r.headers.get("etag"),"old-time");
    assert.equal(r.headers.get("content-type"),"application/json");
    assert.equal(await r.text(),"updated");
  }
  const neighbor=await f.caches.open("another-app");
  await neighbor.put("./data/missing.json",new Response("not ours"));
  assert.equal((await f.get("./data/missing.json")).status,503);
});

test("build-scoped assets hit cache without extra transfers, while static query responses stay uncached", async () => {
  const f=workerFixture();
  for(const file of ["./nav.js","./nav.css"]) assert.equal(await (await f.get(file)).text(),"new");
  f.respond(()=>new Response("query"));
  for(const file of ["./nav.js","./nav.css"]) {
    const r=await f.get(file);
    assert.equal(r.headers.get("x-st-from-cache"),"1");
    assert.equal(await r.text(),"new");
    assert.equal(await (await f.get(file+"?v=1")).text(),"query");
  }
  assert.equal(f.calls.length,4);
  f.offline();
  for(const file of ["./nav.js","./nav.css"]) {
    assert.equal(await (await f.get(file)).text(),"new");
    assert.equal((await f.get(file+"?v=1")).status,503);
  }
});

test("bypassed transactions never call respondWith, network, or cache from the worker",async()=>{
  const f=workerFixture();
  for(const [path,opts] of [
    ["./app.js",{headers:{Range:"bytes=0-12"}}],["./tiles/archive.pmtiles"],["./data/feed.json",{cache:"no-store"}],
    ["./data/feed.json",{headers:{"Cache-Control":"private"}}],["./book.html",{headers:{Authorization:"Bearer fixture"}}],
    ["/other-app/site.js"],["https://api.weather.gov/alerts.json"],["https://tiles.openfreemap.org/styles/v1.json"],
    ["./submit.json",{method:"POST"}],["./other.bin"]
  ]) assert.equal(await f.get(path,opts),undefined,path);
  assert.equal(f.calls.length,0);
  assert.equal(f.stores.size,0);
});

test("private, redirected, partial, and non-success responses cannot enter or poison the public cache",async()=>{
  for(const [status,headers,redirected] of [
    [206,{}],[200,{"Content-Range":"bytes 1-4/8"}],[200,{"Cache-Control":"max-age=120, NO-STORE"}],
    [200,{"Cache-Control":'private="Set-Cookie"'}],[200,{},true],[200,{"Vary":"Cookie"}],[404,{}]
  ]) {
    const f=workerFixture(), path="./data/boot.json";
    await f.get(path);
    f.respond(()=>{
      const response=new Response("network-only",{status,headers});
      if(redirected) Object.defineProperty(response,"redirected",{value:true});
      return response;
    });
    assert.equal((await f.get(path)).status,status);
    f.offline();
    assert.equal((await f.get(path)).status,503);
  }
});

test("the public data helper passes through worker provenance without extending it to emergency checks",async()=>{
  const calls=[],window={addEventListener(){}};
  const document={addEventListener(){},getElementById:()=>null};
  vm.runInNewContext(readFileSync(new URL("../site/fetch.js",import.meta.url),"utf8"),{
    window,document,URL,location:new URL("https://site.test/SalishTides/map"),
    fetch:async (url,opts)=>{
      calls.push(opts.cache);
      return new Response("{}",{headers:opts.cache==="no-cache"?{"x-st-from-cache":"1"}:{}});
    }
  });
  assert.equal((await window.fetchOnce("./data/boot.json")).__fromCache,true);
  for(const path of ["./data/emergency.json","./data/shellfish.json","https://other.test/data/waters.json"]){
    assert.equal((await window.fetchOnce(path)).__fromCache,false);
  }
  assert.deepEqual(calls,["no-cache","no-store","no-store","no-store"]);
});
