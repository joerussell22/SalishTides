// #1414 / 8159688442. Exercise the real stocking projection and search provider.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";

const source = file => readFileSync(new URL("../site/" + file, import.meta.url), "utf8");
const hook = "window.SalishSearch = {";
const discover = source("discover.js");
assert.ok(discover.includes(hook));
const harness = new vm.Script(discover.replace(hook,
  "window.loadLists = loadLists; window.stock = providers.find(p => p.rank === 35); " + hook));

function water(id, name, county, kind, date, count = 100) {
  return {id,name,county,kind,plants:[{date,count,species:"Trout"}]};
}
async function search(waters) {
  const opened = [];
  const window = {
    addEventListener(){}, SalishTime:{now:()=>Date.parse("2026-12-28T18:00:00Z"), onChange(){}},
    fetchOnce:async url=>url.endsWith("stocking.json") ? {status:"ok",generated_utc:"2026-12-28T18:00:00Z",waters} : null
  };
  const document = {
    readyState:"loading", addEventListener(){}, getElementById:()=>null, querySelector:()=>null, querySelectorAll:()=>[]
  };
  const ctx = vm.createContext({
    window, document, location:{href:""}, localStorage:{getItem:()=>null},
    requestAnimationFrame(){}, fetch:async()=>({ok:false})
  });
  vm.runInContext(source("stocking.js"),ctx);
  window.SalishStocking.openWater = id => opened.push(id);
  harness.runInContext(ctx);
  window.loadLists();
  await window.SalishStocking.ready;
  await new Promise(resolve=>setImmediate(resolve));
  assert.equal(window.stock.name,"Stocked waters");
  return {find:q=>window.stock.search(q),opened};
}

test("Cowlitz River is a river even though recent() sorts it ahead of a lake",async()=>{
  const {find,opened}=await search([
    water("w1","Lake Stevens","Snohomish","lake","2026-12-26"),
    water("w0","Cowlitz River","Lewis","river","2026-12-28")
  ]);
  const river=find("cowlitz")[0], lake=find("lake stevens")[0];
  assert.equal(river.sub,"Stocked river · Lewis County · Planted today");
  assert.equal(lake.sub,"Stocked lake · Snohomish County · Planted 2 days ago");
  river.action(); lake.action();
  assert.deepEqual(opened,["w0","w1"]);
});

test("same-name waters keep their own kind, unknown types stay neutral, old or future plants stay excluded",async()=>{
  const {find}=await search([
    water("w9","Green","King","river","2026-12-27"),
    water("w3","Green","Pierce","lake","2026-12-26"),
    water("w4","Lake Outlet","King",undefined,"2026-12-28"),
    water("w5","Marsh","King","pond","2026-12-28"),
    water("w6","Future","King","lake","2026-12-29"),
    water("w7","Old","King","lake","2026-05-01")
  ]);
  const green=find("green");
  assert.equal(green.length,2);
  assert.equal(green[0].sub,"Stocked river · King County · Planted 1 day ago");
  assert.equal(green[1].sub,"Stocked lake · Pierce County · Planted 2 days ago");
  for (const name of ["lake outlet","marsh"]) assert.match(find(name)[0].sub,/^Stocked water ·/);
  for (const name of ["old","future"]) assert.equal(find(name).length,0);
});
