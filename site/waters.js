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
  // Exact mirror of supported freshwater non-knot lessons in ./data/rigs.json (water[0] !== "salt").
  // Used for synchronous/cold card renders and VM tests; refreshed from SalishRigs.load() when available.
  var FRESHWATER_RIGS = [
    { id: "sockeye-dodger-red-hook", name: "Sockeye: bare red hook behind a dodger", kind: "rig", water: ["lake", "river"], for: ["sockeye"], level: "intermediate" },
    { id: "kokanee-dodger", name: "Kokanee dodger rig with corn, maggots and shrimp scent", kind: "rig", water: ["lake"], for: ["kokanee"], level: "beginner" },
    { id: "lake-troll-wedding-ring", name: "Trolling a wedding ring behind a lake troll", kind: "rig", water: ["lake"], for: ["trout", "kokanee"], level: "beginner" },
    { id: "slip-sinker-floating-bait", name: "Slip-sinker floating bait rig for lake trout", kind: "rig", water: ["lake"], for: ["trout"], level: "beginner" },
    { id: "worm-and-bobber", name: "Worm and bobber for kids", kind: "rig", water: ["lake"], for: ["trout"], level: "beginner" },
    { id: "slip-bobber-river", name: "Slip bobber (float) rig for rivers", kind: "rig", water: ["river"], for: ["coho", "chinook", "pink", "chum", "steelhead"], level: "beginner" },
    { id: "fixed-float-river", name: "Fixed float rig for rivers", kind: "rig", water: ["river"], for: ["coho", "pink", "chum", "steelhead"], level: "beginner" },
    { id: "drift-corky-yarn", name: "Drift fishing with corky and yarn", kind: "rig", water: ["river"], for: ["steelhead", "coho", "chinook", "pink"], level: "intermediate" },
    { id: "plunking-winged-bobber", name: "Plunking rig with a winged bobber", kind: "rig", water: ["river"], for: ["steelhead", "chinook", "coho", "sockeye"], level: "beginner" },
    { id: "spinner-spoon-river", name: "Spinners and spoons for river coho and pinks", kind: "rig", water: ["river"], for: ["coho", "pink"], level: "beginner" },
    { id: "back-trolling-plugs", name: "Back-trolling plugs from a drift boat", kind: "rig", water: ["river"], for: ["steelhead", "chinook", "coho"], level: "intermediate" },
    { id: "side-drifting", name: "Side-drifting (concept)", kind: "rig", water: ["river"], for: ["steelhead", "coho"], level: "intermediate" }
  ];
  var rigsCatalog = null, rigsLoaded = false, rigById = {}, RIG_RANK = {};
  FRESHWATER_RIGS.forEach(function (it, i) { rigById[it.id] = it; RIG_RANK[it.id] = i; });

  function isFreshwaterRigItem(it) {
    return !!(it && it.id && it.kind !== "knot" && Array.isArray(it.water) && it.water.length &&
      it.water[0] !== "salt" && (it.water.indexOf("lake") >= 0 || it.water.indexOf("river") >= 0) &&
      Array.isArray(it.for) && it.for.length);
  }
  function loadRigs() {
    if (rigsLoaded || !window.SalishRigs || typeof window.SalishRigs.load !== "function") return;
    rigsLoaded = true;
    try {
      Promise.resolve(window.SalishRigs.load()).then(function (d) {
        if (!d || !Array.isArray(d.items) || !d.items.length) return;
        var list = d.items.filter(isFreshwaterRigItem);
        if (!list.length) return;
        rigsCatalog = list;
        rigById = {};
        list.forEach(function (it) { rigById[it.id] = it; });
      }).catch(function () { /* keep built-in mirror of data/rigs.json */ });
    } catch (e) { /* ignore */ }
  }
  function freshwaterRigs() {
    loadRigs();
    return rigsCatalog || FRESHWATER_RIGS;
  }

  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }
  function safeURL(u) { return /^https:\/\//i.test(u || "") ? u : ""; }
  function pacificNow() {
    var dt = window.SalishTime && typeof window.SalishTime.now === "function" ? new Date(window.SalishTime.now()) : new Date();
    var p = dt.toLocaleString("en-US", { timeZone: "America/Los_Angeles", year: "numeric", month: "numeric", day: "numeric" }).split("/");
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
    var chosen = window.SalishTime && window.SalishTime.live && !window.SalishTime.live();
    return '<div class="rc-todaywrap"><div class="rc-today' + (tp > 88 ? " end" : tp < 8 ? " start" : "") + '" style="left:' + tp.toFixed(2) + '%"><span>' + (chosen ? "Selected" : "Today") + '</span></div></div>';
  }
  function nextRunLabel(w, filtered) {
    var n = pacificNow(), runs = filtered ? w.runs.filter(function (r) { return filter.indexOf(r.species) >= 0; }) : w.runs;
    for (var off = 1; off <= 12; off++) {
      var m = ((n.m - 1 + off) % 12) + 1, y = n.y + (n.m + off > 12 ? 1 : 0);
      var hit = runs.find(function (r) { return strengthIn(r, m) > 0 && !yearOff(r, y); });
      if (hit) return "Next typical window: " + MON[m - 1] + " (" + hit.name + ")";
    }
    return "";
  }
  function chipsHTML(w, max) {
    if (!w.runs.length) return '<span class="rc-none">Seasonal timing unavailable</span>';
    var now = inNow(w), n = pacificNow();
    if (useFilter(w)) now = now.filter(function (x) { return filter.indexOf(x.run.species) >= 0; });
    if (!now.length) {
      var nxt = nextRunLabel(w, useFilter(w));
      return '<span class="rc-none">No typical ' + (useFilter(w) ? esc(pickNames()) + " " : "") + "run window in " + MONTH_NAMES[n.m - 1] + (nxt ? " · " + esc(nxt) : "") + ".</span>";
    }
    var restricted = isRestrictedWater(w);
    var more = max && now.length > max ? now.length - max : 0;
    return now.slice(0, max || now.length).map(function (x) {
      return '<button type="button" class="rc-chip" data-wrun="' + esc(x.run.id) + '" data-water="' + esc(w.id) + '" style="--c:' + COLOR[x.run.species] + '"><i></i><span>' + esc(x.run.name) + "</span>" + (!restricted && x.s === 3 ? "<b>peak</b>" : "") + "</button>";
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
  var STOCK_STALE_DAYS = 30;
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
  function validateStockPayload(d) {
    if (window.SalishStocking && typeof window.SalishStocking.validatePayload === "function") {
      return window.SalishStocking.validatePayload(d);
    }
    if (!d || typeof d !== "object" || Array.isArray(d)) return { ok: false, data: null };
    if (d.__fromCache === true) return { ok: false, data: null };
    if (d.status !== "ok" || d.error || d.stale === true) return { ok: false, data: null };
    if (!Array.isArray(d.waters) || !d.waters.length) return { ok: false, data: null };
    var genMs = parseIsoTimestamp(d.generated_utc);
    if (!Number.isFinite(genMs)) return { ok: false, data: null };
    var nowMs = (window.SalishTime && typeof window.SalishTime.now === "function" &&
      (typeof window.SalishTime.live !== "function" || window.SalishTime.live()))
      ? window.SalishTime.now() : Date.now();
    if (genMs > nowMs) return { ok: false, data: null };
    if (nowMs - genMs > STOCK_STALE_DAYS * 86400000) return { ok: false, data: null };
    var maxDate = ptDateOf(nowMs);
    var waters = [];
    for (var i = 0; i < d.waters.length; i++) {
      var w = d.waters[i];
      if (!w || typeof w !== "object" || Array.isArray(w) || !Array.isArray(w.plants) || !w.plants.length) continue;
      if (typeof w.name !== "string" || !w.name.trim()) continue;
      var plants = [];
      for (var j = 0; j < w.plants.length; j++) {
        var p = w.plants[j];
        if (!p || typeof p !== "object" || Array.isArray(p) || !isValidIsoDate(p.date) || p.date > maxDate) continue;
        var cnt = Number(p.count);
        if (!Number.isFinite(cnt) || cnt <= 0) continue;
        plants.push(Object.assign({}, p, { count: cnt }));
      }
      if (!plants.length) continue;
      plants.sort(function (a, b) { return b.date > a.date ? 1 : b.date < a.date ? -1 : 0; });
      var county = typeof w.county === "string" ? w.county.trim() : "";
      var totalFish = plants.reduce(function (a, x) { return a + x.count; }, 0);
      waters.push(Object.assign({}, w, { county: county, plants: plants, last_date: plants[0].date, total_fish: totalFish }));
    }
    if (!waters.length) return { ok: false, data: null };
    var days = Number(d.days);
    return { ok: true, data: Object.assign({}, d, { waters: waters, days: Number.isFinite(days) && days > 0 ? days : 120, since: isValidIsoDate(d.since) && d.since <= maxDate ? d.since : "" }) };
  }
  function nameKey(n) {
    return String(n || "").toUpperCase().replace(/\(.*?\)/g, " ").replace(/'/g, "").replace(/[^A-Z0-9 ]/g, " ")
      .split(/\s+/).filter(function (x) { return x && x !== "LAKE" && x !== "THE" && x !== "LK" && x !== "RESERVOIR"; }).sort().join(" ");
  }
  function countyOf(w) { var m = /([A-Z][A-Za-z ]+?) County/.exec(w.region || ""); return m ? m[1].trim().toUpperCase() : null; }
  function todayPT() {
    return ptDateOf(window.SalishTime ? window.SalishTime.now() : Date.now());
  }
  function dayNum(iso) { var p = iso.split("-"); return Date.UTC(+p[0], +p[1] - 1, +p[2]) / 86400000; }
  function stockFor(w) {
    if (window.SalishStocking && window.SalishStocking.isAvailable && !window.SalishStocking.isAvailable()) return null;
    if (!stock || !Array.isArray(stock.waters) || w.type !== "lake") return null;
    var k = nameKey(w.name), c = countyOf(w);
    var hits = stock.waters.filter(function (s) {
      if (!s || s.kind !== "lake" || !Array.isArray(s.plants) || !s.plants.length) return false;
      var sc = typeof s.county === "string" ? s.county.trim().toUpperCase() : "";
      return s.water_id === w.id || (nameKey(s.name) === k && (!c || !sc || sc === c));
    });
    if (!hits.length) return null;
    var maxDays = Number(stock.days) > 0 ? Number(stock.days) : 120;
    var todayN = dayNum(todayPT());
    var plants = [];
    hits.forEach(function (h) {
      h.plants.forEach(function (p) {
        if (!p || !isValidIsoDate(p.date)) return;
        var pn = dayNum(p.date);
        if (pn > todayN || todayN - pn > maxDays) return;
        plants.push(p);
      });
    });
    if (!plants.length) return null;
    plants.sort(function (a, b) { return a.date < b.date ? 1 : -1; });
    return { plants: plants, report: safeURL(stock.report_url), since: stock.since };
  }
  function daysAgo(iso) {
    return Math.max(0, Math.round(dayNum(todayPT()) - dayNum(iso)));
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
      '<p class="ws-fine">WDFW fish plants' + (s.since ? " since " + esc(shortDate(s.since)) : "") + " (preliminary)." + (s.report ? ' <a href="' + esc(s.report) + '" target="_blank" rel="noopener noreferrer">Stocking report ↗</a>' : "") + "</p></div>";
  }

  // One water's calendar block (embedded inside Recon Brief or stocked-lake cards).
  function calendarHTML(w, opts) {
    opts = opts || {};
    if (!w.runs.length) return opts.embedded ? "" : '<p class="ws-fine">' + esc(w.note) + "</p>";
    var ids = useFilter(w) ? w.species.filter(function (s) { return filter.indexOf(s) >= 0; }) : w.species.slice();
    var n = pacificNow();
    var oddRuns = w.runs.some(function (r) { return r.odd_years_only; });
    return '<div class="wc' + (opts.compact || opts.embedded ? " wc-in" : "") + '" data-water="' + esc(w.id) + '">' +
      (opts.compact && !opts.embedded ? '<p class="wc-h">Run calendar</p>' : "") +
      (opts.embedded ? '<p class="ws-fine">Historical seasonal run timing only — does not confirm WDFW or tribal legal opening status.</p>' : '<div class="rc-now wc-now"><p class="rc-nowlab">Typical run window · ' + MONTH_NAMES[n.m - 1] + ' (seasonal only · not legal status)</p><div class="rc-chips">' + chipsHTML(w) + "</div></div>") +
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
    panel.querySelector(".wl-sum").textContent = data.waters.length + " waters · " + cnt + " in typical " + MONTH_NAMES[n.m - 1] + " run window (seasonal only)";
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
        '<p class="rc-lede">Typical seasonal river and lake runs by month (not legal open status). Tap any water for its calendar and WDFW links.</p></div>' +
        '<button type="button" class="rc-x wl-close" aria-label="Close rivers and lakes">×</button></header>' +
      '<p class="rc-warn"><b>Seasonal timing is not legal open status.</b> River and lake rules, closures, and tribal permits change often: verify <a href="https://wdfw.wa.gov/fishing/regulations" target="_blank" rel="noopener noreferrer">WDFW regulations ↗</a> before you go.</p>' +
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
    if (w.accessPoint && w.accessPoint.source) {
      push(w.accessPoint.source.title, w.accessPoint.source.url, "Agency");
    }
    if (w.lat != null) push("USGS The National Map imagery", "https://apps.nationalmap.gov/", "USGS");
    return out;
  }
  function waterCaveat(w) {
    // Retain the legal-opening caveat alongside each water's specific notes.
    return String((w && w.note) || "").trim();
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
  function isRestrictedWater(w) {
    var b = waterCaveatBanner(w);
    return !!(b && (b.closed || b.demoteDirections));
  }
  // Match a water to supported freshwater rig/lure lessons from data/rigs.json ONLY.
  // Never invents rigs, never links saltwater-only rigs, and returns [] when no supported match exists.
  function matchRigsForWater(w, nowRuns) {
    var spList = Array.isArray(w && w.species) ? w.species : [];
    var waterType = w && w.type === "lake" ? "lake" : "river";
    var nowStr = {};
    (nowRuns || []).forEach(function (x) {
      if (x && x.run && x.run.species) nowStr[x.run.species] = Math.max(nowStr[x.run.species] || 0, x.s || 0);
    });
    var troutRuns = (w && w.runs ? w.runs : []).filter(function (r) { return r.species === "trout"; })
      .map(function (r) { return String(r.name || "").toLowerCase(); }).join(" ");
    var isCutthroatOnly = /cutthroat/.test(troutRuns) && !/rainbow|triploid/.test(troutRuns);
    var isCreek = /\bcreek\b/i.test((w && w.name) || "");
    var isBigRiver = /\b(columbia|cowlitz|skagit|snohomish|chehalis|lewis|kalama|hoh|queets|quinault|klickitat)\b/i.test((w && w.name) || "");
    var topNowSp = nowRuns && nowRuns.length ? nowRuns[0].run.species : "";
    var topWaterSp = spList[0] || "";
    var hasKokaneeOrSockeye = spList.indexOf("kokanee") >= 0 || spList.indexOf("sockeye") >= 0;
    var cands = [];
    var matchedAll = {};
    freshwaterRigs().forEach(function (it, idx) {
      if (!it || !Array.isArray(it.water) || it.water.indexOf(waterType) < 0) return;
      var matched = spList.filter(function (sp) { return it.for.indexOf(sp) >= 0; });
      if (!matched.length) return;
      matched.forEach(function (sp) { matchedAll[sp] = 1; });
      var score = 0;
      matched.forEach(function (sp) {
        if (nowStr[sp]) score += nowStr[sp] * 10;
        var pos = spList.indexOf(sp);
        score += Math.max(1, spList.length - pos) * 2;
      });
      if (it.level === "beginner") score += 3;
      if (it.id === "sockeye-dodger-red-hook" && (nowStr.sockeye || topWaterSp === "sockeye")) score += 12;
      if (it.id === "kokanee-dodger" && (nowStr.kokanee || topWaterSp === "kokanee" || spList.indexOf("kokanee") >= 0)) score += 8;
      if (waterType === "lake" && matched.indexOf("trout") >= 0) {
        if (isCutthroatOnly) {
          if (it.id === "lake-troll-wedding-ring") score += 6;
          if (it.id === "slip-sinker-floating-bait") score -= 2;
        } else {
          if (it.id === "lake-troll-wedding-ring") score += 4;
          if (it.id === "slip-sinker-floating-bait") score += hasKokaneeOrSockeye ? 2 : 6;
        }
        if (it.id === "worm-and-bobber") score -= 3;
      }
      if (waterType === "river") {
        if (it.id === "slip-bobber-river") score += 6;
        if (it.id === "fixed-float-river") score += isCreek ? 6 : 2;
        if (it.id === "drift-corky-yarn") score += (topNowSp === "steelhead" || topWaterSp === "steelhead") ? 7 : 4;
        if (it.id === "plunking-winged-bobber") score += isCreek ? -8 : (isBigRiver ? 5 : -2);
        if (it.id === "back-trolling-plugs" || it.id === "side-drifting") {
          if (isCreek) score -= 8;
          else if (it.id === "side-drifting") score -= 2;
        }
      }
      cands.push({ it: it, matched: matched, score: score, idx: idx });
    });
    cands.sort(function (a, b) {
      if (b.score !== a.score) return b.score - a.score;
      var ra = RIG_RANK[a.it.id] != null ? RIG_RANK[a.it.id] : 999;
      var rb = RIG_RANK[b.it.id] != null ? RIG_RANK[b.it.id] : 999;
      return ra - rb || a.it.id.localeCompare(b.it.id);
    });
    var picked = cands.slice(0, 4);
    return {
      rigs: picked.map(function (c) { return c.it.id; }),
      items: picked.map(function (c) { return c.it; }),
      matchedSpecies: spList.filter(function (sp) { return !!matchedAll[sp]; }),
      unmatchedSpecies: spList.filter(function (sp) { return !matchedAll[sp]; })
    };
  }
  // Seasonal timing copy explicitly separated from WDFW/tribal legal opening status.
  // Never returns green "active" tone and never uses the word "check" (so recon.js keeps caveat banners visible).
  function waterSeasonalAnswer(w, now, n, bannerInfo) {
    if (!w.runs.length && !(bannerInfo && bannerInfo.demoteDirections)) return { tone: "", text: "Seasonal timing unavailable. Verify current WDFW rules." };
    var nxt = !now.length ? nextRunLabel(w, false) : "";
    var restricted = !!(bannerInfo && (bannerInfo.closed || bannerInfo.demoteDirections));
    var runList = now.slice(0, 3).map(function (x) { return x.run.name + (!restricted && x.s === 3 ? " (peak)" : ""); }).join(", ");
    var monShort = MON[n.m - 1], monFull = MONTH_NAMES[n.m - 1];
    if (bannerInfo && bannerInfo.closed) {
      return {
        tone: "closed",
        text: now.length
          ? "Closure/restriction noted — seasonal presence (" + monShort + "): " + runList + " · Legal status separate (verify WDFW)"
          : "Closure/restriction noted — no typical run window in " + monShort + (nxt ? " · " + nxt : "") + " · Verify WDFW status"
      };
    }
    if (bannerInfo && bannerInfo.title === "Tribal & access note") {
      return {
        tone: "warn",
        text: now.length
          ? "Tribal permit/guide rules apply — typical " + monShort + " presence: " + runList + " · Legal status separate"
          : "Tribal permit/guide rules apply — no typical run window in " + monShort + (nxt ? " · " + nxt : "") + " · Legal status separate"
      };
    }
    if (bannerInfo && bannerInfo.title === "Closure & access note") {
      return {
        tone: "warn",
        text: now.length
          ? "Viewing/access restriction noted — typical " + monShort + " presence: " + runList + " · Not legal open status"
          : "Viewing/access restriction noted — no typical run window in " + monShort + (nxt ? " · " + nxt : "") + " · Verify WDFW status"
      };
    }
    return {
      tone: "",
      text: now.length
        ? "Typical " + monShort + " run window: " + runList + " · Seasonal timing only (verify WDFW status)"
        : "No typical run window in " + monFull + (nxt ? " · " + nxt : "") + " · Verify WDFW status"
    };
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
    var now = inNow(w), n = pacificNow();
    var bannerInfo = waterCaveatBanner(w);
    var seasonal = waterSeasonalAnswer(w, now, n, bannerInfo);
    var st = stockFor(w), p0 = st && st.plants[0];
    // Pass {} when not stocked so recon.js keeps Slot 5 hidden and never hydrates marine creel onto freshwater.
    var stockedCreel = p0 ? {
      summary: "WDFW stocked " + Number(p0.count).toLocaleString("en-US") + " " + (p0.species || p0.species_type) + " · " + agoText(daysAgo(p0.date)) + " (" + shortDate(p0.date) + ")",
      detailsHtml: stockHTML(w, { compact: true })
    } : {};
    // Never mark inland species pills with green .now active glow (seasonal timing != legal opening).
    var species = w.species.map(function (id) {
      return { label: SP[id] ? SP[id].name : id, inSeason: false, waterSp: w.runs.length ? id : "" };
    });
    var rigMatch = matchRigsForWater(w, now);
    var fishLines = [];
    if (rigMatch.rigs.length) {
      var matchedNames = rigMatch.matchedSpecies.map(function (id) { return SP[id] ? SP[id].name : id; });
      fishLines.push({ k: "Matched rigs", v: "Target-matched for " + matchedNames.join(", ") + " (" + w.type + " lessons in Rigs & knots)." });
      if (rigMatch.unmatchedSpecies.length) {
        var missingNames = rigMatch.unmatchedSpecies.map(function (id) { return SP[id] ? SP[id].name : id; });
        fishLines.push({ k: "No rig lesson yet", v: missingNames.join(", ") + " (not yet covered by a freshwater rig lesson)." });
      }
    }
    var rulesUrl = safeURL(w.rules_url) || "https://wdfw.wa.gov/fishing/regulations";
    var reconFacts = [];
    if (w.enters) reconFacts.push({ k: "Connects to", v: w.enters });
    if (w.type === "river" && w.coords && w.coords.point) reconFacts.push({ k: "Map point", v: w.coords.point + " (USGS GNIS)" });
    return {
      id: "water:" + w.id,
      accessPoint: w.accessPoint || null,
      kind: w.type === "lake" ? "lake" : "river",
      kindLabel: w.type === "lake" ? "LAKE" : "RIVER",
      demoteDirections: !!(bannerInfo && bannerInfo.demoteDirections),
      name: w.name,
      lat: w.lat != null ? w.lat : NaN,
      lon: w.lon != null ? w.lon : NaN,
      heroUrl: w.lat != null ? heroURL(w.lat, w.lon, w.type === "lake" ? 4000 : 2500) : "",
      meta: w.region || "",
      answer: seasonal.text,
      answerTone: seasonal.tone,
      fish: (species.length || rigMatch.rigs.length) ? {
        species: species,
        rigs: rigMatch.rigs,
        lines: fishLines,
        foldLabel: "How to fish it"
      } : null,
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
        root._waterDay = waterDay();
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
        wireWaterFish(root, species);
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
  function wireWaterFish(root, species) {
    // Enhance suggested rig links with exact lesson titles from data/rigs.json while preserving data-rb-rig wiring.
    var rigBtns = root.querySelectorAll('[data-slot="fish"] [data-rb-rig]');
    rigBtns.forEach(function (btn) {
      var rid = btn.getAttribute("data-rb-rig");
      var item = rid && rigById[rid];
      if (item && item.name) {
        btn.textContent = item.name;
        btn.setAttribute("aria-label", "Open rig " + item.name);
      }
    });
    // Make freshwater species pills (never rig pills) open the Run months fold to that species.
    var pills = root.querySelectorAll('[data-slot="fish"] .rb-pill:not([data-rb-rig])');
    pills.forEach(function (btn, idx) {
      var sp = species[idx];
      if (!sp || !sp.waterSp || btn.hasAttribute("data-tap-species")) return;
      btn.classList.remove("static");
      btn.setAttribute("aria-label", "Show " + sp.label + " in Run months");
      btn.addEventListener("click", function () {
        var det = root.querySelector('[data-slot="when"] details.rb-fold');
        if (det) det.open = true;
        var runEl = root.querySelector('.wr[data-sp="' + sp.waterSp + '"]');
        if (runEl) openRunIn(root.querySelector(".wc"), runEl.getAttribute("data-run"));
      });
    });
  }
  function waterDay() {
    var n = pacificNow(), clock = window.SalishTime;
    return [n.y, n.m, n.d, !!(clock && clock.live && clock.live())].join("-");
  }
  function refreshWaterTime() {
    var day = waterDay();
    document.querySelectorAll('[data-recon-brief="lake"],[data-recon-brief="river"]').forEach(function (root) {
      if (!root._waterDay || root._waterDay === day) return;
      var key = root.getAttribute("data-rb-place-id") || "";
      var w = key.indexOf("water:") === 0 && byId(key.slice(6));
      if (!w) return;
      var spec = waterReconSpec(w), template = document.createElement("template");
      template.innerHTML = window.SalishRecon.render(spec);
      var next = template.content.firstElementChild;
      // Preserve live gauge readings, warnings, open folds and selected run.
      ["[data-rb-answer]", ".wc", '[data-slot="fish"]'].forEach(function (selector) {
        var before = root.querySelector(selector), after = next.querySelector(selector);
        if (!before || !after) return;
        var folds = before.querySelectorAll("details");
        after.querySelectorAll("details").forEach(function (fold, i) {
          if (folds[i]) fold.open = folds[i].open;
        });
        before.replaceWith(after);
        if (selector === '[data-slot="fish"]') wireWaterFish(root, spec.fish.species);
      });
      root._waterDay = day;
    });
    syncOpenWaterStockSlots();
  }
  if (window.SalishTime && window.SalishTime.onChange) window.SalishTime.onChange(refreshWaterTime);
  function isReconA() {
    if (window.SalishReconA && typeof window.SalishReconA.isOn === "function") return !!window.SalishReconA.isOn();
    return !!window.__ST_RECON_A;
  }
  function openSheet(id, runId) {
    var w = byId(id);
    if (!w) return;
    if (!panel) build();
    var sheet = panel.querySelector(".wl-sheet");
    var reconA = isReconA();
    if (reconA) {
      if (sheet.setAttribute) sheet.setAttribute("data-recon-a", "1");
      sheet.hidden = false;
    }
    var spec = waterReconSpec(w, { inSheet: true, runId: runId });
    sheet.innerHTML = window.SalishRecon ? window.SalishRecon.render(spec) : '<button type="button" class="rc-x rs-close ws-close" aria-label="Close ' + esc(w.name) + '">×</button><h3>' + esc(w.name) + "</h3>" + calendarHTML(w);
    if (window.SalishRecon) window.SalishRecon.wire(sheet, spec);
    var h3 = sheet.querySelector("h3");
    if (h3) h3.id = "wsTitle";
    sheet.hidden = false;
    sheet.scrollTop = 0;
    if (reconA && window.SalishReconA && typeof window.SalishReconA.notifySpot === "function") {
      window.SalishReconA.notifySpot({
        kind: "water",
        id: w.id,
        name: w.name,
        waterType: w.type === "river" ? "river" : "lake",
        lat: w.lat,
        lon: w.lon,
        unmapped: w.lat == null
      });
    }
    requestAnimationFrame(function () { sheet.classList.add("open"); panel.classList.add("sheeted"); });
    var closeBtn = sheet.querySelector(".ws-close, .x");
    if (closeBtn) closeBtn.focus({ preventScroll: true });
  }
  function closeSheet() {
    var sheet = panel && panel.querySelector(".wl-sheet");
    if (!sheet || sheet.hidden) return false;
    if (sheet.removeAttribute && (sheet.hasAttribute ? sheet.hasAttribute("data-recon-a") : isReconA())) {
      sheet.removeAttribute("data-recon-a");
    }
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
    var ret = (lastFocus && lastFocus.focus && document.body.contains(lastFocus) && lastFocus.offsetParent !== null)
      ? lastFocus
      : (document.getElementById("layersBtn") || document.getElementById("runsBtn"));
    if (ret && ret.focus) ret.focus({ preventScroll: true });
  }
  // Escape closes Conditions (if open), then the sheet, then the panel, before runs.js sees it.
  document.addEventListener("keydown", function (e) {
    if (e.key !== "Escape" || !panel || panel.hidden) return;
    if (isReconA()) {
      var cp = document.getElementById && document.getElementById("stCondPanel");
      if (cp && !cp.hidden) {
        if (typeof e.stopImmediatePropagation === "function") e.stopImmediatePropagation();
        if (window.SalishReconA && typeof window.SalishReconA.closeConditions === "function") {
          window.SalishReconA.closeConditions(true);
        }
        return;
      }
    }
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
  function accessLeadsFor(w) {
    var acc = w && Array.isArray(w.accessLeads) && w.accessLeads.length ? w.accessLeads.slice() : [];
    if (w && w.accessPoint && /\b(?:boat|launch|ramp)\b/i.test(String(w.accessPoint.name || "")) && acc.indexOf("boat") < 0) {
      acc.push("boat");
    }
    return acc.length ? acc : null;
  }
  var showTimer = null, showGen = 0, showLayerGen = 0;
  function cancelShowOnMap() {
    ++showGen;
    if (showTimer != null) { clearTimeout(showTimer); showTimer = null; }
  }
  ["salish:card", "salish:card-close", "popstate", "pagehide"].forEach(function (type) {
    window.addEventListener(type, cancelShowOnMap, true);
  });
  window.addEventListener("salish:activity", function (e) {
    if (!(e && e.detail && e.detail.place)) cancelShowOnMap();
  }, true);
  window.addEventListener("keydown", function (e) {
    if (e.key === "Escape") cancelShowOnMap();
  }, true);
  function openCard(w, preserveCamera) {
    if (w.lat == null || w.lon == null) return;
    cancelShowOnMap();
    var leads = accessLeadsFor(w);
    var opts = {
      ref: { kind: "water", id: w.id },
      placeCtx: { kind: "water", id: w.id, water: "fresh", access: leads },
      preserveCamera: preserveCamera === true
    };
    if (window.SalishRecon) {
      window.SalishRecon.open(waterReconSpec(w), [w.lon, w.lat], opts);
      return;
    }
    if (!window.SalishOpenCard) return;
    window.SalishOpenCard('<div class="body"><h3>' + esc(w.name) + "</h3>" + calendarHTML(w, { compact: true }) + "</div>", [w.lon, w.lat], opts);
  }
  function showOnMap(id) {
    var w = byId(id);
    if (!w) return;
    close();
    var rc = document.querySelector("#runs.open");
    if (rc && window.SalishRuns) window.SalishRuns.close();
    setLayer(true);
    cancelShowOnMap();
    var gen = showGen;
    showTimer = setTimeout(function () {
      showTimer = null;
      if (gen === showGen) openCard(w);
    }, 200);
  }
  var HUD_SEL = ".maplibregl-ctrl-bottom-left,.maplibregl-ctrl-bottom-right > .maplibregl-ctrl,.stnav,#stModes,#sheet,#layers:not([hidden]),#card.open,#shellWarning:not([hidden]),#gpsBar:not([hidden]),.zdock,#stAreaPill:not([hidden]),#mapStatus:not([hidden]),#stRegionJump,#mapToolsMenu:not([hidden])";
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
    groupWaters(window.SalishMap);
    var huds = hudRects();
    var vw = typeof window.innerWidth === "number" ? window.innerWidth : 0;
    // Water labels are left-anchored DOM buttons, outside MapLibre's collision
    // index. Measure them together and reserve a 6px gap from right to left.
    // When labels collide keep the real tap target and its accessible name.
    var pills = [], occupied = [], hidden = [], pad = 6;
    markers.forEach(function (marker) {
      var el = marker.getElement();
      if (!el || (el.style && el.style.display === "none") || typeof el.getBoundingClientRect !== "function") return;
      el.classList.remove("hud-dot", "hud-hide");
      pills.push({ el: el });
    });
    pills.forEach(function (p) { p.rect = p.el.getBoundingClientRect(); });
    pills.filter(function (p) {
      return p.rect && p.rect.width > 0 && p.rect.height > 0;
    }).sort(function (a, b) { return b.rect.left - a.rect.left; }).forEach(function (p) {
      var r = p.rect;
      var clipsEdge = vw > 0 && (r.left < pad || r.right > vw - pad);
      var shrink = hitsAnyHud(r, huds) || clipsEdge || hitsAnyHud(r, occupied);
      var occ = r, hide = false;
      if (shrink) {
        p.el.classList.add("hud-dot");
        occ = p.el.getBoundingClientRect();
        hide = !!(occ && occ.width > 0 && occ.height > 0 && hitsAnyHud(occ, huds));
        if (hide) hidden.push(p.el);
      }
      if (!hide && occ && occ.width > 0 && occ.height > 0) {
        occupied.push({ left: occ.left - pad, top: occ.top - pad, right: occ.right + pad, bottom: occ.bottom + pad });
      }
    });
    hidden.forEach(function (el) { el.classList.add("hud-hide"); });
  }
  // Preserve the existing keyboard-accessible buttons. At overview zooms combine
  // nearby projected points on one actual marker, then split as the map zooms.
  function groupWaters(map) {
    if (!map || !map.project || !map.getZoom) return;
    var groups = [], overview = map.getZoom() < 10.5;
    markers.forEach(function (marker) {
      var el = marker.getElement();
      if (!marker.getLngLat || el.style.display === "none") return;
      var p = map.project(marker.getLngLat());
      var near = overview && groups.find(function (g) { return Math.hypot(g.x - p.x, g.y - p.y) < 44; });
      el.classList.toggle("water-grouped", !!near);
      if (near) { near.n++; return; }
      var w = byId(el.getAttribute("data-water"));
      var gName = (w && w.name) || (el.textContent || "").trim();
      groups.push({ el: el, x: p.x, y: p.y, n: 1, name: gName });
    });
    groups.forEach(function (g) {
      var el = g.el;
      if (g.n > 1) {
        el.setAttribute("data-count", g.n);
        el.setAttribute("aria-label", "Zoom to " + g.n + " rivers and lakes" + (g.name ? " near " + g.name : ""));
      } else if (el.hasAttribute("data-count")) {
        el.removeAttribute("data-count");
        el.setAttribute("aria-label", el.getAttribute("data-label"));
      }
    });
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
    var resync = function () { schedulePillClearance(); scheduleClearanceSoon(); };
    window.addEventListener("resize", function () { syncZoomDots(); schedulePillClearance(); });
    window.addEventListener("salish:activity", function () {
      var layer = document.getElementById("wLayer");
      if (layer) setLayer(layer.checked);
    });
    ["salish:card", "salish:card-close", "salish:card-resize", "salish:panel-resize", "salish:controls"].forEach(function (ev) {
      window.addEventListener(ev, resync);
    });
    document.addEventListener("keydown", function (e) {
      if (e && e.key === "Escape") resync();
    }, true);
    document.addEventListener("transitionend", function (e) {
      var t = e && e.target;
      if (t && (t.id === "sheet" || t.id === "card" || t.id === "layers")) schedulePillClearance();
    }, true);
    document.addEventListener("click", function (e) {
      var t = e && e.target && e.target.closest && e.target.closest("#layersBtn,#layers,#card,#sheet,#stModes,.stnav,#gpsBtn,#gpsBar,#mapToolsMenu,#stRegionJump");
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
      el.className = "wpill " + w.type;
      el.setAttribute("data-water", w.id);
      var label = w.name + (w.type === "lake" ? " (lake)" : " (river)") + " run calendar";
      el.setAttribute("data-label", label);
      el.innerHTML = '<i aria-hidden="true"></i><span>' + esc(w.name) + "</span>";
      el.addEventListener("click", function (ev) {
        ev.stopPropagation();
        if (el.hasAttribute("data-count")) map.easeTo({ center: [w.lon, w.lat], zoom: Math.min(11, map.getZoom() + 1.5) });
        else openCard(w);
      });
      var m = new maplibregl.Marker({ element: el, anchor: "left", offset: [-8, (stack - 1) * 24] }).setLngLat([w.lon, w.lat]).addTo(map);
      el.setAttribute("aria-label", label);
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
      el.classList.remove("now");
    });
  }
  function setLayer(on) {
    ++showLayerGen;
    var box = document.getElementById("wLayer");
    if (box) box.checked = !!on;
    var state = (window.SalishModes && window.SalishModes.get && window.SalishModes.get()) ||
      (window.SalishIntent && window.SalishIntent.read && window.SalishIntent.read().plan) || null;
    var hideFresh = !!(state && (state.water === "salt" || state.activity === "crab" || state.activity === "clam"));
    var access = state && (state.access || state.activity);
    var specific = !hideFresh && (access === "boat" || access === "shore");
    markers.forEach(function (m) {
      var el = m.getElement(), w = byId(el.getAttribute("data-water"));
      var leads = accessLeadsFor(w);
      var match = !hideFresh && (!specific || (leads && leads.indexOf(access) >= 0));
      el.style.display = on && match ? "" : "none";
    });
    var label = document.getElementById("wSub");
    if (label) label.textContent = specific ? (access === "shore" ? "Shore or pier" : "Launch") + " records · verify access" : "WA waters · WDFW · USGS";
    if (on && !hideFresh) { syncZoomDots(); schedulePillClearance(); }
    if (typeof scheduleCountyLabelReconcile === "function") scheduleCountyLabelReconcile();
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
      if (window.SalishLayers && typeof window.SalishLayers.setOpen === "function") window.SalishLayers.setOpen(false, false);
      else { lp.hidden = true; if (lb) lb.setAttribute("aria-expanded", "false"); }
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
      syncOpenWaterStockSlots();
      readyResolve(d);
      return d;
    }).catch(function () {
      var lb = document.getElementById("wListBtn"), c = document.getElementById("wLayer");
      if (lb) { lb.disabled = true; lb.querySelector(".w-count").textContent = "Unavailable"; }
      if (c) { c.checked = false; c.disabled = true; }
      readyResolve(null);
    });
  }
  function isCachedResponse(r) {
    var h = r && r.headers;
    if (!h || typeof h.get !== "function") return false;
    return h.get("x-st-from-cache") === "1" ||
      h.get("X-ST-From-Cache") === "1" ||
      h.get("X-Salish-Cached") === "1" ||
      h.get("x-salish-cached") === "1";
  }
  function syncOpenWaterStockSlot(container) {
    if (!container || container.hidden || container.isConnected === false) return;
    if (container.id === "card") {
      if (container.classList && typeof container.classList.contains === "function" && !container.classList.contains("open")) return;
      if (typeof container.getAttribute === "function") {
        var cardSt = container.getAttribute("data-card-state");
        if (cardSt === "closing" || cardSt === "closed") return;
      }
    }
    var root = container.querySelector ? container.querySelector("[data-recon-brief]") : null;
    if (!root || root.isConnected === false || typeof root.getAttribute !== "function") return;
    var briefKind = root.getAttribute("data-recon-brief");
    if (briefKind !== "lake" && briefKind !== "river") return;
    var placeId = root.getAttribute("data-rb-place-id") || "";
    if (placeId.indexOf("water:") !== 0) return;
    if (typeof container.getAttribute === "function") {
      var hostPlace = container.getAttribute("data-rb-place-id");
      if (hostPlace && hostPlace !== placeId) return;
      var hostTok = container.getAttribute("data-rb-token");
      var rootTok = root.getAttribute("data-rb-token");
      if ((hostTok || rootTok) && hostTok !== rootTok) return;
    }
    var w = byId(placeId.slice(6));
    if (!w) return;
    var slot = root.querySelector ? root.querySelector('[data-slot="stocked"]') : null;
    if (!slot) return;
    var creel = slot.querySelector ? slot.querySelector("[data-rb-creel]") : null;
    var st = stockFor(w), p0 = st && st.plants && st.plants[0] ? st.plants[0] : null;
    var summary = p0 ? "WDFW stocked " + Number(p0.count).toLocaleString("en-US") + " " + (p0.species || p0.species_type) + " · " + agoText(daysAgo(p0.date)) + " (" + shortDate(p0.date) + ")" : "";
    var detailsHtml = p0 ? stockHTML(w, { compact: true }) : "";
    var sig = p0 ? summary + "\n" + detailsHtml : "none";
    if (slot._stStockSig === sig) return;
    var existingFold = slot.querySelector ? (slot.querySelector(".rb-fold") || slot.querySelector("details")) : null;
    if (p0 && !slot.hidden && creel && creel.textContent === summary && existingFold) {
      var curBody = existingFold.querySelector ? existingFold.querySelector(".rb-fold-body") : null;
      var curWs = existingFold.querySelector ? existingFold.querySelector(".ws") : null;
      if ((curBody && curBody.innerHTML === detailsHtml) || (curWs && curWs.outerHTML === detailsHtml)) {
        slot._stStockSig = sig;
        return;
      }
    }
    var scrollHosts = [];
    var cardScroll = container.querySelector ? container.querySelector(".card-scroll") : null;
    [container, cardScroll, root.parentNode, root].forEach(function (node) {
      if (node && typeof node.scrollTop === "number" && scrollHosts.every(function (x) { return x.node !== node; })) {
        scrollHosts.push({ node: node, top: node.scrollTop });
      }
    });
    if (!p0) {
      if (creel) creel.textContent = "";
      if (existingFold && typeof existingFold.remove === "function") existingFold.remove();
      slot.hidden = true;
      if (typeof slot.setAttribute === "function") slot.setAttribute("hidden", "");
    } else {
      if (creel) creel.textContent = summary;
      var fold = existingFold;
      if (!fold && typeof document !== "undefined" && document.createElement) {
        fold = document.createElement("details");
        fold.className = "rb-fold";
        var sumEl = document.createElement("summary");
        sumEl.textContent = "Recent samples";
        var foldBody = document.createElement("div");
        foldBody.className = "rb-fold-body";
        foldBody.innerHTML = detailsHtml;
        fold.appendChild(sumEl);
        fold.appendChild(foldBody);
        if (typeof slot.appendChild === "function") slot.appendChild(fold);
      } else if (fold) {
        var existingBody = fold.querySelector ? fold.querySelector(".rb-fold-body") : null;
        if (existingBody) {
          existingBody.innerHTML = detailsHtml;
        } else {
          var existingWs = fold.querySelector ? fold.querySelector(".ws") : null;
          if (typeof document !== "undefined" && document.createElement) {
            var nextBody = document.createElement("div");
            nextBody.className = "rb-fold-body";
            nextBody.innerHTML = detailsHtml;
            if (existingWs && existingWs.parentNode && typeof existingWs.parentNode.insertBefore === "function") {
              existingWs.parentNode.insertBefore(nextBody, existingWs);
              if (typeof existingWs.remove === "function") existingWs.remove();
            } else if (typeof fold.appendChild === "function") {
              fold.appendChild(nextBody);
            }
          }
        }
      }
      slot.hidden = false;
      if (typeof slot.removeAttribute === "function") slot.removeAttribute("hidden");
    }
    scrollHosts.forEach(function (x) { x.node.scrollTop = x.top; });
    slot._stStockSig = sig;
  }
  function syncOpenWaterStockSlots() {
    if (typeof document === "undefined") return;
    if (typeof document.getElementById === "function") {
      var card = document.getElementById("card");
      if (card) syncOpenWaterStockSlot(card);
    }
    if (panel && !panel.hidden && panel.querySelector) {
      var sheet = panel.querySelector(".wl-sheet");
      if (sheet && !sheet.hidden) syncOpenWaterStockSlot(sheet);
    }
  }
  var stockGen = 0, stockOnlineCoalesce = false;
  function loadStock(forceLive) {
    var gen = ++stockGen;
    var req;
    if (forceLive) {
      req = window.fetchOnce ? window.fetchOnce(STOCK, { cache: "no-store" }) : fetch(STOCK, { cache: "no-store" }).then(function (r) {
        if (!r || !r.ok) return null;
        var fromCache = isCachedResponse(r);
        return r.json().then(function (d) { if (fromCache && d && typeof d === "object") d.__fromCache = true; return d; });
      });
    } else {
      req = window.fetchOnce ? window.fetchOnce(STOCK) : fetch(STOCK, { cache: "no-cache" }).then(function (r) {
        if (!r || !r.ok) return null;
        var fromCache = isCachedResponse(r);
        return r.json().then(function (d) { if (fromCache && d && typeof d === "object") d.__fromCache = true; return d; });
      });
    }
    req.then(function (d) {
      if (gen !== stockGen) return;
      var v = validateStockPayload(d);
      stock = v.ok ? v.data : null;
      syncOpenWaterStockSlots();
    }).catch(function () {
      if (gen !== stockGen) return;
      stock = null;
      syncOpenWaterStockSlots();
    });
  }
  function applyAuthoritativeStock(d) {
    ++stockGen;
    var v = validateStockPayload(d);
    stock = v.ok ? v.data : null;
    syncOpenWaterStockSlots();
  }
  function onStockOnline() {
    if (window.SalishStocking) return; // SalishStocking owns the single authoritative reconnect decision.
    if (typeof navigator !== "undefined" && navigator && navigator.onLine === false) return;
    if (stock) return;
    if (stockOnlineCoalesce) return;
    stockOnlineCoalesce = true;
    Promise.resolve().then(function () { stockOnlineCoalesce = false; });
    loadStock(true);
  }
  window.addEventListener("salish:stocking-state", function (e) {
    var det = e && e.detail;
    if (det && det.available && det.data) applyAuthoritativeStock(det.data);
    else { ++stockGen; stock = null; syncOpenWaterStockSlots(); }
  });
  window.addEventListener("salish:stocking-ready", function (e) {
    var d = e && e.detail && e.detail.data;
    if (d && !(window.SalishStocking && window.SalishStocking.isAvailable && !window.SalishStocking.isAvailable())) applyAuthoritativeStock(d);
  });
  window.addEventListener("salish:online", onStockOnline);
  window.addEventListener("online", onStockOnline);
  function loadDetails() {
    loadWaters();
    loadRigs();
    var S = window.SalishStocking;
    if (S) {
      if (S.isAvailable && S.isAvailable() && S.getData) applyAuthoritativeStock(S.getData());
      else if (S.ready) {
        var readyGen = ++stockGen;
        Promise.resolve(S.ready).then(function (d) {
          if (readyGen !== stockGen) return;
          if (d) applyAuthoritativeStock(d);
          else { stock = null; syncOpenWaterStockSlots(); }
        }).catch(function () {});
      }
      return;
    }
    loadStock(false);
  }
  if (window.SalishFetch) window.SalishFetch.whenDetails(loadDetails);
  else loadDetails();
  // ---- COUNTY-31: Clickable WA County Polygons + Matching Labels (strictly Recon A ON only; zero OFF side effects) ----
  var countyMounted = false, countyData = null, countyByGeoid = Object.create(null), countyLabels = Object.create(null);
  var selectedCountyGeoid = null, countyReturnEl = null;
  var COUNTY_PIN_LAYERS = [
    "hs-hit", "hs-sub-hit", "hs-dot", "hs-pt", "hs-cl", "hs-area",
    "pl-launch-hit", "pl-pier-hit", "pl-beach-hit", "pl-launch", "pl-pier", "pl-beach",
    "st-hit", "st-dot", "st-cluster", "sh-fill"
  ];
  function countyThemeColors() {
    var dark = document.documentElement && document.documentElement.dataset && document.documentElement.dataset.theme === "dark";
    return dark
      ? { line: "rgba(186,214,207,0.42)", fill: "rgba(217,180,74,0.03)", selFill: "rgba(217,180,74,0.18)", selLine: "#D9B44A" }
      : { line: "rgba(27,43,39,0.34)", fill: "rgba(22,81,69,0.03)", selFill: "rgba(22,81,69,0.16)", selLine: "#165145" };
  }
  function syncCountyHighlight(map) {
    if (!map || !map.getLayer) return;
    var geoid = selectedCountyGeoid || "";
    try {
      if (map.getLayer("st-recon-counties-sel")) map.setFilter("st-recon-counties-sel", ["==", ["get", "geoid"], geoid]);
      if (map.getLayer("st-recon-counties-sel-line")) map.setFilter("st-recon-counties-sel-line", ["==", ["get", "geoid"], geoid]);
    } catch (e) {}
    Object.keys(countyLabels).forEach(function (g) {
      var btn = countyLabels[g];
      if (btn) btn.setAttribute("aria-pressed", String(g === geoid));
    });
  }
  function buildCountyCardHtml(feat) {
    var p = feat.properties || {};
    var name = p.name || "Washington";
    var label = p.label || (name + " County");
    var geoid = p.geoid || "";
    var matchWaters = (data && Array.isArray(data.waters) ? data.waters : []).filter(function (w) {
      var c = String(w.county || w.region || "").toLowerCase();
      return c && c.indexOf(name.toLowerCase()) >= 0;
    });
    var waterList = matchWaters.length
      ? '<ul class="st-county-waters">' + matchWaters.slice(0, 8).map(function (w) {
          return '<li><button type="button" class="rb-btn st-county-wgo" data-county-water="' + esc(w.id) + '">' + esc(w.name) + '</button></li>';
        }).join("") + "</ul>"
      : '<p class="rb-a-fact-v">Browse lakes, rivers, and coastal access in ' + esc(label) + ' using the map pins or Search.</p>';
    return '<div class="rb-card rb-a st-county-card" data-recon-a="1" data-county-geoid="' + esc(geoid) + '" data-rb-place-id="county:' + esc(geoid) + '">' +
      '<div class="rb-a-head"><p class="rb-a-eyebrow">WASHINGTON COUNTY · STATE 53 · GEOID ' + esc(geoid) + '</p>' +
      '<div class="rb-htitle rb-a-title-row"><h3>' + esc(label) + ', WA</h3></div></div>' +
      '<div class="rb-a-facts"><dl class="rb-facts-grid">' +
      '<div><dt>Jurisdiction</dt><dd class="rb-a-fact-v">' + esc(label) + ', Washington</dd></div>' +
      '<div><dt>Census GEOID</dt><dd class="rb-a-fact-v">' + esc(geoid) + '</dd></div>' +
      '<div><dt>Tracked waters</dt><dd class="rb-a-fact-v">' + (matchWaters.length ? (matchWaters.length + ' listed in guide') : 'See map pins &amp; WDFW') + '</dd></div>' +
      '</dl></div>' +
      '<div class="rb-a-cta"><button type="button" class="rb-a-cond-btn" data-rb-open-conditions="1"><span>View local conditions</span><span aria-hidden="true">→</span></button></div>' +
      '<section class="st-county-sec"><h4>Guide waters in ' + esc(label) + '</h4>' + waterList + '</section>' +
      '<div class="rb-acts"><a class="rb-btn" href="https://wdfw.wa.gov/fishing/regulations" target="_blank" rel="noopener noreferrer">WDFW regulations ↗</a></div>' +
      '<p class="st-county-src">County boundaries: US Census Bureau TIGERweb Generalized_ACS2025/State_County/MapServer/11 (Public Domain).</p>' +
      '</div>';
  }
  function selectReconCounty(geoid, triggerEl) {
    if (!window.SalishReconA || !window.SalishReconA.isOn || !window.SalishReconA.isOn()) return false;
    var feat = countyByGeoid[String(geoid || "")];
    if (!feat || !window.SalishOpenCard) return false;
    var p = feat.properties || {};
    selectedCountyGeoid = p.geoid;
    countyReturnEl = (triggerEl && triggerEl.focus) ? triggerEl : (countyLabels[p.geoid] || null);
    syncCountyHighlight(window.SalishMap);
    var cent = Array.isArray(p.centroid) && p.centroid.length >= 2 ? p.centroid : [-120.5, 47.4];
    var html = buildCountyCardHtml(feat);
    window.SalishOpenCard(html, cent, {
      isMarine: false,
      preserveCamera: true,
      name: p.label || (p.name + " County"),
      waterType: "lake",
      ref: { kind: "county", id: p.geoid }
    });
    var card = document.getElementById("card");
    if (card) {
      card.querySelectorAll(".st-county-wgo").forEach(function (b) {
        b.addEventListener("click", function () {
          var wid = b.getAttribute("data-county-water");
          if (wid && window.SalishWaters && window.SalishWaters.openCard) window.SalishWaters.openCard(wid, false);
        });
      });
    }
    return true;
  }
  var countyReconcileRaf = 0;
  function reconcileCountyLabels() {
    countyReconcileRaf = 0;
    if (!countyMounted || !window.SalishReconA || !window.SalishReconA.isOn || !window.SalishReconA.isOn()) return;
    var vw = window.innerWidth || 0, vh = window.innerHeight || 0;
    if (vw <= 0 || vh <= 0) return;
    var obsSels = "header.stnav, #stModes, #mapStatus:not([hidden]), #shellWarning:not([hidden]), #stCondPill, #stCondAnchor, #stCondCenterBtn, #stCondPanel:not([hidden]), #sheet:not([hidden]), #card.open, #layers:not([hidden]), .zdock, .maplibregl-ctrl-scale, #gpsBtn, #map .chart-sources, #stRegionJump, #stDepthLegend, .wpill";
    var obstacles = [];
    document.querySelectorAll(obsSels).forEach(function (el) {
      if (!el || el.hidden) return;
      if (el.classList && el.classList.contains("wpill") && el.classList.contains("water-grouped")) return;
      var cs = getComputedStyle(el);
      if (cs.display === "none" || cs.visibility === "hidden" || parseFloat(cs.opacity) <= 0.01) return;
      var r = el.getBoundingClientRect();
      if (r.width <= 0.5 || r.height <= 0.5) return;
      obstacles.push({ l: r.left - 2, t: r.top - 2, r: r.right + 2, b: r.bottom + 2 });
    });
    function hits(box, list) {
      for (var i = 0; i < list.length; i++) {
        var o = list[i];
        if (box.l < o.r && box.r > o.l && box.t < o.b && box.b > o.t) return true;
      }
      return false;
    }
    function inBounds(box) {
      return box.l >= 6 && box.r <= vw - 6 && box.t >= 6 && box.b <= vh - 6;
    }
    var kept = [];
    var candidates = [
      [0, 0], [0, 48], [0, -48], [60, 0], [-60, 0],
      [60, 48], [-60, 48], [60, -48], [-60, -48],
      [0, 96], [0, -96], [116, 0], [-116, 0], [116, 48], [-116, 48]
    ];
    Object.keys(countyLabels).forEach(function (geoid) {
      var b = countyLabels[geoid];
      if (!b || !b.isConnected) return;
      b.style.marginLeft = "0px";
      b.style.marginTop = "0px";
      var r = b.getBoundingClientRect();
      if (r.width <= 0.5 || r.height <= 0.5) return;
      // Only reposition labels that are inside or straddling the viewport; leave off-screen labels untouched.
      if (r.right <= 0 || r.left >= vw || r.bottom <= 0 || r.top >= vh) return;
      var dx0 = 0, dy0 = 0;
      if (r.left < 6) dx0 = Math.ceil(6 - r.left);
      else if (r.right > vw - 6) dx0 = Math.floor((vw - 6) - r.right);
      if (r.top < 6) dy0 = Math.ceil(6 - r.top);
      else if (r.bottom > vh - 6) dy0 = Math.floor((vh - 6) - r.bottom);
      var chosen = null;
      for (var c = 0; c < candidates.length; c++) {
        var dx = dx0 + candidates[c][0], dy = dy0 + candidates[c][1];
        var box = { l: r.left + dx, t: r.top + dy, r: r.right + dx, b: r.bottom + dy };
        if (inBounds(box) && !hits(box, obstacles) && !hits(box, kept)) {
          chosen = { dx: dx, dy: dy, box: box };
          break;
        }
      }
      if (!chosen) {
        chosen = { dx: dx0, dy: dy0, box: { l: r.left + dx0, t: r.top + dy0, r: r.right + dx0, b: r.bottom + dy0 } };
      }
      if (chosen.dx) b.style.marginLeft = chosen.dx + "px";
      if (chosen.dy) b.style.marginTop = chosen.dy + "px";
      kept.push({ l: chosen.box.l - 2, t: chosen.box.t - 2, r: chosen.box.r + 2, b: chosen.box.b + 2 });
    });
  }
  function scheduleCountyLabelReconcile() {
    if (!countyMounted || countyReconcileRaf) return;
    countyReconcileRaf = requestAnimationFrame(reconcileCountyLabels);
  }
  function mountReconACounties(map) {
    if (countyMounted || !map || !window.SalishReconA || !window.SalishReconA.isOn || !window.SalishReconA.isOn()) return;
    countyMounted = true;
    var req = window.fetchOnce ? window.fetchOnce("./data/wa_counties.geojson") : fetch("./data/wa_counties.geojson").then(function (r) { if (!r.ok) throw new Error("HTTP " + r.status); return r.json(); });
    req.then(function (gj) {
      if (!gj || !Array.isArray(gj.features) || !window.SalishReconA || !window.SalishReconA.isOn()) return;
      countyData = gj;
      gj.features.forEach(function (f) {
        if (f && f.properties && f.properties.geoid) countyByGeoid[f.properties.geoid] = f;
      });
      var pal = countyThemeColors();
      if (!map.getSource("st-recon-counties")) {
        map.addSource("st-recon-counties", { type: "geojson", data: gj, attribution: "Counties: US Census Bureau TIGERweb" });
      }
      var beforeId = ["hs-area", "hs-hit", "pl-launch-hit", "st-dot", "ma-line"].find(function (id) { return !!map.getLayer(id); });
      if (!map.getLayer("st-recon-counties-fill")) {
        map.addLayer({ id: "st-recon-counties-fill", type: "fill", source: "st-recon-counties", paint: { "fill-color": pal.fill, "fill-opacity": 1 } }, beforeId);
      }
      if (!map.getLayer("st-recon-counties-sel")) {
        map.addLayer({ id: "st-recon-counties-sel", type: "fill", source: "st-recon-counties", filter: ["==", ["get", "geoid"], ""], paint: { "fill-color": pal.selFill, "fill-opacity": 1 } }, beforeId);
      }
      if (!map.getLayer("st-recon-counties-line")) {
        map.addLayer({ id: "st-recon-counties-line", type: "line", source: "st-recon-counties", paint: { "line-color": pal.line, "line-width": 1.1 } }, beforeId);
      }
      if (!map.getLayer("st-recon-counties-sel-line")) {
        map.addLayer({ id: "st-recon-counties-sel-line", type: "line", source: "st-recon-counties", filter: ["==", ["get", "geoid"], ""], paint: { "line-color": pal.selLine, "line-width": 2.4 } }, beforeId);
      }
      // Matching clickable + keyboard-accessible county labels at verified interior points (z-index below fishing markers)
      gj.features.forEach(function (f) {
        var p = f.properties || {};
        if (!p.geoid || !Array.isArray(p.centroid) || p.centroid.length < 2) return;
        var b = document.createElement("button");
        b.type = "button";
        b.className = "st-county-label";
        b.textContent = p.name;
        b.setAttribute("data-county-geoid", p.geoid);
        b.setAttribute("data-county-name", p.name);
        b.setAttribute("aria-label", (p.label || (p.name + " County")) + " fishing area");
        b.setAttribute("aria-pressed", "false");
        b.addEventListener("click", function (ev) {
          ev.stopPropagation();
          selectReconCounty(p.geoid, b);
        });
        new maplibregl.Marker({ element: b, anchor: "center" }).setLngLat(p.centroid).addTo(map);
        countyLabels[p.geoid] = b;
      });
      scheduleCountyLabelReconcile();
      setTimeout(scheduleCountyLabelReconcile, 300);
      setTimeout(scheduleCountyLabelReconcile, 1300);
      map.on("moveend", scheduleCountyLabelReconcile);
      map.on("zoomend", scheduleCountyLabelReconcile);
      window.addEventListener("resize", scheduleCountyLabelReconcile);
      window.addEventListener("salish:card-close", scheduleCountyLabelReconcile);
      if (window.MutationObserver) {
        var cMo = new MutationObserver(scheduleCountyLabelReconcile);
        if (document.body) cMo.observe(document.body, { attributes: true, attributeFilter: ["class"] });
        ["mapStatus", "shellWarning", "stCondBar", "card"].forEach(function (cid) {
          var el = document.getElementById(cid);
          if (el) cMo.observe(el, { attributes: true, attributeFilter: ["hidden", "class", "style"] });
        });
      }
      // Polygon shape click: real marker/pin taps ALWAYS take priority over county polygons!
      map.on("click", function (e) {
        if (!window.SalishReconA || !window.SalishReconA.isOn()) return;
        var origTarget = e && e.originalEvent && e.originalEvent.target;
        if (origTarget && origTarget.closest && origTarget.closest(".mk, .wpill, .lt-pin, .coast-pin, .maplibregl-marker:not(.st-county-label), .maplibregl-ctrl, #card, #layers, #sheet")) return;
        var activePinLayers = COUNTY_PIN_LAYERS.filter(function (id) { return !!map.getLayer(id); });
        if (activePinLayers.length && map.queryRenderedFeatures(e.point, { layers: activePinLayers }).length > 0) return;
        if (!map.getLayer("st-recon-counties-fill")) return;
        var hits = map.queryRenderedFeatures(e.point, { layers: ["st-recon-counties-fill"] });
        if (!hits || !hits.length) return;
        var geoid = hits[0].properties && hits[0].properties.geoid;
        if (geoid) selectReconCounty(geoid, countyLabels[geoid] || null);
      });
      window.addEventListener("salish:theme", function () {
        var np = countyThemeColors();
        try {
          if (map.getLayer("st-recon-counties-fill")) map.setPaintProperty("st-recon-counties-fill", "fill-color", np.fill);
          if (map.getLayer("st-recon-counties-line")) map.setPaintProperty("st-recon-counties-line", "line-color", np.line);
          if (map.getLayer("st-recon-counties-sel")) map.setPaintProperty("st-recon-counties-sel", "fill-color", np.selFill);
          if (map.getLayer("st-recon-counties-sel-line")) map.setPaintProperty("st-recon-counties-sel-line", "line-color", np.selLine);
        } catch (e) {}
      });
      window.addEventListener("salish:card-close", function () {
        if (!selectedCountyGeoid) return;
        var ret = countyReturnEl;
        selectedCountyGeoid = null;
        countyReturnEl = null;
        syncCountyHighlight(map);
        if (ret && ret.focus && document.body.contains(ret) && ret.offsetParent !== null) {
          setTimeout(function () { try { ret.focus({ preventScroll: true }); } catch (e) {} }, 0);
        }
      });
      window.SalishReconCounties = {
        ready: true,
        count: gj.features.length,
        selectCounty: selectReconCounty,
        getSelected: function () { return selectedCountyGeoid; },
        clear: function () { selectedCountyGeoid = null; syncCountyHighlight(map); }
      };
      if (window.SalishReconA) {
        window.SalishReconA.selectCounty = selectReconCounty;
        window.SalishReconA.getSelectedCounty = function () { return selectedCountyGeoid; };
      }
      window.dispatchEvent(new CustomEvent("salish:recon-counties-ready", { detail: { count: gj.features.length } }));
    }).catch(function () {});
  }

  // ---- NOAA contour-anchored kind:troll_zone saltwater corridors (ALPHA-01 Item 2) ----
  var trollMounted = false, trollData = null, selectedTrollId = null, trollMarkers = [];
  var trollTapSeq = 0, pendingTrollTap = null, trollSyncCardFn = null;
  function trollColors() {
    var dark = document.documentElement.dataset.theme === "dark";
    return dark
      ? { fill: "#D9B44A", line: "#D9B44A", selFill: "#E8C772", selLine: "#F3EFE4" }
      : { fill: "#C9A441", line: "#8A6A12", selFill: "#C9A441", selLine: "#142822" };
  }
  function trollSaltEnabled() {
    var st = window.SalishModes && window.SalishModes.get ? window.SalishModes.get() : null;
    if (!st) return true;
    return !(st.water === "fresh" || st.activity === "rivers" || st.activity === "clam");
  }
  function injectTrollZoneCss() {
    if (document.getElementById("stTrollZoneCss")) return;
    var s = document.createElement("style");
    s.id = "stTrollZoneCss";
    s.textContent = [
      ".st-troll-mk{position:absolute;top:0;left:0;display:inline-flex;align-items:center;justify-content:center;width:44px;height:44px;padding:0;margin:0;border:0;border-radius:999px;background:transparent;cursor:pointer;z-index:2;box-sizing:border-box}",
      ".st-troll-mk:focus-visible{outline:3px solid #D9B44A;outline-offset:2px}",
      ".st-troll-mk i{display:block;width:16px;height:16px;border-radius:4px;transform:rotate(45deg);background:rgba(201,164,65,.92);border:2px solid #142822;box-shadow:0 1px 4px rgba(14,31,27,.45);flex:none}",
      "html[data-theme='dark'] .st-troll-mk i{background:rgba(217,180,74,.94);border-color:#F3EFE4;box-shadow:0 1px 5px rgba(0,0,0,.6)}",
      ".st-troll-mk:hover i,.st-troll-mk:focus-visible i{transform:rotate(45deg) scale(1.16)}",
      ".st-troll-callout{margin:10px 0 12px;padding:10px 12px;border-radius:10px;border:1.5px dashed #8A6A12;background:rgba(201,164,65,.14);color:var(--ink,#142822);font:500 16px/1.38 var(--sans,Inter,system-ui,sans-serif)}",
      "html[data-theme='dark'] .st-troll-callout{border-color:#D9B44A;background:rgba(217,180,74,.14);color:#F3EFE4}",
      ".st-troll-callout b{display:block;font-weight:700;margin-bottom:3px}",
      ".st-troll-callout small{display:block;font-size:14px;opacity:.92;margin-top:4px}"
    ].join("");
    document.head.appendChild(s);
  }
  function renderTrollCardCallout(props) {
    var card = document.getElementById("card");
    if (!card) return;
    var old = card.querySelector(".st-troll-callout");
    if (old) old.remove();
    if (!props || !card.classList.contains("open")) return;
    var box = document.createElement("aside");
    box.className = "st-troll-callout";
    box.setAttribute("data-troll-zone", props.id || "");
    box.setAttribute("data-spot-id", props.spot_id || "");
    box.setAttribute("aria-label", "NOAA shelf troll zone callout");
    var sub = Array.isArray(props.subzones) && props.subzones.length ? " (" + props.subzones.join(" · ") + ")" : "";
    var contourTxt = String(props.shelf_contours_ft_mllw || "60–180 ft MLLW").replace(/\s*\(NOAA[^)]*\)/i, "").trim();
    box.innerHTML =
      "<b>" + esc(props.name || "Troll Zone") + esc(sub) + "</b>" +
      "<span>" + esc(props.boundary_callout || "") + "</span>" +
      "<small>Approximate " + esc(contourTxt) + " anchor contours (depths vary; no catch advice) · " +
      esc(props.wac_reference || "WAC 220-311-010") +
      " · Not yet verified against owner charts · Planning only, not navigation.</small>";
    var host = card.querySelector(".rb-body, .card-scroll, .rb-card") || card;
    var anchor = host.querySelector(".rb-banner, .rb-a-facts, .rb-facts-grid, .rb-sec");
    if (anchor && anchor.parentNode) anchor.parentNode.insertBefore(box, anchor.nextSibling);
    else host.appendChild(box);
  }
  function resolveActiveTrollFeature(gj, cardEl) {
    if (!gj || !Array.isArray(gj.features) || !cardEl || !cardEl.classList.contains("open")) return null;
    // 1. Canonical active kind=hole + exact spot ID (URL query, SalishIntent, or card data attribute)
    var qs = null;
    try { qs = new URLSearchParams(location.search || ""); } catch (e) {}
    var qKind = qs ? (qs.get("kind") || "").toLowerCase() : "";
    var qSpot = qs ? (qs.get("spot") || "").toLowerCase() : "";
    var intentPlan = window.SalishIntent && window.SalishIntent.read ? (window.SalishIntent.read().plan || null) : null;
    var activeSpotId = (qKind === "hole" && qSpot) ? qSpot
      : (intentPlan && intentPlan.kind === "hole" && intentPlan.spot ? String(intentPlan.spot).toLowerCase() : "");
    var cardSpotAttr = cardEl.getAttribute("data-spot-id") || cardEl.getAttribute("data-rb-id") ||
      (cardEl.querySelector("[data-spot-id]") && cardEl.querySelector("[data-spot-id]").getAttribute("data-spot-id")) || "";
    if (!activeSpotId && cardSpotAttr) activeSpotId = String(cardSpotAttr).toLowerCase();
    // Scope heading check to actual card heading ONLY (never scan body/boundary text!)
    var hdEl = cardEl.querySelector(".rb-htitle, h1, h2, h3");
    var heading = hdEl ? (hdEl.textContent || "").trim().toLowerCase() : "";
    if (activeSpotId) {
      var byIdMatch = gj.features.find(function (x) {
        return x.properties && String(x.properties.spot_id || "").toLowerCase() === activeSpotId;
      });
      if (!byIdMatch) return null; // Never assign a corridor by title to a different known ID!
      if (!heading ||
          (activeSpotId === "possession-point" && heading.indexOf("possession") >= 0) ||
          (activeSpotId === "jefferson-head" && heading.indexOf("jefferson") >= 0) ||
          (activeSpotId === "shipwreck-humpy-hollow" && (heading.indexOf("shipwreck") >= 0 || heading.indexOf("picnic") >= 0 || heading.indexOf("meadowdale") >= 0))) {
        return byIdMatch;
      }
      return null;
    }
    // Heading fallback ONLY when no known ID exists on URL/intent/card
    if (!heading || (qKind && qKind !== "hole") || (qSpot && qSpot !== "")) return null;
    if (heading.indexOf("possession point") >= 0 || heading.indexOf("possession bar") >= 0) {
      return gj.features.find(function (x) { return x.properties && x.properties.spot_id === "possession-point"; }) || null;
    }
    if (heading.indexOf("jefferson head") >= 0) {
      return gj.features.find(function (x) { return x.properties && x.properties.spot_id === "jefferson-head"; }) || null;
    }
    if (heading.indexOf("shipwreck") >= 0) {
      return gj.features.find(function (x) { return x.properties && x.properties.spot_id === "shipwreck-humpy-hollow"; }) || null;
    }
    return null;
  }
  function syncTrollZoneVisibility(map) {
    if (!map || !trollMounted || !trollData) return;
    var saltOn = trollSaltEnabled();
    var z = typeof map.getZoom === "function" ? map.getZoom() : 9;
    var showBands = saltOn && (z >= 10.5 || !!selectedTrollId);
    var bandVis = showBands ? "visible" : "none";
    var fil = selectedTrollId && z < 10.5 ? ["==", ["get", "id"], selectedTrollId] : ["all"];
    try {
      if (map.getLayer("st-troll-zones-fill")) {
        map.setLayoutProperty("st-troll-zones-fill", "visibility", bandVis);
        map.setFilter("st-troll-zones-fill", fil);
      }
      if (map.getLayer("st-troll-zones-line")) {
        map.setLayoutProperty("st-troll-zones-line", "visibility", bandVis);
        map.setFilter("st-troll-zones-line", fil);
      }
      if (map.getLayer("st-troll-zones-sel-line")) {
        map.setLayoutProperty("st-troll-zones-sel-line", "visibility", saltOn && selectedTrollId ? "visible" : "none");
        map.setFilter("st-troll-zones-sel-line", ["==", ["get", "id"], selectedTrollId || ""]);
      }
    } catch (e) {}
    var showCompact = saltOn && z < 10.5;
    trollMarkers.forEach(function (item) {
      item.el.style.display = showCompact ? "" : "none";
    });
  }
  function cancelPendingTrollTap(clearSelection, map) {
    ++trollTapSeq;
    pendingTrollTap = null;
    if (clearSelection && selectedTrollId) {
      selectedTrollId = null;
      if (map) syncTrollZoneVisibility(map);
    }
  }
  function cardMatchesTrollProps(cardEl, props) {
    if (!props || !cardEl || !cardEl.classList.contains("open") || cardEl.hidden) return false;
    var active = resolveActiveTrollFeature(trollData, cardEl);
    if (!active || !active.properties) return false;
    return active.properties.id === props.id ||
      (props.spot_id && String(active.properties.spot_id || "").toLowerCase() === String(props.spot_id).toLowerCase());
  }
  function reconcileTrollAfterFailedOpen(map) {
    if (typeof trollSyncCardFn === "function") trollSyncCardFn();
    else { selectedTrollId = null; syncTrollZoneVisibility(map); }
  }
  function runPendingTrollOpen(tap) {
    if (!tap || tap.seq !== trollTapSeq || !trollSaltEnabled()) {
      if (pendingTrollTap === tap) pendingTrollTap = null;
      return;
    }
    if (!window.SalishHotspots || typeof window.SalishHotspots.open !== "function") return;
    tap.phase = "opening";
    var openPromise;
    try {
      openPromise = Promise.resolve(window.SalishHotspots.open(tap.props.spot_id));
    } catch (err) {
      openPromise = Promise.reject(err);
    }
    openPromise.then(function (ok) {
      if (tap.seq !== trollTapSeq) return;
      if (pendingTrollTap === tap) pendingTrollTap = null;
      if (ok !== true || !trollSaltEnabled()) {
        reconcileTrollAfterFailedOpen(tap.map);
        return;
      }
      var cardEl = document.getElementById("card");
      if (!cardMatchesTrollProps(cardEl, tap.props)) {
        reconcileTrollAfterFailedOpen(tap.map);
        return;
      }
      selectedTrollId = tap.props.id;
      syncTrollZoneVisibility(tap.map);
      renderTrollCardCallout(tap.props);
    }).catch(function () {
      if (tap.seq !== trollTapSeq) return;
      if (pendingTrollTap === tap) pendingTrollTap = null;
      reconcileTrollAfterFailedOpen(tap.map);
    });
  }
  function selectTrollZoneByProps(map, props, openSpot) {
    if (props && openSpot && !trollSaltEnabled()) {
      cancelPendingTrollTap(true, map);
      return;
    }
    var seq = ++trollTapSeq;
    pendingTrollTap = null;
    selectedTrollId = props ? props.id : null;
    syncTrollZoneVisibility(map);
    if (props && openSpot && props.spot_id) {
      var tap = { seq: seq, props: props, map: map, phase: "queued" };
      pendingTrollTap = tap;
      if (window.SalishHotspots && typeof window.SalishHotspots.open === "function") {
        runPendingTrollOpen(tap);
      }
    }
    try { window.dispatchEvent(new CustomEvent("salish:troll-zone-selected", { detail: { id: selectedTrollId, props: props || null } })); } catch (e) {}
  }
  function mountTrollZones(map) {
    if (trollMounted || !map || typeof map.addSource !== "function") return;
    trollMounted = true;
    injectTrollZoneCss();
    var req = window.fetchOnce ? window.fetchOnce("./data/troll_zones.geojson", { cache: "no-cache" }) : fetch("./data/troll_zones.geojson", { cache: "no-cache" }).then(function (r) { if (!r.ok) throw new Error("HTTP " + r.status); return r.json(); });
    req.then(function (gj) {
      if (!gj || !Array.isArray(gj.features)) return;
      trollData = gj;
      var pal = trollColors();
      if (!map.getSource("st-troll-zones")) {
        map.addSource("st-troll-zones", { type: "geojson", data: gj, attribution: "Troll zones: NOAA OCS BlueTopo (planning only)" });
      }
      var beforeId = ["hs-area", "hs-hit", "pl-launch-hit", "st-dot"].find(function (id) { return !!map.getLayer(id); });
      if (!map.getLayer("st-troll-zones-fill")) {
        map.addLayer({
          id: "st-troll-zones-fill", type: "fill", source: "st-troll-zones",
          layout: { visibility: "none" },
          paint: { "fill-color": pal.fill, "fill-opacity": 0.12 }
        }, beforeId);
      }
      if (!map.getLayer("st-troll-zones-line")) {
        map.addLayer({
          id: "st-troll-zones-line", type: "line", source: "st-troll-zones",
          layout: { visibility: "none" },
          paint: { "line-color": pal.line, "line-width": 2, "line-dasharray": [4, 3], "line-opacity": 0.85 }
        }, beforeId);
      }
      if (!map.getLayer("st-troll-zones-sel-line")) {
        map.addLayer({
          id: "st-troll-zones-sel-line", type: "line", source: "st-troll-zones",
          filter: ["==", ["get", "id"], ""],
          layout: { visibility: "none" },
          paint: { "line-color": pal.selLine, "line-width": 2.6, "line-dasharray": [4, 2], "line-opacity": 0.95 }
        }, beforeId);
      }
      gj.features.forEach(function (f) {
        var p = f.properties || {};
        if (!Array.isArray(p.centroid) || p.centroid.length < 2) return;
        var b = document.createElement("button");
        b.type = "button";
        b.className = "st-troll-mk";
        b.setAttribute("data-troll-id", p.id || "");
        b.setAttribute("data-spot-id", p.spot_id || "");
        var mkLabel = (p.name || "Troll zone") + " shelf corridor (planning only)";
        b.innerHTML = '<i aria-hidden="true"></i>';
        b.addEventListener("click", function (ev) {
          ev.stopPropagation();
          selectTrollZoneByProps(map, p, true);
        });
        new maplibregl.Marker({ element: b, anchor: "center" }).setLngLat(p.centroid).addTo(map);
        // MapLibre overwrites aria-label to "Map marker" during Marker construction; restore accessible name after addTo().
        b.setAttribute("aria-label", mkLabel);
        b.setAttribute("title", mkLabel);
        trollMarkers.push({ props: p, el: b });
      });
      map.on("click", "st-troll-zones-fill", function (e) {
        var origTarget = e && e.originalEvent && e.originalEvent.target;
        if (origTarget && origTarget.closest && origTarget.closest(".mk, .wpill, .lt-pin, .coast-pin, .st-troll-mk, .maplibregl-ctrl, #card, #layers, #sheet")) return;
        // Point/marker symbol layers ALWAYS win over underlying troll corridor band
        if (e && e.point && typeof map.queryRenderedFeatures === "function") {
          var pointLayers = ["hs-hit", "hs-area", "hs-pt", "hs-dot", "pl-launch-hit", "pl-pier-hit", "pl-beach-hit", "st-dot", "w-hit", "w-pt", "wp-dot", "wind-dot"]
            .filter(function (lid) { return !!map.getLayer(lid); });
          if (pointLayers.length) {
            var hits = map.queryRenderedFeatures(e.point, { layers: pointLayers });
            if (hits && hits.length) return;
          }
        }
        var f = e && e.features && e.features[0];
        if (!f || !f.properties) return;
        var full = (gj.features.find(function (x) { return x.properties && x.properties.id === f.properties.id; }) || {}).properties || f.properties;
        selectTrollZoneByProps(map, full, true);
      });
      map.on("zoomend", function () { syncTrollZoneVisibility(map); });
      window.addEventListener("salish:hotspots-ready", function () {
        var tap = pendingTrollTap;
        if (!tap || tap.phase !== "queued" || tap.seq !== trollTapSeq) return;
        if (!trollSaltEnabled()) { cancelPendingTrollTap(true, map); return; }
        runPendingTrollOpen(tap);
      });
      window.addEventListener("salish:activity", function (e) {
        if (!(e && e.detail && e.detail.place)) {
          cancelPendingTrollTap(!trollSaltEnabled(), map);
        }
        if (!trollSaltEnabled()) {
          selectedTrollId = null;
          renderTrollCardCallout(null);
        }
        syncTrollZoneVisibility(map);
      });
      window.addEventListener("salish:card-close", function () {
        cancelPendingTrollTap(true, map);
        renderTrollCardCallout(null);
      });
      window.addEventListener("keydown", function (e) {
        if (e && e.key === "Escape" && pendingTrollTap) {
          cancelPendingTrollTap(true, map);
        }
      });
      window.addEventListener("salish:card", function (e) {
        if (!pendingTrollTap) return;
        if (pendingTrollTap.phase === "queued") {
          cancelPendingTrollTap(false, map);
          if (typeof trollSyncCardFn === "function") trollSyncCardFn();
          return;
        }
        var ref = e && e.detail && e.detail.ref;
        var wantSpot = String(pendingTrollTap.props.spot_id || "").toLowerCase();
        var matchesRef = !!(ref && ref.kind === "hole" && String(ref.id || "").toLowerCase() === wantSpot);
        var matchesDom = !ref && cardMatchesTrollProps(document.getElementById("card"), pendingTrollTap.props);
        if (!matchesRef && !matchesDom) {
          cancelPendingTrollTap(false, map);
          if (typeof trollSyncCardFn === "function") trollSyncCardFn();
        }
      });
      window.addEventListener("salish:theme", function () {
        var np = trollColors();
        try {
          if (map.getLayer("st-troll-zones-fill")) map.setPaintProperty("st-troll-zones-fill", "fill-color", np.fill);
          if (map.getLayer("st-troll-zones-line")) map.setPaintProperty("st-troll-zones-line", "line-color", np.line);
          if (map.getLayer("st-troll-zones-sel-line")) map.setPaintProperty("st-troll-zones-sel-line", "line-color", np.selLine);
        } catch (e) {}
      });
      // Sync selected troll zone when a matching Recon spot card opens or switches (handles async either order)
      var syncTrollFromCard = function () {
        var cardEl = document.getElementById("card");
        if (!cardEl || !cardEl.classList.contains("open")) {
          if (!pendingTrollTap && selectedTrollId) { selectedTrollId = null; syncTrollZoneVisibility(map); }
          renderTrollCardCallout(null);
          return;
        }
        var match = resolveActiveTrollFeature(gj, cardEl);
        var nextId = match && match.properties ? match.properties.id : null;
        if (!pendingTrollTap || (nextId && pendingTrollTap.props && nextId === pendingTrollTap.props.id)) {
          if (selectedTrollId !== nextId) {
            selectedTrollId = nextId;
            syncTrollZoneVisibility(map);
          }
        }
        var existingCallout = cardEl.querySelector(".st-troll-callout");
        var existingId = existingCallout ? existingCallout.getAttribute("data-troll-zone") : null;
        if (existingId !== nextId) {
          renderTrollCardCallout(match ? match.properties : null);
        }
      };
      trollSyncCardFn = syncTrollFromCard;
      if (window.MutationObserver) {
        var cardEl = document.getElementById("card");
        if (cardEl) {
          new MutationObserver(function () {
            requestAnimationFrame(syncTrollFromCard);
          }).observe(cardEl, { attributes: true, attributeFilter: ["class", "data-spot-id", "data-rb-id"], childList: true, subtree: false });
        }
      }
      window.addEventListener("popstate", function () {
        cancelPendingTrollTap(false, map);
        setTimeout(syncTrollFromCard, 120);
      });
      syncTrollZoneVisibility(map);
      // Resync immediately in case a direct URL card (e.g. ?kind=hole&spot=possession-point) opened before fetch completed
      syncTrollFromCard();
      setTimeout(syncTrollFromCard, 350);
      window.SalishTrollZones = {
        ready: true,
        count: gj.features.length,
        metadata: gj.metadata || {},
        features: gj.features,
        selectBySpotId: function (sid) {
          var f = gj.features.find(function (x) { return x.properties && x.properties.spot_id === sid; });
          selectTrollZoneByProps(map, f ? f.properties : null, false);
          return !!f;
        },
        getSelected: function () { return selectedTrollId; },
        clear: function () { cancelPendingTrollTap(true, map); syncTrollZoneVisibility(map); }
      };
      window.dispatchEvent(new CustomEvent("salish:troll-zones-ready", { detail: { count: gj.features.length } }));
    }).catch(function () {});
  }

  function start() {
    if (window.SalishMap) {
      mountTrollZones(window.SalishMap);
    }
    if (window.SalishMap && window.SalishReconA && window.SalishReconA.isOn && window.SalishReconA.isOn()) {
      mountReconACounties(window.SalishMap);
    }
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
  window.addEventListener("salish:engine", function () {
    if (window.SalishMap) mountTrollZones(window.SalishMap);
    if (window.SalishMap && window.SalishReconA && window.SalishReconA.isOn && window.SalishReconA.isOn()) {
      mountReconACounties(window.SalishMap);
    }
  });

  window.SalishWaters = {
    ready: ready, open: open, close: close,
    openWater: function (id) { open(id); },
    openCard: function (id, preserve) {
      var w = byId(id);
      if (w) { openCard(w, preserve === true); return Promise.resolve(true); }
      var gen = ++showGen;
      loadWaters();
      return ready.then(function () {
        if (gen !== showGen) return false;
        var found = byId(id);
        if (!found) return false;
        openCard(found, preserve === true);
        return true;
      }).catch(function () { return false; });
    },
    show: function (on) {
      var lGen = ++showLayerGen;
      if (window.SalishFetch) window.SalishFetch.needDetails();
      ready.then(function () {
        if (lGen !== showLayerGen) return;
        if (data && window.SalishMap) addMarkers(window.SalishMap);
        setLayer(on);
      });
    },
    waters: function () { return data ? data.waters.slice() : []; },
    inNow: function (id) { var w = byId(id); return w ? inNow(w).map(function (x) { return { id: x.run.id, species: x.run.species, name: x.run.name, strength: x.s }; }) : []; },
    calendarHTML: function (id, opts) { var w = byId(id); return w ? calendarHTML(w, Object.assign({ compact: true }, opts || {})) : ""; },
    byId: byId, caveatBanner: waterCaveatBanner, syncPillClearance: syncPillClearance,
    rigsFor: function (id) { var w = byId(id); return w ? matchRigsForWater(w, inNow(w)).rigs : []; },
    forLake: forLake, appendTo: appendTo, colors: COLOR
  };
  if (window.SalishCardState) window.SalishCardState.restore("water", function (id, wanted) {
    loadWaters();
    ready.then(function () {
      var w = byId(id);
      if (w && wanted()) openCard(w, true);
    });
  });
})();
