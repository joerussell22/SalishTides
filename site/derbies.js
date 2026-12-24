(function () {
  "use strict";
  var MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
  var M_RE = [/\bjan/i, /\bfeb/i, /\bmar/i, /\bapr/i, /\bmay\b/i, /\bjun/i, /\bjul/i, /\baug/i, /\bsep/i, /\boct/i, /\bnov/i, /\bdec/i];
  var STARTERS = { "wdfw-trout-derby": 1, "edmonds-coho-derby": 1, "everett-coho-derby": 1 };
  var WDFW_URL = "https://wdfw.wa.gov/fishing/contests/calendar";
  var CORR_URL = "https://github.com/joerussell22/SalishTides/issues/new?title=Derby%20winner%20correction";
  var state = { species: "", month: "", water: "", family: false, starter: false }, derbies = [], winnersByDerby = {};
  var $ = function (id) { return document.getElementById(id); };
  var esc = function (s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); };
  var safeUrl = function (u) { var s = String(u || "").trim(); return /^https?:\/\//i.test(s) ? s : ""; };
  var pub = function (v) { return (v == null || String(v).trim() === "" || /^unknown$/i.test(String(v).trim())) ? "not published" : String(v); };
  var num = function (n) { return n == null ? "not published" : Number(n).toLocaleString("en-US"); };
  function fmtDate(iso) {
    var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(iso || ""));
    return m ? MONTHS[+m[2] - 1].slice(0, 3) + " " + (+m[3]) + ", " + m[1] : pub(iso);
  }
  function waterType(d) {
    var txt = [d.wdfw_marine_area, d.water_body, d.location_town, d.target_species].join(" ").toLowerCase();
    if (d.wdfw_marine_area || /puget sound|strait|pacific ocean|bellingham bay|westport|buoy 10|san juan|lapush|halibut|tuna/.test(txt)) return "salt";
    return /lake|river|pond|reservoir|trout|kokanee|bass|walleye|ice/.test(txt) ? "fresh" : "unknown";
  }
  function firstMonth(d) {
    for (var i = 0; i < 12; i++) if (M_RE[i].test(String(d.dates || ""))) return i;
    return 12;
  }
  function statusBadge(d) {
    if (d.status === "2027 confirmed") return '<span class="badge verified">2027 confirmed</span>';
    if (d.status === "2027 not announced") return '<span class="badge warn">' + esc(d.year && d.year !== 2027 ? d.year + " dates, 2027 not announced yet" : "2027 not announced yet") + "</span>";
    return '<span class="badge muted">Past / status unconfirmed</span>';
  }
  function winnersHtml(id) {
    var rows = winnersByDerby[id];
    if (!rows || !rows.length) return "";
    var byLen = rows.some(function (w) { return w.ranked_by === "length"; });
    return '<details class="win-fold"><summary>Past winners (' + rows.length + ') ▾</summary>' +
      (byLen ? '<p class="meta" style="margin:0 0 6px"><strong>Placed by length</strong></p>' : "") + '<ul class="win-list">' +
      rows.map(function (w) {
        var who = w.division === "youth" ? "Youth winner" : pub(w.name);
        var wt = w.weight_lb != null ? w.weight_lb + " lb" : "not published";
        var meas = w.length_in ? w.length_in + " in · " + wt : wt;
        var src = safeUrl(w.source_url), pSrc = safeUrl(w.prize_source_url);
        return '<li class="nums"><strong>' + esc(w.year) + " · " + esc(w.place) + ": " + esc(who) + "</strong> — " +
          esc(pub(w.species)) + " · " + esc(meas) + " · Prize: " + esc(pub(w.prize)) +
          (src ? ' · <a href="' + esc(src) + '" target="_blank" rel="noopener noreferrer">Source ↗</a>' : "") +
          (pSrc ? ' · <a href="' + esc(pSrc) + '" target="_blank" rel="noopener noreferrer">Prizes ↗</a>' : "") + "</li>";
      }).join("") +
      '</ul><p class="meta win-note" style="margin-top:6px">Winners as published by each derby. To correct or remove a listing, <a href="' + CORR_URL + '" target="_blank" rel="noopener noreferrer">contact us ↗</a> (public GitHub issue).</p></details>';
  }
  function cardHtml(d) {
    var loc = pub(d.location_town) + " · " + pub(d.water_body) + (d.wdfw_marine_area ? " (MA " + d.wdfw_marine_area + ")" : "");
    var rawYf = String(d.youth_or_family_division || "");
    var yf = /^yes\b/i.test(rawYf) ? "Yes — " + rawYf.replace(/^yes\s*/i, "").replace(/^\(|\)$/g, "")
      : /^no\b/i.test(rawYf) ? "No (" + rawYf.replace(/^no\s*/i, "").replace(/^\(|\)$/g, "") + ")" : "not published";
    var dt = pub(d.dates);
    if (dt !== "not published" && d.year && !/\b\d{4}\b/.test(dt)) dt += " (" + d.year + ")";
    var site = safeUrl(d.official_website), reg = safeUrl(d.ticket_registration_url), src = safeUrl((d.sources || [])[0]);
    var links = [];
    if (site) links.push('<a href="' + esc(site) + '" target="_blank" rel="noopener noreferrer">Official site ↗</a>');
    if (reg && reg !== site) links.push('<a href="' + esc(reg) + '" target="_blank" rel="noopener noreferrer">Registration ↗</a>');
    if (!links.length) links.push('<span class="meta">Official link: not published</span>');
    return '<article class="card-box"><div class="card-top"><h3>' + esc(d.name) + '</h3><div class="badges">' +
      statusBadge(d) + (STARTERS[d.id] ? '<span class="badge verified">First Day Out</span>' : "") + "</div></div>" +
      '<dl class="dl"><dt>Where</dt><dd>' + esc(loc) + "</dd><dt>Species</dt><dd>" + esc(pub(d.target_species)) +
      '</dd><dt>Dates</dt><dd class="nums">' + esc(dt) + '</dd><dt>Entry fee</dt><dd class="nums">' + esc(pub(d.entry_fee)) +
      '</dd><dt>Prizes</dt><dd class="nums">' + esc(pub(d.prizes)) + "</dd><dt>Youth / family</dt><dd>" + esc(yf) +
      "</dd><dt>Weigh-in</dt><dd>" + esc(pub(d.weigh_in_location)) + "</dd></dl>" + winnersHtml(d.id) +
      '<div class="card-links">' + links.join("") + '</div><div class="card-foot"><span class="meta nums">Last checked ' +
      esc(fmtDate(d.date_checked)) + "</span>" +
      (src ? '<a class="meta" href="' + esc(src) + '" target="_blank" rel="noopener noreferrer">Source ↗</a>' : '<span class="meta">Source: not published</span>') +
      "</div></article>";
  }
  function matchDerby(d) {
    if (state.starter && !STARTERS[d.id]) return false;
    if (state.water && waterType(d) !== state.water) return false;
    if (state.family && !/^yes\b/i.test(String(d.youth_or_family_division || ""))) return false;
    if (state.month !== "" && String(firstMonth(d)) !== state.month) return false;
    if (state.species) {
      var sp = String(d.target_species || "").toLowerCase();
      if (state.species === "chinook" ? !/chinook|king|blackmouth/.test(sp) : sp.indexOf(state.species) < 0) return false;
    }
    return true;
  }
  function render() {
    var up = derbies.filter(function (d) { return d.status !== "past" && matchDerby(d); });
    $("derbyCount").textContent = up.length + " derbies shown";
    if (!up.length) { $("calendarList").innerHTML = '<div class="empty"><h3>No derbies match these filters</h3><p>Clear one or more filters to view the full calendar.</p></div>'; return; }
    var grp = {};
    up.forEach(function (d) { var m = firstMonth(d); (grp[m] = grp[m] || []).push(d); });
    $("calendarList").innerHTML = Object.keys(grp).map(Number).sort(function (a, b) { return a - b; }).map(function (m) {
      return '<div class="month-grp"><h3><span>' + (m < 12 ? MONTHS[m] : "Season-long / multi-month") + '</span><span class="sec-sub nums">' +
        grp[m].length + '</span></h3><div class="grid">' + grp[m].map(cardHtml).join("") + "</div></div>";
    }).join("");
  }
  MONTHS.forEach(function (m, i) { var o = document.createElement("option"); o.value = String(i); o.textContent = m; $("monthFilter").appendChild(o); });
  $("speciesFilter").onchange = function (e) { state.species = e.target.value; render(); };
  $("monthFilter").onchange = function (e) { state.month = e.target.value; render(); };
  document.querySelectorAll(".seg button").forEach(function (b) {
    b.onclick = function () { state.water = b.dataset.water; document.querySelectorAll(".seg button").forEach(function (x) { x.setAttribute("aria-pressed", String(x === b)); }); render(); };
  });
  ["familyBtn", "starterBtn"].forEach(function (id) {
    var k = id === "familyBtn" ? "family" : "starter";
    $(id).onclick = function (e) { state[k] = !state[k]; e.currentTarget.setAttribute("aria-pressed", String(state[k])); render(); };
  });
  $("resetBtn").onclick = function () {
    state = { species: "", month: "", water: "", family: false, starter: false };
    $("speciesFilter").value = ""; $("monthFilter").value = "";
    document.querySelectorAll(".seg button").forEach(function (b) { b.setAttribute("aria-pressed", String(b.dataset.water === "")); });
    ["familyBtn", "starterBtn"].forEach(function (id) { $(id).setAttribute("aria-pressed", "false"); });
    render();
  };
  var load = function (p) { return fetch(p).then(function (r) { if (!r.ok) throw new Error(r.status); return r.json(); }); };
  Promise.all([load("./data/derbies/derbies.json"), load("./data/derbies/winners.json").catch(function () { return []; })]).then(function (res) {
    res[1].forEach(function (w) { (winnersByDerby[w.derby_id] = winnersByDerby[w.derby_id] || []).push(w); });
    derbies = res[0].filter(function (d) { return d.id !== "nw-salmon-derby-series"; });
    var past = derbies.filter(function (d) { return d.status === "past"; });
    $("pastSummary").textContent = "Past or discontinued derbies (" + past.length + ") ▾";
    $("pastList").innerHTML = past.map(cardHtml).join("");
    render();
  }).catch(function () {
    $("calendarList").innerHTML = '<div class="empty is-error"><h3>Could not load derby data</h3><p>Check your connection and reload the page.</p></div>';
  });
  load("./data/derbies/records.json").then(function (rec) {
    $("recordsBody").innerHTML = (rec.state_records || []).map(function (r) {
      return '<tr><td><strong>' + esc(r.species) + "</strong>" + (r.method ? ' <span class="meta">(' + esc(r.method) + ")</span>" : "") + '</td><td class="nums">' + esc(r.weight_lb) + " lb</td><td>" +
        esc(pub(r.angler)) + "</td><td>" + esc(pub(r.location)) + '</td><td class="nums">' + esc(fmtDate(r.date_caught)) +
        '</td><td><a href="' + esc(safeUrl(r.source_url)) + '" target="_blank" rel="noopener noreferrer">WDFW ↗</a></td></tr>';
    }).join("");
    $("creelBody").innerHTML = (rec.creel_estimates || []).map(function (c) {
      var mo = Object.keys(c.monthly_chinook_kept || {}).map(function (k) { return k + ": " + num(c.monthly_chinook_kept[k]); }).join(", ");
      var pubDate = /Feb\. 1, 2026/.test(c.measures) ? "Feb 1, 2026" : "Nov 25, 2025";
      return '<tr><td><strong>MA ' + esc(c.marine_area) + "</strong></td><td>" + esc(c.season) + '<br><span class="meta nums">' + esc(c.season_dates) + '</span></td><td class="nums">' +
        num(c.angler_trips) + '</td><td class="nums">' + num(c.chinook_kept) + '</td><td class="nums">' + num(c.chinook_released) + '</td><td class="nums">' + esc(mo) +
        '</td><td><a href="' + esc(safeUrl(c.source_url)) + '" target="_blank" rel="noopener noreferrer">WDFW PDF ↗</a><br><span class="meta nums">' + pubDate + "</span></td></tr>";
    }).join("");
    $("quotaBody").innerHTML = (rec.season_vs_quota || []).map(function (q) {
      return '<tr><td><strong>MA ' + esc(q.marine_area) + "</strong></td><td>" + esc(q.season) + "</td><td>" + esc(q.metric) + '</td><td class="nums">' + num(q.estimate) + " / " + num(q.guideline_or_quota) +
        '</td><td class="nums">' + esc(q.percent_used) + " (" + esc(q.status) + ')</td><td class="nums">' + esc(fmtDate(q.estimate_date)) +
        '</td><td><a href="' + esc(safeUrl(q.source_url)) + '" target="_blank" rel="noopener noreferrer">WDFW ↗</a></td></tr>';
    }).join("");
  }).catch(function () {
    ["recordsBody", "creelBody", "quotaBody"].forEach(function (id) { $(id).innerHTML = '<tr><td colspan="7" class="meta">Could not load records. Check your connection and reload.</td></tr>'; });
  });
  load("./data/derbies/wdfw_contests.json").then(function (rows) {
    $("wdfwSummary").textContent = "WDFW permitted contests (" + rows.length + ") ▾";
    $("wdfwList").innerHTML = rows.map(function (c) {
      return '<li><strong class="nums">' + esc(pub(c.dates)) + " · " + esc(c.name) + "</strong><span>" + esc(pub(c.water_body)) + " (" + esc(pub(c.location_town)) + ") · " + esc(pub(c.target_species)) +
        '</span><a href="' + esc(safeUrl((c.sources || [])[0]) || WDFW_URL) + '" target="_blank" rel="noopener noreferrer">Verify on WDFW ↗</a></li>';
    }).join("");
  }).catch(function () {
    ["recordsBody", "creelBody", "quotaBody"].forEach(function (id) { $(id).innerHTML = '<tr><td colspan="7" class="meta">Could not load records. Check your connection and reload.</td></tr>'; });
  });
})();
