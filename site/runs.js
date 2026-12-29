// SalishTides run calendar: when each salmon run moves through the Strait and
// Puget Sound. Reads ./data/runs.json (built by scripts/check_runs.py), adds a
// "Runs" button to the top bar, and opens a full-screen calendar (side panel on
// desktop): one lane per species, one bar per run, bar opacity = run strength,
// a glowing "today" line, and a detail sheet with the run's path and sources.
// Exports window.SalishRuns.activeNow(dateOrMonth) for the species filter.
// Follows the app's species picks ('salish:species' {ids}): the calendar opens
// on the picked salmon (a note says so when no pick is a salmon), and the
// button's "in now" count covers only picked fish. The Layers toggle "Show
// what's running now" off ('salish:innow') hides that count.
(function () {
  "use strict";
  var SPECIES = [
    { id: "chinook", name: "Chinook", also: "king · blackmouth", color: "#F2B35B" },
    { id: "coho", name: "Coho", also: "silver", color: "#62C6EA" },
    { id: "pink", name: "Pink", also: "humpy", color: "#F38DB5" },
    { id: "chum", name: "Chum", also: "dog", color: "#A3D97E" },
    { id: "sockeye", name: "Sockeye", also: "red", color: "#F26A5E" }
  ];
  var COLOR = {}; SPECIES.forEach(function (s) { COLOR[s.id] = s.color; });
  var MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  var MONTH_NAMES = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
  var WDFW_EMERG = "https://wdfw.wa.gov/fishing/regulations/emergency-rules";
  var WDFW_PINK_URL = "https://wdfw.medium.com/its-time-to-think-pink-salmon-2fc151048c77";
  var OP = { 1: 0.38, 2: 0.68, 3: 1 };
  var data = null, filter = [], panel = null, lastFocus = null; // filter: species ids shown ([] = all)
  var picks = [], showNow = true; // the app-wide picks and in-now toggle (species.js)
  try { var S0 = window.SalishSpecies; if (S0 && S0.selectedList) { picks = S0.selectedList(); showNow = S0.showNow(); } } catch (e) { /* species.js missing */ }
  function salmonPicks() { return picks.filter(function (id) { return COLOR[id]; }); }
  function shown(id) { return !filter.length || filter.indexOf(id) >= 0; }

  function esc(s) { return String(s).replace(/[&<>"]/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]; }); }
  function pacificNow() {
    var p = new Date(window.SalishTime ? window.SalishTime.now() : Date.now()).toLocaleString("en-US", { timeZone: "America/Los_Angeles", year: "numeric", month: "numeric", day: "numeric" }).split("/");
    return { m: +p[0], d: +p[1], y: +p[2] };
  }
  function strengthIn(run, m) {
    for (var i = 0; i < run.months.length; i++) if (run.months[i].m === m) return run.months[i].s;
    return 0;
  }

  function runParity(r) { return r.year_parity || (r.odd_years_only ? "odd" : "any"); }
  function yearOff(r, y) {
    if (y == null) return false;
    var p = runParity(r);
    return (p === "odd" && y % 2 === 0) || (p === "even" && y % 2 === 1);
  }

  // Runs present in a month. Pass a Date (odd/even-year runs drop out in off years)
  // or a month number 1-12 (parity runs stay in, flagged odd_years_only / year_parity).
  function activeNow(arg) {
    if (!data) return [];
    var m, y = null;
    if (arg == null) { var n = pacificNow(); m = n.m; y = n.y; }
    else if (arg instanceof Date) { var pa = arg.toLocaleString("en-US", { timeZone: "America/Los_Angeles", year: "numeric", month: "numeric" }).split("/"); m = +pa[0]; y = +pa[1]; }
    else m = +arg;
    return data.runs.filter(function (r) {
      return strengthIn(r, m) > 0 && !yearOff(r, y);
    }).map(function (r) {
      return { id: r.id, species: r.species, name: r.name, strength: strengthIn(r, m), odd_years_only: runParity(r) === "odd", year_parity: runParity(r), units: r.units || [], color: COLOR[r.species] };
    }).sort(function (a, b) { return b.strength - a.strength; });
  }

  function maLabel(run) {
    var seen = {}, list = [];
    (run.units || []).forEach(function (u) {
      var m = String(u).match(/^ma:([\d-]+)/i);
      if (m && !seen[m[1]]) { seen[m[1]] = 1; list.push(m[1]); }
    });
    if (!list.length) return "";
    list.sort(function (a, b) {
      var ap = a.split("-"), bp = b.split("-");
      return (+ap[0] - +bp[0]) || ((+ap[1] || 0) - (+bp[1] || 0));
    });
    return "MA " + list.join(", ");
  }
  function pinkSourceUrl() {
    if (data && Array.isArray(data.runs)) {
      for (var i = 0; i < data.runs.length; i++) {
        var r = data.runs[i];
        if (r.species !== "pink" || !Array.isArray(r.sources)) continue;
        for (var j = 0; j < r.sources.length; j++) {
          var s = r.sources[j];
          if (s && s.kind === "agency" && /wdfw\./i.test(s.url || "")) return s.url;
        }
      }
    }
    return WDFW_PINK_URL;
  }

  // Runs not active in the given month/year, ordered by soonest sourced month.
  function upcomingRuns(arg, limit) {
    if (!data) return [];
    var m0, y0;
    if (arg == null) { var n = pacificNow(); m0 = n.m; y0 = n.y; }
    else if (arg instanceof Date) { var pa = arg.toLocaleString("en-US", { timeZone: "America/Los_Angeles", year: "numeric", month: "numeric" }).split("/"); m0 = +pa[0]; y0 = +pa[1]; }
    else { m0 = +arg; y0 = pacificNow().y; }
    var out = [];
    data.runs.forEach(function (r) {
      if (strengthIn(r, m0) > 0 && !yearOff(r, y0)) return;
      for (var step = 1; step <= 24; step++) {
        var idx = (m0 - 1) + step, m = (idx % 12) + 1, y = y0 + Math.floor(idx / 12);
        var s = strengthIn(r, m);
        if (s > 0 && !yearOff(r, y)) {
          out.push({ id: r.id, species: r.species, name: r.name, month: m, year: y, step: step, strength: s, odd_years_only: runParity(r) === "odd", year_parity: runParity(r), units: r.units || [], color: COLOR[r.species] });
          break;
        }
      }
    });
    out.sort(function (a, b) { return a.step - b.step || b.strength - a.strength; });
    return limit ? out.slice(0, limit) : out;
  }

  // ---- calendar markup ----
  function segments(run) {
    // Group consecutive months into bars; each bar carries per-month strengths.
    var out = [], cur = null;
    for (var m = 1; m <= 12; m++) {
      var s = strengthIn(run, m);
      if (s && cur && cur.end === m - 1) { cur.end = m; cur.s.push(s); }
      else if (s) { cur = { start: m, end: m, s: [s] }; out.push(cur); }
    }
    // A run that spans New Year (Oct–Apr) draws as two bars; square off the
    // edges that touch the year boundary so it reads as one continuous run.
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
  function rgb(hex) { var v = parseInt(hex.slice(1), 16); return [(v >> 16) & 255, (v >> 8) & 255, v & 255].join(","); }
  function todayPct() {
    var n = pacificNow(), dim = new Date(n.y, n.m, 0).getDate();
    return ((n.m - 1) + (n.d - 0.5) / dim) / 12 * 100;
  }

  function lanesHTML() {
    var now = pacificNow(), k = 0;
    return SPECIES.filter(function (sp) { return shown(sp.id); }).map(function (sp) {
      var runs = data.runs.filter(function (r) { return r.species === sp.id; });
      return '<div class="rc-lane" style="--c:' + sp.color + '">' +
        '<div class="rc-sp"><i></i><b>' + esc(sp.name) + "</b><span>" + esc(sp.also) + "</span></div>" +
        runs.map(function (r) {
          var off = yearOff(r, now.y), isOdd = runParity(r) === "odd", ma = maLabel(r), rUrl = rulesUrlForRun(r);
          return '<div class="rc-row' + (off ? " off" : "") + '">' +
            '<button class="rc-name" data-run="' + esc(r.id) + '"><span>' + esc(r.name) + "</span>" + (isOdd ? '<em class="rc-odd">odd yrs</em>' : "") + "</button>" +
            '<div class="rc-track">' + segments(r).map(function (seg) {
              return '<button class="rc-bar' + (isOdd ? " odd" : "") + (seg.wl ? " wl" : "") + (seg.wr ? " wr" : "") + '" data-run="' + esc(r.id) + '" style="' + barStyle(seg, sp.color) + ";--i:" + (k++) + '" aria-label="' +
                esc(r.name + ", " + MON[seg.start - 1] + (seg.end > seg.start ? " to " + MON[seg.end - 1] : "") + (isOdd ? ", odd years only" : "")) + '"></button>';
            }).join("") + "</div>" +
            '<div class="rc-rowmeta">' + (ma ? '<span class="rc-ma">' + esc(ma) + "</span>" : "") +
              '<a class="rc-rlink" href="' + esc(rUrl) + '" target="_blank" rel="noopener noreferrer">WDFW rules ↗</a>' +
              '<a class="rc-rlink" href="' + WDFW_EMERG + '" target="_blank" rel="noopener noreferrer">Emergency rules ↗</a>' +
            "</div></div>";
        }).join("") + "</div>";
    }).join("");
  }

  function nowChips() {
    var n = pacificNow(), list = activeNow(new Date(Date.UTC(n.y, n.m - 1, n.d, 20))).filter(function (r) { return shown(r.species); }); // ~noon Pacific
    if (!list.length) {
      var spName = filter.length === 1 ? (SPECIES.filter(function (s) { return s.id === filter[0]; })[0] || {}).name : "";
      var next = nextActiveMonth(n.m, n.y);
      var msg = "No " + (spName ? esc(spName) + " " : "") + "runs in " + MONTH_NAMES[n.m - 1] + ".";
      var acts = (next ? '<button type="button" class="rc-act" data-jump-m="' + next.m + '" data-jump-y="' + next.y + '">Jump to ' + MON[next.m - 1] + (next.y !== n.y ? " " + next.y : "") + " ▸</button>" : "") +
        (filter.length ? '<button type="button" class="rc-act ghost" data-f="all">Show all</button>' : "");
      return '<div class="rc-empty"><span class="rc-none">' + msg + "</span>" + (acts ? '<div class="rc-empty-acts">' + acts + "</div>" : "") + "</div>";
    }
    return list.map(function (r) {
      var ma = maLabel(r);
      return '<button class="rc-chip" data-run="' + esc(r.id) + '" style="--c:' + r.color + '"><i></i><span>' + esc(r.name) + "</span>" +
        (r.strength === 3 ? "<b>peak</b>" : "") +
        (ma ? '<span class="rc-ma">' + esc(ma) + "</span>" : "") + "</button>";
    }).join("");
  }

  function nextChips() {
    var n = pacificNow(), list = upcomingRuns(new Date(Date.UTC(n.y, n.m - 1, n.d, 20))).filter(function (r) { return shown(r.species); }).slice(0, 4);
    if (!list.length) return "";
    return list.map(function (r) {
      var ma = maLabel(r), when = MON[r.month - 1] + (r.year !== n.y ? " " + r.year : "");
      return '<button class="rc-chip rc-chip-next" data-run="' + esc(r.id) + '" style="--c:' + r.color + '"><i></i><span>' + esc(r.name) + "</span>" +
        '<span class="rc-when">' + esc(when) + "</span>" +
        (ma ? '<span class="rc-ma">' + esc(ma) + "</span>" : "") + "</button>";
    }).join("");
  }

  function nextActiveMonth(fromM, fromY) {
    if (!data) return null;
    for (var step = 1; step <= 24; step++) {
      var idx = (fromM - 1) + step;
      var m = (idx % 12) + 1;
      var y = fromY + Math.floor(idx / 12);
      var has = data.runs.some(function (r) { return shown(r.species) && strengthIn(r, m) > 0 && !yearOff(r, y); });
      if (has) return { m: m, y: y };
    }
    return null;
  }

  function realNow() {
    var p = new Date().toLocaleString("en-US", { timeZone: "America/Los_Angeles", year: "numeric", month: "numeric", day: "numeric" }).split("/");
    return { m: +p[0], d: +p[1], y: +p[2] };
  }

  function render() {
    var n = pacificNow(), rn = realNow(), nextOdd = n.y % 2 ? n.y : n.y + 1;
    var viewing = !!(window.SalishTime && !window.SalishTime.live());
    var nowBox = panel.querySelector(".rc-now");
    nowBox.classList.toggle("viewing", viewing);
    panel.querySelector(".rc-nowlab").textContent = (viewing ? "Viewing · " : "Running now · ") + MONTH_NAMES[n.m - 1] + (viewing ? " " + n.y : "");
    var nowActs = panel.querySelector(".rc-nowacts");
    if (nowActs) {
      nowActs.innerHTML = viewing
        ? '<button type="button" class="rc-act" data-map-view="1">See on map ▸</button><button type="button" class="rc-act ghost" data-today="1">Today</button>'
        : '<button type="button" class="rc-act ghost" data-hot-view="1">What\'s hot ▸</button>';
      nowActs.hidden = false;
    }
    panel.querySelector(".rc-chips").innerHTML = nowChips();
    var nextWrap = panel.querySelector(".rc-next"), nextHtml = nextChips();
    if (nextWrap) {
      nextWrap.hidden = !nextHtml;
      nextWrap.querySelector(".rc-nextchips").innerHTML = nextHtml;
    }
    var oddNote = panel.querySelector(".rc-oddnote");
    oddNote.hidden = !shown("pink");
    var pinkUrl = pinkSourceUrl();
    oddNote.innerHTML = n.y % 2
      ? "<b>Pink salmon: odd-year run.</b> " + n.y + ' is an odd year — pink salmon return this summer. <a href="' + esc(pinkUrl) + '" target="_blank" rel="noopener noreferrer">WDFW source ↗</a>'
      : "<b>Pink salmon: odd-year run.</b> None expected in " + n.y + "; return in " + nextOdd + '. <a href="' + esc(pinkUrl) + '" target="_blank" rel="noopener noreferrer">WDFW source ↗</a>';
    var oddLeg = panel.querySelector(".rc-leg-odd");
    if (oddLeg) oddLeg.hidden = !shown("pink");
    panel.querySelector(".rc-months").innerHTML = '<span class="rc-mgut" aria-hidden="true"></span>' + MON.map(function (m, i) {
      // Each month is a button: it jumps the app's time machine to the 15th (today.js).
      var isCur = i === n.m - 1;
      var isReal = viewing && i === rn.m - 1;
      var cls = (isCur ? "cur" : "") + (isReal ? (isCur ? " " : "") + "real-now" : "");
      return '<button type="button" data-mon="' + (i + 1) + '" aria-pressed="' + String(isCur) + '" aria-label="View ' + MONTH_NAMES[i] + '"' + (cls ? ' class="' + cls + '"' : "") + ">" + m.charAt(0) + '<span class="rc-mrest">' + m.slice(1) + "</span></button>";
    }).join("");
    syncCalLayout();
    var grid = panel.querySelector(".rc-lanes");
    grid.innerHTML = lanesHTML();
    grid.classList.remove("grow"); void grid.offsetWidth; grid.classList.add("grow");
    var tp = todayPct(), tl = panel.querySelector(".rc-today");
    tl.style.left = tp.toFixed(2) + "%";
    tl.querySelector("span").textContent = viewing ? "Viewing" : "Today";
    tl.classList.toggle("end", tp > 88);
    tl.classList.toggle("start", tp < 8);
    var note = panel.querySelector(".rc-picknote"), sp = salmonPicks();
    if (filter.length) {
      note.hidden = false;
      note.innerHTML = '<span>Filtered to your drawer picks.</span> <button type="button" class="rc-act ghost" data-f="all">Show all</button>';
    } else if (picks.length && !sp.length) {
      note.hidden = false;
      note.textContent = "Your picks aren't salmon, so every run is shown.";
    } else {
      note.hidden = true;
    }
  }

  // ---- run detail sheet ----
  function monthStrip(run) {
    var curM = pacificNow().m;
    return '<div class="rs-strip" style="--c:' + COLOR[run.species] + '">' + MON.map(function (m, i) {
      var s = strengthIn(run, i + 1), cur = (i + 1 === curM) ? " cur" : "";
      if (s > 0) {
        return '<button type="button" class="tap-mon s' + s + cur + '" data-tap-month="' + (i + 1) + '" aria-label="Set day to ' + MONTH_NAMES[i] + ' 15"><i></i><span>' + m.charAt(0) + "</span></button>";
      }
      return '<span class="s0' + cur + '"><i></i><span>' + m.charAt(0) + "</span></span>";
    }).join("") + "</div>";
  }
  var activeRunId = null, spotGeneration = 0;
  function namedSpots(r, sheet) {
    var slot = sheet.querySelector("[data-run-spots]"), H = window.SalishHotspots;
    var generation = ++spotGeneration, pick = 0;
    if (!slot || !H || !H.load || !H.runTargets || !H.open) return;
    function current() {
      return generation === spotGeneration && activeRunId === r.id && slot.isConnected && !sheet.hidden;
    }
    H.load().then(function () {
      if (!current()) return;
      var targets = H.runTargets(r);
      if (!targets.length) return;
      slot.innerHTML = '<h4 class="rb-tag">Named Spots</h4>' +
        '<p class="rb-meta">Surveyed bottom contours in feet below MLLW. Check the chart and current tide.</p>';
      targets.forEach(function (spot) {
        var row = document.createElement("div"), button = document.createElement("button");
        row.className = "rs-target";
        var note = document.createElement("strong");
        note.textContent = spot.name + " · MA " + spot.area + " · " + spot.range.join("–") + " ft MLLW";
        row.appendChild(note);
        button.type = "button"; button.className = "rc-act ghost";
        button.textContent = "Highlight Target Depth Contours";
        button.setAttribute("aria-label", button.textContent + " at " + spot.name);
        button.addEventListener("click", function () {
          if (!current()) return;
          var choice = ++pick;
          function wanted() { return current() && choice === pick; }
          H.open(spot.id, wanted, r).then(function (shown) {
            if (!wanted()) return;
            if (shown) close();
            else slot.querySelector("[role=status]").textContent = "Contour preview unavailable. Try again when the map is ready.";
          });
        });
        row.appendChild(button);
        slot.appendChild(row);
      });
      var status = document.createElement("p");
      status.setAttribute("role", "status");
      slot.appendChild(status);
      slot.hidden = false;
    }).catch(function () { /* Sourced run details remain available offline. */ });
  }
  window.addEventListener("salish:hotspots-ready", function () {
    if (!activeRunId || !panel || panel.hidden || !data) return;
    var run = data.runs.find(function (r) { return r.id === activeRunId; });
    if (run) namedSpots(run, panel.querySelector(".rc-sheet"));
  });
  function renderWhereTags(r) {
    var T = window.SalishTap;
    if (!T || !T.placeTagHTML) {
      return r.where.map(function (w) { return "<span>" + esc(w) + "</span>"; }).join("");
    }
    return r.where.map(function (w) {
      return T.placeTagHTML(w, { context: "run", runId: r.id });
    }).join("");
  }
  function rulesUrlForRun(r) {
    var T = window.SalishTap;
    if (T && T.wdfwRuleUrl && Array.isArray(r.units) && r.units.length === 1) {
      return T.wdfwRuleUrl(r.units[0]);
    }
    return data.rules_url;
  }
  function openRun(id) {
    var r = data && data.runs.filter(function (x) { return x.id === id; })[0];
    if (!r) return;
    if (!panel || panel.hidden) open();
    activeRunId = id;
    var sp = SPECIES.filter(function (s) { return s.id === r.species; })[0];
    var steps = r.path.split(/\s*→\s*/);
    var sheet = panel.querySelector(".rc-sheet");
    var T = window.SalishTap;
    var spHTML = T && T.speciesChipHTML
      ? T.speciesChipHTML(r.species, sp.name, r.odd_years_only ? " · odd years only" : "")
      : '<span class="rs-sp"><i></i>' + esc(sp.name) + (r.odd_years_only ? " · odd years only" : "") + "</span>";
    var rUrl = rulesUrlForRun(r);
    var depthNote = window.SalishSpecies && window.SalishSpecies.depthSummary ? window.SalishSpecies.depthSummary(r.species) : "";
    sheet.style.setProperty("--c", sp.color);
    sheet.innerHTML = '<div class="grip" aria-hidden="true"></div>' +
      '<button class="rc-x rs-close" aria-label="Close run details">×</button>' +
      '<div class="rb-tier1">' + spHTML +
      '<h3 id="rsTitle">' + esc(r.name) + "</h3>" +
      (depthNote ? '<p class="rb-meta">Depth · ' + esc(depthNote) + "</p>" : "") + "</div>" +
      '<div class="rb-slot"><h4 class="rb-tag">12-month run<span>Tap a month</span></h4>' + monthStrip(r) + "</div>" +
      '<div class="rb-slot"><h4 class="rb-tag">Overview</h4><p class="rs-text">' + esc(r.text) + "</p></div>" +
      '<div class="rb-slot"><h4 class="rb-tag">' + (steps.length > 1 ? "The route" : "How it moves") + "</h4>" +
      (steps.length > 1 ? '<ol class="rs-path">' + steps.map(function (s, i) { return '<li style="--i:' + i + '">' + esc(s) + "</li>"; }).join("") + "</ol>" : '<p class="rs-move">' + esc(r.path) + "</p>") + "</div>" +
      '<div class="rb-slot"><h4 class="rb-tag">Where</h4><div class="rs-where">' + renderWhereTags(r) + "</div></div>" +
      '<div class="rb-slot" data-run-spots hidden></div>' +
      '<div class="rb-slot"><h4 class="rb-tag">When &amp; go</h4>' +
      '<div class="rb-banner"><b>Check WDFW before you fish</b>' + esc(data.note) + "</div>" +
      '<div class="rb-links"><a class="rb-link" href="' + esc(rUrl) + '" target="_blank" rel="noopener noreferrer">WDFW rules ↗</a>' +
      '<a class="rb-link" href="' + WDFW_EMERG + '" target="_blank" rel="noopener noreferrer">Emergency rules ↗</a></div></div>' +
      '<details class="rs-srcbox" data-sources><summary>Sources (' + r.sources.length + ')</summary><ul class="rs-src">' + r.sources.map(function (s) {
        var tag = window.SalishRecon && window.SalishRecon.sourceTag ? window.SalishRecon.sourceTag(s) : (s.kind === "forum" ? "Forum" : s.kind);
        return '<li><a href="' + esc(s.url) + '" target="_blank" rel="noopener noreferrer">' + esc(s.title) + " ↗</a><span>" + esc(tag) + "</span></li>";
      }).join("") + "</ul></details>" +
      '<p class="rb-safe">Planning only — not for navigation.</p>';
    sheet.hidden = false;
    namedSpots(r, sheet);
    sheet.scrollTop = 0;
    requestAnimationFrame(function () { sheet.classList.add("open"); panel.classList.add("sheeted"); });
    sheet.querySelector(".rs-close").focus({ preventScroll: true });
  }
  window.addEventListener("salish:tap-ready", function () {
    if (panel && !panel.hidden && activeRunId) {
      var sheet = panel.querySelector(".rc-sheet");
      var wEl = sheet && !sheet.hidden && sheet.querySelector(".rs-where");
      var r = data && data.runs.filter(function (x) { return x.id === activeRunId; })[0];
      if (wEl && r) wEl.innerHTML = renderWhereTags(r);
    }
  });
  function closeRun() {
    var sheet = panel.querySelector(".rc-sheet");
    if (sheet.hidden) return false;
    activeRunId = null;
    ++spotGeneration;
    sheet.classList.remove("open"); panel.classList.remove("sheeted");
    setTimeout(function () { if (!sheet.classList.contains("open")) sheet.hidden = true; }, 320);
    return true;
  }

  // Month tapped: view the 15th at noon of that month's next occurrence (this
  // month counts as now), so date-based layers (runs, chips) follow it.
  function jumpTo(mon, year) {
    var T = window.SalishTime;
    if (!T) return;
    var r = T.pt(Date.now()), y = year != null ? +year : (mon < r.m ? r.y + 1 : r.y);
    T.set(mon === r.m && y === r.y ? null : T.fromPT(y, mon, 15, 12, 0));
  }

  function openHotFromRuns() {
    close();
    var sheet = document.getElementById("sheet");
    if (!sheet) return;
    if (window.innerWidth < 900) {
      sheet.classList.remove("dim");
      sheet.classList.add("open");
    } else if (sheet.classList.contains("desk-collapsed")) {
      var tog = document.getElementById("hotToggle");
      if (tog) tog.click();
    }
  }

  function showMonthOnMap() {
    var phone = window.innerWidth < 900;
    if (phone) {
      close();
      if (window.SalishTap && window.SalishTap.showBack) {
        window.SalishTap.showBack("Runs", function () { open(); });
      }
    }
    var sheet = document.getElementById("sheet");
    if (sheet) {
      if (phone) {
        sheet.classList.remove("dim");
      } else if (sheet.classList.contains("desk-collapsed")) {
        var tog = document.getElementById("hotToggle");
        if (tog) tog.click();
      }
    }
  }

  function syncCalLayout() {
    var cal = panel && panel.querySelector(".rc-cal");
    if (!cal) return;
    var w = cal.clientWidth;
    cal.classList.toggle("rc-narrow", w > 0 && w < 500);
  }

  // ---- panel ----
  function build() {
    panel = document.createElement("section");
    panel.id = "runs";
    panel.className = "rc";
    panel.hidden = true;
    panel.setAttribute("role", "dialog");
    panel.setAttribute("aria-modal", "true");
    panel.setAttribute("aria-labelledby", "rcTitle");
    panel.innerHTML =
      '<div class="rc-scroll"><div class="rc-head">' +
        '<div><p class="rc-eyebrow">Puget Sound · Strait</p><h2 id="rcTitle">Salmon run calendar</h2>' +
        '<p class="rc-lede">Tap a month to preview the map, or tap any run for route and rules.</p></div>' +
        '<button class="rc-x rc-close" aria-label="Close run calendar">×</button></div>' +
      '<div class="rc-now"><div class="rc-nowtop"><p class="rc-nowlab"></p><div class="rc-nowacts" hidden></div></div><div class="rc-chips"></div>' +
        '<div class="rc-next" hidden><p class="rc-nextlab">Next</p><div class="rc-chips rc-nextchips"></div></div></div>' +
      '<p class="rc-picknote" hidden></p>' +
      '<p class="rc-oddnote"></p>' +
      '<div class="rc-legend" aria-label="Bar strength key"><span><i class="l1"></i>A few</span><span><i class="l2"></i>Running</span><span><i class="l3"></i>Peak</span><span class="rc-leg-odd"><i class="lo"></i>Odd yrs</span></div>' +
      '<div class="rc-cal"><div class="rc-months" role="group" aria-label="Jump to a month"></div><div class="rc-grid"><div class="rc-gutter"></div><div class="rc-ticks" aria-hidden="true"></div></div>' +
        '<div class="rc-body"><div class="rc-lanes"></div><div class="rc-todaywrap"><div class="rc-today"><span>Today</span></div></div></div></div>' +
      '<p class="rc-warn"><b>Presence doesn\'t mean fishing is open.</b> <a href="https://wdfw.wa.gov/fishing/regulations" target="_blank" rel="noopener noreferrer">WDFW rules ↗</a> · <a href="' + WDFW_EMERG + '" target="_blank" rel="noopener noreferrer">Emergency rules ↗</a></p>' +
      '<p class="rc-fine">Planning only — not for navigation. Tap any run for route, timing and Sources (N).</p></div>' +
      '<div class="rc-sheet" role="region" aria-labelledby="rsTitle" hidden></div>';
    document.body.appendChild(panel);
    if (window.SalishPanels && window.SalishPanels.attach) window.SalishPanels.attach(panel, "runs");
    if (window.ResizeObserver) {
      var calEl = panel.querySelector(".rc-cal");
      if (calEl) new ResizeObserver(syncCalLayout).observe(calEl);
    }
    window.addEventListener("resize", syncCalLayout);

    panel.addEventListener("click", function (e) {
      var t = e.target.closest("button,a");
      if (!t || t.tagName === "A") return;
      if (t.classList.contains("rc-close")) return close();
      if (t.classList.contains("rs-close")) return closeRun();
      if (t.dataset.today) { if (window.SalishTime) window.SalishTime.set(null); return; }
      if (t.dataset.hotView) return openHotFromRuns();
      if (t.dataset.mapView) return showMonthOnMap();
      if (t.dataset.jumpM) return jumpTo(+t.dataset.jumpM, t.dataset.jumpY ? +t.dataset.jumpY : null);
      if (t.dataset.mon) return jumpTo(+t.dataset.mon);
      if (t.dataset.f) { filter = t.dataset.f === "all" ? [] : [t.dataset.f]; closeRun(); return render(); }
      if (t.dataset.run) return openRun(t.dataset.run);
    });
    panel.querySelector(".rc-scroll").addEventListener("click", function (e) {
      if (panel.classList.contains("sheeted") && !e.target.closest("[data-run]")) closeRun();
    });
    document.addEventListener("keydown", function (e) {
      if (e.key !== "Escape" || panel.hidden) return;
      if (!closeRun()) close();
    });
  }

  function open(speciesId) {
    if (!data) return;
    if (!panel) build();
    filter = speciesId && COLOR[speciesId] ? [speciesId] : salmonPicks(); // open on requested species or app's picks
    lastFocus = document.activeElement;
    render();
    panel.hidden = false;
    requestAnimationFrame(function () { requestAnimationFrame(function () {
      panel.classList.add("open");
      syncCalLayout();
    }); });
    btn.setAttribute("aria-expanded", "true");
    document.body.classList.add("rc-on");
    panel.querySelector(".rc-close").focus({ preventScroll: true });
  }
  function close() {
    if (!panel || panel.hidden) return;
    closeRun();
    panel.classList.remove("open");
    btn.setAttribute("aria-expanded", "false");
    document.body.classList.remove("rc-on");
    setTimeout(function () { if (!panel.classList.contains("open")) panel.hidden = true; }, 380);
    if (lastFocus && lastFocus.focus) lastFocus.focus({ preventScroll: true });
  }

  // ---- top-bar entry ----
  var btn = document.getElementById("runsBtn");
  if (!btn) {
    btn = document.createElement("button");
    btn.id = "runsBtn";
    btn.className = "btn rc-btn";
    btn.type = "button";
    btn.setAttribute("aria-expanded", "false");
    btn.setAttribute("aria-controls", "runs");
    btn.setAttribute("title", "Salmon run calendar");
    btn.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="5" width="18" height="15" rx="3"/><path d="M3 10h18M8 3v4M16 3v4"/><path d="M7 14h6" stroke="#F2B35B" stroke-width="2.4"/></svg><span>Runs</span><b class="rc-dot" hidden></b>';
    var bar = document.querySelector(".bar"), first = bar && bar.querySelector(".btn");
    if (first) first.parentNode.insertBefore(btn, first);
    else if (bar) bar.appendChild(btn);
  }
  btn.addEventListener("click", function () {
    if (panel && !panel.hidden) { close(); return; }
    if (!data && runsFailed) { loadRuns().then(function (d) { if (d) open(); }); return; }
    open();
  });

  var readyResolve, runsFailed = false;
  var ready = new Promise(function (resolve) { readyResolve = resolve; });
  function loadRuns() {
    runsFailed = false;
    return (window.fetchOnce ? window.fetchOnce("./data/runs.json") : fetch("./data/runs.json", { cache: "no-cache" }).then(function (r) {
      if (!r.ok) throw new Error("HTTP " + r.status);
      return r.json();
    })).then(function (d) {
      data = d;
      btn.disabled = false;
      btn.title = "Salmon run calendar";
      badge();
      document.dispatchEvent(new CustomEvent("salishruns:ready", { detail: { count: d.runs.length } }));
      readyResolve(d);
      return d;
    }).catch(function () { runsFailed = true; btn.title = "Run calendar unavailable right now — tap to retry"; readyResolve(null); return null; });
  }
  window.addEventListener("salish:online", function () { if (runsFailed && !data) loadRuns(); });
  if (window.SalishFetch && window.SalishFetch.afterFirstPaint) window.SalishFetch.afterFirstPaint(loadRuns);
  else loadRuns();

  // Time machine: keep the calendar, "in now" chips and the button count in step.
  if (window.SalishTime) window.SalishTime.onChange(function () {
    if (panel && !panel.hidden) render();
    badge();
  });
  // "In now" count on the button: picked fish only; hidden when the in-now toggle is off.
  function badge() {
    if (!data) return;
    var dot = btn.querySelector(".rc-dot"), n = activeNow().filter(function (r) { return !picks.length || picks.indexOf(r.species) >= 0; }).length;
    dot.hidden = !(n && showNow); dot.textContent = n;
    btn.setAttribute("aria-label", "Run calendar" + (n && showNow ? ", " + n + " runs in now" : ""));
  }
  window.addEventListener("salish:species", function (e) {
    var d = e.detail || {};
    picks = Array.isArray(d.ids) ? d.ids.slice() : d.id && d.id !== "all" ? [d.id] : [];
    badge();
    if (panel && !panel.hidden) { filter = salmonPicks(); closeRun(); render(); }
  });
  window.addEventListener("salish:innow", function (e) { showNow = !(e.detail && e.detail.on === false); badge(); });

  window.SalishRuns = {
    ready: ready,
    activeNow: activeNow,
    upcomingRuns: upcomingRuns,
    runs: function () { return data ? data.runs.slice() : []; },
    colors: COLOR,
    open: open,
    close: close,
    openRun: function (id) { open(); openRun(id); }
  };
})();
