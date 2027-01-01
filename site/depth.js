// Render surveyed NOAA OCS BlueTopo depth bands and contour lines in ft below MLLW.
// Uses the true PMTiles `bands` polygon layer (min_ft/max_ft) with the 8-step one-hue
// NOAA paper-chart ramp paired with hairline `contours` lines (1.0px major / 0.7px minor)
// and italic MLLW ft labels from zoom 11. Selecting a hole highlights its matching local
// MLLW band(s) in warm brass via setTargetBand()/clearTargetBand().
// Source archive and public API stay stable for saved layers, spots, and species tabs.
(function () {
  "use strict";
  var SRC = "depth", URL = "./tiles/depth_bands.pmtiles";
  var TILE_REVISION = '__ST_TILE_REVISION__';
  var USE_MVT_TILESET = /^[0-9a-f]{64}$/.test(TILE_REVISION);
  var DEF = [90, 120];
  var MAJOR_WIDTH = 1.0;
  var MINOR_WIDTH = 0.7;
  var TARGET_LINE_WIDTH = 2.0;

  // Exact 8 bands matching scripts/build_depth_bands.py (min_ft, max_ft below MLLW).
  // Tiles encode the open-ended 400+ ft band as min_ft=400, max_ft=9999.
  var BANDS = [
    { min: 0, max: 30, label: "0–30 ft", light: "#B9D3CE", dark: "#1E5C5C" },
    { min: 30, max: 60, label: "30–60 ft", light: "#A6C7C2", dark: "#1A5153" },
    { min: 60, max: 90, label: "60–90 ft", light: "#8FB8B3", dark: "#17464A" },
    { min: 90, max: 120, label: "90–120 ft", light: "#76A7A3", dark: "#133C42" },
    { min: 120, max: 200, label: "120–200 ft", light: "#5D948F", dark: "#10333A" },
    { min: 200, max: 300, label: "200–300 ft", light: "#47807B", dark: "#0C2A31" },
    { min: 300, max: 400, label: "300–400 ft", light: "#356B68", dark: "#092329" },
    { min: 400, max: null, label: "400+ ft", light: "#255755", dark: "#071C22" }
  ];

  var BRASS_FILL_LIGHT = "#C9A441";
  var BRASS_EDGE_LIGHT = "#8A6A12";
  var BRASS_DARK = "#D9B44A";

  var DEPTH_LAYERS = [
    "depth-bands",
    "depth-target",
    "depth-target-edge",
    "contours-minor-case",
    "contours-minor",
    "contours-case",
    "contours",
    "contours-label"
  ];

  var state = {
    map: null,
    min: DEF[0],
    max: DEF[1],
    ranges: null,
    visible: false,
    depth: true,
    added: false,
    targetBand: null
  };

  function isLight() { return document.documentElement.dataset.theme === "light"; }

  function isTransientHeaderError(err, signal) {
    if (!err || (signal && signal.aborted)) return false;
    if (err.name === "AbortError") return false;
    if (window.pmtiles && typeof window.pmtiles.EtagMismatch === "function" && err instanceof window.pmtiles.EtagMismatch) return false;
    if (err instanceof TypeError || err.name === "TypeError") return true;
    var msg = String(err.message || "");
    var m = /^Bad response code:\s*(\d{3})$/.exec(msg);
    if (m) {
      var code = Number(m[1]);
      return code >= 500 && code <= 599;
    }
    return false;
  }

  function registerDepthArchive() {
    var proto = window.__pmtilesProtocol;
    var lib = window.pmtiles;
    if (!proto || !lib || typeof proto.get !== "function" || typeof proto.add !== "function" ||
        typeof lib.PMTiles !== "function" || typeof lib.FetchSource !== "function") {
      return;
    }
    if (proto.get(URL)) return;
    var inner = new lib.FetchSource(URL);
    var initialDone = false;
    var retryUsed = false;
    var wrappedSource = {
      getKey: function () { return inner.getKey(); },
      getBytes: function (offset, length, signal) {
        var args = arguments;
        var canRetry = !initialDone && !retryUsed && offset === 0 && length === 16384 && !(signal && signal.aborted);
        var p = inner.getBytes.apply(inner, args);
        if (!canRetry) return p;
        return p.then(function (res) {
          initialDone = true;
          return res;
        }, function (err) {
          if (retryUsed || !isTransientHeaderError(err, signal)) {
            initialDone = true;
            throw err;
          }
          retryUsed = true;
          return inner.getBytes.apply(inner, args).then(function (res) {
            initialDone = true;
            return res;
          }, function (err2) {
            initialDone = true;
            throw err2;
          });
        });
      }
    };
    if (typeof inner.setHeaders === "function") {
      wrappedSource.setHeaders = function (h) { return inner.setHeaders(h); };
    }
    proto.add(new lib.PMTiles(wrappedSource));
  }

  function ensureProtocol() {
    if (window.pmtiles && window.maplibregl && !window.__pmtilesProtocol) {
      window.__pmtilesProtocol = new pmtiles.Protocol();
      maplibregl.addProtocol("pmtiles", window.__pmtilesProtocol.tile);
    }
    return !!window.__pmtilesProtocol;
  }

  function sameOrigin() {
    var loc = (window && window.location) || (typeof location !== "undefined" ? location : null);
    if (!loc) return "";
    if (typeof loc.origin === "string" && /^https?:\/\/[^/\s?#@]+$/i.test(loc.origin)) return loc.origin;
    if (typeof loc.protocol === "string" && /^https?:$/i.test(loc.protocol) && typeof loc.host === "string" && /^[^/\s?#@]+$/.test(loc.host)) {
      return loc.protocol + "//" + loc.host;
    }
    return "";
  }

  function mvtTileUrl() {
    var origin = sameOrigin();
    return origin ? origin + "/tileset/" + TILE_REVISION + "/{z}/{x}/{y}.mvt" : "";
  }

  function hasTransport() {
    return USE_MVT_TILESET ? !!mvtTileUrl() : ensureProtocol();
  }

  var MAJOR_DEPTHS = ["in", ["get", "depth_ft"], ["literal", [60, 120, 300]]];
  var MINOR_DEPTHS = ["all", ["<=", ["get", "depth_ft"], 300], ["!", MAJOR_DEPTHS]];
  var EMPTY_FILTER = ["==", ["get", "min_ft"], -1];

  function bandFillExpr(light) {
    var expr = ["match", ["get", "min_ft"]];
    for (var i = 0; i < BANDS.length - 1; i++) {
      expr.push(BANDS[i].min, light ? BANDS[i].light : BANDS[i].dark);
    }
    expr.push(light ? BANDS[BANDS.length - 1].light : BANDS[BANDS.length - 1].dark);
    return expr;
  }

  function normalizeTargetBand(band) {
    var lo, hi;
    if (Array.isArray(band)) {
      if (band.length !== 2) return null;
      lo = band[0];
      hi = band[1];
    } else if (band && typeof band === "object") {
      lo = band.min;
      hi = band.max;
    } else {
      return null;
    }
    if (typeof lo !== "number" || !isFinite(lo) || lo < 0) return null;
    var openEnded = hi == null || hi === Infinity;
    if (!openEnded && (typeof hi !== "number" || !isFinite(hi) || hi < lo)) return null;
    var hiCmp = openEnded ? 9999 : hi;
    var matched = [];
    for (var i = 0; i < BANDS.length; i++) {
      var b = BANDS[i];
      var bMax = b.max == null ? 9999 : b.max;
      var hit = lo === hiCmp ? (b.min <= lo && bMax >= lo) : (b.min < hiCmp && bMax > lo);
      if (hit) matched.push(i);
    }
    if (!matched.length) return null;
    var label = openEnded ? (lo + "+ ft MLLW") : (lo === hi ? (lo + " ft MLLW") : (lo + "–" + hi + " ft MLLW"));
    return {
      min: lo,
      max: openEnded ? null : hi,
      label: label,
      bandIndexes: matched
    };
  }

  function targetBandFilter(tb) {
    if (!tb) return EMPTY_FILTER;
    var hi = tb.max == null ? 9999 : tb.max;
    if (tb.min === hi) {
      return ["all", ["<=", ["get", "min_ft"], tb.min], [">=", ["get", "max_ft"], tb.min]];
    }
    return ["all", ["<", ["get", "min_ft"], hi], [">", ["get", "max_ft"], tb.min]];
  }

  // Switch ink where the band darkens. Keep the contour legible on both sides.
  function contourInk(light) {
    return light ? ["step", ["get", "depth_ft"], "#102F31", 200, "#FEFCF0"] : "#97BFCA";
  }

  function apply() {
    var m = state.map;
    if (!m || !m.getLayer("contours")) return;
    var light = isLight();
    var lineColor = contourInk(light);
    var hasTarget = !!state.targetBand;
    var target = hasTarget ? (light ? BRASS_EDGE_LIGHT : BRASS_DARK) : (light ? "#1A2B2A" : "#67E8F9");
    var casing = light ? (hasTarget ? "#F8F3E6" : "#67E8F9") : (hasTarget ? "#0A1A17" : "#070D14");
    var width = TARGET_LINE_WIDTH;
    var ranges = hasTarget
      ? [[state.targetBand.min, state.targetBand.max == null ? 9999 : state.targetBand.max]]
      : (state.ranges || [[state.min, state.max]]);
    var highlightOn = state.visible || hasTarget;
    // Include both endpoints. Never synthesize a line for an unsurveyed depth.
    var hit = ["any"].concat(ranges.map(function (r) {
      return ["all", [">=", ["get", "depth_ft"], r[0]], ["<=", ["get", "depth_ft"], r[1]]];
    }));

    if (m.getLayer("depth-bands")) {
      m.setPaintProperty("depth-bands", "fill-color", bandFillExpr(light));
      m.setPaintProperty("depth-bands", "fill-opacity", light ? 0.95 : 1);
    }
    if (m.getLayer("depth-target")) {
      if (typeof m.setFilter === "function") m.setFilter("depth-target", targetBandFilter(state.targetBand));
      m.setPaintProperty("depth-target", "fill-color", light ? BRASS_FILL_LIGHT : BRASS_DARK);
      m.setPaintProperty("depth-target", "fill-opacity", light ? 0.30 : 0.28);
      m.setLayoutProperty("depth-target", "visibility", hasTarget ? "visible" : "none");
    }
    if (m.getLayer("depth-target-edge")) {
      if (typeof m.setFilter === "function") m.setFilter("depth-target-edge", targetBandFilter(state.targetBand));
      m.setPaintProperty("depth-target-edge", "line-color", light ? BRASS_EDGE_LIGHT : BRASS_DARK);
      m.setPaintProperty("depth-target-edge", "line-width", 1.5);
      m.setPaintProperty("depth-target-edge", "line-opacity", hasTarget ? 0.9 : 0);
      m.setLayoutProperty("depth-target-edge", "visibility", hasTarget ? "visible" : "none");
    }

    [["contours-minor", MINOR_WIDTH], ["contours", MAJOR_WIDTH]].forEach(function (pair) {
      var id = pair[0], baseWidth = pair[1];
      if (!m.getLayer(id)) return;
      m.setPaintProperty(id, "line-color", highlightOn ? ["case", hit, target, lineColor] : lineColor);
      m.setPaintProperty(id, "line-width", highlightOn ? ["case", hit, width, baseWidth] : baseWidth);
      // One CSS pixel on each side of the selected line, invisible on all others.
      if (m.getLayer(id + "-case")) {
        m.setPaintProperty(id + "-case", "line-color", casing);
        m.setPaintProperty(id + "-case", "line-width", width + 2);
        m.setPaintProperty(id + "-case", "line-opacity", highlightOn ? ["case", hit, 1, 0] : 0);
      }
    });
    if (m.getLayer("contours-label")) {
      m.setPaintProperty("contours-label", "text-color", light ? "#1B2B27" : "#CBE4F2");
      m.setPaintProperty("contours-label", "text-halo-color", light ? "#F8F3E6" : "#0A1A17");
      m.setPaintProperty("contours-label", "text-halo-width", light ? 1.5 : 1.6);
    }
  }

  function ensureSource() {
    var map = state.map;
    if (state.added || !map) return false;
    var sourceSpec;
    if (USE_MVT_TILESET) {
      var tileUrl = mvtTileUrl();
      if (!tileUrl) return false;
      sourceSpec = {
        type: "vector",
        tiles: [tileUrl],
        minzoom: 8,
        maxzoom: 15,
        attribution: "Depth bands & contours: NOAA OCS BlueTopo, NOAA ENC shoreline (ft below MLLW)"
      };
    } else {
      if (!ensureProtocol()) return false;
      registerDepthArchive();
      sourceSpec = {
        type: "vector",
        url: "pmtiles://" + URL,
        attribution: "Depth bands & contours: NOAA OCS BlueTopo, NOAA ENC shoreline (ft below MLLW)"
      };
    }
    state.added = true;
    var light = isLight();
    var ids = map.getStyle().layers.map(function (l) { return l.id; });
    var at = ids.indexOf("chart"), before = at >= 0 && at + 1 < ids.length ? ids[at + 1] :
      (ids.indexOf("landuse_residential") >= 0 ? "landuse_residential" : undefined);
    map.addSource(SRC, sourceSpec);
    map.addLayer({
      id: "depth-bands",
      type: "fill",
      source: SRC,
      "source-layer": "bands",
      minzoom: 8,
      paint: {
        "fill-color": bandFillExpr(light),
        "fill-opacity": light ? 0.95 : 1,
        "fill-antialias": false
      }
    }, before);
    map.addLayer({
      id: "depth-target",
      type: "fill",
      source: SRC,
      "source-layer": "bands",
      minzoom: 8,
      filter: EMPTY_FILTER,
      layout: { visibility: "none" },
      paint: {
        "fill-color": light ? BRASS_FILL_LIGHT : BRASS_DARK,
        "fill-opacity": light ? 0.30 : 0.28,
        "fill-antialias": true
      }
    }, before);
    map.addLayer({
      id: "depth-target-edge",
      type: "line",
      source: SRC,
      "source-layer": "bands",
      minzoom: 8,
      filter: EMPTY_FILTER,
      layout: { visibility: "none" },
      paint: {
        "line-color": light ? BRASS_EDGE_LIGHT : BRASS_DARK,
        "line-width": 1.5,
        "line-opacity": 0
      }
    }, before);
    // Give each casing the same zoom and feature filter as its centerline.
    function addLines(id, zoom, depths, baseWidth) {
      map.addLayer({
        id: id + "-case", type: "line", source: SRC, "source-layer": "contours", minzoom: zoom, filter: depths,
        paint: { "line-color": light ? "#67E8F9" : "#070D14", "line-width": TARGET_LINE_WIDTH + 2, "line-opacity": 0 }
      }, before);
      map.addLayer({
        id: id, type: "line", source: SRC, "source-layer": "contours", minzoom: zoom, filter: depths,
        paint: { "line-color": contourInk(light), "line-width": baseWidth, "line-opacity": 1 }
      }, before);
    }
    addLines("contours-minor", 11, MINOR_DEPTHS, MINOR_WIDTH);
    addLines("contours", 8, MAJOR_DEPTHS, MAJOR_WIDTH);
    map.addLayer({
      id: "contours-label",
      type: "symbol",
      source: SRC,
      "source-layer": "contours",
      minzoom: 11,
      filter: MAJOR_DEPTHS,
      layout: {
        "symbol-placement": "line",
        "symbol-spacing": 220,
        "text-field": ["concat", ["to-string", ["get", "depth_ft"]], " ft"],
        "text-font": ["Noto Sans Italic"],
        "text-size": 11,
        "text-padding": 6,
        "text-max-angle": 50,
        "text-allow-overlap": false
      },
      paint: {
        "text-color": light ? "#1B2B27" : "#CBE4F2",
        "text-halo-color": light ? "#F8F3E6" : "#0A1A17",
        "text-halo-width": light ? 1.5 : 1.6
      }
    }, before);
    return true;
  }

  function add(map) {
    state.map = map;
    // Highlighting is opt-in: start from the Layers checkboxes; never call map.addSource() while all are off.
    // When default-on depth is checked, defer PMTiles attach until after first interactive render.
    var box = document.querySelector('input[data-layer="bands"]'), dbox = document.querySelector('input[data-layer="depth"]');
    if (box) state.visible = box.checked;
    if (dbox) state.depth = dbox.checked;
    if (state.visible || state.depth || state.targetBand) {
      var mount = function () { if (state.visible || state.depth || state.targetBand) show(); };
      if (window.requestIdleCallback) window.requestIdleCallback(mount, { timeout: 900 });
      else setTimeout(mount, 250);
    }
  }

  function show() {
    var m = state.map, on = state.visible || state.depth || !!state.targetBand;
    if (!m) return;
    if (on && !state.added) {
      if (!ensureSource()) return;
    }
    DEPTH_LAYERS.forEach(function (id) {
      if (!m.getLayer(id)) return;
      if (id === "depth-target" || id === "depth-target-edge") {
        m.setLayoutProperty(id, "visibility", on && state.targetBand ? "visible" : "none");
      } else {
        m.setLayoutProperty(id, "visibility", on ? "visible" : "none");
      }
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

  function clear() {
    state.min = DEF[0];
    state.max = DEF[1];
    state.ranges = null;
    state.targetBand = null;
    show();
  }

  function setTargetBand(band) {
    var norm = normalizeTargetBand(band);
    if (!norm) {
      clearTargetBand();
      return false;
    }
    state.targetBand = norm;
    state.min = norm.min;
    state.max = norm.max == null ? 99999 : norm.max;
    state.ranges = null;
    if (state.map && (state.added || hasTransport())) {
      show();
    }
    return true;
  }

  function clearTargetBand() {
    var had = !!state.targetBand;
    state.targetBand = null;
    state.min = DEF[0];
    state.max = DEF[1];
    state.ranges = null;
    if (state.map && state.added) show();
    return had;
  }

  function getLegend() {
    var light = isLight();
    var tb = state.targetBand;
    return {
      theme: light ? "light" : "dark",
      unit: "ft MLLW",
      bands: BANDS.map(function (b) {
        return { min: b.min, max: b.max, label: b.label, color: light ? b.light : b.dark };
      }),
      activeTarget: tb ? {
        min: tb.min,
        max: tb.max,
        label: tb.label,
        color: light ? BRASS_FILL_LIGHT : BRASS_DARK,
        edgeColor: light ? BRASS_EDGE_LIGHT : BRASS_DARK,
        bandIndexes: tb.bandIndexes.slice()
      } : null
    };
  }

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
    if (!range || !state.map || (!state.added && !hasTransport())) return false;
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
  window.addEventListener("salish:pmtiles", function () {
    if (state.map && (state.visible || state.depth || state.targetBand) && !state.added) show();
  });

  window.SalishDepth = {
    BANDS: BANDS.map(function (b) { return { min: b.min, max: b.max, label: b.label, light: b.light, dark: b.dark }; }),
    targetRangeFtMLLW: targetRangeFtMLLW,
    showTargetFtMLLW: showTargetFtMLLW,
    setTargetBand: setTargetBand,
    clearTargetBand: clearTargetBand,
    getLegend: getLegend,
    add: add,
    highlight: highlight,
    highlightRanges: highlightRanges,
    clear: clear,
    setVisible: setVisible,
    setDepth: setDepth,
    state: state
  };
})();
