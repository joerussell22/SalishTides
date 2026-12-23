// SalishTides map: NOAA chart depths over a free base map, NOAA current
// stations with slack times, live NDBC wind, Seattle tides and moon phase.
// Data files are relative (./data/...) so the site works on GitHub Pages.
(function () {
  "use strict";
  var COMPASS = ["N", "NNE", "NE", "ENE", "E", "ESE", "SE", "SSE", "S", "SSW", "SW", "WSW", "W", "WNW", "NW", "NNW"];
  var CHART = "https://gis.charttools.noaa.gov/arcgis/rest/services/MCS/NOAAChartDisplay/MapServer/exts/MaritimeChartService/MapServer/export?bbox={bbox-epsg-3857}&bboxSR=3857&imageSR=3857&size=512,512&format=png&transparent=true&f=image";
  var SAT = "https://basemap.nationalmap.gov/arcgis/rest/services/USGSImageryOnly/MapServer/tile/{z}/{y}/{x}";
  var markers = { currents: [], wind: [] };

  function esc(s) { return String(s).replace(/[&<>"]/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]; }); }
  function pt(iso, withDay) {
    var o = { timeZone: "America/Los_Angeles", hour: "numeric", minute: "2-digit" };
    if (withDay) { o.weekday = "short"; }
    return new Date(iso).toLocaleString("en-US", o);
  }
  function compass(deg) { return deg == null ? "" : COMPASS[Math.round(deg / 22.5) % 16]; }
  function arrow(deg) {
    return '<svg viewBox="0 0 24 24" style="transform:rotate(' + deg + 'deg)"><path d="M12 2 19 20 12 16 5 20Z" fill="#fff"/></svg>';
  }
  function getJSON(url) {
    return fetch(url, { cache: "no-store" }).then(function (r) { if (!r.ok) throw new Error("HTTP " + r.status); return r.json(); });
  }

  // ---- map ----
  var map = new maplibregl.Map({
    container: "map",
    style: "https://tiles.openfreemap.org/styles/liberty",
    center: [-122.48, 47.78],
    zoom: 9.2,
    minZoom: 6,
    maxZoom: 17,
    attributionControl: { compact: true, customAttribution: "Depths: NOAA ENC chart display · Imagery: USGS · Data: NOAA CO-OPS, NDBC" }
  });
  map.addControl(new maplibregl.NavigationControl({ showCompass: true }), "bottom-right");
  map.addControl(new maplibregl.GeolocateControl({ positionOptions: { enableHighAccuracy: true }, trackUserLocation: true }), "bottom-right");
  map.addControl(new maplibregl.ScaleControl({ unit: "nautical" }), "bottom-left");

  map.on("load", function () {
    map.addSource("sat", { type: "raster", tiles: [SAT], tileSize: 256, maxzoom: 16, attribution: "USGS The National Map" });
    map.addLayer({ id: "sat", type: "raster", source: "sat", layout: { visibility: "none" } });
    map.addSource("chart", { type: "raster", tiles: [CHART], tileSize: 512, attribution: "NOAA Office of Coast Survey" });
    map.addLayer({ id: "chart", type: "raster", source: "chart", paint: { "raster-opacity": 0.9 } });
  });

  // ---- layers panel ----
  var btn = document.getElementById("layersBtn"), panel = document.getElementById("layers");
  btn.addEventListener("click", function () {
    var open = panel.hidden; panel.hidden = !open; btn.setAttribute("aria-expanded", String(open));
  });
  document.querySelectorAll('input[name="base"]').forEach(function (r) {
    r.addEventListener("change", function () {
      if (map.getLayer("sat")) map.setLayoutProperty("sat", "visibility", r.value === "sat" && r.checked ? "visible" : "none");
    });
  });
  document.querySelectorAll("input[data-layer]").forEach(function (c) {
    c.addEventListener("change", function () {
      var id = c.getAttribute("data-layer");
      if (id === "chart") { if (map.getLayer("chart")) map.setLayoutProperty("chart", "visibility", c.checked ? "visible" : "none"); return; }
      markers[id].forEach(function (m) { m.getElement().style.display = c.checked ? "" : "none"; });
    });
  });

  // ---- currents and slack ----
  function currentState(st, now) {
    var ev = st.events, prev = null, next = null, nextSlack = null, nextPeak = null;
    for (var i = 0; i < ev.length; i++) {
      var t = Date.parse(ev[i].time_utc);
      if (t <= now) prev = ev[i];
      else {
        if (!next) next = ev[i];
        if (!nextSlack && ev[i].type === "slack") nextSlack = ev[i];
        if (!nextPeak && ev[i].type !== "slack") nextPeak = ev[i];
      }
    }
    var phase = "slack";
    if (prev) {
      if (prev.type === "flood" || prev.type === "ebb") phase = prev.type;
      else if (prev.label === "before flood") phase = "flood";
      else if (prev.label === "before ebb") phase = "ebb";
    }
    if (nextSlack && Date.parse(nextSlack.time_utc) - now < 20 * 60000) phase = "slack";
    return { phase: phase, nextSlack: nextSlack, nextPeak: nextPeak, upcoming: ev.filter(function (e) { return Date.parse(e.time_utc) > now && e.type === "slack"; }).slice(0, 4) };
  }

  function slackLine(s) {
    return s ? pt(s.time_utc, true) + " (" + s.label + ")" : "none in the next few days";
  }

  function addCurrents(pred) {
    var now = Date.now();
    Object.keys(pred.currents || {}).forEach(function (id) {
      var st = pred.currents[id], loc = st;
      if (loc.lat == null || st.status !== "ok") return;
      var s = currentState(st, now);
      var dir = s.phase === "flood" ? st.flood_dir_deg : s.phase === "ebb" ? st.ebb_dir_deg : null;
      var el = document.createElement("button");
      el.className = "mk " + s.phase;
      el.setAttribute("aria-label", st.spot + " current, " + s.phase);
      el.innerHTML = dir == null ? '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="5" fill="#fff"/></svg>' : arrow(dir);
      var phaseText = s.phase === "slack" ? "Near slack now" :
        (s.phase === "flood" ? "Flooding" : "Ebbing") + " toward " + compass(dir) + " (" + Math.round(dir) + "°)";
      var peak = s.nextPeak ? "Next peak: " + s.nextPeak.speed_kt.toFixed(1) + " kt " + s.nextPeak.type + " at " + pt(s.nextPeak.time_utc, true) : "";
      var html = '<div class="pop"><h3>' + esc(st.spot) + '</h3><div class="now">' + esc(phaseText) + "</div>" +
        "<div>Slack times:</div><ul>" + s.upcoming.map(function (e) { return "<li>" + esc(pt(e.time_utc, true)) + " · " + esc(e.label) + "</li>"; }).join("") + "</ul>" +
        (peak ? "<div>" + esc(peak) + "</div>" : "") +
        '<p class="src">NOAA prediction for ' + esc(st.station_name) + (st.depth_ft ? ", at " + Math.round(st.depth_ft) + " ft" : "") + '. <a href="https://tidesandcurrents.noaa.gov/noaacurrents/predictions?id=' + esc(id) + '" target="_blank" rel="noopener">Source</a></p></div>';
      var m = new maplibregl.Marker({ element: el }).setLngLat([loc.lon, loc.lat]).setPopup(new maplibregl.Popup({ offset: 22 }).setHTML(html)).addTo(map);
      el.addEventListener("click", function () { document.getElementById("slackNow").textContent = st.spot + ": " + slackLine(s.nextSlack); });
      markers.currents.push(m);
    });
  }

  function showTide(pred) {
    var t = (pred.tides || {})["9447130"], out = document.getElementById("tideNow");
    if (!t || t.status !== "ok") { out.textContent = "Unavailable right now"; return; }
    var now = Date.now(), next = t.events.filter(function (e) { return Date.parse(e.time_utc) > now; }).slice(0, 2);
    out.textContent = next.map(function (e) { return (e.type === "high" ? "High " : "Low ") + e.height_ft_mllw.toFixed(1) + " ft " + pt(e.time_utc); }).join(" · ");
  }

  // ---- wind ----
  function addWind(obs) {
    Object.keys(obs.stations || {}).forEach(function (id) {
      var s = obs.stations[id];
      if (s.lat == null || s.lon == null) return;
      var el = document.createElement("button");
      el.className = "mk wind";
      var ok = s.status === "ok" && s.wind_kt != null;
      el.setAttribute("aria-label", s.name + " wind");
      el.innerHTML = ok && s.wind_dir_deg != null ? arrow((s.wind_dir_deg + 180) % 360) : '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="4" fill="#AEB9C5"/></svg>';
      var html = '<div class="pop"><h3>' + esc(s.name) + "</h3>" + (ok ?
        '<div class="now">Wind from ' + compass(s.wind_dir_deg) + " " + s.wind_kt + " kt" + (s.gust_kt != null ? ", gusts " + s.gust_kt : "") + "</div>" +
        "<div>Observed " + esc(pt(s.observed_utc, true)) + " PT</div>" : '<div class="now">Reading unavailable right now</div>') +
        '<p class="src">NOAA NDBC observation. <a href="https://www.ndbc.noaa.gov/station_page.php?station=' + esc(id.toLowerCase()) + '" target="_blank" rel="noopener">Source</a></p></div>';
      markers.wind.push(new maplibregl.Marker({ element: el }).setLngLat([s.lon, s.lat]).setPopup(new maplibregl.Popup({ offset: 20 }).setHTML(html)).addTo(map));
    });
  }

  // ---- moon (approximate, from the mean synodic month) ----
  (function () {
    var syn = 29.530588853, ref = Date.UTC(2000, 0, 6, 18, 14);
    var age = (((Date.now() - ref) / 86400000) % syn + syn) % syn;
    var names = ["New moon", "Waxing crescent", "First quarter", "Waxing gibbous", "Full moon", "Waning gibbous", "Last quarter", "Waning crescent"];
    var name = names[Math.floor((age / syn) * 8 + 0.5) % 8];
    var big = age < 2.5 || age > syn - 2.5 || Math.abs(age - syn / 2) < 2.5;
    document.getElementById("moonNow").textContent = name + (big ? " · bigger tide swings this week" : " · smaller tide swings");
  })();

  // ---- load data ----
  map.on("load", function () {
    getJSON("./data/live_obs.json").then(addWind).catch(function () {});
    getJSON("./data/predictions.json").then(function (pred) { addCurrents(pred); showTide(pred); }).catch(function () { document.getElementById("tideNow").textContent = "Unavailable right now"; });
  });

  if ("serviceWorker" in navigator) { navigator.serviceWorker.register("./sw.js").catch(function () {}); }
})();
