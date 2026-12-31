// SalishTides opt-in "Depth numbers (soundings)" layer.
//
// Source: Official NOAA Office of Coast Survey ENC Direct to GIS ArcGIS REST
// MapServer (U.S. Federal Government public domain work, 17 U.S.C. § 105;
// free, keyless, CORS-enabled):
//   - Coastal band (z 9.0–12.1 + offshore fallback):
//     https://gis.charttools.noaa.gov/arcgis/rest/services/encdirect/enc_coastal/MapServer/61/query
//   - Harbor band (z >= 12.2):
//     https://gis.charttools.noaa.gov/arcgis/rest/services/encdirect/enc_harbour/MapServer/76/query
//   - Sounding datum exclusion polygons (non-MLLW, VERDAT <> 12, e.g. Low Water
//     of the Lakes VERDAT=24 in Lake WA / Lake Union / Portage Bay and Canadian
//     Lowest Normal Tides VERDAT=24/27):
//     https://gis.charttools.noaa.gov/arcgis/rest/services/encdirect/enc_harbour/MapServer/224/query
//     https://gis.charttools.noaa.gov/arcgis/rest/services/encdirect/enc_coastal/MapServer/163/query
//
// Data: S-57 SOUNDG point features ONLY (no contour lines, no chart symbols).
// Field Z is depth in metres below the cell's vertical datum (MLLW outside
// non-MLLW Sounding_Datum_area polygons). Any sounding falling inside a
// non-MLLW Sounding_Datum_area polygon is dropped; if the datum-area query
// fails, the layer fails closed rather than mislabeling non-MLLW depths.
// Depths are converted to feet (Z * 3.28084) and floored toward shallow
// (Math.floor) so depth is never overstated. Off by default; remembers state
// in localStorage only if toggled on (no map.addSource until toggled ON).
//
// Legend vs status (AO-029.1 §4.7, fail closed): the map legend is the key to the
// numbers on the map, so it shows ONLY while the layer is on, the last NOAA ENC
// query succeeded and at least one sounding is drawn. Every other state (loading,
// zoom in, datum-omitted, feed down) is a calm note in the Layers → Soundings row.
// One state object, one paint(): no caller writes legend text directly.
//
// API: window.SalishSoundings.{setVisible(on), isVisible(), refresh(), state()}
(function () {
  "use strict";
  var BASE = "https://gis.charttools.noaa.gov/arcgis/rest/services/encdirect/";
  var COASTAL_URL = BASE + "enc_coastal/MapServer/61/query";
  var HARBOUR_URL = BASE + "enc_harbour/MapServer/76/query";
  var HARBOUR_DATUM_URL = BASE + "enc_harbour/MapServer/224/query";
  var COASTAL_DATUM_URL = BASE + "enc_coastal/MapServer/163/query";
  var SRC = "st-soundings";
  var LYR = "st-soundings-txt";
  var M_TO_FT = 3.28084;
  var MIN_ZOOM = 9.0;
  var HARBOUR_ZOOM = 12.2;
  var TIMEOUT_MS = 8000;
  var DEBOUNCE_MS = 280;
  var LEGEND_BASE = "ft below MLLW · NOAA ENC · planning only, not navigation";
  var ROW_BASE = "ft MLLW · NOAA ENC";
  var NOTE = {
    loading: "Loading NOAA soundings…",
    zoom: "Zoom in for depth numbers",
    omitted: "Non-MLLW waters omitted (e.g. Lake WA / Canadian datum)",
    error: "Unavailable · NOAA ENC unreachable"
  };
  var EMPTY_FC = { type: "FeatureCollection", features: [] };

  var map = null;
  var visible = false;
  var added = false;
  var timer = null;
  var inflight = null;
  var seq = 0;
  var legendEl = null;
  // feed: "idle" | "loading" | "ok" | "error"; note: a NOTE key for the Layers row, or "".
  var st = { feed: "idle", rendered: 0, note: "" };
  var cache = []; // small LRU of { key, features, datumPolys } (max 20)

  // Self-contained legend CSS so app.css stays untouched and conflict-free.
  var style = document.createElement("style");
  style.id = "soundings-css";
  style.textContent = [
    ".snd-legend{position:fixed;left:10px;bottom:calc(var(--peek) + 34px);z-index:3;max-width:calc(100vw - 88px);padding:6px 12px;border-radius:999px;background:var(--st-board-elevated,#0F1622);border:1px solid var(--st-chalk-line,rgba(241,245,249,.14));color:var(--st-chalk-primary,#F1F5F9);font:600 12px/1.3 Inter,system-ui,sans-serif;font-variant-numeric:tabular-nums;box-shadow:var(--lift);backdrop-filter:var(--glass-fx);-webkit-backdrop-filter:var(--glass-fx);pointer-events:none}",
    "html[data-theme=\"light\"] body .snd-legend{background:var(--glass-2);border-color:var(--glass-line);color:var(--text)}",
    "@media (min-width:900px){.snd-legend{left:var(--s2);bottom:42px;max-width:calc(100vw - 420px)}body.hot-open .snd-legend{left:calc(min(var(--drawer-w),calc(50vw - 16px)) + 16px)}}"
  ].join("\n");
  document.head.appendChild(style);

  function isLight() {
    return document.documentElement.dataset.theme === "light";
  }

  function ensureLegend() {
    if (legendEl) return legendEl;
    var el = document.createElement("div");
    el.id = "sndLegend";
    el.className = "snd-legend";
    el.setAttribute("role", "status");
    el.setAttribute("aria-live", "polite");
    el.hidden = true;
    el.textContent = LEGEND_BASE;
    document.body.appendChild(el);
    legendEl = el;
    return el;
  }

  // The only legend rule (fail closed): on + feed ok + something drawn.
  function legendShown() { return visible && st.feed === "ok" && st.rendered > 0; }

  function setState(feed, rendered, note) {
    st.feed = feed;
    st.rendered = rendered || 0;
    st.note = note || "";
    paint();
  }

  // Derive the legend and the Layers row note from state. Nothing else touches them.
  function paint() {
    var show = legendShown();
    if (show || legendEl) {
      var el = ensureLegend();
      el.textContent = LEGEND_BASE;
      el.hidden = !show;
    }
    var row = document.getElementById("sndNote");
    if (row) {
      var note = visible && st.note ? NOTE[st.note] : "";
      row.textContent = note || ROW_BASE;
      row.setAttribute("aria-live", "polite");
    }
  }

  function applyTheme() {
    if (!map || !map.getLayer(LYR)) return;
    var L = isLight();
    try {
      map.setPaintProperty(LYR, "text-color", L ? "#1B2B27" : "#DCEBF7");
      map.setPaintProperty(LYR, "text-halo-color", L ? "rgba(248,243,230,.92)" : "rgba(10,26,23,.9)");
      map.setPaintProperty(LYR, "text-halo-width", L ? 1.6 : 1.5);
    } catch (e) { /* style not ready */ }
  }

  function ensureLayer() {
    if (added || !map) return;
    added = true;
    map.addSource(SRC, {
      type: "geojson",
      data: EMPTY_FC,
      attribution: "Soundings: NOAA OCS ENC Direct (ft below MLLW)"
    });
    map.addLayer({
      id: LYR,
      type: "symbol",
      source: SRC,
      minzoom: MIN_ZOOM,
      layout: {
        visibility: visible ? "visible" : "none",
        "text-field": ["get", "ft_label"],
        "text-font": ["Noto Sans Bold"],
        "text-size": ["interpolate", ["linear"], ["zoom"], 9, 12, 12, 12, 15, 14],
        "text-padding": ["interpolate", ["linear"], ["zoom"], 9, 12, 12, 8, 15, 5],
        "text-allow-overlap": false,
        "text-ignore-placement": false,
        "symbol-sort-key": ["get", "ft"]
      },
      paint: {
        "text-color": isLight() ? "#1B2B27" : "#DCEBF7",
        "text-halo-color": isLight() ? "rgba(248,243,230,.92)" : "rgba(10,26,23,.9)",
        "text-halo-width": isLight() ? 1.6 : 1.5,
        "text-halo-blur": 0.4
      }
    });
    applyTheme();
  }

  function setData(fc) {
    if (!map) return;
    var s = map.getSource(SRC);
    if (s) s.setData(fc || EMPTY_FC);
  }

  function cacheGet(k) {
    for (var i = 0; i < cache.length; i++) {
      if (cache[i].key === k) {
        var hit = cache.splice(i, 1)[0];
        cache.push(hit);
        return hit;
      }
    }
    return null;
  }

  function cachePut(k, features, datumPolys) {
    cache.push({ key: k, features: features, datumPolys: datumPolys });
    if (cache.length > 20) cache.shift();
  }

  function buildQueryURL(baseURL, bbox, outFields, extraWhere) {
    var params = [
      "geometry=" + encodeURIComponent(bbox.join(",")),
      "geometryType=esriGeometryEnvelope",
      "inSR=4326",
      "spatialRel=esriSpatialRelIntersects",
      "outFields=" + encodeURIComponent(outFields),
      "returnGeometry=true",
      "outSR=4326",
      "resultRecordCount=1000",
      "f=geojson"
    ];
    if (extraWhere) params.push("where=" + encodeURIComponent(extraWhere));
    return baseURL + "?" + params.join("&");
  }

  function fetchGeoJSON(url, signal) {
    return fetch(url, { cache: "no-store", signal: signal }).then(function (r) {
      if (!r.ok) throw new Error("HTTP " + r.status);
      return r.json();
    }).then(function (doc) {
      if (!doc || doc.error || !Array.isArray(doc.features)) {
        throw new Error((doc && doc.error && doc.error.message) || "Invalid NOAA ENC payload");
      }
      return doc;
    });
  }

  function fetchSoundings(band, bbox, zoom, signal) {
    var primaryURL = band === "harbour" ? HARBOUR_URL : COASTAL_URL;
    return fetchGeoJSON(buildQueryURL(primaryURL, bbox, "Z"), signal).then(function (doc) {
      if (band === "harbour" && doc.features.length === 0) {
        return fetchGeoJSON(buildQueryURL(COASTAL_URL, bbox, "Z"), signal).then(function (c) { return c.features; });
      }
      var truncated = !!(doc.properties && doc.properties.exceededTransferLimit) || doc.features.length >= 980;
      if (band === "harbour" && truncated && zoom >= HARBOUR_ZOOM && zoom < 14.5) {
        var mx = (bbox[0] + bbox[2]) / 2, my = (bbox[1] + bbox[3]) / 2;
        var quads = [
          [bbox[0], bbox[1], mx, my],
          [mx, bbox[1], bbox[2], my],
          [bbox[0], my, mx, bbox[3]],
          [mx, my, bbox[2], bbox[3]]
        ];
        return Promise.all(quads.map(function (q) { return fetchGeoJSON(buildQueryURL(HARBOUR_URL, q, "Z"), signal); }))
          .then(function (res) {
            var all = [];
            res.forEach(function (d) { if (d && d.features) all = all.concat(d.features); });
            return all;
          });
      }
      return doc.features;
    });
  }

  // Compile non-MLLW Sounding_Datum_area polygons (VERDAT <> 12, e.g. Low Water of
  // the Lakes VERDAT=24 and Canadian Lowest Normal Tides VERDAT=24/27) with fast bbox.
  function compilePolygons(features) {
    var out = [];
    for (var i = 0; i < features.length; i++) {
      var f = features[i];
      if (!f || !f.geometry) continue;
      var v = f.properties ? f.properties.VERDAT : null;
      if (v === 12) continue; // MLLW: keep soundings
      var g = f.geometry;
      var polys = g.type === "Polygon" ? [g.coordinates] : g.type === "MultiPolygon" ? g.coordinates : [];
      for (var p = 0; p < polys.length; p++) {
        var rings = polys[p];
        if (!rings || !rings.length || !rings[0].length) continue;
        var minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
        var outer = rings[0];
        for (var k = 0; k < outer.length; k++) {
          var x = outer[k][0], y = outer[k][1];
          if (x < minX) minX = x; if (x > maxX) maxX = x;
          if (y < minY) minY = y; if (y > maxY) maxY = y;
        }
        out.push({ bbox: [minX, minY, maxX, maxY], rings: rings });
      }
    }
    return out;
  }

  function pointInRing(lon, lat, ring) {
    var inside = false;
    for (var i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      var xi = ring[i][0], yi = ring[i][1], xj = ring[j][0], yj = ring[j][1];
      if (((yi > lat) !== (yj > lat)) && (lon < (xj - xi) * (lat - yi) / (yj - yi) + xi)) {
        inside = !inside;
      }
    }
    return inside;
  }

  function inNonMllw(lon, lat, polys) {
    for (var i = 0; i < polys.length; i++) {
      var p = polys[i], b = p.bbox;
      if (lon < b[0] || lon > b[2] || lat < b[1] || lat > b[3]) continue;
      if (!pointInRing(lon, lat, p.rings[0])) continue;
      var inHole = false;
      for (var h = 1; h < p.rings.length; h++) {
        if (pointInRing(lon, lat, p.rings[h])) { inHole = true; break; }
      }
      if (!inHole) return true;
    }
    return false;
  }

  function fetchNonMllwDatums(bbox, signal) {
    var where = "VERDAT<>12 OR VERDAT IS NULL";
    return Promise.all([
      fetchGeoJSON(buildQueryURL(HARBOUR_DATUM_URL, bbox, "VERDAT,INFORM", where), signal),
      fetchGeoJSON(buildQueryURL(COASTAL_DATUM_URL, bbox, "VERDAT,INFORM", where), signal)
    ]).then(function (res) {
      return compilePolygons((res[0].features || []).concat(res[1].features || []));
    });
  }

  // Drop non-MLLW soundings, convert metres -> feet rounded toward shallow (Math.floor),
  // and thin by screen-pixel grid cell keeping the shallowest sounding per cell.
  function thinAndConvert(rawFeatures, datumPolys, zoom) {
    if (!map || !rawFeatures || !rawFeatures.length) return { fc: EMPTY_FC, dropped: 0 };
    var cellPx = zoom < 10.5 ? 64 : zoom < 12 ? 56 : zoom < 13.5 ? 46 : 38;
    var cells = Object.create(null);
    var dropped = 0;
    for (var i = 0; i < rawFeatures.length; i++) {
      var f = rawFeatures[i];
      if (!f || !f.geometry || f.geometry.type !== "Point" || !Array.isArray(f.geometry.coordinates)) continue;
      var c = f.geometry.coordinates;
      var lon = c[0], lat = c[1];
      var z = f.properties && typeof f.properties.Z === "number" ? f.properties.Z : (typeof c[2] === "number" ? c[2] : NaN);
      if (!isFinite(z) || z <= 0) continue; // skip invalid or drying (negative Z)
      if (datumPolys && datumPolys.length && inNonMllw(lon, lat, datumPolys)) {
        dropped++;
        continue;
      }
      var ft = Math.floor(z * M_TO_FT); // round toward shallow (never overstate depth)
      var px = map.project([lon, lat]);
      var key = Math.floor(px.x / cellPx) + "," + Math.floor(px.y / cellPx);
      var prev = cells[key];
      if (!prev || ft < prev.ft) {
        cells[key] = { lon: lon, lat: lat, ft: ft };
      }
    }
    var out = [];
    var keys = Object.keys(cells);
    for (var j = 0; j < keys.length; j++) {
      var it = cells[keys[j]];
      out.push({
        type: "Feature",
        geometry: { type: "Point", coordinates: [it.lon, it.lat] },
        properties: { ft: it.ft, ft_label: String(it.ft) }
      });
    }
    return { fc: { type: "FeatureCollection", features: out }, dropped: dropped };
  }

  function abortInflight() {
    if (inflight) {
      try { inflight.abort(); } catch (e) { /* ignore */ }
      inflight = null;
    }
  }

  function renderResult(rawFeatures, datumPolys, zoom) {
    var res = thinAndConvert(rawFeatures, datumPolys, zoom), n = res.fc.features.length;
    setData(res.fc);
    setState("ok", n, n === 0 && res.dropped > 0 ? "omitted" : "");
  }

  function refresh() {
    if (!map || !visible) return;
    ensureLayer();
    var zoom = map.getZoom();
    if (zoom < MIN_ZOOM) {
      abortInflight();
      setData(EMPTY_FC);
      setState("idle", 0, "zoom");
      return;
    }
    var b = map.getBounds();
    var bbox = [
      +b.getWest().toFixed(4),
      +b.getSouth().toFixed(4),
      +b.getEast().toFixed(4),
      +b.getNorth().toFixed(4)
    ];
    var band = zoom >= HARBOUR_ZOOM ? "harbour" : "coastal";
    var ckey = band + ":" + bbox.map(function (n) { return n.toFixed(3); }).join(",");
    var cached = cacheGet(ckey);
    if (cached) {
      renderResult(cached.features, cached.datumPolys, zoom);
      return;
    }

    abortInflight();
    var mySeq = ++seq;
    var ctrl = typeof AbortController !== "undefined" ? new AbortController() : null;
    inflight = ctrl;
    var to = setTimeout(function () { if (ctrl) { try { ctrl.abort(); } catch (e) { /* ignore */ } } }, TIMEOUT_MS);
    // The previous numbers stay drawn while the next query runs, so the legend keeps describing what is
    // on screen; only the row note changes. A first load has nothing drawn yet: no legend.
    setState(st.feed === "ok" ? "ok" : "loading", st.feed === "ok" ? st.rendered : 0, "loading");

    // Query soundings AND non-MLLW Sounding_Datum_area polygons together.
    // Fail-closed: if either query fails, show no soundings rather than mislabeling datum.
    Promise.all([
      fetchSoundings(band, bbox, zoom, ctrl ? ctrl.signal : undefined),
      fetchNonMllwDatums(bbox, ctrl ? ctrl.signal : undefined)
    ]).then(function (res) {
      clearTimeout(to);
      if (mySeq !== seq || !visible) return;
      inflight = null;
      cachePut(ckey, res[0], res[1]);
      renderResult(res[0], res[1], map.getZoom());
    }).catch(function (err) {
      clearTimeout(to);
      if (mySeq !== seq || !visible) return;
      inflight = null;
      if (err && err.name === "AbortError" && !visible) return;
      setData(EMPTY_FC);
      setState("error", 0, "error");
    });
  }

  function scheduleRefresh() {
    clearTimeout(timer);
    if (!visible) return;
    timer = setTimeout(refresh, DEBOUNCE_MS);
  }

  function setVisible(on) {
    visible = !!on;
    var cb = document.getElementById("sndLayer") || document.querySelector('input[data-layer="soundings"]');
    if (cb && cb.checked !== visible) cb.checked = visible;
    if (window.SalishLayers && window.SalishLayers.syncCount) window.SalishLayers.syncCount();
    if (!visible) {
      clearTimeout(timer);
      abortInflight();
      if (map && map.getLayer(LYR)) map.setLayoutProperty(LYR, "visibility", "none");
      setData(EMPTY_FC);
      setState("idle", 0, "");
      return;
    }
    if (map && window.SalishReady) {
      ensureLayer();
      if (map.getLayer(LYR)) map.setLayoutProperty(LYR, "visibility", "visible");
      refresh();
    }
  }

  // Mount a single opt-in checkbox row into Layers, adapting cleanly to #33's
  // grouped .ly-row / .ly-sw layout or main's flat <aside id="layers">.
  function addPanel() {
    var panel = document.getElementById("layers");
    if (!panel || document.getElementById("sndLayer")) return;
    var depthList = panel.querySelector('[data-group="depth"] .ly-list');
    var waterList = panel.querySelector('[data-group="water"] .ly-list');
    var lab = document.createElement("label");
    if (depthList || waterList) {
      lab.className = "ly-row";
      lab.innerHTML = '<i class="ly-key ly-snd" aria-hidden="true">ft</i><span class="ly-tx"><b>Soundings</b><small id="sndNote">' + ROW_BASE + '</small></span><input type="checkbox" id="sndLayer" data-layer="soundings" class="ly-sw">';
      var target = depthList || waterList;
      var chartRow = target.querySelector('input[data-layer="chart"]');
      var chartLab = chartRow && chartRow.closest("label");
      if (chartLab && chartLab.parentNode === target) target.insertBefore(lab, chartLab);
      else target.appendChild(lab);
    } else {
      lab.innerHTML = '<input type="checkbox" id="sndLayer" data-layer="soundings"> Depth numbers (soundings · <span id="sndNote">' + ROW_BASE + "</span>)";
      var bands = panel.querySelector('input[data-layer="bands"]');
      var after = bands && bands.closest("label");
      if (after && after.parentNode) after.parentNode.insertBefore(lab, after.nextSibling);
      else panel.appendChild(lab);
    }
    var cb = lab.querySelector("input");
    cb.addEventListener("change", function () { setVisible(cb.checked); });
  }

  function start() {
    map = window.SalishMap;
    if (!map) return;
    addPanel();
    map.on("moveend", scheduleRefresh);
    var cb = document.getElementById("sndLayer");
    if (cb && cb.checked) setVisible(true);
    else if (visible) setVisible(true);
  }

  addPanel();
  window.addEventListener("salish:theme", applyTheme);
  if (window.SalishReady) start();
  else window.addEventListener("salish:ready", start);

  window.SalishSoundings = {
    setVisible: setVisible,
    isVisible: function () { return visible; },
    refresh: refresh,
    state: function () { return { visible: visible, feed: st.feed, rendered: st.rendered, note: st.note, legend: legendShown() }; }
  };
})();
