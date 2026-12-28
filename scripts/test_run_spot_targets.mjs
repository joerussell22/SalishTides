import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";

const read = name => readFileSync(new URL("../site/" + name, import.meta.url), "utf8");
const { spots } = JSON.parse(read("data/hotspots.json"));
const { runs } = JSON.parse(read("data/runs.json"));
const run = id => runs.find(r => r.id === id);
const source = read("hotspots.js");
const section = (start, end) => source.slice(source.indexOf(start), source.indexOf(end, source.indexOf(start)));

function setup() {
  const layers = {}, sources = {}, states = [], moves = [], cards = [];
  const map = {
    getSource: id => sources[id], addSource: (id, s) => sources[id] = s,
    getStyle: () => ({ layers: [] }), getLayer: id => layers[id],
    addLayer: layer => layers[layer.id] = layer,
    setFeatureState: (feature, state) => states.push([feature.id, state.emphasis]),
    setPaintProperty: (id,k,v) => layers[id].paint[k] = v,
    setLayoutProperty: (id,k,v) => (layers[id].layout ??= {})[k] = v,
    easeTo: opts => moves.push(opts), stop() {}
  };
  const plan = { activity: "boat" };
  const window = {
    __pmtilesProtocol: {}, addEventListener() {}, SalishOpenCard() {},
    SalishRecon: { open: spec => cards.push(spec.spot_id) },
    SalishIntent: { read: () => ({plan}) }
  };
  const box = { checked: false, dispatchEvent() { window.SalishDepth.setVisible(box.checked); } };
  const document = { documentElement: { dataset: { theme:"light" } }, querySelector: () => box };
  const ctx = { window, document, Event, map, data: {spots}, byId: Object.fromEntries(spots.map(s => [s.spot_id,s])),
    SEL: "hs-sel", load: () => Promise.resolve(), reconSpec: h => h, openId: null, top: h => h.__parent || h };
  vm.createContext(ctx);
  vm.runInContext(read("depth.js"),ctx);
  const depth = window.SalishDepth;
  depth.add(map);
  vm.runInContext(section("  function runTarget(", "  // ---------- map ----------") +
    section("  function circle(", "  // Bounds of a hole") +
    section("  function fpKind(", "  // Every hole's area"), ctx);
  return {ctx, depth, box, plan, states, moves, cards, sources};
}

test("Named spots join sourced MLLW ranges to the exact run, species and marine unit", () => {
  const { ctx, plan } = setup();
  const ocean = run("coho-ocean");
  const jeff = spots.find(h => h.spot_id === "jefferson-head");
  assert.deepEqual(ctx.runTargets(ocean).map(s => s.id).sort(), ["jefferson-head","point-no-point","possession-point"]);
  assert.equal(ctx.runTarget(jeff, {...ocean, units:["ma:1"]}), null);
  assert.equal(ctx.runTarget(jeff, {...ocean, species:"pink"}), null);
  assert.equal(ctx.runTarget(jeff, {...ocean, id:"coho-resident"}), null);
  assert.equal(ctx.runTarget({...jeff,depth_source:null},ocean), null);
  assert.equal(ctx.runTarget({...jeff,prime_depth_band_ft_mllw:null, depth_m:[90,120]},ocean), null);
  assert.equal(ctx.runTargets(run("pink-rivers")).length, 0);
  for(const activity of ["rivers","crab","clam","shore"]) {
    plan.activity = activity;
    assert.equal(ctx.runTarget(jeff,ocean),null,activity);
  }
  const ui = read("runs.js");
  assert.match(ui, /Named Spots/);
  assert.match(ui, /button\.textContent = "Highlight Target Depth Contours"/);
  assert.match(ui, /H\.open\(spot\.id, wanted, r\)/);
});

test("Unsupported survey ranges cannot activate a target or fabricate a line", () => {
  const {depth,box} = setup();
  for(const bad of [null, ["90","120"], [NaN,120], [-30,90], [150,90], [310,500], [31,59], [30,40,50]]) {
    assert.equal(depth.showTargetFtMLLW(bad),false);
  }
  assert.equal(box.checked,false);
  assert.deepEqual([...depth.targetRangeFtMLLW([200,600])],[200,300]);
  assert.deepEqual([...depth.targetRangeFtMLLW([90,90])],[90,90]);
});

test("One tap opens the hole with survey lines and the latest selection wins without source rewrites", async () => {
  const {ctx,depth,box,states,moves,cards,sources} = setup();
  const ocean = run("coho-ocean");
  assert.ok(await ctx.open("jefferson-head", () => true, ocean));
  assert.deepEqual(states,[["jefferson-head",2]]);
  assert.equal(box.checked,true);
  assert.equal(depth.state.visible,true);
  assert.deepEqual([depth.state.min,depth.state.max],[90,120]);
  assert.equal(moves[0].zoom,12);
  const original = sources["hs-sel"];
  assert.equal(original.promoteId,"spot_id");
  const ids = original.data.features.map(f=>f.properties.spot_id);
  assert.equal(new Set(ids).size, ids.length);
  const results = await Promise.all(["point-no-point","possession-point"].map(id=>ctx.open(id,()=>true,ocean)));
  assert.deepEqual(results,[false,true]);
  assert.deepEqual(cards,["jefferson-head","possession-point"]);
  assert.deepEqual(states.slice(1),[["jefferson-head",0],["possession-point",2],["group:possession-point",1]]);
  assert.equal(moves.length,2);
  await ctx.open("point-no-point",()=>false,ocean);
  assert.equal(moves.length,2);
  assert.equal(sources["hs-sel"],original);
  ctx.select(null);
  assert.deepEqual(states.slice(-2),[["possession-point",0],["group:possession-point",0]]);
});
