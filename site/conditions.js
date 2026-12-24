// SalishTides live conditions, inside cards and sheets only (DESIGN.md: nothing
// new on the map). Reads three collector outputs (docs/DATA_COLLECTORS.md):
//  - ./data/rivers.json      USGS flow / stage / water temp + 24 h trend per gauge,
//                            keyed to waters.json ids → "River now" row in river cards
//  - ./data/counts.json      WDFW hatchery trap estimates (last 7 / 30 days),
//                            WDFW Ballard Locks counts, and Columbia River DART
//                            dam counts (hidden when stale or unavailable).
//  - ./data/water_temp.json  NOAA NDBC / CO-OPS sea temperature → one line in salt-water
//                            spot cards when a station is within ~20 km.
// Fail-closed: a missing file, a non-ok status or an old reading shows its age or
// nothing; no value is ever guessed.
// API: window.SalishConditions.{ready, waterHTML(id), hatcheryHot(days), seaTempNear(lat, lon)}
(function () {
  "use strict";
  var HOUR = 3600000, TEMP_KM = 20, STALE_H = 6, COUNTS_STALE_H = 72;
  var rivers = null, counts = null, temps = null;

  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }
  function safeURL(u) { return /^https:\/\//i.test(u || "") ? u : ""; }
  function getJSON(u) {
    if (window.fetchOnce) return window.fetchOnce(u);
    return fetch(u, { cache: "no-store" }).then(function (r) { if (!r.ok) throw new Error("HTTP " + r.status); return r.json(); });
  }
  function num(n) { return Number(n).toLocaleString("en-US"); }
  function when(iso) {
    var t = Date.parse(iso), age = Date.now() - t;
    var clock = window.SalishTime && window.SalishTime.clock ? window.SalishTime.clock(t) :
      new Date(t).toLocaleString("en-US", { timeZone: "America/Los_Angeles", hour: "numeric", minute: "2-digit" });
    if (age > 20 * HOUR) {
      var day = new Date(t).toLocaleString("en-US", { timeZone: "America/Los_Angeles", weekday: "short", month: "short", day: "numeric" });
      return day + " " + clock + " PT";
    }
    return clock + " PT";
  }
  function ageH(iso) { var t = Date.parse(iso); return isNaN(t) ? Infinity : (Date.now() - t) / HOUR; }
  function shortDay(iso) {
    var m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso || "");
    return m ? new Date(Date.UTC(+m[1], +m[2] - 1, +m[3], 12)).toLocaleDateString("en-US", { timeZone: "UTC", month: "short", day: "numeric" }) : "";
  }
  var KEEP = { FCF: 1, "II": 1 };
  function title(s) {
    return String(s || "").toLowerCase().split(/\s+/).map(function (w) { var u = w.toUpperCase(); return KEEP[u] ? u : w.charAt(0).toUpperCase() + w.slice(1); }).join(" ");
  }
  function gaugeName(n) { return title(String(n || "").replace(/,\s*WA$/i, "")).replace(/\bRiver\b/, "R.").replace(/\bNear\b/, "near").replace(/\bAt\b/, "at").replace(/\bAbove\b/, "above").replace(/\bBelow\b/, "below"); }

  var css = document.createElement("style");
  css.id = "conditions-css";
  css.textContent = [
    ".cx{margin:12px 0 0;padding:10px 12px;border-radius:12px;border:1px solid var(--st-chalk-line,rgba(241,245,249,.12));background:var(--st-board-elevated,#0F1622)}",
    ".cx-k{display:flex;align-items:baseline;justify-content:space-between;gap:8px;margin:0 0 4px;font-size:12px;font-weight:700;letter-spacing:.08em;text-transform:uppercase;color:var(--st-chalk-muted,#94A3B8)}",
    ".cx-k span{font-weight:600;letter-spacing:0;text-transform:none;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}",
    ".cx-v{display:flex;flex-wrap:wrap;align-items:baseline;gap:2px 12px;font-size:14px}",
    ".cx-v b{font-size:16px;font-weight:700;font-variant-numeric:tabular-nums}",
    ".cx-v small{font-size:14px;color:var(--st-chalk-muted,#94A3B8)}",
    ".cx-m{white-space:nowrap}",
    ".cx-sub{margin:0 0 4px;font-size:14px;color:var(--st-chalk-muted,#94A3B8)}",
    ".cx-tr{white-space:nowrap;display:inline-flex;align-items:center;gap:4px;font-size:14px;font-weight:650}",
    ".cx-tr.rising{color:var(--st-signal-active,#22D3EE)}.cx-tr.falling{color:var(--st-signal-warn,#F59E0B)}.cx-tr.steady{color:var(--st-chalk-muted,#94A3B8)}",
    ".cx-tr svg{width:14px;height:14px}",
    ".cx-f{margin:6px 0 0;font-size:12px;line-height:1.45;color:var(--st-chalk-muted,#94A3B8)}",
    ".cx-f a{color:var(--st-signal-active,#22D3EE)}",
    ".cx-old{color:var(--st-signal-warn,#F59E0B)}",
    ".cx-reaches{margin:10px 0 0;padding:8px 0 0;border-top:1px solid var(--st-chalk-line,rgba(241,245,249,.12))}",
    ".cx-reach{display:flex;flex-wrap:wrap;align-items:baseline;justify-content:space-between;gap:4px 10px;padding:4px 0;font-size:12px;color:var(--st-chalk-muted,#94A3B8)}",
    ".cx-reach b{color:var(--st-chalk-primary,#F1F5F9);font-weight:650;font-variant-numeric:tabular-nums}",
    ".cx-reach a{color:var(--st-signal-active,#22D3EE);white-space:nowrap}",
    ".cx-list{list-style:none;margin:0;padding:0}",
    ".cx-list li{display:flex;align-items:baseline;gap:8px;padding:3px 0;font-size:14px}",
    ".cx-list li b{min-width:44px;text-align:right;font-variant-numeric:tabular-nums}",
    ".cx-list li small{font-size:12px;color:var(--muted)}",
    ".cx-list li>small{margin-left:auto;text-align:right}",
    ".cx-sea{display:flex;align-items:center;gap:10px;margin:12px 0 0;font-size:14px;line-height:1.35}",
    ".cx-sea svg{flex:none;width:18px;height:18px}",
    ".cx-sea small{display:block;font-size:12px;color:var(--muted)}.cx-sea a{color:var(--teal)}"
  ].join("\n");
  document.head.appendChild(css);

  // ---- River now (USGS) ----
  var ARROW = {
    rising: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 4l7 8h-4.5v8h-5v-8H5z" fill="currentColor"/></svg>',
    falling: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 20l7-8h-4.5V4h-5v8H5z" fill="currentColor"/></svg>',
    steady: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 9.5h11V5l7 7-7 7v-4.5H4z" fill="currentColor"/></svg>'
  };
  function reachGaugeHTML(g) {
    if (!g) return "";
    var page = safeURL(g.page_url) || "https://waterdata.usgs.gov/";
    var rd = g.readings || {}, f = rd.flow_cfs, s = rd.stage_ft, t = rd.water_temp_c;
    var latest = [f, s, t].filter(function (x) { return x && x.value != null && x.observed_utc; }).sort(function (a, b) { return Date.parse(b.observed_utc) - Date.parse(a.observed_utc); })[0];
    if (g.status !== "ok" || !latest) {
      return '<div class="cx-reach"><span>' + esc(gaugeName(g.name)) + ' · unavailable</span><a href="' + esc(page) + '" target="_blank" rel="noopener">USGS gauge ↗</a></div>';
    }
    var old = ageH(latest.observed_utc) > STALE_H;
    var parts = [];
    if (f && f.value != null) parts.push("<b>" + num(Math.round(f.value)) + " cfs</b>");
    if (g.trend_24h && ARROW[g.trend_24h.direction]) parts.push(esc(g.trend_24h.direction));
    if (s && s.value != null) parts.push("<b>" + esc(s.value.toFixed(1)) + " ft</b>");
    parts.push(old
      ? '<span class="cx-old">stale · last reading ' + esc(when(latest.observed_utc)) + "</span>"
      : "as of " + esc(when(latest.observed_utc)));
    return '<div class="cx-reach"><span>' + esc(gaugeName(g.name)) + ": " + parts.join(" · ") + '</span><a href="' + esc(page) + '" target="_blank" rel="noopener">USGS gauge ↗</a></div>';
  }
  function riverHTML(id) {
    if (!rivers || rivers.status !== "ok" || !rivers.waters || !rivers.waters[id]) return "";
    var wEntry = rivers.waters[id], primaryId = wEntry.primary, g = rivers.gauges[primaryId];
    if (!g) return "";
    var page = safeURL(g.page_url) || "https://waterdata.usgs.gov/";
    var head = '<p class="cx-k">River now<span>' + esc(gaugeName(g.name)) + "</span></p>";
    var extras = (wEntry.gauges || []).filter(function (sid) { return sid !== primaryId && rivers.gauges[sid]; }).map(function (sid) { return reachGaugeHTML(rivers.gauges[sid]); }).join("");
    var extraBlock = extras ? '<div class="cx-reaches"><p class="cx-k">Other reach gauge</p>' + extras + "</div>" : "";
    var rd = g.readings || {}, f = rd.flow_cfs, s = rd.stage_ft, t = rd.water_temp_c;
    var latest = [f, s, t].filter(function (x) { return x && x.value != null && x.observed_utc; }).sort(function (a, b) { return Date.parse(b.observed_utc) - Date.parse(a.observed_utc); })[0];
    if (g.status !== "ok" || !latest) {
      return '<div class="cx cx-river">' + head + '<p class="cx-f">This USGS gauge isn\'t reporting right now. <a href="' + esc(page) + '" target="_blank" rel="noopener">USGS gauge ↗</a></p>' + extraBlock + "</div>";
    }
    var old = ageH(latest.observed_utc) > STALE_H, v = [];
    if (f && f.value != null) v.push('<span class="cx-m"><b>' + num(Math.round(f.value)) + "</b> <small>cfs</small></span>");
    var tr = g.trend_24h;
    if (f && f.value != null && tr && ARROW[tr.direction]) {
      var pct = tr.change_pct != null ? Math.abs(Math.round(tr.change_pct)) + "% " : "";
      v.push('<span class="cx-tr ' + tr.direction + '">' + ARROW[tr.direction] + esc(tr.direction) + (tr.direction === "steady" ? "" : " " + esc(pct)) + " <small>in 24h</small></span>");
    }
    if (s && s.value != null) v.push('<span class="cx-m"><b>' + esc(s.value.toFixed(1)) + "</b> <small>ft stage</small></span>");
    if (t && t.value != null) v.push('<span class="cx-m"><b>' + esc(t.value_f != null ? Math.round(t.value_f) : Math.round(t.value * 9 / 5 + 32)) + "°F</b> <small>water</small></span>");
    return '<div class="cx cx-river">' + head + '<div class="cx-v">' + v.join("") + "</div>" +
      '<p class="cx-f"><span class="' + (old ? "cx-old" : "") + '">' + (old ? "Last reading " : "USGS reading ") + esc(when(latest.observed_utc)) + "</span> · provisional · " +
      '<a href="' + esc(page) + '" target="_blank" rel="noopener">USGS gauge ↗</a></p>' + extraBlock + "</div>";
  }

  // ---- Fish at the hatchery (WDFW trap estimates) ----
  function hatch() { return counts && counts.status === "ok" && counts.hatchery && counts.hatchery.status === "ok" && Array.isArray(counts.hatchery.groups) ? counts.hatchery : null; }
  function countsFresh() { return !!(counts && ageH(counts.generated_utc) <= COUNTS_STALE_H); }
  function fishWord(g) { var w = (g.run ? g.run + " " : "") + String(g.species || "").toLowerCase(); return w.charAt(0).toUpperCase() + w.slice(1); }
  function countText(a, j) { return (a ? num(a) + " adult" + (a === 1 ? "" : "s") : "") + (a && j ? " + " : "") + (j ? num(j) + " jack" + (j === 1 ? "" : "s") : ""); }
  function hatcheryHTML(id) {
    var h = hatch();
    if (!h || !countsFresh()) return "";
    var gs = h.groups.filter(function (g) { return g.water_id === id && (g.adult_7d > 0 || g.jack_7d > 0); })
      .sort(function (a, b) { return (b.adult_7d + b.jack_7d) - (a.adult_7d + a.jack_7d); });
    if (!gs.length) return "";
    var more = gs.length > 5 ? gs.length - 5 : 0, fac = {};
    gs.forEach(function (g) { fac[g.facility] = 1; });
    var one = Object.keys(fac).length === 1 ? title(gs[0].facility) : "";
    var src = safeURL(h.source_url) || "https://data.wa.gov/d/9q4e-xhag";
    return '<div class="cx cx-hatch"><p class="cx-k">Fish at the hatchery<span>last 7 days</span></p>' +
      '<p class="cx-sub">' + (one ? esc(one) + " · " : "") + "adults counted at the trap</p>" + '<ul class="cx-list">' + gs.slice(0, 5).map(function (g) {
      return "<li><b>" + esc(num(g.adult_7d || 0)) + "</b><span>" + esc(fishWord(g)) + (g.origin && g.origin !== "unknown" ? " · " + esc(g.origin) : "") + (g.jack_7d ? " <small>+" + esc(num(g.jack_7d)) + " jack" + (g.jack_7d === 1 ? "" : "s") + "</small>" : "") + "</span>" + (one ? "" : "<small>" + esc(title(g.facility)) + "</small>") + "</li>";
    }).join("") + "</ul>" +
      '<p class="cx-f">' + (more ? "+" + more + " more · " : "") + "WDFW trap counts, not river totals. Preliminary; latest " + esc(shortDay(h.latest_date)) + '. <a href="' + esc(src) + '" target="_blank" rel="noopener">WDFW dataset ↗</a></p></div>';
  }

  function ballardHTML(id) {
    if (id !== "lake-washington" || !countsFresh()) return "";
    var bl = counts && counts.ballard_locks;
    if (!bl || bl.status !== "ok" || bl.stale || !bl.species) return "";
    var rows = ["chinook", "coho", "sockeye"].map(function (sp) {
      var s = bl.species[sp];
      return s && !s.stale && ((s.last_7_days_to_latest != null && s.last_7_days_to_latest > 0) || s.latest_range_count > 0 || s.running_total > 0) ? { sp: sp, s: s } : null;
    }).filter(Boolean);
    if (!rows.length) return "";
    var src = safeURL(bl.source_url) || "https://wdfw.wa.gov/fishing/reports/counts/lake-washington";
    var anySingle = rows.some(function (r) { return r.s.last_7_days_to_latest != null; });
    var hdr = anySingle ? "7 days to " + shortDay(bl.latest_date) : "range counts";
    return '<div class="cx cx-locks"><p class="cx-k">Ballard Locks counts<span>' + esc(hdr) + '</span></p><ul class="cx-list">' +
      rows.map(function (r) {
        var useSingle = r.s.last_7_days_to_latest != null;
        var val = useSingle ? r.s.last_7_days_to_latest : (r.s.latest_range_count || 0);
        var whenTxt = useSingle ? shortDay(r.s.latest_date) : (r.s.latest_range_label || shortDay(r.s.latest_date));
        return "<li><b>" + esc(num(val)) + "</b><span>" + esc(title(r.sp)) +
          (r.s.running_total != null ? " <small>season " + esc(num(r.s.running_total)) + "</small>" : "") +
          "</span><small>" + esc(whenTxt) + "</small></li>";
      }).join("") + '</ul><p class="cx-f">WDFW &amp; Muckleshoot Indian Tribe Ballard Locks counts, preliminary. <a href="' + esc(src) + '" target="_blank" rel="noopener">WDFW counts ↗</a></p></div>';
  }

  var DART_LABELS = { Chin: "Chinook", JChin: "Jack Chinook", Stlhd: "Steelhead", Sock: "Sockeye", Coho: "Coho", JCoho: "Jack coho", Chum: "Chum", Pink: "Pink" };
  function dartHTML(id) {
    if (!countsFresh()) return "";
    var d = counts && counts.dart;
    if (!d || d.status !== "ok" || !d.format_verified || d.stale || !d.projects) return "";
    var projs = Object.keys(d.projects).map(function (k) { return d.projects[k]; })
      .filter(function (p) { return p && p.status === "ok" && !p.stale && p.water_id === id && p.last_7_days_to_latest; });
    if (!projs.length) return "";
    var p = projs[0], l7 = p.last_7_days_to_latest;
    var items = Object.keys(DART_LABELS).filter(function (k) { return (l7[k] || 0) > 0; })
      .sort(function (a, b) { return (l7[b] || 0) - (l7[a] || 0); }).slice(0, 5);
    if (!items.length) return "";
    var src = safeURL(d.source_url) || "https://www.cbr.washington.edu/dart/query/adult_daily";
    return '<div class="cx cx-dart"><p class="cx-k">' + esc(p.name) + ' passage<span>7 days to ' + esc(shortDay(p.latest_date)) + '</span></p><ul class="cx-list">' +
      items.map(function (k) {
        return "<li><b>" + esc(num(l7[k])) + "</b><span>" + esc(DART_LABELS[k]) +
          (p.year_to_date && p.year_to_date[k] != null ? " <small>YTD " + esc(num(p.year_to_date[k])) + "</small>" : "") +
          "</span><small>" + esc(shortDay(p.latest_date)) + "</small></li>";
      }).join("") + '</ul><p class="cx-f">Columbia River DART / USACE adult ladder counts, preliminary. <a href="' + esc(src) + '" target="_blank" rel="noopener">DART ↗</a></p></div>';
  }

  function waterInner(id) { return riverHTML(id) + hatcheryHTML(id) + ballardHTML(id) + dartHTML(id); }
  // waters.js calls this while building a card/sheet; before the data arrive it
  // gets an empty slot that is filled in place once they load.
  function waterHTML(id) {
    return '<div class="cx-slot" data-cx="' + esc(id) + '">' + (rivers || counts ? waterInner(id) : "") + "</div>";
  }
  function fillSlots() {
    document.querySelectorAll(".cx-slot").forEach(function (el) { el.innerHTML = waterInner(el.getAttribute("data-cx")); });
  }

  // ---- What's hot: hatchery returns (today.js) ----
  var SPID = { coho: "coho", chinook: "chinook", chum: "chum", pink: "pink", sockeye: "sockeye", steelhead: "steelhead", cutthroat: "trout", rainbow: "trout", kokanee: "kokanee" };
  function hatcheryHot() {
    var h = hatch();
    if (!h || !countsFresh()) return [];
    var W = window.SalishWaters, known = {};
    if (W && W.waters) W.waters().forEach(function (w) { known[w.id] = w; });
    var seen = {};
    return h.groups.filter(function (g) { return g.water_id && known[g.water_id] && g.adult_7d + g.jack_7d > 0; })
      .sort(function (a, b) { return (b.adult_7d + b.jack_7d) - (a.adult_7d + a.jack_7d); })
      .filter(function (g) { var k = String(g.species).toLowerCase(); if (seen[k]) return false; seen[k] = 1; return true; })
      .map(function (g) {
        return { species: SPID[String(g.species).toLowerCase()] || String(g.species).toLowerCase(), fish: fishWord(g),
          facility: title(g.facility), water_id: g.water_id, water: known[g.water_id].name, adults: g.adult_7d, jacks: g.jack_7d,
          count: countText(g.adult_7d, g.jack_7d), latest: shortDay(g.latest_date), url: safeURL(h.source_url) || "https://data.wa.gov/d/9q4e-xhag" };
      });
  }

  // ---- Sea temperature line in salt-water spot cards ----
  function km(aLat, aLon, bLat, bLon) {
    var r = Math.PI / 180, x = (bLon - aLon) * r * Math.cos((aLat + bLat) / 2 * r), y = (bLat - aLat) * r;
    return Math.sqrt(x * x + y * y) * 6371;
  }
  function seaTempNear(lat, lon) {
    if (!temps || temps.status !== "ok" || lat == null || lon == null) return null;
    var best = null;
    Object.keys(temps.stations || {}).forEach(function (id) {
      var s = temps.stations[id];
      if (s.status !== "ok" || s.water_temp_c == null || !s.observed_utc || s.lat == null) return;
      var d = km(lat, lon, s.lat, s.lon);
      if (d <= TEMP_KM && (!best || d < best.km)) best = { id: id, km: d, st: s };
    });
    return best;
  }
  var THERMO = '<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="#9FD3C7" stroke-width="2" stroke-linecap="round"><path d="M10 14.5V5a2 2 0 1 1 4 0v9.5a4 4 0 1 1-4 0Z"/><path d="M3 20c2-1.3 3.5-1.3 5 0" opacity=".7"/></svg>';
  function onCard(e) {
    var d = e.detail || {}, el = d.el;
    if (!el) return;
    ready.then(function () {
      var body = el.querySelector(".body");
      // Fresh-water cards (rivers, lakes, stocked lakes) get the river row instead.
      if (!body || body.querySelector(".cx-sea") || el.querySelector(".wpin,.st-pin,.wc,.cx-slot")) return;
      var n = seaTempNear(d.lat, d.lon);
      if (!n) return;
      var s = n.st, f = s.water_temp_f != null ? Math.round(s.water_temp_f) : Math.round(s.water_temp_c * 9 / 5 + 32), old = ageH(s.observed_utc) > STALE_H;
      var p = document.createElement("p");
      p.className = "cx-sea";
      var nm = Math.max(0.5, n.km / 1.852);
      var distTxt = nm >= 10 ? Math.round(nm) + " nm" : nm.toFixed(1) + " nm";
      p.innerHTML = THERMO + "<span>Water <b>" + esc(f) + "°F</b> (" + esc(s.water_temp_c.toFixed(1)) + "°C) at " + esc(String(s.name).replace(/\s*\(.*\)$/, "")) + ", " + esc(distTxt) + " away" +
        '<small><span class="' + (old ? "cx-old" : "") + '">' + (old ? "Last reading " : "") + esc(when(s.observed_utc)) + "</span> · " + (s.source === "coops" ? "NOAA tide station" : "NOAA NDBC buoy") +
        (safeURL(s.page_url) ? ' · <a href="' + esc(safeURL(s.page_url)) + '" target="_blank" rel="noopener">Source ↗</a>' : "") + "</small></span>";
      var anchor = body.querySelector(":scope > .bd-near") || body.querySelector(":scope > .src");
      if (anchor) body.insertBefore(p, anchor); else body.appendChild(p);
    });
  }
  window.addEventListener("salish:card", onCard);

  // ---- load ----
  var readyResolve;
  var ready = new Promise(function (resolve) { readyResolve = resolve; });
  function loadConditions() {
    Promise.all([
      getJSON("./data/rivers.json").then(function (d) { rivers = d; }).catch(function () { rivers = null; }),
      getJSON("./data/counts.json").then(function (d) { counts = d; }).catch(function () { counts = null; }),
      getJSON("./data/water_temp.json").then(function (d) { temps = d; }).catch(function () { temps = null; })
    ]).then(function () {
      fillSlots();
      try { window.dispatchEvent(new Event("salish:conditions")); } catch (e) { /* old browser */ }
      readyResolve();
    });
  }
  if (window.SalishFetch && window.SalishFetch.afterFirstPaint) window.SalishFetch.afterFirstPaint(loadConditions);
  else loadConditions();

  window.SalishConditions = { ready: ready, waterHTML: waterHTML, hatcheryHot: hatcheryHot, seaTempNear: seaTempNear };
})();
