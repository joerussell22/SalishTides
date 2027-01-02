// SalishTides live conditions, inside cards and sheets only (DESIGN.md: nothing
// new on the map). Reads four collector outputs (docs/DATA_COLLECTORS.md):
//  - ./data/rivers.json      USGS flow / stage / water temp + 24 h trend per gauge,
//                            keyed to waters.json ids → "River now" row in river cards
//  - ./data/counts.json      WDFW hatchery trap estimates (last 7 / 30 days),
//                            WDFW Ballard Locks counts, and Columbia River DART
//                            dam counts (hidden when stale or unavailable).
//  - ./data/water_temp.json  NOAA NDBC / CO-OPS sea temperature → one line in salt-water
//                            spot cards when a station is within ~20 km.
//  - ./data/lake_profiles.json  King County profiling buoy → one cooling-zone estimate in NOW and
//                            the temperature-by-depth plate behind a fold, in configured lake cards
// Fail-closed: a missing file, a non-ok status or an old reading shows its age or
// nothing; no value is ever guessed.
// API: window.SalishConditions.{ready, waterHTML(id), hatcheryHot(days), seaTempNear(lat, lon)}
(function () {
  "use strict";
  var HOUR = 3600000, TEMP_KM = 20, STALE_H = 6, COUNTS_STALE_H = 72;
  var rivers = null, counts = null, temps = null, lakes = null;
  var liveGate = window.SalishLiveGate || (window.SalishLiveGate = {});
  if (typeof liveGate.isTrulyLive !== "function") {
    liveGate.isTrulyLive = function (opts) {
      if (!opts || typeof opts !== "object") return false;
      var online = typeof opts.online === "boolean" ? opts.online
        : typeof opts.offline === "boolean" ? !opts.offline
        : (typeof navigator === "undefined" || navigator.onLine !== false);
      var degraded = !!opts.degraded;
      var showingSaved = !!(opts.showingSaved || opts.cached || opts.fromCache);
      var fresh = typeof opts.freshWithinWindow === "boolean" ? opts.freshWithinWindow
        : typeof opts.fresh === "boolean" ? opts.fresh
        : typeof opts.stale === "boolean" ? !opts.stale
        : false;
      return !!(online && !degraded && !showingSaved && fresh);
    };
  }
  if (!liveGate._statusV2) {
    liveGate.statusLabel = function (opts) {
      var o = (opts && typeof opts === "object") ? opts : {};
      var online = typeof o.online === "boolean" ? o.online
        : typeof o.offline === "boolean" ? !o.offline
        : (typeof navigator === "undefined" || navigator.onLine !== false);
      var degraded = !!o.degraded;
      var showingSaved = !!(o.showingSaved || o.cached || o.fromCache);
      var explicitStale = o.freshWithinWindow === false || o.fresh === false || o.stale === true;
      var fresh = typeof o.freshWithinWindow === "boolean" ? o.freshWithinWindow
        : typeof o.fresh === "boolean" ? o.fresh
        : typeof o.stale === "boolean" ? !o.stale
        : false;
      var stamp = o.stamp ? String(o.stamp) : "";
      if (!online || degraded) {
        if (explicitStale) return stamp ? "Offline · stale · last obs " + stamp : "OFFLINE · STALE";
        return stamp ? "Offline · last obs " + stamp : "OFFLINE";
      }
      if (showingSaved) {
        if (explicitStale) return stamp ? "Cached · stale · " + stamp : "CACHED · STALE";
        return stamp ? "Cached · " + stamp : "CACHED";
      }
      if (!fresh) return stamp ? "Stale · " + stamp : "STALE";
      return "LIVE";
    };
    liveGate._statusV2 = true;
  }
  var isTrulyLive = liveGate.isTrulyLive, liveStatusLabel = liveGate.statusLabel;

  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }
  function safeURL(u) { return /^https:\/\//i.test(u || "") ? u : ""; }
  function isCachedHeader(h) {
    if (!h || typeof h.get !== "function") return false;
    return h.get("x-st-from-cache") === "1" || h.get("X-ST-From-Cache") === "1" ||
      h.get("X-Salish-Cached") === "1" || h.get("x-salish-cached") === "1";
  }
  function getJSON(u, forceLive) {
    if (window.fetchOnce && !forceLive) return window.fetchOnce(u);
    if (window.fetchOnce && forceLive) return window.fetchOnce(u, { cache: "no-store" });
    return fetch(u, { cache: "no-store" }).then(function (r) {
      if (!r.ok) throw new Error("HTTP " + r.status);
      var fromCache = isCachedHeader(r.headers);
      return r.json().then(function (d) {
        if (d && typeof d === "object") d.__fromCache = fromCache || !!d.__fromCache;
        return d;
      });
    });
  }
  function validUtcIso(iso) {
    if (typeof iso !== "string" || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?Z$/.test(iso)) return NaN;
    var ms = Date.parse(iso);
    if (!Number.isFinite(ms) || ms > Date.now()) return NaN;
    if (new Date(ms).toISOString().slice(0, 19) !== iso.slice(0, 19)) return NaN;
    return ms;
  }
  function num(n) { return Number(n).toLocaleString("en-US"); }
  function when(iso) {
    var t = Date.parse(iso);
    if (!Number.isFinite(t)) return "unknown";
    var age = Date.now() - t;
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
    ".cx{margin:12px 0 0;padding:10px 12px;border-radius:var(--st-radius-card,12px);border:1px solid var(--st-divider-passive,var(--st-chalk-line,rgba(27,43,39,.14)));background:var(--st-board-elevated,#F8F3E6)}",
    ".cx-k{display:flex;align-items:baseline;justify-content:space-between;gap:8px;margin:0 0 4px;font-size:12px;font-weight:700;letter-spacing:.08em;text-transform:uppercase;color:var(--st-chalk-muted,var(--st-ink-muted,#4E5F5A))}",
    ".cx-k span{font-weight:600;letter-spacing:0;text-transform:none;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}",
    ".cx-v{display:flex;flex-wrap:wrap;align-items:baseline;gap:2px 12px;font-size:14px}",
    ".cx-v b{font-size:16px;font-weight:700;font-variant-numeric:tabular-nums}",
    ".cx-v small{font-size:14px;color:var(--st-chalk-muted,var(--st-ink-muted,#4E5F5A))}",
    ".cx-m{white-space:nowrap}",
    ".cx-sub{margin:0 0 4px;font-size:14px;color:var(--st-chalk-muted,var(--st-ink-muted,#4E5F5A))}",
    ".cx-tr{white-space:nowrap;display:inline-flex;align-items:center;gap:4px;font-size:14px;font-weight:650}",
    ".cx-tr.rising{color:var(--st-signal-active,#1F7F78)}.cx-tr.falling{color:var(--st-amber-ink,var(--st-signal-warn,#92400E))}.cx-tr.steady{color:var(--st-chalk-muted,var(--st-ink-muted,#4E5F5A))}",
    ".cx-tr svg{width:14px;height:14px}",
    ".cx-f{margin:6px 0 0;font-size:12px;line-height:1.45;color:var(--st-chalk-muted,var(--st-ink-muted,#4E5F5A))}",
    ".cx-f a{display:inline-flex;align-items:center;min-height:44px;min-width:44px;white-space:nowrap;color:var(--st-signal-active,#1F7F78)}",
    ".cx-old{color:var(--st-amber-ink,var(--st-signal-warn,#92400E))}",
    ".cx-reaches{margin:10px 0 0;padding:8px 0 0;border-top:1px solid var(--st-chalk-line,rgba(27,43,39,.14))}",
    ".cx-reach{display:flex;flex-wrap:wrap;align-items:baseline;justify-content:space-between;gap:4px 10px;padding:4px 0;font-size:12px;color:var(--st-chalk-muted,var(--st-ink-muted,#4E5F5A))}",
    ".cx-reach b{color:var(--st-chalk-primary,var(--st-ink-chalk,#1B2B27));font-weight:650;font-variant-numeric:tabular-nums}",
    ".cx-reach a{display:inline-flex;align-items:center;min-height:44px;min-width:44px;color:var(--st-signal-active,#1F7F78);white-space:nowrap}",
    ".cx-list{list-style:none;margin:0;padding:0}",
    ".cx-list li{display:flex;align-items:baseline;gap:8px;padding:3px 0;font-size:14px}",
    ".cx-list li b{min-width:44px;text-align:right;font-variant-numeric:tabular-nums}",
    ".cx-list li small{font-size:12px;color:var(--muted)}",
    ".cx-list li>small{margin-left:auto;text-align:right}",
    ".cx-sea{display:flex;align-items:center;gap:10px;margin:12px 0 0;font-size:14px;line-height:1.35}",
    ".cx-sea svg{flex:none;width:18px;height:18px}",
    ".cx-sea small{display:block;font-size:12px;color:var(--muted)}.cx-sea a{display:inline-flex;align-items:center;min-height:44px;min-width:44px;white-space:nowrap;color:var(--teal)}",
    ".cx-lake .lk-now{margin:0;font:500 14px/1.35 var(--st-font-sans,Inter,system-ui,sans-serif);font-variant-numeric:tabular-nums;color:var(--st-chalk-primary,var(--st-ink-chalk,#1B2B27))}.cx-lake .lk-now b{font-weight:700}",
    ".cx-lake details.lk-fold{margin:4px 0 0}",
    ".cx-lake .lk-date{font-size:12px;color:var(--st-chalk-muted,var(--st-ink-muted,#4E5F5A));font-variant-numeric:tabular-nums}",
    ".cx-lake summary.lk-more{list-style:none;display:flex;align-items:center;justify-content:space-between;min-height:44px;cursor:pointer;font:600 14px/1.2 var(--st-font-sans,Inter,system-ui,sans-serif);color:var(--st-chalk-primary,var(--st-ink-chalk,#1B2B27));border-top:1px solid var(--st-chalk-line,rgba(27,43,39,.14))}",
    ".cx-lake summary.lk-more::-webkit-details-marker{display:none}",
    ".cx-lake summary.lk-more:focus-visible{outline:2px solid var(--st-focus-ring,var(--st-signal-active,#C9A441));outline-offset:2px}",
    ".cx-lake summary.lk-more::after{content:'▾';font-size:14px;color:var(--st-chalk-muted,var(--st-ink-muted,#4E5F5A));margin-left:8px}.cx-lake details[open] summary.lk-more::after{transform:rotate(180deg)}",
    ".cx-lake svg.st-chalk-plate .lk-line{stroke-width:1.5;stroke-dasharray:4 3}.cx-lake svg.st-chalk-plate .lk-end{text-anchor:end}",
    ".cx-lake .lk-cap{margin:0;font-size:12px;line-height:1.4;color:var(--st-chalk-muted,var(--st-ink-muted,#4E5F5A))}",
    ".cx-lake .lk-facts p{margin:4px 0 0;font-size:14px;line-height:1.4;font-variant-numeric:tabular-nums;color:var(--st-chalk-primary,var(--st-ink-chalk,#1B2B27))}",
    ".cx-lake a.lk-src{display:inline-flex;align-items:center;min-height:44px;margin:2px 0 0;padding:0 14px;border:1px solid var(--st-chalk-guide,rgba(27,43,39,.26));border-radius:999px;font:600 14px/1 var(--st-font-sans,Inter,system-ui,sans-serif);color:var(--st-chalk-primary,var(--st-ink-chalk,#1B2B27));text-decoration:none}"
  ].join("\n");
  document.head.appendChild(css);

  // ---- River now (USGS) ----
  var ARROW = {
    rising: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 4l7 8h-4.5v8h-5v-8H5z" fill="currentColor"/></svg>',
    falling: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 20l7-8h-4.5V4h-5v8H5z" fill="currentColor"/></svg>',
    steady: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 9.5h11V5l7 7-7 7v-4.5H4z" fill="currentColor"/></svg>'
  };
  var USGS_GAP = "Latest USGS readings unavailable in SalishTides";
  function tidalGauge(g, sid) {
    // Older saved records predate the flag. Suppress their percentages, too.
    return g.tidal === true || String(sid) === "12113390" || String(sid) === "14144700";
  }
  var TIDAL_NOTE = "Tidal reach · flow can reverse";
  function reading(x) {
    if (!x || !Number.isFinite(x.value) || (x.status != null && x.status !== "ok")) return null;
    var iso = x.observed_utc, ms = Date.parse(iso);
    if (typeof iso !== "string" || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?Z$/.test(iso) ||
        !Number.isFinite(ms) || ms > Date.now() || new Date(ms).toISOString().slice(0, 19) !== iso.slice(0, 19)) return null;
    return x;
  }
  // Each sensor has its own latest observation. Never use a sibling's clock.
  function readingTime(latest, secondary) {
    var old = ageH(latest.observed_utc) > STALE_H;
    var online = typeof navigator === "undefined" || navigator.onLine !== false;
    var cached = !!(rivers && rivers.__fromCache);
    if (old) {
      var prefix = !online ? "Offline · " : cached ? "Cached · " : "";
      return secondary
        ? '<span class="cx-old">' + prefix + 'stale · last reading ' + esc(when(latest.observed_utc)) + "</span>"
        : '<span class="cx-old">' + prefix + 'Last reading ' + esc(when(latest.observed_utc)) + " · stale</span>";
    }
    if (!isTrulyLive({ online: online, degraded: false, showingSaved: cached, freshWithinWindow: !old })) {
      return '<span class="cx-old">' + esc(liveStatusLabel({ online: online, degraded: false, showingSaved: cached, freshWithinWindow: !old, stamp: when(latest.observed_utc) })) + "</span>";
    }
    return "as of " + esc(when(latest.observed_utc));
  }
  function gaugeValues(g, sid, secondary) {
    if (rivers.status !== "ok" || g.status !== "ok") return [];
    var rd = g.readings || {}, f = reading(rd.flow_cfs), s = reading(rd.stage_ft), t = reading(rd.water_temp_c);
    var tidal = tidalGauge(g, sid), values = [];
    if (!f && !s && !t) return values;
    function add(x, value) {
      values.push('<span>' + value + ' <span class="cx-f">' + readingTime(x, secondary) + "</span></span>");
    }
    if (f) {
      var flow = num(Math.round(f.value));
      add(f, secondary ? "<b>" + flow + " cfs</b>" : "<b>" + flow + "</b> <small>cfs</small>");
      var tr = g.trend_24h;
      if (!tidal && ageH(f.observed_utc) <= STALE_H && tr && Object.prototype.hasOwnProperty.call(ARROW, tr.direction)) {
        var pct = Number.isFinite(tr.change_pct) ? Math.abs(Math.round(tr.change_pct)) + "% " : "";
        values.push(secondary ? esc(tr.direction) + " in 24h" : '<span class="cx-tr ' + tr.direction + '">' +
          ARROW[tr.direction] + esc(tr.direction) + (tr.direction === "steady" ? "" : " " + esc(pct)) + " <small>in 24h</small></span>");
      }
    } else if (rd.flow_cfs) values.push("Flow unavailable");
    if (s) add(s, "<b>" + esc(s.value.toFixed(1)) + "</b> <small>ft stage</small>");
    else if (rd.stage_ft) values.push("Stage unavailable");
    if (t) add(t, "<b>" + esc(Math.round(t.value * 9 / 5 + 32)) + "°F</b> <small>water</small>");
    else if (rd.water_temp_c) values.push("Water temperature unavailable");
    return values;
  }
  function reachGaugeHTML(g, sid) {
    if (!g) return "";
    var page = safeURL(g.page_url) || "https://waterdata.usgs.gov/";
    var parts = gaugeValues(g, sid, true);
    if (!parts.length) {
      return '<div class="cx-reach"><span>' + esc(gaugeName(g.name)) + ' · ' + USGS_GAP + '</span><a href="' + esc(page) + '" target="_blank" rel="noopener noreferrer">USGS gauge ↗</a></div>';
    }
    if (tidalGauge(g, sid)) parts.push(TIDAL_NOTE);
    return '<div class="cx-reach"><span>' + esc(gaugeName(g.name)) + ": " + parts.join(" · ") + '</span><a href="' + esc(page) + '" target="_blank" rel="noopener noreferrer">USGS gauge ↗</a></div>';
  }
  function primaryRiverFresh(g) {
    if (!rivers || rivers.status !== "ok" || !g || g.status !== "ok") return false;
    var rd = g.readings || {};
    var list = [reading(rd.flow_cfs), reading(rd.stage_ft), reading(rd.water_temp_c)];
    return list.some(function (x) { return x && ageH(x.observed_utc) <= STALE_H; });
  }
  function riverHTML(id) {
    if (!rivers) return ""; // Loading. No error until the request settles.
    var wEntry = rivers.waters && rivers.waters[id], W = window.SalishWaters;
    if (!wEntry && !(W && typeof W.waters === "function" && W.waters().some(function (w) {
      return w.id === id && w.type === "river";
    }))) return "";
    wEntry = wEntry || {};
    var primaryId = wEntry.primary, gauges = rivers.gauges || {}, g = gauges[primaryId] || {};
    var page = safeURL(g.page_url) || "https://waterdata.usgs.gov/";
    var v = gaugeValues(g, primaryId, false);
    var riverOnline = typeof navigator === "undefined" || navigator.onLine !== false;
    var riverCached = !!(rivers && rivers.__fromCache);
    var riverFresh = v.length > 0 && primaryRiverFresh(g);
    var riverLive = isTrulyLive({ online: riverOnline, degraded: false, showingSaved: riverCached, freshWithinWindow: riverFresh });
    var riverTitle = riverLive ? "River now"
      : !riverOnline ? (v.length && !riverFresh ? "River · Offline · Stale" : "River · Offline")
      : riverCached ? (v.length && !riverFresh ? "River · Cached · Stale" : "River · Cached")
      : !v.length ? "River · Unavailable"
      : "River · Stale";
    var head = '<p class="cx-k">' + riverTitle + '<span>' + esc(gaugeName(g.name)) + "</span></p>";
    var extras = (Array.isArray(wEntry.gauges) ? wEntry.gauges : []).filter(function (sid) { return sid !== primaryId && gauges[sid]; }).map(function (sid) { return reachGaugeHTML(gauges[sid], sid); }).join("");
    var extraBlock = extras ? '<div class="cx-reaches"><p class="cx-k">Other reach gauge</p>' + extras + "</div>" : "";
    if (!v.length) {
      return '<div class="cx cx-river">' + head + '<p class="cx-f">' + USGS_GAP + '. <a href="' + esc(page) + '" target="_blank" rel="noopener noreferrer">USGS gauge ↗</a></p>' + extraBlock + "</div>";
    }
    var riverScrubNote = (window.SalishTime && window.SalishTime.live && !window.SalishTime.live())
      ? " · current observation only — not extrapolated" : "";
    return '<div class="cx cx-river">' + head + '<div class="cx-v">' + v.join("") + "</div>" +
      (tidalGauge(g, primaryId) ? '<p class="cx-f">' + TIDAL_NOTE + "</p>" : "") +
      '<p class="cx-f">USGS · provisional' + esc(riverScrubNote) + ' · ' +
      '<a href="' + esc(page) + '" target="_blank" rel="noopener noreferrer">USGS gauge ↗</a></p>' + extraBlock + "</div>";
  }

  // ---- Fish at the hatchery (WDFW trap estimates) ----
  function hatch() { return counts && counts.status === "ok" && counts.hatchery && counts.hatchery.status === "ok" && Array.isArray(counts.hatchery.groups) ? counts.hatchery : null; }
  function countsFresh() {
    var h = counts ? ageH(counts.generated_utc) : Infinity;
    return !!(counts && Number.isFinite(h) && h >= 0 && h <= COUNTS_STALE_H);
  }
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
      '<p class="cx-f">' + (more ? "+" + more + " more · " : "") + "WDFW trap counts, not river totals. Preliminary; latest " + esc(shortDay(h.latest_date)) + '. <a href="' + esc(src) + '" target="_blank" rel="noopener noreferrer">WDFW dataset ↗</a></p></div>';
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
      }).join("") + '</ul><p class="cx-f">WDFW &amp; Muckleshoot Indian Tribe Ballard Locks counts, preliminary. <a href="' + esc(src) + '" target="_blank" rel="noopener noreferrer">WDFW counts ↗</a></p></div>';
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
      }).join("") + '</ul><p class="cx-f">Columbia River DART / USACE adult ladder counts, preliminary. <a href="' + esc(src) + '" target="_blank" rel="noopener noreferrer">DART ↗</a></p></div>';
  }

  // ---- Temperature by depth at one King County buoy ----
  // The cast contains [ft, °F, DO mg/L] samples. In v4 band_f is measured at the
  // ends of the cooling zone. The separate 4 m gradient window may use interpolation.
  // The 24 h range describes peak depths across casts, never a zone within one cast.
  // Keep the NOW line and summary within the card's word budget (DESIGN 25.3).
  var LAKE_STALE_H = 24;
  function profileSVG(L, lay, label) {
    var W = 260, H = 150, LEFT = 40, RIGHT = W - 6, TOP = 6, BOTTOM = H - 18, pw = RIGHT - LEFT, ph = BOTTOM - TOP;
    var temps = L.profile.map(function (p) { return p[1]; });
    var lo = Math.floor(Math.min.apply(null, temps)), hi = Math.ceil(Math.max.apply(null, temps));
    if (hi - lo < 6) { lo -= 3; hi += 3; } // a mixed lake still gets a readable span
    var deep = Math.max(25, Math.ceil(L.bottom_ft / 25) * 25), dstep = deep > 100 ? 50 : 25;
    var tstep = hi - lo > 30 ? 10 : hi - lo > 12 ? 5 : 2;
    function x(t) { return LEFT + (t - lo) / (hi - lo) * pw; }
    function y(f) { return TOP + f / deep * ph; }
    function txt(xa, ya, s, cls, end) { return '<text class="' + cls + '"' + (end ? ' style="text-anchor:end"' : "") + ' x="' + xa + '" y="' + ya + '">' + s + "</text>"; }
    var s = "", v;
    for (v = 0; v <= deep; v += dstep) s += '<line class="chalk-leader" x1="' + LEFT + '" x2="' + RIGHT + '" y1="' + y(v).toFixed(1) + '" y2="' + y(v).toFixed(1) + '"/>' + txt(LEFT - 6, (y(v) + 4).toFixed(1), v, "chalk-label", true);
    for (v = Math.ceil(lo / tstep) * tstep; v <= hi; v += tstep) s += txt(x(v).toFixed(1), H - 4, v, "chalk-label");
    if (lay) {
      s += '<rect class="chalk-cyan" style="stroke:none" x="' + LEFT + '" y="' + y(lay.band_ft[0]).toFixed(1) + '" width="' + pw + '" height="' + Math.max(1, y(lay.band_ft[1]) - y(lay.band_ft[0])).toFixed(1) + '"/>' +
        '<line class="chalk-cyan lk-line" x1="' + LEFT + '" x2="' + RIGHT + '" y1="' + y(lay.steepest_ft).toFixed(1) + '" y2="' + y(lay.steepest_ft).toFixed(1) + '"/>';
    }
    s += '<path class="chalk-ink" d="' + L.profile.map(function (p, i) { return (i ? "L" : "M") + x(p[1]).toFixed(1) + " " + y(p[0]).toFixed(1); }).join("") + '"/>';
    // The depth label sits on the cold (left) side of the line, where the curve only goes near the bottom.
    if (lay) s += txt(LEFT + 4, (y(lay.steepest_ft) < 20 ? y(lay.steepest_ft) + 12 : y(lay.steepest_ft) - 5).toFixed(1), Math.round(lay.steepest_ft) + " ft", "chalk-cyan-tx");
    return '<svg class="st-chalk-plate lk-svg" viewBox="0 0 ' + W + " " + H + '" role="img" aria-label="' + esc(label) + '">' + s + "</svg>";
  }
  // King County's source clock is fixed PST year-round. Only use the supplied
  // date when it agrees with the observation. Legacy casts use local Pacific time.
  function castStamp(iso, observedDate) {
    var t = Date.parse(iso), county = new Date(t - 8 * HOUR);
    var verified = observedDate === county.toISOString().slice(0, 10);
    var local = new Date(t), zone = "America/Los_Angeles";
    var date = verified ? observedDate : local.toLocaleDateString("sv-SE", { timeZone: zone });
    var clock;
    if (verified) {
      clock = county.toLocaleString("en-US", { timeZone: "UTC", hour: "numeric", minute: "2-digit" }) + " PST";
    } else {
      clock = window.SalishTime && window.SalishTime.clock ? window.SalishTime.clock(t) :
        local.toLocaleString("en-US", { timeZone: zone, hour: "numeric", minute: "2-digit" });
      var age = Date.now() - t;
      if (age > 7 * 24 * HOUR) clock = local.toLocaleString("en-US", { timeZone: zone, month: "short", day: "numeric" }) + ", " + clock;
      else if (age > 20 * HOUR) clock = local.toLocaleString("en-US", { timeZone: zone, weekday: "short" }) + " " + clock;
    }
    return { clock:clock, date:'<time class="lk-date" datetime="' + esc(iso) + '">' + esc(date) + "</time>" };
  }
  // Validate shape again before drawing cached data. The collector checks depth coverage.
  function validCast(L) {
    var p = L.profile;
    if (!Array.isArray(p) || p.length < 5 || !Number.isFinite(L.bottom_ft) ||
        !Number.isFinite(L.surface_c) || L.surface_c < -5 || L.surface_c > 50 || !validTemp(L.surface_f) || !validTemp(L.bottom_f)) return false;
    if (!p.every(function (v, i) {
      return Array.isArray(v) && Number.isFinite(v[0]) && v[0] >= 0 && validTemp(v[1]) &&
        (v[2] == null || (typeof v[2] === "number" && Number.isFinite(v[2]) && v[2] >= 0 && v[2] <= 50)) &&
        (!i || v[0] > p[i - 1][0]);
    })) return false;
    return p[0][1] === L.surface_f && p[p.length - 1][1] === L.bottom_f &&
      L.bottom_ft > 0 && L.bottom_ft <= 328 && Math.abs(L.bottom_ft - p[p.length - 1][0]) < 1;
  }
  // King County profiling platform QAPP, Table 3. Sensor limits 100 m (~328 ft) and -5 to 50 °C.
  function validTemp(f) { return Number.isFinite(f) && f >= 23 && f <= 122; }
  function depthRange(pair, deepest) {
    return Array.isArray(pair) && pair.length === 2 && pair.every(Number.isFinite) &&
      pair[0] >= 0 && pair[0] <= pair[1] && pair[1] <= deepest;
  }
  function validLayer(line, L) {
    if (!line || !depthRange(line.band_ft, L.bottom_ft) || line.band_ft[0] === line.band_ft[1]) return false;
    var d = line.steepest_ft;
    // Band edges are rounded to whole feet, whereas the derived depth has one decimal.
    return Number.isFinite(d) && d > L.profile[0][0] && d < L.bottom_ft &&
      line.band_ft[0] - 0.5 <= d && d <= line.band_ft[1] + 0.5 &&
      Number.isFinite(line.drop_f_per_ft) && line.drop_f_per_ft > 0 &&
      validTemp(line.above_f) && validTemp(line.below_f) && line.above_f > line.below_f;
  }
  function validZone(line, samples) {
    var edges = line.band_f, win = line.window_ft, d = line.steepest_ft;
    // ±2 m about one measured depth. Each depth is rounded to tenths of a foot.
    if (!depthRange(win, samples[samples.length - 1][0]) || win[0] < samples[0][0] ||
        Math.abs(d - win[0] - 6.56) > 0.11 || Math.abs(win[1] - d - 6.56) > 0.11 ||
        Math.abs(line.drop_f_per_ft - (line.above_f - line.below_f) / 13.12) > 0.02 ||
        !samples.some(function (p) { return p[0] === d; })) return false;
    // The collector needs a measurement beyond each edge to bound the zone.
    return Array.isArray(edges) && edges.length === 2 && edges.every(validTemp) && edges[0] > edges[1] &&
      line.band_ft.every(function (ft, i) {
        return Number.isInteger(ft) && samples.some(function (p, j) {
          return j > 0 && j < samples.length - 1 && (i ? p[0] > d : p[0] < d) &&
            Math.abs(p[0] - ft) <= 0.5 && p[1] === edges[i];
        });
      });
  }
  function lakeHTML(id) {
    var L = lakes && lakes.status === "ok" && lakes.lakes ? lakes.lakes[id] : null;
    if (!L) return "";
    var link = '<a class="lk-src" href="' + esc(safeURL(L.page_url) || "https://green2.kingcounty.gov/lake-buoy/") + '" target="_blank" rel="noopener noreferrer">King County buoy ↗</a>';
    var open = '<div class="cx-lake">';
    if (L.status !== "ok" || !Array.isArray(L.profile) || !L.profile.length) {
      return open + '<p class="lk-now">Buoy profile unavailable · no estimate shown</p>' + link + "</div>";
    }
    var unavailable = open + '<p class="lk-now">Buoy profile unverified · no estimate shown</p>' + link + "</div>";
    var iso = L.observed_utc, age = typeof iso === "string" ? ageH(iso) : NaN;
    if (typeof iso !== "string" || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?Z$/.test(iso) ||
        !Number.isFinite(age) || age < 0 || new Date(iso).toISOString().slice(0, 19) !== iso.slice(0, 19)) return unavailable;
    var stamp = castStamp(iso, L.observed_date);
    if (age >= LAKE_STALE_H) {
      return open + '<p class="lk-now">No fresh profile since <span class="cx-old">' + esc(stamp.clock) + "</span> · no estimate shown</p>" + stamp.date + " " + link + "</div>";
    }
    // Early v4 records used a much wider fixed cutoff. Retain their observations
    // without drawing an obsolete estimate or implying a negative detection.
    var supported = L.profile_version === 4 && L.interval_method === "half-peak-v1";
    var lay = supported ? L.layer : null;
    if (!validCast(L) || (L.layer !== null && !validLayer(L.layer, L)) ||
        (lay && !validZone(lay, L.profile))) return unavailable;
    var first = L.profile[0][0], last = L.profile[L.profile.length - 1][0];
    // A sharp drop can lack two supported edges. A null layer gives no range or reason.
    var now = supported ? "No depth range estimated" : "Buoy cooling estimate unavailable";
    var aria = "Measured at one King County buoy. " + L.surface_f + " degrees Fahrenheit at " + first +
      " feet and " + L.bottom_f + " degrees Fahrenheit at " + last + " feet. ";
    var facts = "<p>Measured " + L.surface_f + " °F (" + L.surface_c.toFixed(1) + " °C) at " + first +
      " ft and " + L.bottom_f + " °F at " + last + " ft.</p>";
    if (lay) {
      var band = lay.band_ft, peak = Math.round(lay.steepest_ft), history = L.range_24h_ft;
      now = "Estimated cooling zone at buoy <b>" + band[0] + "–" + band[1] + " ft</b>";
      aria += "The shaded cooling zone extends from about " + band[0] + " to " + band[1] +
        " feet. The dashed line marks the steepest estimated temperature drop near " + peak + " feet.";
      facts += "<p>At the edges of the shaded zone, the buoy measured " + lay.band_f[0] + " °F near " +
        band[0] + " ft and " + lay.band_f[1] + " °F near " + band[1] + " ft.</p>" +
        "<p>The dashed line marks the steepest estimated drop near " + peak + " ft, averaging " +
          lay.drop_f_per_ft + " °F per foot from " + lay.window_ft[0] + " to " + lay.window_ft[1] + " ft.</p>" +
          "<p>The thermocline estimate compares temperatures across a ±2 m window around each depth. The shaded band uses measured depths.</p>";
      if (depthRange(history, L.bottom_ft) && history[0] > first &&
          history[0] <= lay.steepest_ft && lay.steepest_ft <= history[1]) {
        facts += "<p>Across casts in the 24 hours ending with this one, the estimated depth of peak cooling " +
          (history[0] === history[1] ? "was " + history[0] : "ranged from " + history[0] + " to " + history[1]) + " ft.</p>";
      }
    } else {
      aria += supported ? "No depth range could be estimated for a cooling zone in this cast." : "Cooling estimate unavailable.";
      now += " · " + L.surface_f + "°F at " + first + "ft";
    }
    var castLabel = supported && !lay ? " · buoy cast " : " · cast ";
    var clock = stamp.clock;
    // The extra surface measurement and weekday share the compact card's 17-word budget.
    if (!lay && (age > 20 || / PST$/.test(clock))) clock = clock.replace(/\s+([AP]M)\b/, "$1");
    var lakeOnline = typeof navigator === "undefined" || navigator.onLine !== false;
    var lakeCached = !!(lakes && lakes.__fromCache);
    var lakeLive = isTrulyLive({ online: lakeOnline, degraded: false, showingSaved: lakeCached, freshWithinWindow: age < LAKE_STALE_H });
    var lakeTail = lakeLive
      ? castLabel + esc(clock)
      : ' · <span class="cx-old">' + esc(liveStatusLabel({ online: lakeOnline, degraded: false, showingSaved: lakeCached, freshWithinWindow: age < LAKE_STALE_H, stamp: clock })) + "</span>";
    return open + '<p class="lk-now">' + now + lakeTail + "</p>" + stamp.date +
      '<details class="lk-fold"><summary class="lk-more">Temperature by depth</summary>' +
      profileSVG(L, lay, aria) + '<p class="lk-cap">Temperature (°F) across · depth (ft) down · one cast at this buoy</p><div class="lk-facts">' + facts + "</div>" +
      '<p class="cx-f">King County buoy · provisional observations</p>' + link + "</details></div>";
  }

  // One deadline across all casts. Only replace an expired plate, leaving other folds alone.
  var lakeTimer;
  function expireLakes() {
    if (!lakes || !lakes.lakes || !window.setTimeout) return;
    if (lakeTimer) window.clearTimeout(lakeTimer);
    var now = Date.now(), delay = Infinity;
    Object.keys(lakes.lakes).forEach(function (id) {
      var lake = lakes.lakes[id], left = Date.parse(lake && lake.observed_utc) + LAKE_STALE_H * HOUR - now;
      if (left > 0 && left <= LAKE_STALE_H * HOUR) delay = Math.min(delay, left);
    });
    document.querySelectorAll(".cx-slot .cx-lake").forEach(function (plate) {
      var id = plate.closest(".cx-slot").getAttribute("data-cx"), lake = lakes.lakes[id];
      var age = ageH(lake && lake.observed_utc);
      if (age >= LAKE_STALE_H || age < 0) plate.outerHTML = lakeHTML(id);
    });
    if (isFinite(delay)) lakeTimer = window.setTimeout(expireLakes, delay);
  }

  function waterInner(id) { return riverHTML(id) + hatcheryHTML(id) + ballardHTML(id) + dartHTML(id) + lakeHTML(id); }
  // waters.js calls this while building a card/sheet; before the data arrive it
  // gets an empty slot that is filled in place once they load.
  function waterHTML(id) {
    return '<div class="cx-slot" data-cx="' + esc(id) + '">' + (rivers || counts || lakes ? waterInner(id) : "") + "</div>";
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
      if (!s || s.status !== "ok" || typeof s.water_temp_c !== "number" || !Number.isFinite(s.water_temp_c) ||
          typeof s.lat !== "number" || !Number.isFinite(s.lat) || typeof s.lon !== "number" || !Number.isFinite(s.lon) ||
          !Number.isFinite(validUtcIso(s.observed_utc))) return;
      var d = km(lat, lon, s.lat, s.lon);
      if (d <= TEMP_KM && (!best || d < best.km)) best = { id: id, km: d, st: s };
    });
    return best;
  }
  var THERMO = '<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="#9FD3C7" stroke-width="2" stroke-linecap="round"><path d="M10 14.5V5a2 2 0 1 1 4 0v9.5a4 4 0 1 1-4 0Z"/><path d="M3 20c2-1.3 3.5-1.3 5 0" opacity=".7"/></svg>';
  function seaInnerHTML(n) {
    var s = n.st, f = s.water_temp_f != null ? Math.round(s.water_temp_f) : Math.round(s.water_temp_c * 9 / 5 + 32), old = ageH(s.observed_utc) > STALE_H;
    var seaOnline = typeof navigator === "undefined" || navigator.onLine !== false;
    var seaCached = !!(temps && temps.__fromCache);
    var seaLive = isTrulyLive({ online: seaOnline, degraded: false, showingSaved: seaCached, freshWithinWindow: !old });
    var seaTimeTxt = old
      ? (!seaOnline ? "Offline · " : seaCached ? "Cached · " : "") + "Last reading " + when(s.observed_utc) + " · stale"
      : !seaLive ? liveStatusLabel({ online: seaOnline, degraded: false, showingSaved: seaCached, freshWithinWindow: !old, stamp: when(s.observed_utc) })
      : when(s.observed_utc);
    var nm = Math.max(0.5, n.km / 1.852);
    var distTxt = nm >= 10 ? Math.round(nm) + " nm" : nm.toFixed(1) + " nm";
    return THERMO + "<span>Water <b>" + esc(f) + "°F</b> (" + esc(s.water_temp_c.toFixed(1)) + "°C) at " + esc(String(s.name).replace(/\s*\(.*\)$/, "")) + ", " + esc(distTxt) + " away" +
      '<small><span class="' + (old || !seaLive ? "cx-old" : "") + '">' + esc(seaTimeTxt) + "</span> · " + (s.source === "coops" ? "NOAA tide station" : "NOAA NDBC buoy") +
      (safeURL(s.page_url) ? ' · <a href="' + esc(safeURL(s.page_url)) + '" target="_blank" rel="noopener noreferrer">Source ↗</a>' : "") + "</small></span>";
  }
  // The card element is reused for every location, even during a pending load.
  var cardGeneration = 0, activeSea = null;
  function refreshSeaNodes() {
    var nodes = [];
    if (activeSea) {
      if (!activeSea.el || activeSea.el.isConnected === false || (activeSea.card && (activeSea.card.hidden || activeSea.card.isConnected === false))) {
        activeSea = null;
      } else {
        nodes.push(activeSea.el);
      }
    }
    if (typeof document !== "undefined" && document.querySelectorAll) {
      document.querySelectorAll(".cx-sea").forEach(function (el) {
        if (nodes.indexOf(el) < 0) nodes.push(el);
      });
    }
    nodes.forEach(function (p) {
      var meta = p && p._cxSea;
      if (!meta || p.isConnected === false) return;
      var n = seaTempNear(meta.lat, meta.lon);
      if (!n) {
        if (typeof p.remove === "function") p.remove();
        if (activeSea && activeSea.el === p) activeSea = null;
        return;
      }
      p.innerHTML = seaInnerHTML(n);
    });
  }
  function onCard(e) {
    var visit = ++cardGeneration;
    activeSea = null;
    var d = e.detail || {}, el = d.el;
    if (!el || d.isMarine === false) return;
    ready.then(function () {
      if (visit !== cardGeneration || el.hidden || el.isConnected === false) return;
      var body = el.querySelector(".body");
      // Fresh-water cards (rivers, lakes, stocked lakes) get the river row instead.
      if (!body || body.querySelector(".cx-sea") || el.querySelector(".wpin,.st-pin,.wc,.cx-slot")) return;
      var n = seaTempNear(d.lat, d.lon);
      if (!n) return;
      var p = document.createElement("p");
      p.className = "cx-sea";
      p._cxSea = { lat: d.lat, lon: d.lon };
      p.innerHTML = seaInnerHTML(n);
      var anchor = body.querySelector(":scope > .bd-near") || body.querySelector(":scope > .src");
      if (anchor) body.insertBefore(p, anchor); else body.appendChild(p);
      activeSea = { el: p, card: el, lat: d.lat, lon: d.lon };
    });
  }
  window.addEventListener("salish:card", onCard);
  window.addEventListener("salish:card-close", function () { ++cardGeneration; activeSea = null; });

  // ---- load ----
  var readyResolve;
  var ready = new Promise(function (resolve) { readyResolve = resolve; });
  var feedGen = { rivers: 0, counts: 0, temps: 0, lakes: 0 };
  var reloadPairIgnore = null, reloadPairTimer = null;
  function clearReloadPair() {
    reloadPairIgnore = null;
    if (reloadPairTimer != null && typeof clearTimeout === "function") {
      clearTimeout(reloadPairTimer);
      reloadPairTimer = null;
    }
  }
  function refreshAllOpen() {
    fillSlots();
    refreshSeaNodes();
    expireLakes();
  }
  function loadConditions() {
    var gR = ++feedGen.rivers, gC = ++feedGen.counts, gT = ++feedGen.temps, gL = ++feedGen.lakes;
    var applied = false;
    Promise.all([
      getJSON("./data/rivers.json").then(function (d) { if (gR !== feedGen.rivers) return; rivers = d || {}; applied = true; }).catch(function () { if (gR !== feedGen.rivers) return; rivers = {}; applied = true; }),
      getJSON("./data/counts.json").then(function (d) { if (gC !== feedGen.counts) return; counts = d; applied = true; }).catch(function () { if (gC !== feedGen.counts) return; counts = null; applied = true; }),
      getJSON("./data/water_temp.json").then(function (d) { if (gT !== feedGen.temps) return; temps = d; applied = true; }).catch(function () { if (gT !== feedGen.temps) return; temps = null; applied = true; }),
      getJSON("./data/lake_profiles.json").then(function (d) { if (gL !== feedGen.lakes) return; lakes = d; applied = true; }).catch(function () { if (gL !== feedGen.lakes) return; lakes = null; applied = true; })
    ]).then(function () {
      if (applied) {
        refreshAllOpen();
        try { window.dispatchEvent(new Event("salish:conditions")); } catch (e) { /* old browser */ }
      }
      readyResolve();
    });
  }
  function reloadIfCached(ev) {
    var evType = ev && typeof ev.type === "string" ? ev.type : "";
    if (typeof navigator !== "undefined" && navigator.onLine === false) {
      clearReloadPair();
      refreshAllOpen();
      return;
    }
    if (evType && reloadPairIgnore && evType === reloadPairIgnore) {
      clearReloadPair();
      return;
    }
    clearReloadPair();
    if (evType === "online" || evType === "salish:online") {
      reloadPairIgnore = evType === "online" ? "salish:online" : "online";
      if (typeof setTimeout === "function") {
        reloadPairTimer = setTimeout(function () {
          reloadPairTimer = null;
          reloadPairIgnore = null;
        }, 0);
      }
    }
    var jobs = [], applied = false;
    function refreshFeed(key, url, onVal) {
      var gen = ++feedGen[key];
      jobs.push(getJSON(url, true).then(function (d) {
        if (gen !== feedGen[key]) return;
        onVal(d);
        applied = true;
      }).catch(function () {}));
    }
    if (!rivers || !rivers.status || rivers.__fromCache) refreshFeed("rivers", "./data/rivers.json", function (d) { rivers = d || {}; });
    if (!counts || counts.__fromCache) refreshFeed("counts", "./data/counts.json", function (d) { counts = d; });
    if (!temps || temps.__fromCache) refreshFeed("temps", "./data/water_temp.json", function (d) { temps = d; });
    if (!lakes || lakes.__fromCache) refreshFeed("lakes", "./data/lake_profiles.json", function (d) { lakes = d; });
    if (!jobs.length) { refreshAllOpen(); return; }
    Promise.all(jobs).then(function () {
      if (applied) refreshAllOpen();
    });
  }
  window.addEventListener("offline", function () { clearReloadPair(); refreshAllOpen(); });
  window.addEventListener("online", reloadIfCached);
  window.addEventListener("salish:online", reloadIfCached);
  window.addEventListener("salish:timechange", refreshAllOpen);
  window.addEventListener("salish:time", refreshAllOpen);
  window.addEventListener("pageshow", refreshAllOpen);
  if (typeof document !== "undefined" && document.addEventListener) {
    document.addEventListener("visibilitychange", function () {
      if (!document.hidden) refreshAllOpen();
    });
  }
  if (typeof setInterval === "function") {
    setInterval(function () {
      if (typeof document !== "undefined" && document.hidden) return;
      refreshAllOpen();
    }, 60000);
  }
  if (window.SalishFetch && window.SalishFetch.afterFirstPaint) window.SalishFetch.afterFirstPaint(loadConditions);
  else loadConditions();

  window.SalishConditions = { ready: ready, waterHTML: waterHTML, hatcheryHot: hatcheryHot, seaTempNear: seaTempNear, isTrulyLive: isTrulyLive };
})();
