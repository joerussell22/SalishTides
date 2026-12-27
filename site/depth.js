// SalishTides depth contours: 30 ft MLLW contours from NOAA OCS BlueTopo, cut to
// the NOAA chart shoreline (see tiles/README.md). Puget Sound, Admiralty Inlet,
// Strait of Juan de Fuca and San Juans (US waters), one PMTiles file from ./tiles/.
// Datum grounding (NOAA CO-OPS Station 9447130 Seattle, 1983-2001 NTDE): NAVD88 =
// +2.34 ft above MLLW (z_MLLW = z_NAVD88 + 2.34 ft).
//
// Per Joe's #138 / AO-034 decision: NO shaded depth bands in either theme.
// Simple 1 px 30 ft MLLW contour lines ONLY; picking a species highlights matching
// NOAA contour lines without any shaded fill polygons.
(function () {
  "use strict";
  var SRC = "depth", URL = "./tiles/depth_bands.pmtiles";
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
    if (!state.visible) {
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
    m.setPaintProperty("contours", "line-opacity", light ? 0.85 : 0.78);
    if (m.getLayer("contours-minor")) m.setPaintProperty("contours-minor", "line-opacity", light ? 0.68 : 0.58);
    var rs = state.ranges && state.ranges.length ? state.ranges : [[state.min, state.max]];
    var line = ["any"].concat(rs.map(function (r) { return ["all", [">=", ["get", "depth_ft"], r[0]], ["<=", ["get", "depth_ft"], r[1]]]; }));
    var hlColor = ["case", line, light ? "#67E8F9" : "#22D3EE", lineColor];
    m.setPaintProperty("contours", "line-color", hlColor);
    if (m.getLayer("contours-minor")) m.setPaintProperty("contours-minor", "line-color", hlColor);
  }

  function ensureSource() {
    var map = state.map;
    if (state.added || !map || !ensureProtocol()) return false;
    state.added = true;
    var ids = map.getStyle().layers.map(function (l) { return l.id; });
    var at = ids.indexOf("chart"), before = at >= 0 && at + 1 < ids.length ? ids[at + 1] : undefined;
    map.addSource(SRC, { type: "vector", url: "pmtiles://" + URL, attribution: "Depth contours: NOAA OCS BlueTopo, NOAA ENC shoreline (ft below MLLW)" });
    // Simple 1 px MLLW contour lines only (no shaded bands): major 60/120/300 ft from z8; intermediate 30 ft from z11+.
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
    var dbox = document.querySelector('input[data-layer="depth"]');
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

  function syncDepthBox(on) {
    var dbox = document.querySelector && document.querySelector('input[data-layer="depth"]');
    if (!dbox || dbox.checked === !!on) return;
    dbox.checked = !!on;
    if (typeof dbox.dispatchEvent === "function") {
      try { dbox.dispatchEvent(new Event("change", { bubbles: true })); } catch (e) {}
    }
  }
  function setVisible(on) {
    state.visible = !!on;
    if (state.visible) state.depth = true;
    show();
    if (state.visible) syncDepthBox(true);
    if (window.SalishLegend && typeof window.SalishLegend.refresh === "function") window.SalishLegend.refresh();
  }
  function setDepth(on) {
    state.depth = !!on;
    if (!state.depth) { state.visible = false; state.ranges = null; }
    show();
    if (window.SalishLegend && typeof window.SalishLegend.refresh === "function") window.SalishLegend.refresh();
  }

  window.addEventListener("salish:theme", apply);
  window.addEventListener("salish:pmtiles", function () { if (state.map && (state.visible || state.depth) && !state.added) show(); });

  window.SalishDepth = { add: add, highlight: highlight, highlightRanges: highlightRanges, clear: clear, setVisible: setVisible, setDepth: setDepth, state: state };
})();
