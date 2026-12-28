// AO-038.6: show only surveyed NOAA OCS BlueTopo depth lines in ft below MLLW.
// Keep the existing 'bands' setting as an opt-in target contour highlight.
// Source archive and public API stay stable for saved layers and species tabs.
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
    var lineColor = light ? "#E2ECEA" : "#6B8BA4";
    var target = light ? "#1A2B2A" : "#67E8F9";
    var casing = light ? "#67E8F9" : "#070D14";
    var width = light ? 2.5 : 2;
    var ranges = state.ranges || [[state.min, state.max]];
    // Include both endpoints. Never synthesize a line for an unsurveyed depth.
    var hit = ["any"].concat(ranges.map(function (r) {
      return ["all", [">=", ["get", "depth_ft"], r[0]], ["<=", ["get", "depth_ft"], r[1]]];
    }));
    ["contours-minor", "contours"].forEach(function (id) {
      if (!m.getLayer(id)) return;
      m.setPaintProperty(id, "line-color", state.visible ? ["case", hit, target, lineColor] : lineColor);
      m.setPaintProperty(id, "line-width", state.visible ? ["case", hit, width, 1] : 1);
      // One CSS pixel on each side of the selected line, invisible on all others.
      if (m.getLayer(id + "-case")) {
        m.setPaintProperty(id + "-case", "line-color", casing);
        m.setPaintProperty(id + "-case", "line-width", width + 2);
        m.setPaintProperty(id + "-case", "line-opacity", state.visible ? ["case", hit, 1, 0] : 0);
      }
    });
    if (m.getLayer("contours-label")) {
      m.setPaintProperty("contours-label", "text-color", light ? "#F3EFE4" : "#CBE4F2");
      m.setPaintProperty("contours-label", "text-halo-color", light ? "#1C343A" : "#070D14");
      m.setPaintProperty("contours-label", "text-halo-width", light ? 1.5 : 1.6);
    }
  }

  function ensureSource() {
    var map = state.map;
    if (state.added || !map || !ensureProtocol()) return false;
    state.added = true;
    var ids = map.getStyle().layers.map(function (l) { return l.id; });
    var at = ids.indexOf("chart"), before = at >= 0 && at + 1 < ids.length ? ids[at + 1] : undefined;
    map.addSource(SRC, { type: "vector", url: "pmtiles://" + URL, attribution: "Depth contours: NOAA OCS BlueTopo, NOAA ENC shoreline (ft below MLLW)" });
    // Give each casing the same zoom and feature filter as its centerline.
    function addLines(id, zoom, depths) {
      map.addLayer({ id: id + "-case", type: "line", source: SRC, "source-layer": "contours", minzoom: zoom, filter: depths,
        paint: { "line-color": isLight() ? "#67E8F9" : "#070D14", "line-width": isLight() ? 4.5 : 4, "line-opacity": 0 } }, before);
      map.addLayer({ id: id, type: "line", source: SRC, "source-layer": "contours", minzoom: zoom, filter: depths,
        paint: { "line-color": isLight() ? "#E2ECEA" : "#6B8BA4", "line-width": 1, "line-opacity": 1 } }, before);
    }
    addLines("contours-minor", 11, MINOR_DEPTHS);
    addLines("contours", 8, MAJOR_DEPTHS);
    map.addLayer({ id: "contours-label", type: "symbol", source: SRC, "source-layer": "contours", minzoom: 9, filter: MAJOR_DEPTHS,
      layout: {
        "symbol-placement": "line", "symbol-spacing": 220,
        "text-field": ["concat", ["to-string", ["get", "depth_ft"]], " ft"],
        "text-font": ["Noto Sans Regular"], "text-size": 12, "text-padding": 6,
        "text-max-angle": 50, "text-allow-overlap": false
      },
      paint: { "text-color": "#CBE4F2", "text-halo-color": "#070D14", "text-halo-width": 1.6 } }, before);
    return true;
  }

  function add(map) {
    state.map = map;
    // Highlighting is opt-in: start from the Layers checkboxes; never call map.addSource() while both are off.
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
    ["contours-minor-case", "contours-minor", "contours-case", "contours", "contours-label"].forEach(function (id) {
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

  // Spot targets are chart depths in feet below MLLW, never lure depth or
  // cable paid out. Only highlight existing 30 ft lines through 300 ft.
  function targetRangeFtMLLW(band) {
    if (!Array.isArray(band) || band.length !== 2 || !band.every(Number.isFinite) ||
        band[0] < 0 || band[1] < band[0]) return null;
    var lo = Math.max(30, band[0]), hi = Math.min(300, band[1]);
    return Math.ceil(lo / 30) * 30 <= hi ? [lo, hi] : null;
  }
  function showTargetFtMLLW(band) {
    var range = targetRangeFtMLLW(band);
    if (!range || !state.map || (!state.added && !ensureProtocol())) return false;
    state.min = range[0]; state.max = range[1]; state.ranges = null;
    var box = document.querySelector('input[data-layer="bands"]');
    if (box && !box.checked) {
      var wasVisible = state.visible;
      box.checked = true;
      box.dispatchEvent(new Event("change", { bubbles: true }));
      if (!wasVisible && state.visible) return state.added;
    }
    if (!state.visible || !state.added) setVisible(true);
    else apply();
    return state.added;
  }

  function setVisible(on) { state.visible = !!on; show(); }
  function setDepth(on) { state.depth = !!on; show(); }

  window.addEventListener("salish:theme", apply);
  window.addEventListener("salish:pmtiles", function () { if (state.map && (state.visible || state.depth) && !state.added) show(); });

  window.SalishDepth = { targetRangeFtMLLW: targetRangeFtMLLW, showTargetFtMLLW: showTargetFtMLLW, add: add, highlight: highlight, highlightRanges: highlightRanges, clear: clear, setVisible: setVisible, setDepth: setDepth, state: state };
})();
