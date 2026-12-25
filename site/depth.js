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
  var state = { map: null, min: DEF[0], max: DEF[1], ranges: null, visible: false, depth: true, added: false };
  function isLight() { return document.documentElement.dataset.theme === "light"; }

  function ensureProtocol() {
    if (window.pmtiles && window.maplibregl && !window.__pmtilesProtocol) {
      window.__pmtilesProtocol = new pmtiles.Protocol();
      maplibregl.addProtocol("pmtiles", window.__pmtilesProtocol.tile);
    }
    return !!window.__pmtilesProtocol;
  }

  // A band [min_ft, max_ft) overlaps [lo, hi) when min_ft < hi and max_ft > lo.
  function overlaps(lo, hi) {
    return ["all", ["<", ["get", "min_ft"], hi], [">", ["get", "max_ft"], lo]];
  }
  function baseColor(P) {
    P = P || BASE;
    return ["step", ["get", "min_ft"], P[0], 30, P[1], 60, P[2], 90, P[3], 120, P[4], 200, P[5], 300, P[6], 400, P[7]];
  }

  var MAJOR_DEPTHS = ["in", ["get", "depth_ft"], ["literal", [60, 120, 300]]];
  var MINOR_DEPTHS = ["all", ["<=", ["get", "depth_ft"], 300], ["!", MAJOR_DEPTHS]];

  function apply() {
    var m = state.map;
    if (!m || !m.getLayer("contours")) return;
    var light = isLight();
    // Master Design §4.4: Light #DCE6E4 @ 80% on #3E6B76 = 3.58:1 (>=3:1); labels #F3EFE4 (5.12:1) w/ 1.5px #1C343A halo.
    // Dark: #B8DDF0 @ ~62% on #112233 = 5.18:1.
    var lineColor = light ? "#DCE6E4" : "#B8DDF0";
    if (m.getLayer("contours-label")) {
      m.setPaintProperty("contours-label", "text-color", light ? "#F3EFE4" : "#CBE4F2");
      m.setPaintProperty("contours-label", "text-halo-color", light ? "#1C343A" : "rgba(17,34,51,.92)");
      m.setPaintProperty("contours-label", "text-halo-width", light ? 1.5 : 1.6);
    }
    if (!state.visible) { // default (Joe): simple index contour LINES only (60/120/300 ft) from z8, no shaded fill
      m.setPaintProperty("contours", "line-color", lineColor);
      m.setPaintProperty("contours", "line-opacity", light
        ? ["interpolate", ["linear"], ["zoom"], 8, 0.8, 10, 0.8, 12, 0.85]
        : ["interpolate", ["linear"], ["zoom"], 8, 0.58, 10, 0.62, 12, 0.68]);
      if (m.getLayer("contours-minor")) {
        m.setPaintProperty("contours-minor", "line-color", lineColor);
        m.setPaintProperty("contours-minor", "line-opacity", light
          ? ["interpolate", ["linear"], ["zoom"], 11, 0.52, 12.5, 0.62, 14, 0.72]
          : ["interpolate", ["linear"], ["zoom"], 11, 0.24, 12.5, 0.34, 14, 0.44]);
      }
      return;
    }
    m.setPaintProperty("contours", "line-opacity", light ? 0.72 : 0.7);
    if (m.getLayer("contours-minor")) m.setPaintProperty("contours-minor", "line-opacity", light ? 0.56 : 0.52);
    var rs = state.ranges && state.ranges.length ? state.ranges : [[state.min, state.max]];
    var hit = ["any"].concat(rs.map(function (r) { return overlaps(r[0], r[1]); }));
    var line = ["any"].concat(rs.map(function (r) { return ["all", [">=", ["get", "depth_ft"], r[0]], ["<=", ["get", "depth_ft"], r[1]]]; }));
    if (m.getLayer("bands")) {
      m.setPaintProperty("bands", "fill-color", ["case", hit, light ? GLOW_LIGHT : GLOW, baseColor(light ? CALM_LIGHT : BASE)]);
      m.setPaintProperty("bands", "fill-opacity", ["case", hit, light ? 0.48 : 0.45, light ? 0.18 : 0.12]);
    }
    var hlColor = ["case", line, light ? "#0F7A6F" : "#00a89b", light ? "#356689" : "#3d6f96"];
    m.setPaintProperty("contours", "line-color", hlColor);
    if (m.getLayer("contours-minor")) m.setPaintProperty("contours-minor", "line-color", hlColor);
  }

  function ensureSource() {
    var map = state.map;
    if (state.added || !map || !ensureProtocol()) return false;
    state.added = true;
    var ids = map.getStyle().layers.map(function (l) { return l.id; });
    var at = ids.indexOf("chart"), before = at >= 0 && at + 1 < ids.length ? ids[at + 1] : undefined;
    map.addSource(SRC, { type: "vector", url: "pmtiles://" + URL, attribution: "Depth bands & contours: NOAA OCS BlueTopo, NOAA ENC shoreline (ft MLLW)" });
    // Shaded bands stay hidden unless the opt-in "Depth bands (glow follows your fish)" toggle is ON.
    map.addLayer({ id: "bands", type: "fill", source: SRC, "source-layer": "bands", layout: { visibility: "none" },
      paint: { "fill-color": baseColor(isLight() ? CALM_LIGHT : CALM), "fill-opacity": 0.45, "fill-antialias": false } }, before);
    // Progressive disclosure: major NOAA index contours (60/120/300 ft) from z8; intermediate 30 ft contours only from z11+.
    map.addLayer({ id: "contours-minor", type: "line", source: SRC, "source-layer": "contours", minzoom: 11, filter: MINOR_DEPTHS,
      paint: { "line-color": "#B8DDF0", "line-width": ["interpolate", ["linear"], ["zoom"], 11, 0.5, 14, 0.9], "line-opacity": 0.24 } }, before);
    map.addLayer({ id: "contours", type: "line", source: SRC, "source-layer": "contours", minzoom: 8, filter: MAJOR_DEPTHS,
      paint: { "line-color": "#B8DDF0", "line-width": ["interpolate", ["linear"], ["zoom"], 8, 1.0, 11, 1.1, 14, 1.4], "line-opacity": 0.6 } }, before);
    map.addLayer({ id: "contours-label", type: "symbol", source: SRC, "source-layer": "contours", minzoom: 9, filter: MAJOR_DEPTHS,
      layout: {
        "symbol-placement": "line", "symbol-spacing": 220,
        "text-field": ["concat", ["to-string", ["get", "depth_ft"]], " ft"],
        "text-font": ["Noto Sans Regular"], "text-size": 12, "text-padding": 6,
        "text-max-angle": 50, "text-allow-overlap": false
      },
      paint: { "text-color": "#CBE4F2", "text-halo-color": "rgba(17,34,51,.92)", "text-halo-width": 1.6 } }, before);
    return true;
  }

  function add(map) {
    state.map = map;
    // Glow is opt-in: start from the Layers checkboxes; never call map.addSource() while both are off.
    // When default-on contour lines are checked, defer PMTiles attach until after first interactive render.
    var box = document.querySelector('input[data-layer="bands"]'), dbox = document.querySelector('input[data-layer="depth"]');
    if (box) state.visible = box.checked;
    if (dbox) state.depth = dbox.checked;
    if (state.visible || state.depth) {
      var mount = function () { if (state.visible || state.depth) show(); };
      if (window.requestIdleCallback) window.requestIdleCallback(mount, { timeout: 900 });
      else setTimeout(mount, 250);
    }
  }
  function show() {
    var m = state.map, on = state.visible || state.depth;
    if (!m) return;
    if (on && !state.added) {
      if (!ensureSource()) return;
    }
    if (m.getLayer("bands")) m.setLayoutProperty("bands", "visibility", state.visible ? "visible" : "none");
    ["contours", "contours-minor", "contours-label"].forEach(function (id) {
      if (m.getLayer(id)) m.setLayoutProperty(id, "visibility", on ? "visible" : "none");
    });
    apply();
    if (window.SalishSyncWaterMask) window.SalishSyncWaterMask();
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
  window.addEventListener("salish:pmtiles", function () { if (state.map && (state.visible || state.depth) && !state.added) show(); });

  window.SalishDepth = { add: add, highlight: highlight, highlightRanges: highlightRanges, clear: clear, setVisible: setVisible, setDepth: setDepth, state: state };
})();
