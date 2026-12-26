// SalishTides latest catch reports. Reads ./data/creel.json (built by
// scripts/fetch_creel.py from WDFW's "Puget Sound Creel Reports" dataset on
// data.wa.gov, last 60 days) and adds:
//  - a "Latest catch reports" button in the bottom sheet that opens a list,
//    newest first, one card per ramp/shore site, day and area fished: fish per
//    angler and per interview (boat or shore angler) worked out from the row,
//    and species chips. Filter by marine area, species and 7/14/60 days. The
//    species filter follows the app-wide 'salish:species' event.
//  - a "Recent catch at this ramp" strip in a place card, only when the card's
//    place is one fetch_creel.py tied to a WDFW creel site by a hand-checked
//    table (same name and position); anything else gets no strip.
//  - window.SalishReports.hot(days): catch per angler by area and species for
//    the last N days, for the Home "What's hot" view.
// WDFW samples a subset of anglers: these are samples, not total catch.
(function () {
  "use strict";
  var DATA = "./data/creel.json";
  var SP = {
    chinook: { label: "Chinook", color: "#8FB8DE" }, coho: { label: "Coho", color: "#C9D6E3" },
    pink: { label: "Pink", color: "#E9A6B8" }, chum: { label: "Chum", color: "#B7A6E0" },
    sockeye: { label: "Sockeye", color: "#E0715F" }, cutthroat: { label: "Cutthroat", color: "#E6C27A" },
    halibut: { label: "Halibut", color: "#D8C08A" }, lingcod: { label: "Lingcod", color: "#7FC79A" }
  };
  // WDFW's own Marine Area names, as the pages data/marine_areas.csv cites print them. A nickname here
  // ("Skagit Bay" for the whole of 8-1) was another name for a regulated area; check_mirrors.py keeps this copy.
  var AREA = { "5": "Sekiu and Pillar Point", "6": "East Juan de Fuca Strait", "7": "San Juan Islands", "8-1": "Deception Pass, Hope Island, and Skagit Bay",
    "8-2": "Ports Susan and Gardner", "9": "Admiralty Inlet", "10": "Seattle-Bremerton Area", "11": "Tacoma-Vashon Island", "12": "Hood Canal", "13": "South Puget Sound" };
  var data = null, list = null, range = 14, area = "all", species = "all", lastFocus = null;

  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }
  function safeURL(u) { return /^https:\/\//i.test(u || "") ? u : ""; }
  // "Days ago" counts from the viewed day (time.js, the app's one clock). A sample is a dated record: the viewed
  // day shows none dated after it, so known() is where every count in this file starts.
  function daysAgo(iso) { return window.SalishTime.daysAgo(iso); }
  function agoText(d) { return d === 0 ? "Today" : d === 1 ? "Yesterday" : d + " days ago"; }
  function niceDate(iso) {
    var p = iso.split("-");
    return new Date(Date.UTC(+p[0], +p[1] - 1, +p[2], 12)).toLocaleDateString("en-US", { timeZone: "UTC", weekday: "short", month: "short", day: "numeric" });
  }
  function rate(fish, n) { if (!n) return "–"; var r = fish / n; return r === 0 ? "0" : r < 0.1 ? r.toFixed(2) : r.toFixed(r < 10 ? 1 : 0); }
  // The two counts a row carries, named as WDFW's creel page names them ("Anglers", "# interviews (Boat or Shore)").
  // WDFW prints the dataset's "boats" column as interviews, boat or shore: Hoodsport Shore, 2026-11-01, 6 interviews and
  // 12 anglers. A rate's unit is its divisor's noun from this table, so a figure divided by interviews can't be
  // labelled with a boat's unit again.
  var NOUN = { anglers: "angler", interviews: "interview" };
  function count(n, field) { if (!NOUN[field]) throw new Error("no such count: " + field); return n + " " + NOUN[field] + (n === 1 ? "" : "s"); }
  function per(field) { if (!NOUN[field]) throw new Error("no such count: " + field); return "/" + NOUN[field]; }
  function siteName(code) { var s = data.sites[code]; return s ? s.name : code; }
  function shortName(n) { return n.replace(/\s*\(.*$/, "").replace(/\s+Rm$/, " Ramp") || n; }
  function areaKey(r) { return r.area || r.catch_area || "?"; }
  function areaLabel(a) {
    if (!a || a === "?") return "Area not reported";
    if (AREA[a]) return "Marine Area " + a + " · " + AREA[a];
    if (/^(\d{1,2}|8-\d)$/.test(a)) return "Marine Area " + a;
    return "Catch area " + a;
  }
  function fishIn(r, sp) {
    if (sp && sp !== "all") return r.catch[sp] || 0;
    var t = 0; for (var k in r.catch) t += r.catch[k]; return t;
  }
  function chips(c) {
    var ks = Object.keys(c).filter(function (k) { return c[k] > 0; });
    if (!ks.length) return '<span class="cr-none">No fish counted</span>';
    return ks.map(function (k) {
      var s = SP[k] || { label: k, color: "#AEB9C5" };
      return '<span class="cr-chip" style="--c:' + s.color + '"><b>' + c[k] + "</b> " + esc(s.label) + "</span>";
    }).join("");
  }
  function known() { return window.SalishTime.onOrBefore(data.rows); }
  function inRange(days) { return known().filter(function (r) { return daysAgo(r.date) <= days; }); }
  // The latest sample the viewed day knows about (the file's rows are not in date order).
  function latest() { return known().reduce(function (m, r) { return r.date > m ? r.date : m; }, ""); }

  // ---- hot(): catch per angler by area and species ----
  function hot(days) {
    if (!data) return null;
    days = +days > 0 ? +days : 7;
    var byArea = {};
    inRange(days).forEach(function (r) {
      var a = areaKey(r), g = byArea[a] || (byArea[a] = { area: a, label: areaLabel(a), samples: 0, anglers: 0, interviews: 0, fish: {}, last_date: r.date });
      g.samples++; g.anglers += r.anglers; g.interviews += r.interviews || 0;
      if (r.date > g.last_date) g.last_date = r.date;
      for (var k in r.catch) g.fish[k] = (g.fish[k] || 0) + r.catch[k];
    });
    var areas = Object.keys(byArea).map(function (a) {
      var g = byArea[a]; g.per_angler = {};
      data.species.forEach(function (s) { g.per_angler[s] = g.anglers ? +((g.fish[s] || 0) / g.anglers).toFixed(3) : 0; });
      return g;
    }).sort(function (x, y) { return y.anglers - x.anglers; });
    var top = [];
    areas.forEach(function (g) {
      data.species.forEach(function (s) {
        if (g.fish[s]) top.push({ area: g.area, label: g.label, species: s, fish: g.fish[s], anglers: g.anglers, per_angler: g.per_angler[s], last_date: g.last_date });
      });
    });
    top.sort(function (x, y) { return y.per_angler - x.per_angler || y.fish - x.fish; });
    return { days: days, today: window.SalishTime.today(), generated_utc: data.generated_utc, latest_date: latest() || null,
      source_url: data.source_url, note: data.note, areas: areas, top: top };
  }

  // ---- list ----
  function areasPresent() {
    var seen = {};
    data.rows.forEach(function (r) { seen[areaKey(r)] = 1; });
    return Object.keys(seen).sort(function (a, b) { return parseFloat(a) - parseFloat(b) || (a < b ? -1 : 1); });
  }
  function paintList() {
    var rows = inRange(range).filter(function (r) { return area === "all" || areaKey(r) === area; });
    var anglers = 0, fish = 0;
    rows.forEach(function (r) { anglers += r.anglers; fish += fishIn(r, species); });
    var shown = species === "all" ? rows : rows.filter(function (r) { return fishIn(r, species) > 0; });
    var spl = species === "all" ? "fish" : (SP[species] ? SP[species].label : species);
    list.querySelector(".cr-sum").innerHTML = rows.length ?
      "<b>" + fish + "</b> " + esc(spl) + " from <b>" + anglers + "</b> anglers sampled · <b>" + rate(fish, anglers) + "</b> per angler" : "";
    var html = "", day = "", last = latest();
    shown.forEach(function (r) {
      if (r.date !== day) {
        day = r.date;
        html += '<li class="cr-day"><b>' + esc(niceDate(r.date)) + "</b><span>" + esc(agoText(daysAgo(r.date))) + "</span></li>";
      }
      var n = siteName(r.site), sn = shortName(n), f = fishIn(r, species), all = fishIn(r, "all");
      var ak = areaKey(r), al = areaLabel(ak), T = window.SalishTap;
      var areaHtml = (T && T.placeTagHTML && /^(\d{1,2}|8-\d)$/.test(ak))
        ? T.placeTagHTML("Marine Area " + ak, { context: "reports" })
        : '<span class="cr-area">' + esc(al) + "</span>";
      var pt = data.sites[r.site] && data.sites[r.site].places && data.sites[r.site].places[0];
      var nameHtml = (pt && isFinite(+pt.lat) && isFinite(+pt.lon))
        ? '<button type="button" class="tap-link cr-site-go" data-lat="' + (+pt.lat).toFixed(6) + '" data-lon="' + (+pt.lon).toFixed(6) + '" data-label="' + esc(sn) + '" aria-label="Show ' + esc(sn) + ' on the map">' + esc(sn) + "</button>"
        : "<b>" + esc(sn) + "</b>";
      html += '<li class="cr-rep"><div class="cr-top"><div class="cr-name">' + nameHtml +
        (sn !== n ? '<small title="' + esc(n) + '">' + esc(n.slice(sn.length).replace(/^\s*\(|\)\s*$/g, "")) + "</small>" : "") + "</div>" +
        '<div class="cr-rate"><b>' + rate(f, r.anglers) + "</b><small>" + esc(species === "all" ? "fish" : spl) + per("anglers") + "</small></div></div>" +
        '<div class="cr-meta">' + areaHtml +
        "<span>" + count(r.anglers, "anglers") + (r.interviews ? " · " + count(r.interviews, "interviews") + " · " + rate(all, r.interviews) + per("interviews") : "") + "</span></div>" +
        '<div class="cr-chips">' + chips(r.catch) + "</div></li>";
    });
    list.querySelector(".cr-rows").innerHTML = html || '<li class="cr-empty">' + (rows.length && species !== "all" ?
      "No " + esc(spl) + " in " + rows.length + " samples" : "No WDFW samples") + " in the last " + range + " days" +
      (area !== "all" ? " in " + esc(areaLabel(area)) : "") + "." + (last ? " Latest sample: " + esc(niceDate(last)) + "." : "") + "</li>";
    list.querySelectorAll(".cr-seg button").forEach(function (b) { b.setAttribute("aria-pressed", String(+b.dataset.r === range)); });
    list.querySelectorAll(".cr-sp button").forEach(function (b) { b.setAttribute("aria-pressed", String(b.dataset.s === species)); });
    var sel = list.querySelector("select"); if (sel.value !== area) sel.value = area;
  }
  function buildList() {
    list = document.createElement("section");
    list.className = "cr-list"; list.hidden = true;
    list.setAttribute("role", "dialog"); list.setAttribute("aria-modal", "true"); list.setAttribute("aria-label", "Latest catch reports");
    var spBtns = ["all"].concat(data.species).map(function (s) {
      var t = SP[s]; return '<button type="button" data-s="' + s + '"' + (t ? ' style="--c:' + t.color + '"' : "") + ">" + (t ? esc(t.label) : "All") + "</button>";
    }).join("");
    list.innerHTML = '<div class="cr-lh"><h2>Latest catch reports</h2><button type="button" class="x cr-x" aria-label="Close">×</button></div>' +
      '<p class="cr-lead">WDFW creel checks at Puget Sound ramps and shore sites.</p>' +
      '<div class="cr-ctl"><div class="cr-seg" role="group" aria-label="Time range"><button type="button" data-r="7">7 days</button><button type="button" data-r="14">14 days</button><button type="button" data-r="' + data.days + '">' + data.days + ' days</button></div>' +
      '<label class="cr-sel"><span>Area</span><select aria-label="Marine area"><option value="all">All areas</option>' +
      areasPresent().map(function (a) { return '<option value="' + esc(a) + '">' + esc(areaLabel(a)) + "</option>"; }).join("") + "</select></label></div>" +
      '<div class="cr-sp" role="group" aria-label="Species">' + spBtns + "</div>" +
      '<p class="cr-sum"></p><ol class="cr-rows"></ol>' +
      '<p class="cr-fine">' + esc(data.note) + ". Fish per angler = fish counted ÷ anglers interviewed in that sample. Fish per interview = fish counted ÷ interviews (WDFW's \"# interviews (Boat or Shore)\"). WDFW calls this raw data that may change. " +
      '<a href="' + esc(safeURL(data.source_url)) + '" target="_blank" rel="noopener noreferrer">WDFW creel reports ↗</a> · ' +
      '<a href="' + esc(safeURL(data.dataset_url)) + '" target="_blank" rel="noopener noreferrer">Dataset ↗</a></p>';
    document.body.appendChild(list);
    list.querySelector(".cr-x").addEventListener("click", closeList);
    list.querySelector("select").addEventListener("change", function (e) { area = e.target.value; paintList(); });
    list.querySelector(".cr-seg").addEventListener("click", function (e) { var b = e.target.closest("button"); if (b) { range = +b.dataset.r; paintList(); } });
    list.querySelector(".cr-sp").addEventListener("click", function (e) { var b = e.target.closest("button"); if (b) { species = b.dataset.s; paintList(); } });
    list.querySelector(".cr-rows").addEventListener("click", function (e) {
      var b = e.target.closest(".cr-site-go");
      if (!b || !window.SalishTap || !window.SalishTap.goPlace) return;
      var lat = +b.dataset.lat, lon = +b.dataset.lon, label = b.dataset.label || "";
      window.SalishTap.goPlace({ kind: "point", label: label, lat: lat, lon: lon }, {
        backLabel: "catch reports",
        backFn: function () { openList(); },
        onNavigate: function (phone) { if (phone) closeList(); }
      });
    });
    document.addEventListener("keydown", function (e) { if (e.key === "Escape" && list && !list.hidden) closeList(); });
  }
  function openList(opts) {
    if (!data) return;
    if (!list) buildList();
    opts = opts || {};
    if (opts.area) area = String(opts.area);
    if (opts.species && (opts.species === "all" || SP[opts.species])) species = opts.species;
    if (+opts.days > 0) range = +opts.days;
    var p = document.getElementById("layers"), lb = document.getElementById("layersBtn");
    if (p && !p.hidden) { p.hidden = true; if (lb) lb.setAttribute("aria-expanded", "false"); }
    if (window.SalishCloseCard) { var c = document.getElementById("card"); if (c && !c.hidden) window.SalishCloseCard(); }
    if (window.SalishStocking && window.SalishStocking.close) window.SalishStocking.close();
    lastFocus = document.activeElement;
    paintList();
    list.hidden = false;
    requestAnimationFrame(function () { requestAnimationFrame(function () { list.classList.add("open"); }); });
    list.querySelector(".cr-x").focus({ preventScroll: true });
  }
  function closeList() {
    if (!list || list.hidden) return;
    list.classList.remove("open");
    setTimeout(function () { if (!list.classList.contains("open")) list.hidden = true; }, 260);
    if (lastFocus && lastFocus.focus && document.body.contains(lastFocus)) lastFocus.focus({ preventScroll: true });
  }

  // ---- sheet button ----
  function addButton() {
    var sheet = document.getElementById("sheet");
    if (!sheet || document.getElementById("crBtn")) return;
    var b = document.createElement("button");
    b.type = "button"; b.id = "crBtn"; b.className = "cr-btn";
    b.innerHTML = '<span class="cr-bi" aria-hidden="true"></span><span class="cr-bt"><b>Latest catch reports</b><small>WDFW creel samples</small></span><span class="cr-chev" aria-hidden="true">▸</span>';
    var rows = sheet.querySelector(".rows");
    if (rows && rows.nextSibling) sheet.insertBefore(b, rows.nextSibling); else sheet.appendChild(b);
    b.addEventListener("click", function () {
      if (window.SalishFetch) window.SalishFetch.needDetails();
      if (data) { openList(); return; }
      if (loadFailed) { loadCreel().then(function (ok) { if (ok) openList(); }); return; }
      loaded.then(function (ok) { if (ok) openList(); });
    });
  }
  function setButton(text, ok) {
    var b = document.getElementById("crBtn");
    if (!b) return;
    b.disabled = !ok;
    b.querySelector("small").textContent = text;
  }

  // ---- "Recent catch at this ramp" in place cards ----
  function near(a, b) { // metres, small-distance approximation
    var dy = (a.lat - b.lat) * 111320, dx = (a.lon - b.lon) * 111320 * Math.cos(a.lat * Math.PI / 180);
    return Math.sqrt(dx * dx + dy * dy);
  }
  function siteForCard(el, lat, lon) {
    var h = el.querySelector(".hero h3"), title = h ? h.textContent.trim() : "";
    if (!title) return null;
    for (var code in data.sites) {
      var ps = data.sites[code].places || [];
      for (var i = 0; i < ps.length; i++) if (ps[i].name === title && near(ps[i], { lat: lat, lon: lon }) < 80) return code;
    }
    return null;
  }
  function strip(code) {
    var rows = known().filter(function (r) { return r.site === code; });
    if (!rows.length) return null;
    var anglers = 0, fish = 0;
    rows.forEach(function (r) { anglers += r.anglers; fish += fishIn(r, "all"); });
    var sec = document.createElement("section");
    sec.className = "cr-strip";
    sec.innerHTML = '<div class="cr-sh"><h4>Recent catch at this ramp</h4><span>' + rate(fish, anglers) + " fish" + per("anglers") + " · " + data.days + " days</span></div>" +
      '<ol class="cr-mini">' + rows.slice(0, 5).map(function (r) {
        return '<li><span class="cr-md"><b>' + esc(niceDate(r.date)) + "</b><small>" + esc(agoText(daysAgo(r.date))) + " · " + esc(areaLabel(areaKey(r)).replace(/ · .*/, "")) + "</small></span>" +
          '<span class="cr-mn">' + count(r.anglers, "anglers") + "</span>" +
          '<span class="cr-chips">' + chips(r.catch) + "</span></li>";
      }).join("") + "</ol>" +
      '<p class="cr-sf">WDFW creel sample, ' + esc(siteName(code)) + ". A sample of anglers, not total catch. " +
      '<button type="button" class="cr-more">All reports</button></p>';
    sec.querySelector(".cr-more").addEventListener("click", function () {
      var a = areaKey(rows[0]); openList({ area: a });
    });
    return sec;
  }
  function onCard(e) {
    var d = e.detail || {}, el = d.el, lat = +d.lat, lon = +d.lon;
    if (!el || !isFinite(lat) || !isFinite(lon)) return;
    var h = el.querySelector(".hero h3"), title = h ? h.textContent : "";
    loaded.then(function (ok) {
      if (!ok) return;
      var h2 = el.querySelector(".hero h3");
      if (!h2 || h2.textContent !== title || el.querySelector(".cr-strip")) return; // card changed meanwhile
      var code = siteForCard(el, lat, lon), body = el.querySelector(".body");
      if (!code || !body) return;
      var sec = strip(code);
      if (!sec) return;
      var links = body.querySelector(".pl-links");
      if (links && links.parentNode === body) body.insertBefore(sec, links.nextSibling);
      else { var src = body.querySelector(".src"); if (src && src.parentNode === body) body.insertBefore(sec, src); else body.appendChild(sec); }
    });
  }

  // ---- start ----
  // App-wide picks (species.js): one picked fish filters the list; none or several shows all.
  // st-species is a JSON array of ids (older builds stored one id as a string).
  function fromPicks(ids) { ids = (ids || []).filter(function (id) { return SP[id]; }); return ids.length === 1 ? ids[0] : "all"; }
  try {
    var saved = localStorage.getItem("st-species"), arr = [];
    if (saved && saved.charAt(0) === "[") arr = JSON.parse(saved); else if (saved && saved !== "all") arr = [saved];
    species = fromPicks(Array.isArray(arr) ? arr : []);
  } catch (e) { /* private mode */ }
  window.addEventListener("salish:species", function (e) {
    var d = e.detail || {};
    species = fromPicks(Array.isArray(d.ids) ? d.ids : d.id && d.id !== "all" ? [d.id] : []);
    if (list && !list.hidden) paintList();
  });
  window.addEventListener("salish:card", onCard);
  addButton();
  var loadedResolve, loadFailed = false;
  var loaded = new Promise(function (resolve) { loadedResolve = resolve; });
  function loadCreel() {
    loadFailed = false;
    setButton("Loading…", true);
    var req = window.fetchOnce ? window.fetchOnce(DATA) : fetch(DATA, { cache: "no-store" }).then(function (r) { if (!r.ok) throw new Error("HTTP " + r.status); return r.json(); });
    var p = req.then(function (d) {
      if (!d || d.status !== "ok" || !Array.isArray(d.rows) || !d.sites) throw new Error("creel unavailable");
      data = d;
      paintButton();
      try { window.dispatchEvent(new CustomEvent("salish:reports", { detail: { latest_date: d.latest_date || null, rows: d.rows.length } })); } catch (e) { /* old browser */ }
      loadedResolve(true);
      return true;
    }).catch(function () {
      loadFailed = true;
      setButton("Unavailable right now — tap to retry", true);
      loadedResolve(false);
      return false;
    });
    loaded = p;
    if (window.SalishReports) window.SalishReports.ready = p;
    return p;
  }
  window.addEventListener("salish:online", function () { if (loadFailed && !data) loadCreel(); });
  if (window.SalishFetch) window.SalishFetch.whenDetails(loadCreel);
  else loadCreel();
  // The button's line, as the viewed day has it: a week of samples and the latest of them.
  function paintButton() {
    var wk = inRange(7).length, last = latest();
    setButton(last ? (wk ? wk + " samples this week · latest " : "Latest sample ") + niceDate(last) : "No samples in " + data.days + " days", !!data.rows.length);
  }
  // Time machine: samples are shown, counted and dated as the viewed day had them.
  if (window.SalishTime) window.SalishTime.onChange(function () {
    if (!data) return;
    paintButton();
    if (list && !list.hidden) paintList();
  });
  window.SalishReports = { open: openList, close: closeList, hot: hot, ready: loaded, areaLabel: areaLabel,
    rows: function () { return data ? data.rows.slice() : []; }, site: function (code) { return data && data.sites[code] || null; } };
})();
