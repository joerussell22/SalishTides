import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import trips from "../site/trip-pair.js";
import intent from "../site/map-intent.js";
import modes from "../site/map-modes.js";

const read = f => readFileSync(new URL("../site/"+f,import.meta.url),"utf8");
const base = "https://salish.test/SalishTides/";
const at = Date.parse("2027-01-06T07:25:14.138Z");
const date = "2027-01-03";
const first = {activity:"rivers",water:"fresh",access:"boat"};
const second = {activity:"all",water:"salt"};
const marine = {activity:"boat",water:"salt",access:"boat"};

function memory() {
  let text = null;
  return {
    ignore:false,
    getItem() { return text; },
    setItem(k,v) { if (!this.ignore) text = v; },
    removeItem() { if (!this.ignore) text = null; }
  };
}
function node() {
  return { dataset:{}, children:[], events:{}, setAttribute(k,v){this[k]=v;},
    addEventListener(k,fn){this.events[k]=fn;}, append(...list){this.children.push(...list);},
    set textContent(text) {this.children=[];this.value=text;},get textContent(){return this.value;},
    replaceChildren(...list){this.value="";this.children=list;} };
}
function recon(storage, lake = false) {
  let mode = first, row;
  const lesson = {dataset:{rbChapter:lake?"lakes":"salt"},after(r){row=r;}};
  const card = {dataset:lake ? {reconBrief:"lake", rbPlaceId:"water:ballinger-lake"} :
    {reconBrief:"hole",rbPlaceId:"hole:admiralty-bay"},
    querySelector:q => q.includes(".rb-reading") ? lesson : null};
  const document = {getElementById:id => id==="card" ? {querySelector:()=>card} : null,
    createElement:node, createTextNode: text => ({textContent:text})};
  const window = {document, localStorage:storage, SalishPlan:{get:()=>({date,...marine})},
    SalishModes:{get:()=>mode}, SalishMapIntent:intent,
    SalishTimeScrubber:{getState:()=>({isNow:false,targetMs:at})}};
  runInNewContext(read("trip-pair.js"), {window, URL, URLSearchParams,
    MutationObserver:class { observe(){} },
    fetch: async url => ({ok:true,json:async()=>JSON.parse(read(url))})});
  return async (slot, selected) => {
    mode = selected;
    const button = row.children.find(c => c.dataset.tripSave===slot);
    const pending = button.events.click();
    mode = {activity:"all"};
    await pending;
    assert.equal(button.disabled,false);
    return row.children.at(-1);
  };
}
function chartReturn(db, url) {
  const location = new URL(url,base);
  const document = {getElementById(){},querySelector(){},querySelectorAll(){return [];}};
  const history = {state:{}};
  const window = {document,location,history,localStorage:db,addEventListener(){}};
  const vm = {window, document, history, location, URL, URLSearchParams};
  runInNewContext(read("trip-pair.js"),vm);
  const shared = read("nav.js");
  runInNewContext(shared.slice(shared.indexOf("// Shared trip context.")),vm);
  return window.SalishPlan.url("./map");
}
test("a real Recon save snapshots independent chart filters for each slot before the catalog resolves", async () => {
  const db = memory();
  await recon(db,true)("primary",first);
  const hole = recon(db);
  await hole("backup",second);
  const pair = trips.load(db);
  assert.equal(pair.primary.lesson,"lakes");
  assert.match(pair.primary.access.address,/Lakeview Drive/);
  assert.equal(pair.backup.lesson,"salt");
  for(const [trip,choice] of [[pair.primary,first],[pair.backup,second]]) {
    assert.deepEqual(trip.filters,choice);
    for(const dest of [trips.chartUrl(trip),trips.lessonUrl(trip),chartReturn(db,trips.lessonUrl(trip))]) {
      const url = new URL(dest,base);
      assert.equal(url.searchParams.get("date"),date);
      assert.equal(url.searchParams.get("at"),String(at));
      assert.equal(url.searchParams.get("spot"),trip.kind+":"+trip.id);
      assert.equal(trips.current(url.search,db).id,trip.id);
      assert.deepEqual(modes.readState(url.search,"boat",marine),{...choice,view:"live",fromUrl:true});
      assert.doesNotMatch(url.search,/address|Lakeview|latitude|longitude/);
    }
  }
  await hole("primary",marine);
  const boat = trips.load(db).primary;
  assert.equal(boat.lesson,"coast");
  assert.match(trips.lessonUrl(boat),/#ch-coast$/);
  assert.equal(trips.current(new URL(trips.lessonUrl(boat),base).search,db).lesson,"coast");
  assert.equal(trips.current(new URL(trips.lessonUrl(pair.backup),base).search,db).lesson,"salt");
  const altered = new URL(trips.lessonUrl(boat),base);
  altered.searchParams.set("water","fresh");
  assert.equal(trips.current(altered.search,db),null);
  await hole("primary",{activity:"all"});
  const query = new URL(trips.chartUrl(trips.load(db).primary),base).search;
  assert.deepEqual(modes.readState(query,"boat",marine),{activity:"all",view:"live",fromUrl:true});
});
test("silent storage refusals never report saved or removed for either slot", async () => {
  const db = memory(), save = recon(db);
  for(const [slot,choice] of [["primary",marine],["backup",second]]) {
    db.ignore = true;
    const status = await save(slot,choice);
    assert.match(status.textContent,/Couldn[’']t save/);
    assert.equal(status.children.length,0);
    assert.equal(trips.load(db)[slot], null);
    db.ignore = false;
    await save(slot,choice);
    assert.deepEqual(trips.load(db)[slot].filters,choice);
  }
  // Mixed freshwater filters on a saltwater hole are reconciled (never saved as water=fresh)
  await save("backup",first);
  assert.deepEqual(trips.load(db).backup.filters,marine);
  const controls = {tripPair:node(),tripChoices:node(),tripNotice:node()};
  const document = {getElementById:id=>controls[id],createElement:node};
  const window = {document,localStorage:db,addEventListener(){}};
  runInNewContext(read("trip-pair.js"),{window,URL,URLSearchParams});
  for (const [i,slot] of [[0,"primary"],[1,"backup"]]) {
    const before = db.getItem();
    db.ignore = true;
    const remove = controls.tripChoices.children[i].children.at(-1).children.at(-1);
    remove.events.click();
    assert.match(controls.tripNotice.textContent,/couldn[’']t remove/);
    assert.equal(db.getItem(),before);
    assert.throws(()=>trips.update(db,slot,null),/did not persist/);
    db.ignore = false;
    trips.update(db,slot,null);
    assert.equal(trips.load(db)[slot],null);
  }
  assert.equal(db.getItem(),null);
});
