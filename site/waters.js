// SalishTides Rivers & Lakes: a run calendar for every river and lake in
// ./data/waters.json (built by scripts/build_waters.py from data/waters/*.json).
// Same visual language as the salt-water Run Calendar (runs.js): 12-month
// lanes, brighter = more fish, a glowing today line, hatched odd-year runs.
//  - "Rivers & Lakes" button in the Run Calendar header and the Layers panel
//  - a searchable list grouped by area, with an "In now" summary per water
//  - one calendar sheet per water: lanes, per-run notes and sources, the WDFW
//    note, and "Recently stocked" when WDFW planted fish there (stocking.json)
//  - map pills (Layers: "Rivers & lakes", on by default) for waters with an
//    official position (WDFW lake points / USGS GNIS river mouths); tapping
//    one opens the shared spot card with the calendar inside
//  - follows the app-wide species picks ('salish:species' {ids}): calendars
//    show only the picked fish's lanes, the list keeps waters with a pick,
//    map pills of other waters fade; the in-now toggle ('salish:innow') turns
//    off the pills' in-now glow
// Exports window.SalishWaters.
(function () {
  "use strict";
  var DATA = "./data/waters.json", STOCK = "./data/stocking.json";
  var MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  var MONTH_NAMES = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
  var OP = { 1: 0.38, 2: 0.68, 3: 1 };
  // Salmon colors come from runs.js so both calendars match; fresh-water species added here.
  var SPECIES = [
    { id: "chinook", name: "Chinook", also: "king", color: "#F2B35B" },
    { id: "coho", name: "Coho", also: "silver", color: "#62C6EA" },
    { id: "pink", name: "Pink", also: "humpy", color: "#F38DB5" },
    { id: "chum", name: "Chum", also: "dog", color: "#A3D97E" },
    { id: "sockeye", name: "Sockeye", also: "red", color: "#F26A5E" },
    { id: "steelhead", name: "Steelhead", also: "sea-run rainbow", color: "#8FB4FF" },
    { id: "kokanee", name: "Kokanee", also: "landlocked sockeye", color: "#FF8A4C" },
    { id: "trout", name: "Trout", also: "rainbow · cutthroat", color: "#5ED6C0" },
    { id: "lake-trout", name: "Lake trout", also: "mackinaw", color: "#C7B27A" },
    { id: "walleye", name: "Walleye", also: "", color: "#D9E35A" },
    { id: "bass", name: "Bass", also: "smallmouth · largemouth", color: "#4FA36B" },
    { id: "tiger-muskie", name: "Tiger muskie", also: "", color: "#C58CFF" },
    { id: "perch", name: "Perch", also: "yellow perch", color: "#FFD23F" },
    { id: "sturgeon", name: "Sturgeon", also: "white sturgeon", color: "#9AA7B4" }
  ];
  var RC = (window.SalishRuns && window.SalishRuns.colors) || {};
  var COLOR = {}, SP = {};
  SPECIES.forEach(function (s) {
    if (RC[s.id]) s.color = RC[s.id]; else RC[s.id] = s.color; // share the new colors back
    COLOR[s.id] = s.color; SP[s.id] = s;
  });
  var data = null, stock = null, panel = null, lastFocus = null, query = "", filter = [], markers = [], showNow = true; // filter: species ids ([] = all)
  var tapLayers = window.SalishTapLayers = window.SalishTapLayers || [];

  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }
  function safeURL(u) { return /^https:\/\//i.test(u || "") ? u : ""; }
  function pacificNow() {
    var p = new Date().toLocaleString("en-US", { timeZone: "America/Los_Angeles", year: "numeric", month: "numeric", day: "numeric" }).split("/");
    return { m: +p[0], d: +p[1], y: +p[2] };
  }
  function strengthIn(run, m) {
    for (var i = 0; i < run.months.length; i++) if (run.months[i].m === m) return run.months[i].s;
    return 0;
  }
  function rgb(hex) { var v = parseInt(hex.slice(1), 16); return [(v >> 16) & 255, (v >> 8) & 255, v & 255].join(","); }
  function todayPct() {
    var n = pacificNow(), dim = new Date(n.y, n.m, 0).getDate();
    return ((n.m - 1) + (n.d - 0.5) / dim) / 12 * 100;
  }
  function byId(id) { if (data) for (var i = 0; i < data.waters.length; i++) if (data.waters[i].id === id) return data.waters[i]; return null; }
  function runById(w, id) { for (var i = 0; i < w.runs.length; i++) if (w.runs[i].id === id) return w.runs[i]; return null; }

  function runParity(r) { return r.year_parity || (r.odd_years_only ? "odd" : "any"); }
  function yearOff(r, y) {
    var p = runParity(r);
    return (p === "odd" && y % 2 === 0) || (p === "even" && y % 2 === 1);
  }
  // Runs in now for one water (odd/even-year runs drop out in off years).
  function inNow(w) {
    var n = pacificNow();
    return w.runs.filter(function (r) { return strengthIn(r, n.m) > 0 && !yearOff(r, n.y); })
      .map(function (r) { return { run: r, s: strengthIn(r, n.m) }; })
      .sort(function (a, b) { return b.s - a.s; });
  }
  function hasPick(w) { return w.species.some(function (s) { return filter.indexOf(s) >= 0; }); }
  function useFilter(w) { return filter.length > 0 && hasPick(w); }
  function pickNames() { return filter.map(function (id) { return SP[id] ? SP[id].name.toLowerCase() : id; }).join(" or "); }

  // ---- calendar markup (same classes and math as runs.js) ----
  function segments(run) {
    var out = [], cur = null;
    for (var m = 1; m <= 12; m++) {
      var s = strengthIn(run, m);
      if (s && cur && cur.end === m - 1) { cur.end = m; cur.s.push(s); }
      else if (s) { cur = { start: m, end: m, s: [s] }; out.push(cur); }
    }
    if (out.length > 1 && out[0].start === 1 && out[out.length - 1].end === 12) { out[0].wl = true; out[out.length - 1].wr = true; }
    return out;
  }
  function barStyle(seg, color) {
    var n = seg.s.length, stops = seg.s.map(function (s, i) {
      return "rgba(" + rgb(color) + "," + OP[s] + ") " + ((i + 0.5) / n * 100).toFixed(1) + "%";
    });
    if (n === 1) stops = [stops[0].replace(/ [\d.]+%$/, " 0%"), stops[0].replace(/ [\d.]+%$/, " 100%")];
    return "left:" + ((seg.start - 1) / 12 * 100).toFixed(3) + "%;width:" + (n / 12 * 100).toFixed(3) + "%;background:linear-gradient(90deg," + stops.join(",") + ")";
  }
  function lanesHTML(w, ids) {
    var curYear = pacificNow().y, k = 0;
    return SPECIES.filter(function (sp) { return ids.indexOf(sp.id) >= 0; }).map(function (sp) {
      var runs = w.runs.filter(function (r) { return r.species === sp.id; });
      return '<div class="rc-lane" style="--c:' + sp.color + '">' +
        '<div class="rc-sp"><i></i><b>' + esc(sp.name) + "</b><span>" + esc(sp.also) + "</span></div>" +
        runs.map(function (r) {
          var off = yearOff(r, curYear), isOdd = runParity(r) === "odd";
          return '<div class="rc-row' + (off ? " off" : "") + '">' +
            '<button type="button" class="rc-name" data-wrun="' + esc(r.id) + '"><span>' + esc(r.name) + "</span>" + (isOdd ? '<em class="rc-odd">odd yrs</em>' : "") + "</button>" +
            '<div class="rc-track">' + segments(r).map(function (seg) {
              return '<button type="button" class="rc-bar' + (isOdd ? " odd" : "") + (seg.wl ? " wl" : "") + (seg.wr ? " wr" : "") + '" data-wrun="' + esc(r.id) + '" style="' + barStyle(seg, sp.color) + ";--i:" + (k++) + '" aria-label="' +
                esc(r.name + ", " + MON[seg.start - 1] + (seg.end > seg.start ? " to " + MON[seg.end - 1] : "")) + '"></button>';
            }).join("") + "</div></div>";
        }).join("") + "</div>";
    }).join("");
  }
  function monthsRow() {
    var n = pacificNow();
    return '<span class="rc-mgut" aria-hidden="true"></span>' + MON.map(function (m, i) { return '<span role="listitem" aria-label="' + MONTH_NAMES[i] + '" title="' + MONTH_NAMES[i] + '"' + (i === n.m - 1 ? ' class="cur"' : "") + ">" + m.charAt(0) + '<span class="rc-mrest">' + m.slice(1) + "</span></span>"; }).join("");
  }
  function todayLine() {
    var tp = todayPct();
    return '<div class="rc-todaywrap"><div class="rc-today' + (tp > 88 ? " end" : tp < 8 ? " start" : "") + '" style="left:' + tp.toFixed(2) + '%"><span>Today</span></div></div>';
  }
  function nextRunLabel(w, filtered) {
    var n = pacificNow(), runs = filtered ? w.runs.filter(function (r) { return filter.indexOf(r.species) >= 0; }) : w.runs;
    for (var off = 1; off <= 12; off++) {
      var m = ((n.m - 1 + off) % 12) + 1, y = n.y + (n.m + off > 12 ? 1 : 0);
      var hit = runs.find(function (r) { return strengthIn(r, m) > 0 && !yearOff(r, y); });
      if (hit) return "Next run: " + MON[m - 1] + " (" + hit.name + ")";
    }
    return "";
  }
  function chipsHTML(w, max) {
    var now = inNow(w), n = pacificNow();
    if (useFilter(w)) now = now.filter(function (x) { return filter.indexOf(x.run.species) >= 0; });
    if (!now.length) {
      var nxt = nextRunLabel(w, useFilter(w));
      return '<span class="rc-none">No active ' + (useFilter(w) ? esc(pickNames()) + " " : "") + "runs in " + MONTH_NAMES[n.m - 1] + (nxt ? " · " + esc(nxt) : "") + ".</span>";
    }
    var more = max && now.length > max ? now.length - max : 0;
    return now.slice(0, max || now.length).map(function (x) {
      return '<button type="button" class="rc-chip" data-wrun="' + esc(x.run.id) + '" data-water="' + esc(w.id) + '" style="--c:' + COLOR[x.run.species] + '"><i></i><span>' + esc(x.run.name) + "</span>" + (x.s === 3 ? "<b>peak</b>" : "") + "</button>";
    }).join("") + (more ? '<span class="wl-more">+' + more + "</span>" : "");
  }
  function stripHTML(run) {
    return '<div class="rs-strip" style="--c:' + COLOR[run.species] + '">' + MON.map(function (m, i) {
      return '<span class="s' + strengthIn(run, i + 1) + '"><i></i>' + m.charAt(0) + "</span>";
    }).join("") + "</div>";
  }
  function sourceTag(s) {
    if (window.SalishRecon && window.SalishRecon.sourceTag) return window.SalishRecon.sourceTag(s);
    var k = String((s && s.kind) || "").toLowerCase();
    return k === "forum" ? "Forum" : k === "guide" ? "Guide" : "Article";
  }
  function runsDetail(w, ids) {
    var order = SPECIES.map(function (x) { return x.id; });
    return w.runs.filter(function (r) { return ids.indexOf(r.species) >= 0; }).map(function (r, i) { return { r: r, i: i }; })
      .sort(function (a, b) { return order.indexOf(a.r.species) - order.indexOf(b.r.species) || a.i - b.i; }).map(function (x) {
      var r = x.r, sp = SP[r.species];
      return '<details class="wr" data-run="' + esc(r.id) + '" data-sp="' + esc(r.species) + '" style="--c:' + sp.color + '"><summary><span class="rs-sp"><i></i>' + esc(sp.name) + (r.odd_years_only ? " · odd years" : "") + "</span><b>" + esc(r.name) + "</b></summary>" +
        stripHTML(r) + (r.text ? '<p class="rs-text">' + esc(r.text) + "</p>" : "") +
        '<ul class="rs-src">' + r.sources.map(function (s) {
          return '<li><a href="' + esc(safeURL(s.url)) + '" target="_blank" rel="noopener noreferrer">' + esc(s.title) + ' ↗</a><span class="wr-stag">' + esc(sourceTag(s)) + "</span></li>";
        }).join("") + "</ul></details>";
    }).join("");
  }

  // ---- stocking match (WDFW fish plants, stocking.json) ----
  function nameKey(n) {
    return String(n || "").toUpperCase().replace(/\(.*?\)/g, " ").replace(/'/g, "").replace(/[^A-Z0-9 ]/g, " ")
      .split(/\s+/).filter(function (x) { return x && x !== "LAKE" && x !== "THE" && x !== "LK" && x !== "RESERVOIR"; }).sort().join(" ");
  }
  function countyOf(w) { var m = /([A-Z][A-Za-z ]+?) County/.exec(w.region || ""); return m ? m[1].trim().toUpperCase() : null; }
  function stockFor(w) {
    if (!stock || w.type !== "lake") return null;
    var k = nameKey(w.name), c = countyOf(w);
    var hits = stock.waters.filter(function (s) {
      return s.kind === "lake" && (s.water_id === w.id || (nameKey(s.name) === k && (!c || !s.county || s.county.toUpperCase() === c)));
    });
    if (!hits.length) return null;
    var plants = [];
    hits.forEach(function (h) { h.plants.forEach(function (p) { plants.push(p); }); });
    plants.sort(function (a, b) { return a.date < b.date ? 1 : -1; });
    return { plants: plants, report: safeURL(stock.report_url), since: stock.since };
  }
  function daysAgo(iso) {
    var t = new Date().toLocaleDateString("en-CA", { timeZone: "America/Los_Angeles" }).split("-"), p = iso.split("-");
    return Math.max(0, Math.round((Date.UTC(+t[0], +t[1] - 1, +t[2]) - Date.UTC(+p[0], +p[1] - 1, +p[2])) / 86400000));
  }
  function agoText(d) { return d === 0 ? "Today" : d === 1 ? "Yesterday" : d + " days ago"; }
  function shortDate(iso) { var p = iso.split("-"); return MON[+p[1] - 1] + " " + (+p[2]); }
  function stockHTML(w, opts) {
    var s = stockFor(w);
    if (!s) return "";
    opts = opts || {};
    return '<div class="ws">' + (opts.compact ? "" : '<p class="rs-k">Recently stocked</p>') + '<div class="ws-strip">' + s.plants.slice(0, 6).map(function (p) {
      var d = daysAgo(p.date);
      return '<div class="ws-ev' + (d <= 14 ? " fresh" : "") + '"><span class="st-ago' + (d <= 14 ? " fresh" : "") + '">' + esc(agoText(d)) + "</span><b>" + Number(p.count).toLocaleString("en-US") + "</b><small>" + esc(p.species || p.species_type) + " · " + esc(shortDate(p.date)) + "</small></div>";
    }).join("") + "</div>" +
      '<p class="ws-fine">WDFW fish plants since ' + esc(shortDate(s.since)) + " (preliminary)." + (s.report ? ' <a href="' + esc(s.report) + '" target="_blank" rel="noopener noreferrer">Stocking report ↗</a>' : "") + "</p></div>";
  }

  // One water's calendar block (embedded inside Recon Brief or stocked-lake cards).
  function calendarHTML(w, opts) {
    opts = opts || {};
    var ids = useFilter(w) ? w.species.filter(function (s) { return filter.indexOf(s) >= 0; }) : w.species.slice();
    var n = pacificNow();
    var oddRuns = w.runs.some(function (r) { return r.odd_years_only; });
    return '<div class="wc' + (opts.compact || opts.embedded ? " wc-in" : "") + '" data-water="' + esc(w.id) + '">' +
      (opts.compact && !opts.embedded ? '<p class="wc-h">Run calendar</p>' : "") +
      (opts.embedded ? "" : '<div class="rc-now wc-now"><p class="rc-nowlab">In now · ' + MONTH_NAMES[n.m - 1] + '</p><div class="rc-chips">' + chipsHTML(w) + "</div></div>") +
      (filter.length && !useFilter(w) ? '<p class="wc-nofilter">No ' + esc(pickNames()) + " runs here; showing all runs.</p>" : "") +
      '<div class="rc-cal"><div class="rc-months" role="list" aria-label="Months of the year">' + monthsRow() + '</div><div class="rc-grid"><div class="rc-gutter"></div><div class="rc-ticks" aria-hidden="true"></div></div>' +
      '<div class="rc-body"><div class="rc-lanes grow">' + lanesHTML(w, ids) + "</div>" + todayLine() + "</div></div>" +
      '<div class="rc-legend"><span><i class="l1"></i>A few</span><span><i class="l2"></i>Running</span><span><i class="l3"></i>Peak</span>' + (oddRuns ? '<span><i class="lo"></i>Odd years only</span>' : "") + "</div>" +
      (oddRuns && n.y % 2 === 0 ? '<p class="rc-oddnote"><b>Pinks skip even years.</b> Next big pink run: ' + (n.y + 1) + ".</p>" : "") +
      (opts.noStock ? "" : stockHTML(w)) +
      '<p class="rs-k">Run notes &amp; sources</p><div class="wr-list">' + runsDetail(w, ids) + "</div>" +
      (opts.embedded ? "" : '<p class="rs-warn">' + esc(w.note) + ' <a href="' + esc(safeURL(w.rules_url) || "https://wdfw.wa.gov/fishing/regulations") + '" target="_blank" rel="noopener noreferrer">WDFW rules ↗</a></p>') +
      "</div>";
  }
  function openRunIn(root, runId) {
    var d = root && root.querySelector('details[data-run="' + (window.CSS && CSS.escape ? CSS.escape(runId) : runId) + '"]');
    if (!d) return;
    d.open = true;
    d.classList.remove("flash"); void d.offsetWidth; d.classList.add("flash");
    d.scrollIntoView({ behavior: "smooth", block: "nearest" });
  }
  // Bars, names and chips inside any calendar jump to that run's notes.
  document.addEventListener("click", function (e) {
    var t = e.target.closest && e.target.closest(".wc [data-wrun]");
    if (!t) return;
    e.preventDefault();
    openRunIn(t.closest(".wc"), t.getAttribute("data-wrun"));
  });

  // ---- groups for the list ----
  var AREAS = [
    { name: "North Sound", re: /north puget|north cascades|snohomish county|whatcom|skagit/i },
    { name: "Central Sound & Seattle", re: /central puget|seattle|eastside|kitsap|king county/i },
    { name: "South Sound", re: /south puget|south sound|tacoma|pierce|thurston|olympia/i },
    { name: "Hood Canal", re: /hood canal|mason/i },
    { name: "Strait & Olympic Coast", re: /strait of juan|north coast|olympic|grays harbor|willapa|coast/i },
    { name: "Lower Columbia & Gorge", re: /lower columbia|columbia gorge/i },
    { name: "Southwest Washington", re: /southwest|cowlitz|lewis/i },
    { name: "East of the Cascades", re: /chelan|grant|columbia|yakima|okanogan|spokane|north central|northeast|central cascades|grand coulee/i }
  ];
  function areaOf(w) { for (var i = 0; i < AREAS.length; i++) if (AREAS[i].re.test(w.region)) return AREAS[i].name; return w.region || "Other"; }
  function matches(w, q) {
    if (!q) return true;
    var hay = [w.name, w.region, w.type, w.enters || ""].concat(w.species.map(function (s) { return SP[s] ? SP[s].name + " " + SP[s].also : s; }))
      .concat(w.runs.map(function (r) { return r.name; })).join(" ").toLowerCase();
    return q.toLowerCase().split(/\s+/).every(function (t) { return hay.indexOf(t) >= 0; });
  }
  function listHTML() {
    var groups = {}, order = [];
    data.waters.forEach(function (w) {
      if (!matches(w, query)) return;
      if (filter.length && !hasPick(w)) return;
      var a = areaOf(w);
      if (!groups[a]) { groups[a] = []; order.push(a); }
      groups[a].push(w);
    });
    var known = AREAS.map(function (a) { return a.name; });
    order.sort(function (a, b) { var ia = known.indexOf(a), ib = known.indexOf(b); return (ia < 0 ? 99 : ia) - (ib < 0 ? 99 : ib) || a.localeCompare(b); });
    if (!order.length) return '<div class="wl-empty"><p>No rivers or lakes match' + (query ? " “" + esc(query) + "”" : "") + (filter.length ? " with " + esc(pickNames()) : "") + '.</p><button type="button" class="wl-reset">Reset filters</button></div>';
    return order.map(function (a) {
      var ws = groups[a].sort(function (x, y) { return (x.type === y.type ? 0 : x.type === "river" ? -1 : 1) || x.name.localeCompare(y.name); });
      return '<section class="wl-group"><h3>' + esc(a) + "<span>" + ws.length + "</span></h3><ul>" + ws.map(function (w) {
        var dots = w.species.map(function (s) { return '<i style="--c:' + COLOR[s] + '" title="' + esc(SP[s] ? SP[s].name : s) + '"></i>'; }).join("");
        return '<li><div class="wl-row" data-water="' + esc(w.id) + '"><button type="button" class="wl-open" data-water="' + esc(w.id) + '" aria-label="Open ' + esc(w.name) + ' run calendar">' +
          '<span class="wl-ic ' + w.type + '" aria-hidden="true"></span><span class="wl-n"><b>' + esc(w.name) + "</b><small>" + esc(w.region) + '</small></span><span class="wl-dots" aria-hidden="true">' + dots + "</span></button>" +
          '<div class="rc-chips wl-chips">' + chipsHTML(w, 3) + "</div></div></li>";
      }).join("") + "</ul></section>";
    }).join("");
  }
  function segHTML() {
    var have = {};
    data.waters.forEach(function (w) { w.species.forEach(function (s) { have[s] = 1; }); });
    return '<button type="button" data-f="all" aria-pressed="' + !filter.length + '">All</button>' + SPECIES.filter(function (s) { return have[s.id]; }).map(function (s) {
      return '<button type="button" data-f="' + s.id + '" style="--c:' + s.color + '" aria-pressed="' + (filter.indexOf(s.id) >= 0) + '"><i></i>' + esc(s.name) + "</button>";
    }).join("");
  }

  // ---- panel ----
  function render() {
    if (!panel) return;
    var n = pacificNow(), cnt = 0;
    data.waters.forEach(function (w) { if (inNow(w).length) cnt++; });
    panel.querySelector(".wl-sum").textContent = data.waters.length + " waters · " + cnt + " with fish in now (" + MONTH_NAMES[n.m - 1] + ")";
    panel.querySelector(".rc-seg").innerHTML = segHTML();
    panel.querySelector(".wl-list").innerHTML = listHTML();
  }
  function build() {
    panel = document.createElement("section");
    panel.id = "waters";
    panel.className = "rc wl";
    panel.hidden = true;
    panel.setAttribute("role", "dialog");
    panel.setAttribute("aria-modal", "true");
    panel.setAttribute("aria-labelledby", "wlTitle");
    panel.innerHTML =
      '<div class="rc-scroll"><header class="rc-head">' +
        '<div><p class="rc-eyebrow">Freshwater · Washington</p><h2 id="wlTitle">Rivers &amp; Lakes</h2>' +
        '<p class="rc-lede">River and lake runs by month. Tap any water for its calendar and WDFW links.</p></div>' +
        '<button type="button" class="rc-x wl-close" aria-label="Close rivers and lakes">×</button></header>' +
      '<label class="wl-search"><svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="11" cy="11" r="6.5" fill="none" stroke="currentColor" stroke-width="2"/><path d="m16 16 5 5" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>' +
        '<input type="search" placeholder="Search rivers, lakes, fish…" aria-label="Search rivers and lakes" autocomplete="off"></label>' +
      '<div class="rc-seg" role="group" aria-label="Show species"></div>' +
      '<p class="wl-sum"></p><div class="wl-list"></div>' +
      '<p class="rc-warn"><b>A run being present doesn\'t mean fishing is open.</b> River and lake rules change often, sometimes mid-season. Check WDFW rules and seasons before you go: <a href="https://wdfw.wa.gov/fishing/regulations" target="_blank" rel="noopener noreferrer">WDFW regulations ↗</a>.</p>' +
      '<p class="rc-fine">Run timing combines agency pages, guides, articles and angler forums; tap any run to check its sources. Positions: WDFW lake points and USGS GNIS.</p></div>' +
      '<div class="rc-sheet wl-sheet" role="region" aria-labelledby="wsTitle" hidden></div>';
    document.body.appendChild(panel);
    var input = panel.querySelector("input");
    input.addEventListener("input", function () { query = input.value.trim(); panel.querySelector(".wl-list").innerHTML = listHTML(); });
    panel.addEventListener("click", function (e) {
      var t = e.target.closest("button,a");
      if (!t || t.tagName === "A") return;
      if (t.classList.contains("wl-close")) return close();
      if (t.classList.contains("wl-reset")) { query = ""; filter = []; input.value = ""; render(); return; }
      if (t.classList.contains("ws-close")) return closeSheet();
      if (t.classList.contains("ws-map")) return showOnMap(t.getAttribute("data-water"));
      if (t.dataset.f) { filter = t.dataset.f === "all" ? [] : [t.dataset.f]; render(); return; }
      if (t.closest(".wl-sheet")) return; // run links inside the sheet are handled by the .wc delegate
      var wid = t.getAttribute("data-water");
      if (wid) { openSheet(wid, t.getAttribute("data-wrun")); }
    });
    panel.querySelector(".rc-scroll").addEventListener("click", function (e) {
      if (panel.classList.contains("sheeted") && !e.target.closest("[data-water]")) closeSheet();
    });
  }
  function waterSources(w) {
    var out = [], seen = {};
    function push(title, url, kind) {
      var u = safeURL(url);
      var key = u || title;
      if (!key || seen[key]) return;
      seen[key] = 1;
      out.push({ title: title, url: u, kind: kind });
    }
    w.runs.forEach(function (r) {
      (r.sources || []).forEach(function (s) { push(s.title, s.url, sourceTag(s)); });
    });
    var st = stockFor(w);
    if (st && st.report) push("WDFW Fish Plants (data.wa.gov)", st.report, "WDFW");
    if (w.coords && w.coords.source) {
      var ck = /wdfw/i.test(w.coords.source) ? "WDFW" : /usgs|gnis/i.test(w.coords.source) ? "USGS" : "Agency";
      push("Position: " + w.coords.source + (w.coords.point ? " (" + w.coords.point + ")" : ""), w.coords.url, ck);
    }
    if (w.lat != null) push("USGS The National Map imagery", "https://apps.nationalmap.gov/", "USGS");
    return out;
  }
  function waterCaveat(w) {
    var note = String((w && w.note) || "").trim();
    if (!note) return "";
    var stripped = note
      .replace(/A run or bite being listed doesn't mean fishing is open\.\s*Lake rules and salmon openings change often:\s*check WDFW\.\s*/i, "")
      .replace(/A run being present doesn't mean fishing is open\.\s*River rules change often:\s*check WDFW\.\s*/i, "")
      .trim();
    return stripped;
  }
  function waterCaveatBanner(w) {
    var caveat = waterCaveat(w);
    if (!caveat) return null;
    if (/tribal|indian nation/i.test(caveat)) {
      return { title: "Tribal & access note", text: caveat, closed: false, demoteDirections: true };
    }
    if (/closed|closure|viewing/i.test(caveat)) {
      return { title: "Closure & access note", text: caveat, closed: /closed to fishing|river is closed/i.test(caveat), demoteDirections: true };
    }
    return { title: "Water note", text: caveat, closed: false, demoteDirections: false };
  }
  function syncConditionSlots() {
    document.querySelectorAll('[data-slot="now"] .cx-slot').forEach(function (slot) {
      var nowSec = slot.closest('[data-slot="now"]');
      if (nowSec && slot.children.length) nowSec.hidden = false;
    });
  }
  window.addEventListener("salish:conditions", syncConditionSlots);
  function waterReconSpec(w, opts) {
    opts = opts || {};
    var now = inNow(w), n = pacificNow(), nowSp = {};
    now.forEach(function (x) { nowSp[x.run.species] = 1; });
    var nxt = !now.length ? nextRunLabel(w, false) : "";
    var answer = now.length
      ? "In now: " + now.slice(0, 3).map(function (x) { return x.run.name + (x.s === 3 ? " (peak)" : ""); }).join(", ")
      : "No active runs in " + MONTH_NAMES[n.m - 1] + (nxt ? " · " + nxt : "");
    var st = stockFor(w), p0 = st && st.plants[0];
    // Pass {} when not stocked so recon.js keeps Slot 5 hidden and never hydrates marine creel onto freshwater.
    var stockedCreel = p0 ? {
      summary: "WDFW stocked " + Number(p0.count).toLocaleString("en-US") + " " + (p0.species || p0.species_type) + " · " + agoText(daysAgo(p0.date)) + " (" + shortDate(p0.date) + ")",
      detailsHtml: stockHTML(w, { compact: true })
    } : {};
    var species = w.species.map(function (id) {
      return { label: SP[id] ? SP[id].name : id, inSeason: !!nowSp[id], waterSp: id };
    });
    var rulesUrl = safeURL(w.rules_url) || "https://wdfw.wa.gov/fishing/regulations";
    var bannerInfo = waterCaveatBanner(w);
    var reconFacts = [];
    if (w.enters) reconFacts.push({ k: "Connects to", v: w.enters });
    if (w.type === "river" && w.coords && w.coords.point) reconFacts.push({ k: "Map point", v: w.coords.point + " (USGS GNIS)" });
    return {
      id: "water:" + w.id,
      kind: w.type === "lake" ? "lake" : "river",
      kindLabel: w.type === "lake" ? "LAKE" : "RIVER",
      demoteDirections: !!(bannerInfo && bannerInfo.demoteDirections),
      name: w.name,
      lat: w.lat != null ? w.lat : NaN,
      lon: w.lon != null ? w.lon : NaN,
      heroUrl: w.lat != null ? heroURL(w.lat, w.lon, w.type === "lake" ? 4000 : 2500) : "",
      meta: w.region || "",
      answer: answer,
      answerTone: now.length ? "active" : "",
      fish: species.length ? { species: species } : null,
      recon: reconFacts.length ? { facts: reconFacts } : null,
      stockedCreel: stockedCreel,
      when: {
        banner: bannerInfo ? { title: bannerInfo.title, text: bannerInfo.text, closed: bannerInfo.closed } : null,
        calendarHtml: calendarHTML(w, { embedded: true, noStock: true }),
        links: [{ label: "WDFW " + (w.type === "lake" ? "lake" : "river") + " rules", url: rulesUrl }]
      },
      sources: waterSources(w),
      onWire: function (cardEl) {
        var root = cardEl.querySelector("[data-recon-brief]");
        if (!root) return;
        // Inject live USGS flow / WDFW hatchery counts into Slot 2 NOW.
        var nowSec = root.querySelector('[data-slot="now"]');
        if (nowSec && !nowSec.querySelector(".cx-slot")) {
          var wrap = document.createElement("div");
          wrap.innerHTML = liveHTML(w);
          var slot = wrap.firstChild;
          if (slot) {
            nowSec.appendChild(slot);
            if (slot.children.length) nowSec.hidden = false;
          }
        }
        // Make "Connects to" tappable when SalishTap resolves a real place or embedded Marine Area.
        if (w.enters && window.SalishTap && window.SalishTap.placeTagHTML) {
          var reconLi = root.querySelector('[data-slot="recon"] .rb-list li');
          if (reconLi) {
            var linked = window.SalishTap.placeTagHTML(w.enters, { context: "water" });
            if (linked.indexOf("<button") < 0 && /Marine Area\s+\d+(?:-\d+)?/i.test(w.enters)) {
              linked = esc(w.enters).replace(/Marine Area\s+\d+(?:-\d+)?/gi, function (m) {
                return window.SalishTap.placeTagHTML(m, { context: "water" });
              });
            }
            reconLi.innerHTML = "<b>Connects to:</b> " + linked;
          }
        }
        // Make freshwater species pills open the Run months fold to that species.
        var pills = root.querySelectorAll('[data-slot="fish"] .rb-pill');
        pills.forEach(function (btn, idx) {
          var sp = species[idx];
          if (!sp || btn.hasAttribute("data-tap-species")) return;
          btn.classList.remove("static");
          btn.setAttribute("aria-label", "Show " + sp.label + " in Run months");
          btn.addEventListener("click", function () {
            var det = root.querySelector('[data-slot="when"] details.rb-fold');
            if (det) det.open = true;
            var runEl = root.querySelector('.wr[data-sp="' + sp.waterSp + '"]');
            if (runEl) openRunIn(root.querySelector(".wc"), runEl.getAttribute("data-run"));
          });
        });
        var acts = root.querySelector(".rb-acts");
        if (w.lat == null) {
          var wpBtn = root.querySelector("[data-rb-wp]");
          if (wpBtn) wpBtn.remove();
          var dirLink = acts && acts.querySelector('a.rb-btn[href*="google.com/maps/dir"]');
          if (dirLink) dirLink.remove();
          if (acts && !acts.children.length) acts.remove();
          var metaEl = root.querySelector(".rb-meta");
          if (metaEl) {
            var np = document.createElement("p");
            np.className = "ws-fine";
            np.textContent = "No map position: no single official point was found for this water, so it's listed only.";
            metaEl.insertAdjacentElement("afterend", np);
          }
        }
        if (opts.inSheet) {
          var x = root.querySelector(".rb-head-hero .x");
          if (x) {
            x.classList.add("ws-close");
            x.setAttribute("aria-label", "Close " + w.name);
            x.addEventListener("click", function (e) { e.stopPropagation(); closeSheet(); });
          }
          if (acts && w.lat != null) {
            var mb = document.createElement("button");
            mb.type = "button";
            mb.className = "rb-btn ws-map";
            mb.setAttribute("data-water", w.id);
            mb.textContent = "Show on map";
            mb.addEventListener("click", function (e) { e.stopPropagation(); showOnMap(w.id); });
            acts.insertBefore(mb, acts.firstChild);
          }
        }
        if (opts.runId) {
          var calDet = root.querySelector('[data-slot="when"] details.rb-fold');
          if (calDet) calDet.open = true;
          setTimeout(function () { openRunIn(root.querySelector(".wc"), opts.runId); }, 360);
        }
      }
    };
  }
  // conditions.js (optional): "River now" (USGS) + "Fish at the hatchery" (WDFW trap counts).
  function liveHTML(w) { var C = window.SalishConditions; return C && C.waterHTML ? C.waterHTML(w.id) : ""; }
  function openSheet(id, runId) {
    var w = byId(id);
    if (!w) return;
    if (!panel) build();
    var sheet = panel.querySelector(".wl-sheet");
    var spec = waterReconSpec(w, { inSheet: true, runId: runId });
    sheet.innerHTML = window.SalishRecon ? window.SalishRecon.render(spec) : '<button type="button" class="rc-x rs-close ws-close" aria-label="Close ' + esc(w.name) + '">×</button><h3>' + esc(w.name) + "</h3>" + calendarHTML(w);
    if (window.SalishRecon) window.SalishRecon.wire(sheet, spec);
    var h3 = sheet.querySelector("h3");
    if (h3) h3.id = "wsTitle";
    sheet.hidden = false;
    sheet.scrollTop = 0;
    requestAnimationFrame(function () { sheet.classList.add("open"); panel.classList.add("sheeted"); });
    var closeBtn = sheet.querySelector(".ws-close, .x");
    if (closeBtn) closeBtn.focus({ preventScroll: true });
  }
  function closeSheet() {
    var sheet = panel && panel.querySelector(".wl-sheet");
    if (!sheet || sheet.hidden) return false;
    sheet.classList.remove("open"); panel.classList.remove("sheeted");
    setTimeout(function () { if (!sheet.classList.contains("open")) sheet.hidden = true; }, 320);
    return true;
  }
  function open(waterId) {
    if (!data) return;
    if (!panel) build();
    if (panel.hidden) lastFocus = document.activeElement;
    render();
    panel.hidden = false;
    requestAnimationFrame(function () { requestAnimationFrame(function () { panel.classList.add("open"); }); });
    document.body.classList.add("rc-on");
    if (waterId) openSheet(waterId); else panel.querySelector(".wl-close").focus({ preventScroll: true });
  }
  function close() {
    if (!panel || panel.hidden) return;
    closeSheet();
    panel.classList.remove("open");
    if (!document.querySelector("#runs.open")) document.body.classList.remove("rc-on");
    setTimeout(function () { if (!panel.classList.contains("open")) panel.hidden = true; }, 380);
    if (lastFocus && lastFocus.focus && document.body.contains(lastFocus)) lastFocus.focus({ preventScroll: true });
  }
  // Escape closes the sheet, then the panel, before runs.js sees it.
  document.addEventListener("keydown", function (e) {
    if (e.key !== "Escape" || !panel || panel.hidden) return;
    e.stopImmediatePropagation();
    if (!closeSheet()) close();
  }, true);

  // ---- map: labeled pills + shared card ----
  function heroURL(lat, lon, half) {
    var X = lon * 20037508.34 / 180, Y = Math.log(Math.tan((90 + lat) * Math.PI / 360)) * 6378137;
    var k = 1 / Math.cos(lat * Math.PI / 180), hw = half * k, hh = half / 2 * k;
    return "https://basemap.nationalmap.gov/arcgis/rest/services/USGSImageryOnly/MapServer/export?bbox=" +
      [X - hw, Y - hh, X + hw, Y + hh].map(Math.round).join(",") + "&bboxSR=3857&imageSR=3857&size=800,400&format=jpg&f=image";
  }
  function openCard(w) {
    if (w.lat == null) return;
    if (window.SalishRecon) {
      window.SalishRecon.open(waterReconSpec(w), [w.lon, w.lat]);
      return;
    }
    if (!window.SalishOpenCard) return;
    window.SalishOpenCard('<div class="body"><h3>' + esc(w.name) + "</h3>" + calendarHTML(w, { compact: true }) + "</div>", [w.lon, w.lat]);
  }
  function showOnMap(id) {
    var w = byId(id);
    if (!w) return;
    close();
    var rc = document.querySelector("#runs.open");
    if (rc && window.SalishRuns) window.SalishRuns.close();
    setLayer(true);
    setTimeout(function () { openCard(w); }, 200);
  }
  var HUD_SEL = ".maplibregl-ctrl-bottom-left,.maplibregl-ctrl-bottom-right,.stnav,#stModes,#sheet,#layers:not([hidden]),#card.open";
  var clearanceRaf = 0, clearanceWired = false, clearanceTimer = 0;
  function pillDotCutoff() {
    var isPhone = typeof window.innerWidth === "number" && window.innerWidth < 900;
    var act = document.documentElement && document.documentElement.getAttribute ? document.documentElement.getAttribute("data-st-activity") : "";
    return (isPhone && act === "all") ? 10.2 : 8.3;
  }
  function syncZoomDots(map) {
    var m = map || window.SalishMap;
    if (!m || !markers.length || typeof m.getZoom !== "function") return;
    var compact = m.getZoom() < pillDotCutoff();
    markers.forEach(function (mk) { mk.getElement().classList.toggle("dot", compact); });
  }
  function hudRects() {
    var out = [], pad = 6;
    if (!document.querySelectorAll) return out;
    var nodes = document.querySelectorAll(HUD_SEL);
    for (var i = 0; i < nodes.length; i++) {
      var el = nodes[i];
      if (!el || el.hidden || typeof el.getBoundingClientRect !== "function") continue;
      if (typeof window.getComputedStyle === "function") {
        var st = window.getComputedStyle(el);
        if (st && (st.display === "none" || st.visibility === "hidden" || st.opacity === "0")) continue;
      }
      var r = el.getBoundingClientRect();
      if (!r || r.width <= 0 || r.height <= 0) continue;
      out.push({ left: r.left - pad, top: r.top - pad, right: r.right + pad, bottom: r.bottom + pad });
    }
    return out;
  }
  function rectsOverlap(a, b) {
    return a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;
  }
  function hitsAnyHud(r, huds) {
    for (var i = 0; i < huds.length; i++) if (rectsOverlap(r, huds[i])) return true;
    return false;
  }
  function syncPillClearance() {
    if (!markers.length) return;
    var huds = hudRects();
    var vw = typeof window.innerWidth === "number" ? window.innerWidth : 0;
    for (var i = 0; i < markers.length; i++) {
      var el = markers[i].getElement();
      if (!el || (el.style && el.style.display === "none") || typeof el.getBoundingClientRect !== "function") continue;
      el.classList.remove("hud-dot", "hud-hide");
      var r = el.getBoundingClientRect();
      if (!r || r.width <= 0 || r.height <= 0) continue;
      var clipsEdge = vw > 0 && (r.left < 6 || r.right > vw - 6);
      if (hitsAnyHud(r, huds) || clipsEdge) {
        el.classList.add("hud-dot");
        var r2 = el.getBoundingClientRect();
        if (r2 && r2.width > 0 && r2.height > 0 && hitsAnyHud(r2, huds)) {
          el.classList.add("hud-hide");
        }
      }
    }
  }
  function schedulePillClearance() {
    if (clearanceRaf) return;
    var raf = typeof requestAnimationFrame === "function" ? requestAnimationFrame : function (fn) { return setTimeout(fn, 0); };
    clearanceRaf = raf(function () {
      clearanceRaf = 0;
      syncPillClearance();
    });
  }
  function scheduleClearanceSoon() {
    clearTimeout(clearanceTimer);
    clearanceTimer = setTimeout(function () {
      syncZoomDots();
      schedulePillClearance();
    }, 80);
  }
  function wireClearanceEvents() {
    if (clearanceWired) return;
    clearanceWired = true;
    window.addEventListener("resize", function () { syncZoomDots(); schedulePillClearance(); });
    window.addEventListener("salish:activity", function () { syncZoomDots(); schedulePillClearance(); });
    document.addEventListener("transitionend", function (e) {
      var t = e && e.target;
      if (t && (t.id === "sheet" || t.id === "card" || t.id === "layers")) schedulePillClearance();
    }, true);
    document.addEventListener("click", function (e) {
      var t = e && e.target && e.target.closest && e.target.closest("#layersBtn,#layers,#card,#sheet,#stModes,.stnav");
      if (t) scheduleClearanceSoon();
    }, true);
  }
  function addMarkers(map) {
    if (markers.length || !window.maplibregl) return;
    var seen = {};
    data.waters.forEach(function (w) {
      if (w.lat == null || w.lon == null) return;
      var key = w.lat.toFixed(2) + "," + w.lon.toFixed(2), stack = seen[key] = (seen[key] || 0) + 1;
      var el = document.createElement("button");
      el.type = "button";
      el.className = "wpill " + w.type + (inNow(w).length && showNow ? " now" : "");
      el.setAttribute("data-water", w.id);
      el.setAttribute("aria-label", w.name + (w.type === "lake" ? " (lake)" : " (river)") + " run calendar");
      el.innerHTML = '<i aria-hidden="true"></i><span>' + esc(w.name) + "</span>";
      el.addEventListener("click", function (ev) { ev.stopPropagation(); openCard(w); });
      var m = new maplibregl.Marker({ element: el, anchor: "left", offset: [-8, (stack - 1) * 24] }).setLngLat([w.lon, w.lat]).addTo(map);
      markers.push(m);
    });
    var onZoom = function () { syncZoomDots(map); schedulePillClearance(); };
    map.on("zoomend", onZoom);
    map.on("moveend", schedulePillClearance);
    map.on("resize", onZoom);
    wireClearanceEvents();
    syncZoomDots(map);
    paintMarkers();
    setLayer(document.getElementById("wLayer") ? document.getElementById("wLayer").checked : false);
    schedulePillClearance();
  }
  function paintMarkers() {
    markers.forEach(function (m) {
      var el = m.getElement(), w = byId(el.getAttribute("data-water"));
      el.classList.toggle("faded", !!(w && filter.length && !hasPick(w)));
      el.classList.toggle("now", !!(w && showNow && inNow(w).length));
    });
  }
  function setLayer(on) {
    var box = document.getElementById("wLayer");
    if (box) box.checked = !!on;
    markers.forEach(function (m) { m.getElement().style.display = on ? "" : "none"; });
    if (on) { syncZoomDots(); schedulePillClearance(); }
  }

  // ---- entry points: Layers panel + Run Calendar header ----
  function addPanelEntry() {
    var lp = document.getElementById("layers");
    if (!lp || document.getElementById("wLayer")) return;
    var wrap = document.createElement("div");
    wrap.className = "w-group";
    // The count is the feed's, written in when waters.json loads (a number kept here would be a copy that drifts).
    wrap.innerHTML = '<label class="ly-row"><span class="ly-tx"><b>Rivers &amp; lakes</b><small id="wSub">WA waters · WDFW · USGS</small></span><input type="checkbox" id="wLayer" class="ly-sw" checked></label>' +
      '<button type="button" id="wListBtn" class="w-listbtn">River &amp; lake runs <span class="w-count">Open ▸</span></button>';
    if (!window.SalishLayers || !window.SalishLayers.mount("water", wrap)) lp.appendChild(wrap);
    document.getElementById("wLayer").addEventListener("change", function (e) {
      if (!e.target.checked) { setLayer(false); return; }
      if (window.SalishReady) start();
    });
    document.getElementById("wListBtn").addEventListener("click", function () {
      var lb = document.getElementById("layersBtn");
      lp.hidden = true; if (lb) lb.setAttribute("aria-expanded", "false");
      if (window.SalishFetch) window.SalishFetch.needDetails();
      ready.then(function () { open(); });
    });
  }
  function addRunsEntry() {
    var head = document.querySelector("#runs .rc-head > div");
    if (!head || head.querySelector(".rc-wbtn")) return;
    var b = document.createElement("button");
    b.type = "button";
    b.className = "rc-wbtn";
    b.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 15c2.5-2 4.5-2 7 0s4.5 2 7 0 3.5-1.5 4-1.5M3 10c2.5-2 4.5-2 7 0s4.5 2 7 0 3.5-1.5 4-1.5" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>Rivers &amp; Lakes<span>' + (data ? data.waters.length : "") + "</span>";
    b.addEventListener("click", function (e) { e.stopPropagation(); open(); });
    head.appendChild(b);
  }
  if (window.MutationObserver) new MutationObserver(function () { if (data) addRunsEntry(); }).observe(document.body, { childList: true });

  // ---- species filter shared with the rest of the app ----
  function fromDetail(d) {
    var ids = d && Array.isArray(d.ids) ? d.ids : d && d.id && d.id !== "all" ? [d.id] : [];
    return ids.filter(function (id) { return SP[id]; });
  }
  window.addEventListener("salish:innow", function (e) { showNow = !(e.detail && e.detail.on === false); paintMarkers(); });
  window.addEventListener("salish:species", function (e) {
    var d = e.detail || {}, all = Array.isArray(d.ids) ? d.ids : d.id && d.id !== "all" ? [d.id] : [];
    filter = fromDetail(d);
    // Picks that are all salt-water fish (halibut, lingcod): rivers and lakes have none of them.
    if (all.length && !filter.length) filter = all.slice();
    if (panel && !panel.hidden) {
      render();
      var sheet = panel.querySelector(".wl-sheet");
      if (sheet && !sheet.hidden) { var wc = sheet.querySelector(".wc"); if (wc) openSheet(wc.getAttribute("data-water")); }
    }
    paintMarkers();
  });

  // ---- hook for stocking.js: append a lake's calendar to its stocked-lake card ----
  function forLake(name, county) {
    if (!data) return null;
    var k = nameKey(name), c = county ? String(county).toUpperCase() : null, hits = data.waters.filter(function (w) {
      var wc = countyOf(w);
      return w.type === "lake" && nameKey(w.name) === k && (!c || !wc || wc === c);
    });
    return hits.length === 1 ? hits[0] : null;
  }
  function appendTo(cardEl, stocked) {
    if (!cardEl || !stocked) return false;
    var w = (stocked.water_id && byId(stocked.water_id)) || forLake(stocked.name, stocked.county);
    var body = cardEl.querySelector(".body");
    if (!w || !body || body.querySelector(".wc")) return false;
    var div = document.createElement("div");
    div.innerHTML = calendarHTML(w, { compact: true, noStock: true }); // the card already lists plants
    var before = body.querySelector(".wxcard") || body.querySelector(".sp") || body.querySelector(".src");
    body.insertBefore(div.firstChild, before);
    return true;
  }

  // ---- start ----
  addPanelEntry();
  var readyResolve;
  var ready = new Promise(function (resolve) { readyResolve = resolve; });
  var loading = false;
  function loadWaters() {
    if (loading) return;
    loading = true;
    var req = window.fetchOnce ? window.fetchOnce(DATA) : fetch(DATA, { cache: "no-cache" }).then(function (r) { if (!r.ok) throw new Error("HTTP " + r.status); return r.json(); });
    req.then(function (d) {
      if (!d || !Array.isArray(d.waters)) throw new Error("bad waters.json");
      data = d;
      try {
        var S = window.SalishSpecies;
        if (S && S.selectedList) { filter = S.selectedList(); showNow = S.showNow(); }
        else { var sel = S && S.selected(); if (sel && SP[sel]) filter = [sel]; }
      } catch (e) { /* species.js missing */ }
      var lb = document.getElementById("wListBtn"), sb = document.getElementById("wSub");
      if (lb) { lb.disabled = false; lb.querySelector(".w-count").textContent = d.waters.length + " ▸"; }
      if (sb) sb.textContent = d.waters.length + " WA waters · WDFW · USGS";
      addRunsEntry();
      readyResolve(d);
      return d;
    }).catch(function () {
      var lb = document.getElementById("wListBtn"), c = document.getElementById("wLayer");
      if (lb) { lb.disabled = true; lb.querySelector(".w-count").textContent = "Unavailable"; }
      if (c) { c.checked = false; c.disabled = true; }
      readyResolve(null);
    });
  }
  function loadDetails() {
    loadWaters();
    var stockReq = window.fetchOnce ? window.fetchOnce(STOCK).catch(function () { return null; }) : fetch(STOCK, { cache: "no-cache" }).then(function (r) { return r.ok ? r.json() : null; });
    stockReq.then(function (d) {
      if (d && d.status === "ok" && Array.isArray(d.waters)) stock = d;
    }).catch(function () { /* stocking strip just stays off */ });
  }
  if (window.SalishFetch) window.SalishFetch.whenDetails(loadDetails);
  else loadDetails();
  function start() {
    var box = document.getElementById("wLayer");
    if (!box || !box.checked || box.disabled) return;
    loadWaters();
    ready.then(function (d) {
      if (!d || !box.checked || !window.SalishMap) return;
      addMarkers(window.SalishMap);
      setLayer(true);
    });
  }
  if (window.SalishFetch && window.SalishFetch.afterFirstPaint) window.SalishFetch.afterFirstPaint(start);
  else if (window.SalishReady) start(); else window.addEventListener("salish:ready", start);

  window.SalishWaters = {
    ready: ready, open: open, close: close,
    openWater: function (id) { open(id); },
    openCard: function (id) { var w = byId(id); if (w) openCard(w); },
    show: function (on) {
      if (window.SalishFetch) window.SalishFetch.needDetails();
      ready.then(function () {
        if (data && window.SalishMap) addMarkers(window.SalishMap);
        setLayer(on);
      });
    },
    waters: function () { return data ? data.waters.slice() : []; },
    inNow: function (id) { var w = byId(id); return w ? inNow(w).map(function (x) { return { id: x.run.id, species: x.run.species, name: x.run.name, strength: x.s }; }) : []; },
    calendarHTML: function (id, opts) { var w = byId(id); return w ? calendarHTML(w, Object.assign({ compact: true }, opts || {})) : ""; },
    byId: byId, caveatBanner: waterCaveatBanner, syncPillClearance: syncPillClearance,
    forLake: forLake, appendTo: appendTo, colors: COLOR
  };
})();
