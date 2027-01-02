// SalishTides Live GPS Mode (rebuilt for §25 Blackboard Blueprint).
// Map Mode is default (0 geolocation calls on load). Tapping Live GPS starts
// watchPosition, shows one slim HUD bar with real Marine Area + nearest NOAA
// current station (capped at 13.5 nm) + WDFW rules link, and fails closed.
(function () {
  "use strict";
  var MAX_NM = 13.5, SRC = "st-gps-fix";
  var watchId = null, active = false, following = true, lastFix = null;
  var marineGeo = null, marineLoad = null, ctrlBtn = null, barEl = null;

  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }
  function safeURL(u) { return /^https:\/\//i.test(u || "") ? u : ""; }
  function distNm(a1, o1, a2, o2) {
    var R = 3440.065, r = Math.PI / 180, da = (a2 - a1) * r, dn = (o2 - o1) * r;
    var h = Math.sin(da / 2) * Math.sin(da / 2) + Math.cos(a1 * r) * Math.cos(a2 * r) * Math.sin(dn / 2) * Math.sin(dn / 2);
    return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)));
  }
  function inRing(lon, lat, ring) {
    var inside = false;
    for (var i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      var xi = ring[i][0], yi = ring[i][1], xj = ring[j][0], yj = ring[j][1];
      if (((yi > lat) !== (yj > lat)) && (lon < (xj - xi) * (lat - yi) / ((yj - yi) || 1e-12) + xi)) inside = !inside;
    }
    return inside;
  }
  function inPoly(lon, lat, rings) {
    if (!rings || !rings.length || !inRing(lon, lat, rings[0])) return false;
    for (var i = 1; i < rings.length; i++) if (inRing(lon, lat, rings[i])) return false;
    return true;
  }
  function lookupMarineArea(lat, lon, geo) {
    var g = geo || marineGeo, fs = g && g.features;
    if (!Array.isArray(fs)) return null;
    for (var i = 0; i < fs.length; i++) {
      var geom = fs[i] && fs[i].geometry;
      if (!geom) continue;
      if (geom.type === "Polygon" && inPoly(lon, lat, geom.coordinates)) return fs[i].properties || null;
      if (geom.type === "MultiPolygon") for (var k = 0; k < geom.coordinates.length; k++) if (inPoly(lon, lat, geom.coordinates[k])) return fs[i].properties || null;
    }
    return null;
  }
  function nearestStation(lat, lon, pred) {
    var cur = pred && pred.currents, best = null;
    if (!cur) return null;
    Object.keys(cur).forEach(function (id) {
      var st = cur[id];
      if (!st || st.status !== "ok" || typeof st.lat !== "number" || typeof st.lon !== "number") return;
      var nm = distNm(lat, lon, st.lat, st.lon);
      if (nm <= MAX_NM && (!best || nm < best.nm)) best = { id: id, st: st, nm: nm };
    });
    return best;
  }
  function formatCoords(lat, lon) { return Math.abs(lat).toFixed(4) + "°" + (lat >= 0 ? "N" : "S") + ", " + Math.abs(lon).toFixed(4) + "°" + (lon >= 0 ? "E" : "W"); }
  function clockStr(iso) {
    var ms = Date.parse(iso);
    if (isNaN(ms)) return "";
    return (window.SalishTime && window.SalishTime.clock) ? window.SalishTime.clock(ms) : new Date(ms).toLocaleTimeString("en-US", { timeZone: "America/Los_Angeles", hour: "numeric", minute: "2-digit" });
  }
  function ensureMarineGeo() {
    if (marineGeo) return Promise.resolve(marineGeo);
    if (marineLoad) return marineLoad;
    var get = window.fetchOnce ? window.fetchOnce("./data/marine_areas.geojson")
      : fetch("./data/marine_areas.geojson").then(function (r) { if (!r.ok) throw new Error("HTTP " + r.status); return r.json(); });
    marineLoad = get.then(function (g) { marineGeo = g; return g; }).catch(function () { marineLoad = null; return null; });
    return marineLoad;
  }
  function ensureBar() {
    if (barEl) return barEl;
    barEl = document.createElement("aside");
    barEl.id = "gpsBar"; barEl.className = "gps-bar"; barEl.hidden = true;
    barEl.setAttribute("role", "region"); barEl.setAttribute("aria-label", "Live GPS status"); barEl.setAttribute("aria-live", "polite");
    document.body.appendChild(barEl);
    barEl.addEventListener("click", function (e) {
      var btn = e.target.closest && e.target.closest("button[data-gps-act]");
      if (!btn) return;
      var act = btn.getAttribute("data-gps-act");
      if (act === "stop") stop();
      else if (act === "retry") start();
      else if (act === "recenter" && lastFix) { following = true; centerOnFix(lastFix); render(); }
      else if (act === "station") { var id = btn.getAttribute("data-station-id"); if (id && window.SalishOpenCurrent) window.SalishOpenCurrent(id); }
    });
    return barEl;
  }
  function setMapDot(fix) {
    var map = window.SalishMap;
    if (!map || !map.isStyleLoaded || !map.isStyleLoaded()) return;
    var fc = { type: "FeatureCollection", features: fix ? [{ type: "Feature", geometry: { type: "Point", coordinates: [fix.lon, fix.lat] }, properties: {} }] : [] };
    if (map.getSource(SRC)) { map.getSource(SRC).setData(fc); return; }
    if (!fix) return;
    map.addSource(SRC, { type: "geojson", data: fc });
    map.addLayer({ id: SRC + "-halo", type: "circle", source: SRC, paint: { "circle-radius": 14, "circle-color": "#D9B44A", "circle-opacity": 0.22 } });
    map.addLayer({ id: SRC + "-dot", type: "circle", source: SRC, paint: { "circle-radius": 6, "circle-color": "#D9B44A", "circle-stroke-width": 2, "circle-stroke-color": "#0F1622" } });
  }
  function centerOnFix(fix) {
    var map = window.SalishMap;
    if (!map || !fix) return;
    map.easeTo({ center: [fix.lon, fix.lat], zoom: Math.max(map.getZoom(), 11.5), duration: (window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches) ? 0 : 400 });
  }
  function render(errText) {
    var el = ensureBar();
    if (!active && !errText) { el.hidden = true; return; }
    el.hidden = false;
    var parts = [], srcs = [];
    if (errText) {
      parts.push('<span class="gps-pill"><i class="gps-dot warn" aria-hidden="true"></i>' + esc(errText) + "</span>");
      parts.push('<button type="button" class="gps-pill" data-gps-act="retry">Retry</button>');
    } else if (!lastFix) {
      parts.push('<span class="gps-pill"><i class="gps-dot" aria-hidden="true"></i>Locating GPS…</span>');
    } else {
      srcs.push("Device GPS");
      var ma = lookupMarineArea(lastFix.lat, lastFix.lon);
      var near = nearestStation(lastFix.lat, lastFix.lon, window.SalishPredictions);
      var acc = typeof lastFix.acc === "number" && isFinite(lastFix.acc) ? " ±" + Math.round(lastFix.acc) + " m" : "";
      parts.push('<span class="gps-pill' + (ma || near ? " gps-coords" : "") + '"><i class="gps-dot" aria-hidden="true"></i>GPS' + esc(acc) + " · " + esc(formatCoords(lastFix.lat, lastFix.lon)) + "</span>");
      if (ma && ma.area) {
        srcs.push("WDFW");
        var url = safeURL(ma.wdfw_url);
        parts.push(url ? '<a class="gps-pill gps-link" href="' + esc(url) + '" target="_blank" rel="noopener noreferrer">WDFW MA ' + esc(ma.area) + " rules ↗</a>"
          : '<span class="gps-pill">MA ' + esc(ma.area) + (ma.name ? " · " + esc(ma.name) : "") + "</span>");
      }
      if (near) {
        srcs.push("NOAA CO-OPS");
        var cs = window.SalishCurrentState ? window.SalishCurrentState(near.id) : null;
        var curTxt = near.st.spot + " (" + near.nm.toFixed(1) + " nm)";
        if (cs && cs.phase && cs.phase !== "none" && typeof cs.speed === "number" && isFinite(cs.speed)) curTxt += " · " + Math.abs(cs.speed).toFixed(1) + " kt " + cs.phase + " (predicted)";
        if (cs && cs.nextSlack && cs.nextSlack.time_utc) { var t = clockStr(cs.nextSlack.time_utc); if (t) curTxt += " · Slack " + t; }
        parts.push('<button type="button" class="gps-pill" data-gps-act="station" data-station-id="' + esc(near.id) + '">' + esc(curTxt) + "</button>");
      }
      if (!following) parts.push('<button type="button" class="gps-pill" data-gps-act="recenter">Re-center</button>');
    }
    var srcNote = srcs.length ? " · " + srcs.join(" · ") : "";
    var prev = el.querySelector && el.querySelector(".gps-track"), sl = prev ? prev.scrollLeft : 0;
    el.innerHTML = '<div class="gps-row"><div class="gps-track">' + parts.join("") + '</div><button type="button" class="gps-close" data-gps-act="stop" aria-label="Exit Live GPS mode">×</button></div><p class="gps-fine">Planning only — not for navigation.' + esc(srcNote) + "</p>";
    if (sl) { var cur = el.querySelector && el.querySelector(".gps-track"); if (cur) cur.scrollLeft = sl; }
  }
  function onPos(pos) {
    if (!active || !pos || !pos.coords) return;
    lastFix = { lat: pos.coords.latitude, lon: pos.coords.longitude, acc: pos.coords.accuracy };
    setMapDot(lastFix);
    if (following) centerOnFix(lastFix);
    render();
  }
  function stopWatch() { if (watchId != null && navigator.geolocation) { navigator.geolocation.clearWatch(watchId); watchId = null; } }
  function onErr(err) {
    stopWatch(); active = false;
    if (ctrlBtn) ctrlBtn.setAttribute("aria-pressed", "false");
    setMapDot(null);
    var msg = err && err.code === 1 ? "Location permission denied — Map Mode active" : err && err.code === 3 ? "GPS timed out — Map Mode active" : "GPS unavailable — Map Mode active";
    render(msg);
  }
  function start() {
    if (!navigator.geolocation) { onErr({ code: 2 }); return; }
    stopWatch(); active = true; following = true; lastFix = null;
    if (ctrlBtn) ctrlBtn.setAttribute("aria-pressed", "true");
    ensureMarineGeo().then(function () { if (active && lastFix) render(); });
    render();
    watchId = navigator.geolocation.watchPosition(onPos, onErr, { enableHighAccuracy: true, timeout: 15000, maximumAge: 5000 });
  }
  function stop() {
    stopWatch(); active = false; lastFix = null;
    if (ctrlBtn) ctrlBtn.setAttribute("aria-pressed", "false");
    setMapDot(null); if (barEl) barEl.hidden = true;
  }
  function mountControl() {
    var map = window.SalishMap;
    if (!map || ctrlBtn) return;
    map.addControl({
      onAdd: function () {
        var wrap = document.createElement("div");
        wrap.className = "maplibregl-ctrl maplibregl-ctrl-group";
        ctrlBtn = document.createElement("button");
        ctrlBtn.id = "gpsBtn"; ctrlBtn.type = "button"; ctrlBtn.className = "gps-ctrl-btn";
        ctrlBtn.setAttribute("aria-label", "Live GPS mode"); ctrlBtn.setAttribute("aria-pressed", "false"); ctrlBtn.title = "Live GPS mode";
        ctrlBtn.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="4"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3"/></svg><span>GPS</span>';
        ctrlBtn.addEventListener("click", function () { if (active) stop(); else start(); });
        wrap.appendChild(ctrlBtn);
        return wrap;
      },
      onRemove: function () {}
    }, "bottom-right");
    map.on("dragstart", function () { if (active && following) { following = false; render(); } });
    map.on("styledata", function () { if (active && lastFix) setMapDot(lastFix); });
  }
  if (typeof document !== "undefined") {
    if (window.SalishReady && window.SalishMap) mountControl();
    else window.addEventListener("salish:ready", mountControl);
    window.addEventListener("salish:predictions", function () { if (active && lastFix) render(); });
    document.addEventListener("keydown", function (e) { if (e.key === "Escape" && active && !e.defaultPrevented &&
        !document.querySelector('dialog[open], [role="dialog"]:not([hidden]), #card:not([hidden]), #layers:not([hidden])')) stop(); });
  }
  window.SalishGPS = { start: start, stop: stop, active: function () { return active; }, lookupMarineArea: lookupMarineArea, nearestStation: nearestStation, formatCoords: formatCoords };
})();
