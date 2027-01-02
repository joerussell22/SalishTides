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
  var STALE_DAYS = 30;
  var CATCHABLE_MAX_FPLB = 3.5;
  var LAYERS_STATE_KEY = "st-layers-v1";
  var data = null, list = null, range = 7, county = "all", lastFocus = null;
  var availability = "pending", availabilityReason = "loading";
  var desiredLayer = readSavedLayerIntent();
  var explicitIntent = false, deliberateIntent = false;
  var retryRow = null, retryBtn = null, statusEl = null, retrying = false, hadUnavailable = false;
  var tapLayers = window.SalishTapLayers = window.SalishTapLayers || [];

  function isCachedResponse(r) {
    var h = r && r.headers;
    if (!h || typeof h.get !== "function") return false;
    return h.get("x-st-from-cache") === "1" ||
      h.get("X-ST-From-Cache") === "1" ||
      h.get("X-Salish-Cached") === "1" ||
      h.get("x-salish-cached") === "1";
  }

  function readSavedLayerIntent() {
    try {
      if (typeof localStorage === "undefined" || !localStorage) return true;
      var raw = localStorage.getItem(LAYERS_STATE_KEY);
      if (!raw) return true;
      var s = JSON.parse(raw);
      if (s && typeof s === "object" && !Array.isArray(s) && Object.prototype.hasOwnProperty.call(s, "stLayer") && typeof s.stLayer === "boolean") return s.stLayer;
    } catch (e) { /* private mode, denied storage, or invalid JSON */ }
    return true;
  }
  function persistLayerIntent(want, onlyIfSaved) {
    if (onlyIfSaved && (want || availability !== "unavailable")) return;
    try {
      if (typeof localStorage === "undefined" || !localStorage) return;
      var state = {}, raw = localStorage.getItem(LAYERS_STATE_KEY);
      if (raw) {
        try {
          var parsed = JSON.parse(raw);
          if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) state = parsed;
        } catch (e) { state = {}; }
      }
      if (onlyIfSaved && (!Object.prototype.hasOwnProperty.call(state, "stLayer") || state.stLayer !== true)) return;
      state.stLayer = !!want;
      localStorage.setItem(LAYERS_STATE_KEY, JSON.stringify(state));
    } catch (e) { /* private mode, quota, or denied localStorage */ }
  }
  function plantStockType(p) {
    if (!p || typeof p !== "object") return "unknown";
    if (p.stock_type === "catchable" || p.stock_type === "fry") return p.stock_type;
    var f = typeof p.fish_per_lb === "number" ? p.fish_per_lb : Number(p.fish_per_lb);
    if (Number.isFinite(f) && f > 0) return f <= CATCHABLE_MAX_FPLB ? "catchable" : "fry";
    var ls = String(p.lifestage || "");
    if (/\b(fry|fingerling|smolt|sub-?catchable|juvenile|egg|alevin)\b/i.test(ls)) return "fry";
    if (/\b(catchable|adult|jumbo|brood|legal)\b/i.test(ls)) return "catchable";
    return "unknown";
  }
  function isValidIsoDate(s) {
    if (typeof s !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
    var p = s.split("-"), y = +p[0], m = +p[1], d = +p[2];
    if (m < 1 || m > 12 || d < 1 || d > 31) return false;
    var dt = new Date(Date.UTC(y, m - 1, d));
    return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
  }
  function parseIsoTimestamp(s) {
    if (typeof s !== "string") return NaN;
    var trimmed = s.trim();
    var m = /^(\d{4}-\d{2}-\d{2})T(\d{2}):(\d{2})(?::(\d{2})(?:\.\d{1,9})?)?(Z|[+-]\d{2}:?\d{2})$/i.exec(trimmed);
    if (!m || !isValidIsoDate(m[1])) return NaN;
    var hh = +m[2], mi = +m[3], ss = m[4] != null ? +m[4] : 0;
    if (hh > 23 || mi > 59 || ss > 59) return NaN;
    var tz = m[5];
    if (tz !== "Z" && tz !== "z") {
      var off = tz.slice(1).replace(":", "");
      if (+off.slice(0, 2) > 23 || +off.slice(2, 4) > 59) return NaN;
    }
    var ms = Date.parse(trimmed);
    return Number.isFinite(ms) ? ms : NaN;
  }
  function ptDateOf(ms) {
    var p = window.SalishTime && window.SalishTime.pt ? window.SalishTime.pt(ms) : null;
    if (p && Number.isFinite(p.y) && Number.isFinite(p.m) && Number.isFinite(p.d)) {
      return String(p.y).padStart(4, "0") + "-" + String(p.m).padStart(2, "0") + "-" + String(p.d).padStart(2, "0");
    }
    return new Date(ms).toLocaleDateString("en-CA", { timeZone: "America/Los_Angeles" });
  }
  function sanitizePlant(p, maxDate) {
    if (!p || typeof p !== "object" || Array.isArray(p)) return null;
    if (!isValidIsoDate(p.date)) return null;
    if (maxDate && p.date > maxDate) return null;
    var cnt = Number(p.count);
    if (!Number.isFinite(cnt) || cnt <= 0) return null;
    return Object.assign({}, p, { count: cnt });
  }
  function sanitizeWater(w, maxDate) {
    if (!w || typeof w !== "object" || Array.isArray(w)) return null;
    if (typeof w.id !== "string" || !w.id.trim()) return null;
    if (typeof w.name !== "string" || !w.name.trim()) return null;
    if (!Array.isArray(w.plants) || !w.plants.length) return null;
    var plants = [];
    for (var i = 0; i < w.plants.length; i++) {
      var sp = sanitizePlant(w.plants[i], maxDate);
      if (sp) plants.push(sp);
    }
    if (!plants.length) return null;
    plants.sort(function (a, b) { return b.date > a.date ? 1 : b.date < a.date ? -1 : 0; });
    var lastDate = plants[0].date;
    var totalFish = plants.reduce(function (a, p) { return a + p.count; }, 0);
    var lat = w.lat != null ? Number(w.lat) : null;
    var lon = w.lon != null ? Number(w.lon) : null;
    if (lat == null || lon == null || !Number.isFinite(lat) || !Number.isFinite(lon) || lat < -90 || lat > 90 || lon < -180 || lon > 180) {
      lat = null;
      lon = null;
    }
    var county = typeof w.county === "string" ? w.county.trim() : "";
    return Object.assign({}, w, { county: county, plants: plants, last_date: lastDate, total_fish: totalFish, lat: lat, lon: lon });
  }
  function validatePayload(d) {
    if (!d || typeof d !== "object" || Array.isArray(d)) return { ok: false, reason: "invalid-payload" };
    if (d.__fromCache === true) return { ok: false, reason: "cached-response" };
    if (d.status !== "ok" || d.error || d.stale === true) {
      return { ok: false, reason: d.status === "unavailable" ? "unavailable" : "non-ok" };
    }
    if (!Array.isArray(d.waters) || !d.waters.length) return { ok: false, reason: "empty-unavailable" };
    var genMs = parseIsoTimestamp(d.generated_utc);
    if (!Number.isFinite(genMs)) return { ok: false, reason: "invalid-payload" };
    var nowMs = (window.SalishTime && typeof window.SalishTime.now === "function" &&
      (typeof window.SalishTime.live !== "function" || window.SalishTime.live()))
      ? window.SalishTime.now() : Date.now();
    if (genMs > nowMs) return { ok: false, reason: "future-data" };
    if (nowMs - genMs > STALE_DAYS * 86400000) return { ok: false, reason: "stale-data" };
    var maxDate = ptDateOf(nowMs);
    var waters = [];
    for (var i = 0; i < d.waters.length; i++) {
      var sw = sanitizeWater(d.waters[i], maxDate);
      if (sw) waters.push(sw);
    }
    if (!waters.length) return { ok: false, reason: "invalid-payload" };
    var days = Number(d.days);
    var sanitized = Object.assign({}, d, {
      waters: waters,
      days: Number.isFinite(days) && days > 0 ? days : 120,
      since: isValidIsoDate(d.since) && d.since <= maxDate ? d.since : ""
    });
    return { ok: true, reason: "ok", data: sanitized };
  }

  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }
  function safeURL(u) { return /^https:\/\//i.test(u || "") ? u : ""; }
  function num(n) { return Number(n).toLocaleString("en-US"); }
  function todayPT() { return ptDateOf(window.SalishTime ? window.SalishTime.now() : Date.now()); }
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
    var kind = plantStockType(p);
    var tag = kind === "catchable" ? "Catchable" : kind === "fry" ? "Fry/fingerling" : "";
    var ls = String(p.lifestage || "").trim();
    var parts = [];
    if (tag && (!ls || !new RegExp(kind === "catchable" ? "catchable" : "fry|fingerling", "i").test(ls))) parts.push(tag);
    if (ls) parts.push(ls);
    if (f) parts.push(f < 1 ? "about " + (Math.round(10 / f) / 10) + " lb each" : f + " fish/lb");
    return parts.join(" · ");
  }
  function recentPlants(w, days) {
    var todayN = dayNum(todayPT());
    return w.plants.filter(function (p) {
      var diff = Math.round(todayN - dayNum(p.date));
      return diff >= 0 && diff <= days;
    });
  }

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
    if (availability !== "available" || !data || !w || !Array.isArray(w.plants) || !w.plants.length) return null;
    var d = daysAgo(w.last_date || w.plants[0].date), fresh = d <= GLOW_DAYS, p0 = w.plants[0];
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
        detailsHtml: '<ol class="st-tl">' + rows + '</ol><p class="ws-fine">' + (data.since ? "Since " + esc(niceDate(data.since)) + " (preliminary WDFW data)." : "Preliminary WDFW data.") + "</p>"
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
    if (availability !== "available" || !data || !w) return false;
    var spec = stockReconSpec(w);
    if (!spec) return false;
    closeList();
    if (window.SalishRecon) {
      window.SalishRecon.open(spec, w.lat != null ? [w.lon, w.lat] : null);
      return true;
    }
    return false;
  }

  // ---- map layer ----
  function drawFish() {
    var r = 2, s = 34 * r, c = document.createElement("canvas");
    c.width = c.height = s;
    var g = c.getContext("2d");
    g.fillStyle = "#245c54"; g.strokeStyle = "#fff5d9"; g.lineWidth = 2.5 * r;
    g.beginPath(); g.arc(s / 2, s / 2, s / 2 - 2 * r, 0, Math.PI * 2); g.fill(); g.stroke();
    g.save(); g.translate(s / 2, s / 2); g.scale(r, r); g.fillStyle = "#fff5d9";
    g.beginPath(); g.ellipse(-1.5, 0, 7.5, 4.2, 0, 0, Math.PI * 2); g.fill();          // body
    g.beginPath(); g.moveTo(4.5, 0); g.lineTo(10, -4.5); g.lineTo(10, 4.5); g.closePath(); g.fill(); // tail
    g.fillStyle = "#245c54"; g.beginPath(); g.arc(-5.5, -1, 1.1, 0, Math.PI * 2); g.fill();          // eye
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
    if (availability !== "available" || !data || !map || map.getSource("st-lakes")) return;
    var box = document.getElementById("stLayer"), vis = (box && box.checked && !box.disabled) ? "visible" : "none";
    map.addImage("st-fish", drawFish(), { pixelRatio: 2 });
    map.addSource("st-lakes", { type: "geojson", cluster: true, clusterRadius: 40, clusterMaxZoom: 10,
      data: { type: "FeatureCollection", features: features() }, attribution: "Stocking: WDFW via data.wa.gov" });
    var group = ["has", "point_count"], recent = ["all", ["!", group], ["<=", ["get", "ago"], GLOW_DAYS]];
    map.addLayer({ id: "st-cluster", type: "circle", source: "st-lakes", filter: group, layout: { visibility: vis },
      paint: { "circle-color": "#245c54", "circle-radius": 10, "circle-stroke-width": 1.4, "circle-stroke-color": "#fff5d9" } });
    map.addLayer({ id: "st-count", type: "symbol", source: "st-lakes", filter: group,
      layout: { visibility: vis, "text-field": ["get", "point_count_abbreviated"], "text-font": ["Noto Sans Bold"],
        "text-size": 12, "text-allow-overlap": true }, paint: { "text-color": "#fff5d9" } });
    map.addLayer({ id: "st-glow", type: "circle", source: "st-lakes", filter: recent, layout: { visibility: vis },
      paint: { "circle-color": "#f9c869", "circle-opacity": 0.5, "circle-blur": 0.7,
        "circle-radius": ["interpolate", ["linear"], ["ln", ["max", ["get", "fish"], 1]], 4, 10, 9, 18] } });
    map.addLayer({ id: "st-ring", type: "circle", source: "st-lakes", filter: recent, layout: { visibility: vis },
      paint: { "circle-color": "rgba(0,0,0,0)", "circle-stroke-color": "#f9c869", "circle-stroke-width": 1.4, "circle-stroke-opacity": 0.9,
        "circle-radius": ["interpolate", ["linear"], ["ln", ["max", ["get", "fish"], 1]], 4, 9, 9, 14] } });
    map.addLayer({ id: "st-hit", type: "circle", source: "st-lakes", layout: { visibility: vis }, paint: { "circle-radius": 22, "circle-color": "#000", "circle-opacity": 0.01 } });
    map.addLayer({ id: "st-pt", type: "symbol", source: "st-lakes", filter: ["!", group], layout: { visibility: vis, "icon-image": "st-fish", "icon-allow-overlap": true, "icon-ignore-placement": true,
      "icon-size": ["interpolate", ["linear"], ["zoom"], 7, 0.41, 9, ["interpolate", ["linear"], ["ln", ["max", ["get","fish"], 1]], 4, .47, 9, .59], 13, ["interpolate", ["linear"], ["ln", ["max", ["get","fish"], 1]], 4, .65, 9, .98]],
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

  function syncControl(checkbox) {
    var box = checkbox || document.getElementById("stLayer");
    if (!box) return false;
    var ok = availability === "available" && !!data;
    box.disabled = !ok;
    box.checked = ok ? !!desiredLayer : false;
    if (box.setAttribute) {
      if (availability === "pending") box.setAttribute("aria-busy", "true");
      else if (box.removeAttribute) box.removeAttribute("aria-busy");
    }
    return box.checked;
  }
  function syncListButton() {
    var btn = document.getElementById("stListBtn");
    if (!btn) return;
    var cnt = btn.querySelector ? btn.querySelector(".st-count") : null;
    if (availability === "available" && data) {
      btn.disabled = false;
      if (cnt) {
        var n = data.waters.filter(function (w) { return recentPlants(w, 7).length; }).length;
        cnt.textContent = n + " ▸";
      }
    } else if (availability === "pending") {
      btn.disabled = true;
      if (cnt) cnt.textContent = "Loading…";
    } else {
      btn.disabled = true;
      if (cnt) cnt.textContent = "Unavailable";
    }
  }
  function syncRetryControl() {
    var unavail = availability === "unavailable";
    if (unavail) hadUnavailable = true;
    if (retryRow) {
      retryRow.hidden = !unavail;
      if (retryRow.style) retryRow.style.display = unavail ? "flex" : "none";
    }
    if (retryBtn) {
      retryBtn.hidden = !unavail;
      retryBtn.disabled = !unavail || retrying;
      retryBtn.textContent = retrying ? "Checking…" : "Retry";
      if (retryBtn.style) retryBtn.style.display = unavail ? "inline-flex" : "none";
      if (retryBtn.setAttribute && retryBtn.removeAttribute) {
        if (retrying) retryBtn.setAttribute("aria-busy", "true");
        else retryBtn.removeAttribute("aria-busy");
      }
    }
    if (statusEl) {
      if (unavail) {
        statusEl.textContent = retrying ? "Checking stocking feed…" : "Stocking feed unavailable.";
      } else if (availability === "available" && hadUnavailable) {
        statusEl.textContent = "Stocking feed restored.";
      } else {
        statusEl.textContent = "";
      }
    }
  }
  function syncControls() {
    var checked = syncControl();
    syncListButton();
    syncRetryControl();
    if (availability !== "available" || !data) {
      setVisible(false);
      closeList();
    } else {
      if (checked && window.SalishMap) addLayer(window.SalishMap);
      setVisible(checked);
    }
  }

  // ---- Layers panel group ----
  function addPanel() {
    var panel = document.getElementById("layers");
    if (!panel || document.getElementById("stLayer")) return;
    var wrap = document.createElement("div");
    wrap.className = "st-group";
    wrap.innerHTML =
      '<label class="ly-row"><span class="ly-tx"><b>Stocked lakes</b><small>120 days · 14d glow · WDFW</small></span><input type="checkbox" id="stLayer" class="ly-sw" disabled></label>' +
      '<button type="button" id="stListBtn" class="st-listbtn" disabled>Stocked this week <span class="st-count">Loading…</span></button>';
    statusEl = document.createElement("span");
    statusEl.id = "stStatus";
    statusEl.className = "st-status";
    statusEl.setAttribute("role", "status");
    statusEl.setAttribute("aria-live", "polite");
    if (statusEl.style) {
      statusEl.style.fontSize = "12px";
      statusEl.style.lineHeight = "1.35";
    }
    retryRow = document.createElement("div");
    retryRow.id = "stRetryRow";
    retryRow.className = "st-retry-row";
    retryRow.hidden = true;
    if (retryRow.style) {
      retryRow.style.display = "none";
      retryRow.style.alignItems = "center";
      retryRow.style.justifyContent = "space-between";
      retryRow.style.gap = "8px";
      retryRow.style.marginTop = "4px";
    }
    retryBtn = document.createElement("button");
    retryBtn.type = "button";
    retryBtn.id = "stRetryBtn";
    retryBtn.className = "st-state-retry";
    retryBtn.setAttribute("data-st-retry", "1");
    retryBtn.setAttribute("aria-label", "Retry loading recently stocked lakes");
    retryBtn.textContent = "Retry";
    retryBtn.hidden = true;
    retryBtn.disabled = true;
    if (retryBtn.style) {
      retryBtn.style.minHeight = "44px";
      retryBtn.style.minWidth = "44px";
      retryBtn.style.padding = "8px 12px";
      retryBtn.style.alignItems = "center";
      retryBtn.style.justifyContent = "center";
      retryBtn.style.display = "none";
    }
    retryBtn.addEventListener("click", function () {
      retryStocking();
    });
    retryRow.appendChild(retryBtn);
    wrap.appendChild(statusEl);
    wrap.appendChild(retryRow);
    if (!window.SalishLayers || !window.SalishLayers.mount("places", wrap)) panel.appendChild(wrap);
    var stLayerEl = document.getElementById("stLayer");
    if (stLayerEl) {
      stLayerEl.addEventListener("change", function (e) {
        var want = !!e.target.checked;
        if (availability === "available" && data) {
          explicitIntent = true; deliberateIntent = true;
          desiredLayer = want;
          persistLayerIntent(desiredLayer);
          if (!want) { setVisible(false); return; }
          if (window.SalishMap) addLayer(window.SalishMap);
          setVisible(true);
          return;
        }
        if (availability === "pending") {
          explicitIntent = true; deliberateIntent = true;
          desiredLayer = want;
          persistLayerIntent(desiredLayer);
        }
        syncControl(e.target);
        setVisible(false);
      });
    }
    var stListBtnEl = document.getElementById("stListBtn");
    if (stListBtnEl) {
      stListBtnEl.addEventListener("click", function () {
        if (availability === "available" && data) { openList(); return; }
        if (availability === "unavailable") { syncControls(); return; }
        if (window.SalishFetch) window.SalishFetch.needDetails();
        loadStocking();
        loaded.then(function (d) { if (availability === "available" && d) openList(); else syncControls(); });
      });
    }
    syncControls();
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
      '<p class="st-fine">WDFW fish plants ' + (data.since ? "since " + esc(shortDate(data.since)) + ", " : "") + "newest first (preliminary; green glow = stocked within " + GLOW_DAYS + " days). Planning only — not for navigation. Check WDFW rules and seasons before you go. " +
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
    if (availability !== "available" || !data) return false;
    if (!list) buildList();
    lastFocus = document.activeElement;
    var p = document.getElementById("layers"), lb = document.getElementById("layersBtn");
    if (p && !p.hidden) {
      if (window.SalishLayers && typeof window.SalishLayers.setOpen === "function") window.SalishLayers.setOpen(false, false);
      else { p.hidden = true; if (lb) lb.setAttribute("aria-expanded", "false"); }
    }
    if (window.SalishCloseCard) { var c = document.getElementById("card"); if (c && !c.hidden) window.SalishCloseCard(); }
    paintList();
    list.hidden = false;
    requestAnimationFrame(function () { requestAnimationFrame(function () { list.classList.add("open"); }); });
    list.querySelector(".st-x").focus({ preventScroll: true });
    return true;
  }
  function closeList() {
    if (!list || list.hidden) return;
    list.classList.remove("open");
    setTimeout(function () { if (!list.classList.contains("open")) list.hidden = true; }, 260);
    var ret = (lastFocus && lastFocus.focus && document.body.contains(lastFocus) && lastFocus.offsetParent !== null)
      ? lastFocus
      : document.getElementById("layersBtn");
    if (ret && ret.focus) ret.focus({ preventScroll: true });
  }

  // ---- start ----
  addPanel();
  var loadedResolve, loadedSettled = false;
  var loaded = new Promise(function (resolve) { loadedResolve = resolve; });
  function resetLoaded() {
    loadedSettled = false;
    loaded = new Promise(function (resolve) { loadedResolve = resolve; });
  }
  function settleLoaded(val) {
    if (!loadedSettled) {
      loadedSettled = true;
      loadedResolve(val);
    } else {
      loaded = Promise.resolve(val);
      loadedResolve = function () {};
    }
  }
  function fetchLive() {
    return fetch(DATA, { cache: "no-store" }).then(function (r) {
      if (!r || !r.ok) throw new Error("HTTP " + (r ? r.status : 0));
      var fromCache = isCachedResponse(r);
      return r.json().then(function (body) {
        if (fromCache && body && typeof body === "object") body.__fromCache = true;
        return body;
      });
    });
  }
  function emitStockingState() {
    try {
      window.dispatchEvent(new CustomEvent("salish:stocking-state", {
        detail: { available: availability === "available" && !!data, data: availability === "available" ? data : null, reason: availabilityReason }
      }));
    } catch (e) { /* old browser */ }
  }
  var loading = false, reqGen = 0, onlineCoalesce = false, activeLiveRetry = null;
  function loadStocking(forceLive) {
    if (forceLive && activeLiveRetry) return activeLiveRetry;
    if (loading && !forceLive) return loaded;
    if (loadedSettled && availability !== "available") resetLoaded();
    loading = true;
    var gen = ++reqGen;
    if (forceLive) {
      retrying = true;
      syncRetryControl();
    }
    var req;
    if (forceLive) {
      req = window.fetchOnce ? window.fetchOnce(DATA, { cache: "no-store" }) : fetchLive();
    } else if (window.fetchOnce) {
      req = window.fetchOnce(DATA);
    } else {
      req = fetchLive();
    }
    var done = req.then(function (d) {
      if (gen !== reqGen) return null;
      loading = false;
      retrying = false;
      activeLiveRetry = null;
      var v = validatePayload(d);
      if (!v.ok) {
        data = null;
        availability = "unavailable";
        availabilityReason = v.reason;
        syncControls();
        settleLoaded(null);
        emitStockingState();
        return null;
      }
      data = v.data;
      availability = "available";
      availabilityReason = "ok";
      syncControls();
      settleLoaded(v.data);
      emitStockingState();
      try {
        window.dispatchEvent(new CustomEvent("salish:stocking-ready", { detail: { data: v.data } }));
      } catch (e) { /* old browser */ }
      return v.data;
    }).catch(function (err) {
      if (gen !== reqGen) return null;
      loading = false;
      retrying = false;
      activeLiveRetry = null;
      data = null;
      availability = "unavailable";
      var msg = err && err.message ? String(err.message) : "";
      if (/HTTP\s+\d+/.test(msg)) availabilityReason = "http-error";
      else if (err && (err.name === "SyntaxError" || /JSON/i.test(msg))) availabilityReason = "invalid-json";
      else availabilityReason = "network-error";
      syncControls();
      settleLoaded(null);
      emitStockingState();
      return null;
    });
    if (forceLive) activeLiveRetry = done;
    return done;
  }
  function retryStocking() {
    if (availability === "available" && data) return loaded;
    if (activeLiveRetry) return activeLiveRetry;
    return loadStocking(true);
  }
  function onStockingOnline() {
    if (typeof navigator !== "undefined" && navigator && navigator.onLine === false) return;
    if (availability === "available" && data) return;
    if (activeLiveRetry) return;
    if (onlineCoalesce) return;
    onlineCoalesce = true;
    Promise.resolve().then(function () { onlineCoalesce = false; });
    loadStocking(true);
  }
  window.addEventListener("online", onStockingOnline);
  window.addEventListener("salish:online", onStockingOnline);
  if (window.SalishFetch) window.SalishFetch.whenDetails(loadStocking);
  else loadStocking();
  // Only the marker feed, after first paint. Recheck in case a preset changed during the fetch.
  function start() {
    if (availability === "unavailable") { syncControls(); return; }
    if (availability === "available") { syncControls(); return; }
    if (!desiredLayer) return;
    loadStocking();
    loaded.then(function () { syncControls(); });
  }
  if (window.SalishFetch && window.SalishFetch.afterFirstPaint) window.SalishFetch.afterFirstPaint(start);
  else if (window.SalishReady) start(); else window.addEventListener("salish:ready", start);
  window.addEventListener("salish:activity", function (e) {
    var d = e && e.detail, layers = d && d.layers;
    if (!layers || typeof layers.stLayer !== "boolean") return;
    stockingApi.setDesired(layers.stLayer, d.deliberate === false ? { fromPreset: true } : { onlyIfSaved: true });
  });
  // Time machine: "days ago" and the 14-day glow follow the viewed day.
  if (window.SalishTime) window.SalishTime.onChange(function () {
    if (availability !== "available" || !data) { syncControls(); return; }
    var map = window.SalishMap, src = map && data && map.getSource("st-lakes");
    if (src) src.setData({ type: "FeatureCollection", features: features() });
    syncListButton();
    if (list && !list.hidden) paintList();
  });
  // For today.js: waters planted within the last `days` of the viewed day, freshest first.
  function recent(days) {
    if (availability !== "available" || !data) return [];
    return data.waters.map(function (w) { return { w: w, ps: recentPlants(w, days).filter(function (p) { return dayNum(p.date) <= dayNum(todayPT()); }) }; })
      .filter(function (r) { return r.ps.length; })
      .map(function (r) {
        var fish = r.ps.reduce(function (a, p) { return a + p.count; }, 0), sp = {};
        r.ps.forEach(function (p) { sp[p.species || p.species_type] = 1; });
        var hasCatchable = r.ps.some(function (p) { return plantStockType(p) === "catchable"; });
        var hasFry = r.ps.some(function (p) { return plantStockType(p) === "fry"; });
        return { id: r.w.id, name: r.w.name, county: r.w.county, lat: r.w.lat, lon: r.w.lon, last: r.ps[0].date, ago: daysAgo(r.ps[0].date), fish: fish, species: Object.keys(sp), catchable: hasCatchable, fry: hasFry, url: safeURL(data.report_url) || safeURL(data.source_url) || "https://data.wa.gov/d/6fex-3r7d" };
      })
      .sort(function (a, b) { return a.ago - b.ago || b.fish - a.fish; });
  }
  var stockingApi = {
    isAvailable: function () { return availability === "available" && !!data; },
    getData: function () { return availability === "available" && data ? data : null; },
    getAvailability: function () {
      return { state: availability, available: availability === "available" && !!data, reason: availabilityReason, desired: desiredLayer, deliberate: deliberateIntent };
    },
    hasExplicitIntent: function () { return explicitIntent; },
    setDesired: function (want, opts) {
      var fromRestore = !!(opts && opts.fromRestore === true);
      var fromPreset = !!(opts && opts.fromPreset === true);
      var onlyIfSaved = !!(opts && opts.onlyIfSaved === true);
      if (fromRestore && explicitIntent) {
        syncControls();
        return availability === "available" && !!data && desiredLayer;
      }
      desiredLayer = !!want;
      if (!fromRestore) {
        explicitIntent = true;
        deliberateIntent = !fromPreset && !onlyIfSaved;
        if (!fromPreset) persistLayerIntent(desiredLayer, onlyIfSaved);
      }
      syncControls();
      if (desiredLayer && availability === "pending" && !loading) loadStocking();
      return availability === "available" && !!data && desiredLayer;
    },
    retry: retryStocking,
    syncControl: syncControl,
    validatePayload: validatePayload,
    classifyPlant: plantStockType,
    stockReconSpec: stockReconSpec,
    recent: recent,
    openWater: function (id) {
      if (availability !== "available" || !data) return false;
      var w = byId(id);
      return w ? openWater(w) : false;
    },
    open: openList,
    close: closeList,
    show: function (on) {
      var want = on !== false;
      explicitIntent = true; deliberateIntent = true;
      desiredLayer = want;
      persistLayerIntent(desiredLayer);
      if (availability === "unavailable") {
        syncControls();
        return false;
      }
      if (availability === "available" && data) {
        syncControls();
        return want;
      }
      syncControls();
      if (window.SalishFetch) window.SalishFetch.needDetails();
      loadStocking();
      loaded.then(function () { syncControls(); });
      return false;
    }
  };
  Object.defineProperty(stockingApi, "ready", {
    get: function () { return loaded; },
    enumerable: true,
    configurable: true
  });
  window.SalishStocking = stockingApi;
})();
