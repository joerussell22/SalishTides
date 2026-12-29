import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";
import test from "node:test";

const read = path => fs.readFileSync(new URL("../" + path, import.meta.url), "utf8");
const {lakes} = JSON.parse(read("data/lake_camping.json"));
const profiles = fs.readdirSync(new URL("../data/lake_recon/",import.meta.url))
  .filter(x=>x.endsWith(".json")).map(x=>x.slice(0,-5)).sort();
const ctx = {window:{}};
vm.runInNewContext(read("site/lake-camping.js"),ctx);
vm.runInNewContext(read("site/lake-trips.js"),ctx);
const guide = ctx.window.SalishLakeTrips;
test("All lake profiles and lake cards agree on nearby camping and official links",()=>{
  assert.deepEqual(Object.keys(lakes).sort(),profiles);
  assert.deepEqual(Object.keys(ctx.window.SalishCampData).sort(),profiles);
  const nav = read("site/map.html");
  assert.ok(nav.includes('src="./lake-camping.js"') && nav.indexOf("lake-camping.js")<nav.indexOf("lake-trips.js"));
  assert.ok(read("site/sw.js").includes('"./lake-camping.js"'));
  assert.ok(read("site/recon.js").includes("SalishLakeTrips.camping("));
  for(const {id,type} of JSON.parse(read("site/data/waters.json")).waters) {
    if(type==="lake") assert.match(guide.camping(id),/Nearby camping/,id);
  }
  for (const id of profiles) {
    const html = read("site/lakes/"+id+"/index.html"), card = guide.camping(id);
    assert.ok(html.includes('href="#camping"') && html.includes('id="camping"'),id);
    const shared = ctx.window.SalishCampData[id].html;
    assert.ok(card.includes(shared) && html.includes(shared),id);
    assert.doesNotMatch(shared,/<script|onclick=|javascript:|^http:|utm_source=/i);
    const refs = Array.from(shared.matchAll(/href="([^"]+)" target="_blank" rel="noopener noreferrer"/g),m=>m[1].replaceAll("&amp;","&"));
    const expected = lakes[id].flatMap(s=>[s.url,s.booking].filter(Boolean));
    assert.deepEqual(refs,expected,id);
    for (const url of refs) assert.equal(new URL(url).protocol,"https:",id);
    if (!lakes[id].length) assert.match(shared,/haven’t verified/,id);
  }
  for(const id of ["constructor","__proto__","<script>","unknown","green-river"]) assert.equal(guide.camping(id),"");
});
