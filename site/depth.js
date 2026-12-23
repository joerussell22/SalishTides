// SalishTides depth bands: polygons for 0-30, 30-60, 60-90, 90-120, 120-200,
// 200-300 and 300+ ft below MLLW, plus 30 ft contours, from NOAA OCS BlueTopo
// (see tiles/README.md). Served as one PMTiles file from ./tiles/.
//
// API (used by species.js when a species tab is picked):
//   SalishDepth.highlight(minFt, maxFt)  bands overlapping [minFt, maxFt) glow teal; others dim
//   SalishDepth.setVisible(on)           show or hide bands and contours
//   SalishDepth.add(map)                 called once by app.js on map load
(function () {
  "use strict";
  var SRC = "depth", URL = "./tiles/depth_bands.pmtiles";
  var BASE = ["#d6ecf7", "#b9dcef", "#9ccbe6", "#7fb9dc", "#6aa6cf", "#5a92bf", "#4b7fae"]; // shallow to deep
  var GLOW = "#00d1c1";
  var state = { map: null, min: 90, max: 120, visible: true };

  if (window.pmtiles && window.maplibregl && !window.__pmtilesProtocol) {
    window.__pmtilesProtocol = new pmtiles.Protocol();
    maplibregl.addProtocol("pmtiles", window.__pmtilesProtocol.tile);
  }

  // A band [min_ft, max_ft) overlaps [lo, hi) when min_ft < hi and max_ft > lo.
  function overlaps(lo, hi) {
    return ["all", ["<", ["get", "min_ft"], hi], [">", ["get", "max_ft"], lo]];
  }
  function baseColor() {
    return ["step", ["get", "min_ft"], BASE[0], 30, BASE[1], 60, BASE[2], 90, BASE[3], 120, BASE[4], 200, BASE[5], 300, BASE[6]];
  }

  function apply() {
    var m = state.map;
    if (!m || !m.getLayer("bands")) return;
    var hit = overlaps(state.min, state.max);
    m.setPaintProperty("bands", "fill-color", ["case", hit, GLOW, baseColor()]);
    m.setPaintProperty("bands", "fill-opacity", ["case", hit, 0.45, 0.12]);
    m.setPaintProperty("contours", "line-color", ["case",
      ["all", [">=", ["get", "depth_ft"], state.min], ["<=", ["get", "depth_ft"], state.max]], "#00a89b", "#3d6f96"]);
  }

  function add(map) {
    if (!window.pmtiles) return; // protocol script missing or blocked: skip quietly
    state.map = map;
    // Just above the NOAA chart raster (which is near-opaque, so below it the bands would not show).
    var ids = map.getStyle().layers.map(function (l) { return l.id; });
    var at = ids.indexOf("chart"), before = at >= 0 && at + 1 < ids.length ? ids[at + 1] : undefined;
    map.addSource(SRC, { type: "vector", url: "pmtiles://" + URL, attribution: "Depth bands: NOAA OCS BlueTopo (ft below MLLW)" });
    map.addLayer({ id: "bands", type: "fill", source: SRC, "source-layer": "bands",
      paint: { "fill-color": baseColor(), "fill-opacity": 0.12, "fill-antialias": false } }, before);
    map.addLayer({ id: "contours", type: "line", source: SRC, "source-layer": "contours", minzoom: 10, filter: ["<=", ["get", "depth_ft"], 300],
      paint: { "line-color": "#3d6f96", "line-width": ["interpolate", ["linear"], ["zoom"], 10, 0.4, 14, 1.2], "line-opacity": 0.7 } }, before);
    apply();
    setVisible(state.visible);
  }

  function highlight(minFt, maxFt) {
    state.min = Number(minFt) || 0;
    state.max = maxFt == null ? 99999 : Number(maxFt);
    apply();
  }

  function setVisible(on) {
    state.visible = !!on;
    var m = state.map;
    ["bands", "contours"].forEach(function (id) {
      if (m && m.getLayer(id)) m.setLayoutProperty(id, "visibility", on ? "visible" : "none");
    });
  }

  window.SalishDepth = { add: add, highlight: highlight, setVisible: setVisible, state: state };
})();
