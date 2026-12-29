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
  var geo = null, rules = null, lines = [], wanted = false;
  var activeRuleId = null, openGen = 0, pendingOpenGen = 0, onlinePending = false;
  var sheetOpen = false, sheetDismissed = false, sheetSawOpenClass = false, sheetSawBodyCardOpen = false;
  var inOwnOpenCard = false, cardGen = 0, cardDismissed = false, activeCard = null;
  var geoRes = { url: "./data/border.geojson", loaded: false, failed: false, attempted: false, gen: 0, inFlight: null };
  var rulesRes = { url: "./data/border.json", loaded: false, failed: false, attempted: false, gen: 0, inFlight: null };

  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }
  function safeURL(u) { return /^https:\/\//i.test(u || "") ? u : ""; }
  function canFetch() {
    return typeof fetch === "function" || (typeof window !== "undefined" && typeof window.fetchOnce === "function");
  }
  function getJSON(u, forceLive) {
    if (window.fetchOnce) return forceLive ? window.fetchOnce(u, { cache: "no-store" }) : window.fetchOnce(u);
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

  function storeGeo(g) {
    if (!g || typeof g !== "object" || Array.isArray(g)) return false;
    if (g.status === "unavailable" || g.status === "error" || g.error) return false;
    if (!Array.isArray(g.features)) return false;
    var parsed = g.features.filter(function (f) {
      return f && f.geometry && f.geometry.type === "LineString" &&
        Array.isArray(f.geometry.coordinates) && f.geometry.coordinates.length >= 2;
    }).map(function (f) { return f.geometry.coordinates; });
    if (!parsed.length) return false;
    geo = g;
    lines = parsed;
    return true;
  }

  function storeRules(r) {
    if (!r || typeof r !== "object") return false;
    if (!Array.isArray(r) && (r.status === "unavailable" || r.status === "error" || r.error)) return false;
    var arr = Array.isArray(r) ? r : (Array.isArray(r.rules) ? r.rules : null);
    if (!arr || !arr.length) return false;
    rules = arr;
    return true;
  }

  function syncStatus() {
    if (typeof document === "undefined") return;
    var el = document.getElementById("bdStatus");
    if (!el) return;
    el.textContent = (wanted && !geoRes.loaded && geoRes.failed) ? "Boundary unavailable right now" : "NOAA boundary";
  }

  function loadResource(res, parseAndStore, forceLive) {
    if (res.loaded) return Promise.resolve(true);
    if (res.inFlight) return res.inFlight;
    if (!canFetch()) return Promise.resolve(false);
    res.attempted = true;
    var reqGen = ++res.gen;
    var bypass = !!(forceLive || res.failed);
    var req;
    try {
      req = getJSON(res.url, bypass);
    } catch (e) {
      req = Promise.reject(e);
    }
    var p = Promise.resolve(req).then(function (data) {
      if (reqGen !== res.gen || res.loaded) return res.loaded;
      var ok = parseAndStore(data);
      if (ok) {
        res.loaded = true;
        res.failed = false;
      } else {
        res.failed = true;
      }
      if (res.inFlight === p) res.inFlight = null;
      return res.loaded;
    }, function () {
      if (reqGen !== res.gen) return res.loaded;
      res.failed = true;
      if (res.inFlight === p) res.inFlight = null;
      return false;
    });
    res.inFlight = p;
    return p;
  }

  function loadGeo(forceLive) {
    return loadResource(geoRes, storeGeo, forceLive).then(function (ok) {
      if (ok && wanted && window.SalishMap) addLayer(window.SalishMap);
      syncStatus();
      return ok;
    });
  }

  function loadRules(forceLive) {
    return loadResource(rulesRes, storeRules, forceLive);
  }

  function load(forceLive) {
    return Promise.all([loadGeo(forceLive), loadRules(forceLive)]).then(function () {
      return geoRes.loaded && rulesRes.loaded;
    });
  }

  function invalidatePending() {
    var invalidatedRules = false;
    [geoRes, rulesRes].forEach(function (res) {
      if (!res.loaded && res.inFlight) {
        res.gen++;
        res.inFlight = null;
        if (res === rulesRes) invalidatedRules = true;
      }
    });
    if (invalidatedRules) pendingOpenGen = 0;
  }

  function onOnline() {
    if (onlinePending) return;
    onlinePending = true;
    Promise.resolve().then(function () { onlinePending = false; });
    if (typeof navigator !== "undefined" && navigator && navigator.onLine === false) return;
    invalidatePending();
    var needGeo = !geoRes.loaded && (wanted || geoRes.attempted);
    var needRules = !rulesRes.loaded && rulesRes.attempted;
    if (!needGeo && !needRules) return;
    if (needGeo) {
      loadGeo(true).then(function (ok) {
        if (ok && activeCard) attachNearWarning(activeCard);
      });
    }
    if (needRules) {
      loadRules(true).then(function (ok) {
        if (ok && !pendingOpenGen) refreshOpenSheetIfUnavailable();
      });
    }
  }

  // ---- map layer ----
  function addLayer(map) {
    if (!geo || !lines.length || map.getSource("border")) return;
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
    syncStatus();
    var map = window.SalishMap;
    if (!map) return;
    if (wanted && !map.getSource("border")) {
      load().then(function () {
        if (wanted && window.SalishMap) addLayer(window.SalishMap);
        syncStatus();
      });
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
    row.innerHTML = '<label class="ly-row"><i class="ly-key ly-border" aria-hidden="true"></i><span class="ly-tx"><b>US–CA border</b><small id="bdStatus">NOAA boundary</small></span><input type="checkbox" id="bdLayer" class="ly-sw"></label>' +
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
    return '<div class="bd-head" data-bd-sheet="1"><button class="x" aria-label="Close">×</button><p class="bd-kick">US–Canada border</p>' +
      "<h3>Crossing into Canadian waters</h3>" +
      '<p class="bd-lede">A short checklist with the official pages. Plain-English pointers, not legal advice — rules change, so open each page before you cross.</p></div>' +
      '<div class="body" style="padding-top:0">' + body +
      '<p class="src">Line: ' + src + '. Planning only — not for navigation. <a href="' + esc(safeURL(geo && geo.source_url) || "https://nauticalcharts.noaa.gov/data/us-maritime-limits-and-boundaries.html") + '" target="_blank" rel="noopener noreferrer">Source ↗</a></p></div>';
  }
  function markDismissed() {
    sheetOpen = false;
    sheetDismissed = true;
    activeRuleId = null;
    openGen++;
    pendingOpenGen = 0;
    cardDismissed = true;
    cardGen++;
    activeCard = null;
  }

  function hookCardLifecycle() {
    if (typeof window === "undefined") return;
    if (typeof window.SalishCloseCard === "function" && !window.SalishCloseCard.__bdCloseWrapped) {
      var origClose = window.SalishCloseCard;
      var wrappedClose = function () {
        markDismissed();
        return origClose.apply(this, arguments);
      };
      wrappedClose.__bdCloseWrapped = true;
      window.SalishCloseCard = wrappedClose;
    }
    if (typeof window.SalishOpenCard === "function" && !window.SalishOpenCard.__bdOpenWrapped) {
      var origOpen = window.SalishOpenCard;
      var wrappedOpen = function () {
        if (!inOwnOpenCard) {
          sheetOpen = false;
          sheetDismissed = true;
          activeRuleId = null;
          openGen++;
          pendingOpenGen = 0;
          cardGen++;
          activeCard = null;
        }
        return origOpen.apply(this, arguments);
      };
      wrappedOpen.__bdOpenWrapped = true;
      window.SalishOpenCard = wrappedOpen;
    }
  }

  function isBorderSheetOpen(card) {
    if (!sheetOpen || sheetDismissed || !card || card.hidden) return false;
    if (!card.querySelector || !card.querySelector("[data-bd-sheet]")) return false;
    if (sheetSawBodyCardOpen && typeof document !== "undefined" && document.body && document.body.classList &&
        typeof document.body.classList.contains === "function" && !document.body.classList.contains("card-open")) {
      return false;
    }
    if (sheetSawOpenClass && card.classList && typeof card.classList.contains === "function" &&
        !card.classList.contains("open")) {
      return false;
    }
    return true;
  }

  function renderSheet(ruleId) {
    if (!window.SalishOpenCard) return;
    hookCardLifecycle();
    inOwnOpenCard = true;
    try {
      window.SalishOpenCard(sheetHTML(ruleId));
    } finally {
      inOwnOpenCard = false;
    }
    sheetOpen = true;
    sheetDismissed = false;
    cardDismissed = true;
    cardGen++;
    activeCard = null;
    var card = typeof document !== "undefined" && document.getElementById("card");
    sheetSawBodyCardOpen = !!(typeof document !== "undefined" && document.body && document.body.classList &&
      typeof document.body.classList.contains === "function" && document.body.classList.contains("card-open"));
    sheetSawOpenClass = !!(card && card.classList && typeof card.classList.contains === "function" && card.classList.contains("open"));
    if (card) {
      if (!sheetSawOpenClass && typeof requestAnimationFrame === "function" && card.classList && typeof card.classList.contains === "function") {
        var myOpenGen = openGen;
        requestAnimationFrame(function () {
          requestAnimationFrame(function () {
            if (sheetOpen && !sheetDismissed && myOpenGen === openGen && card.classList.contains("open")) {
              sheetSawOpenClass = true;
            }
          });
        });
      }
      card.scrollTop = 0;
      var cb = card.querySelector && card.querySelector(".x");
      if (cb && typeof cb.addEventListener === "function" && !cb.__bdSheetCloseBound) {
        cb.__bdSheetCloseBound = true;
        cb.addEventListener("click", markDismissed);
      }
      var rb = card.querySelector("[data-st-retry]");
      if (rb) rb.addEventListener("click", function () { open(ruleId); });
      var hi = ruleId && card.querySelector('.bd-item[data-id="' + ruleId.replace(/[^\w-]/g, "") + '"]');
      if (hi) setTimeout(function () { hi.scrollIntoView({ block: "center", behavior: "smooth" }); }, 320);
    }
  }

  function refreshOpenSheetIfUnavailable() {
    if (typeof document === "undefined" || !window.SalishOpenCard || !rulesRes.loaded) return;
    var card = document.getElementById("card");
    if (!isBorderSheetOpen(card)) return;
    if (card.querySelector("[data-st-retry]")) {
      openGen++;
      pendingOpenGen = 0;
      renderSheet(activeRuleId);
    }
  }

  function open(ruleId) {
    hookCardLifecycle();
    var myGen = ++openGen;
    pendingOpenGen = myGen;
    activeRuleId = ruleId || null;
    sheetDismissed = false;
    load().then(function () {
      if (pendingOpenGen === myGen) pendingOpenGen = 0;
      if (myGen !== openGen || sheetDismissed) return;
      renderSheet(ruleId);
    });
  }

  // ---- one quiet line inside nearby spot cards ----
  var LINE_SVG = '<svg viewBox="0 0 22 10" aria-hidden="true"><path d="M1 5h20" stroke="#E8EDF2" stroke-width="1.5" stroke-dasharray="4 3" opacity=".8"/></svg>';
  function isHiddenNode(node) {
    var cur = node;
    var stop = typeof document !== "undefined" ? document.body : null;
    while (cur) {
      if (cur.hidden === true) return true;
      if (cur.getAttribute) {
        var hv = cur.getAttribute("hidden");
        if (hv !== null && hv !== undefined && hv !== false) return true;
        if (cur.getAttribute("aria-hidden") === "true") return true;
      }
      if (cur.style && (cur.style.display === "none" || cur.style.visibility === "hidden")) return true;
      if (cur === stop) break;
      cur = cur.parentNode || null;
    }
    return false;
  }

  function findCardBody(el) {
    if (!el) return null;
    if (el.querySelectorAll) {
      var list = el.querySelectorAll(".body, .rb-body");
      if (list && list.length) {
        for (var i = 0; i < list.length; i++) {
          if (!isHiddenNode(list[i])) return list[i];
        }
        return null;
      }
    }
    if (el.querySelector) {
      var single = el.querySelector(".body") || el.querySelector(".rb-body");
      if (single && !isHiddenNode(single)) return single;
    }
    return null;
  }

  function isCardRecCurrent(rec) {
    if (!rec || rec !== activeCard || rec.gen !== cardGen || cardDismissed) return false;
    var el = rec.el;
    if (!el || el.isConnected === false || el.hidden === true || isHiddenNode(el)) return false;
    if (rec.sawBodyOpen && typeof document !== "undefined" && document.body && document.body.classList &&
        typeof document.body.classList.contains === "function" && !document.body.classList.contains("card-open")) {
      return false;
    }
    if (rec.sawElOpen && el.classList && typeof el.classList.contains === "function" && !el.classList.contains("open")) {
      return false;
    }
    if (el.querySelector && el.querySelector("[data-bd-sheet]")) return false;
    var curBody = findCardBody(el);
    if (!curBody || (rec.body && curBody !== rec.body) || isHiddenNode(curBody)) return false;
    if (rec.root) {
      if (rec.root.isConnected === false) return false;
      if (el.querySelector && el.querySelector("[data-recon-brief]") !== rec.root) return false;
      if (rec.rootPlaceId != null && rec.root.getAttribute && rec.root.getAttribute("data-rb-place-id") !== rec.rootPlaceId) return false;
    } else if (el.getAttribute) {
      if (rec.token != null && el.getAttribute("data-rb-token") !== rec.token) return false;
      if (rec.placeId != null && el.getAttribute("data-rb-place-id") !== rec.placeId) return false;
    }
    return true;
  }

  function attachNearWarning(rec) {
    if (!isCardRecCurrent(rec)) return;
    var el = rec.el, d = rec.detail || {};
    var body = findCardBody(el);
    if (!body || (rec.body && body !== rec.body) || isHiddenNode(body)) return;
    if ((el.querySelector && el.querySelector(".bd-near")) || (body.querySelector && body.querySelector(".bd-near"))) return;
    var j = String(d.jurisdiction || "").toLowerCase(), ref = d.border_rules_ref || null;
    var flagged = j === "ca" || j === "border" || !!ref;
    var dist = distanceNm(d.lat, d.lon);
    if (!flagged && !(dist != null && dist <= NEAR_NM)) return;
    var b = document.createElement("button");
    b.type = "button"; b.className = "bd-near";
    b.innerHTML = LINE_SVG + "<span>" + (j === "ca" ? "In Canadian waters" : "Near the US–Canada line") + " — <b>see crossing rules</b></span>";
    b.addEventListener("click", function () { open(typeof ref === "string" ? ref : null); });
    var anchor = body.querySelector && (
      body.querySelector(":scope > .src") ||
      body.querySelector(':scope > [data-slot="sources"]') ||
      body.querySelector(":scope > .rb-safe")
    );
    if (anchor && (!anchor.parentNode || anchor.parentNode === body)) body.insertBefore(b, anchor);
    else body.appendChild(b);
  }

  function onCard(e) {
    var d = e.detail || {}, el = d.el;
    if (!el) return;
    hookCardLifecycle();
    sheetOpen = false;
    sheetDismissed = true;
    activeRuleId = null;
    openGen++;
    pendingOpenGen = 0;

    var myCardGen = ++cardGen;
    cardDismissed = false;
    var root = el.querySelector ? el.querySelector("[data-recon-brief]") : null;
    var rec = {
      gen: myCardGen,
      el: el,
      body: findCardBody(el),
      root: root,
      rootPlaceId: root && root.getAttribute ? root.getAttribute("data-rb-place-id") : null,
      token: !root && el.getAttribute ? el.getAttribute("data-rb-token") : null,
      placeId: !root && el.getAttribute ? el.getAttribute("data-rb-place-id") : null,
      detail: d,
      sawBodyOpen: !!(typeof document !== "undefined" && document.body && document.body.classList &&
        typeof document.body.classList.contains === "function" && document.body.classList.contains("card-open")),
      sawElOpen: !!(el.classList && typeof el.classList.contains === "function" && el.classList.contains("open"))
    };
    activeCard = rec;
    if (!rec.sawElOpen && typeof requestAnimationFrame === "function" && el.classList && typeof el.classList.contains === "function") {
      requestAnimationFrame(function () {
        requestAnimationFrame(function () {
          if (activeCard === rec && !cardDismissed && el.classList.contains("open")) rec.sawElOpen = true;
        });
      });
    }
    var closeBtn = el.querySelector ? el.querySelector(".x") : null;
    if (closeBtn && typeof closeBtn.addEventListener === "function" && !closeBtn.__bdCardCloseBound) {
      closeBtn.__bdCardCloseBound = true;
      closeBtn.addEventListener("click", markDismissed);
    }
    var p = load();
    var reqGeoGen = geoRes.gen;
    p.then(function () {
      if (reqGeoGen !== geoRes.gen) return;
      attachNearWarning(rec);
    });
  }
  if (typeof document !== "undefined" && typeof document.addEventListener === "function") {
    document.addEventListener("click", function (e) {
      var t = e && e.target;
      if (t && t.closest && t.closest("#card .x, .card-ctrls .x, .bd-head .x")) markDismissed();
    });
    document.addEventListener("keydown", function (e) {
      if (e && e.key === "Escape") markDismissed();
    });
  }
  if (typeof window !== "undefined" && typeof window.addEventListener === "function") {
    window.addEventListener("salish:card", onCard);
    window.addEventListener("salish:card-close", markDismissed);
    window.addEventListener("offline", invalidatePending);
    window.addEventListener("online", onOnline);
    window.addEventListener("salish:online", onOnline);
  }

  window.SalishBorder = { open: open, distanceNm: distanceNm, near: near, setVisible: setVisible, ready: function () { return load(); } };

  addPanel();
  hookCardLifecycle();
  // Lazy: never fetch border.geojson / border.json or call map.addSource("border") until toggled ON or a card opens.
  function start() { hookCardLifecycle(); if (wanted) setVisible(true); }
  if (window.SalishReady) start(); else if (typeof window.addEventListener === "function") window.addEventListener("salish:ready", start);
})();
