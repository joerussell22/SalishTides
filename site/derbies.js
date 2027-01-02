(function () {
  "use strict";
  var MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
  var MONTH_NUM = Object.create(null);
  MONTHS.forEach(function (name, i) {
    MONTH_NUM[name.toLowerCase()] = MONTH_NUM[name.slice(0, 3).toLowerCase()] = i;
  });
  MONTH_NUM.sept = 8;
  var STARTERS = { "wdfw-trout-derby": 1, "edmonds-coho-derby": 1, "everett-coho-derby": 1 };
  var WDFW_URL = "https://wdfw.wa.gov/fishing/contests/calendar";
  var WDFW_RULES = "https://wdfw.wa.gov/fishing/regulations";
  var CORR_URL = "https://github.com/joerussell22/SalishTides/issues/new?title=Derby%20winner%20correction";
  var PLAN_KEY = "st-derby-plan";
  function defaults() { return { species: "", month: "", water: "", family: false, starter: false, plan: false }; }
  var state = defaults();
  var derbies = [], winnersByDerby = {}, stateRecords = [], planIds = Object.create(null), calendarReady = false, winnersUnavailable = false;
  var $ = function (id) { return document.getElementById(id); };
  var esc = function (s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); };
  var safeUrl = function (u) { var s = String(u || "").trim(); return /^https:\/\//i.test(s) ? s : ""; };
  var pub = function (v) { return (v == null || String(v).trim() === "" || /^unknown$/i.test(String(v).trim())) ? "not published" : String(v); };
  var num = function (n) { return n == null ? "not published" : Number(n).toLocaleString("en-US"); };
  try {
    JSON.parse(localStorage.getItem(PLAN_KEY) || "[]").forEach(function (id) { if (typeof id === "string" && id.trim()) planIds[id] = 1; });
  } catch (e) { /* private mode */ }
  function savePlan() {
    var list = Object.keys(planIds);
    try { localStorage.setItem(PLAN_KEY, JSON.stringify(list)); } catch (e) { /* private mode */ }
    if (!state.plan) updatePlan();
  }
  function fmtDate(iso) {
    var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(iso || ""));
    return m ? MONTHS[+m[2] - 1].slice(0, 3) + " " + (+m[3]) + ", " + m[1] : pub(iso);
  }
  var MONTH_IDX = { jan: 0, feb: 1, mar: 2, apr: 3, may: 4, jun: 5, jul: 6, aug: 7, sep: 8, oct: 9, nov: 10, dec: 11 };
  function formatLooseDate(raw) {
    var s = String(raw == null ? "" : raw).trim();
    if (!s) return "";
    var iso = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s);
    if (iso) {
      var isoMonth = +iso[2] - 1, isoDay = +iso[3], isoYear = +iso[1];
      if (isoMonth >= 0 && isoMonth < 12 && isoDay >= 1 && isoDay <= 31) {
        return MONTHS[isoMonth].slice(0, 3) + " " + isoDay + ", " + isoYear;
      }
      return "";
    }
    var named = /^([A-Za-z]+)\.?\s+(\d{1,2}),?\s+(\d{4})$/.exec(s);
    if (!named) return "";
    var key = named[1].slice(0, 3).toLowerCase();
    if (!Object.prototype.hasOwnProperty.call(MONTH_IDX, key)) return "";
    var day = +named[2], year = +named[3];
    if (day < 1 || day > 31 || year < 1900) return "";
    return MONTHS[MONTH_IDX[key]].slice(0, 3) + " " + day + ", " + year;
  }
  function creelReportDate(c) {
    if (!c) return "Date unavailable";
    var fromField = formatLooseDate(c.published_date) || formatLooseDate(c.as_of);
    if (fromField) return fromField;
    var published = /published\s+([A-Za-z]+\.?\s+\d{1,2},?\s+\d{4}|\d{4}-\d{2}-\d{2})/i.exec(String(c.measures || ""));
    var fromMeasures = published ? formatLooseDate(published[1]) : "";
    return fromMeasures || "Date unavailable";
  }
  function winnersUnavailableHtml() {
    return '<p class="meta win-unavailable" role="status">Past winners unavailable. Check your connection and reload.</p>';
  }
  function showWinnersUnavailableNotice() {
    if (typeof document === "undefined" || $("winnersNotice")) return;
    var host = $("calendarList");
    if (!host || !host.parentNode || typeof document.createElement !== "function") return;
    var el = document.createElement("p");
    el.id = "winnersNotice";
    el.className = "notice";
    el.setAttribute("role", "status");
    el.textContent = "Past winners could not be loaded. Check your connection and reload.";
    host.parentNode.insertBefore(el, host);
  }
  function waterType(d) {
    var txt = [d.wdfw_marine_area, d.water_body, d.location_town, d.target_species].join(" ").toLowerCase();
    if (d.wdfw_marine_area || /puget sound|strait|pacific ocean|bellingham bay|westport|buoy 10|san juan|lapush|halibut|tuna/.test(txt)) return "salt";
    return /lake|river|pond|reservoir|trout|kokanee|bass|walleye|ice/.test(txt) ? "fresh" : "unknown";
  }
  // Dates are published text. Parentheses carry notes (e.g. July fishing, awards Aug 8).
  // Expand only an explicit range. A list of separate contests leaves gaps between its dates.
  function derbyMonths(d) {
    var dates = String(d.dates || "").toLowerCase().replace(/\([^)]*\)/g, " ");
    var words = /\b[a-z]+\b/g, found = new Set(), prev, end, word;
    while ((word = words.exec(dates))) {
      var month = MONTH_NUM[word[0]];
      if (month == null) continue;
      if (prev != null && /^\.?\s*(?:\d{1,2}(?:,\s*\d{4})?\s*)?(?:[-–—]|to|through)\s*$/.test(dates.slice(end, word.index))) {
        var span = (month - prev + 12) % 12;
        for (var i = 1; i < span; i++) found.add((prev + i) % 12);
      }
      found.add(month);
      prev = month;
      end = words.lastIndex;
    }
    return Array.from(found);
  }
  function firstMonth(d) {
    var months = derbyMonths(d);
    return months.length ? months[0] : 12;
  }
  function fishSvg(species) {
    var s = String(species || "").toLowerCase(), body;
    if (/halibut/.test(s)) {
      body = '<path d="M5 10c4-6 11-8 19-6 4 1 6 3 7 6-1 3-3 5-7 6-8 2-15 0-19-6Z"/><path d="M5 10 1 6v8l4-4"/><circle cx="25" cy="8.5" r="1" fill="currentColor"/>';
    } else if (/tuna/.test(s)) {
      body = '<path d="M8 10c5-5 14-5 24 0-10 5-19 5-24 0Z"/><path d="M8 10 2 4c2 4 2 8 0 12l6-6M18 6l2-3M18 14l2 3"/><circle cx="27" cy="9" r="1" fill="currentColor"/>';
    } else if (/bass|walleye/.test(s)) {
      body = '<path d="M8 11c4-6 14-7 23-1-9 6-19 6-23 1Z"/><path d="M8 11 2 6v10l6-5M15 5l3-2 4 2"/><circle cx="26" cy="9.5" r="1" fill="currentColor"/>';
    } else if (/trout/.test(s)) {
      body = '<path d="M7 10c5-5 15-5 24 0-9 5-19 5-24 0Z"/><path d="M7 10 2 6v8l5-4M17 6l2-2M12 7l1-1.5"/><circle cx="26" cy="9" r="1" fill="currentColor"/>';
    } else {
      body = '<path d="M8 10c5-6 15-6 24 0-9 6-19 6-24 0Z"/><path d="M8 10 2 5l2 5-2 5 6-5M18 5.5 21 3M12 7l1.5-1.5"/><circle cx="26.5" cy="9" r="1" fill="currentColor"/>';
    }
    return '<svg class="fb-fish" viewBox="0 0 36 20" width="36" height="20" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + body + "</svg>";
  }
  function dateStampHtml(d) {
    var dt = pub(d.dates);
    if (dt !== "not published" && d.year && !/\b\d{4}\b/.test(dt)) dt += " (" + d.year + ")";
    var cls = "fb-stamp is-past", lbl = "Past / status unconfirmed";
    if (d.status === "2027 confirmed") { cls = "fb-stamp is-confirmed"; lbl = "2027 confirmed"; }
    else if (d.status === "2027 not announced") {
      cls = "fb-stamp is-warn";
      lbl = d.year && d.year !== 2027 ? d.year + " dates · 2027 not announced yet" : "2027 not announced yet";
    }
    return '<div class="' + cls + '"><span class="fb-stamp-status">' + esc(lbl) + '</span><span class="fb-stamp-dates nums">' + esc(dt) + "</span></div>";
  }
  var EXACT_SPECIES = [
    [/\bchinook\b/i, /^chinook salmon$/i],
    [/\bcoho\b/i, /^coho salmon$/i],
    [/\bpink salmon\b/i, /^pink salmon$/i],
    [/\bchum salmon\b/i, /^chum salmon$/i],
    [/\bsteelhead\b/i, /^steelhead$/i],
    [/\brainbow trout\b/i, /^rainbow trout$/i],
    [/\bkokanee\b/i, /^kokanee$/i],
    [/\blingcod\b/i, /^lingcod$/i],
    [/\bhalibut\b/i, /^pacific halibut$/i],
    [/\bwalleye\b/i, /^walleye$/i],
    [/\blargemouth bass\b/i, /^largemouth bass$/i],
    [/\bsmallmouth bass\b/i, /^smallmouth bass$/i]
  ];
  function isNonWaWater(d) {
    return /\b(idaho|british columbia|alaska)\b|,\s*(id|bc|ak)\b/i.test([d.location_town, d.water_body].join(" "));
  }
  function rulesLinkHtml(d) {
    if (isNonWaWater(d)) return "not published";
    return '<a class="fb-rules-link" href="' + WDFW_RULES + '" target="_blank" rel="noopener noreferrer">WDFW rules ↗</a>';
  }
  function topRecord(re, recs) {
    var matches = (recs || stateRecords).filter(function (r) { return re.test(String(r.species || "")); });
    if (!matches.length) return null;
    return matches.reduce(function (a, b) { return (+b.weight_lb || 0) > (+a.weight_lb || 0) ? b : a; });
  }
  function matchExactRecords(d, recs) {
    if (isNonWaWater(d)) return [];
    var sp = String(d.target_species || "");
    if (!sp.trim()) return [];
    var out = [];
    EXACT_SPECIES.forEach(function (pair) {
      if (!pair[0].test(sp)) return;
      var rec = topRecord(pair[1], recs);
      if (rec) out.push(rec);
    });
    return out;
  }
  function recordNoteHtml(d, recs) {
    if (isNonWaWater(d)) return "";
    var matches = matchExactRecords(d, recs);
    if (!matches.length) {
      return '<p class="fb-rec-link"><a href="#recHeading">WDFW state records</a></p>';
    }
    var lines = matches.map(function (r) {
      var yr = String(r.date_caught || "").slice(0, 4);
      var src = safeUrl(r.source_url);
      return esc(r.species) + ": <strong>" + esc(r.weight_lb) + " lb</strong> · " + esc(pub(r.angler)) +
        (yr ? " (" + esc(yr) + ")" : "") + (src ? ' · <a href="' + esc(src) + '" target="_blank" rel="noopener noreferrer">WDFW ↗</a>' : "");
    }).join("<br>");
    return '<div class="fb-pin nums"><span class="fb-pin-k">Pinned WA state record</span>' + lines + "</div>";
  }
  function winnersHtml(id) {
    if (winnersUnavailable) return winnersUnavailableHtml();
    var rows = winnersByDerby[id];
    if (!rows || !rows.length) return "";
    var byLen = rows.some(function (w) { return w.ranked_by === "length"; });
    return '<details class="fb-tally"><summary>Past winners (' + rows.length + ') ▾</summary>' +
      (byLen ? '<p class="meta" style="margin:0 0 6px"><strong>Placed by length</strong></p>' : "") + '<ul class="fb-tally-list">' +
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
    var site = safeUrl(d.official_website), reg = safeUrl(d.ticket_registration_url), src = safeUrl((d.sources || [])[0]);
    var inPlan = !!planIds[d.id];
    var officialBtn = site
      ? '<a class="fb-btn fb-btn-primary" href="' + esc(site) + '" target="_blank" rel="noopener noreferrer">Official page ↗</a>'
      : '<span class="fb-btn is-disabled" aria-disabled="true">Official page: not published</span>';
    var planBtn = '<button type="button" class="fb-btn fb-btn-plan" data-plan-id="' + esc(d.id) + '" aria-pressed="' + String(inPlan) + '">' +
      (inPlan ? "In my plan ✓" : "Add to my plan") + "</button>";
    return '<article class="fb-card" data-derby-id="' + esc(d.id) + '">' +
      '<div class="fb-head"><h3 class="fb-title">' + esc(d.name) + '</h3><div class="fb-stamps">' +
      (d.year ? '<span class="fb-year nums">' + esc(d.year) + "</span>" : "") +
      (STARTERS[d.id] ? '<span class="fb-tag">First Day Out</span>' : "") + "</div></div>" +
      dateStampHtml(d) +
      '<div class="fb-species">' + fishSvg(d.target_species) + '<div class="fb-sp-meta"><span class="fb-sp-name">' +
      esc(pub(d.target_species)) + '</span><span class="fb-sp-loc">' + esc(loc) + "</span></div></div>" +
      '<dl class="fb-facts"><dt>Entry fee</dt><dd class="nums">' + esc(pub(d.entry_fee)) +
      '</dd><dt>Kids</dt><dd>' + esc(yf) + '</dd><dt>Prizes</dt><dd class="nums">' + esc(pub(d.prizes)) +
      '</dd><dt>Weigh station</dt><dd>' + esc(pub(d.weigh_in_location)) +
      '</dd><dt>Rules</dt><dd>' + rulesLinkHtml(d) + "</dd></dl>" +
      winnersHtml(d.id) + recordNoteHtml(d) +
      '<div class="fb-actions">' + officialBtn + planBtn + "</div>" +
      '<div class="fb-foot"><span class="nums">Last checked ' + esc(fmtDate(d.date_checked)) + '</span><div class="fb-foot-links">' +
      (reg && reg !== site ? '<a href="' + esc(reg) + '" target="_blank" rel="noopener noreferrer">Registration ↗</a>' : "") +
      (src ? '<a href="' + esc(src) + '" target="_blank" rel="noopener noreferrer">Source ↗</a>' : "<span>Source: not published</span>") +
      "</div></div></article>";
  }
  function matchDerby(d) {
    if (state.starter && !STARTERS[d.id]) return false;
    if (state.plan && !planIds[d.id]) return false;
    if (state.water && waterType(d) !== state.water) return false;
    if (state.family && !/^yes\b/i.test(String(d.youth_or_family_division || ""))) return false;
    if (state.month !== "" && derbyMonths(d).indexOf(+state.month) < 0) return false;
    if (state.species) {
      var sp = String(d.target_species || "").toLowerCase();
      if (state.species === "chinook" ? !/chinook|king|blackmouth/.test(sp) : sp.indexOf(state.species) < 0) return false;
    }
    return true;
  }
  // #239 classifier for standalone pages without the grouped search module.
  function ptYear() { return +new Date().toLocaleString("en-US", { timeZone: "America/Los_Angeles", year: "numeric" }); }
  function derbySection(d, year) {
    var y = year || ptYear();
    if (d.status === "past") return "archive";
    if (/\bconfirmed$/i.test(String(d.status || ""))) return +d.year >= y ? "confirmed" : "archive";
    return "awaiting";
  }
  function section(d, year) {
    var shared = window.SalishSearchMatch;
    return shared && shared.derbySection ? shared.derbySection(d, year) : derbySection(d, year);
  }
  function planSummary(rows, saved, year) {
    var byId = Object.create(null), counts = { calendar: 0, archive: 0, missing: 0 };
    rows.forEach(function (d) { byId[d.id] = d; });
    Object.keys(saved).forEach(function (id) {
      var d = byId[id];
      if (!d) counts.missing++;
      else if (section(d, year) === "archive") counts.archive++;
      else counts.calendar++;
    });
    return counts;
  }
  function updatePlan() {
    if (!calendarReady) return;
    var n = planSummary(derbies, planIds), note = $("planBreakdown");
    $("planCount").textContent = String(n.calendar);
    var archived = derbies.filter(function (d) {
      return section(d) === "archive" && (state.plan ? planIds[d.id] : d.id !== "nw-salmon-derby-series" || planIds[d.id]);
    });
    $("pastSummary").textContent = (state.plan ? "Archive · saved derbies (" : "Archive · past or discontinued derbies (") + archived.length + ") ▾";
    $("pastList").innerHTML = archived.map(cardHtml).join("");
    if (!note) return;
    note.hidden = !(n.calendar || n.archive || n.missing || state.plan);
    note.innerHTML = "Saved · " + n.calendar + " on calendar · " + n.archive + " archived · " + n.missing + " unavailable" +
      (n.archive ? ' · <a href="#pastFold" id="showArchive">View archive</a>' : "") +
      (n.missing ? ". Unavailable events stay saved on this device." : "");
  }
  var SECTIONS = [["confirmed", "Confirmed"], ["awaiting", "Awaiting dates"]];
  function render() {
    if (!calendarReady) return;
    updatePlan();
    var up = derbies.filter(function (d) { return section(d) !== "archive" && matchDerby(d); });
    $("derbyCount").textContent = up.length + " derbies shown";
    if (!up.length && state.plan && !planSummary(derbies, planIds).calendar) {
      $("calendarList").innerHTML = '<div class="empty"><h3>No saved derbies on the calendar</h3><p>Turn off My plan to browse and save an event.</p></div>';
      return;
    }
    if (!up.length) { $("calendarList").innerHTML = '<div class="empty"><h3>No derbies match these filters</h3><p>Clear one or more filters to view the full calendar.</p></div>'; return; }
    $("calendarList").innerHTML = SECTIONS.map(function (sec) {
      var list = up.filter(function (d) { return section(d) === sec[0]; }).sort(function (a, b) { return firstMonth(a) - firstMonth(b); });
      return list.length ? '<div class="month-grp" data-section="' + sec[0] + '"><h3><span>' + sec[1] + '</span><span class="sec-sub nums">' +
        list.length + '</span></h3><div class="grid">' + list.map(cardHtml).join("") + "</div></div>" : "";
    }).join("");
  }
  if (typeof window !== "undefined") {
    window.SalishDerbies = {
      section: section,
      planSummary: planSummary,
      derbyMonths: derbyMonths,
      matchExactRecords: matchExactRecords,
      recordNoteHtml: recordNoteHtml,
      isNonWaWater: isNonWaWater,
      creelReportDate: creelReportDate,
      winnersHtml: winnersHtml,
      winnersUnavailableHtml: winnersUnavailableHtml,
      setWinnersUnavailable: function (v) { winnersUnavailable = !!v; }
    };
  }
  // Must stay at end of <body>: returns early when #monthFilter is absent (e.g. in unit tests).
  if (typeof document === "undefined" || !$("monthFilter")) return;
  document.addEventListener("click", function (e) {
    if (e.target.closest("#showArchive")) {
      var fold = $("pastFold");
      fold.open = true;
      fold.querySelector("summary").focus();
      return;
    }
    var btn = e.target.closest("[data-plan-id]");
    if (!btn) return;
    var id = btn.getAttribute("data-plan-id");
    if (planIds[id]) delete planIds[id]; else planIds[id] = 1;
    savePlan();
    if (state.plan) { render(); return; }
    document.querySelectorAll('[data-plan-id="' + id + '"]').forEach(function (b) {
      var on = !!planIds[id];
      b.setAttribute("aria-pressed", String(on));
      b.textContent = on ? "In my plan ✓" : "Add to my plan";
    });
  });
  MONTHS.forEach(function (m, i) { var o = document.createElement("option"); o.value = String(i); o.textContent = m; $("monthFilter").appendChild(o); });
  var toggles = [["familyBtn", "family"], ["starterBtn", "starter"], ["planBtn", "plan"]];
  var waters = document.querySelectorAll(".seg button");
  function syncFilters() {
    $("speciesFilter").value = state.species;
    $("monthFilter").value = state.month;
    waters.forEach(function (b) { b.setAttribute("aria-pressed", String(b.dataset.water === state.water)); });
    toggles.forEach(function (pair) { $(pair[0]).setAttribute("aria-pressed", String(state[pair[1]])); });
  }
  // Keep filters on this history entry only. Saved derby IDs still belong to My plan.
  function applyFilters() {
    try { history.replaceState(Object.assign({}, history.state, { stDerbyFilters: state }), ""); } catch (e) { /* history unavailable */ }
    syncFilters();
    render();
  }
  function restoreFilters() {
    var saved;
    try { saved = history.state && history.state.stDerbyFilters; } catch (e) { /* use native form restoration */ }
    var next = Object.assign({}, state);
    if (saved) {
      $("speciesFilter").value = saved.species;
      $("monthFilter").value = saved.month;
      next.water = saved.water === "salt" || saved.water === "fresh" ? saved.water : "";
      toggles.forEach(function (pair) { next[pair[1]] = saved[pair[1]] === true; });
    }
    next.species = $("speciesFilter").value || "";
    next.month = $("monthFilter").value || "";
    var changed = Object.keys(state).some(function (key) { return state[key] !== next[key]; });
    state = next;
    syncFilters();
    if (changed && derbies.length) render();
  }
  // Restore before the data renders, then after the browser restores form values without firing change.
  restoreFilters();
  window.addEventListener("pageshow", function () { setTimeout(restoreFilters, 0); });
  window.addEventListener("popstate", function () { setTimeout(restoreFilters, 0); });
  $("speciesFilter").onchange = function (e) { state.species = e.target.value; applyFilters(); };
  $("monthFilter").onchange = function (e) { state.month = e.target.value; applyFilters(); };
  waters.forEach(function (b) {
    b.onclick = function () { state.water = b.dataset.water; applyFilters(); };
  });
  toggles.forEach(function (pair) {
    $(pair[0]).onclick = function () { state[pair[1]] = !state[pair[1]]; applyFilters(); };
  });
  $("resetBtn").onclick = function () { state = defaults(); applyFilters(); };
  // Search opens derbies.html#derby-<id>: show that card, opening the Archive fold when it lives there.
  function revealHash() {
    var m = /^#derby-([a-z0-9-]+)$/.exec(location.hash || ""), card = m && document.querySelector('[data-derby-id="' + m[1] + '"]');
    if (!card) return;
    if ($("pastFold").contains(card)) $("pastFold").open = true;
    card.setAttribute("tabindex", "-1");
    card.scrollIntoView({ block: "start" });
    card.focus({ preventScroll: true });
  }
  window.addEventListener("hashchange", revealHash);
  var load = function (p) { return fetch(p).then(function (r) { if (!r.ok) throw new Error(r.status); return r.json(); }); };
  Promise.all([
    load("./data/derbies/derbies.json"),
    load("./data/derbies/winners.json").then(function (rows) {
      return { failed: false, rows: rows };
    }, function () {
      return { failed: true, rows: null };
    }),
    load("./data/derbies/records.json").catch(function () { return null; })
  ]).then(function (res) {
    var winLoad = res[1] || { failed: true, rows: null };
    winnersUnavailable = !!winLoad.failed || !Array.isArray(winLoad.rows);
    if (!winnersUnavailable) {
      winLoad.rows.forEach(function (w) { (winnersByDerby[w.derby_id] = winnersByDerby[w.derby_id] || []).push(w); });
    }
    var rec = res[2];
    if (rec && rec.state_records) stateRecords = rec.state_records;
    derbies = res[0];
    calendarReady = true;
    if (winnersUnavailable) showWinnersUnavailableNotice();
    render();
    revealHash();
    if (!rec) {
      ["recordsBody", "creelBody", "quotaBody"].forEach(function (id) { $(id).innerHTML = '<tr><td colspan="7" class="meta">Could not load records. Check your connection and reload.</td></tr>'; });
      return;
    }
    $("recordsBody").innerHTML = (rec.state_records || []).map(function (r) {
      return '<tr><td><strong>' + esc(r.species) + "</strong>" + (r.method ? ' <span class="meta">(' + esc(r.method) + ")</span>" : "") + '</td><td class="nums">' + esc(r.weight_lb) + " lb</td><td>" +
        esc(pub(r.angler)) + "</td><td>" + esc(pub(r.location)) + '</td><td class="nums">' + esc(fmtDate(r.date_caught)) +
        '</td><td><a href="' + esc(safeUrl(r.source_url)) + '" target="_blank" rel="noopener noreferrer">WDFW ↗</a></td></tr>';
    }).join("");
    $("creelBody").innerHTML = (rec.creel_estimates || []).map(function (c) {
      var mo = Object.keys(c.monthly_chinook_kept || {}).map(function (k) { return k + ": " + num(c.monthly_chinook_kept[k]); }).join(", ");
      var pubDate = creelReportDate(c);
      return '<tr><td><strong>MA ' + esc(c.marine_area) + "</strong></td><td>" + esc(c.season) + '<br><span class="meta nums">' + esc(c.season_dates) + '</span></td><td class="nums">' +
        num(c.angler_trips) + '</td><td class="nums">' + num(c.chinook_kept) + '</td><td class="nums">' + num(c.chinook_released) + '</td><td class="nums">' + esc(mo) +
        '</td><td><a href="' + esc(safeUrl(c.source_url)) + '" target="_blank" rel="noopener noreferrer">WDFW PDF ↗</a><br><span class="meta nums">' + esc(pubDate) + "</span></td></tr>";
    }).join("");
    $("quotaBody").innerHTML = (rec.season_vs_quota || []).map(function (q) {
      return '<tr><td><strong>MA ' + esc(q.marine_area) + "</strong></td><td>" + esc(q.season) + "</td><td>" + esc(q.metric) + '</td><td class="nums">' + num(q.estimate) + " / " + num(q.guideline_or_quota) +
        '</td><td class="nums">' + esc(q.percent_used) + " (" + esc(q.status) + ')</td><td class="nums">' + esc(fmtDate(q.estimate_date)) +
        '</td><td><a href="' + esc(safeUrl(q.source_url)) + '" target="_blank" rel="noopener noreferrer">WDFW ↗</a></td></tr>';
    }).join("");
  }).catch(function () {
    $("derbyCount").textContent = "Calendar unavailable";
    $("planCount").textContent = "–";
    $("calendarList").innerHTML = '<div class="empty is-error"><h3>Could not load derby data</h3><p>Check your connection and reload the page.</p></div>';
  });
  load("./data/derbies/wdfw_contests.json").then(function (rows) {
    $("wdfwSummary").textContent = "WDFW permitted contests (" + rows.length + ") ▾";
    $("wdfwList").innerHTML = rows.map(function (c) {
      return '<li><strong class="nums">' + esc(pub(c.dates)) + " · " + esc(c.name) + "</strong><span>" + esc(pub(c.water_body)) + " (" + esc(pub(c.location_town)) + ") · " + esc(pub(c.target_species)) +
        '</span><a href="' + esc(safeUrl((c.sources || [])[0]) || WDFW_URL) + '" target="_blank" rel="noopener noreferrer">Verify on WDFW ↗</a></li>';
    }).join("");
  }).catch(function () {
    $("wdfwList").innerHTML = '<li>Could not load WDFW contests. Check <a href="' + WDFW_URL + '" target="_blank" rel="noopener noreferrer">WDFW directly ↗</a>.</li>';
  });
})();
