// SalishTides lake stocking tracker. Reads ./data/stocking.json (built by
// scripts/fetch_stocking.py from WDFW's "Fish Plants" dataset on data.wa.gov,
// last 120 days statewide) and adds:
//  - a FRESH WATER group in the Layers panel with a "Recently stocked lakes"
//    checkbox: fish markers sized by fish planted, glowing when the last plant
//    was within 14 days. Only lakes WDFW's own lake points place get a marker;
//    nothing is positioned by guesswork.
//  - a "Stocked this week" list (filter by county, widen to 30/120 days).
//  - a spot card per water: a timeline of recent plants with "X days ago"
//    chips and links to the WDFW report and the data.wa.gov dataset.
(function () {
  "use strict";
  var DATA = "./data/stocking.json";
  var GLOW_DAYS = 14;
  var data = null, list = null, range = 7, county = "all", lastFocus = null;
  var tapLayers = window.SalishTapLayers = window.SalishTapLayers || [];

  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }
  function safeURL(u) { return /^https:\/\//i.test(u || "") ? u : ""; }
  function num(n) { return Number(n).toLocaleString("en-US"); }
  function todayPT() { return new Date(window.SalishTime ? window.SalishTime.now() : Date.now()).toLocaleDateString("en-CA", { timeZone: "America/Los_Angeles" }); }
  function dayNum(iso) { var p = iso.split("-"); return Date.UTC(+p[0], +p[1] - 1, +p[2]) / 86400000; }
  function daysAgo(iso) { return Math.max(0, Math.round(dayNum(todayPT()) - dayNum(iso))); }
  function agoText(d) { return d === 0 ? "Today" : d === 1 ? "Yesterday" : d + " days ago"; }
  function niceDate(iso) {
    var p = iso.split("-");
    return new Date(Date.UTC(+p[0], +p[1] - 1, +p[2], 12)).toLocaleDateString("en-US", { timeZone: "UTC", weekday: "short", month: "short", day: "numeric" });
  }
  function size(p) {
    var f = p.fish_per_lb;
    if (!f) return p.lifestage || "";
    var s = f < 1 ? "about " + (Math.round(10 / f) / 10) + " lb each" : f + " fish/lb";
    return (p.lifestage ? p.lifestage + " · " : "") + s;
  }
  function recentPlants(w, days) { return w.plants.filter(function (p) { return daysAgo(p.date) <= days; }); }

  // ---- card ----
  function heroURL(lat, lon) {
    var X = lon * 20037508.34 / 180, Y = Math.log(Math.tan((90 + lat) * Math.PI / 360)) * 6378137;
    var k = 1 / Math.cos(lat * Math.PI / 180), hw = 1500 * k, hh = 750 * k;
    return "https://basemap.nationalmap.gov/arcgis/rest/services/USGSImageryOnly/MapServer/export?bbox=" +
      [X - hw, Y - hh, X + hw, Y + hh].map(Math.round).join(",") + "&bboxSR=3857&imageSR=3857&size=800,400&format=jpg&f=image";
  }
  function cardHTML(w) {
    var d = daysAgo(w.last_date), fresh = d <= GLOW_DAYS;
    var img = w.lat != null ? '<div class="img" style="background-image:url(\'' + heroURL(w.lat, w.lon) + '\')"></div>' : '<div class="img st-noimg"></div>';
    var head = '<div class="hero' + (w.lat == null ? " st-short" : "") + '">' + img + '<div class="shade"></div>' +
      '<button class="x" aria-label="Close">×</button>' + (w.lat != null ? '<span class="pin st-pin" aria-hidden="true"></span>' : "") +
      '<div class="title"><span class="chip st">' + (w.kind === "lake" ? "STOCKED LAKE" : "STOCKED RIVER") + "</span><h3>" + esc(w.name) + "</h3></div></div>";
    var total = w.plants.reduce(function (a, p) { return a + p.count; }, 0);
    var rows = w.plants.map(function (p) {
      var pd = daysAgo(p.date);
      return '<li class="st-ev' + (pd <= GLOW_DAYS ? " fresh" : "") + '"><span class="st-dot" aria-hidden="true"></span>' +
        '<div class="st-evh"><b>' + esc(niceDate(p.date)) + '</b><span class="st-ago' + (pd <= GLOW_DAYS ? " fresh" : "") + '">' + esc(agoText(pd)) + "</span></div>" +
        '<div class="st-evb"><span class="st-n">' + num(p.count) + "</span> " + esc(p.species || p.species_type) +
        '<small>' + esc(size(p)) + (p.hatchery ? " · " + esc(p.hatchery) : "") + "</small></div></li>";
    }).join("");
    var report = safeURL(data.report_url), src = safeURL(data.source_url);
    // A hidden ".sp" keeps species.js's salt-water guide out of lake cards and
    // tells weather.js to put its forecast after the timeline.
    return head + '<div class="body">' +
      '<div class="big">' + (fresh ? "Stocked " + esc(agoText(d).toLowerCase()) : "Last stocked " + esc(agoText(d).toLowerCase())) + "</div>" +
      '<div class="sub">' + esc([w.county ? w.county + " County" : "", num(total) + " fish in " + w.plants.length + (w.plants.length === 1 ? " plant" : " plants") + " since " + niceDate(data.since)].filter(Boolean).join(" · ")) + "</div>" +
      (w.lat == null ? '<p class="st-note">No map position: this water isn\'t matched to a WDFW lake point, so it\'s listed only.</p>' : "") +
      '<ol class="st-tl">' + rows + "</ol>" +
      '<div class="pl-links st-links">' + (report ? '<a class="go" href="' + esc(report) + '" target="_blank" rel="noopener">WDFW stocking report</a>' : "") +
      (w.lat != null ? '<a href="https://www.google.com/maps/dir/?api=1&destination=' + w.lat + "," + w.lon + '" target="_blank" rel="noopener">Directions</a>' : "") + "</div>" + '<span class="sp" hidden></span>' +
      '<p class="src">WDFW fish plants via data.wa.gov (listed as "' + esc(w.wdfw_name) + '"), updated nightly; WDFW calls planting data preliminary. ' +
      (w.coords_from ? "Position: " + esc(w.coords_from) + ". " : "") + "Check WDFW rules and seasons before you go." +
      (src ? ' <a href="' + esc(src) + '" target="_blank" rel="noopener">Dataset</a>' : "") + "</p></div>";
  }
  function openWater(w) {
    var open = window.SalishOpenCard;
    if (!open) return;
    closeList();
    open(cardHTML(w), w.lat != null ? [w.lon, w.lat] : null);
    if (window.SalishWaters) window.SalishWaters.appendTo(document.getElementById("card"), w); // waters.js: the lake's run calendar
  }

  // ---- map layer ----
  function drawFish() {
    var r = 2, s = 34 * r, c = document.createElement("canvas");
    c.width = c.height = s;
    var g = c.getContext("2d");
    g.fillStyle = "#3FBF8A"; g.strokeStyle = "#fff"; g.lineWidth = 2.5 * r;
    g.beginPath(); g.arc(s / 2, s / 2, s / 2 - 2 * r, 0, Math.PI * 2); g.fill(); g.stroke();
    g.save(); g.translate(s / 2, s / 2); g.scale(r, r); g.fillStyle = "#0F141A";
    g.beginPath(); g.ellipse(-1.5, 0, 7.5, 4.2, 0, 0, Math.PI * 2); g.fill();          // body
    g.beginPath(); g.moveTo(4.5, 0); g.lineTo(10, -4.5); g.lineTo(10, 4.5); g.closePath(); g.fill(); // tail
    g.fillStyle = "#3FBF8A"; g.beginPath(); g.arc(-5.5, -1, 1.1, 0, Math.PI * 2); g.fill();          // eye
    g.restore();
    return { width: s, height: s, data: g.getImageData(0, 0, s, s).data };
  }
  function features() {
    return data.waters.filter(function (w) { return w.lat != null && w.lon != null; }).map(function (w) {
      return { type: "Feature", geometry: { type: "Point", coordinates: [w.lon, w.lat] },
        properties: { id: w.id, name: w.name, fish: w.total_fish, ago: daysAgo(w.last_date) } };
    });
  }
  function addLayer(map) {
    if (map.getSource("st-lakes")) return;
    var box = document.getElementById("stLayer"), vis = box && box.checked ? "visible" : "none";
    map.addImage("st-fish", drawFish(), { pixelRatio: 2 });
    map.addSource("st-lakes", { type: "geojson", data: { type: "FeatureCollection", features: features() }, attribution: "Stocking: WDFW via data.wa.gov" });
    map.addLayer({ id: "st-glow", type: "circle", source: "st-lakes", filter: ["<=", ["get", "ago"], GLOW_DAYS], layout: { visibility: vis },
      paint: { "circle-color": "#7CFFB2", "circle-opacity": 0.75, "circle-blur": 0.7,
        "circle-radius": ["interpolate", ["linear"], ["ln", ["max", ["get", "fish"], 1]], 4, 24, 9, 40] } });
    map.addLayer({ id: "st-ring", type: "circle", source: "st-lakes", filter: ["<=", ["get", "ago"], GLOW_DAYS], layout: { visibility: vis },
      paint: { "circle-color": "rgba(0,0,0,0)", "circle-stroke-color": "#7CFFB2", "circle-stroke-width": 2, "circle-stroke-opacity": 0.9,
        "circle-radius": ["interpolate", ["linear"], ["ln", ["max", ["get", "fish"], 1]], 4, 15, 9, 24] } });
    map.addLayer({ id: "st-hit", type: "circle", source: "st-lakes", layout: { visibility: vis }, paint: { "circle-radius": 22, "circle-color": "#000", "circle-opacity": 0.01 } });
    map.addLayer({ id: "st-pt", type: "symbol", source: "st-lakes", layout: { visibility: vis, "icon-image": "st-fish", "icon-allow-overlap": true, "icon-ignore-placement": true,
      "icon-size": ["interpolate", ["linear"], ["ln", ["max", ["get", "fish"], 1]], 4, 0.7, 9, 1.25],
      "symbol-sort-key": ["-", 0, ["get", "ago"]] } });
    tapLayers.push("st-hit");
    map.on("click", "st-hit", function (e) {
      var fs = (e.features || []).slice().sort(function (a, b) { return a.properties.ago - b.properties.ago; }); // freshest wins
      var w = fs[0] && byId(fs[0].properties.id);
      if (w) openWater(w);
    });
    map.on("mouseenter", "st-hit", function () { map.getCanvas().style.cursor = "pointer"; });
    map.on("mouseleave", "st-hit", function () { map.getCanvas().style.cursor = ""; });
  }
  function setVisible(on) {
    var map = window.SalishMap;
    if (!map) return;
    ["st-glow", "st-ring", "st-hit", "st-pt"].forEach(function (l) { if (map.getLayer(l)) map.setLayoutProperty(l, "visibility", on ? "visible" : "none"); });
  }
  function byId(id) { for (var i = 0; i < data.waters.length; i++) if (data.waters[i].id === id) return data.waters[i]; return null; }

  // ---- Layers panel group ----
  function addPanel() {
    var panel = document.getElementById("layers");
    if (!panel || document.getElementById("stLayer")) return;
    var wrap = document.createElement("div");
    wrap.className = "st-group";
    wrap.innerHTML =
      '<label class="ly-row"><span class="ly-tx"><b>Stocked lakes</b><small>14 days · WDFW</small></span><input type="checkbox" id="stLayer" class="ly-sw"></label>' +
      '<button type="button" id="stListBtn" class="st-listbtn">Stocked this week <span class="st-count">…</span></button>';
    var target = panel.querySelector('[data-group="places"] .ly-list') || panel.querySelector('[data-group="fish"] .ly-list');
    if (target) target.appendChild(wrap);
    else panel.appendChild(wrap);
    document.getElementById("stLayer").addEventListener("change", function (e) {
      var on = e.target.checked;
      if (window.SalishFetch) window.SalishFetch.needDetails();
      loaded.then(function (d) {
        if (on && d && window.SalishMap) addLayer(window.SalishMap);
        setVisible(on);
      });
    });
    document.getElementById("stListBtn").addEventListener("click", function () {
      if (window.SalishFetch) window.SalishFetch.needDetails();
      loaded.then(function () { openList(); });
    });
  }

  // ---- "Stocked this week" list ----
  function counties() {
    var seen = {};
    data.waters.forEach(function (w) { if (w.county) seen[w.county] = 1; });
    return Object.keys(seen).sort();
  }
  function paintList() {
    var rows = [];
    data.waters.forEach(function (w) {
      if (county !== "all" && w.county !== county) return;
      var ps = recentPlants(w, range);
      if (ps.length) rows.push({ w: w, ps: ps });
    });
    var fish = rows.reduce(function (a, r) { return a + r.ps.reduce(function (b, p) { return b + p.count; }, 0); }, 0);
    list.querySelector(".st-sum").textContent = rows.length ? num(fish) + " fish · " + rows.length + (rows.length === 1 ? " water" : " waters") : "";
    list.querySelector(".st-rows").innerHTML = rows.length ? rows.map(function (r) {
      var w = r.w, d = daysAgo(r.ps[0].date), sp = {};
      r.ps.forEach(function (p) { sp[p.species || p.species_type] = (sp[p.species || p.species_type] || 0) + p.count; });
      return '<li><button type="button" class="st-row" data-id="' + esc(w.id) + '">' +
        '<span class="st-ago' + (d <= GLOW_DAYS ? " fresh" : "") + '">' + esc(agoText(d)) + "</span>" +
        '<span class="st-rn"><b>' + esc(w.name) + "</b><small>" + esc((w.county ? w.county + " County · " : "") +
          Object.keys(sp).map(function (k) { return num(sp[k]) + " " + k; }).join(", ")) + "</small></span>" +
        '<span class="st-pinmark' + (w.lat != null ? "" : " off") + '" title="' + (w.lat != null ? "On the map" : "List only") + '" aria-hidden="true"></span></button></li>';
    }).join("") : '<li class="st-empty">No plants reported ' + (range === 7 ? "this week" : "in the last " + range + " days") + (county !== "all" ? " in " + esc(county) + " County" : "") + ".</li>";
    list.querySelectorAll(".st-seg button").forEach(function (b) { b.setAttribute("aria-pressed", String(+b.dataset.r === range)); });
    list.querySelector("h2").textContent = range === 7 ? "Stocked this week" : "Stocked, last " + range + " days";
  }
  function buildList() {
    list = document.createElement("section");
    list.className = "st-list"; list.hidden = true;
    list.setAttribute("role", "dialog"); list.setAttribute("aria-modal", "true"); list.setAttribute("aria-label", "Recently stocked waters");
    list.innerHTML = '<div class="st-lh"><h2>Stocked this week</h2><button type="button" class="x st-x" aria-label="Close">×</button></div>' +
      '<div class="st-ctl"><div class="st-seg" role="group" aria-label="Time range"><button type="button" data-r="7">7 days</button><button type="button" data-r="30">30 days</button><button type="button" data-r="' + data.days + '">' + data.days + ' days</button></div>' +
      '<label class="st-sel"><span>County</span><select aria-label="County"><option value="all">All counties</option>' +
      counties().map(function (c) { return '<option value="' + esc(c) + '">' + esc(c) + "</option>"; }).join("") + "</select></label></div>" +
      '<p class="st-sum"></p><ol class="st-rows"></ol>' +
      '<p class="st-fine">WDFW fish plants via data.wa.gov, newest first. Planting data is preliminary. ' +
      '<a href="' + esc(safeURL(data.report_url)) + '" target="_blank" rel="noopener">WDFW weekly report</a></p>';
    document.body.appendChild(list);
    list.querySelector(".st-x").addEventListener("click", closeList);
    list.querySelector("select").addEventListener("change", function (e) { county = e.target.value; paintList(); });
    list.querySelector(".st-seg").addEventListener("click", function (e) { var b = e.target.closest("button"); if (b) { range = +b.dataset.r; paintList(); } });
    list.querySelector(".st-rows").addEventListener("click", function (e) {
      var b = e.target.closest(".st-row"), w = b && byId(b.dataset.id);
      if (w) openWater(w);
    });
    document.addEventListener("keydown", function (e) { if (e.key === "Escape" && list && !list.hidden) closeList(); });
  }
  function openList() {
    if (!data) return;
    if (!list) buildList();
    var p = document.getElementById("layers"), lb = document.getElementById("layersBtn");
    if (p && !p.hidden) { p.hidden = true; if (lb) lb.setAttribute("aria-expanded", "false"); }
    if (window.SalishCloseCard) { var c = document.getElementById("card"); if (c && !c.hidden) window.SalishCloseCard(); }
    lastFocus = document.activeElement;
    paintList();
    list.hidden = false;
    requestAnimationFrame(function () { requestAnimationFrame(function () { list.classList.add("open"); }); });
    list.querySelector(".st-x").focus({ preventScroll: true });
  }
  function closeList() {
    if (!list || list.hidden) return;
    list.classList.remove("open");
    setTimeout(function () { if (!list.classList.contains("open")) list.hidden = true; }, 260);
    if (lastFocus && lastFocus.focus && document.body.contains(lastFocus)) lastFocus.focus({ preventScroll: true });
  }

  // ---- start ----
  addPanel();
  var loadedResolve;
  var loaded = new Promise(function (resolve) { loadedResolve = resolve; });
  function loadStocking() {
    var req = window.fetchOnce ? window.fetchOnce(DATA) : fetch(DATA, { cache: "no-store" }).then(function (r) { if (!r.ok) throw new Error("HTTP " + r.status); return r.json(); });
    req.then(function (d) {
      if (!d || d.status !== "ok" || !Array.isArray(d.waters)) throw new Error("stocking unavailable");
      data = d;
      var n = d.waters.filter(function (w) { return recentPlants(w, 7).length; }).length;
      var cnt = document.querySelector("#stListBtn .st-count");
      if (cnt) cnt.textContent = String(n);
      loadedResolve(d);
      return d;
    }).catch(function () {
      var b = document.getElementById("stListBtn");
      if (b) { b.disabled = true; b.querySelector(".st-count").textContent = "unavailable"; }
      var c = document.getElementById("stLayer");
      if (c) c.disabled = true;
      loadedResolve(null);
    });
  }
  if (window.SalishFetch) window.SalishFetch.whenDetails(loadStocking);
  else loadStocking();
  // Lazy: never call map.addSource("st-lakes") until "Recently stocked lakes" is toggled ON.
  function start() {
    var box = document.getElementById("stLayer");
    if (box && box.checked) loaded.then(function (d) { if (d && window.SalishMap) addLayer(window.SalishMap); });
  }
  if (window.SalishReady) start(); else window.addEventListener("salish:ready", start);
  // Time machine: "days ago" and the 14-day glow follow the viewed day.
  if (window.SalishTime) window.SalishTime.onChange(function () {
    var map = window.SalishMap, src = map && data && map.getSource("st-lakes");
    if (src) src.setData({ type: "FeatureCollection", features: features() });
    var cnt = document.querySelector("#stListBtn .st-count");
    if (cnt && data) cnt.textContent = String(data.waters.filter(function (w) { return recentPlants(w, 7).length; }).length);
    if (list && !list.hidden) paintList();
  });
  // For today.js: waters planted within the last `days` of the viewed day, freshest first.
  function recent(days) {
    if (!data) return [];
    return data.waters.map(function (w) { return { w: w, ps: recentPlants(w, days).filter(function (p) { return dayNum(p.date) <= dayNum(todayPT()); }) }; })
      .filter(function (r) { return r.ps.length; })
      .map(function (r) {
        var fish = r.ps.reduce(function (a, p) { return a + p.count; }, 0), sp = {};
        r.ps.forEach(function (p) { sp[p.species || p.species_type] = 1; });
        return { id: r.w.id, name: r.w.name, county: r.w.county, lat: r.w.lat, lon: r.w.lon, last: r.ps[0].date, ago: daysAgo(r.ps[0].date), fish: fish, species: Object.keys(sp), url: safeURL(data.report_url) || safeURL(data.source_url) || "https://data.wa.gov/d/6fex-3r7d" };
      })
      .sort(function (a, b) { return a.ago - b.ago || b.fish - a.fish; });
  }
  window.SalishStocking = {
    ready: loaded, recent: recent, openWater: function (id) { var w = data && byId(id); if (w) openWater(w); }, open: openList, close: closeList, show: function (on) {
      var want = on !== false;
      var c = document.getElementById("stLayer"); if (c) c.checked = want;
      if (window.SalishFetch) window.SalishFetch.needDetails();
      loaded.then(function (d) {
        if (want && d && window.SalishMap) addLayer(window.SalishMap);
        setVisible(want);
      });
    } };
})();
