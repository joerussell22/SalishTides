// SalishTides depth bands: polygons for 0-30, 30-60, 60-90, 90-120, 120-200,
// 200-300, 300-400 and 400+ ft below MLLW, plus 30 ft contours, from NOAA OCS
// BlueTopo, cut to the NOAA chart shoreline (see tiles/README.md). Puget Sound,
// Admiralty Inlet, the Strait of Juan de Fuca and the San Juans (US waters), one
// PMTiles file from ./tiles/. Band edges are the surveyed MLLW depth lines, drawn
// crisp on purpose: no blur that would hint at more precision than the data has.
//
// API (used by species.js when a species tab is picked):
//   SalishDepth.highlight(minFt, maxFt)  bands overlapping [minFt, maxFt) glow teal; others dim
//   SalishDepth.highlightRanges([[lo, hi], ...])  same, for the union of several ranges
//   SalishDepth.clear()                  back to the default 90-120 ft highlight
//   SalishDepth.setVisible(on)           the opt-in "glow follows your fish" mode on/off
//   SalishDepth.setDepth(on)             the calm default depth shading + faint contours on/off
//   SalishDepth.add(map)                 called once by app.js on map load
//
// Default look (Joe, Dec 23 2026: depth yes, nav chart off by default): on the dark
// base map, a calm neutral depth layer: subtle blue shading by band (lighter =
// shallower) and faint 30 ft contours. No species glow unless the Layers toggle
// "Depth bands (glow follows your fish)" is on. Outside the BlueTopo coverage
// (see tiles/README.md) nothing is drawn: no fake shading.
(function () {
  "use strict";
  var SRC = "depth", URL = "./tiles/depth_bands.pmtiles";
  var BASE = ["#d6ecf7", "#b9dcef", "#9ccbe6", "#7fb9dc", "#6aa6cf", "#5a92bf", "#4b7fae", "#3e6c9b"]; // shallow to deep
  // Calm default on the dark base map: shallow water a touch lighter, deep water near the base.
  var CALM = ["#4C86A3", "#3D7593", "#326683", "#295874", "#214B66", "#1A3F58", "#14344B", "#0F2A3E"];
  // Calm default on the light base map: soft sea-chart blues, shallow to deep.
  var CALM_LIGHT = ["#B4DDF0", "#99CEE6", "#7FBCDC", "#66A9CF", "#5096BF", "#3D82AD", "#2E6D98", "#225B84"];
  var GLOW = "#00d1c1";
  var GLOW_LIGHT = "#00a89b";
  var DEF = [90, 120];
  var state = { map: null, min: DEF[0], max: DEF[1], ranges: null, visible: false, depth: true };
  function isLight() { return document.documentElement.dataset.theme === "light"; }

  if (window.pmtiles && window.maplibregl && !window.__pmtilesProtocol) {
    window.__pmtilesProtocol = new pmtiles.Protocol();
    maplibregl.addProtocol("pmtiles", window.__pmtilesProtocol.tile);
  }

  // A band [min_ft, max_ft) overlaps [lo, hi) when min_ft < hi and max_ft > lo.
  function overlaps(lo, hi) {
    return ["all", ["<", ["get", "min_ft"], hi], [">", ["get", "max_ft"], lo]];
  }
  function baseColor(P) {
    P = P || BASE;
    return ["step", ["get", "min_ft"], P[0], 30, P[1], 60, P[2], 90, P[3], 120, P[4], 200, P[5], 300, P[6], 400, P[7]];
  }

  function apply() {
    var m = state.map;
    if (!m || !m.getLayer("bands")) return;
    var light = isLight();
    if (!state.visible) { // calm default: no glow, no species tie-in
      m.setPaintProperty("bands", "fill-color", baseColor(light ? CALM_LIGHT : CALM));
      m.setPaintProperty("bands", "fill-opacity", light ? 0.52 : 0.5);
      m.setPaintProperty("contours", "line-color", light ? "#2B6082" : "#A9CDE0");
      m.setPaintProperty("contours", "line-opacity", light ? 0.3 : 0.16);
      return;
    }
    m.setPaintProperty("contours", "line-opacity", light ? 0.72 : 0.7);
    var rs = state.ranges && state.ranges.length ? state.ranges : [[state.min, state.max]];
    var hit = ["any"].concat(rs.map(function (r) { return overlaps(r[0], r[1]); }));
    var line = ["any"].concat(rs.map(function (r) { return ["all", [">=", ["get", "depth_ft"], r[0]], ["<=", ["get", "depth_ft"], r[1]]]; }));
    m.setPaintProperty("bands", "fill-color", ["case", hit, light ? GLOW_LIGHT : GLOW, baseColor(light ? CALM_LIGHT : BASE)]);
    m.setPaintProperty("bands", "fill-opacity", ["case", hit, light ? 0.48 : 0.45, light ? 0.18 : 0.12]);
    m.setPaintProperty("contours", "line-color", ["case", line, light ? "#0F7A6F" : "#00a89b", light ? "#356689" : "#3d6f96"]);
  }

  function add(map) {
    if (!window.pmtiles) return; // protocol script missing or blocked: skip quietly
    state.map = map;
    // Just above the NOAA chart raster (which is near-opaque, so below it the bands would not show).
    var ids = map.getStyle().layers.map(function (l) { return l.id; });
    var at = ids.indexOf("chart"), before = at >= 0 && at + 1 < ids.length ? ids[at + 1] : undefined;
    map.addSource(SRC, { type: "vector", url: "pmtiles://" + URL, attribution: "Depth bands: NOAA OCS BlueTopo, NOAA ENC shoreline (ft below MLLW)" });
    map.addLayer({ id: "bands", type: "fill", source: SRC, "source-layer": "bands",
      paint: { "fill-color": baseColor(CALM), "fill-opacity": 0.5, "fill-antialias": false } }, before);
    map.addLayer({ id: "contours", type: "line", source: SRC, "source-layer": "contours", minzoom: 9, filter: ["<=", ["get", "depth_ft"], 300],
      paint: { "line-color": "#3d6f96", "line-width": ["interpolate", ["linear"], ["zoom"], 10, 0.4, 14, 1.2], "line-opacity": 0.7 } }, before);
    // Glow is opt-in: start from the Layers checkbox (off by default), so picking fish changes nothing on the map until it is on.
    var box = document.querySelector('input[data-layer="bands"]'), dbox = document.querySelector('input[data-layer="depth"]');
    if (box) state.visible = box.checked;
    if (dbox) state.depth = dbox.checked;
    show();
  }
  function show() {
    var m = state.map, on = state.visible || state.depth;
    ["bands", "contours"].forEach(function (id) {
      if (m && m.getLayer(id)) m.setLayoutProperty(id, "visibility", on ? "visible" : "none");
    });
    apply();
  }

  function highlight(minFt, maxFt) {
    state.min = Number(minFt) || 0;
    state.max = maxFt == null ? 99999 : Number(maxFt);
    state.ranges = null;
    apply();
  }
  function highlightRanges(list) {
    var rs = (list || []).filter(function (r) { return r && isFinite(r[0]) && isFinite(r[1]); }).map(function (r) { return [Number(r[0]), Number(r[1])]; });
    if (!rs.length) return clear();
    state.ranges = rs;
    state.min = Math.min.apply(null, rs.map(function (r) { return r[0]; }));
    state.max = Math.max.apply(null, rs.map(function (r) { return r[1]; }));
    apply();
  }
  function clear() { state.min = DEF[0]; state.max = DEF[1]; state.ranges = null; apply(); }

  function setVisible(on) { state.visible = !!on; show(); }
  function setDepth(on) { state.depth = !!on; show(); }

  window.addEventListener("salish:theme", apply);

  window.SalishDepth = { add: add, highlight: highlight, highlightRanges: highlightRanges, clear: clear, setVisible: setVisible, setDepth: setDepth, state: state };
})();
