// Run again against a built static preview by setting PREVIEW_SITE to its site directory.
// No network, browser, clipboard or operating-system share API is used.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { fileURLToPath } from "node:url";

const site = process.env.PREVIEW_SITE || fileURLToPath(new URL("../site", import.meta.url));
const src = file => fs.readFileSync(path.join(site, file), "utf8");
const data = file => JSON.parse(src("data/" + file));
const hotspots = data("hotspots.json"), spots = hotspots.spots.flatMap(g => [g, ...g.sub_holes]);
const waters = data("waters.json").waters, places = data("places.geojson");
const areas = data("marine_areas.geojson"), events = data("derbies/derbies.json");
const base = "https://preview.example.invalid/nested/site/";
const secret = "SIMULATED_PRIVATE_DATA";
const dirty = base + "map.html?token=" + secret + "&spot=not-selected#gps=10.2000,10.8000";
const expected = id => base + "map.html?kind=hole&spot=" + id;
const settle = () => new Promise(resolve => setImmediate(resolve));
function node() {
  return { attrs: {}, events: {}, textContent: "", hidden: false,
    setAttribute(k,v) { this.attrs[k] = v; }, getAttribute(k) { return this.attrs[k]; },
    removeAttribute(k) { delete this.attrs[k]; }, addEventListener(k, fn) { this.events[k] = fn; } };
}
function sandbox() {
  const writes = [], sent = [], els = {};
  const document = { currentScript: { src: base + "public-share.js?v=2" }, head: { appendChild() {} },
    createElement: node, getElementById: k => els[k] || null };
  const location = new URL(dirty);
  const navigator = { share: async p => sent.push(p), clipboard: { writeText: async t => writes.push(t) } };
  const window = { document, location, navigator, handlers: {}, addEventListener(k,f) { this.handlers[k] = f; },
    SalishHotspots: { list: () => hotspots.spots }, SalishWaters: { waters: () => waters },
    fetchOnce: async k => k === "./data/places.geojson" ? places : null };
  const ctx = vm.createContext({ window, document, location, navigator, URL, URLSearchParams, clearTimeout() {},
    setTimeout() {}, localStorage: { getItem: () => secret, setItem: () => assert.fail("waypoint write") } });
  for (const file of ["public-share.js","recon.js","community.js"]) vm.runInContext(src(file),ctx);
  return { window, navigator, document, location, writes, sent, els, ctx };
}
function card(env, spec) {
  const root = node(), host = node(), output = node(), share = node(), copy = node();
  copy.setAttribute("data-rb-ddm", secret);
  const buttons = { "[data-rb-share]":share, "[data-rb-ddm]":copy };
  root.querySelector = k => buttons[k] || (k === "[data-rb-fb]" ? output : null);
  host.querySelector = k => k === "[data-recon-brief]" ? root : null;
  env.window.SalishRecon.wire(host, spec);
  const hit = button => root.events.click({ target: { closest: k => buttons[k] === button ? button : null } });
  return { host, share, copy, output, send: () => hit(share), coordinates: () => hit(copy) };
}
const spec = r => ({ kind:"hole", id:"hole:" + r.spot_id, name:secret, summary:secret, notes:secret });
test("static pages load the guard before cards and Dock, with no address-bar fallback", () => {
  for (const [file, client] of [["map.html","loader.js"],["community.html","community.js"]]) {
    const page = src(file), start = page.indexOf("./public-share.js");
    assert.ok(start >= 0 && start < page.indexOf("./" + client));
  }
  for (const file of ["recon.js","community.js","public-share.js"]) {
    assert.doesNotMatch(src(file), /location\.href|copy link from address bar/i);
  }
});
test("every marine group and sub-hole shares only its public ID and title and resolves after a reload", () => {
  const env = sandbox(), module = { exports: {} };
  vm.runInNewContext(src("map-intent.js"), { module, URLSearchParams });
  for (const r of spots) {
    const target = card(env, spec(r));
    assert.equal(target.share.disabled, false);
    target.send();
    const out = env.sent.at(-1);
    assert.equal(out.url, expected(r.spot_id));
    assert.equal(out.title, r.name);
    assert.ok(!JSON.stringify(out).includes(secret));
    const recipient = module.exports.create();
    const visit = recipient.begin(new URL(out.url).search);
    assert.equal(recipient.resolve(visit, spots.map(s => ({kind:"hole", id:s.spot_id}))).id, r.spot_id);
  }
  assert.equal(env.sent.length, spots.length);
  assert.equal(env.location.href, dirty);
  assert.equal(env.writes.length,0);
});
test("absent, malformed, ambiguous, private and stale card data fail closed", () => {
  const env = sandbox(), r = spots[0], valid = spec(r);
  for (const extra of [{private:true}, {public:false}, {kind:"waypoint"}, {is_marine:false},
    {id:"hole:invented-place"}, {id:"water:"+r.spot_id}, {id:valid.id+"#gps"}, {id:valid.id+"?private=1"},
    {id:"hole:47.111,-122.111"}, {id:"hole:wp-saved"}, {id:null}, {id:valid.id.toUpperCase()}]) {
    card(env,{...valid,...extra}).send();
  }
  const stale = card(env, valid);
  stale.host.querySelector = () => null;
  stale.send();
  const parent = hotspots.spots.find(g => g.sub_holes.length);
  env.window.SalishHotspots.list = () => [{...parent,private:true}];
  card(env,spec(parent.sub_holes[0])).send();
  for (const list of [null, () => [], () => [r,r], () => [r,{...r,private:true}], () => [{...r,private:true}],
      () => [{...r,public:false}], () => { throw Error("unavailable"); }]) {
    env.window.SalishHotspots.list = list;
    card(env,valid).send();
  }
  assert.equal(env.sent.length+env.writes.length,0);
});
test("native cancellation, denial and unavailable clipboard never retry with private text", async () => {
  const env = sandbox(), r = spots[0], target = card(env,spec(r));
  env.navigator.share = async () => { throw Object.assign(Error(), {name:"AbortError"}); };
  target.send(); await settle();
  env.navigator.share = () => { throw Error("denied"); };
  target.send(); await settle();
  assert.equal(env.writes.length,0);
  delete env.navigator.share;
  target.send();
  assert.deepEqual(env.writes,[expected(r.spot_id)]);
  env.navigator.clipboard.writeText = async () => { throw Error("denied"); };
  target.send(); await settle();
  assert.equal(target.output.textContent,expected(r.spot_id));
  delete env.navigator.clipboard;
  target.send();
  assert.equal(target.output.textContent,expected(r.spot_id));
});
test("explicit Copy location reads public catalogue geometry only, regardless of button content", async () => {
  const env = sandbox();
  const lake = waters.find(w => w.type === "lake" && w.lat);
  const pier = places.features.find(f => f.properties.kind === "pier" && !/private/i.test(f.properties.owner));
  const p = pier.properties;
  for (const row of [
    {...spec(spots[0]),lat:spots[0].lat,lon:spots[0].lon},
    {id:"water:"+lake.id,kind:"lake",lat:lake.lat,lon:lake.lon},
    {id:"pier:"+p.name,name:p.name,kind:"pier", lat:pier.geometry.coordinates[1],lon:pier.geometry.coordinates[0]}
  ]) {
    const target = card(env,row);
    await settle(); target.coordinates();
    assert.equal(env.writes.at(-1),env.window.SalishRecon.formatDDM(row.lat,row.lon));
    const invalid = card(env,{...row,lat:0.12});
    await settle(); invalid.coordinates();
    assert.equal(invalid.copy.disabled,true);
  }
  assert.equal(env.writes.length,3);
  assert.ok(!env.writes.join(" ").includes(secret));
});
test("Dock social, SMS, email and Copy link use only the verified selection, even after pageshow",async () => {
  const env = sandbox(), dock = env.window.SalishDock, guard = env.window.SalishPublicShare;
  const catalog = guard.dockCatalog(hotspots,areas,events), first = hotspots.spots[0];
  for (const item of Object.values(catalog)) {
    const payload = dock.buildSharePayload(item,dirty);
    assert.equal(payload.url,new URL(item.relHref,base).href);
    assert.equal(payload.blocked,false);
    assert.ok(!JSON.stringify(payload).includes(secret));
    assert.equal(Object.keys(payload.links).length,5);
    assert.ok(fs.existsSync(path.join(site,item.relHref,"index.html")));
  }
  const blocked = guard.dockCatalog({spots:[first,{...first,private:true}]},null,[{id:"private",name:secret}]);
  assert.deepEqual(Object.keys(blocked),[]);
  const ids = ["sharePicker","copyShareLinkBtn","shareUrlPreview","shareOpenLocal","shareActionMsg",
    "shareX","shareFb","shareWa","shareSms","shareEmail","digestList","reportsPanel","dirGrid"];
  ids.forEach(k=>env.els[k]=node());
  env.ctx.fetch = async file => ({ok:true,json:async()=>data(file.slice(7))});
  dock.init(); await settle();
  const {sharePicker:picker,copyShareLinkBtn:copy,shareUrlPreview:preview}=env.els;
  assert.equal(copy.disabled,true);
  picker.value="spot:"+first.spot_id;
  picker.events.change();
  const url=base+"spots/"+first.spot_id+"/";
  assert.equal(preview.textContent,url);
  copy.events.click();
  assert.deepEqual(env.writes,[url]);
  for (const k of ids.slice(5,10)) {
    const link = env.els[k].attrs.href;
    assert.ok(decodeURIComponent(link).includes(url));
    assert.ok(!link.includes(secret));
  }
  picker.value="spot:"+secret;
  env.window.handlers.pageshow();
  copy.events.click();
  assert.deepEqual(env.writes,[url]);
  assert.equal(copy.disabled,true);
  for (const k of ids.slice(5,10)) assert.equal(env.els[k].attrs.href,undefined);
});
