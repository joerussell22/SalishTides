import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";

const ROOT = path.resolve(import.meta.dirname, "..");
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), "utf8");

const LIGHT_RAMP = [
  "#B9D3CE", "#A6C7C2", "#8FB8B3", "#76A7A3",
  "#5D948F", "#47807B", "#356B68", "#255755"
];
const DARK_RAMP = [
  "#1E5C5C", "#1A5153", "#17464A", "#133C42",
  "#10333A", "#0C2A31", "#092329", "#071C22"
];
const EXPECTED_BANDS = [
  [0, 30], [30, 60], [60, 90], [90, 120],
  [120, 200], [200, 300], [300, 400], [400, null]
];

function createEnv({ theme = "light", bandsChecked = false, depthChecked = true } = {}) {
  const layers = new Map();
  const sources = new Map();
  const listeners = new Map();
  const order = [];
  const boxes = {
    bands: { checked: bandsChecked, dispatchEvent() { window.SalishDepth.setVisible(this.checked); } },
    depth: { checked: depthChecked, dispatchEvent() { window.SalishDepth.setDepth(this.checked); } }
  };
  const map = {
    getStyle: () => ({ layers: order.map((id) => layers.get(id)) }),
    addSource(id, spec) { sources.set(id, spec); },
    getSource: (id) => sources.get(id) || null,
    addLayer(spec, beforeId) {
      const layer = {
        ...spec,
        paint: { ...(spec.paint || {}) },
        layout: { ...(spec.layout || {}) }
      };
      layers.set(spec.id, layer);
      const idx = beforeId ? order.indexOf(beforeId) : -1;
      if (idx >= 0) order.splice(idx, 0, spec.id);
      else order.push(spec.id);
    },
    getLayer: (id) => layers.get(id) || null,
    setPaintProperty(id, k, v) { layers.get(id).paint[k] = v; },
    setLayoutProperty(id, k, v) { layers.get(id).layout[k] = v; },
    getLayoutProperty(id, k) { return layers.get(id)?.layout?.[k]; },
    setFilter(id, f) { layers.get(id).filter = f; },
    moveLayer(id, beforeId) {
      const from = order.indexOf(id);
      if (from < 0) return;
      order.splice(from, 1);
      const to = beforeId ? order.indexOf(beforeId) : -1;
      if (to >= 0) order.splice(to, 0, id);
      else order.push(id);
    }
  };
  const window = {
    __pmtilesProtocol: {},
    requestIdleCallback: (cb) => cb(),
    addEventListener(name, cb) {
      if (!listeners.has(name)) listeners.set(name, []);
      listeners.get(name).push(cb);
    },
    dispatchTheme(next) {
      document.documentElement.dataset.theme = next;
      for (const fn of listeners.get("salish:theme") || []) fn({ detail: { theme: next } });
    }
  };
  const document = {
    documentElement: { dataset: { theme } },
    querySelector(sel) {
      if (sel === 'input[data-layer="bands"]') return boxes.bands;
      if (sel === 'input[data-layer="depth"]') return boxes.depth;
      return null;
    }
  };
  vm.runInNewContext(read("site/depth.js"), { window, document, Event });
  return { window, document, map, layers, sources, order, boxes, D: window.SalishDepth };
}

function evalFillRamp(expr) {
  assert.equal(expr[0], "match");
  assert.deepEqual(Array.from(expr[1]), ["get", "min_ft"]);
  const map = new Map();
  for (let i = 2; i < expr.length - 1; i += 2) {
    map.set(expr[i], expr[i + 1]);
  }
  return { map, fallback: expr[expr.length - 1] };
}

function evalBandFilter(expr, min_ft, max_ft) {
  if (!Array.isArray(expr)) return !!expr;
  const [op, a, b] = expr;
  const val = (x) => (Array.isArray(x) && x[0] === "get" ? (x[1] === "min_ft" ? min_ft : max_ft) : x);
  if (op === "all") return expr.slice(1).every((sub) => evalBandFilter(sub, min_ft, max_ft));
  if (op === "==") return val(a) === val(b);
  if (op === "<") return val(a) < val(b);
  if (op === "<=") return val(a) <= val(b);
  if (op === ">") return val(a) > val(b);
  if (op === ">=") return val(a) >= val(b);
  throw new Error("Unsupported op: " + op);
}

test("True PMTiles bands & contours layers mount with exact layer order and hairline widths", () => {
  const { D, map, layers, sources, order } = createEnv({ theme: "light" });
  D.add(map);

  assert.equal(sources.get("depth").type, "vector");
  assert.equal(sources.get("depth").url, "pmtiles://./tiles/depth_bands.pmtiles");

  const bands = layers.get("depth-bands");
  const target = layers.get("depth-target");
  const targetEdge = layers.get("depth-target-edge");
  const minor = layers.get("contours-minor");
  const major = layers.get("contours");
  const labels = layers.get("contours-label");

  assert.ok(bands && target && targetEdge && minor && major && labels, "all depth layers mounted");
  assert.equal(bands.type, "fill");
  assert.equal(bands["source-layer"], "bands");
  assert.equal(bands.minzoom, 8);
  assert.equal(target.type, "fill");
  assert.equal(target["source-layer"], "bands");
  assert.equal(targetEdge.type, "line");
  assert.equal(targetEdge["source-layer"], "bands");
  assert.equal(minor["source-layer"], "contours");
  assert.equal(major["source-layer"], "contours");

  // Stacking order: fills < target highlight < minor contours < major contours < italic labels
  assert.ok(order.indexOf("depth-bands") < order.indexOf("depth-target"));
  assert.ok(order.indexOf("depth-target") < order.indexOf("depth-target-edge"));
  assert.ok(order.indexOf("depth-target-edge") < order.indexOf("contours-minor"));
  assert.ok(order.indexOf("contours-minor") < order.indexOf("contours"));
  assert.ok(order.indexOf("contours") < order.indexOf("contours-label"));

  // Hairline widths: 1.0px major (60/120/300 ft), 0.7px minor
  assert.equal(major.paint["line-width"], 1.0);
  assert.equal(minor.paint["line-width"], 0.7);
  assert.equal(major.paint["line-dasharray"], undefined);
  assert.equal(minor.paint["line-dasharray"], undefined);

  // Italic MLLW ft labels from zoom 11
  assert.equal(labels.minzoom, 11);
  assert.deepEqual(Array.from(labels.layout["text-font"]), ["Noto Sans Italic"]);
  assert.deepEqual(JSON.parse(JSON.stringify(labels.layout["text-field"])), ["concat", ["to-string", ["get", "depth_ft"]], " ft"]);
});

test("Exact 8-step Paper/Cover NOAA ramp matches getLegend() in both themes", () => {
  const { D, map, layers, window } = createEnv({ theme: "light" });
  D.add(map);

  for (const [theme, expectedRamp, expectedOpacity] of [
    ["light", LIGHT_RAMP, 0.95],
    ["dark", DARK_RAMP, 1]
  ]) {
    window.dispatchTheme(theme);
    const fillExpr = layers.get("depth-bands").paint["fill-color"];
    const { map: colorMap, fallback } = evalFillRamp(fillExpr);
    assert.equal(layers.get("depth-bands").paint["fill-opacity"], expectedOpacity);

    const legend = D.getLegend();
    assert.equal(legend.theme, theme);
    assert.equal(legend.unit, "ft MLLW");
    assert.equal(legend.activeTarget, null);
    assert.equal(legend.bands.length, 8);

    for (let i = 0; i < EXPECTED_BANDS.length; i++) {
      const [min, max] = EXPECTED_BANDS[i];
      const expectedColor = expectedRamp[i];
      assert.equal(legend.bands[i].min, min);
      assert.equal(legend.bands[i].max, max);
      assert.equal(legend.bands[i].color, expectedColor);
      assert.ok(legend.bands[i].label.includes("ft"));
      if (i < EXPECTED_BANDS.length - 1) {
        assert.equal(colorMap.get(min), expectedColor, `${theme} band ${min}-${max}`);
      } else {
        assert.equal(fallback, expectedColor, `${theme} band 400+`);
      }
    }
  }
});

test("setTargetBand() highlights matching MLLW band(s) in warm brass and clearTargetBand() clears cleanly", () => {
  const { D, map, layers, window } = createEnv({ theme: "light" });
  D.add(map);

  assert.equal(layers.get("depth-target").layout.visibility, "none");
  assert.equal(layers.get("depth-target-edge").layout.visibility, "none");

  assert.equal(D.setTargetBand([90, 150]), true);
  assert.equal(layers.get("depth-target").layout.visibility, "visible");
  assert.equal(layers.get("depth-target-edge").layout.visibility, "visible");
  assert.equal(layers.get("depth-target").paint["fill-color"], "#C9A441");
  assert.equal(layers.get("depth-target-edge").paint["line-color"], "#8A6A12");

  const filter = layers.get("depth-target").filter;
  const tileBands = EXPECTED_BANDS.map(([min, max]) => [min, max == null ? 9999 : max]);
  const hits = tileBands.filter(([min, max]) => evalBandFilter(filter, min, max));
  assert.deepEqual(hits, [[90, 120], [120, 200]]);

  let leg = D.getLegend();
  assert.equal(leg.activeTarget.min, 90);
  assert.equal(leg.activeTarget.max, 150);
  assert.equal(leg.activeTarget.color, "#C9A441");
  assert.equal(leg.activeTarget.label, "90–150 ft MLLW");

  // Dark theme switches brass highlight cleanly
  window.dispatchTheme("dark");
  assert.equal(layers.get("depth-target").paint["fill-color"], "#D9B44A");
  assert.equal(layers.get("depth-target-edge").paint["line-color"], "#D9B44A");
  assert.equal(D.getLegend().activeTarget.color, "#D9B44A");

  // Open-ended deep band [400, null]
  assert.equal(D.setTargetBand([400, null]), true);
  const deepHits = tileBands.filter(([min, max]) => evalBandFilter(layers.get("depth-target").filter, min, max));
  assert.deepEqual(deepHits, [[400, 9999]]);
  assert.equal(D.getLegend().activeTarget.label, "400+ ft MLLW");

  // Clear completely removes brass highlight and restores base hairline widths
  assert.equal(D.clearTargetBand(), true);
  assert.equal(layers.get("depth-target").layout.visibility, "none");
  assert.equal(layers.get("depth-target-edge").layout.visibility, "none");
  assert.equal(layers.get("depth-target-edge").paint["line-opacity"], 0);
  assert.equal(layers.get("contours").paint["line-width"], 1.0);
  assert.equal(layers.get("contours-minor").paint["line-width"], 0.7);
  assert.equal(D.getLegend().activeTarget, null);
  assert.deepEqual(tileBands.filter(([min, max]) => evalBandFilter(layers.get("depth-target").filter, min, max)), []);

  // Invalid target clears rather than throwing or fabricating a highlight
  assert.equal(D.setTargetBand([90, 120]), true);
  assert.equal(D.setTargetBand(null), false);
  assert.equal(D.getLegend().activeTarget, null);
});

test("Backward-compatible SalishDepth API works with spots, species, and layer toggles", () => {
  const { D, map, layers, boxes } = createEnv({ theme: "dark", bandsChecked: false, depthChecked: false });
  D.add(map);

  for (const fn of ["targetRangeFtMLLW", "showTargetFtMLLW", "add", "highlight", "highlightRanges", "clear", "setVisible", "setDepth", "setTargetBand", "clearTargetBand", "getLegend"]) {
    assert.equal(typeof D[fn], "function", `${fn} exported`);
  }
  assert.equal(layers.size, 0, "lazy: does not mount PMTiles while both toggles and targetBand are off");

  assert.equal(D.showTargetFtMLLW([31, 59]), false);
  assert.equal(D.showTargetFtMLLW([90, 120]), true);
  assert.equal(boxes.bands.checked, true);
  assert.equal(D.state.visible, true);
  assert.equal(D.state.min, 90);
  assert.equal(D.state.max, 120);

  D.highlightRanges([[30, 60], [120, 150]]);
  assert.equal(D.state.min, 30);
  assert.equal(D.state.max, 150);

  D.clear();
  assert.equal(D.state.ranges, null);
  D.setVisible(false);
  D.setDepth(false);
  assert.equal(layers.get("depth-bands").layout.visibility, "none");
  assert.equal(layers.get("contours").layout.visibility, "none");

  // Setting a target band mounts and displays depth even when depth checkbox starts off
  assert.equal(D.setTargetBand([60, 90]), true);
  assert.equal(layers.get("depth-bands").layout.visibility, "visible");
  assert.equal(layers.get("depth-target").layout.visibility, "visible");
  D.clearTargetBand();
  assert.equal(layers.get("depth-bands").layout.visibility, "none");
});

test("site/overlays.js orders depth bands & target layers beneath Marine Areas and Shellfish closures", () => {
  const overlaysSrc = read("site/overlays.js");
  assert.match(
    overlaysSrc,
    /CONTOUR_LAYERS\s*=\s*\[\s*"depth-bands",\s*"depth-target",\s*"depth-target-edge",\s*"contours-minor-case"/,
    "depth-bands and target highlight ordered beneath ma-* and sh-*"
  );
  assert.doesNotMatch(read("site/map.html"), /data-layer="chart"[^>]*checked/, "NOAA ENC nautical chart stays OFF by default");
});
