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
  function shortDate(iso) {
    var p = iso.split("-");
    return new Date(Date.UTC(+p[0], +p[1] - 1, +p[2], 12)).toLocaleDateString("en-US", { timeZone: "UTC", month: "short", day: "numeric" });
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
  function matchedCaveatBanner(mw) {
    if (!mw) return null;
    if (window.SalishWaters && window.SalishWaters.caveatBanner) return window.SalishWaters.caveatBanner(mw);
    var note = String(mw.note || "").trim()
      .replace(/A run or bite being listed doesn't mean fishing is open\.\s*Lake rules and salmon openings change often:\s*check WDFW\.\s*/i, "")
      .replace(/A run being present doesn't mean fishing is open\.\s*River rules change often:\s*check WDFW\.\s*/i, "")
      .trim();
    if (!note) return null;
    if (/tribal|indian nation/i.test(note)) return { title: "Tribal & access note", text: note, closed: false, demoteDirections: true };
    if (/closed|closure|viewing/i.test(note)) return { title: "Closure & access note", text: note, closed: /closed to fishing|river is closed/i.test(note), demoteDirections: true };
    return { title: "Water note", text: note, closed: false, demoteDirections: false };
  }
  window.addEventListener("salish:conditions", function () {
    document.querySelectorAll('[data-slot="now"] .cx-slot').forEach(function (slot) {
      var nowSec = slot.closest('[data-slot="now"]');
      if (nowSec && slot.children.length) nowSec.hidden = false;
    });
  });
  function stockReconSpec(w) {
    var d = daysAgo(w.last_date), fresh = d <= GLOW_DAYS, p0 = w.plants[0];
    var total = w.plants.reduce(function (a, p) { return a + p.count; }, 0);
    var rows = w.plants.map(function (p) {
      var pd = daysAgo(p.date);
      return '<li class="st-ev' + (pd <= GLOW_DAYS ? " fresh" : "") + '"><span class="st-dot" aria-hidden="true"></span>' +
        '<div class="st-evh"><b>' + esc(niceDate(p.date)) + '</b><span class="st-ago' + (pd <= GLOW_DAYS ? " fresh" : "") + '">' + esc(agoText(pd)) + "</span></div>" +
        '<div class="st-evb"><span class="st-n">' + num(p.count) + "</span> " + esc(p.species || p.species_type) +
        '<small>' + esc(size(p)) + (p.hatchery ? " · " + esc(p.hatchery) : "") + "</small></div></li>";
    }).join("");
    var spSeen = {}, spList = [];
    w.plants.forEach(function (p) {
      var lbl = p.species || p.species_type;
      if (lbl && !spSeen[lbl]) { spSeen[lbl] = 1; spList.push({ label: lbl, inSeason: daysAgo(p.date) <= GLOW_DAYS }); }
    });
    var report = safeURL(data.report_url), src = safeURL(data.source_url);
    var srcs = [];
    if (src) srcs.push({ title: 'WDFW Fish Plants — "' + w.wdfw_name + '" (preliminary)', url: src });
    if (report) srcs.push({ title: "WDFW weekly stocking report", url: report });
    if (w.coords_from) srcs.push({ title: "Position: " + w.coords_from, url: "" });
    if (w.lat != null) srcs.push({ title: "USGS The National Map imagery", url: "https://apps.nationalmap.gov/" });
    var SW = window.SalishWaters;
    var matchedWater = SW
      ? ((w.water_id && SW.byId ? SW.byId(w.water_id) : null) || (w.kind !== "river" && SW.forLake ? SW.forLake(w.name, w.county) : null))
      : null;
    if (matchedWater && Array.isArray(matchedWater.runs)) {
      var seenSrc = {};
      srcs.forEach(function (s) { if (s && s.url) seenSrc[s.url] = 1; else if (s && s.title) seenSrc[s.title] = 1; });
      matchedWater.runs.forEach(function (r) {
        (r && r.sources || []).forEach(function (s) {
          var u = safeURL(s && s.url);
          var key = u || (s && s.title);
          if (!key || seenSrc[key]) return;
          seenSrc[key] = 1;
          srcs.push({ title: s.title, url: u, kind: s.kind });
        });
      });
    }
    var bannerInfo = matchedCaveatBanner(matchedWater);
    var calHtml = matchedWater && SW && SW.calendarHTML ? SW.calendarHTML(matchedWater.id, { embedded: true, noStock: true }) : "";
    return {
      id: "stocking:" + w.id,
      kind: w.kind === "lake" ? "lake" : "river",
      kindLabel: w.kind === "lake" ? "LAKE" : "RIVER",
      demoteDirections: !!(bannerInfo && bannerInfo.demoteDirections),
      name: w.name,
      lat: w.lat != null ? w.lat : NaN,
      lon: w.lon != null ? w.lon : NaN,
      heroUrl: w.lat != null ? heroURL(w.lat, w.lon) : "",
      meta: [w.county ? w.county + " County" : "", num(total) + " fish in " + w.plants.length + (w.plants.length === 1 ? " plant" : " plants")].filter(Boolean).join(" · "),
      answer: (fresh ? "Stocked " : "Last stocked ") + agoText(d).toLowerCase() + (p0 ? " · " + num(p0.count) + " " + (p0.species || p0.species_type) : ""),
      answerTone: fresh ? "active" : "",
      fish: spList.length ? { species: spList } : null,
      stockedCreel: {
        summary: p0 ? "WDFW stocked " + num(p0.count) + " " + (p0.species || p0.species_type) + " · " + agoText(d) + " (" + niceDate(p0.date) + ")" : "",
        foldLabel: "Recent plants (" + w.plants.length + ")",
        detailsHtml: '<ol class="st-tl">' + rows + '</ol><p class="ws-fine">Since ' + esc(niceDate(data.since)) + " (preliminary WDFW data).</p>"
      },
      when: {
        banner: bannerInfo ? { title: bannerInfo.title, text: bannerInfo.text, closed: bannerInfo.closed } : null,
        calendarHtml: calHtml,
        links: report ? [{ label: "WDFW stocking report", url: report }] : []
      },
      sources: srcs,
      onWire: function (cardEl) {
        if (matchedWater && window.SalishConditions && window.SalishConditions.waterHTML) {
          var nowSec = cardEl.querySelector('[data-slot="now"]');
          if (nowSec && !nowSec.querySelector(".cx-slot")) {
            var wrap = document.createElement("div");
            wrap.innerHTML = window.SalishConditions.waterHTML(matchedWater.id);
            var slot = wrap.firstChild;
            if (slot) {
              nowSec.appendChild(slot);
              if (slot.children.length) nowSec.hidden = false;
            }
          }
        }
        if (w.lat == null) {
          var wpBtn = cardEl.querySelector("[data-rb-wp]");
          if (wpBtn) wpBtn.remove();
          var acts = cardEl.querySelector(".rb-acts");
          if (acts && !acts.children.length) acts.remove();
          var metaEl = cardEl.querySelector(".rb-meta");
          if (metaEl) {
            var np = document.createElement("p");
            np.className = "st-note";
            np.textContent = "No map position: not matched to a WDFW " + (w.kind === "river" ? "river" : "lake") + " point, listed only.";
            metaEl.insertAdjacentElement("afterend", np);
          }
        }
      }
    };
  }
  function openWater(w) {
    closeList();
    if (window.SalishRecon) {
      window.SalishRecon.open(stockReconSpec(w), w.lat != null ? [w.lon, w.lat] : null);
    }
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
    map.addSource("st-lakes", { type: "geojson", cluster: true, clusterRadius: 40, clusterMaxZoom: 10,
      data: { type: "FeatureCollection", features: features() }, attribution: "Stocking: WDFW via data.wa.gov" });
    var group = ["has", "point_count"], recent = ["all", ["!", group], ["<=", ["get", "ago"], GLOW_DAYS]];
    map.addLayer({ id: "st-cluster", type: "circle", source: "st-lakes", filter: group, layout: { visibility: vis },
      paint: { "circle-color": "#3FBF8A", "circle-radius": 13, "circle-stroke-width": 2, "circle-stroke-color": "#fff" } });
    map.addLayer({ id: "st-count", type: "symbol", source: "st-lakes", filter: group,
      layout: { visibility: vis, "text-field": ["get", "point_count_abbreviated"], "text-font": ["Noto Sans Bold"],
        "text-size": 12, "text-allow-overlap": true }, paint: { "text-color": "#0F141A" } });
    map.addLayer({ id: "st-glow", type: "circle", source: "st-lakes", filter: recent, layout: { visibility: vis },
      paint: { "circle-color": "#7CFFB2", "circle-opacity": 0.75, "circle-blur": 0.7,
        "circle-radius": ["interpolate", ["linear"], ["ln", ["max", ["get", "fish"], 1]], 4, 24, 9, 40] } });
    map.addLayer({ id: "st-ring", type: "circle", source: "st-lakes", filter: recent, layout: { visibility: vis },
      paint: { "circle-color": "rgba(0,0,0,0)", "circle-stroke-color": "#7CFFB2", "circle-stroke-width": 2, "circle-stroke-opacity": 0.9,
        "circle-radius": ["interpolate", ["linear"], ["ln", ["max", ["get", "fish"], 1]], 4, 15, 9, 24] } });
    map.addLayer({ id: "st-hit", type: "circle", source: "st-lakes", layout: { visibility: vis }, paint: { "circle-radius": 22, "circle-color": "#000", "circle-opacity": 0.01 } });
    map.addLayer({ id: "st-pt", type: "symbol", source: "st-lakes", filter: ["!", group], layout: { visibility: vis, "icon-image": "st-fish", "icon-allow-overlap": true, "icon-ignore-placement": true,
      "icon-size": ["interpolate", ["linear"], ["ln", ["max", ["get", "fish"], 1]], 4, 0.7, 9, 1.25],
      "symbol-sort-key": ["-", 0, ["get", "ago"]] } });
    tapLayers.push("st-hit");
    map.on("click", "st-hit", function (e) {
      var fs = (e.features || []).slice().sort(function (a, b) { return a.properties.ago - b.properties.ago; }); // freshest wins
      if (fs[0] && fs[0].properties.cluster) {
        var f = fs[0], source = map.getSource("st-lakes");
        source.getClusterExpansionZoom(f.properties.cluster_id).then(function (z) {
          if (box.checked && !map.isMoving()) map.easeTo({ center: f.geometry.coordinates, zoom: z });
        }).catch(function () { /* A date change can replace this cluster. */ });
        return;
      }
      var w = fs[0] && byId(fs[0].properties.id);
      if (w) openWater(w);
    });
    map.on("mouseenter", "st-hit", function () { map.getCanvas().style.cursor = "pointer"; });
    map.on("mouseleave", "st-hit", function () { map.getCanvas().style.cursor = ""; });
  }
  function setVisible(on) {
    var map = window.SalishMap;
    if (!map) return;
    ["st-cluster", "st-count", "st-glow", "st-ring", "st-hit", "st-pt"].forEach(function (l) { if (map.getLayer(l)) map.setLayoutProperty(l, "visibility", on ? "visible" : "none"); });
  }
  function byId(id) { for (var i = 0; i < data.waters.length; i++) if (data.waters[i].id === id) return data.waters[i]; return null; }

  // ---- Layers panel group ----
  function addPanel() {
    var panel = document.getElementById("layers");
    if (!panel || document.getElementById("stLayer")) return;
    var wrap = document.createElement("div");
    wrap.className = "st-group";
    wrap.innerHTML =
      '<label class="ly-row"><span class="ly-tx"><b>Stocked lakes</b><small>120 days · 14d glow · WDFW</small></span><input type="checkbox" id="stLayer" class="ly-sw" checked></label>' +
      '<button type="button" id="stListBtn" class="st-listbtn">Stocked this week <span class="st-count">Open ▸</span></button>';
    if (!window.SalishLayers || !window.SalishLayers.mount("places", wrap)) panel.appendChild(wrap);
    document.getElementById("stLayer").addEventListener("change", function (e) {
      if (!e.target.checked) { setVisible(false); return; }
      if (window.SalishReady) start();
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
    list.querySelector(".st-sum").textContent = rows.length ? num(fish) + " fish · " + rows.length + (rows.length === 1 ? " water" : " waters") + " · last " + range + " days" : "";
    var emptyActs = [];
    if (range < data.days) emptyActs.push('<button type="button" class="st-act" data-st-range="' + data.days + '">Show last ' + data.days + " days</button>");
    if (county !== "all") emptyActs.push('<button type="button" class="st-act" data-st-county="all">All counties</button>');
    list.querySelector(".st-rows").innerHTML = rows.length ? rows.map(function (r) {
      var w = r.w, d = daysAgo(r.ps[0].date), dt = shortDate(r.ps[0].date), sp = {};
      r.ps.forEach(function (p) { sp[p.species || p.species_type] = (sp[p.species || p.species_type] || 0) + p.count; });
      var meta = [dt, w.county ? w.county + " County" : "", Object.keys(sp).map(function (k) { return num(sp[k]) + " " + k; }).join(", ")].filter(Boolean).join(" · ");
      var mark = w.lat != null
        ? '<span class="st-pinmark" title="On the map" aria-hidden="true"></span>'
        : '<span class="st-listonly">List only</span>';
      return '<li><button type="button" class="st-row" data-id="' + esc(w.id) + '">' +
        '<span class="st-ago' + (d <= GLOW_DAYS ? " fresh" : "") + '">' + esc(agoText(d)) + "</span>" +
        '<span class="st-rn"><b>' + esc(w.name) + "</b><small>" + esc(meta) + "</small></span>" +
        mark + "</button></li>";
    }).join("") : '<li class="st-empty"><p>No WDFW plants reported ' + (range === 7 ? "in the last 7 days" : "in the last " + range + " days") + (county !== "all" ? " in " + esc(county) + " County" : "") + ".</p>" +
      (emptyActs.length ? '<div class="st-empty-acts">' + emptyActs.join("") + "</div>" : "") + "</li>";
    list.querySelectorAll(".st-seg button").forEach(function (b) { b.setAttribute("aria-pressed", String(+b.dataset.r === range)); });
    list.querySelector("h2").textContent = range === 7 ? "Stocked this week" : "Stocked, last " + range + " days";
  }
  function buildList() {
    list = document.createElement("section");
    list.className = "st-list"; list.hidden = true;
    list.setAttribute("role", "dialog"); list.setAttribute("aria-modal", "true"); list.setAttribute("aria-label", "Recently stocked waters");
    var rep = safeURL(data.report_url), src = safeURL(data.source_url);
    list.innerHTML = '<div class="st-lh"><h2>Stocked this week</h2><button type="button" class="x st-x" aria-label="Close">×</button></div>' +
      '<div class="st-ctl"><div class="st-seg" role="group" aria-label="Time range"><button type="button" data-r="7">7 days</button><button type="button" data-r="14">14 days</button><button type="button" data-r="30">30 days</button><button type="button" data-r="' + data.days + '">' + data.days + ' days</button></div>' +
      '<label class="st-sel"><span>County</span><select aria-label="County"><option value="all">All counties</option>' +
      counties().map(function (c) { return '<option value="' + esc(c) + '">' + esc(c) + "</option>"; }).join("") + "</select></label></div>" +
      '<p class="st-sum"></p><ol class="st-rows"></ol>' +
      '<p class="st-fine">WDFW fish plants since ' + esc(shortDate(data.since)) + ", newest first (preliminary; green glow = stocked within " + GLOW_DAYS + " days). Planning only — not for navigation. Check WDFW rules and seasons before you go. " +
      (rep ? '<a href="' + esc(rep) + '" target="_blank" rel="noopener noreferrer">WDFW stocking report ↗</a>' : "") +
      (rep && src ? " · " : "") +
      (src ? '<a href="' + esc(src) + '" target="_blank" rel="noopener noreferrer">WDFW dataset ↗</a>' : "") + "</p>";
    document.body.appendChild(list);
    list.querySelector(".st-x").addEventListener("click", closeList);
    list.querySelector("select").addEventListener("change", function (e) { county = e.target.value; paintList(); });
    list.querySelector(".st-seg").addEventListener("click", function (e) { var b = e.target.closest("button"); if (b) { range = +b.dataset.r; paintList(); } });
    list.querySelector(".st-rows").addEventListener("click", function (e) {
      var act = e.target.closest(".st-act");
      if (act) {
        if (act.hasAttribute("data-st-range")) range = +act.getAttribute("data-st-range");
        if (act.hasAttribute("data-st-county")) { county = act.getAttribute("data-st-county"); var sel = list.querySelector("select"); if (sel) sel.value = county; }
        paintList();
        return;
      }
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
  var loading = false;
  function loadStocking() {
    if (loading) return;
    loading = true;
    var req = window.fetchOnce ? window.fetchOnce(DATA) : fetch(DATA, { cache: "no-store" }).then(function (r) { if (!r.ok) throw new Error("HTTP " + r.status); return r.json(); });
    req.then(function (d) {
      if (!d || d.status !== "ok" || !Array.isArray(d.waters)) throw new Error("stocking unavailable");
      data = d;
      var n = d.waters.filter(function (w) { return recentPlants(w, 7).length; }).length;
      var cnt = document.querySelector("#stListBtn .st-count");
      if (cnt) cnt.textContent = n + " ▸";
      loadedResolve(d);
      return d;
    }).catch(function () {
      var b = document.getElementById("stListBtn");
      if (b) { b.disabled = true; b.querySelector(".st-count").textContent = "Unavailable"; }
      var c = document.getElementById("stLayer");
      if (c) { c.checked = false; c.disabled = true; }
      loadedResolve(null);
    });
  }
  if (window.SalishFetch) window.SalishFetch.whenDetails(loadStocking);
  else loadStocking();
  // Only the marker feed, after first paint. Recheck in case a preset changed during the fetch.
  function start() {
    var box = document.getElementById("stLayer");
    if (!box || !box.checked || box.disabled) return;
    loadStocking();
    loaded.then(function (d) {
      if (!d || !box.checked || !window.SalishMap) return;
      addLayer(window.SalishMap);
      setVisible(true);
    });
  }
  if (window.SalishFetch && window.SalishFetch.afterFirstPaint) window.SalishFetch.afterFirstPaint(start);
  else if (window.SalishReady) start(); else window.addEventListener("salish:ready", start);
  // Time machine: "days ago" and the 14-day glow follow the viewed day.
  if (window.SalishTime) window.SalishTime.onChange(function () {
    var map = window.SalishMap, src = map && data && map.getSource("st-lakes");
    if (src) src.setData({ type: "FeatureCollection", features: features() });
    var cnt = document.querySelector("#stListBtn .st-count");
    if (cnt && data) cnt.textContent = data.waters.filter(function (w) { return recentPlants(w, 7).length; }).length + " ▸";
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
