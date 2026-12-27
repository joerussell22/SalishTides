// Neah Bay: the offshore white steps persist on a loaded satellite image with Chart off.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";
const src = fs.readFileSync(new URL("../site/app.js", import.meta.url), "utf8");
function fn(name) {
  const start = src.indexOf("  function " + name + "(");
  assert.ok(start >= 0, name);
  return src.slice(start, src.indexOf("\n  }", start) + 4);
}

test("satellite keeps land and freshwater imagery, marine fill below chart and roads", () => {
  const order = ["water", "landuse_residential", "boundary_3", "label_town"];
  const layers = { water: { paint: { "fill-color": "#112233" } } }, sources = {};
  const map = {
    getSource: id => sources[id], addSource(id, def) { sources[id] = def; },
    getLayer: id => order.includes(id), getStyle: () => true,
    addLayer(def, before) { order.splice(order.indexOf(before), 0, def.id); layers[def.id] = def; },
    getPaintProperty: (id, k) => layers[id].paint[k],
    setPaintProperty(id, k, v) { if (layers[id]) layers[id].paint[k] = v; },
    setLayoutProperty(id, k, v) { (layers[id].layout ||= {})[k] = v; },
    getLayoutProperty: (id, k) => layers[id]?.layout?.[k],
    moveLayer(id, before) { order.splice(order.indexOf(id), 1); order.splice(order.indexOf(before), 0, id); }
  };
  const sb = { map, mapBooted: false, SAT: "usgs", satOn: true, roadsAdded: false,
    isSatOn: () => sb.satOn, landMaskAnchor: () => "landuse_residential" };
  vm.runInNewContext(["ensureSat", "syncWaterMask", "applyMapTheme"].map(fn).join("\n"), sb);
  sb.ensureSat();
  assert.deepEqual(Object.keys(sources), []);
  sb.mapBooted = true;
  sb.ensureSat(); sb.ensureSat();
  assert.deepEqual(Object.keys(sources), ["sat"]);
  assert.deepEqual(order, ["water", "landuse_residential", "sat", "sat-sea", "boundary_3", "label_town"]);
  const sea = layers["sat-sea"];
  assert.equal(sea.source, "openmaptiles");
  assert.equal(sea["source-layer"], "water");
  assert.equal(JSON.stringify(sea.filter), '["==",["get","class"],"ocean"]');
  sb.syncWaterMask();
  assert.equal(sea.layout.visibility, "visible");
  for (const mode of ["light", "dark"]) {
    sb.applyMapTheme(mode);
    assert.equal(sea.paint["fill-color"], layers.water.paint["fill-color"]);
  }
  sb.satOn = false;
  sb.syncWaterMask();
  assert.equal(sea.layout.visibility, "none");
  sb.satOn = true;
  order.push("chart", "bands", "contours");
  sb.syncWaterMask();
  assert.equal(sea.layout.visibility, "visible");
  assert.deepEqual(order.slice(2, 8), ["sat", "sat-sea", "chart", "bands", "contours", "boundary_3"]);
});

test("a zero-byte cache fallback cannot become a solid 512px land tile", async () => {
  const handlers = {};
  let renders = 0;
  const sb = { landTileTpl: "tile/{z}/{x}/{y}", maplibregl: { addProtocol(k, v) { handlers[k] = v; } },
    renderLandTile() { renders++; return Promise.resolve("png"); },
    fetch: async () => ({ ok: true, status: 200, arrayBuffer: async () => new ArrayBuffer(0) }) };
  sb.window = sb;
  vm.runInNewContext(src.slice(src.indexOf("  if (window.maplibregl && typeof maplibregl.addProtocol"), src.indexOf("  function isSatOn()")), sb);
  for (const mode of ["light", "dark"]) {
    const r = await handlers["st-land"]({ url: "st-land://" + mode + "/9/79/177" });
    assert.equal(r.data.byteLength, 0);
  }
  assert.equal(renders, 0);
});
