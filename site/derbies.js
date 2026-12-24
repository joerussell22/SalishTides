(function () {
  "use strict";
  var MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
  var M_RE = [/\bjan/i, /\bfeb/i, /\bmar/i, /\bapr/i, /\bmay\b/i, /\bjun/i, /\bjul/i, /\baug/i, /\bsep/i, /\boct/i, /\bnov/i, /\bdec/i];
  var STARTERS = { "wdfw-trout-derby": 1, "edmonds-coho-derby": 1, "everett-coho-derby": 1 };
  var WDFW_URL = "https://wdfw.wa.gov/fishing/contests/calendar";
  var state = { species: "", month: "", water: "", family: false, starter: false }, derbies = [];
  var $ = function (id) { return document.getElementById(id); };
  var esc = function (s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); };
  var safeUrl = function (u) { var s = String(u || "").trim(); return /^https?:\/\//i.test(s) ? s : ""; };
  var pub = function (v) { return (v == null || String(v).trim() === "" || /^unknown$/i.test(String(v).trim())) ? "not published" : String(v); };

  function fmtChecked(iso) {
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
    if (d.status === "2027 not announced") {
      return '<span class="badge warn">' + esc(d.year && d.year !== 2027 ? d.year + " dates, 2027 not announced yet" : "2027 not announced yet") + "</span>";
    }
    return '<span class="badge muted">Past / status unconfirmed</span>';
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
      "</dd><dt>Weigh-in</dt><dd>" + esc(pub(d.weigh_in_location)) + "</dd></dl>" +
      '<div class="card-links">' + links.join("") + '</div><div class="card-foot"><span class="meta nums">Last checked ' +
      esc(fmtChecked(d.date_checked)) + "</span>" +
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
    if (!up.length) {
      $("calendarList").innerHTML = '<div class="empty"><h3>No derbies match these filters</h3><p>Clear one or more filters to view the full calendar.</p></div>';
      return;
    }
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
    b.onclick = function () {
      state.water = b.dataset.water;
      document.querySelectorAll(".seg button").forEach(function (x) { x.setAttribute("aria-pressed", String(x === b)); });
      render();
    };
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
  fetch("./data/derbies/derbies.json").then(function (r) { if (!r.ok) throw new Error(r.status); return r.json(); }).then(function (rows) {
    derbies = rows.filter(function (d) { return d.id !== "nw-salmon-derby-series"; });
    var past = derbies.filter(function (d) { return d.status === "past"; });
    $("pastSummary").textContent = "Past or discontinued derbies (" + past.length + ") ▾";
    $("pastList").innerHTML = past.map(cardHtml).join("");
    render();
  }).catch(function () {
    $("calendarList").innerHTML = '<div class="empty is-error"><h3>Could not load derby data</h3><p>Check your connection and reload the page.</p></div>';
  });
  fetch("./data/derbies/wdfw_contests.json").then(function (r) { if (!r.ok) throw new Error(r.status); return r.json(); }).then(function (rows) {
    $("wdfwSummary").textContent = "WDFW permitted contests (" + rows.length + ") ▾";
    $("wdfwList").innerHTML = rows.map(function (c) {
      return '<li><strong class="nums">' + esc(pub(c.dates)) + " · " + esc(c.name) + '</strong><span>' +
        esc(pub(c.water_body)) + " (" + esc(pub(c.location_town)) + ") · " + esc(pub(c.target_species)) +
        '</span><a href="' + esc(safeUrl((c.sources || [])[0]) || WDFW_URL) + '" target="_blank" rel="noopener noreferrer">Verify on WDFW ↗</a></li>';
    }).join("");
  }).catch(function () {});
})();
