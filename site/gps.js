// SalishTides Live GPS Mode (DESIGN.md sections 22 + 23).
// Map Mode (default) stays clean with zero HUD over the water.
// Switching to Live GPS starts high-accuracy geolocation, accuracy ring,
// heading arrow, Screen Wake Lock, and ONE slim anchored bottom cockpit bar:
//   - Under you (depth band from NOAA BlueTopo depth tiles, chart depth MLLW)
//   - GPS speed (kt) vs target troll speed from selected species guide
//   - Nearest current station speed (shown separately, no invented target math)
//   - Next slack countdown at the nearest station
//   - WDFW marine area (point-in-polygon on ./data/marine_areas.geojson, hidden if unavailable)
//   - >=48 px "Drop private pin" button using discover.js's waypoint store
// Switching back to Map clears everything and stops GPS + Wake Lock.
(function () {
  "use strict";

  var KT_PER_MPS = 1.9438444924406;
  var HOUR = 3600000;
  var ACC_SRC = "gps-acc";
  var ACC_FILL = "gps-acc-fill";
  var ACC_LINE = "gps-acc-line";

  var state = {
    active: false,
    following: true,
    watchId: null,
    tickId: null,
    wakeLock: null,
    marker: null,
    pos: null, // { lat, lon, accuracy, speedMps, heading, ts }
    err: null,
    marineAreas: undefined, // undefined = not loaded, null = failed/absent, FeatureCollection = loaded
    speciesData: null,
    firstFixCentered: false
  };

  var ui = { seg: null, mapBtn: null, gpsBtn: null, bar: null, recenter: null, els: null };

  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }
  function map() { return window.SalishMap || null; }
  function nowMs() { return window.SalishTime ? window.SalishTime.now() : Date.now(); }
  function ptTime(t) {
    return new Date(t).toLocaleString("en-US", {
      timeZone: "America/Los_Angeles",
      hour: "numeric",
      minute: "2-digit"
    });
  }
  function inWords(ms) {
    var m = Math.max(0, Math.round(ms / 60000));
    var h = Math.floor(m / 60);
    return h ? h + " h " + (m % 60) + " min" : m + " min";
  }
  function ageLabel(ts) {
    if (!ts) return "waiting…";
    var s = Math.max(0, Math.round((Date.now() - ts) / 1000));
    if (s < 5) return "just now";
    if (s < 60) return s + "s ago";
    var m = Math.floor(s / 60);
    return m + "m ago";
  }
  function nmDist(lat1, lon1, lat2, lon2) {
    var R = 3440.065;
    var toRad = Math.PI / 180;
    var dLat = (lat2 - lat1) * toRad;
    var dLon = (lon2 - lon1) * toRad;
    var a = Math.sin(dLat / 2) * Math.sin(dLat / 2) +
      Math.cos(lat1 * toRad) * Math.cos(lat2 * toRad) * Math.sin(dLon / 2) * Math.sin(dLon / 2);
    return 2 * R * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  }

  // ---------- geometry helpers ----------
  function inRing(pt, ring) {
    var x = pt[0], y = pt[1], inside = false;
    for (var i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      var xi = ring[i][0], yi = ring[i][1];
      var xj = ring[j][0], yj = ring[j][1];
      if (((yi > y) !== (yj > y)) && (x < (xj - xi) * (y - yi) / (yj - yi) + xi)) inside = !inside;
    }
    return inside;
  }
  function inPoly(pt, geom) {
    if (!geom) return false;
    var polys = geom.type === "Polygon" ? [geom.coordinates] : geom.type === "MultiPolygon" ? geom.coordinates : [];
    for (var i = 0; i < polys.length; i++) {
      var p = polys[i];
      if (!p || !p.length) continue;
      if (inRing(pt, p[0])) {
        var inHole = false;
        for (var h = 1; h < p.length; h++) {
          if (inRing(pt, p[h])) { inHole = true; break; }
        }
        if (!inHole) return true;
      }
    }
    return false;
  }
  function accuracyCircle(lon, lat, radiusM) {
    var r = Math.max(2, Math.min(5000, Number(radiusM) || 10));
    var steps = 48;
    var dLat = r / 111320;
    var cosLat = Math.max(0.05, Math.cos(lat * Math.PI / 180));
    var dLon = r / (111320 * cosLat);
    var ring = [];
    for (var i = 0; i <= steps; i++) {
      var a = (i / steps) * Math.PI * 2;
      ring.push([lon + dLon * Math.cos(a), lat + dLat * Math.sin(a)]);
    }
    return {
      type: "FeatureCollection",
      features: [{ type: "Feature", properties: {}, geometry: { type: "Polygon", coordinates: [ring] } }]
    };
  }

  // ---------- data readers ----------
  function loadMarineAreas() {
    if (state.marineAreas !== undefined) return;
    state.marineAreas = null;
    fetch("./data/marine_areas.geojson", { cache: "no-cache" })
      .then(function (r) { return r.ok ? r.json() : null; })
      .then(function (fc) {
        if (fc && Array.isArray(fc.features)) {
          state.marineAreas = fc;
          if (state.active) renderBar();
        }
      })
      .catch(function () { state.marineAreas = null; });
  }

  function loadSpecies() {
    if (state.speciesData) return;
    if (window.SalishSpecies && typeof window.SalishSpecies.load === "function") {
      window.SalishSpecies.load().then(function (d) {
        state.speciesData = d;
        if (state.active) renderBar();
      }).catch(function () {});
    } else {
      fetch("./data/species.json", { cache: "no-cache" })
        .then(function (r) { return r.ok ? r.json() : null; })
        .then(function (d) {
          state.speciesData = d;
          if (state.active) renderBar();
        })
        .catch(function () {});
    }
  }

  function marineAreaAt(lat, lon) {
    var fc = state.marineAreas;
    if (!fc || !Array.isArray(fc.features)) return null;
    var pt = [lon, lat];
    for (var i = 0; i < fc.features.length; i++) {
      var f = fc.features[i];
      if (f && f.geometry && inPoly(pt, f.geometry)) {
        var p = f.properties || {};
        var code = p.area || p.area_id || p.maNumber || "";
        var name = p.name || p.maName || "";
        if (code || name) return { area: String(code), name: String(name) };
      }
    }
    return null;
  }

  function depthBandAt(lat, lon) {
    var m = map();
    if (!m || !m.getSource("depth")) return null;
    var f = null;
    try {
      if (m.getLayer("bands") && m.getLayoutProperty("bands", "visibility") !== "none") {
        f = m.queryRenderedFeatures(m.project([lon, lat]), { layers: ["bands"] })[0] || null;
      }
      if (!f) {
        var feats = m.querySourceFeatures("depth", { sourceLayer: "bands" }) || [];
        for (var i = 0; i < feats.length; i++) {
          if (feats[i] && feats[i].geometry && inPoly([lon, lat], feats[i].geometry)) {
            f = feats[i];
            break;
          }
        }
      }
    } catch (e) { return null; }
    if (!f || !f.properties) return null;
    var lo = f.properties.min_ft, hi = f.properties.max_ft;
    if (lo == null || hi == null) return null;
    return hi >= 9999 ? "Deeper than " + lo + " ft" : lo + "–" + hi + " ft";
  }

  function targetTrollInfo() {
    var S = window.SalishSpecies;
    var ids = S && typeof S.selectedList === "function" ? S.selectedList() : [];
    var picked = ids.length ? ids[0] : (S && typeof S.selected === "function" && S.selected() !== "all" ? S.selected() : null);
    if (!picked) return { range: null, label: "No fish selected", source: "Pick fish in guide" };
    var sp = state.speciesData && state.speciesData.species && state.speciesData.species[picked];
    if (!sp) return { range: null, label: picked, source: "Species guide" };
    var methods = Array.isArray(sp.methods) ? sp.methods : [];
    var lo = Infinity, hi = -Infinity;
    for (var i = 0; i < methods.length; i++) {
      var ts = methods[i] && methods[i].troll_speed_kt;
      if (Array.isArray(ts) && ts.length >= 2 && isFinite(ts[0]) && isFinite(ts[1])) {
        // Use the first primary trolling method with non-zero lower bound when present,
        // otherwise union valid troll ranges.
        if (ts[0] > 0 && !isFinite(lo)) {
          lo = Number(ts[0]);
          hi = Number(ts[1]);
          break;
        }
        lo = Math.min(lo, Number(ts[0]));
        hi = Math.max(hi, Number(ts[1]));
      }
    }
    var shortName = String(sp.name || picked).replace(/\s*\(.*?\)\s*/g, "").trim();
    if (!isFinite(lo) || !isFinite(hi)) {
      return { range: null, label: shortName, source: shortName + " guide (no troll speed)" };
    }
    return {
      range: [lo, hi],
      text: lo.toFixed(1) + "–" + hi.toFixed(1) + " kt",
      label: shortName,
      source: shortName + " guide"
    };
  }

  function valueAt(series, t) {
    if (!Array.isArray(series) || series.length < 2) return null;
    for (var i = 1; i < series.length; i++) {
      var a = Date.parse(series[i - 1][0]), b = Date.parse(series[i][0]);
      if (t >= a && t <= b && b > a) {
        return series[i - 1][1] + (series[i][1] - series[i - 1][1]) * (t - a) / (b - a);
      }
    }
    return null;
  }

  function speedFromEvents(events, t) {
    if (!Array.isArray(events) || events.length < 2) return null;
    for (var i = 1; i < events.length; i++) {
      var a = events[i - 1], b = events[i];
      var ta = Date.parse(a.time_utc), tb = Date.parse(b.time_utc);
      if (t >= ta && t <= tb && tb > ta) {
        var va = a.type === "slack" ? 0 : a.type === "ebb" ? -Number(a.speed_kt || 0) : Number(a.speed_kt || 0);
        var vb = b.type === "slack" ? 0 : b.type === "ebb" ? -Number(b.speed_kt || 0) : Number(b.speed_kt || 0);
        var f = (t - ta) / (tb - ta);
        return va + (vb - va) * (1 - Math.cos(Math.PI * f)) / 2;
      }
    }
    return null;
  }

  function nearestCurrent(lat, lon) {
    var P = window.SalishPredictions;
    var cur = (P && P.currents) || {};
    var best = null;
    Object.keys(cur).forEach(function (id) {
      var s = cur[id];
      if (!s || s.status !== "ok" || s.lat == null || s.lon == null) return;
      var d = nmDist(lat, lon, s.lat, s.lon);
      if (!best || d < best.d) best = { id: id, s: s, d: d };
    });
    if (!best) return null;
    var t = nowMs();
    var st = window.SalishCurrentState ? window.SalishCurrentState(best.id, t) : null;
    var spd = valueAt(best.s.series_kt, t);
    if (spd == null) spd = speedFromEvents(best.s.events, t);
    return { id: best.id, s: best.s, d: best.d, st: st, speedKt: spd };
  }

  // ---------- wake lock ----------
  function acquireWakeLock() {
    if (!state.active || !navigator.wakeLock || typeof navigator.wakeLock.request !== "function") return;
    if (state.wakeLock) return;
    navigator.wakeLock.request("screen").then(function (lock) {
      if (!state.active) {
        lock.release().catch(function () {});
        return;
      }
      state.wakeLock = lock;
      lock.addEventListener("release", function () {
        if (state.wakeLock === lock) state.wakeLock = null;
      });
    }).catch(function () { /* unsupported or blocked */ });
  }

  function releaseWakeLock() {
    var lock = state.wakeLock;
    state.wakeLock = null;
    if (lock && typeof lock.release === "function") {
      lock.release().catch(function () {});
    }
  }

  function onVisChange() {
    if (state.active && document.visibilityState === "visible") acquireWakeLock();
  }

  // ---------- map overlays (accuracy ring + position/heading marker) ----------
  function ensureAccLayers(m) {
    if (!m || !m.isStyleLoaded()) return false;
    if (!m.getSource(ACC_SRC)) {
      m.addSource(ACC_SRC, { type: "geojson", data: { type: "FeatureCollection", features: [] } });
    }
    if (!m.getLayer(ACC_FILL)) {
      m.addLayer({
        id: ACC_FILL,
        type: "fill",
        source: ACC_SRC,
        paint: { "fill-color": "#5FB3A3", "fill-opacity": 0.16 }
      });
    }
    if (!m.getLayer(ACC_LINE)) {
      m.addLayer({
        id: ACC_LINE,
        type: "line",
        source: ACC_SRC,
        paint: { "line-color": "#5FB3A3", "line-width": 1.5, "line-opacity": 0.6 }
      });
    }
    return true;
  }

  function clearMapOverlays() {
    if (state.marker) {
      state.marker.remove();
      state.marker = null;
    }
    var m = map();
    if (!m) return;
    try {
      if (m.getLayer(ACC_LINE)) m.removeLayer(ACC_LINE);
      if (m.getLayer(ACC_FILL)) m.removeLayer(ACC_FILL);
      if (m.getSource(ACC_SRC)) m.removeSource(ACC_SRC);
    } catch (e) { /* style may be reloading */ }
  }

  function updateMapOverlays() {
    var m = map();
    var p = state.pos;
    if (!m || !p || !state.active) return;
    if (ensureAccLayers(m)) {
      var src = m.getSource(ACC_SRC);
      if (src && typeof src.setData === "function") {
        src.setData(accuracyCircle(p.lon, p.lat, p.accuracy));
      }
    }
    if (!state.marker) {
      var el = document.createElement("div");
      el.className = "gps-me";
      el.setAttribute("aria-label", "Your GPS position");
      el.innerHTML = '<span class="gps-hdg" aria-hidden="true"><svg viewBox="0 0 24 24"><path d="M12 2 18 14 12 11 6 14Z" fill="#F2B35B"/></svg></span><span class="gps-dot"></span>';
      state.marker = new maplibregl.Marker({ element: el, anchor: "center" }).setLngLat([p.lon, p.lat]).addTo(m);
    } else {
      state.marker.setLngLat([p.lon, p.lat]);
    }
    var hdgEl = state.marker.getElement().querySelector(".gps-hdg");
    if (hdgEl) {
      if (p.heading != null && isFinite(p.heading) && p.heading >= 0) {
        hdgEl.style.display = "";
        hdgEl.style.transform = "rotate(" + Math.round(p.heading) + "deg)";
      } else {
        hdgEl.style.display = "none";
      }
    }
    if (state.following) {
      if (!state.firstFixCentered) {
        state.firstFixCentered = true;
        m.easeTo({ center: [p.lon, p.lat], zoom: Math.max(m.getZoom(), 13), duration: 600 });
      } else {
        m.easeTo({ center: [p.lon, p.lat], duration: 350 });
      }
    }
  }

  function onUserMove(e) {
    if (!state.active || !e || !e.originalEvent) return;
    if (state.following) {
      state.following = false;
      if (ui.recenter) ui.recenter.hidden = false;
    }
  }

  function recenter() {
    if (!state.active) return;
    state.following = true;
    if (ui.recenter) ui.recenter.hidden = true;
    var m = map();
    if (m && state.pos) {
      m.easeTo({ center: [state.pos.lon, state.pos.lat], zoom: Math.max(m.getZoom(), 13), duration: 500 });
    }
  }

  function onSourceData(e) {
    if (state.active && state.pos && e && e.sourceId === "depth" && e.isSourceLoaded) {
      renderBar();
    }
  }

  // ---------- geolocation callbacks ----------
  function onPos(position) {
    if (!state.active || !position || !position.coords) return;
    var c = position.coords;
    state.err = null;
    state.pos = {
      lat: c.latitude,
      lon: c.longitude,
      accuracy: c.accuracy,
      speedMps: c.speed,
      heading: c.heading,
      ts: position.timestamp || Date.now()
    };
    updateMapOverlays();
    renderBar();
  }

  function onErr(err) {
    if (!state.active) return;
    var msg = "GPS signal unavailable";
    if (err && err.code === 1) msg = "Location permission denied";
    else if (err && err.code === 2) msg = "GPS position unavailable";
    else if (err && err.code === 3) msg = "GPS fix timed out";
    state.err = msg;
    renderBar();
  }

  // ---------- cockpit bar rendering ----------
  function ensureBar() {
    if (!ui.recenter) {
      var rc = document.createElement("button");
      rc.type = "button";
      rc.id = "gpsRecenter";
      rc.className = "gps-recenter";
      rc.hidden = true;
      rc.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="3" fill="currentColor"/><path d="M12 2v4m0 12v4M2 12h4m12 0h4" stroke="currentColor" stroke-width="2" stroke-linecap="round"/><circle cx="12" cy="12" r="7" fill="none" stroke="currentColor" stroke-width="1.8"/></svg><span>Re-center</span>';
      rc.addEventListener("click", recenter);
      document.body.appendChild(rc);
      ui.recenter = rc;
    }
    if (!ui.bar) {
      var bar = document.createElement("section");
      bar.id = "gpsBar";
      bar.className = "gps-bar";
      bar.hidden = true;
      bar.setAttribute("aria-label", "Live GPS cockpit");
      bar.setAttribute("aria-live", "polite");
      bar.innerHTML =
        '<div class="gps-top">' +
          '<div class="gps-status">' +
            '<span class="gps-live-dot" aria-hidden="true"></span>' +
            '<span class="gps-age"></span>' +
            '<span class="gps-ma" title="WDFW Marine Area (WDFW GIS)" hidden></span>' +
          "</div>" +
          '<button type="button" class="gps-pin-btn" disabled>' +
            '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 21s-6-6.2-6-11a6 6 0 0 1 12 0c0 4.8-6 11-6 11Z" fill="none" stroke="currentColor" stroke-width="2"/><circle cx="12" cy="10" r="2.2" fill="currentColor"/></svg>' +
            "<span>Drop private pin</span>" +
          "</button>" +
        "</div>" +
        '<div class="gps-grid">' +
          '<div class="gps-cell" data-gps="depth"><span class="gps-k">Under you</span><b class="gps-v">—</b><small class="gps-s">chart depth, MLLW · NOAA BlueTopo</small></div>' +
          '<div class="gps-cell" data-gps="speed"><span class="gps-k">GPS vs troll</span><b class="gps-v">—</b><small class="gps-s">GPS · Species guide</small></div>' +
          '<div class="gps-cell" data-gps="current"><span class="gps-k">Current</span><b class="gps-v">—</b><small class="gps-s">NOAA CO-OPS</small></div>' +
          '<div class="gps-cell" data-gps="slack"><span class="gps-k">Next slack</span><b class="gps-v">—</b><small class="gps-s">NOAA CO-OPS</small></div>' +
        "</div>" +
        '<p class="gps-note">Planning reference, not navigation. Use your chartplotter.</p>';
      bar.querySelector(".gps-pin-btn").addEventListener("click", function () {
        if (!state.pos) return;
        if (window.SalishWaypoints && typeof window.SalishWaypoints.show === "function") {
          window.SalishWaypoints.show(state.pos.lat, state.pos.lon);
        }
      });
      document.body.appendChild(bar);
      ui.bar = bar;
      ui.els = {
        dot: bar.querySelector(".gps-live-dot"),
        age: bar.querySelector(".gps-age"),
        ma: bar.querySelector(".gps-ma"),
        pin: bar.querySelector(".gps-pin-btn"),
        depthV: bar.querySelector('[data-gps="depth"] .gps-v'),
        depthS: bar.querySelector('[data-gps="depth"] .gps-s'),
        speedV: bar.querySelector('[data-gps="speed"] .gps-v'),
        speedS: bar.querySelector('[data-gps="speed"] .gps-s'),
        curV: bar.querySelector('[data-gps="current"] .gps-v'),
        curS: bar.querySelector('[data-gps="current"] .gps-s'),
        slackV: bar.querySelector('[data-gps="slack"] .gps-v'),
        slackS: bar.querySelector('[data-gps="slack"] .gps-s')
      };
    }
  }

  function renderBar() {
    if (!ui.bar || !ui.els || !state.active) return;
    var p = state.pos;
    var statusText = state.err
      ? state.err
      : p
        ? "GPS · " + ageLabel(p.ts) + (p.accuracy != null && isFinite(p.accuracy) ? " · ±" + Math.round(p.accuracy) + " m" : "")
        : "GPS · waiting for fix…";

    var ma = p ? marineAreaAt(p.lat, p.lon) : null;

    // 1. Under you (depth band)
    var depthVal = p ? (depthBandAt(p.lat, p.lon) || "unknown") : "—";
    var depthMeta = "chart depth, MLLW · NOAA BlueTopo";

    // 2. GPS speed vs target troll speed
    var gpsKt = (p && p.speedMps != null && isFinite(p.speedMps) && p.speedMps >= 0)
      ? (p.speedMps * KT_PER_MPS).toFixed(1) + " kt"
      : "—";
    var troll = targetTrollInfo();
    var speedVal = gpsKt + (troll.text ? " / " + troll.text : "");
    var speedMeta = "GPS · " + troll.source;

    // 3. Nearest station current speed (separate) + 4. Next slack
    var near = p ? nearestCurrent(p.lat, p.lon) : null;
    var curVal = "—";
    var curMeta = "NOAA CO-OPS";
    var slackVal = "—";
    var slackMeta = "NOAA CO-OPS";
    if (near) {
      var st = near.st;
      var distStr = near.d.toFixed(1) + " nm";
      curMeta = "NOAA · " + near.s.spot + " (" + distStr + ")";
      slackMeta = "NOAA · " + near.s.spot;
      if (st && st.phase !== "none") {
        if (st.phase === "slack") {
          curVal = "Slack" + (near.speedKt != null ? " (" + Math.abs(near.speedKt).toFixed(1) + " kt)" : "");
        } else {
          curVal = (near.speedKt != null ? Math.abs(near.speedKt).toFixed(1) + " kt " : "") + st.phase;
        }
        if (st.nextSlack) {
          var delta = Date.parse(st.nextSlack.time_utc) - nowMs();
          slackVal = "in " + inWords(delta) + " · " + ptTime(st.nextSlack.time_utc);
          if (st.nextSlack.label) slackMeta = st.nextSlack.label + " · " + near.s.spot;
        }
      }
    }

    var e = ui.els;
    e.dot.classList.toggle("ok", !!(p && !state.err));
    e.age.textContent = statusText;
    if (ma) {
      e.ma.textContent = "Area " + ma.area + (ma.name ? " · " + ma.name : "");
      e.ma.hidden = false;
    } else {
      e.ma.textContent = "";
      e.ma.hidden = true;
    }
    e.pin.disabled = !p;
    e.depthV.textContent = depthVal;
    e.depthS.textContent = depthMeta;
    e.speedV.textContent = speedVal;
    e.speedS.textContent = speedMeta;
    e.curV.textContent = curVal;
    e.curS.textContent = curMeta;
    e.slackV.textContent = slackVal;
    e.slackS.textContent = slackMeta;
  }

  // ---------- mode switching ----------
  function syncSwitch() {
    if (ui.mapBtn) ui.mapBtn.setAttribute("aria-pressed", String(!state.active));
    if (ui.gpsBtn) ui.gpsBtn.setAttribute("aria-pressed", String(state.active));
  }

  function start() {
    if (state.active) return;
    state.active = true;
    state.following = true;
    state.firstFixCentered = false;
    state.err = null;
    syncSwitch();
    document.body.classList.add("gps-on");
    var layersPanel = document.getElementById("layers");
    var layersBtn = document.getElementById("layersBtn");
    if (layersPanel && !layersPanel.hidden) {
      layersPanel.hidden = true;
      if (layersBtn) layersBtn.setAttribute("aria-expanded", "false");
    }
    ensureBar();
    ui.bar.hidden = false;
    ui.recenter.hidden = true;
    loadMarineAreas();
    loadSpecies();
    acquireWakeLock();
    document.addEventListener("visibilitychange", onVisChange);

    var m = map();
    if (m) {
      m.on("dragstart", onUserMove);
      m.on("movestart", onUserMove);
      m.on("sourcedata", onSourceData);
    }
    window.addEventListener("salish:species", renderBar);
    window.addEventListener("salish:predictions", renderBar);

    if (navigator.geolocation && typeof navigator.geolocation.watchPosition === "function") {
      state.watchId = navigator.geolocation.watchPosition(onPos, onErr, {
        enableHighAccuracy: true,
        maximumAge: 5000,
        timeout: 15000
      });
    } else {
      state.err = "GPS unavailable in this browser";
    }

    renderBar();
    state.tickId = setInterval(renderBar, 1000);
  }

  function stop() {
    if (!state.active) return;
    state.active = false;
    state.following = true;
    state.firstFixCentered = false;
    state.err = null;
    state.pos = null;
    syncSwitch();
    document.body.classList.remove("gps-on");

    if (state.watchId != null && navigator.geolocation && typeof navigator.geolocation.clearWatch === "function") {
      navigator.geolocation.clearWatch(state.watchId);
    }
    state.watchId = null;

    if (state.tickId != null) {
      clearInterval(state.tickId);
      state.tickId = null;
    }

    document.removeEventListener("visibilitychange", onVisChange);
    releaseWakeLock();

    var m = map();
    if (m) {
      m.off("dragstart", onUserMove);
      m.off("movestart", onUserMove);
      m.off("sourcedata", onSourceData);
    }
    window.removeEventListener("salish:species", renderBar);
    window.removeEventListener("salish:predictions", renderBar);

    clearMapOverlays();
    if (ui.bar) ui.bar.hidden = true;
    if (ui.recenter) ui.recenter.hidden = true;
  }

  function mountSwitch() {
    if (ui.seg) return;
    var tools = document.querySelector(".bar .tools");
    if (!tools) return;
    var seg = document.createElement("div");
    seg.className = "gps-seg";
    seg.setAttribute("role", "group");
    seg.setAttribute("aria-label", "Mode");
    seg.innerHTML =
      '<button type="button" class="gps-segb" data-mode="map" aria-pressed="true">Map</button>' +
      '<button type="button" class="gps-segb" data-mode="gps" aria-pressed="false">Live GPS</button>';
    tools.insertBefore(seg, tools.firstChild);
    ui.seg = seg;
    ui.mapBtn = seg.querySelector('[data-mode="map"]');
    ui.gpsBtn = seg.querySelector('[data-mode="gps"]');
    ui.mapBtn.addEventListener("click", stop);
    ui.gpsBtn.addEventListener("click", start);
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", mountSwitch);
  else mountSwitch();

  window.SalishGPS = {
    start: start,
    stop: stop,
    recenter: recenter,
    isActive: function () { return state.active; },
    state: state
  };
})();
