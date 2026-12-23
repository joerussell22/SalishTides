// SalishTides map: NOAA chart depths over a free base map, NOAA current
// stations with slack times, live NDBC wind, Seattle tides and moon phase.
// Tapping a marker opens a spot card: a zoomed NOAA chart of the area, the
// current right now in words, and a 24-hour chart from NOAA's 30-minute
// predictions. Data files are relative (./data/...) for GitHub Pages.
(function () {
  "use strict";
  var COMPASS = ["N", "NNE", "NE", "ENE", "E", "ESE", "SE", "SSE", "S", "SSW", "SW", "WSW", "W", "WNW", "NW", "NNW"];
  var CHART_EXPORT = "https://gis.charttools.noaa.gov/arcgis/rest/services/MCS/NOAAChartDisplay/MapServer/exts/MaritimeChartService/MapServer/export";
  var CHART = CHART_EXPORT + "?bbox={bbox-epsg-3857}&bboxSR=3857&imageSR=3857&size=512,512&format=png&transparent=true&f=image";
  var SAT = "https://basemap.nationalmap.gov/arcgis/rest/services/USGSImageryOnly/MapServer/tile/{z}/{y}/{x}";
  var markers = { currents: [], wind: [] };
  var HOUR = 3600000;

  function esc(s) { return String(s).replace(/[&<>"]/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]; }); }
  function pt(t, withDay) {
    var o = { timeZone: "America/Los_Angeles", hour: "numeric", minute: "2-digit" };
    if (withDay) { o.weekday = "short"; }
    return new Date(t).toLocaleString("en-US", o);
  }
  function short(t) { return pt(t).replace(" ", "").toLowerCase(); }
  function hourLabel(t) { return new Date(t).toLocaleString("en-US", { timeZone: "America/Los_Angeles", hour: "numeric" }).replace(" ", "").toLowerCase(); }
  function compass(deg) { return deg == null ? "" : COMPASS[Math.round(deg / 22.5) % 16]; }
  function inWords(ms) {
    var m = Math.max(0, Math.round(ms / 60000)), h = Math.floor(m / 60);
    return h ? h + " h " + (m % 60) + " min" : m + " min";
  }
  function arrow(deg) {
    return '<svg viewBox="0 0 24 24" style="transform:rotate(' + deg + 'deg)"><path d="M12 2 19 20 12 16 5 20Z" fill="#fff"/></svg>';
  }
  function getJSON(url) {
    return fetch(url, { cache: "no-store" }).then(function (r) { if (!r.ok) throw new Error("HTTP " + r.status); return r.json(); });
  }
  function valueAt(series, t) {
    for (var i = 1; i < series.length; i++) {
      var a = Date.parse(series[i - 1][0]), b = Date.parse(series[i][0]);
      if (t >= a && t <= b) return series[i - 1][1] + (series[i][1] - series[i - 1][1]) * (t - a) / (b - a);
    }
    return null;
  }
  function window24(series, t0, t1) {
    return series.map(function (p) { return [Date.parse(p[0]), p[1]]; }).filter(function (p) { return p[0] >= t0 - HOUR && p[0] <= t1 + HOUR; });
  }
  function hourTicks(x, t0, t1, yy) {
    var out = "";
    for (var h = Math.ceil(t0 / (6 * HOUR)) * 6 * HOUR; h <= t1; h += 6 * HOUR) out += '<text x="' + x(h).toFixed(1) + '" y="' + yy + '" class="tick">' + hourLabel(h) + "</text>";
    return out;
  }

  // ---- charts (plain SVG) ----
  // Current: flood above the line (blue), ebb below (amber), slack dots, a "now" marker.
  function currentChart(series, events, now) {
    var W = 340, H = 132, L = 8, R = 8, T = 14, B = 22;
    var t0 = now - 2 * HOUR, t1 = now + 22 * HOUR, pts = window24(series, t0, t1);
    if (pts.length < 3) return "";
    var max = Math.max(0.5, Math.max.apply(null, pts.map(function (p) { return Math.abs(p[1]); })));
    var x = function (t) { return L + (t - t0) / (t1 - t0) * (W - L - R); };
    var mid = T + (H - T - B) / 2, amp = (H - T - B) / 2 - 2;
    var y = function (v) { return mid - v / max * amp; };
    var line = pts.map(function (p, i) { return (i ? "L" : "M") + x(p[0]).toFixed(1) + " " + y(p[1]).toFixed(1); }).join("");
    var area = line + "L" + x(pts[pts.length - 1][0]).toFixed(1) + " " + mid + "L" + x(pts[0][0]).toFixed(1) + " " + mid + "Z";
    var dots = events.filter(function (e) { var t = Date.parse(e.time_utc); return e.type === "slack" && t >= t0 && t <= t1; }).map(function (e) {
      var cxn = x(Date.parse(e.time_utc)), cx = cxn.toFixed(1), anc = cxn > W - 40 ? "end" : cxn < 40 ? "start" : "middle";
      var v = valueAt(series, Date.parse(e.time_utc) + HOUR) || 0, ly = v > 0 ? mid + 17 : mid - 9;
      return '<circle cx="' + cx + '" cy="' + mid + '" r="5" class="slackdot"/><text x="' + cx + '" y="' + ly + '" class="slacklab" text-anchor="' + anc + '">' + esc(short(e.time_utc)) + "</text>";
    }).join("");
    // Slack window: about an hour either side of each slack (see guide sources).
    var wins = events.filter(function (e) { var t = Date.parse(e.time_utc); return e.type === "slack" && t >= t0 - HOUR && t <= t1 + HOUR; }).map(function (e) {
      var t = Date.parse(e.time_utc), a = Math.max(x(t - HOUR), L), b = Math.min(x(t + HOUR), W - R);
      return b > a ? '<rect x="' + a.toFixed(1) + '" y="' + T + '" width="' + (b - a).toFixed(1) + '" height="' + (H - T - B) + '" rx="6" class="slackwin"/>' : "";
    }).join("");
    var nx = x(now).toFixed(1), nv = valueAt(series, now);
    return '<svg class="chart" viewBox="0 0 ' + W + " " + H + '" role="img" aria-label="Current speed for the next 24 hours">' +
      '<defs><clipPath id="cf"><rect x="0" y="0" width="' + W + '" height="' + mid + '"/></clipPath><clipPath id="ce"><rect x="0" y="' + mid + '" width="' + W + '" height="' + H + '"/></clipPath>' +
      '<linearGradient id="gf" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#4FA3E0" stop-opacity=".6"/><stop offset="1" stop-color="#4FA3E0" stop-opacity=".05"/></linearGradient>' +
      '<linearGradient id="ge" x1="0" y1="1" x2="0" y2="0"><stop offset="0" stop-color="#E0A84F" stop-opacity=".6"/><stop offset="1" stop-color="#E0A84F" stop-opacity=".05"/></linearGradient></defs>' +
      '<text x="' + (W - R) + '" y="10" class="axis">FLOOD ▲</text><text x="' + (W - R) + '" y="' + (H - B - 2) + '" class="axis">EBB ▼</text>' +
      wins +
      '<line x1="' + L + '" x2="' + (W - R) + '" y1="' + mid + '" y2="' + mid + '" class="zero"/>' +
      '<path d="' + area + '" fill="url(#gf)" clip-path="url(#cf)"/><path d="' + area + '" fill="url(#ge)" clip-path="url(#ce)"/>' +
      '<path d="' + line + '" class="curve"/>' + dots +
      '<line x1="' + nx + '" x2="' + nx + '" y1="' + T + '" y2="' + (H - B) + '" class="nowline"/>' +
      (nv != null ? '<circle cx="' + nx + '" cy="' + y(nv).toFixed(1) + '" r="5" class="nowdot"/>' : "") +
      '<text x="' + nx + '" y="10" class="nowlab">now</text>' + hourTicks(x, t0, t1, H - 6) + "</svg>";
  }

  function tideChart(series, events, now) {
    var W = 340, H = 112, L = 8, R = 8, T = 18, B = 32;
    var t0 = now - 2 * HOUR, t1 = now + 22 * HOUR, pts = window24(series, t0, t1);
    if (pts.length < 3) return "";
    var vs = pts.map(function (p) { return p[1]; }), lo = Math.min.apply(null, vs) - 1, hi = Math.max.apply(null, vs) + 1;
    var x = function (t) { return L + (t - t0) / (t1 - t0) * (W - L - R); };
    var y = function (v) { return T + (hi - v) / (hi - lo) * (H - T - B); };
    var line = pts.map(function (p, i) { return (i ? "L" : "M") + x(p[0]).toFixed(1) + " " + y(p[1]).toFixed(1); }).join("");
    var area = line + "L" + x(pts[pts.length - 1][0]).toFixed(1) + " " + (H - B) + "L" + x(pts[0][0]).toFixed(1) + " " + (H - B) + "Z";
    var labs = events.filter(function (e) { var t = Date.parse(e.time_utc); return t >= t0 + HOUR && t <= t1 - HOUR; }).map(function (e) {
      var cx = x(Date.parse(e.time_utc)), cy = y(e.height_ft_mllw), up = e.type === "high", anc = cx > W - 50 ? "end" : cx < 50 ? "start" : "middle";
      return '<circle cx="' + cx.toFixed(1) + '" cy="' + cy.toFixed(1) + '" r="3.5" class="tidedot"/><text x="' + cx.toFixed(1) + '" y="' + (up ? cy - 6 : cy + 13).toFixed(1) + '" class="tidelab" text-anchor="' + anc + '">' + e.height_ft_mllw.toFixed(1) + " ft " + esc(short(e.time_utc)) + "</text>";
    }).join("");
    var nx = x(now).toFixed(1), nv = valueAt(series, now);
    return '<svg class="chart" viewBox="0 0 ' + W + " " + H + '" role="img" aria-label="Seattle tide height for the next 24 hours">' +
      '<defs><linearGradient id="gt" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#5FB3A3" stop-opacity=".5"/><stop offset="1" stop-color="#5FB3A3" stop-opacity="0"/></linearGradient></defs>' +
      '<path d="' + area + '" fill="url(#gt)"/><path d="' + line + '" class="curve tide"/>' + labs +
      '<line x1="' + nx + '" x2="' + nx + '" y1="' + T + '" y2="' + (H - B) + '" class="nowline"/>' +
      (nv != null ? '<circle cx="' + nx + '" cy="' + y(nv).toFixed(1) + '" r="5" class="nowdot"/>' : "") + hourTicks(x, t0, t1, H - 5) + "</svg>";
  }

  // ---- zoomed USGS satellite picture for the spot card (about 12 x 6 km) ----
  function heroURL(lat, lon) {
    var X = lon * 20037508.34 / 180, Y = Math.log(Math.tan((90 + lat) * Math.PI / 360)) * 6378137;
    var hw = 6000, hh = 3000;
    return "https://basemap.nationalmap.gov/arcgis/rest/services/USGSImageryOnly/MapServer/export?bbox=" +
      [X - hw, Y - hh, X + hw, Y + hh].map(Math.round).join(",") + "&bboxSR=3857&imageSR=3857&size=800,400&format=jpg&f=image";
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
    if (window.SalishDepth) window.SalishDepth.add(map); // depth.js: depth bands + 30 ft contours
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
      if (id === "bands") { if (window.SalishDepth) window.SalishDepth.setVisible(c.checked); return; }
      if (id === "chart") { if (map.getLayer("chart")) map.setLayoutProperty("chart", "visibility", c.checked ? "visible" : "none"); return; }
      markers[id].forEach(function (m) { m.getElement().style.display = c.checked ? "" : "none"; });
    });
  });

  // ---- spot card ----
  var card = document.getElementById("card"), sheet = document.getElementById("sheet");
  function openCard(html, lngLat) {
    card.innerHTML = html;
    card.hidden = false;
    sheet.classList.add("dim");
    requestAnimationFrame(function () { requestAnimationFrame(function () { card.classList.add("open"); }); });
    card.querySelector(".x").addEventListener("click", closeCard);
    if (window.SalishSpecies) window.SalishSpecies.render(card); // species.js: "How to fish here" tabs
    if (lngLat) { var ll = maplibregl.LngLat.convert(lngLat); try { window.dispatchEvent(new CustomEvent("salish:card", { detail: { lat: ll.lat, lon: ll.lng, el: card } })); } catch (e) { /* old browser */ } } // weather.js
    if (lngLat) map.easeTo({ center: lngLat, zoom: Math.max(map.getZoom(), 10.5), offset: [0, -150], duration: 700 });
  }
  function closeCard() {
    card.classList.remove("open");
    sheet.classList.remove("dim");
    setTimeout(function () { card.hidden = true; }, 260);
  }
  document.addEventListener("keydown", function (e) { if (e.key === "Escape" && !card.hidden) closeCard(); });
  // Hooks for add-on scripts (places.js): the map, the shared card, and a ready event on map load.
  window.SalishMap = map; window.SalishOpenCard = openCard; window.SalishCloseCard = closeCard;
  map.on("load", function () { window.SalishReady = true; window.dispatchEvent(new Event("salish:ready")); });

  function currentState(st, now) {
    var ev = st.events, prev = null, nextSlack = null, nextPeak = null;
    for (var i = 0; i < ev.length; i++) {
      var t = Date.parse(ev[i].time_utc);
      if (t <= now) prev = ev[i];
      else {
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
    return { phase: phase, nextSlack: nextSlack, nextPeak: nextPeak,
      upcoming: ev.filter(function (e) { return Date.parse(e.time_utc) > now && e.type === "slack"; }).slice(0, 4) };
  }

  function hero(lat, lon, chipClass, chipText, title) {
    return '<div class="hero"><div class="img" style="background-image:url(\'' + heroURL(lat, lon) + '\')"></div><div class="shade"></div>' +
      '<button class="x" aria-label="Close">×</button><span class="pin" aria-hidden="true"></span>' +
      '<div class="title"><span class="chip ' + chipClass + '">' + chipText + "</span><h3>" + esc(title) + "</h3></div></div>";
  }

  function currentCard(id, st) {
    var now = Date.now(), s = currentState(st, now);
    var dir = s.phase === "flood" ? st.flood_dir_deg : s.phase === "ebb" ? st.ebb_dir_deg : null;
    var speed = st.series_kt ? valueAt(st.series_kt, now) : null;
    var head = s.phase === "slack" ? "Slack water now" :
      (s.phase === "flood" ? "Flooding" : "Ebbing") + " toward " + compass(dir) + (speed != null ? " · " + Math.abs(speed).toFixed(1) + " kt" : "");
    var sub = s.nextSlack ? "Slack in " + inWords(Date.parse(s.nextSlack.time_utc) - now) + " · " + pt(s.nextSlack.time_utc) + ", " + s.nextSlack.label : "";
    var win = "";
    if (s.nextSlack) {
      var ts = Date.parse(s.nextSlack.time_utc), inWin = Math.abs(ts - now) <= HOUR;
      win = '<div class="slackbox' + (inWin ? " live" : "") + '"><b>' + (inWin ? "In the slack window now" : "Next slack window") + "</b>" +
        "<span>" + esc(pt(ts - HOUR) + " – " + pt(ts + HOUR)) + "</span><small>About an hour either side of slack is the classic window, especially for bottomfish and halibut.</small></div>";
    }
    var peak = s.nextPeak ? "Strongest next: " + s.nextPeak.speed_kt.toFixed(1) + " kt " + s.nextPeak.type + " at " + pt(s.nextPeak.time_utc) : "";
    return hero(st.lat, st.lon, s.phase, s.phase.toUpperCase(), st.spot) +
      '<div class="body"><div class="big">' + esc(head) + "</div>" + (sub ? '<div class="sub">' + esc(sub) + "</div>" : "") +
      (st.series_kt ? currentChart(st.series_kt, st.events, now) : "") +
      win +
      '<div class="pills">' + s.upcoming.map(function (e) { return '<span class="pill2"><b>' + esc(pt(e.time_utc, true)) + "</b>" + esc(e.label) + "</span>"; }).join("") + "</div>" +
      (peak ? '<div class="sub">' + esc(peak) + "</div>" : "") +
      '<p class="src">NOAA prediction, ' + esc(st.station_name) + (st.depth_ft ? ", " + Math.round(st.depth_ft) + " ft" : "") + '. Picture: USGS imagery. <a href="https://tidesandcurrents.noaa.gov/noaacurrents/predictions?id=' + esc(id) + '" target="_blank" rel="noopener">Source</a></p></div>';
  }

  function addCurrents(pred) {
    var now = Date.now();
    Object.keys(pred.currents || {}).forEach(function (id) {
      var st = pred.currents[id];
      if (st.lat == null || st.status !== "ok") return;
      var s = currentState(st, now);
      var dir = s.phase === "flood" ? st.flood_dir_deg : s.phase === "ebb" ? st.ebb_dir_deg : null;
      var el = document.createElement("button");
      el.className = "mk " + s.phase;
      el.setAttribute("aria-label", st.spot + " current, " + s.phase);
      el.innerHTML = dir == null ? '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="5" fill="#fff"/></svg>' : arrow(dir);
      el.addEventListener("click", function (ev) {
        ev.stopPropagation();
        openCard(currentCard(id, st), [st.lon, st.lat]);
        document.getElementById("slackNow").textContent = st.spot + ": " + (s.nextSlack ? pt(s.nextSlack.time_utc, true) + " (" + s.nextSlack.label + ")" : "none soon");
      });
      markers.currents.push(new maplibregl.Marker({ element: el }).setLngLat([st.lon, st.lat]).addTo(map));
    });
  }

  function showTide(pred) {
    var t = (pred.tides || {})["9447130"], out = document.getElementById("tideNow");
    if (!t || t.status !== "ok") { out.textContent = "Unavailable right now"; return; }
    var now = Date.now(), next = t.events.filter(function (e) { return Date.parse(e.time_utc) > now; })[0];
    var h = t.series_ft ? valueAt(t.series_ft, now) : null;
    out.textContent = (h != null ? h.toFixed(1) + " ft now" : "") + (next ? (h != null ? " · " : "") + (next.type === "high" ? "high " : "low ") + next.height_ft_mllw.toFixed(1) + " ft at " + pt(next.time_utc) : "");
    if (t.series_ft) document.getElementById("tideChart").innerHTML = tideChart(t.series_ft, t.events, now);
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
      var html = hero(s.lat, s.lon, "wind", "WIND", s.name) +
        '<div class="body"><div class="big">' + (ok ? "From " + compass(s.wind_dir_deg) + " · " + s.wind_kt + " kt" + (s.gust_kt != null ? ", gusts " + s.gust_kt : "") : "Reading unavailable right now") + "</div>" +
        (ok ? '<div class="sub">Observed ' + esc(pt(s.observed_utc, true)) + " PT</div>" : "") +
        '<p class="src">NOAA NDBC observation. Picture: USGS imagery. <a href="https://www.ndbc.noaa.gov/station_page.php?station=' + esc(id.toLowerCase()) + '" target="_blank" rel="noopener">Source</a></p></div>';
      el.addEventListener("click", function (ev) { ev.stopPropagation(); openCard(html, [s.lon, s.lat]); });
      markers.wind.push(new maplibregl.Marker({ element: el }).setLngLat([s.lon, s.lat]).addTo(map));
    });
  }

  // ---- moon (approximate, from the mean synodic month) ----
  (function () {
    var syn = 29.530588853, ref = Date.UTC(2000, 0, 6, 18, 14);
    var age = (((Date.now() - ref) / 86400000) % syn + syn) % syn;
    var names = ["New moon", "Waxing crescent", "First quarter", "Waxing gibbous", "Full moon", "Waning gibbous", "Last quarter", "Waning crescent"];
    var name = names[Math.floor((age / syn) * 8 + 0.5) % 8];
    var big = age < 2.5 || age > syn - 2.5 || Math.abs(age - syn / 2) < 2.5;
    document.getElementById("moonNow").textContent = name + (big ? " · bigger tide swings" : " · smaller tide swings");
  })();

  // ---- load data ----
  map.on("load", function () {
    getJSON("./data/live_obs.json").then(addWind).catch(function () {});
    getJSON("./data/predictions.json").then(function (pred) { addCurrents(pred); showTide(pred); })
      .catch(function () { document.getElementById("tideNow").textContent = "Unavailable right now"; });
  });
  map.on("click", function (e) {
    // Taps on add-on map layers (window.SalishTapLayers) open their own card; don't close it.
    var tl = (window.SalishTapLayers || []).filter(function (l) { return map.getLayer(l); });
    if (tl.length && map.queryRenderedFeatures(e.point, { layers: tl }).length) return;
    if (!card.hidden) closeCard();
  });

  if ("serviceWorker" in navigator) { navigator.serviceWorker.register("./sw.js").catch(function () {}); }
})();
