// SalishTides US–Canada border: an off-by-default Layers toggle draws NOAA's
// maritime boundary (./data/border.geojson, scripts/fetch_border.py) as one
// thin dashed monochrome line. Tapping near it opens a calm "Crossing into
// Canadian waters" checklist from ./data/border.json (official CBSA, DFO,
// CBP and WDFW pages, each linked). Spot cards within ~3 nm of the line get
// one quiet line pointing to the checklist. Nothing else goes on the map.
// API: window.SalishBorder.open(ruleId?) · .distanceNm(lat, lon) · .near(lat, lon)
(function () {
  "use strict";
  var NEAR_NM = 3, NM = 1852;
  var LAYERS = ["bd-halo", "bd-line", "bd-hit"];
  var geo = null, rules = null, lines = [], loading = null, wanted = false;

  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }
  function safeURL(u) { return /^https:\/\//i.test(u || "") ? u : ""; }
  function getJSON(u) {
    if (window.fetchOnce) return window.fetchOnce(u);
    return fetch(u, { cache: "no-store" }).then(function (r) { if (!r.ok) throw new Error("HTTP " + r.status); return r.json(); });
  }
  function fmtDate(d) {
    var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(d || "");
    return m ? new Date(Date.UTC(+m[1], +m[2] - 1, +m[3], 12)).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" }) : esc(d);
  }

  var css = document.createElement("style");
  css.textContent = [
    ".bd-tools{display:flex;flex-direction:column;align-items:stretch;gap:2px}",
    ".bd-tools label{width:100%}",
    ".bd-rulesbtn{flex:none;min-height:40px;padding:0 12px;border-radius:999px;border:1px solid var(--line);background:transparent;color:var(--muted);font:600 14px/1 inherit;cursor:pointer}",
    ".bd-head{position:relative;padding:18px 64px 4px 16px}",
    ".bd-head .x{top:12px;right:12px}",
    ".bd-kick{margin:0;font-size:12px;font-weight:700;letter-spacing:.08em;text-transform:uppercase;color:var(--muted)}",
    ".bd-head h3{margin:4px 0 0;font-size:20px;font-weight:650;line-height:1.25}",
    ".bd-lede{margin:6px 0 0;color:var(--muted);font-size:14px;line-height:1.4}",
    ".bd-grp{margin:16px 0 6px;font-size:12px;font-weight:700;letter-spacing:.08em;text-transform:uppercase;color:var(--muted)}",
    ".bd-list{list-style:none;margin:0;padding:0;border-top:1px solid rgba(255,255,255,.07)}",
    ".bd-item{border-bottom:1px solid rgba(255,255,255,.07)}",
    ".bd-item summary{display:flex;align-items:center;gap:12px;min-height:48px;padding:6px 0;cursor:pointer;list-style:none;font-size:14px;font-weight:600}",
    ".bd-item summary::-webkit-details-marker{display:none}",
    ".bd-item summary::before{content:'';flex:none;width:16px;height:16px;border-radius:50%;border:1.5px solid var(--muted)}",
    ".bd-item[open] summary::before{border-color:var(--teal);background:radial-gradient(circle,var(--teal) 0 4px,transparent 5px)}",
    ".bd-item summary::after{content:'+';margin-left:auto;color:var(--muted);font-weight:400;font-size:16px}",
    ".bd-item[open] summary::after{content:'–'}",
    ".bd-item .bd-txt{margin:0 0 8px 28px;font-size:14px;line-height:1.45;color:var(--text)}",
    ".bd-item .bd-meta{margin:0 0 12px 28px;font-size:12px;color:var(--muted);line-height:1.5}",
    ".bd-item .bd-meta a{color:var(--teal)}",
    ".bd-item.flag{background:rgba(255,255,255,.03);border-radius:12px;border:1px dashed rgba(255,255,255,.14);padding:0 12px;margin:8px 0}",
    ".bd-item.hi summary{color:var(--teal)}",
    ".bd-near{display:flex;align-items:center;gap:10px;width:100%;min-height:44px;margin:12px 0 0;padding:8px 12px;border-radius:12px;border:1px solid rgba(255,255,255,.1);background:rgba(255,255,255,.04);color:var(--text);font:500 14px/1.3 inherit;text-align:left;cursor:pointer}",
    ".bd-near svg{flex:none;width:22px;height:10px}",
    ".bd-near span{flex:1}.bd-near b{color:var(--teal);font-weight:600}"
  ].join("\n");
  document.head.appendChild(css);

  // ---- geometry: distance from a point to the line (local metres) ----
  function segDist(lat, lon, a, b) {
    var k = Math.cos(lat * Math.PI / 180) * 111320, m = 110540;
    var ax = (a[0] - lon) * k, ay = (a[1] - lat) * m, bx = (b[0] - lon) * k, by = (b[1] - lat) * m;
    var dx = bx - ax, dy = by - ay, L = dx * dx + dy * dy;
    var t = L ? Math.max(0, Math.min(1, -(ax * dx + ay * dy) / L)) : 0;
    var x = ax + t * dx, y = ay + t * dy;
    return Math.sqrt(x * x + y * y);
  }
  function distanceNm(lat, lon) {
    if (!lines.length || lat == null || lon == null) return null;
    var best = Infinity;
    lines.forEach(function (c) { for (var i = 1; i < c.length; i++) best = Math.min(best, segDist(lat, lon, c[i - 1], c[i])); });
    return best / NM;
  }
  function near(lat, lon) { var d = distanceNm(lat, lon); return d != null && d <= NEAR_NM; }

  function load() {
    if (loading) return loading;
    loading = Promise.all([
      getJSON("./data/border.geojson").then(function (g) {
        geo = g;
        lines = (g.features || []).filter(function (f) { return f.geometry && f.geometry.type === "LineString"; }).map(function (f) { return f.geometry.coordinates; });
      }).catch(function () { geo = null; }),
      getJSON("./data/border.json").then(function (r) { rules = Array.isArray(r) ? r : (r && r.rules) || []; }).catch(function () { rules = null; })
    ]).then(function () { if (!rules || !rules.length) loading = null; });
    return loading;
  }

  // ---- map layer ----
  function addLayer(map) {
    if (!geo || map.getSource("border")) return;
    map.addSource("border", { type: "geojson", data: geo, attribution: "Border: NOAA Office of Coast Survey" });
    // Monochrome: a faint light halo under a thin dark dash reads on the light NOAA chart and on satellite.
    map.addLayer({ id: "bd-halo", type: "line", source: "border", layout: { visibility: "none" },
      paint: { "line-color": "#FFFFFF", "line-opacity": 0.55, "line-width": ["interpolate", ["linear"], ["zoom"], 7, 2.5, 12, 4] } });
    map.addLayer({ id: "bd-line", type: "line", source: "border", layout: { visibility: "none", "line-cap": "butt" },
      paint: { "line-color": "#0F141A", "line-opacity": 0.85, "line-width": ["interpolate", ["linear"], ["zoom"], 7, 1, 12, 1.6], "line-dasharray": [4, 3] } });
    map.addLayer({ id: "bd-hit", type: "line", source: "border", layout: { visibility: "none" }, paint: { "line-color": "#000", "line-opacity": 0, "line-width": 24 } });
    var tl = window.SalishTapLayers = window.SalishTapLayers || [];
    if (tl.indexOf("bd-hit") < 0) tl.push("bd-hit");
    map.on("click", "bd-hit", function () { open(); });
    map.on("mouseenter", "bd-hit", function () { map.getCanvas().style.cursor = "pointer"; });
    map.on("mouseleave", "bd-hit", function () { map.getCanvas().style.cursor = ""; });
    setVisible(wanted);
  }
  function setVisible(on) {
    wanted = !!on;
    var map = window.SalishMap;
    if (!map) return;
    if (wanted && !map.getSource("border")) {
      load().then(function () { if (wanted && window.SalishMap) addLayer(window.SalishMap); });
      return;
    }
    LAYERS.forEach(function (l) { if (map.getLayer(l)) map.setLayoutProperty(l, "visibility", wanted ? "visible" : "none"); });
  }

  // ---- Layers panel: one toggle (off) + a quiet rules button ----
  function addPanel() {
    var panel = document.getElementById("layers");
    if (!panel || document.getElementById("bdLayer")) return;
    var row = document.createElement("div");
    row.className = "bd-tools";
    row.innerHTML = '<label class="ly-row"><i class="ly-key ly-border" aria-hidden="true"></i><span class="ly-tx"><b>US–CA border</b><small>NOAA boundary</small></span><input type="checkbox" id="bdLayer" class="ly-sw"></label>' +
      '<button type="button" class="bd-rulesbtn ly-pillbtn" id="bdRulesBtn" aria-label="US to Canada crossing rules checklist">Crossing rules <span aria-hidden="true">▸</span></button>';
    var target = panel.querySelector('[data-group="rules"] .ly-list') || panel.querySelector('[data-group="map"] .ly-list');
    if (target) target.appendChild(row);
    else panel.appendChild(row);
    document.getElementById("bdLayer").addEventListener("change", function (e) { setVisible(e.target.checked); });
    document.getElementById("bdRulesBtn").addEventListener("click", function () {
      var lb = document.getElementById("layersBtn");
      panel.hidden = true; if (lb) lb.setAttribute("aria-expanded", "false");
      open();
    });
  }

  // ---- the sheet ----
  function ruleHTML(r, hi) {
    var url = safeURL(r.official_url), buy = safeURL(r.buy_url), extra = (r.extra_urls || []).map(safeURL).filter(Boolean);
    var host = function (u) { return u.replace(/^https:\/\/(www\.)?/i, "").split("/")[0]; };
    var links = (url ? 'Official page: <a href="' + esc(url) + '" target="_blank" rel="noopener noreferrer">' + esc(host(url)) + " ↗</a>" : "") +
      (buy ? ' · <a href="' + esc(buy) + '" target="_blank" rel="noopener noreferrer">Buy licence online (DFO) ↗</a>' : "") +
      extra.map(function (u) { return ' · <a href="' + esc(u) + '" target="_blank" rel="noopener noreferrer">' + esc(host(u)) + " ↗</a>"; }).join("");
    return '<li><details class="bd-item' + (r.checks_belief ? " flag" : "") + (hi ? " hi" : "") + '"' + (hi ? " open" : "") + ' data-id="' + esc(r.id || "") + '">' +
      "<summary>" + esc(r.topic) + "</summary>" +
      '<p class="bd-txt">' + esc(r.plain_english) + "</p>" +
      '<p class="bd-meta">' + esc(r.agency) + (r.as_of ? " · read " + fmtDate(r.as_of) : "") + (r.page_modified ? " · page updated " + fmtDate(r.page_modified) : "") +
      (links ? "<br>" + links : "") + "</p></details></li>";
  }
  function sheetHTML(hiId) {
    var body;
    if (!rules || !rules.length) {
      body = window.SalishState
        ? window.SalishState.box({
            kind: "error",
            title: "Crossing checklist unavailable right now",
            detail: "Check CBSA (entering Canada), DFO (B.C. licence), and CBP (returning to the U.S.) before crossing.",
            retryLabel: "Retry",
            link: { href: "https://www.cbsa-asfc.gc.ca/travel-voyage/pb-pp-eng.html", label: "CBSA marine reporting ↗" }
          })
        : '<p class="bd-lede">Crossing checklist unavailable right now. Check CBSA, DFO, and CBP before you cross.</p>';
    } else {
      var groups = [], by = {};
      rules.forEach(function (r) { var g = r.group || "More"; if (!by[g]) { by[g] = []; groups.push(g); } by[g].push(r); });
      body = groups.map(function (g) {
        return '<p class="bd-grp">' + esc(g) + '</p><ul class="bd-list">' + by[g].map(function (r) { return ruleHTML(r, hiId && r.id === hiId); }).join("") + "</ul>";
      }).join("");
    }
    var src = geo ? esc(geo.source || "NOAA Office of Coast Survey") + (geo.as_of ? ", read " + fmtDate(geo.as_of) : "") : "NOAA Office of Coast Survey";
    return '<div class="bd-head"><button class="x" aria-label="Close">×</button><p class="bd-kick">US–Canada border</p>' +
      "<h3>Crossing into Canadian waters</h3>" +
      '<p class="bd-lede">A short checklist with the official pages. Plain-English pointers, not legal advice — rules change, so open each page before you cross.</p></div>' +
      '<div class="body" style="padding-top:0">' + body +
      '<p class="src">Line: ' + src + '. Planning only — not for navigation. <a href="' + esc(safeURL(geo && geo.source_url) || "https://nauticalcharts.noaa.gov/data/us-maritime-limits-and-boundaries.html") + '" target="_blank" rel="noopener noreferrer">Source ↗</a></p></div>';
  }
  function open(ruleId) {
    load().then(function () {
      if (!window.SalishOpenCard) return;
      window.SalishOpenCard(sheetHTML(ruleId));
      var card = document.getElementById("card");
      if (card) {
        card.scrollTop = 0;
        var rb = card.querySelector("[data-st-retry]");
        if (rb) rb.addEventListener("click", function () { open(ruleId); });
        var hi = ruleId && card.querySelector('.bd-item[data-id="' + ruleId.replace(/[^\w-]/g, "") + '"]');
        if (hi) setTimeout(function () { hi.scrollIntoView({ block: "center", behavior: "smooth" }); }, 320);
      }
    });
  }

  // ---- one quiet line inside nearby spot cards ----
  var LINE_SVG = '<svg viewBox="0 0 22 10" aria-hidden="true"><path d="M1 5h20" stroke="#E8EDF2" stroke-width="1.5" stroke-dasharray="4 3" opacity=".8"/></svg>';
  function onCard(e) {
    var d = e.detail || {}, el = d.el;
    if (!el) return;
    load().then(function () {
      if (el.querySelector(".bd-near")) return;
      var j = String(d.jurisdiction || "").toLowerCase(), ref = d.border_rules_ref || null;
      var flagged = j === "ca" || j === "border" || !!ref;
      var dist = distanceNm(d.lat, d.lon);
      if (!flagged && !(dist != null && dist <= NEAR_NM)) return;
      var body = el.querySelector(".body");
      if (!body) return;
      var b = document.createElement("button");
      b.type = "button"; b.className = "bd-near";
      b.innerHTML = LINE_SVG + "<span>" + (j === "ca" ? "In Canadian waters" : "Near the US–Canada line") + " — <b>see crossing rules</b></span>";
      b.addEventListener("click", function () { open(typeof ref === "string" ? ref : null); });
      var src = body.querySelector(":scope > .src");
      if (src) body.insertBefore(b, src); else body.appendChild(b);
    });
  }
  window.addEventListener("salish:card", onCard);

  window.SalishBorder = { open: open, distanceNm: distanceNm, near: near, ready: function () { return load(); } };

  addPanel();
  // Lazy: never fetch border.geojson / border.json or call map.addSource("border") until toggled ON or a card opens.
  function start() { if (wanted) setVisible(true); }
  if (window.SalishReady) start(); else window.addEventListener("salish:ready", start);
})();
