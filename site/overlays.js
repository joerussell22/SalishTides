// SalishTides opt-in rules overlays (DESIGN.md "Opt-in power layers": every
// overlay starts OFF and vanishes when turned off). Two Layers toggles:
//  - "Shellfish closures (WA DOH)": ./data/shellfish_zones.geojson + shellfish.json
//    (scripts/fetch_shellfish.py). Closed zones get diagonal hatching and a red
//    boundary. Other zones get a neutral edge. Tapping a zone opens its DOH
//    status, the species affected, the DOH update time and the DOH link, always
//    with "Check the DOH map before harvesting". If the data are more than 24 h
//    old, of unknown age, not ok, or the app is offline, nothing is called open or
//    closed: every zone reads "Status unknown · Check WA DOH today" and the map draws
//    no fills. shellState() decides this on load, on tap, on resume and on/offline.
//  - "Marine area lines": ./data/marine_areas.geojson (scripts/fetch_marine_areas.py)
//    as thin quiet lines. Tapping inside an area opens its name and WDFW rules link.
// Files load only when a toggle is first switched on.
// API: window.SalishOverlays.{setShellfish(on), setMarine(on)}
(function () {
  "use strict";
  var HOUR = 3600000, STALE_H = 24;
  var DOH_MAP = "https://fortress.wa.gov/doh/biotoxin/biotoxin.html";
  var SH_LAYERS = ["sh-fill", "sh-neutral-case", "sh-neutral", "sh-casing", "sh-edge", "sh-label", "sh-hit"], MA_LAYERS = ["ma-line-casing", "ma-line", "ma-hit"];
  var shell = null, shellMeta = null, marine = null, marineLines = null, shLoad = null, maLoad = null, want = { sh: false, ma: true };

  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }
  function safeURL(u) { return /^https:\/\//i.test(u || "") ? u : ""; }
  function getJSON(u) {
    if (window.fetchOnce) return window.fetchOnce(u);
    return fetch(u, { cache: "no-store" }).then(function (r) {
      if (!r.ok) throw new Error("HTTP " + r.status);
      return r.json().then(function (d) {
        if (d && typeof d === "object") d.__fromCache = r.headers.get("x-st-from-cache") === "1";
        return d;
      });
    });
  }
  function when(iso) {
    var t = Date.parse(iso);
    if (isNaN(t)) return "unknown";
    var day = new Date(t).toLocaleString("en-US", { timeZone: "America/Los_Angeles", weekday: "short", month: "short", day: "numeric" });
    var clock = window.SalishTime && window.SalishTime.clock ? window.SalishTime.clock(t) :
      new Date(t).toLocaleString("en-US", { timeZone: "America/Los_Angeles", hour: "numeric", minute: "2-digit" });
    return day + " " + clock + " PT";
  }
  function ageH(iso) { var t = Date.parse(iso); return isNaN(t) ? Infinity : (Date.now() - t) / HOUR; }
  // Fresh = the polygons we draw were read from DOH within 24 h, their collector said ok,
  // the summary (if any) is the same read, and we're online. Unknown or future
  // (> 1 h clock skew) read time fails closed.
  function shellFresh() {
    if (navigator.onLine === false || !shell || shell.__fromCache || shell.status !== "ok") return false;
    if (shellMeta && shellMeta !== shell && (shellMeta.__fromCache || shellMeta.status !== shell.status || shellMeta.generated_utc !== shell.generated_utc)) return false;
    var a = ageH(shell.generated_utc);
    return a >= -1 && a <= STALE_H;
  }
  // The one place a zone's status, badge and headline are decided.
  function shellState(p) {
    var fresh = shellFresh();
    var state = !fresh ? "unknown" : p.biotoxin_closure === true ? "closed" : p.biotoxin_closure === false ? "open" : "unknown";
    var label = state === "closed" ? "Biotoxin closure" : state === "open" ? "No biotoxin closure listed" : "Status unknown · Check WA DOH today";
    return { fresh: fresh, state: state, label: label };
  }
  // Re-decide every zone and repaint the map (load, tap, resume, online/offline).
  var expT = null;
  function restate() {
    if (!shell) return;
    // One timer re-decides everything when the data cross 24 h, even with nothing tapped.
    if (expT) clearTimeout(expT);
    expT = shellFresh() ? setTimeout(restate, Math.max(0, (STALE_H - ageH(shell.generated_utc)) * HOUR) + 1000) : null;
    (shell.features || []).forEach(function (f, i) {
      var p = f.properties || (f.properties = {});
      p._i = i;
      p._state = shellState(p).state;
    });
    var map = window.SalishMap, src = map && map.getSource && map.getSource("shellfish");
    if (src && src.setData) src.setData(shell);
    // An open shellfish sheet is rebuilt in place so its badge can't outlive the data.
    var c = document.getElementById("card"), o = c && !c.hidden && c.querySelector("[data-sh-zone]");
    var f = o && shell.features[+o.getAttribute("data-sh-zone")];
    if (f) {
      var sc = c.querySelector(".card-scroll") || c, top = sc.scrollTop;
      sc.innerHTML = shellSheet(f.properties);
      if (sc !== c) sc.querySelectorAll(".x").forEach(function (x) { x.remove(); });
      sc.scrollTop = top;
    }
  }

  var css = document.createElement("style");
  css.id = "overlays-css";
  css.textContent = [
    ".ov-head{position:relative;padding:18px 64px 4px 16px}",
    ".ov-head .x{top:12px;right:12px}",
    ".ov-kick{margin:0;font-size:12px;font-weight:700;letter-spacing:.08em;text-transform:uppercase;color:var(--muted)}",
    ".ov-head h3{margin:4px 0 0;font-size:20px;font-weight:650;line-height:1.25}",
    ".ov-stat{display:inline-flex;align-items:center;gap:8px;margin:10px 0 0;padding:6px 12px;border-radius:999px;font-size:14px;font-weight:700}",
    ".ov-stat i{width:10px;height:10px;border-radius:50%;background:currentColor}",
    ".ov-stat.closed{color:#F2A49B;background:rgba(201,92,84,.18)}",
    ".ov-stat.open{color:#9FD3C7;background:rgba(95,179,163,.14)}",
    ".ov-stat.unknown{color:#F2C46B;background:rgba(242,196,107,.14)}",
    ".ov-rows{margin:12px 0 0;border-top:1px solid rgba(255,255,255,.07)}",
    ".ov-row{display:flex;gap:12px;padding:10px 0;border-bottom:1px solid rgba(255,255,255,.07);font-size:14px;line-height:1.4}",
    ".ov-row span{flex:0 0 96px;color:var(--muted)}",
    ".ov-warn{margin:12px 0 0;padding:10px 12px;border-radius:12px;background:rgba(242,196,107,.1);border:1px solid rgba(242,196,107,.35);font-size:14px;line-height:1.4}",
    ".ov-warn a,.ov-link a{color:var(--teal);font-weight:600}",
    ".ov-link{margin:12px 0 0;font-size:14px}",
    ".ov-note{margin:8px 0 0;font-size:14px;color:var(--muted);line-height:1.45}"
  ].join("\n");
  document.head.appendChild(css);

  // ---- data ----
  function loadShell() {
    if (shLoad) return shLoad;
    shLoad = Promise.all([getJSON("./data/shellfish_zones.geojson"), getJSON("./data/shellfish.json").catch(function () { return null; })]).then(function (r) {
      shell = r[0];
      shellMeta = r[1] || shell;
      // The map paints a fill only while the data are fresh; stale → every zone unknown.
      restate();
    }).catch(function () { shLoad = null; shell = null; throw new Error("shellfish unavailable"); });
    return shLoad;
  }
  function loadMarine() {
    if (maLoad) return maLoad;
    maLoad = Promise.all([
      getJSON("./data/marine_areas.geojson"),
      getJSON("./data/marine_area_lines.geojson").catch(function () { return null; })
    ]).then(function (r) {
      var g = r[0], lines = r[1];
      marine = g;
      (g.features || []).forEach(function (f, i) { (f.properties || (f.properties = {}))._i = i; });
      // Fail closed: draw boundary lines only from shared-edge LineStrings, never polygon outlines.
      var lf = lines && Array.isArray(lines.features)
        ? lines.features.filter(function (f) { return f && f.geometry && (f.geometry.type === "LineString" || f.geometry.type === "MultiLineString"); })
        : [];
      marineLines = lf.length ? { type: "FeatureCollection", features: lf } : null;
    }).catch(function () { maLoad = null; marine = null; marineLines = null; throw new Error("marine areas unavailable"); });
    return maLoad;
  }

  // ---- map layers (added on first switch-on, below the app's markers) ----
  function tap(id) {
    var tl = window.SalishTapLayers = window.SalishTapLayers || [], map = window.SalishMap;
    if (tl.indexOf(id) < 0) tl.push(id);
    map.on("mouseenter", id, function () { map.getCanvas().style.cursor = "pointer"; });
    map.on("mouseleave", id, function () { map.getCanvas().style.cursor = ""; });
  }
  function isLight() { return document.documentElement.dataset.theme === "light"; }
  // Vault 038-01. The continuous outer rail backs every hazard dash. All
  // closure-specific layers use the same freshness-controlled source filter.
  function shellCasing() { return isLight() ? "#FFFBEB" : "#070D14"; }
  function shellEdge() { return isLight() ? "#881337" : "#FDA4AF"; }
  function shellHatch(map) {
    var key = "st-doh-hatch-" + (isLight() ? "light" : "dark");
    if (!map.hasImage || !map.addImage) return null;
    if (!map.hasImage(key)) {
      var ink = parseInt(shellEdge().slice(1), 16);
      var data = new Uint8Array(8 * 8 * 4);
      for (var y = 0; y < 8; y++) {
        for (var x = 0; x < 8; x++) {
          if ((x + y) % 8 < 2) data.set([ink >> 16, (ink >> 8) & 255, ink & 255, 255], (y * 8 + x) * 4);
        }
      }
      try { map.addImage(key, { width: 8, height: 8, data: data }); }
      catch (e) { return null; }
    }
    return map.hasImage(key) ? key : null;
  }
  function shellPill(map) {
    // Local high-density label avoids a remote sprite or glyph request.
    var key = "st-doh-closed-" + (isLight() ? "light" : "dark");
    if (!map.hasImage || !map.addImage) return null;
    if (map.hasImage(key)) return key;
    var canvas = document.createElement("canvas");
    canvas.width = 152; canvas.height = 48;
    var ctx = canvas.getContext && canvas.getContext("2d");
    if (!ctx) return null;
    ctx.fillStyle = shellCasing();
    ctx.beginPath(); ctx.arc(24, 24, 24, Math.PI / 2, Math.PI * 1.5);
    ctx.arc(128, 24, 24, -Math.PI / 2, Math.PI / 2); ctx.closePath(); ctx.fill();
    ctx.fillStyle = shellEdge();
    ctx.textAlign = "center"; ctx.textBaseline = "middle"; ctx.font = "bold 24px sans-serif";
    ctx.fillText("CLOSED", 76, 25);
    try { map.addImage(key, ctx.getImageData(0, 0, 152, 48), { pixelRatio: 2 }); }
    catch (e) { return null; }
    return map.hasImage(key) ? key : null;
  }
  function applyTheme() {
    var map = window.SalishMap;
    if (!map) return;
    if (map.getLayer("sh-casing")) map.setPaintProperty("sh-casing", "line-color", shellCasing());
    if (map.getLayer("sh-edge")) map.setPaintProperty("sh-edge", "line-color", shellEdge());
    if (map.getLayer("sh-neutral-case")) map.setPaintProperty("sh-neutral-case", "line-color", isLight() ? "#F3EFE4" : "#020617");
    if (map.getLayer("sh-neutral")) map.setPaintProperty("sh-neutral", "line-color", isLight() ? "#1E3548" : "#E8EDF2");
    if (map.getLayer("sh-fill")) {
      map.setPaintProperty("sh-fill", "fill-color", shellEdge());
      map.setPaintProperty("sh-fill", "fill-pattern", shellHatch(map));
    }
    if (map.getLayer("sh-label")) {
      var image = shellPill(map);
      if (image) map.setLayoutProperty("sh-label", "icon-image", image);
    }
    if (map.getLayer("ma-line-casing")) {
      map.setPaintProperty("ma-line-casing", "line-color", isLight() ? "#1A2B2A" : "#020617");
      map.setPaintProperty("ma-line-casing", "line-opacity", isLight() ? 0.92 : 0.85);
    }
    if (map.getLayer("ma-line")) {
      map.setPaintProperty("ma-line", "line-color", isLight() ? "#67E8F9" : "#22D3EE");
      map.setPaintProperty("ma-line", "line-opacity", isLight() ? 1 : 0.92);
    }
  }
  function addShell(map) {
    if (!shell || map.getSource("shellfish")) return;
    var closed = ["==", ["get", "_state"], "closed"], other = ["!", closed];
    map.addSource("shellfish", { type: "geojson", data: shell, attribution: "Shellfish: WA DOH" });
    var fill = { "fill-color": shellEdge(), "fill-opacity": 0.18 }, pattern = shellHatch(map);
    if (pattern) fill["fill-pattern"] = pattern;
    map.addLayer({ id: "sh-fill", type: "fill", source: "shellfish", filter: closed, layout: { visibility: "none" }, paint: fill });
    map.addLayer({ id: "sh-neutral-case", type: "line", source: "shellfish", filter: other, layout: { visibility: "none" },
      paint: { "line-color": isLight() ? "#F3EFE4" : "#020617", "line-opacity": 1, "line-width": 3 } });
    map.addLayer({ id: "sh-neutral", type: "line", source: "shellfish", filter: other, layout: { visibility: "none" },
      paint: { "line-color": isLight() ? "#1E3548" : "#E8EDF2", "line-opacity": 1, "line-width": 1 } });
    map.addLayer({ id: "sh-casing", type: "line", source: "shellfish", filter: closed, layout: { visibility: "none" },
      paint: { "line-color": shellCasing(), "line-opacity": 1, "line-width": 4.5 } });
    map.addLayer({ id: "sh-edge", type: "line", source: "shellfish", filter: closed, layout: { visibility: "none" },
      paint: { "line-color": shellEdge(), "line-opacity": 1, "line-width": 2.25, "line-dasharray": [6, 3, 1.5, 3] } });
    var pill = shellPill(map);
    if (pill) map.addLayer({ id: "sh-label", type: "symbol", source: "shellfish", filter: closed, minzoom: 10.5,
      layout: { visibility: "none", "icon-image": pill, "icon-padding": 6, "icon-allow-overlap": false } });
    map.addLayer({ id: "sh-hit", type: "fill", source: "shellfish", layout: { visibility: "none" }, paint: { "fill-color": "#000", "fill-opacity": 0.01 } });
    tap("sh-hit");
  }
  function addMarine(map) {
    if (marine && !map.getSource("marine-areas")) {
      map.addSource("marine-areas", { type: "geojson", data: marine, attribution: "Marine areas: WDFW" });
      map.addLayer({ id: "ma-hit", type: "fill", source: "marine-areas", layout: { visibility: "none" }, paint: { "fill-color": "#000", "fill-opacity": 0.01 } });
      tap("ma-hit");
    }
    if (marineLines && !map.getSource("marine-area-lines")) {
      map.addSource("marine-area-lines", { type: "geojson", data: marineLines, attribution: "Marine areas: WDFW" });
      // MapLibre scales dash lengths with line width. Keep the wider casing
      // continuous so every dash stays backed even across coastlines.
      map.addLayer({ id: "ma-line-casing", type: "line", source: "marine-area-lines", layout: { visibility: "none", "line-join": "round", "line-cap": "round" },
        paint: { "line-color": isLight() ? "#1A2B2A" : "#020617", "line-opacity": isLight() ? 0.92 : 0.85, "line-width": ["interpolate", ["linear"], ["zoom"], 7, 3.5, 12, 5.0] } });
      map.addLayer({ id: "ma-line", type: "line", source: "marine-area-lines", layout: { visibility: "none", "line-join": "round" },
        paint: { "line-color": isLight() ? "#67E8F9" : "#22D3EE", "line-opacity": isLight() ? 1 : 0.92, "line-width": ["interpolate", ["linear"], ["zoom"], 7, 1.8, 12, 2.2], "line-dasharray": [6, 4] } });
    }
  }
  function vis(map, ids, on) { ids.forEach(function (l) { if (map.getLayer(l)) map.setLayoutProperty(l, "visibility", on ? "visible" : "none"); }); }
  function apply() {
    var map = window.SalishMap;
    if (!map || !window.SalishReady) return;
    if (want.sh && shell) addShell(map);
    if (want.ma && marine) addMarine(map);
    vis(map, SH_LAYERS, want.sh);
    vis(map, MA_LAYERS, want.ma);
  }
  function setShellfish(on) {
    want.sh = !!on;
    var box = document.getElementById("shLayer");
    if (box) box.checked = want.sh;
    if (!want.sh) return apply();
    loadShell().then(apply).catch(function () { if (box) { box.checked = false; box.disabled = true; box.parentNode.title = "Shellfish data unavailable right now"; } want.sh = false; });
  }
  function setMarine(on) {
    want.ma = !!on;
    var box = document.getElementById("maLayer");
    if (box) box.checked = want.ma;
    if (!want.ma) return apply();
    loadMarine().then(apply).catch(function () { if (box) { box.checked = false; box.disabled = true; } want.ma = false; });
  }

  // ---- sheets ----
  function shellSheet(p) {
    var s = shellState(p), fresh = s.fresh, state = s.state, label = s.label;
    var species = state === "closed" ? (p.closed_species || p.doh_text || "Not stated") : state === "open" ? "None listed by DOH" : "—";
    var meta = shellMeta || {};
    var link = safeURL(meta.source_url) || DOH_MAP;
    return '<div class="ov-head" data-sh-zone="' + esc(p._i) + '"><button class="x" aria-label="Close">×</button><p class="ov-kick">Shellfish · WA DOH biotoxin zone' + (p.zone_id ? " " + esc(p.zone_id) : "") + "</p>" +
      "<h3>" + esc(p.name || "Shellfish zone") + "</h3>" +
      '<span class="ov-stat ' + state + '"><i></i>' + esc(label) + "</span></div>" +
      '<div class="body" style="padding-top:0">' +
      '<div class="ov-rows">' +
        '<div class="ov-row"><span>Species</span><b>' + esc(species) + "</b></div>" +
        '<div class="ov-row"><span>DOH updated</span>' + esc(when(meta.layer_last_edit_utc)) + "</div>" +
        '<div class="ov-row"><span>Read by app</span>' + esc(when(meta.generated_utc)) + "</div>" +
      "</div>" +
      (!fresh ? '<p class="ov-note">This copy of the DOH data is more than 24 hours old, the app is offline, or its age could not be checked, so the app won\'t say whether this beach is open or closed.</p>' : "") +
      (state === "open" ? '<p class="ov-note">No biotoxin closure doesn\'t mean safe or open: beaches can still be closed for pollution, by season or by WDFW rules.</p>' : "") +
      '<p class="ov-warn"><b>Check the DOH map before harvesting.</b> <a href="' + esc(link) + '" target="_blank" rel="noopener noreferrer">DOH Shellfish Safety Map ↗</a></p>' +
      '<p class="ov-link"><a href="https://wdfw.wa.gov/fishing/shellfishing-regulations" target="_blank" rel="noopener noreferrer">WDFW shellfish seasons and rules ↗</a></p>' +
      '<p class="src">WA DOH Biotoxin Closure Zones. DOH makes no warranty of accuracy or timeliness. Biotoxin closures only.</p><span class="sp" hidden></span></div>';
  }
  var MON = ["J", "F", "M", "A", "M", "J", "J", "A", "S", "O", "N", "D"];
  function maRunsHTML(area) {
    var R = window.SalishRuns;
    if (!R || typeof R.runs !== "function" || !area) return "";
    var pre = "ma:" + String(area), curM = window.SalishTime ? window.SalishTime.pt(window.SalishTime.now()).m : new Date().getMonth() + 1;
    var list = (R.runs() || []).filter(function (r) {
      return Array.isArray(r.units) && r.units.some(function (u) { return u === pre || String(u).indexOf(pre + "/") === 0; });
    });
    if (!list.length) return "";
    var cols = (R.colors) || {};
    var head = '<tr><th class="spn">Run</th>' + MON.map(function (m) { return "<th>" + m + "</th>"; }).join("") + "</tr>";
    var rows = list.map(function (r) {
      var byM = {}; (r.months || []).forEach(function (x) { byM[x.m] = x.s; });
      var c = cols[r.species] || "var(--st-signal-active)";
      return '<tr style="--c:' + esc(c) + '"><th class="spn"><button type="button" class="tap-link" data-ma-run="' + esc(r.id) + '">' + esc(r.name) + "</button></th>" +
        MON.map(function (m, i) {
          var s = byM[i + 1] || 0;
          return '<td class="' + (s ? "on s" + s : "") + (i + 1 === curM ? " cur" : "") + '"><i></i></td>';
        }).join("") + "</tr>";
    }).join("");
    return '<div class="rb-slot"><h4 class="rb-tag">Salmon runs · 12-month<span>' + list.length + ' sourced</span></h4>' +
      '<table class="rb-cal" aria-label="12-month salmon runs in Marine Area ' + esc(area) + '">' + head + rows + "</table></div>";
  }
  // Match published area IDs exactly. A regional season never implies a local opening.
  function areaSpots(area) {
    var api = window.SalishHotspots;
    return (api && api.list ? api.list() : []).filter(function (s) {
      return s && s.spot_id && s.name && Number.isFinite(s.lat) && Number.isFinite(s.lon) &&
        String(s.marine_area || "").replace(/^MA\s*/i, "") === String(area);
    });
  }
  function chooseSpot(s) {
    if (window.SalishRuns && document.querySelector("#runs.open")) window.SalishRuns.close();
    window.SalishHotspots.open(s.spot_id).then(function (shown) {
      if (shown === false) return;
      var card = document.querySelector('#card [data-recon-brief="hole"]');
      if (card && card.getAttribute("data-rb-place-id") === "hole:" + s.spot_id) {
        window.SalishMap.easeTo({ center: [s.lon, s.lat], zoom: 12,
          duration: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? 0 : 500 });
      }
    });
  }
  function addSpotChips(container) {
    var api = window.SalishHotspots;
    if (!container || !api || !api.load) return;
    api.load().then(function () {
      if (!container.isConnected) return;
      areaSpots(container.dataset.maSpots).forEach(function (spot) {
        var button = document.createElement("button");
        button.type = "button"; button.dataset.maSpot = spot.spot_id;
        button.textContent = spot.name;
        button.addEventListener("click", function () { chooseSpot(spot); });
        container.appendChild(button);
        container.hidden = false;
      });
    }).catch(function () { /* Rules and official sources remain available. */ });
  }
  function mountAreaPill(map) {
    var card = document.getElementById("card"), selected = null, target = null;
    if (!card || !map.getCenter || document.getElementById("stAreaPill")) return;
    var pill = document.createElement("button");
    pill.id = "stAreaPill"; pill.type = "button"; pill.hidden = true;
    document.body.appendChild(pill);
    function hide() { pill.hidden = true; target = null; }
    function marineAt(ll) {
      if (!map.getLayer("ma-hit") || !want.ma) return null;
      var areas = map.queryRenderedFeatures(map.project(ll), { layers: ["ma-hit"] });
      return areas.length && areas[0].properties.area || null;
    }
    function offer() {
      hide();
      var holes = document.getElementById("hsLayer");
      if (map.getZoom() < 10.5 || map.isMoving() || (holes && !holes.checked)) return;
      var center = map.getCenter(), area = marineAt(center);
      if (!area) return;
      if (!card.hidden) {
        if (!selected || !card.querySelector("[data-recon-brief]")) return;
        if (center.distanceTo(selected.ll) <= 3000 && (!selected.area || selected.area === area)) return;
      }
      var nearest = 25000;
      areaSpots(area).forEach(function (s) {
        var dist = center.distanceTo({ lng: s.lon, lat: s.lat });
        if (dist < nearest && (card.hidden || card.getAttribute("data-rb-place-id") !== "hole:" + s.spot_id)) {
          target = s; nearest = dist;
        }
      });
      if (!target) return;
      pill.textContent = (card.hidden ? "Inspect " : "Use this area · ") + target.name + " · MA " + area + " ▸";
      pill.title = pill.textContent;
      pill.hidden = false;
    }
    window.addEventListener("salish:card", function (e) {
      hide();
      var ll = { lng: e.detail.lon, lat: e.detail.lat };
      selected = { ll: ll, area: marineAt(ll) };
    });
    pill.addEventListener("click", function () { var s = target; hide(); if (s) chooseSpot(s); });
    map.on("movestart", hide);
    map.on("moveend", offer);
    map.on("idle", offer);
    if (window.MutationObserver) new MutationObserver(offer).observe(card, { attributes: true, attributeFilter: ["hidden"] });
    document.getElementById("layers").addEventListener("change", offer);
  }
  function marineSheet(p) {
    var url = safeURL(p.wdfw_url) || "https://wdfw.wa.gov/fishing/regulations";
    // The card names a WAC only when the file carries one the collector saw served as a current section (fetch_marine_areas.py).
    // It used to print WDFW's own field, 220-056-185 (a chapter repealed in 1980), and to fall back on a citation of its own.
    // The legal definition of the areas is cited once, in Sources below.
    var wac = p.wac ? " · WAC " + p.wac : "";
    var title = "Marine Area " + esc(p.area) + (p.name ? " · " + esc(p.name) : "");
    return '<div class="rb-card"><div class="rb-body">' +
      '<div class="rb-tier1"><span class="rb-kind">Marine Area</span>' +
      '<h3 class="ov-title">' + title + "</h3>" +
      '<p class="rb-meta">WDFW' + esc(wac) + "</p></div>" +
      '<div class="rb-slot" data-ma-spots="' + esc(p.area) + '" hidden><h4 class="rb-tag">Named spots here</h4></div>' +
      maRunsHTML(p.area) +
      '<div class="rb-slot"><h4 class="rb-tag">When &amp; go</h4>' +
      '<div class="rb-banner"><b>Check WDFW before you fish</b>Seasons and limits change mid-season.</div>' +
      '<div class="rb-links">' +
        '<a class="rb-link" href="' + esc(url) + '" target="_blank" rel="noopener noreferrer">WDFW MA ' + esc(p.area) + " rules ↗</a>" +
        '<a class="rb-link" href="https://wdfw.wa.gov/fishing/regulations/emergency-rules" target="_blank" rel="noopener noreferrer">Emergency rules ↗</a>' +
      "</div></div>" +
      '<div class="rb-slot"><details class="rb-fold" data-sources><summary>Sources (2)</summary><ul class="rb-list">' +
        '<li><a href="' + esc(url) + '" target="_blank" rel="noopener noreferrer">WDFW Marine Area ' + esc(p.area) + " ↗</a> <small>(WDFW)</small></li>" +
        '<li>Lines: WDFW GIS, display only. Legal boundaries: <a href="https://app.leg.wa.gov/WAC/default.aspx?cite=220-311-010" target="_blank" rel="noopener noreferrer">WAC 220-311-010 ↗</a> <small>(WA State)</small></li>' +
      "</ul></details></div>" +
      '<p class="rb-safe">Planning only — not for navigation. <a href="' + esc(url) + '" target="_blank" rel="noopener noreferrer">Check WDFW rules ↗</a></p>' +
      '<span class="sp" hidden></span></div></div>';
  }
  function openSheet(html) {
    if (!window.SalishOpenCard) return;
    window.SalishOpenCard(html);
    var c = document.getElementById("card");
    if (c) {
      c.scrollTop = 0;
      addSpotChips(c.querySelector("[data-ma-spots]"));
      c.querySelectorAll("[data-ma-run]").forEach(function (b) {
        b.addEventListener("click", function () {
          if (window.SalishRuns && window.SalishRuns.openRun) window.SalishRuns.openRun(b.getAttribute("data-ma-run"));
        });
      });
    }
  }
  function openMarine(area) {
    return loadMarine().then(function () {
      var f = marine && (marine.features || []).filter(function (x) { return x.properties && String(x.properties.area) === String(area); })[0];
      if (f) openSheet(marineSheet(f.properties));
    }).catch(function () {});
  }

  // One tap handler: other tap layers (places, hotspots, border...) win; then a
  // shellfish zone, then a marine area.
  function onClick(e) {
    var map = window.SalishMap, mine = ["sh-hit", "ma-hit"];
    var others = (window.SalishTapLayers || []).filter(function (l) { return mine.indexOf(l) < 0 && map.getLayer(l) && map.getLayoutProperty(l, "visibility") !== "none"; });
    if (others.length && map.queryRenderedFeatures(e.point, { layers: others }).length) return;
    var on = mine.filter(function (l) { return map.getLayer(l) && map.getLayoutProperty(l, "visibility") !== "none"; });
    if (!on.length) return;
    var hits = map.queryRenderedFeatures(e.point, { layers: on });
    var sh = hits.filter(function (f) { return f.layer.id === "sh-hit"; })[0], ma = hits.filter(function (f) { return f.layer.id === "ma-hit"; })[0];
    if (sh && shell) { restate(); openSheet(shellSheet(shell.features[sh.properties._i].properties)); }
    else if (ma && marine) openSheet(marineSheet(marine.features[ma.properties._i].properties));
  }

  // ---- Layers panel: mount Marine areas & Shellfish closures under Rules ----
  function addPanel() {
    var panel = document.getElementById("layers");
    if (!panel || document.getElementById("shLayer")) return;
    var maLab = document.createElement("label");
    maLab.className = "ly-row";
    maLab.innerHTML = '<i class="ly-key ly-ma" aria-hidden="true"></i><span class="ly-tx"><b>Marine areas</b><small>WDFW boundaries</small></span><input type="checkbox" id="maLayer" class="ly-sw" checked>';
    var shLab = document.createElement("label");
    shLab.className = "ly-row";
    shLab.innerHTML = '<i class="ly-key ly-sh" aria-hidden="true"></i><span class="ly-tx"><b>Shellfish closures</b><small>Closed (red) · WA DOH</small></span><input type="checkbox" id="shLayer" class="ly-sw">';
    var rulesList = panel.querySelector('[data-group="rules"] .ly-list');
    if (rulesList) {
      rulesList.appendChild(maLab);
      rulesList.appendChild(shLab);
    } else {
      panel.appendChild(maLab);
      panel.appendChild(shLab);
    }
    document.getElementById("shLayer").addEventListener("change", function (e) { setShellfish(e.target.checked); });
    document.getElementById("maLayer").addEventListener("change", function (e) { setMarine(e.target.checked); });
  }

  addPanel();
  function start() {
    var map = window.SalishMap;
    if (!map) return;
    map.on("click", onClick);
    mountAreaPill(map);
    var bootMarine = function () {
      var box = document.getElementById("maLayer");
      want.ma = box ? box.checked : want.ma;
      if (want.ma) setMarine(true);
      else apply();
    };
    if (window.SalishFetch && window.SalishFetch.afterFirstPaint) window.SalishFetch.afterFirstPaint(bootMarine);
    else if (window.requestIdleCallback) window.requestIdleCallback(bootMarine, { timeout: 900 });
    else setTimeout(bootMarine, 200);
  }
  if (window.SalishReady) start(); else window.addEventListener("salish:ready", start);
  window.addEventListener("salish:theme", applyTheme);
  window.addEventListener("online", restate);
  window.addEventListener("offline", restate);
  document.addEventListener("visibilitychange", function () { if (document.visibilityState !== "hidden") restate(); });

  window.SalishOverlays = { setShellfish: setShellfish, setMarine: setMarine, openMarine: openMarine };
})();
