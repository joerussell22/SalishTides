// SalishTides map: NOAA chart depths over a free base map, NOAA current
// stations with slack times, live NDBC wind, the nearest NOAA tide station's
// tides and moon phase.
// Tapping a marker opens a spot card: a zoomed NOAA chart of the area, the
// current right now in words, and a 24-hour chart from NOAA's 30-minute
// predictions. Data files are relative (./data/...) for GitHub Pages.
(function () {
  "use strict";
  var COMPASS = ["N", "NNE", "NE", "ENE", "E", "ESE", "SE", "SSE", "S", "SSW", "SW", "WSW", "W", "WNW", "NW", "NNW"];
  var CHART_EXPORT = "https://gis.charttools.noaa.gov/arcgis/rest/services/MCS/NOAAChartDisplay/MapServer/exts/MaritimeChartService/MapServer/export";
  // Quiet chart (issue #63 + design audit R4): NOAA's ECDIS display categories 1
  // (base: coastline, depth areas, contours, piers) + 4 (other: soundings) with
  // layers=show:1,2,3 so rocks, kelp, obstructions, wrecks (layer 3), depths/soundings
  // (layer 2), and piers/mooring buoys (layer 1) all stay on water while layer 0
  // (ENC cell display borders) is omitted. The beach-line land mask (st-land-*) cuts
  // layer 1's beige land cleanly at the shoreline. The service ignores its own Night
  // ColorScheme, so the day chart is darkened in MapLibre instead (see CHART_PAINT).
  var CHART_DP = encodeURIComponent(JSON.stringify({ ECDISParameters: { version: "10.9.1", DynamicParameters: { Parameter: [{ name: "DisplayCategory", value: "1,4" }] } } }));
  var CHART = CHART_EXPORT + "?bbox={bbox-epsg-3857}&bboxSR=3857&imageSR=3857&size=512,512&format=png&transparent=true&f=image&layers=show:1,2,3&display_params=" + CHART_DP;
  // Dark chart: brightness-min > brightness-max inverts lightness (white water -> near
  // black, black soundings -> light), hue-rotate 180 puts the hues back (blue shallows
  // stay blue), low saturation turns the beige land a neutral dark grey. Opacity is
  // faint when zoomed out (where NOAA swaps between ENC cells of different scale and
  // their water tints meet in a straight line) and full from zoom 10.5, where anglers
  // read soundings, so the edge is a soft step, not a seam. Off in Layers if wanted.
  var CHART_PAINT = { "raster-opacity": ["interpolate", ["linear"], ["zoom"], 8, 0.4, 10.5, 0.85], "raster-brightness-min": 0.84, "raster-brightness-max": 0.07,
    "raster-hue-rotate": 180, "raster-saturation": -0.9, "raster-contrast": -0.15 };
  var CHART_PAINT_LIGHT = { "raster-opacity": ["interpolate", ["linear"], ["zoom"], 8, 0.45, 10.5, 0.9], "raster-brightness-min": 0, "raster-brightness-max": 1,
    "raster-hue-rotate": 0, "raster-saturation": -0.12, "raster-contrast": 0.04 };
  var SAT = "https://basemap.nationalmap.gov/arcgis/rest/services/USGSImageryOnly/MapServer/tile/{z}/{y}/{x}";
  var markers = { currents: [], wind: [] };
  var HOUR = 3600000;
  // The viewed moment: time.js's SalishTime (the sheet's date/hour scrubber), else real time.
  function NOW() { return window.SalishTime ? window.SalishTime.now() : Date.now(); }

  function esc(s) { return String(s).replace(/[&<>"]/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]; }); }
  function clockMs(t) { return typeof t === "number" ? t : Date.parse(t); }
  function pt(t, withDay) {
    var ms = clockMs(t);
    var clock = window.SalishTime && window.SalishTime.clock ? window.SalishTime.clock(ms) :
      new Date(ms).toLocaleString("en-US", { timeZone: "America/Los_Angeles", hour: "numeric", minute: "2-digit" });
    if (!withDay) return clock;
    var wd = new Date(ms).toLocaleString("en-US", { timeZone: "America/Los_Angeles", weekday: "short" });
    return wd + " " + clock;
  }
  function short(t) { return pt(t); }
  function hourLabel(t) { return pt(t); }
  function compass(deg) { return deg == null ? "" : COMPASS[Math.round(deg / 22.5) % 16]; }
  function inWords(ms) {
    var m = Math.max(0, Math.round(ms / 60000)), h = Math.floor(m / 60);
    return h ? h + " h " + (m % 60) + " min" : m + " min";
  }
  function arrow(deg) {
    return '<svg viewBox="0 0 24 24" style="transform:rotate(' + deg + 'deg)"><path d="M12 2 19 20 12 16 5 20Z" fill="currentColor"/></svg>';
  }
  function getJSON(url) {
    if (window.fetchOnce) return window.fetchOnce(url);
    return fetch(url, { cache: "no-store" }).then(function (r) { if (!r.ok) throw new Error("HTTP " + r.status); return r.json(); });
  }
  var bootData = null, bootStale = false;
  var BOOT_MAX_AGE = 2 * 3600000;
  function bootAgeMs(boot) {
    var iso = boot && (boot.as_of_iso || boot.as_of_utc || boot.generated_utc);
    var t = iso ? Date.parse(iso) : NaN;
    return isNaN(t) ? Infinity : Date.now() - t;
  }
  function alertRank(a) {
    var e = (a && a.event) || "";
    if (/Hurricane|Storm Warning/.test(e)) return 5;
    if (/Gale Warning|Warning/.test(e)) return 4;
    if (/Advisory/.test(e)) return 3;
    if (/Watch/.test(e)) return 2;
    return 1;
  }
  var weatherSeen = false, savedBootAlerts = null;
  function renderAlertsRow(list, opts) {
    var alertRow = document.getElementById("alertRow"), alertEl = document.getElementById("alertNow");
    if (!alertRow || !alertEl) return;
    opts = opts || {};
    // An older first-paint response must never replace the live point/zone check.
    if (opts.boot) {
      if (weatherSeen) return;
      if (list.length) savedBootAlerts = { list:list, asOf:opts.asOf };
    } else {
      weatherSeen = true;
      if (!opts.failed && !opts.degraded) savedBootAlerts = null;
      if (opts.failed && !list.length && savedBootAlerts) {
        list = savedBootAlerts.list;
        opts = { failed:true, degraded:true, asOf:savedBootAlerts.asOf };
      }
    }
    var norm = window.SalishWeather && window.SalishWeather.normalizeAlerts
      ? window.SalishWeather.normalizeAlerts(list, Date.now(), true)
      : (function () {
          var seen = {}, now = Date.now();
          return (list || []).filter(function (a) {
            if (!a || !a.event || (a.status && a.status !== "Actual")) return false;
            var end = a.ends || a.expires || "";
            return !end || Date.parse(end) >= now;
          }).sort(function (a, b) {
            return (alertRank(b) - alertRank(a)) || ((Date.parse(a.ends || a.expires || "") || Infinity) - (Date.parse(b.ends || b.expires || "") || Infinity));
          }).filter(function (a) {
            var k = String(a.event).trim().toLowerCase() + "|" + (a.ends || a.expires || "");
            if (seen[k]) return false; seen[k] = 1; return true;
          });
        })();
    var planned = window.SalishTime && !window.SalishTime.live();
    if (!norm.length && (opts.failed || planned)) {
      alertRow.hidden = false;
      var message = planned ? "Alerts for the selected time are unknown" : "Alerts unavailable";
      alertEl.innerHTML = message + ' — <a href="https://www.weather.gov/sew/" target="_blank" rel="noopener noreferrer">check NWS ↗</a>';
      return;
    }
    if (!norm.length) { alertRow.hidden = true; alertEl.textContent = ""; return; }
    alertRow.hidden = false;
    var suffix = opts.degraded && opts.asOf ? " (as of " + opts.asOf + ")" : "";
    var label = planned ? (opts.current ? "Current NWS · " : "NWS bulletin · ") : "";
    alertEl.textContent = label + norm.map(function (a) {
      var end = a.ends || a.expires;
      return a.event + (end ? " until " + pt(end, true) : " until further notice");
    }).join(" · ") + suffix;
  }
  function markFirstPaint() {
    if (window.SalishFirstPaint) return;
    window.SalishFirstPaint = true;
    try { window.dispatchEvent(new Event("salish:firstpaint")); } catch (e) { /* old browser */ }
  }
  function paintBoot(boot) {
    bootData = boot;
    var age = bootAgeMs(boot);
    bootStale = !!(boot && boot.__fromCache) || !Number.isFinite(age) || age < 0 || age > BOOT_MAX_AGE;
    var asOfRow = document.getElementById("bootAsOfRow"), asOfEl = document.getElementById("bootAsOf");
    var bootIso = boot && (boot.as_of_iso || boot.as_of_utc || boot.generated_utc);
    var stamp = bootIso ? pt(bootIso, true) : (boot && boot.as_of) || "unknown";
    var feed = boot && boot.alerts, bootAlerts = feed && Array.isArray(feed.alerts) ? feed.alerts : [];
    var incomplete = !feed || feed.status !== "ok" || !Array.isArray(feed.alerts) ||
      !!(feed.partial_errors && feed.partial_errors.length) || bootAlerts.some(function (a) { return !a || !a.event; });
    renderAlertsRow(bootAlerts, { boot:true, failed:bootStale || incomplete, degraded:bootStale || incomplete, asOf:stamp });
    if (bootStale && asOfRow && asOfEl) {
      asOfRow.hidden = false;
      asOfEl.textContent = "Stale snapshot · " + stamp;
    } else if (asOfRow) asOfRow.hidden = true;
    var tide = boot && boot.tide, slack = boot && boot.slack, moon = boot && boot.moon;
    // The tiny snapshot describes just the opening home point.
    if (typeof map !== "undefined" && map && (activeCardRef || (opening && opening.source !== "none") ||
        kmBetween(waterPoint(), {lat:47.78,lon:-122.48}) > 0.05)) tide = slack = null;
    var tideEl = document.getElementById("tideNow"), slackEl = document.getElementById("slackNow"), moonEl = document.getElementById("moonNow");
    // The row names the station its tide is from. boot.json's is the home water's nearest (fetch_boot.py), whatever NOAA calls it today;
    // until that loads, and while it is stale, the row says only "Tide" (it said "Tide · Seattle" whatever the numbers were).
    var tideLab = document.getElementById("tideLab");
    if (tideLab) tideLab.textContent = tide && tide.status === "ok" && !bootStale && tide.name ? "Tide · " + tide.name : "Tide";
    if (bootStale) {
      if (tideEl) tideEl.textContent = "Loading live NOAA predictions…";
      if (slackEl) slackEl.textContent = "Loading live NOAA predictions…";
      markFirstPaint();
      return;
    }
    var now = Date.now();
    var highs = [], lows = [];
    ((tide && tide.upcoming) || []).forEach(function (e) {
      if (!e || Date.parse(e.time_utc) <= now) return;
      if (e.type === "high") highs.push(e);
      if (e.type === "low") lows.push(e);
    });
    var nextHigh = highs[0] || (tide && tide.next_high && Date.parse(tide.next_high.time_utc) > now ? tide.next_high : null);
    var nextLow = lows[0] || (tide && tide.next_low && Date.parse(tide.next_low.time_utc) > now ? tide.next_low : null);
    if (tideEl && tide && tide.status === "ok" && nextHigh && nextLow) {
      tideEl.textContent = "High " + Number(nextHigh.height_ft_mllw).toFixed(1) + " ft at " + pt(nextHigh.time_utc) +
        " · Low " + Number(nextLow.height_ft_mllw).toFixed(1) + " ft at " + pt(nextLow.time_utc);
    } else if (tideEl && tide && tide.status === "ok") {
      tideEl.textContent = "Loading…";
    }
    var slacks = ((slack && slack.upcoming) || []).filter(function (e) { return e && Date.parse(e.time_utc) > now; });
    var nextSlack = slacks[0] || (slack && slack.time_utc && Date.parse(slack.time_utc) > now ? slack : null);
    if (slackEl && slack && slack.status === "ok" && nextSlack) {
      slackEl.textContent = (nextSlack.spot || nextSlack.station_name || nextSlack.station_id) + ": " + pt(nextSlack.time_utc, true) +
        (nextSlack.label ? " (" + nextSlack.label + ")" : "");
    } else if (slackEl && slack && slack.status === "ok") {
      slackEl.textContent = "Loading…";
    }
    if (moonEl && moon && moon.status === "ok") {
      moonEl.textContent = moon.phase + (moon.illumination_pct != null ? " · " + moon.illumination_pct + "% illuminated" : "");
    }
    markFirstPaint();
  }
  function valueAt(series, t) {
    for (var i = 1; i < series.length; i++) {
      var a = Date.parse(series[i - 1][0]), b = Date.parse(series[i][0]);
      if (t >= a && t <= b) return series[i - 1][1] + (series[i][1] - series[i - 1][1]) * (t - a) / (b - a);
    }
    return null;
  }
  // Past the 36 h NOAA series, draw the curve from NOAA's event times instead:
  // half-cosine between consecutive extremes/slacks (values: slack 0, flood +,
  // ebb -, tide heights). Only the event times and values are NOAA's; the shape
  // between them is approximate and the chart says so.
  function covers(series, t0, t1) {
    return !!(series && series.length > 2 && Date.parse(series[0][0]) <= t0 && Date.parse(series[series.length - 1][0]) >= t1);
  }
  function cosSeries(pts, t0, t1) {
    var out = [];
    for (var i = 1; i < pts.length; i++) {
      var a = pts[i - 1], b = pts[i];
      if (b[0] < t0 - 2 * HOUR || a[0] > t1 + 2 * HOUR) continue;
      for (var t = Math.ceil(a[0] / (30 * 60000)) * 30 * 60000; t < b[0]; t += 30 * 60000) {
        var f = (t - a[0]) / (b[0] - a[0]);
        out.push([new Date(t).toISOString(), +(a[1] + (b[1] - a[1]) * (1 - Math.cos(Math.PI * f)) / 2).toFixed(2)]);
      }
    }
    return out;
  }
  function currentFromEvents(events, t0, t1) {
    return cosSeries(events.map(function (e) { return [Date.parse(e.time_utc), e.type === "slack" ? 0 : e.type === "ebb" ? -e.speed_kt : e.speed_kt]; }), t0, t1);
  }
  function tideFromEvents(events, t0, t1) {
    return cosSeries(events.map(function (e) { return [Date.parse(e.time_utc), e.height_ft_mllw]; }), t0, t1);
  }
  // Does this station's event list span the moment? (14 days are loaded.)
  function inRange(events, now, series) {
    if (covers(series, now, now)) return true;
    return !!(events && events.length && Date.parse(events[0].time_utc) <= now && Date.parse(events[events.length - 1].time_utc) >= now);
  }
  var APPROX = '<p class="approx">Times and peaks are NOAA predictions; the shape between NOAA times is approximate.</p>';
  function window24(series, t0, t1) {
    return series.map(function (p) { return [Date.parse(p[0]), p[1]]; }).filter(function (p) { return p[0] >= t0 - HOUR && p[0] <= t1 + HOUR; });
  }
  function hourTicks(x, t0, t1, yy) {
    var out = "";
    for (var h = Math.ceil(t0 / (6 * HOUR)) * 6 * HOUR; h <= t1; h += 6 * HOUR) out += '<text x="' + x(h).toFixed(1) + '" y="' + yy + '" class="tick">' + hourLabel(h) + "</text>";
    return out;
  }

  // ---- charts (plain SVG) ----
  // SVG user units match the real panel inner width 1:1 so 12 px SVG text renders at
  // exactly 12 px on screen (no viewBox bloat on wide monitors), and every label checks
  // curve, dot, now-line and sibling-box clearance before placing.
  function textW(s, fs) { return Math.ceil(String(s).length * (fs || 12) * 0.68 + 8); }
  function chartWidthFor(kind) {
    if (kind === "sheet") {
      var tc = document.getElementById("tideChart");
      var liveS = tc && tc.clientWidth > 140 ? tc.clientWidth : (sheet && sheet.clientWidth > 140 ? sheet.clientWidth - 32 : drawerPx() - 36);
      return Math.floor(Math.max(240, Math.min(720, liveS - 10)));
    }
    var cb = card && !card.hidden ? card.querySelector(".body") : null;
    var liveC = cb && cb.clientWidth > 140 ? cb.clientWidth : (phone()
      ? Math.min(560, window.innerWidth) - 32
      : ((card && !card.hidden && card.clientWidth > 140 ? card.clientWidth : activeCardW()) - 32));
    return Math.floor(Math.max(240, Math.min(720, liveC - 10)));
  }
  function placer(W, X0) {
    var boxes = [];
    X0 = X0 || 0;
    function free(b) { for (var i = 0; i < boxes.length; i++) { var o = boxes[i]; if (b.l < o.r && b.r > o.l && b.t < o.b && b.b > o.t) return false; } return true; }
    var put = function (x, y, s, anc, fs) {
      var w = textW(s, fs), h = (fs || 12) + 4, a = anc === "end" ? x - w : anc === "start" ? x : x - w / 2;
      if (a < X0) { a = X0; anc = "start"; x = X0; } else if (a + w > W) { a = W - w; anc = "end"; x = W; }
      var b = { l: a, r: a + w, t: y - h + 3, b: y + 3 };
      if (!free(b)) return null;
      boxes.push(b);
      return { x: x, anc: anc };
    };
    // Reserve a whole box (multi-line labels); false if it would overlap.
    put.box = function (l, r, t, b) { var bx = { l: l, r: r, t: t, b: b }; if (!free(bx)) return false; boxes.push(bx); return true; };
    return put;
  }
  // Slack windows: the weak-current window the feed gives each NOAA slack (win_start_utc / win_end_utc,
  // scripts/slack_window.py from NOAA Table 4 "Duration of slack", 0.5 kt column). A slack without one gets
  // no band and is never "slack now" (fail closed). Two slacks whose in-between peak stays under 0.5 kt (NOAA
  // event speed and the 30-min series) merge into one "long slack" window: the current never really gets going.
  var WEAK_KT = 0.5;
  function slackWin(e) {
    var a = Date.parse(e && e.win_start_utc), b = Date.parse(e && e.win_end_utc);
    return isFinite(a) && isFinite(b) ? { a: a, b: b } : null;
  }
  function inSlackWin(e, t) { var w = slackWin(e); return !!w && t >= w.a && t <= w.b; }
  function slackWindows(events, series, from, to) {
    var sl = events.filter(function (e) { return e.type === "slack"; }), out = [], cur = null;
    for (var i = 0; i < sl.length; i++) {
      var t = Date.parse(sl[i].time_utc), sw = slackWin(sl[i]);
      if (t < from - 30 * HOUR || t > to + 30 * HOUR) continue;
      if (!sw) { if (cur) out.push(cur); cur = null; continue; }
      if (cur) {
        var a = Date.parse(cur.last.time_utc), pk = null;
        events.forEach(function (e) { var te = Date.parse(e.time_utc); if (e.type !== "slack" && te > a && te < t && (!pk || e.speed_kt > pk.kt)) pk = { kt: e.speed_kt, type: e.type, t: te }; });
        (series || []).forEach(function (p) { var tp = Date.parse(p[0]); if (tp > a && tp < t && (!pk || Math.abs(p[1]) > pk.kt)) pk = { kt: Math.abs(p[1]), type: p[1] < 0 ? "ebb" : "flood", t: tp }; });
        if (pk && pk.kt < WEAK_KT) { cur.b = sw.b; cur.last = sl[i]; cur.n++; if (!cur.peak || pk.kt > cur.peak.kt) cur.peak = pk; continue; }
        out.push(cur);
      }
      cur = { a: sw.a, b: sw.b, first: sl[i], last: sl[i], n: 1, peak: null };
    }
    if (cur) out.push(cur);
    return out.map(function (w) { w.long = w.n > 1; return w; }).filter(function (w) { return w.b >= from && w.a <= to; });
  }
  // ---- mixed tides: Washington gets two highs and two lows a tidal day (~24.8 h), unequal
  // in height. Each NOAA extreme is tagged against its same-type neighbours (about 12.4 h
  // away): HH higher high, LH lower high, HL higher low, LL lower low; a lone high or low
  // in its tidal day stays H or L.
  var TIDE_WORD = { HH: "higher high", LH: "lower high", HL: "higher low", LL: "lower low", H: "high", L: "low" };
  var tagCache = typeof WeakMap === "function" ? new WeakMap() : null;
  function tideTags(events) {
    if (tagCache && tagCache.has(events)) return tagCache.get(events);
    var out = {};
    ["high", "low"].forEach(function (type) {
      var ev = events.filter(function (e) { return e.type === type; }).map(function (e) { return { e: e, t: Date.parse(e.time_utc), h: e.height_ft_mllw }; });
      ev.forEach(function (c, i) {
        var nb = [ev[i - 1], ev[i + 1]].filter(function (n) { return n && Math.abs(n.t - c.t) < 16 * HOUR; }), up;
        if (!nb.length) { out[c.e.time_utc] = type === "high" ? "H" : "L"; return; }
        if (nb.every(function (n) { return c.h > n.h; })) up = true;
        else if (nb.every(function (n) { return c.h <= n.h; })) up = false;
        else { var near = nb.sort(function (a, b) { return Math.abs(a.t - c.t) - Math.abs(b.t - c.t); })[0]; up = c.h > near.h; }
        out[c.e.time_utc] = type === "high" ? (up ? "HH" : "LH") : (up ? "HL" : "LL");
      });
    });
    if (tagCache) tagCache.set(events, out);
    return out;
  }
  function tideTag(events, e) { return tideTags(events)[e.time_utc] || (e.type === "high" ? "H" : "L"); }
  // Tap-to-open key for the HH/LH/HL/LL tags (spot card and Seattle tide).
  var TIDE_KEY = '<details class="tkey"><summary>HH · LH · HL · LL?</summary><p>Washington has mixed tides: two highs and two lows a day, unequal in height. ' +
    "<b>HH</b> higher high · <b>LH</b> lower high · <b>HL</b> higher low · <b>LL</b> lower low (H or L when a day has only one). " +
    "The biggest swing is usually HH→LL or LL→HH. Heights in ft above MLLW (mean lower low water).</p>" +
    "</details>";
  // Nearest NOAA tide station to a current station (the overlay and the slack-vs-tide line).
  var stationLookup, placeArea = null;
  function waterPoint() {
    var p = activeCardRef && cardLngLat || map.getCenter();
    return {lat:p.lat, lon:p.lng, kind:activeCardRef && activeCardRef.kind, marine_area:placeArea};
  }
  function stationPair(point) {
    return stationLookup ? stationLookup(point) : {current:null, tide:null};
  }
  function nearestTide(lat, lon) {
    var near = stationPair({lat:lat,lon:lon}).tide;
    return near && near.st;
  }

  // ---- the spot card / sheet chart: a fisherman's TIDE chart ----
  // Tide height in ft above MLLW at the nearest NOAA tide station, a labelled ft axis and
  // a thin 0 ft (MLLW) line. Dots only at the peaks and valleys: the tide turns and stands
  // there, each tagged HH/LH/HL/LL + height + time. The swing in ft sits mid-segment between turns.
  // A tide turn is an instant: NOAA CO-OPS publishes the time and height of each high and low and
  // no window around it (AO-029.1 §3). On a small exchange the water stands for hours; on a big one
  // it turns in minutes, so no fixed band is drawn or printed anywhere. turns()/nextTurn() are the
  // one definition of a tide turn every reader uses (chart, station card, the answer line).
  // Horizontal slack is a different event at a different time: where a NOAA current station sits
  // within PAIR_KM of the tide station, its slack instants are marked "Current slack (station)".
  var PAIR_KM = 25;
  function turns(tide, from, to) {
    return (tide.events || []).filter(function (e) { var t = Date.parse(e.time_utc); return (e.type === "high" || e.type === "low") && t >= from && t <= to; });
  }
  // The next NOAA high or low at or after now (exact instant).
  function nextTurn(tide, now) { return turns(tide, now, Infinity)[0] || null; }
  function kmBetween(a, b) {
    var r = Math.PI / 180, dLat = (b.lat - a.lat) * r, dLon = (b.lon - a.lon) * r;
    var h = Math.sin(dLat / 2) * Math.sin(dLat / 2) + Math.cos(a.lat * r) * Math.cos(b.lat * r) * Math.sin(dLon / 2) * Math.sin(dLon / 2);
    return 2 * 6371 * Math.asin(Math.min(1, Math.sqrt(h)));
  }
  // The current station paired to a tide station for the chart's slack marker, or null past PAIR_KM.
  function pairedCurrent(tide, st) {
    if (!tide || !st || st.status !== "ok" || tide.lat == null || st.lat == null) return null;
    return kmBetween(tide, st) <= PAIR_KM ? st : null;
  }
  function tideHeroChart(tide, now, name, targetW, curSt) {
    var W = Math.round(Math.max(240, Math.min(720, targetW || chartWidthFor("card"))));
    var H = 296, L = 52, R = 12, T = 26, B = 64;
    var t0 = now - 2 * HOUR, t1 = now + 22 * HOUR, series = tide.series_ft || [], approx = !covers(series, t0, t1);
    if (approx) series = tideFromEvents(tide.events, t0, t1);
    var pts = window24(series, t0, t1).filter(function (p) { return p[0] > t0 && p[0] < t1; });
    var v0 = valueAt(series, t0), v1 = valueAt(series, t1);
    if (v0 != null) pts.unshift([t0, v0]);
    if (v1 != null) pts.push([t1, v1]);
    if (pts.length < 3) return "";
    var pb = H - B, vs = pts.map(function (p) { return p[1]; });
    var lo = Math.min(0, Math.min.apply(null, vs)), hi = Math.max.apply(null, vs);
    if (hi - lo < 4) hi = lo + 4;
    var tT = T + 38, tB = pb - 40;
    var x = function (t) { return L + (t - t0) / (t1 - t0) * (W - L - R); };
    var y = function (v) { return tB - (v - lo) / (hi - lo) * (tB - tT); };
    var xy = pts.map(function (p) { return [x(p[0]), y(p[1])]; });
    var line = xy.map(function (p, i) { return (i ? "L" : "M") + p[0].toFixed(1) + " " + p[1].toFixed(1); }).join("");
    // Does the curve pass through a padded text box? (labels never sit on the curve)
    function onCurve(l, r, tp, bt) {
      for (var i = 1; i < xy.length; i++) {
        var a = xy[i - 1], b = xy[i];
        if (b[0] < l - 3 || a[0] > r + 3) continue;
        for (var k = 0; k <= 6; k++) {
          var px = a[0] + (b[0] - a[0]) * k / 6, py = a[1] + (b[1] - a[1]) * k / 6;
          if (px >= l - 3 && px <= r + 3 && py >= tp - 3 && py <= bt + 3) return true;
        }
      }
      return false;
    }
    var put = placer(W - R, L + 2), txt = "", grid = "", leaders = "", dots = "", bands = "", rowTop = 18, rowTick = H - 10;
    var nx = x(now), nv = valueAt(series, now), nowWord = window.SalishTime && !window.SalishTime.live() ? "VIEWING" : "NOW";
    var p0 = put(nx, rowTop, nowWord, "middle");
    if (p0) txt += '<text x="' + p0.x.toFixed(1) + '" y="' + rowTop + '" class="chalk-cyan-tx nowlab" style="text-anchor:' + p0.anc + '">' + nowWord + "</text>";
    // ft axis: 0, 4, 8, 12 ft (2 ft steps on small ranges); 0 ft = MLLW
    var step = hi - lo >= 9 ? 4 : 2;
    for (var v = Math.ceil(lo / step) * step; v <= hi + 0.01; v += step) {
      var gy = y(v).toFixed(1);
      grid += '<line x1="' + L + '" x2="' + (W - R) + '" y1="' + gy + '" y2="' + gy + '" class="' + (v === 0 ? "chalk-leader mllw" : "grid") + '"/>';
      txt += '<text x="' + (L - 6) + '" y="' + (+gy + 4).toFixed(1) + '" class="chalk-unit yax">' + v + " ft</text>";
    }
    if (lo <= 0 && hi >= 0) {
      txt += '<text x="' + (W - R) + '" y="' + (y(0) - 4).toFixed(1) + '" class="chalk-cyan-tx datumlab">MLLW</text>';
    }
    // NOAA highs and lows (exact instants; no band around them).
    var tv = turns(tide, t0 - 10 * HOUR, t1 + 10 * HOUR);
    // Paired NOAA current station: its slack instants as thin dashed verticals, named once.
    var curName = curSt ? (curSt.spot || curSt.station_name || "") : "", curSl = !curSt ? [] : (curSt.events || []).filter(function (e) {
      var t = Date.parse(e.time_utc); return e.type === "slack" && t > t0 + 5 * 60000 && t < t1 - 5 * 60000;
    });
    curSl.forEach(function (e) {
      var sx = x(Date.parse(e.time_utc)).toFixed(1);
      bands += '<line x1="' + sx + '" x2="' + sx + '" y1="' + T + '" y2="' + pb + '" class="curslack"/>';
    });
    // Reserve turn dots + now dot + MLLW label before placing turn labels so text never covers dots.
    if (lo <= 0 && hi >= 0) put.box(W - R - 48, W - R, y(0) - 18, y(0) + 2);
    var visTurns = tv.filter(function (e) { var t = Date.parse(e.time_utc); return t >= t0 + 10 * 60000 && t <= t1 - 10 * 60000; });
    if (nv != null) put.box(nx - 8, nx + 8, y(nv) - 8, y(nv) + 8);
    visTurns.forEach(function (e) {
      var cx = x(Date.parse(e.time_utc)), cy = y(e.height_ft_mllw);
      put.box(cx - 7, cx + 7, cy - 7, cy + 7);
      dots += '<circle cx="' + cx.toFixed(1) + '" cy="' + cy.toFixed(1) + '" r="3.5" class="turndot"/>';
    });
    // Dots + dashed 4-3 chalk leaders + 2-line tabular tags ("HH 12.3 ft" / "5:13 AM"), strictly clear of curve & siblings.
    visTurns.forEach(function (e) {
      var cx = x(Date.parse(e.time_utc)), cy = y(e.height_ft_mllw), up = e.type === "high";
      var l1 = tideTag(tide.events, e) + " " + e.height_ft_mllw.toFixed(1) + " ft", l2 = short(e.time_utc), w = Math.max(textW(l1), textW(l2));
      var aboveY1 = Math.max(T + 14, cy - 26), belowY1 = Math.min(pb - 21, cy + 20);
      var ySlots = up ? [aboveY1, belowY1] : [belowY1, aboveY1];
      var xTries = [cx - w / 2, cx + 10, cx - 10 - w, nx + 8, nx - 8 - w];
      var placed = false;
      for (var yi = 0; yi < ySlots.length && !placed; yi++) {
        var y1 = ySlots[yi], y2 = y1 + 15;
        if (y1 - 12 < T + 1 || y2 + 3 > pb - 2) continue;
        for (var k = 0; k < xTries.length; k++) {
          var l = Math.min(Math.max(xTries[k], L + 4), W - R - w), r = l + w, tp = y1 - 12, bt = y2 + 3;
          if (nx > l - 4 && nx < r + 4) continue;
          if (onCurve(l, r, tp, bt) || !put.box(l - 3, r + 3, tp - 2, bt + 2)) continue;
          var lx = l + w / 2, ly = y1 < cy ? y2 + 3 : y1 - 12;
          leaders += '<line x1="' + cx.toFixed(1) + '" y1="' + (cy + (y1 < cy ? -4 : 4)).toFixed(1) + '" x2="' + lx.toFixed(1) + '" y2="' + ly.toFixed(1) + '" class="chalk-leader"/>';
          txt += '<text x="' + lx.toFixed(1) + '" y="' + y1.toFixed(1) + '" class="chalk-label turnlab">' + esc(l1) + "</text>" +
            '<text x="' + lx.toFixed(1) + '" y="' + y2.toFixed(1) + '" class="chalk-unit turntime">' + esc(l2) + "</text>";
          placed = true;
          break;
        }
      }
    });
    // Name the paired current station at its next slack only where the NOAA high/low tags left room
    // (they always win the space); the legend names it either way.
    var nextSl = curSl.filter(function (e) { return Date.parse(e.time_utc) >= now; })[0] || curSl[0];
    if (nextSl) {
      var slTx = "Current slack (" + curName + ")", slX = x(Date.parse(nextSl.time_utc)), pc = put(slX + 4, T + 12, slTx, "start");
      if (pc) txt += '<text x="' + pc.x.toFixed(1) + '" y="' + (T + 12) + '" class="chalk-unit curslacklab" style="text-anchor:' + pc.anc + '">' + esc(slTx) + "</text>";
    }
    // Swing in ft between consecutive turns: dedicated band below pb, exact same 12 px tabular font, never overlapping.
    var all = exchanges(tide.events), rowSw = [pb + 18, pb + 36];
    for (var i = 1; i < tv.length; i++) {
      var a = tv[i - 1], b = tv[i], ta = Date.parse(a.time_utc), tb = Date.parse(b.time_utc), tm = (ta + tb) / 2;
      if (tm < t0 + 30 * 60000 || tm > t1 - 30 * 60000) continue;
      var ft = Math.abs(b.height_ft_mllw - a.height_ft_mllw), rise = b.height_ft_mllw > a.height_ft_mllw;
      var kind = swingKind({ ft: ft }, all, now), sw = (rise ? "↑ " : "↓ ") + ft.toFixed(1) + " ft";
      var swW = textW(sw), mx = Math.min(Math.max(x(tm), L + swW / 2 + 2), W - R - swW / 2 - 2);
      for (var q = 0; q < rowSw.length; q++) {
        var ps = put(mx, rowSw[q], sw + "  ", "middle");
        if (!ps) continue;
        txt += '<text x="' + ps.x.toFixed(1) + '" y="' + rowSw[q] + '" class="chalk-unit swlab' + (kind ? " " + kind : "") + '" style="text-anchor:' + ps.anc + '">' + esc(sw) + "</text>";
        break;
      }
    }
    grid += '<line x1="' + L + '" x2="' + (W - R) + '" y1="' + pb + '" y2="' + pb + '" class="axisline"/>';
    for (var h = Math.ceil(t0 / (6 * HOUR)) * 6 * HOUR; h <= t1; h += 6 * HOUR) {
      var hl = hourLabel(h), ph = put(x(h), rowTick, hl, "middle");
      if (ph) txt += '<text x="' + ph.x.toFixed(1) + '" y="' + rowTick + '" class="chalk-unit tick" style="text-anchor:' + ph.anc + '">' + hl + "</text>";
    }
    var head = '<p class="chart-h"><b>Tide · ft MLLW</b><span class="tk">' + esc(name) + "</span></p>";
    var legend = '<p class="tlegend' + (curSl.length ? " has-slack" : "") + '">' + (curSl.length ? '<i aria-hidden="true"></i>' : "") + "<span>" +
      (curSl.length ? "Current slack (" + esc(curName) + ") · " : "") + "Dots = NOAA high / low · ↑↓ swing (<b class=\"lg-s\">small</b> · <b class=\"lg-b\">big</b>).</span></p>";
    // Separate controls keep time selection accessible outside the SVG image.
    if (curSl.length) legend += '<div class="slack-picks" role="group" aria-label="View predicted slack times at ' + esc(curName) + '">' +
      curSl.map(function (ev) {
        var ms = Date.parse(ev.time_utc);
        var span = ev.win_start_utc && ev.win_end_utc ? " · " + pt(ev.win_start_utc) + " to " + pt(ev.win_end_utc) : "";
        return '<button type="button" data-view-slack="' + ms + '">Slack ' + esc(pt(ev.time_utc,true) + span) + '</button>';
      }).join("") + "</div>";
    // Soft cyan colored-pencil water wash + diagonal pencil-grain hatch beneath the tide height curve (§25.10)
    var area = line + "L" + xy[xy.length - 1][0].toFixed(1) + " " + pb + "L" + xy[0][0].toFixed(1) + " " + pb + "Z";
    var defs = '<defs><pattern id="st-pt-water" width="8" height="8" patternUnits="userSpaceOnUse" patternTransform="rotate(-35)">' +
      '<line x1="0" y1="0" x2="0" y2="8" class="pencil-hatch-cyan"/></pattern></defs>';
    return head + '<svg class="chart tchart st-chalk-plate" viewBox="0 0 ' + W + " " + H + '" role="img" aria-label="' + esc(name) + ' tide height in feet above MLLW for the next 24 hours, with each NOAA high and low marked' + (curSl.length ? " and current slack at " + esc(curName) : "") + '">' +
      defs + '<rect x="0.5" y="0.5" width="' + (W - 1) + '" height="' + (H - 1) + '" rx="8" class="bb-bg"/>' +
      '<path d="' + area + '" class="pencil-water"/><path d="' + area + '" fill="url(#st-pt-water)" opacity="0.55"/>' +
      bands + grid + leaders + '<path d="' + line + '" class="chalk-ink curve tide"/>' + dots +
      '<line x1="' + nx.toFixed(1) + '" x2="' + nx.toFixed(1) + '" y1="' + T + '" y2="' + pb + '" class="chalk-leader nowline"/>' +
      (nv != null ? '<circle cx="' + nx.toFixed(1) + '" cy="' + y(nv).toFixed(1) + '" r="4.5" class="nowdot"/>' : "") + txt + "</svg>" + legend + (approx ? APPROX : "");
  }
  // ---- station card chart: separate FLOOD / EBB current velocity curve (kt) ----
  // DESIGN.md §25.2 & §25.7: drawer shows tide height (1.75 px chalk curve); station card shows
  // current velocity (1.5 px cyan curve over a dashed 0.0 kt slack baseline). Never the same chart twice.
  function currentHeroChart(st, now, targetW) {
    var W = Math.round(Math.max(240, Math.min(720, targetW || chartWidthFor("card"))));
    var H = 296, L = 54, R = 12, T = 26, B = 34;
    var t0 = now - 2 * HOUR, t1 = now + 22 * HOUR, series = st.series_kt || [], approx = !covers(series, t0, t1);
    if (approx) series = currentFromEvents(st.events, t0, t1);
    var pts = window24(series, t0, t1).filter(function (p) { return p[0] > t0 && p[0] < t1; });
    var v0 = valueAt(series, t0), v1 = valueAt(series, t1);
    if (v0 != null) pts.unshift([t0, v0]);
    if (v1 != null) pts.push([t1, v1]);
    if (pts.length < 3) return "";
    var pb = H - B, plotT = T + 18, plotB = pb - 16, mid = (plotT + plotB) / 2, hh = (plotB - plotT) / 2 - 14;
    var maxAbs = Math.max(0.6, Math.max.apply(null, pts.map(function (p) { return Math.abs(p[1]); })));
    var step = maxAbs >= 3 ? 2 : maxAbs >= 1.5 ? 1 : 0.5;
    var maxKt = Math.max(step, Math.ceil(maxAbs / step) * step);
    var x = function (t) { return L + (t - t0) / (t1 - t0) * (W - L - R); };
    var y = function (v) { return mid - (v / maxKt) * hh; };
    var xy = pts.map(function (p) { return [x(p[0]), y(p[1])]; });
    var line = xy.map(function (p, i) { return (i ? "L" : "M") + p[0].toFixed(1) + " " + p[1].toFixed(1); }).join("");
    function onCurve(l, r, tp, bt) {
      for (var i = 1; i < xy.length; i++) {
        var a = xy[i - 1], b = xy[i];
        if (b[0] < l || a[0] > r) continue;
        for (var k = 0; k <= 4; k++) { var px = a[0] + (b[0] - a[0]) * k / 4, py = a[1] + (b[1] - a[1]) * k / 4; if (px >= l && px <= r && py >= tp - 2 && py <= bt + 2) return true; }
      }
      return false;
    }
    var put = placer(W - 6, L), txt = "", grid = "", leaders = "", dots = "", bands = "", rowTop = 18, rowTick = H - 10;
    var nx = x(now), nv = valueAt(series, now), nowWord = window.SalishTime && !window.SalishTime.live() ? "VIEWING" : "NOW";
    var p0 = put(nx, rowTop, nowWord, "middle");
    if (p0) txt += '<text x="' + p0.x.toFixed(1) + '" y="' + rowTop + '" class="chalk-cyan-tx nowlab" style="text-anchor:' + p0.anc + '">' + nowWord + "</text>";
    // Knot grid lines (symmetric around dashed 0.0 kt slack baseline)
    var vals = [maxKt, 0, -maxKt];
    if (maxKt / step >= 2) vals = [maxKt, maxKt / 2, 0, -maxKt / 2, -maxKt];
    vals.forEach(function (v) {
      var gy = y(v).toFixed(1);
      grid += '<line x1="' + L + '" x2="' + (W - R) + '" y1="' + gy + '" y2="' + gy + '" class="' + (v === 0 ? "chalk-leader zero" : "grid") + '"/>';
      var lbl = v === 0 ? "0.0 kt" : (v > 0 ? "+" : "") + (Math.round(v) === v ? v : v.toFixed(1)) + " kt";
      txt += '<text x="' + (L - 6) + '" y="' + (+gy + 4).toFixed(1) + '" class="chalk-unit yax">' + lbl + "</text>";
    });
    var fDir = compass(st.flood_dir_deg), eDir = compass(st.ebb_dir_deg);
    txt += '<text x="' + (W - R) + '" y="' + (plotT + 2).toFixed(1) + '" class="chalk-unit dirlab">FLOOD' + (fDir ? " · " + fDir : "") + "</text>";
    txt += '<text x="' + (W - R) + '" y="' + (plotB + 10).toFixed(1) + '" class="chalk-unit dirlab">EBB' + (eDir ? " · " + eDir : "") + "</text>";
    txt += '<text x="' + (W - R) + '" y="' + (mid - 4).toFixed(1) + '" class="chalk-cyan-tx datumlab">SLACK</text>';
    put.box(W - R - 102, W - R, plotT - 12, plotT + 6);
    put.box(W - R - 102, W - R, plotB - 4, plotB + 14);
    put.box(W - R - 62, W - R, mid - 20, mid + 6);
    // Station slack windows (NOAA Table 4 weak-current window around each slack, or merged long slack < 0.5 kt)
    var sws = slackWindows(st.events || [], series, t0, t1);
    var nextSw = sws.filter(function (w) { return w.b >= now; })[0] || null;
    sws.forEach(function (w) {
      var a = Math.max(x(w.a), L), b = Math.min(x(w.b), W - R);
      var isNext = nextSw && nextSw.a === w.a && nextSw.b === w.b;
      if (b > a) bands += '<rect x="' + a.toFixed(1) + '" y="' + T + '" width="' + (b - a).toFixed(1) + '" height="' + (pb - T) + '" rx="4" class="slackwin' + (isNext ? " next chalk-cyan" : "") + (w.long ? " long" : "") + '"/>';
    });
    // Event dots + dashed 4-3 chalk leaders: max flood/ebb peaks + slack crossings
    var evs = (st.events || []).filter(function (e) { var t = Date.parse(e.time_utc); return t >= t0 + 10 * 60000 && t <= t1 - 10 * 60000; });
    evs.filter(function (e) { return e.type === "flood" || e.type === "ebb"; }).forEach(function (e) {
      var isF = e.type === "flood", val = isF ? e.speed_kt : -e.speed_kt;
      var cx = x(Date.parse(e.time_utc)), cy = y(val);
      dots += '<circle cx="' + cx.toFixed(1) + '" cy="' + cy.toFixed(1) + '" r="3" class="peakdot"/>';
      var l1 = (isF ? "+" : "−") + e.speed_kt.toFixed(1) + " kt", l2 = short(e.time_utc), w = Math.max(textW(l1), textW(l2));
      var y1 = isF ? Math.max(T + 14, cy - 26) : Math.min(pb - 21, cy + 18), y2 = y1 + 15;
      var tries = [cx - w / 2, cx + 8, cx - 8 - w];
      for (var k = 0; k < tries.length; k++) {
        var l = Math.min(Math.max(tries[k], L), W - R - w), r = l + w, tp = y1 - 12, bt = y2 + 3;
        if (nx > l - 4 && nx < r + 4) continue;
        if (onCurve(l, r, tp, bt) || !put.box(l - 2, r + 2, tp - 2, bt + 2)) continue;
        var lx = l + w / 2, ly = isF ? y2 + 3 : y1 - 12;
        leaders += '<line x1="' + cx.toFixed(1) + '" y1="' + (cy + (isF ? -4 : 4)).toFixed(1) + '" x2="' + lx.toFixed(1) + '" y2="' + ly.toFixed(1) + '" class="chalk-leader"/>';
        txt += '<text x="' + lx.toFixed(1) + '" y="' + y1.toFixed(1) + '" class="chalk-label turnlab">' + esc(l1) + "</text>" +
          '<text x="' + lx.toFixed(1) + '" y="' + y2.toFixed(1) + '" class="chalk-unit turntime">' + esc(l2) + "</text>";
        break;
      }
    });
    evs.filter(function (e) { return e.type === "slack"; }).forEach(function (e) {
      var cx = x(Date.parse(e.time_utc)), cy = mid;
      dots += '<circle cx="' + cx.toFixed(1) + '" cy="' + cy.toFixed(1) + '" r="3.5" class="slackdot"/>';
      var sLbl = short(e.time_utc), w = textW(sLbl);
      var yTries = [mid - 14, mid + 20, mid - 30, mid + 34];
      for (var yi = 0; yi < yTries.length; yi++) {
        var yy = yTries[yi], l = Math.min(Math.max(cx - w / 2, L), W - R - w), r = l + w, tp = yy - 12, bt = yy + 2;
        if (nx > l - 4 && nx < r + 4) continue;
        if (onCurve(l, r, tp, bt) || !put.box(l - 2, r + 2, tp - 2, bt + 2)) continue;
        var lx = l + w / 2, ly = yy < mid ? yy + 3 : yy - 12;
        leaders += '<line x1="' + cx.toFixed(1) + '" y1="' + (cy + (yy < mid ? -4 : 4)).toFixed(1) + '" x2="' + lx.toFixed(1) + '" y2="' + ly.toFixed(1) + '" class="chalk-leader"/>';
        txt += '<text x="' + lx.toFixed(1) + '" y="' + yy.toFixed(1) + '" class="chalk-cyan-tx slacklab">' + esc(sLbl) + "</text>";
        break;
      }
    });
    grid += '<line x1="' + L + '" x2="' + (W - R) + '" y1="' + pb + '" y2="' + pb + '" class="axisline"/>';
    for (var h = Math.ceil(t0 / (6 * HOUR)) * 6 * HOUR; h <= t1; h += 6 * HOUR) {
      var hl = hourLabel(h), ph = put(x(h), rowTick, hl, "middle");
      if (ph) txt += '<text x="' + ph.x.toFixed(1) + '" y="' + rowTick + '" class="chalk-unit tick" style="text-anchor:' + ph.anc + '">' + hl + "</text>";
    }
    var head = '<p class="chart-h"><b>Current · kt</b><span class="tk">' + esc(st.spot || st.station_name) + " · Flood / Ebb</span></p>";
    var legend = '<p class="tlegend"><i aria-hidden="true"></i><span>Slack window = current under 0.5 kt (NOAA Table 4) · above 0 = flood, below 0 = ebb.</span></p>';
    // Soft cyan colored-pencil flood/ebb velocity fill between curve and 0.0 kt baseline (§25.10)
    var area = line + "L" + xy[xy.length - 1][0].toFixed(1) + " " + mid.toFixed(1) + "L" + xy[0][0].toFixed(1) + " " + mid.toFixed(1) + "Z";
    var defs = '<defs><pattern id="st-pc-water" width="8" height="8" patternUnits="userSpaceOnUse" patternTransform="rotate(35)">' +
      '<line x1="0" y1="0" x2="0" y2="8" class="pencil-hatch-cyan"/></pattern></defs>';
    return head + '<svg class="chart cchart st-chalk-plate" viewBox="0 0 ' + W + " " + H + '" role="img" aria-label="' + esc(st.spot || st.station_name) + ' flood and ebb current velocity in knots for the next 24 hours, over a 0.0 kt slack baseline">' +
      defs + '<rect x="0.5" y="0.5" width="' + (W - 1) + '" height="' + (H - 1) + '" rx="8" class="bb-bg"/>' +
      '<path d="' + area + '" class="pencil-water"/><path d="' + area + '" fill="url(#st-pc-water)" opacity="0.55"/>' +
      bands + grid + leaders + '<path d="' + line + '" class="chalk-cyan-line curve current"/>' + dots +
      '<line x1="' + nx.toFixed(1) + '" x2="' + nx.toFixed(1) + '" y1="' + T + '" y2="' + pb + '" class="chalk-leader nowline"/>' +
      (nv != null ? '<circle cx="' + nx.toFixed(1) + '" cy="' + y(nv).toFixed(1) + '" r="4.5" class="nowdot"/>' : "") + txt + "</svg>" + legend + (approx ? APPROX : "");
  }
  // Current, secondary: one line from the NOAA current station (no plot).
  function currentLine(st, now) {
    var ev = st.events.filter(function (e) { var t = Date.parse(e.time_utc); return t > now && t <= now + 24 * HOUR; }).slice(0, 4);
    if (!ev.length) return "";
    var first = true, parts = ev.map(function (e) {
      if (e.type === "slack") { var s = "slack <b>" + esc(pt(e.time_utc)) + "</b>" + (first ? " (current stops)" : ""); first = false; return s; }
      return "max " + e.type + " " + e.speed_kt.toFixed(1) + " kt at <b>" + esc(pt(e.time_utc)) + "</b>";
    });
    var lw = slackWindows(st.events, st.series_kt, now, now + 24 * HOUR).filter(function (w) { return w.long && w.b >= now; })[0];
    var longNote = lw ? "; long slack " + esc(pt(lw.a)) + " – " + esc(pt(lw.b)) + " (current under " + WEAK_KT + " kt)" : "";
    return '<p class="slackcmp curline">Current here: ' + parts.join(", ") + longNote + ". NOAA current station " + esc(st.station_name) + ".</p>";
  }
  function tideChart(t, now, st) { return tideHeroChart(t, now, t.name || "Seattle", chartWidthFor("sheet"), pairedCurrent(t, st)); }

  // ---- tide swing size (Seattle prediction): range of each high↔low exchange ----
  // Small = bottom third of the next 7 days' exchanges, or under 4 ft; big = over 10 ft.
  // Angler guidance, not a NOAA product; the source line says so.
  var SWING_SRC = "Concentrate on slack tides for halibut.";
  var SHEET_SOURCES = [
    { href: "https://tidesandcurrents.noaa.gov/", label: "NOAA CO-OPS tide and current predictions" },
    { href: "https://www.weather.gov/sew/", label: "NWS Seattle marine forecast and alerts" },
    { href: "https://wdfw.wa.gov/fishing/regulations", label: "WDFW fishing regulations" },
    { href: "https://www.spokesman.com/stories/2007/apr/19/theres-hope-for-getting-a-halibut/", label: "Halibut slack-tide notes" },
    { href: "https://www.northwestfishingreports.com/Articles/Details/545", label: "Slack-window notes (Fakkema 2014)" }
  ];
  function sourcesHTML(list) {
    var tagOf = window.SalishRecon && window.SalishRecon.sourceTag;
    return '<details class="srcbox"><summary>Sources (' + list.length + ")</summary><ul>" +
      list.map(function (s) {
        var tag = tagOf ? tagOf({ url: s.href, kind: s.kind }) : "";
        return '<li><a href="' + esc(s.href) + '" target="_blank" rel="noopener noreferrer">' + esc(s.label) + " ↗</a>" + (tag ? " <small>(" + esc(tag) + ")</small>" : "") + "</li>";
      }).join("") +
      "</ul></details>";
  }
  function safetyHTML(list) {
    return '<p class="fine">Planning only — not for navigation. <a href="https://wdfw.wa.gov/fishing/regulations" target="_blank" rel="noopener noreferrer">Check WDFW rules ↗</a> · <a href="#" class="src-open">Sources ▾</a></p>' +
      sourcesHTML(list || SHEET_SOURCES);
  }
  function exchanges(events) {
    var ev = events.filter(function (e) { return e.type === "high" || e.type === "low"; }), out = [];
    for (var i = 1; i < ev.length; i++) out.push({ a: ev[i - 1], b: ev[i], t: Date.parse(ev[i - 1].time_utc), tb: Date.parse(ev[i].time_utc), ft: Math.abs(ev[i].height_ft_mllw - ev[i - 1].height_ft_mllw) });
    return out;
  }
  function swingKind(ex, all, now) {
    var wk = all.filter(function (e) { return e.t >= now - 6 * HOUR && e.t <= now + 7 * 24 * HOUR; }).map(function (e) { return e.ft; }).sort(function (a, b) { return a - b; });
    var third = wk.length >= 3 ? wk[Math.floor((wk.length - 1) / 3)] : 0;
    if (ex.ft > 10) return "big";
    if (ex.ft < 4 || (wk.length >= 3 && ex.ft <= third)) return "small";
    return "";
  }
  function swingsHTML(tide, now) {
    if (!tide || tide.status !== "ok" || !tide.events) return "";
    var all = exchanges(tide.events), list = all.filter(function (e) { return e.tb >= now && e.t <= now + 24 * HOUR; }).slice(0, 4);
    if (!list.length) return "";
    var kinds = {};
    var rows = list.map(function (e) {
      var k = swingKind(e, all, now), ft = (e.b.height_ft_mllw > e.a.height_ft_mllw ? "↑ " : "↓ ") + e.ft.toFixed(1) + " ft"; if (k) kinds[k] = 1;
      var tag = k === "small" ? '<b class="sw-tag small">Small swing · ' + ft + "</b>" : k === "big" ? '<b class="sw-tag big">Big swing · ' + ft + "</b>" : '<b class="sw-tag">' + ft + "</b>";
      var ta = tideTag(tide.events, e.a), tb = tideTag(tide.events, e.b);
      return "<li><span>" + esc(pt(e.t)) + ' <abbr title="' + TIDE_WORD[ta] + '">' + ta + "</abbr> → " + esc(pt(e.tb)) + ' <abbr title="' + TIDE_WORD[tb] + '">' + tb + "</abbr></span>" + tag + "</li>";
    }).join("");
    var notes = (kinds.small ? "<p><b>Small swing</b> — softer current.</p>" : "") +
      (kinds.big ? "<p><b>Big swing</b> — strong current, short slack.</p>" : "");
    return '<details class="tkey swings-fold"><summary>Tide swings · ' + esc(tide.name || "Home") + ' ▾</summary><div class="swings"><ul>' + rows + "</ul>" + notes + '<p class="sw-src">' + SWING_SRC + "</p></div></details>";
  }

  // ---- zoomed USGS satellite picture for the spot card (about 12 x 6 km) ----
  function heroURL(lat, lon) {
    var X = lon * 20037508.34 / 180, Y = Math.log(Math.tan((90 + lat) * Math.PI / 360)) * 6378137;
    var hw = 6000, hh = 3000;
    return "https://basemap.nationalmap.gov/arcgis/rest/services/USGSImageryOnly/MapServer/export?bbox=" +
      [X - hw, Y - hh, X + hw, Y + hh].map(Math.round).join(",") + "&bboxSR=3857&imageSR=3857&size=800,400&format=jpg&f=image";
  }

  // ---- theme (dark / light, remembered in localStorage with try/catch; master design §1 as ruled in AO-028.8 §1: a saved theme wins, else Light. The OS preference is not followed) ----
  var THEME_KEY = "st_theme", LEGACY_THEME_KEY = "st-theme";
  var theme = (function () {
    try {
      var saved = localStorage.getItem(THEME_KEY) || localStorage.getItem(LEGACY_THEME_KEY);
      if (saved === "light" || saved === "dark") return saved;
    } catch (e) {}
    return "light";
  })();
  var SUN_SVG = '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="4.5" fill="none" stroke="currentColor" stroke-width="2"/><path d="M12 2.5v2.2M12 19.3v2.2M4.9 4.9l1.6 1.6M17.5 17.5l1.6 1.6M2.5 12h2.2M19.3 12h2.2M4.9 19.1l1.6-1.6M17.5 6.5l1.6-1.6" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>';
  var MOON_SVG = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M20 14.5A8 8 0 0 1 9.5 4a7.5 7.5 0 1 0 10.5 10.5Z" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/></svg>';
  function applyDocTheme(mode) {
    document.documentElement.dataset.theme = mode;
    var meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute("content", mode === "light" ? "#1C343A" : "#0B0E13");
  }
  applyDocTheme(theme);

  // ---- map ----
  // Minimal inline OpenFreeMap dark/light vector style: eliminates the extra remote
  // style JSON round-trip, unused ne2_shaded source, and boot-time sprite fetch.
  // Optional sources (Satellite, Nautical chart, Depth contours, Launches, Piers,
  // Beaches, Border, Stocked lakes) mount lazily; Roads stay ON by default on the
  // existing openmaptiles source (0 extra sources) and draw above Satellite per DESIGN.md §25.1.
  var OPENMAPTILES_URL = "https://tiles.openfreemap.org/planet";
  var OFM_SPRITE = "https://tiles.openfreemap.org/sprites/ofm_f384/ofm";
  var PLACE_TEXT = ["coalesce", ["get", "name_en"], ["get", "name"]];
  // A failed font range cancels the entire MapLibre tile, including non-text
  // place icons. An empty protobuf has no glyphs and still lets icons render.
  var glyphHost = "https://tiles.openfreemap.org/fonts/";
  var glyphTemplate = "{fontstack}/{range}.pbf";
  var glyphs = glyphHost + glyphTemplate;
  if (window.maplibregl && typeof maplibregl.addProtocol === "function") {
    var glyphPrefix = "st-glyph://fonts/";
    maplibregl.addProtocol("st-glyph", function (params, controller) {
      var suffix = params.url.slice(glyphPrefix.length);
      if (!params.url.startsWith(glyphPrefix) || !/^[A-Za-z0-9% ,_-]+\/\d+-\d+\.pbf$/.test(suffix)) {
        return Promise.resolve({ data: new ArrayBuffer(0) });
      }
      var signal = controller && controller.signal;
      return fetch(glyphHost + suffix, { signal: signal }).then(function (response) {
        if (!response.ok) throw new Error("Font unavailable");
        return response.arrayBuffer();
      }).then(function (bytes) {
        // A glyph protobuf begins with field 1, wire type 2. Reject HTML portal pages.
        return { data: new Uint8Array(bytes)[0] === 10 ? bytes : new ArrayBuffer(0) };
      }).catch(function (err) {
        if (signal && signal.aborted) throw err;
        return { data: new ArrayBuffer(0) };
      });
    });
    glyphs = glyphPrefix + glyphTemplate;
  }
  function buildBaseStyle(mode) {
    var L = mode === "light";
    return {
      version: 8,
      name: "SalishTides",
      sources: {
        openmaptiles: {
          type: "vector",
          url: OPENMAPTILES_URL,
          attribution: '<a href="https://openfreemap.org" target="_blank" rel="noopener noreferrer">OpenFreeMap</a> © <a href="https://www.openmaptiles.org/" target="_blank" rel="noopener noreferrer">OpenMapTiles</a> · © <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer">OpenStreetMap</a>'
        }
      },
      glyphs: glyphs,
      layers: [
        { id: "background", type: "background", paint: { "background-color": L ? "#CECBB8" : "#121A24" } },
        { id: "park", type: "fill", source: "openmaptiles", "source-layer": "park",
          paint: { "fill-color": L ? "#BCC4AE" : "#0F1617" } },
        // Keep water directly above background/park and strictly BELOW landuse_residential
        // (landMaskAnchor) so chart, contours and st-land-* render over water
        // and clip cleanly at the shoreline (#66).
        { id: "water", type: "fill", source: "openmaptiles", "source-layer": "water",
          paint: { "fill-color": L ? "#35636E" : "#070D14", "fill-antialias": false } },
        { id: "landuse_residential", type: "fill", source: "openmaptiles", "source-layer": "landuse",
          filter: ["==", ["get", "class"], "residential"],
          paint: { "fill-color": L ? "#BEBFA9" : "#10151C", "fill-opacity": L ? 0.55 : 0.45 } },
        // Above land tint and land masks: narrow waterways lack polygon cutouts.
        { id: "st-shoreline", type: "line", source: "openmaptiles", "source-layer": "water",
          paint: { "line-color": L ? "#223F44" : "#26384D", "line-width": 1.25 } },
        { id: "waterway-casing", type: "line", source: "openmaptiles", "source-layer": "waterway",
          layout: { "line-cap": "round", "line-join": "round" },
          paint: { "line-color": L ? "#ECE8DA" : "#070D14",
            "line-width": ["interpolate", ["linear"], ["zoom"], 10.5, 4, 14, 5.8] } },
        { id: "waterway", type: "line", source: "openmaptiles", "source-layer": "waterway",
          layout: { "line-cap": "round", "line-join": "round" },
          paint: { "line-color": L ? "#285964" : "#38BDF8",
            "line-width": ["interpolate", ["linear"], ["zoom"], 10.5, 2, 14, 3.8] } },
        { id: "railway", type: "line", source: "openmaptiles", "source-layer": "transportation", minzoom: 10,
          filter: ["all", ["match", ["geometry-type"], ["LineString", "MultiLineString"], true, false], ["==", ["get", "class"], "rail"]],
          paint: { "line-color": L ? "#8A907F" : "#232E3A", "line-width": 1, "line-opacity": 0.55 } },
        { id: "boundary_3", type: "line", source: "openmaptiles", "source-layer": "boundary", minzoom: 7,
          filter: ["==", ["get", "admin_level"], 4],
          paint: { "line-color": L ? "#6B7568" : "#2D3B48", "line-dasharray": [2, 2], "line-width": 1 } },
        { id: "boundary_2", type: "line", source: "openmaptiles", "source-layer": "boundary",
          filter: ["==", ["get", "admin_level"], 2],
          paint: { "line-color": L ? "#6B7568" : "#2D3B48", "line-width": 1.4 } },
        { id: "ferry", type: "line", source: "openmaptiles", "source-layer": "transportation", minzoom: 9,
          filter: ["all", ["match", ["geometry-type"], ["LineString", "MultiLineString"], true, false], ["==", ["get", "class"], "ferry"]],
          paint: { "line-color": L ? "#DCE6E4" : "#5B7B8C", "line-width": 1.1, "line-dasharray": [4, 4], "line-opacity": L ? 0.65 : 0.55 } },
        { id: "water_name", type: "symbol", source: "openmaptiles", "source-layer": "water_name", minzoom: 7,
          layout: { "text-field": PLACE_TEXT, "text-font": ["Noto Sans Italic"], "text-size": ["interpolate", ["linear"], ["zoom"], 7, 12, 10, 13, 13, 15], "text-letter-spacing": 0.08, "text-max-width": 8, "text-allow-overlap": false, "text-padding": 6 },
          paint: { "text-color": L ? "rgba(243,239,228,.94)" : "rgba(194,226,245,.92)", "text-halo-color": L ? "rgba(28,52,58,.92)" : "rgba(11,24,38,.92)", "text-halo-width": 1.8 } },
        { id: "label_village", type: "symbol", source: "openmaptiles", "source-layer": "place", minzoom: 11,
          filter: ["==", ["get", "class"], "village"],
          layout: { "text-field": PLACE_TEXT, "text-font": ["Noto Sans Regular"], "text-size": ["interpolate", ["linear"], ["zoom"], 11, 12, 13, 13], "text-padding": 6 },
          paint: { "text-color": L ? "#3B4B47" : "#8B9CAC", "text-halo-color": L ? "rgba(243,239,228,.92)" : "rgba(11,14,19,.92)", "text-halo-width": 1.6 } },
        { id: "label_town", type: "symbol", source: "openmaptiles", "source-layer": "place", minzoom: 8,
          filter: ["==", ["get", "class"], "town"],
          layout: { "text-field": PLACE_TEXT, "text-font": ["Noto Sans Regular"], "text-size": ["interpolate", ["linear"], ["zoom"], 8, 12, 12, 13], "text-padding": 6 },
          paint: { "text-color": L ? "#283A38" : "#AEBCCB", "text-halo-color": L ? "rgba(243,239,228,.92)" : "rgba(11,14,19,.92)", "text-halo-width": 1.6 } },
        { id: "label_city", type: "symbol", source: "openmaptiles", "source-layer": "place", minzoom: 5,
          filter: ["==", ["get", "class"], "city"],
          layout: { "text-field": PLACE_TEXT, "text-font": ["Noto Sans Bold"], "text-size": ["interpolate", ["linear"], ["zoom"], 6, 12, 12, 15], "text-padding": 6 },
          paint: { "text-color": L ? "#1A2B2A" : "#D5E0EB", "text-halo-color": L ? "rgba(243,239,228,.92)" : "rgba(11,14,19,.94)", "text-halo-width": 1.8 } },
        { id: "label_state", type: "symbol", source: "openmaptiles", "source-layer": "place", minzoom: 5, maxzoom: 9,
          filter: ["==", ["get", "class"], "state"],
          layout: { "text-field": PLACE_TEXT, "text-font": ["Noto Sans Regular"], "text-size": 12, "text-letter-spacing": 0.12, "text-transform": "uppercase" },
          paint: { "text-color": L ? "#475A56" : "#738394", "text-halo-color": L ? "rgba(243,239,228,.92)" : "rgba(11,14,19,.92)", "text-halo-width": 1.5 } }
      ]
    };
  }
  // The view belongs to this visit, never to a shared link or a later visit to the same water.
  function returnCamera() {
    try {
      var c = history.state && history.state.stMapCamera;
      if (c && c.path === location.pathname + location.search &&
          [c.lon, c.lat, c.zoom, c.bearing, c.pitch].every(Number.isFinite) &&
          Math.abs(c.lon) <= 180 && Math.abs(c.lat) <= 85.051129 && c.zoom >= 6 && c.zoom <= 17 &&
          Math.abs(c.bearing) <= 180 && c.pitch >= 0 && c.pitch <= 60) return c;
    } catch (e) { /* history may be unavailable */ }
    return null;
  }
  // Public Book -> Map camera links (#map=z/lat/lon). Read-only; never written back into the URL.
  function parseMapHash(hash) {
    var m = /^#map=(\d+(?:\.\d+)?)\/([+-]?\d+(?:\.\d+)?)\/([+-]?\d+(?:\.\d+)?)$/.exec(String(hash || ""));
    if (!m) return null;
    var z = Number(m[1]), lat = Number(m[2]), lon = Number(m[3]);
    if (!Number.isFinite(z) || !Number.isFinite(lat) || !Number.isFinite(lon)) return null;
    if (z < 6 || z > 17 || lat < 45.5 || lat > 49.1 || lon < -125.5 || lon > -116.8) return null;
    return { center: [lon, lat], zoom: z };
  }
  // The fragment contains just a local waypoint ID. A history return or an
  // explicit destination takes precedence over the optional Home Water.
  function savedWaterView() {
    try {
      var link = /^#wp=(.+)$/.exec(location.hash || ""), id, point;
      if (link) {
        id = decodeURIComponent(link[1]);
        var points = JSON.parse(localStorage.getItem("st-waypoints") || "[]");
        if (Array.isArray(points)) point = points.find(function (p) { return p && p.id === id; });
      } else if (!/^#map=/.test(location.hash || "") && !new URLSearchParams(location.search).has("area")) {
        point = JSON.parse(localStorage.getItem("st_home_water"));
      }
      if (point && Number.isFinite(point.lon) && Number.isFinite(point.lat) &&
          Math.abs(point.lon) <= 180 && Math.abs(point.lat) <= 85.051129)
        return { center: [point.lon, point.lat], zoom: link ? 12 : 9.2, pin: id };
    } catch (e) { /* Storage may be disabled, or a private link may be stale. */ }
    return null;
  }
  var camera = returnCamera(), hashView = camera ? null : parseMapHash(location.hash);
  var intent = window.SalishIntent, opening = intent && intent.read();
  var savedView = (camera || hashView || (opening && opening.request)) ? null : savedWaterView();
  if (savedView && savedView.pin) window.SalishOpeningWaypoint = savedView.pin;
  var startView = camera ? { center: [camera.lon, camera.lat], zoom: camera.zoom } :
    hashView || savedView || { center: [-122.48, 47.78], zoom: 9.2 };
  var map = new maplibregl.Map({
    container: "map",
    style: buildBaseStyle(theme),
    center: startView.center,
    zoom: startView.zoom,
    bearing: camera ? camera.bearing : 0,
    pitch: camera ? camera.pitch : 0,
    minZoom: 6,
    maxZoom: 17,
    fadeDuration: 0,
    attributionControl: { compact: true, customAttribution: "Depth: NOAA OCS BlueTopo · Nautical chart (opt-in): NOAA ENC · Imagery: USGS · Data: NOAA CO-OPS, NDBC" }
  });
  var activeCardRef = null;
  function keepCamera() {
    try {
      if (history.state && history.state.stBookMap) return; // Already leaving for the Book.
      var p = map.getCenter().wrap();
      var view = { path: location.pathname + location.search, lon: p.lng, lat: p.lat,
        zoom: map.getZoom(), bearing: map.getBearing(), pitch: map.getPitch() };
      // A mode change can create a fresh history entry while a card stays open.
      var state = Object.assign({}, history.state, { stMapCamera: view });
      if (activeCardRef) state.stMapCard = activeCardRef;
      else delete state.stMapCard;
      history.replaceState(state, "");
    } catch (e) { /* navigation must work even if the browser denies history writes */ }
  }
  // Save before following a link, while the map document is still fully active.
  document.addEventListener("click", function (e) {
    if (e.target.closest && e.target.closest("a[href]")) keepCamera();
  }, true);
  window.addEventListener("pagehide", keepCamera);
  window.addEventListener("hashchange", function () {
    if (returnCamera()) return;
    var hv = parseMapHash(location.hash);
    if (hv) map.jumpTo({ center: hv.center, zoom: hv.zoom });
  });
  var themeBtn = null;
  function syncThemeBtn() {
    if (!themeBtn) return;
    var light = theme === "light";
    themeBtn.innerHTML = light ? MOON_SVG : SUN_SVG;
    themeBtn.setAttribute("aria-label", light ? "Switch to dark map" : "Switch to light map");
    themeBtn.setAttribute("title", light ? "Switch to dark map" : "Switch to light map");
    themeBtn.setAttribute("aria-pressed", String(light));
  }
  function ThemeControl() {}
  ThemeControl.prototype.onAdd = function () {
    var box = document.createElement("div");
    box.className = "maplibregl-ctrl maplibregl-ctrl-group";
    var b = document.createElement("button");
    b.type = "button";
    b.id = "themeBtn";
    b.className = "st-theme-btn";
    b.addEventListener("click", function () { setTheme(theme === "light" ? "dark" : "light"); });
    box.appendChild(b);
    themeBtn = b;
    syncThemeBtn();
    this._el = box;
    return box;
  };
  ThemeControl.prototype.onRemove = function () {
    if (this._el && this._el.parentNode) this._el.parentNode.removeChild(this._el);
    themeBtn = null;
  };
  map.addControl(new maplibregl.NavigationControl({ showCompass: true }), "bottom-right");
  map.addControl(new maplibregl.GeolocateControl({ positionOptions: { enableHighAccuracy: true }, trackUserLocation: true }), "bottom-right");
  // Keep a working fallback if the shared navigation did not mount.
  document.addEventListener("DOMContentLoaded", function () {
    if (!document.querySelector(".stnav-theme")) map.addControl(new ThemeControl(), "bottom-right");
  });
  map.addControl(new maplibregl.ScaleControl({ unit: "nautical" }), "bottom-left");
  // Fold compact attribution and hide north-up compass synchronously on
  // construction so bottom-right controls paint in their resting geometry.
  (function () {
    var cont = map.getContainer();
    cont.setAttribute("role", "main");
    cont.classList.add("st-north");
    var cvs = map.getCanvas && map.getCanvas();
    if (cvs) cvs.setAttribute("aria-label", "Interactive Puget Sound fishing map");
    var el = cont.querySelector(".maplibregl-ctrl-attrib.maplibregl-compact");
    if (el) { el.classList.remove("maplibregl-compact-show"); el.removeAttribute("open"); }
  })();

  // Road network & theme styling (DESIGN.md §25.1):
  //  - Water side stays clean (zero water labels in any mode).
  //  - Roads stay ON by default (remembered in localStorage) and draw ABOVE satellite:
  //    1 px at zoom <= 9, 1.5 px at zoom 10-12, 45% opacity on dark, 55% on light regional roads, full opacity
  //    (warm white #F8FAFC with dark #020617 casing) on satellite.
  var ROADS_KEY = "st-roads-v1";
  var roadsOn = (function () {
    try { return localStorage.getItem(ROADS_KEY) !== "0"; } catch (e) { return true; }
  })();
  var satOn = false;
  // Mount from the locally parsed style. Waiting for MapLibre "load" here
  // deadlocks public pins, cards and NOAA when the remote TileJSON stalls.
  var mapBooted = false;
  var LINE_GEOM = ["match", ["geometry-type"], ["LineString", "MultiLineString"], true, false];
  var ROAD_LAYER_IDS = [
    "st-road-service", "st-road-minor", "st-road-arterial-casing", "st-road-arterial",
    "st-road-highway-casing", "st-road-highway", "st-road-motorway-casing", "st-road-motorway",
    "st-road-name-access", "st-road-name-major", "st-shield-other", "st-shield-us", "st-shield-interstate"
  ];
  var roadsAdded = false, spriteLoaded = false;
  window.SalishRoadsOn = roadsOn;
  function ensureRoadLayers() {
    if (!mapBooted || roadsAdded || !map.getSource("openmaptiles")) return;
    roadsAdded = true;
    if (!spriteLoaded && typeof map.setSprite === "function") {
      spriteLoaded = true;
      try { map.setSprite(OFM_SPRITE); } catch (e) { /* skip */ }
    }
    // Insert road lines & shields just below water/place labels — strictly ABOVE sat and boundary_*.
    var roadBefore = map.getLayer("water_name") ? "water_name" : (map.getLayer("label_village") ? "label_village" : (map.getLayer("label_town") ? "label_town" : undefined));
    var labelBefore = roadBefore;
    var add = function (spec, before) { if (!map.getLayer(spec.id)) map.addLayer(spec, before); };
    // DESIGN.md §25.1: roads stay ON by default, draw above satellite, 1 px <= z9, 1.5 px z10-12, 45% dark / 55% light / 100% satellite.
    add({ id: "st-road-service", type: "line", source: "openmaptiles", "source-layer": "transportation", minzoom: 13,
      filter: ["all", LINE_GEOM, ["match", ["get", "class"], ["service", "track"], true, false]],
      layout: { "line-cap": "round", "line-join": "round" },
      paint: { "line-width": ["interpolate", ["linear"], ["zoom"], 13, 0.7, 16, 1.8] } }, roadBefore);
    // 2. Access roads to launches/piers (visible from z12+)
    add({ id: "st-road-minor", type: "line", source: "openmaptiles", "source-layer": "transportation", minzoom: 12,
      filter: ["all", LINE_GEOM, ["==", ["get", "class"], "minor"]],
      layout: { "line-cap": "round", "line-join": "round" },
      paint: { "line-width": ["interpolate", ["linear"], ["zoom"], 12, 1.0, 14, 1.5, 17, 3.0] } }, roadBefore);
    // 3. Major arterials (secondary, tertiary — casing no wider than §25.1 rule)
    add({ id: "st-road-arterial-casing", type: "line", source: "openmaptiles", "source-layer": "transportation", minzoom: 10.5,
      filter: ["all", LINE_GEOM, ["match", ["get", "class"], ["secondary", "tertiary"], true, false]],
      layout: { "line-cap": "round", "line-join": "round" },
      paint: { "line-width": ["interpolate", ["linear"], ["zoom"], 10.5, 1.5, 12, 1.5, 15, 2.8] } }, roadBefore);
    add({ id: "st-road-arterial", type: "line", source: "openmaptiles", "source-layer": "transportation", minzoom: 10,
      filter: ["all", LINE_GEOM, ["match", ["get", "class"], ["secondary", "tertiary"], true, false]],
      layout: { "line-cap": "round", "line-join": "round" },
      paint: { "line-width": ["interpolate", ["linear"], ["zoom"], 10, 1.2, 12, 1.5, 15, 2.6] } }, roadBefore);
    // 4. US & state highways (trunk, primary: 1 px <=z9, 1.5 px z10-12; casing no wider than rule)
    add({ id: "st-road-highway-casing", type: "line", source: "openmaptiles", "source-layer": "transportation", minzoom: 7.5,
      filter: ["all", LINE_GEOM, ["match", ["get", "class"], ["trunk", "primary"], true, false]],
      layout: { "line-cap": "round", "line-join": "round" },
      paint: { "line-width": ["interpolate", ["linear"], ["zoom"], 7.5, 1.0, 9, 1.0, 10, 1.5, 12, 1.5, 15, 3.0] } }, roadBefore);
    add({ id: "st-road-highway", type: "line", source: "openmaptiles", "source-layer": "transportation", minzoom: 6.5,
      filter: ["all", LINE_GEOM, ["match", ["get", "class"], ["trunk", "primary"], true, false]],
      layout: { "line-cap": "round", "line-join": "round" },
      paint: { "line-width": ["interpolate", ["linear"], ["zoom"], 6.5, 1.0, 9, 1.0, 10, 1.5, 12, 1.5, 15, 3.0] } }, roadBefore);
    // 5. Interstates (motorway: I-5, I-405, I-90 — 1 px <=z9, 1.5 px z10-12; casing no wider than rule)
    add({ id: "st-road-motorway-casing", type: "line", source: "openmaptiles", "source-layer": "transportation", minzoom: 6,
      filter: ["all", LINE_GEOM, ["==", ["get", "class"], "motorway"]],
      layout: { "line-cap": "round", "line-join": "round" },
      paint: { "line-width": ["interpolate", ["linear"], ["zoom"], 6, 1.0, 9, 1.0, 10, 1.5, 12, 1.5, 15, 3.2] } }, roadBefore);
    add({ id: "st-road-motorway", type: "line", source: "openmaptiles", "source-layer": "transportation", minzoom: 6,
      filter: ["all", LINE_GEOM, ["==", ["get", "class"], "motorway"]],
      layout: { "line-cap": "round", "line-join": "round" },
      paint: { "line-width": ["interpolate", ["linear"], ["zoom"], 6, 1.0, 9, 1.0, 10, 1.5, 12, 1.5, 15, 3.2] } }, roadBefore);
    // 6. Road names (major arterials/highways z12+, access roads to launches z13.5+)
    var roadText = ["coalesce", ["get", "name_en"], ["get", "name"]];
    add({ id: "st-road-name-access", type: "symbol", source: "openmaptiles", "source-layer": "transportation_name", minzoom: 13.5,
      filter: ["all", LINE_GEOM, ["==", ["get", "class"], "minor"], ["has", "name"]],
      layout: { "symbol-placement": "line", "symbol-spacing": 320, "text-field": roadText, "text-font": ["Noto Sans Regular"],
        "text-size": ["interpolate", ["linear"], ["zoom"], 13.5, 12, 16, 12.5], "text-max-angle": 30, "text-rotation-alignment": "map" },
      paint: { "text-halo-width": 1.4, "text-halo-blur": 0.4 } }, labelBefore);
    add({ id: "st-road-name-major", type: "symbol", source: "openmaptiles", "source-layer": "transportation_name", minzoom: 12,
      filter: ["all", LINE_GEOM, ["match", ["get", "class"], ["trunk", "primary", "secondary", "tertiary"], true, false], ["has", "name"]],
      layout: { "symbol-placement": "line", "symbol-spacing": 300, "text-field": roadText, "text-font": ["Noto Sans Bold"],
        "text-size": ["interpolate", ["linear"], ["zoom"], 12, 12, 14, 13], "text-max-angle": 30, "text-rotation-alignment": "map" },
      paint: { "text-halo-width": 1.6, "text-halo-blur": 0.4 } }, labelBefore);
    // 7. Highway shields (US Interstate, US Highway, WA State Route, BC Highway)
    var clamp3 = ["min", ["max", ["coalesce", ["get", "ref_length"], 1], 1], 3];
    var clamp6 = ["min", ["max", ["coalesce", ["get", "ref_length"], 1], 1], 6];
    add({ id: "st-shield-other", type: "symbol", source: "openmaptiles", "source-layer": "transportation_name", minzoom: 9,
      filter: ["all", LINE_GEOM, ["has", "ref"], ["<=", ["get", "ref_length"], 6],
        ["match", ["get", "class"], ["motorway", "trunk", "primary"], true, false],
        ["match", ["get", "network"], ["us-interstate", "us-highway", "us-state"], false, true]],
      layout: { "icon-image": ["concat", "road_", clamp6], "icon-rotation-alignment": "viewport", "icon-size": 1.05,
        "symbol-placement": "line", "symbol-spacing": 360, "text-field": ["to-string", ["get", "ref"]],
        "text-font": ["Noto Sans Bold"], "text-rotation-alignment": "viewport", "text-size": 12 },
      paint: { "text-color": "#16202A" } }, labelBefore);
    add({ id: "st-shield-us", type: "symbol", source: "openmaptiles", "source-layer": "transportation_name", minzoom: 8,
      filter: ["all", LINE_GEOM, ["has", "ref"], ["<=", ["get", "ref_length"], 6],
        ["match", ["get", "network"], ["us-highway", "us-state"], true, false]],
      layout: { "icon-image": ["case", ["==", ["get", "network"], "us-highway"], ["concat", "us-highway_", clamp3], ["concat", "us-state_", clamp6]],
        "icon-rotation-alignment": "viewport", "icon-size": ["interpolate", ["linear"], ["zoom"], 8, 0.95, 12, 1.15],
        "symbol-placement": "line", "symbol-spacing": 340, "text-field": ["to-string", ["get", "ref"]],
        "text-font": ["Noto Sans Bold"], "text-rotation-alignment": "viewport", "text-size": 12 },
      paint: { "text-color": "#16202A" } }, labelBefore);
    add({ id: "st-shield-interstate", type: "symbol", source: "openmaptiles", "source-layer": "transportation_name", minzoom: 7,
      filter: ["all", LINE_GEOM, ["has", "ref"], ["<=", ["get", "ref_length"], 6], ["==", ["get", "network"], "us-interstate"]],
      layout: { "icon-image": ["concat", "us-interstate_", clamp3], "icon-rotation-alignment": "viewport",
        "icon-size": ["interpolate", ["linear"], ["zoom"], 7, 1.0, 12, 1.2],
        "symbol-placement": "line", "symbol-spacing": 340, "text-field": ["to-string", ["get", "ref"]],
        "text-font": ["Noto Sans Bold"], "text-rotation-alignment": "viewport",
        "text-size": 12, "text-offset": [0, 0.12] },
      paint: { "text-color": "#16202A" } }, labelBefore);
  }
  function setRoadsVisible(on, persist) {
    roadsOn = !!on;
    window.SalishRoadsOn = roadsOn;
    if (persist) {
      try { localStorage.setItem(ROADS_KEY, roadsOn ? "1" : "0"); } catch (e) { /* private mode */ }
    }
    if (roadsOn) {
      ensureRoadLayers();
      applyMapTheme(theme);
    }
    ROAD_LAYER_IDS.forEach(function (id) {
      if (map.getLayer(id)) map.setLayoutProperty(id, "visibility", roadsOn ? "visible" : "none");
    });
  }

  function applyMapTheme(mode) {
    if (!map.getStyle()) return;
    var L = mode === "light";
    var set = function (id, k, v) { if (map.getLayer(id)) { try { map.setPaintProperty(id, k, v); } catch (e) { /* skip */ } } };
    // Land, parks, water, boundaries (Blueprint §3B: hand-tinted parchment/pine light chart)
    set("background", "background-color", L ? "#CECBB8" : "#121A24");
    set("park", "fill-color", L ? "#BCC4AE" : "#0F1617");
    set("landuse_residential", "fill-color", L ? "#BEBFA9" : "#10151C");
    set("landuse_residential", "fill-opacity", L ? 0.55 : 0.45);
    set("water", "fill-color", L ? "#35636E" : "#070D14");
    set("st-shoreline", "line-color", L ? "#223F44" : "#26384D");
    set("waterway-casing", "line-color", L ? "#ECE8DA" : "#070D14");
    set("waterway", "line-color", L ? "#285964" : "#38BDF8");
    set("railway", "line-color", L ? "#8A907F" : "#232E3A");
    set("ferry", "line-color", satOn ? "#BAE6FD" : (L ? "#DCE6E4" : "#5B7B8C"));
    set("ferry", "line-opacity", satOn ? 0.8 : (L ? 0.65 : 0.55));
    ["boundary_3", "boundary_2"].forEach(function (id) { set(id, "line-color", L ? "#6B7568" : "#2D3B48"); });
    // Driving road network: warm white #F8FAFC + dark #020617 casing at 100% opacity on Satellite;
    // 45% opacity on dark, 55% on light regional roads (DESIGN.md §25.1); clear contrast on light base.
    if (roadsAdded) {
      if (satOn) {
        set("st-road-service", "line-color", "#E2E8F0");
        set("st-road-service", "line-opacity", 0.7);
        set("st-road-minor", "line-color", "#E2E8F0");
        set("st-road-minor", "line-opacity", 0.85);
        set("st-road-arterial-casing", "line-color", "#020617");
        set("st-road-arterial-casing", "line-opacity", 0.85);
        set("st-road-arterial", "line-color", "#F8FAFC");
        set("st-road-arterial", "line-opacity", 1);
        set("st-road-highway-casing", "line-color", "#020617");
        set("st-road-highway-casing", "line-opacity", 0.85);
        set("st-road-highway", "line-color", "#F8FAFC");
        set("st-road-highway", "line-opacity", 1);
        set("st-road-motorway-casing", "line-color", "#020617");
        set("st-road-motorway-casing", "line-opacity", 0.85);
        set("st-road-motorway", "line-color", "#F8FAFC");
        set("st-road-motorway", "line-opacity", 1);
        set("st-road-name-access", "text-color", "#F8FAFC");
        set("st-road-name-access", "text-halo-color", "rgba(2,6,23,.95)");
        set("st-road-name-major", "text-color", "#F8FAFC");
        set("st-road-name-major", "text-halo-color", "rgba(2,6,23,.95)");
        ["st-shield-interstate", "st-shield-us", "st-shield-other"].forEach(function (id) {
          set(id, "icon-opacity", 1);
          set(id, "text-opacity", 1);
          set(id, "text-color", "#16202A");
        });
        set("st-road-name-access", "text-opacity", 1);
        set("st-road-name-major", "text-opacity", 1);
      } else {
        var darkOp = 0.45;
        var lightOp = 0.55;
        set("st-road-service", "line-color", L ? "#8E978C" : "#283644");
        set("st-road-service", "line-opacity", L ? 0.48 : 0.34);
        set("st-road-minor", "line-color", L ? "#7D887E" : "#3B4D5E");
        set("st-road-minor", "line-opacity", L ? 0.54 : 0.4);
        set("st-road-arterial-casing", "line-color", L ? "#D6D6C4" : "#020617");
        set("st-road-arterial-casing", "line-opacity", L ? 0.55 : 0.4);
        set("st-road-arterial", "line-color", L ? "#989C8A" : "#44596D");
        set("st-road-arterial", "line-opacity", L ? lightOp : darkOp);
        set("st-road-highway-casing", "line-color", L ? "#D6D6C4" : "#020617");
        set("st-road-highway-casing", "line-opacity", L ? lightOp : 0.4);
        set("st-road-highway", "line-color", L ? "#989C8A" : "#52697F");
        set("st-road-highway", "line-opacity", L ? lightOp : darkOp);
        set("st-road-motorway-casing", "line-color", L ? "#D6D6C4" : "#020617");
        set("st-road-motorway-casing", "line-opacity", L ? lightOp : 0.4);
        set("st-road-motorway", "line-color", L ? "#989C8A" : "#647B91");
        set("st-road-motorway", "line-opacity", L ? lightOp : darkOp);
        set("st-road-name-access", "text-color", L ? "#3B4B47" : "#8FA0B0");
        set("st-road-name-access", "text-halo-color", L ? "rgba(243,239,228,.9)" : "rgba(11,14,19,.92)");
        set("st-road-name-access", "text-opacity", L ? 0.85 : 0.5);
        set("st-road-name-major", "text-color", L ? "#283A38" : "#9FB0C0");
        set("st-road-name-major", "text-halo-color", L ? "rgba(243,239,228,.92)" : "rgba(11,14,19,.92)");
        set("st-road-name-major", "text-opacity", L ? 0.88 : 0.55);
        ["st-shield-interstate", "st-shield-us", "st-shield-other"].forEach(function (id) {
          set(id, "icon-opacity", L ? 0.72 : 0.46);
          set(id, "text-opacity", L ? 0.85 : 0.58);
          set(id, "text-color", "#1A2B2A");
        });
      }
    }
    // Water & place labels
    set("water_name", "text-color", satOn ? "#E0F2FE" : (L ? "rgba(243,239,228,.94)" : "rgba(194,226,245,.92)"));
    set("water_name", "text-halo-color", satOn ? "rgba(2,6,23,.95)" : (L ? "rgba(28,52,58,.92)" : "rgba(11,24,38,.92)"));
    set("water_name", "text-halo-width", satOn ? 2.0 : 1.8);
    var placeInk = {
      label_city: L ? "#1A2B2A" : "#D5E0EB",
      label_town: L ? "#283A38" : "#AEBCCB",
      label_village: L ? "#3B4B47" : "#8B9CAC",
      label_state: L ? "#475A56" : "#738394"
    };
    ["label_village", "label_town", "label_city", "label_state"].forEach(function (id) {
      set(id, "text-color", satOn ? "#F8FAFC" : placeInk[id]);
      set(id, "text-halo-color", satOn ? "rgba(2,6,23,.95)" : (L ? "rgba(243,239,228,.92)" : "rgba(11,14,19,.92)"));
      set(id, "text-halo-width", id === "label_city" ? 1.8 : 1.6);
    });
    // NOAA nautical chart raster (dark inverted vs natural day chart)
    if (map.getLayer("chart")) {
      var cp = L ? CHART_PAINT_LIGHT : CHART_PAINT;
      Object.keys(cp).forEach(function (k) { set("chart", k, cp[k]); });
    }
  }

  // ---- exact beach-line land mask (issue #63) ----
  // Inverts OpenMapTiles' own `water` vector polygons per tile onto a 512x512 canvas
  // (using Canvas 2D nonzero destination-out, which handles touching/overlapping water
  // features and islands inside water cleanly without triangulation artifacts) so
  // chart + depth-band layers can never bleed onto land at any zoom (even where NOAA's
  // coarse US3 overview cell overlaps Whidbey at z<=9 or ENC/OSM shorelines differ).
  // Fetches the exact same cached OpenFreeMap .pbf tiles; zero extra repo files.
  var landTileTpl = null, landThemeLoaded = {};
  var LAND_BG = { dark: "#121A24", light: "#CECBB8" };
  var PARK_BG = { dark: "#0F1617", light: "#BCC4AE" };
  function mvtVarint(b, s) {
    var r = 0, sh = 0, c;
    do { c = b[s.p++]; r |= (c & 127) << sh; sh += 7; } while (c & 128);
    return r >>> 0;
  }
  function mvtSkip(b, s, wt) {
    if (wt === 0) mvtVarint(b, s);
    else if (wt === 1) s.p += 8;
    else if (wt === 2) { var sl = mvtVarint(b, s); s.p += sl; }
    else if (wt === 5) s.p += 4;
  }
  function mvtMaskLayers(buf) {
    var b = new Uint8Array(buf), s = { p: 0 }, n = b.length;
    var out = { bytes: b, waterExt: 4096, water: [], parkExt: 4096, park: [] };
    while (s.p < n) {
      var tag = mvtVarint(b, s), fn = tag >>> 3, wt = tag & 7;
      if (fn === 3 && wt === 2) {
        var len = mvtVarint(b, s), end = s.p + len, ls = { p: s.p };
        s.p = end;
        var name = "", ext = 4096, fraws = [];
        while (ls.p < end) {
          var lt = mvtVarint(b, ls), lfn = lt >>> 3, lwt = lt & 7;
          if (lfn === 1 && lwt === 2) {
            var nl = mvtVarint(b, ls);
            name = "";
            for (var i = 0; i < nl; i++) name += String.fromCharCode(b[ls.p + i]);
            ls.p += nl;
          } else if (lfn === 5 && lwt === 0) {
            ext = mvtVarint(b, ls);
          } else if (lfn === 2 && lwt === 2) {
            var fl = mvtVarint(b, ls);
            if (name === "" || name === "water" || name === "park") fraws.push([ls.p, ls.p + fl]);
            ls.p += fl;
          } else mvtSkip(b, ls, lwt);
        }
        if (name !== "water" && name !== "park") continue;
        var target = name === "water" ? out.water : out.park;
        if (name === "water") out.waterExt = ext || 4096; else out.parkExt = ext || 4096;
        for (var fi = 0; fi < fraws.length; fi++) {
          var fs = { p: fraws[fi][0] }, fend = fraws[fi][1], ftype = 0, gs = 0, ge = 0;
          while (fs.p < fend) {
            var ft = mvtVarint(b, fs), ffn = ft >>> 3, fwt = ft & 7;
            if (ffn === 3 && fwt === 0) ftype = mvtVarint(b, fs);
            else if (ffn === 4 && fwt === 2) { var gl = mvtVarint(b, fs); gs = fs.p; ge = fs.p + gl; fs.p = ge; }
            else mvtSkip(b, fs, fwt);
          }
          if (ftype === 3 && ge > gs) target.push([gs, ge]);
        }
      } else mvtSkip(b, s, wt);
    }
    return out;
  }
  function drawMvtPolys(ctx, b, feats, sc) {
    for (var i = 0; i < feats.length; i++) {
      var gs = { p: feats[i][0] }, ge = feats[i][1], x = 0, y = 0;
      ctx.beginPath();
      while (gs.p < ge) {
        var ci = mvtVarint(b, gs), cmd = ci & 7, cnt = ci >>> 3;
        if (cmd === 1) {
          for (var k = 0; k < cnt; k++) {
            var dx = mvtVarint(b, gs), dy = mvtVarint(b, gs);
            x += (dx >>> 1) ^ -(dx & 1); y += (dy >>> 1) ^ -(dy & 1);
            ctx.moveTo(x * sc, y * sc);
          }
        } else if (cmd === 2) {
          for (var k2 = 0; k2 < cnt; k2++) {
            var dx2 = mvtVarint(b, gs), dy2 = mvtVarint(b, gs);
            x += (dx2 >>> 1) ^ -(dx2 & 1); y += (dy2 >>> 1) ^ -(dy2 & 1);
            ctx.lineTo(x * sc, y * sc);
          }
        } else if (cmd === 7) ctx.closePath();
      }
      ctx.fill("nonzero");
    }
  }
  function renderLandTile(buf, mode) {
    var SZ = 512, c = document.createElement("canvas");
    c.width = SZ; c.height = SZ;
    var ctx = c.getContext("2d");
    ctx.fillStyle = LAND_BG[mode] || LAND_BG.dark;
    ctx.fillRect(0, 0, SZ, SZ);
    if (buf && buf.byteLength) {
      var parsed = mvtMaskLayers(buf);
      // Paint Positron park tint onto land BEFORE punching out water, so land parks
      // (Olympic NF, Deception Pass SP) keep their tint while water stays 100% clear.
      if (parsed.park.length) {
        ctx.fillStyle = PARK_BG[mode] || PARK_BG.dark;
        drawMvtPolys(ctx, parsed.bytes, parsed.park, SZ / parsed.parkExt);
      }
      if (parsed.water.length) {
        ctx.globalCompositeOperation = "destination-out";
        ctx.fillStyle = "#000";
        drawMvtPolys(ctx, parsed.bytes, parsed.water, SZ / parsed.waterExt);
      }
    }
    return new Promise(function (resolve, reject) {
      c.toBlob(function (blob) {
        if (!blob) return reject(new Error("land mask blob failed"));
        blob.arrayBuffer().then(resolve, reject);
      }, "image/png");
    });
  }
  if (window.maplibregl && typeof maplibregl.addProtocol === "function" && !window.__stLandProtocol) {
    window.__stLandProtocol = true;
    maplibregl.addProtocol("st-land", function (params, abortController) {
      var m = /^st-land:\/\/(dark|light)\/(\d+)\/(\d+)\/(\d+)/.exec(params.url);
      if (!m || !landTileTpl) return Promise.resolve({ data: new ArrayBuffer(0) });
      var mode = m[1];
      var url = landTileTpl.replace("{z}", m[2]).replace("{x}", m[3]).replace("{y}", m[4]);
      return fetch(url, { signal: abortController && abortController.signal }).then(function (r) {
        if (r.status === 204 || r.status === 404) return { data: new ArrayBuffer(0) }; // fail open: never hide water
        if (!r.ok) throw new Error("HTTP " + r.status);
        return r.arrayBuffer().then(function (buf) {
          return renderLandTile(buf, mode).then(function (png) { return { data: png }; });
        });
      });
    });
  }
  function isSatOn() {
    var r = document.querySelector('input[name="base"][value="sat"]');
    return !!(r && r.checked);
  }
  function landMaskAnchor() {
    return ["landcover_ice_shelf", "landuse_residential", "road_area_pier", "st-road-service", "boundary_3", "label_town"].filter(function (id) { return !!map.getLayer(id); })[0];
  }
  function ensureLandMaskLayer(mode) {
    if (!landTileTpl || !map.getStyle()) return;
    var lid = "st-land-" + mode;
    if (landThemeLoaded[mode] || map.getLayer(lid)) return;
    landThemeLoaded[mode] = true;
    var omt = map.getSource("openmaptiles");
    var maxz = (omt && typeof omt.maxzoom === "number") ? omt.maxzoom : 14;
    if (!map.getSource(lid)) {
      map.addSource(lid, { type: "raster", tiles: ["st-land://" + mode + "/{z}/{x}/{y}"], tileSize: 512, maxzoom: maxz });
    }
    map.addLayer({ id: lid, type: "raster", source: lid, paint: { "raster-fade-duration": 0 }, layout: { visibility: "none" } }, landMaskAnchor());
  }
  function syncWaterMask() {
    if (!map || !map.getStyle()) return;
    var satOn = isSatOn();
    var chartOn = map.getLayer("chart") && map.getLayoutProperty("chart", "visibility") !== "none";
    var depthOn = map.getLayer("contours") && map.getLayoutProperty("contours", "visibility") !== "none";
    var needMask = !satOn && (chartOn || depthOn);
    if (needMask) ensureLandMaskLayer(theme);
    ["dark", "light"].forEach(function (m) {
      var lid = "st-land-" + m;
      if (map.getLayer(lid)) map.setLayoutProperty(lid, "visibility", (needMask && theme === m) ? "visible" : "none");
    });
    // Survey strokes sit below the land masks on Map and above imagery on
    // Satellite. Keep rivers on top of the mask and residential tint in both.
    var anchor = landMaskAnchor();
    var satBefore = map.getLayer("boundary_3") ? "boundary_3"
      : (map.getLayer("st-road-service") ? "st-road-service"
      : (map.getLayer("label_town") ? "label_town" : undefined));
    var survey = ["chart", "contours-minor-case", "contours-minor", "contours-case", "contours"];
    if (!satOn) survey.push("st-land-dark", "st-land-light");
    survey.forEach(function (id) {
      if (map.getLayer(id)) map.moveLayer(id, satOn ? satBefore : anchor);
    });
    var riverBefore = !satOn && map.getLayer("railway") ? "railway" : satBefore;
    ["st-shoreline", "waterway-casing", "waterway"].forEach(function (id) {
      if (map.getLayer(id)) map.moveLayer(id, riverBefore);
    });
  }
  window.SalishSyncWaterMask = syncWaterMask;

  function setTheme(mode) {
    mode = mode === "light" ? "light" : "dark";
    theme = mode;
    try { localStorage.setItem(THEME_KEY, mode); } catch (e) { /* private mode */ }
    applyDocTheme(mode);
    syncThemeBtn();
    applyMapTheme(mode);
    syncWaterMask();
    try { window.dispatchEvent(new CustomEvent("salish:theme", { detail: { theme: mode } })); } catch (e) { /* old browser */ }
  }
  window.SalishTheme = { get: function () { return theme; }, set: setTheme, toggle: function () { setTheme(theme === "light" ? "dark" : "light"); } };

  // Lazy raster sources: never call map.addSource() for Satellite or Nautical chart until toggled ON.
  // Satellite sits strictly BELOW boundaries, st-road-*, st-shield-*, and place labels so roads draw ABOVE satellite.
  function ensureSat() {
    if (!mapBooted || map.getSource("sat")) return;
    var before = map.getLayer("boundary_3") ? "boundary_3"
      : (map.getLayer("st-road-service") ? "st-road-service"
      : (map.getLayer("label_town") ? "label_town"
      : (map.getLayer("chart") ? "chart"
      : (map.getLayer("contours-minor-case") ? "contours-minor-case" : undefined))));
    map.addSource("sat", { type: "raster", tiles: [SAT], tileSize: 256, maxzoom: 16, attribution: "USGS The National Map" });
    map.addLayer({ id: "sat", type: "raster", source: "sat", layout: { visibility: "visible" } }, before);
  }
  function ensureChart() {
    if (!mapBooted || map.getSource("chart")) return;
    var before = map.getLayer("contours-minor-case") ? "contours-minor-case" : (map.getLayer("contours") ? "contours" : landMaskAnchor());
    map.addSource("chart", { type: "raster", tiles: [CHART], tileSize: 512, attribution: "NOAA Office of Coast Survey" });
    map.addLayer({ id: "chart", type: "raster", source: "chart", paint: theme === "light" ? CHART_PAINT_LIGHT : CHART_PAINT, layout: { visibility: "visible" } }, before);
  }

  // Fallback for any missing sprite symbol so MapLibre logs zero console warnings.
  map.on("styleimagemissing", function (e) {
    if (e && e.id && !map.hasImage(e.id)) map.addImage(e.id, { width: 1, height: 1, data: new Uint8Array(4) });
  });
  var roadsBoxInit = document.querySelector('input[data-layer="roads"]');
  if (roadsBoxInit) roadsBoxInit.checked = roadsOn;
  function mountMap() {
    if (mapBooted) return;
    mapBooted = true;
    var omt = map.getSource("openmaptiles");
    if (omt && omt.tiles && omt.tiles.length) landTileTpl = omt.tiles[0];
    // Only mount opt-in raster sources if already checked; default boot stays minimal & fast.
    var satRadio = document.querySelector('input[name="base"][value="sat"]');
    satOn = !!(satRadio && satRadio.checked);
    if (satOn) ensureSat();
    var chartBox = document.querySelector('input[data-layer="chart"]');
    if (chartBox && chartBox.checked) ensureChart();
    // Roads stay ON by default (DESIGN.md §25.1) on the existing openmaptiles source (0 extra sources);
    // defer layer attach until after first idle when on map base to keep TTI fast.
    if (roadsOn) {
      if (satOn) setRoadsVisible(true, false);
      else if (window.requestIdleCallback) window.requestIdleCallback(function () { if (roadsOn) setRoadsVisible(true, false); }, { timeout: 600 });
      else setTimeout(function () { if (roadsOn) setRoadsVisible(true, false); }, 150);
    }
    if (window.SalishDepth) window.SalishDepth.add(map); // registers lazily; never calls addSource until active/idle
    syncWaterMask();
    window.SalishEngineReady = true;
    var state = window.SalishStart && window.SalishStart.engine(map);
    if (state) {
      var deadline = setTimeout(function () { if (!tilesSeen) state(true); }, 1200);
      function working() { clearTimeout(deadline); tilesSeen = true; state(false); }
      map.on("sourcedata", function (e) {
        if (e.sourceId !== "openmaptiles") return;
        var source = map.getSource("openmaptiles");
        if (source && source.tiles && source.tiles.length) landTileTpl = source.tiles[0];
        if (e.tile && e.tile.state === "loaded") working();
      });
      if (tilesSeen) working();
      else if (tileFailure) state(true);
    }
    if (!window.SalishReady) {
      window.SalishReady = true;
      window.dispatchEvent(new Event("salish:ready"));
    }
    window.dispatchEvent(new Event("salish:engine"));
  }
  var tileFailure = false, tilesSeen = false;
  map.on("error", function (e) {
    if (e.sourceId === "openmaptiles") tileFailure = true;
  });
  map.once("style.load", mountMap);
  map.once("load", mountMap);

  // ---- layers panel (DESIGN.md §25.2: desktop open by default with all groups expanded; phone closed; remembered state; Clear all) ----
  var btn = document.getElementById("layersBtn"), panel = document.getElementById("layers");
  var layersClose = document.getElementById("layersClose"), layersClear = document.getElementById("layersClear"), lyWxBtn = document.getElementById("lyWxBtn");
  var layersCountEl = document.getElementById("layersCount");
  var LAYERS_OPEN_KEY = "st_layers_v2", LAYERS_STATE_KEY = "st-layers-v1";
  var DEFAULT_ON = { depth: 1, currents: 1, roads: 1, maLayer: 1, hsLayer: 1, launch: 1, pier: 1, beach: 1, wLayer: 1, stLayer: 1, wind: 1, wpLayer: 1, spNow: 1 };
  var layersReturnAfterCard = false, restoringLayers = false;
  function lsGetSafe(k) { try { return localStorage.getItem(k); } catch (e) { return null; } }
  function lsSetSafe(k, v) { try { localStorage.setItem(k, v); } catch (e) { /* private mode */ } }
  function layerKeyOf(el) { return el.id || el.getAttribute("data-layer") || el.getAttribute("data-place") || ""; }
  function saveLayerToggles() {
    if (restoringLayers || !panel) return;
    // Keep preferences for add-ons whose switches have not mounted yet.
    var state = savedLayers() || {};
    panel.querySelectorAll('input[type="checkbox"]').forEach(function (c) {
      var k = layerKeyOf(c);
      if (k && !c.disabled) state[k] = !!c.checked;
    });
    var sat = panel.querySelector('input[name="base"][value="sat"]');
    state._base = sat && sat.checked ? "sat" : "map";
    lsSetSafe(LAYERS_STATE_KEY, JSON.stringify(state));
  }
  function savedLayers() {
    try {
      var s = JSON.parse(lsGetSafe(LAYERS_STATE_KEY));
      return s && typeof s === "object" && !Array.isArray(s) ? s : null;
    } catch (e) { return null; }
  }
  function restoreLayerToggles() {
    if (!panel) return;
    var state = savedLayers();
    if (!state) return;
    restoringLayers = true;
    try {
      if (state._base === "sat" || state._base === "map") {
        var r = panel.querySelector('input[name="base"][value="' + state._base + '"]');
        if (r && !r.checked) { r.checked = true; r.dispatchEvent(new Event("change", { bubbles: true })); }
      }
      panel.querySelectorAll('input[type="checkbox"]').forEach(function (c) {
        var k = layerKeyOf(c);
        if (k && Object.prototype.hasOwnProperty.call(state, k) && c.checked !== !!state[k]) {
          c.checked = !!state[k];
          c.dispatchEvent(new Event("change", { bubbles: true }));
        }
      });
    } finally {
      restoringLayers = false;
    }
    updateLayersBadge();
  }
  function syncBelowWx() {
    var ws = document.getElementById("wxStrip");
    if (ws && !ws.hidden) {
      if (!ws._stWatched) {
        ws._stWatched = true;
        if (window.ResizeObserver) new ResizeObserver(syncBelowWx).observe(ws);
        if (window.MutationObserver) new MutationObserver(syncBelowWx).observe(ws, { attributes: true, childList: true, subtree: true });
      }
      var bot = ws.getBoundingClientRect().bottom;
      if (bot > 48) {
        document.documentElement.style.setProperty("--below-wx", Math.round(bot + 8) + "px");
        return;
      }
    }
    document.documentElement.style.removeProperty("--below-wx");
  }
  window.addEventListener("load", syncBelowWx);
  window.addEventListener("resize", syncBelowWx);
  window.addEventListener("salish:ready", syncBelowWx);
  setTimeout(syncBelowWx, 400);
  function setLayersOpen(open, persist) {
    if (!panel || !btn) return;
    open = !!open;
    if (open) {
      var ws = document.getElementById("wxStrip"), wp = document.getElementById("wxPanel");
      if (ws && wp && !wp.hidden) ws.click();
      // One panel per side: opening Layers replaces an open Recon card (and on phone collapses Fish sheet).
      if (card && !card.hidden) { layersReturnAfterCard = false; closeCard(); }
      if (phone() && sheet) setSheet("peek");
      // Desktop 60% map rule: if opening right panel with left drawer open leaves < 60% map, collapse left drawer.
      if (!phone() && deskHotOpen && bothPanelsUnder60(defaultCardW())) setDeskHot(false);
      syncBelowWx();
    }
    panel.hidden = !open;
    document.body.classList.toggle("layers-open", open);
    btn.setAttribute("aria-expanded", String(open));
    syncPhoneDock();
    if (persist !== false && !phone()) lsSetSafe(LAYERS_OPEN_KEY, open ? "1" : "0");
    if (open && persist !== false) {
      var first = panel.querySelector("button, input");
      if (first && first.focus) first.focus({ preventScroll: true });
    }
  }
  function updateLayersBadge() {
    if (!panel || !layersCountEl) return;
    var n = 0;
    panel.querySelectorAll('input[type="checkbox"]').forEach(function (c) {
      if (c.checked && !c.disabled) n++;
    });
    var sat = panel.querySelector('input[name="base"][value="sat"]');
    if (sat && sat.checked) n++;
    layersCountEl.hidden = false;
    layersCountEl.textContent = "(" + n + ")";
    btn.setAttribute("aria-label", "Map layers, " + n + " active");
  }
  btn.addEventListener("click", function () { setLayersOpen(panel.hidden, true); });
  if (layersClose) layersClose.addEventListener("click", function () { setLayersOpen(false, true); btn.focus({ preventScroll: true }); });
  if (layersClear) layersClear.addEventListener("click", function () {
    panel.querySelectorAll('input[type="checkbox"]').forEach(function (c) {
      var k = layerKeyOf(c);
      var want = !!DEFAULT_ON[k];
      if (c.checked !== want) { c.checked = want; c.dispatchEvent(new Event("change", { bubbles: true })); }
    });
    var mapRadio = panel.querySelector('input[name="base"][value="map"]');
    if (mapRadio && !mapRadio.checked) { mapRadio.checked = true; mapRadio.dispatchEvent(new Event("change", { bubbles: true })); }
    saveLayerToggles();
    updateLayersBadge();
  });
  if (lyWxBtn) lyWxBtn.addEventListener("click", function () {
    setLayersOpen(false, false);
    var ws = document.getElementById("wxStrip");
    if (ws) ws.click();
  });
  panel.addEventListener("change", function () { saveLayerToggles(); updateLayersBadge(); });
  window.addEventListener("load", function () {
    restoreLayerToggles();
    updateLayersBadge();
    // Keep the map clear on entry. A visitor may have opened Layers during boot.
  });
  if (window.MutationObserver) new MutationObserver(updateLayersBadge).observe(panel,
    { childList: true, subtree: true, attributes: true, attributeFilter: ["disabled"] });
  updateLayersBadge();
  document.querySelectorAll('input[name="base"]').forEach(function (r) {
    r.addEventListener("change", function () {
      satOn = r.value === "sat" && r.checked;
      if (satOn) ensureSat();
      if (map.getLayer("sat")) map.setLayoutProperty("sat", "visibility", satOn ? "visible" : "none");
      if (satOn && roadsOn && !roadsAdded) setRoadsVisible(true, false);
      else applyMapTheme(theme);
      syncWaterMask();
    });
  });
  document.querySelectorAll("input[data-layer]").forEach(function (c) {
    c.addEventListener("change", function () {
      var id = c.getAttribute("data-layer");
      if (id === "bands") { if (window.SalishDepth) window.SalishDepth.setVisible(c.checked); syncWaterMask(); return; }
      if (id === "depth") { if (window.SalishDepth && window.SalishDepth.setDepth) window.SalishDepth.setDepth(c.checked); syncWaterMask(); return; }
      if (id === "roads") { setRoadsVisible(c.checked, true); return; }
      if (id === "chart") {
        if (c.checked) ensureChart();
        if (map.getLayer("chart")) map.setLayoutProperty("chart", "visibility", c.checked ? "visible" : "none");
        syncWaterMask();
        return;
      }
      setGroup(id, c.checked);
    });
  });
  window.SalishLayers = {
    mount: function (groupId, el) {
      var target = panel && panel.querySelector('[data-group="' + groupId + '"] .ly-list');
      if (target && el) { target.appendChild(el); restoreLayerToggles(); updateLayersBadge(); return true; }
      return false;
    },
    setOpen: setLayersOpen,
    isOpen: function () { return !!(panel && !panel.hidden); }
  };

  // ---- spot card ----
  var card = document.getElementById("card"), sheet = document.getElementById("sheet");

  // ---- bottom sheet (phones): rests as a peek ("What's hot" + day picker),
  // tap the grip or drag up to open, drag down to close.
  // Desktop Map Mode: the same sheet starts collapsed to a launcher + species pills.
  var grip = document.getElementById("sheetGrip"), sheetDrag = null, sheetMoved = false;
  var hotToggle = document.getElementById("hotToggle"), deskHotOpen = false;
  function phone() { return window.innerWidth < 900; }
  function drawerPx() {
    var saved = readPanelWidths().sheet;
    if (typeof saved === "number" && isFinite(saved)) return Math.round(Math.max(PANEL_MIN_W, Math.min(panelMaxW(), saved)));
    return Math.round(Math.max(320, Math.min(440, window.innerWidth * 0.22)));
  }
  function rightPanelPx(overrideW) {
    if (overrideW) return overrideW;
    if (card && !card.hidden) return card.offsetWidth || activeCardW();
    if (panel && !panel.hidden) return panel.offsetWidth || activeLayersW();
    return defaultCardW();
  }
  function bothPanelsUnder60(overrideRightW) {
    return !phone() && (window.innerWidth - drawerPx() - rightPanelPx(overrideRightW)) / window.innerWidth < 0.60;
  }
  function peekPx() { return parseFloat(getComputedStyle(document.documentElement).getPropertyValue("--sheet-peek")) || parseFloat(getComputedStyle(document.documentElement).getPropertyValue("--peek")) || 88; }
  function dockPx() { return (phone() && dock && dock.offsetHeight) ? dock.offsetHeight : (phone() ? 52 : 0); }
  function syncPhonePeek() {
    if (!phone()) return;
    var d = dockPx();
    var lift = peekPx() + d + 4;
    if (card && !card.hidden) {
      var m = snapMetrics();
      lift = (m[cardSnap] || m.half) + d + 6;
    } else if (sheet && sheetMode() === "half") {
      lift = Math.round(sheet.offsetHeight * 0.52) + d + 4;
    }
    document.documentElement.style.setProperty("--peek", lift + "px");
  }
  function setDeskHot(open) {
    deskHotOpen = !!open;
    if (!sheet) return;
    var desk = !phone();
    // Desktop 60% map rule: if left drawer + right panel leave < 60% map, collapse the right panel to its rail.
    if (desk && deskHotOpen && ((card && !card.hidden) || (panel && !panel.hidden)) && bothPanelsUnder60()) {
      layersReturnAfterCard = false;
      if (card && !card.hidden) closeCard();
      if (panel && !panel.hidden) setLayersOpen(false, false);
    }
    sheet.classList.toggle("desk-collapsed", desk && !deskHotOpen);
    sheet.classList.toggle("desk-open", desk && deskHotOpen);
    document.body.classList.toggle("hot-open", desk && deskHotOpen);
    if (hotToggle) {
      hotToggle.hidden = !desk;
      hotToggle.setAttribute("aria-expanded", String(desk && deskHotOpen));
      // Typical runs for the month, from the run calendar and past reports: not a claim about today's fishing (AO-035).
      var hotName = "Typical " + new Date().toLocaleString("en-US", { timeZone: "America/Los_Angeles", month: "long" }) + " runs & patterns";
      hotToggle.setAttribute("aria-label", (deskHotOpen ? "Hide " : "Show ") + hotName);
      var lab = hotToggle.querySelector("span");
      if (lab) lab.textContent = deskHotOpen ? "Hide typical runs" : hotName;
    }
    if (desk && deskHotOpen) {
      sheet.scrollTop = 0;
      requestAnimationFrame(redrawTideCharts);
    }
  }
  function sheetMode() {
    if (!sheet) return "peek";
    return sheet.classList.contains("open") ? "full" : sheet.classList.contains("half") ? "half" : "peek";
  }
  function setSheet(state) {
    if (!sheet) return;
    var mode = state === true ? "full" : state === false ? "peek" : (state || "peek");
    if (!phone()) { setDeskHot(mode !== "peek"); return; }
    if (mode !== "peek") {
      if (panel && !panel.hidden) setLayersOpen(false, false);
      if (card && !card.hidden) closeCard();
      var ws = document.getElementById("wxStrip"), wp = document.getElementById("wxPanel");
      if (ws && wp && !wp.hidden) ws.click();
    }
    sheet.classList.toggle("half", mode === "half");
    sheet.classList.toggle("open", mode === "full");
    sheet.style.transform = "";
    if (mode === "peek") sheet.scrollTop = 0;
    if (grip) {
      grip.setAttribute("aria-expanded", String(mode !== "peek"));
      grip.setAttribute("aria-label", mode === "full" ? "Collapse sheet" : mode === "half" ? "Expand sheet" : "Show more");
    }
    syncPhonePeek();
  }
  // Peek = the slim grip, the verdict line (verdict.js) and ONE row (the activity pills in .sheet-head), plus discover.js's
  // one-line empty-state hint (.de) when visible so it is never clipped. On a phone too short for all of it the 24 % cap still yields
  // to the header's own content up to 160 px (there the chips sit under the dock instead): never a half-cut row.
  function measurePeek() {
    if (!sheet || !phone()) return;
    var head = sheet.querySelector(".sheet-head"), r = sheet.getBoundingClientRect();
    var hint = head && head.nextElementSibling && head.nextElementSibling.classList.contains("de") && !head.nextElementSibling.hidden ? head.nextElementSibling : null;
    var want = head ? (hint || head).getBoundingClientRect().bottom - r.top + sheet.scrollTop + 4 : 88;
    var cap = window.innerHeight <= 500 ? window.innerHeight * 0.30 : Math.max(window.innerHeight * 0.24, Math.min(want, 160));
    var compact = matchMedia("(max-width:500px) and (min-height:501px)").matches;
    var px = compact ? 45 : Math.round(Math.max(72, Math.min(cap, want)));
    document.documentElement.style.setProperty("--sheet-peek", px + "px");
    syncPhonePeek();
  }
  if (sheet) {
    if (grip) grip.addEventListener("click", function () {
      if (sheetMoved) { sheetMoved = false; return; }
      var m = sheetMode();
      setSheet(m === "peek" ? "half" : m === "half" ? "full" : "peek");
    });
    sheet.addEventListener("pointerdown", function (e) {
      if (!phone() || (e.pointerType === "mouse" && e.button !== 0)) return;
      var onGrip = !!e.target.closest(".grip"), m = sheetMode();
      if (!onGrip && (m !== "peek" || e.target.closest("input,select,textarea"))) return;
      var h = sheet.offsetHeight, peek = peekPx(), max = h - peek;
      var base = m === "full" ? 0 : m === "half" ? Math.round(h * 0.48) : max;
      sheetDrag = { id: e.pointerId, x: e.clientX, y: e.clientY, mode: m, h: h, peek: peek, base: base, on: false, dy: 0 };
    });
    window.addEventListener("pointermove", function (e) {
      var d = sheetDrag;
      if (!d || e.pointerId !== d.id) return;
      var dy = e.clientY - d.y;
      if (!d.on) {
        if (Math.abs(dy) < 8 || Math.abs(dy) < Math.abs(e.clientX - d.x)) return;
        d.on = true; sheet.classList.add("dragging");
      }
      var max = d.h - d.peek, y = Math.max(0, Math.min(max, d.base + dy));
      d.dy = dy;
      sheet.style.transform = "translateY(" + y + "px)";
    });
    var endDrag = function (e) {
      var d = sheetDrag;
      if (!d || e.pointerId !== d.id) return;
      sheetDrag = null;
      if (!d.on) return;
      sheet.classList.remove("dragging");
      sheetMoved = true; setTimeout(function () { sheetMoved = false; }, 0);
      var max = d.h - d.peek, halfY = Math.round(d.h * 0.48), y = d.base + d.dy;
      if (d.dy < -40) setSheet(d.mode === "peek" ? "half" : "full");
      else if (d.dy > 40) setSheet(d.mode === "full" ? "half" : "peek");
      else setSheet(y < halfY * 0.5 ? "full" : y < (halfY + max) * 0.5 ? "half" : "peek");
    };
    window.addEventListener("pointerup", endDrag);
    window.addEventListener("pointercancel", endDrag);
    sheet.addEventListener("click", function (e) { if (sheetMoved && !e.target.closest(".grip")) { e.stopPropagation(); e.preventDefault(); } }, true);
    window.addEventListener("resize", function () { measurePeek(); setDeskHot(deskHotOpen); if (phone() && card && !card.hidden) applyPhoneSnap(cardSnap); });
    window.addEventListener("orientationchange", function () { setTimeout(function () { measurePeek(); if (phone() && card && !card.hidden) applyPhoneSnap(cardSnap); }, 80); });
    window.addEventListener("load", measurePeek);
    if (hotToggle) hotToggle.addEventListener("click", function () { setDeskHot(!deskHotOpen); });
    setDeskHot(false);
    window.addEventListener("salish:time", function () { requestAnimationFrame(measurePeek); });
    if (window.ResizeObserver) new ResizeObserver(function () { measurePeek(); }).observe(sheet);
    if (window.MutationObserver) new MutationObserver(function () { requestAnimationFrame(measurePeek); }).observe(sheet, { subtree: true, attributes: true, attributeFilter: ["hidden"] });
    requestAnimationFrame(measurePeek);
  }
  window.SalishSheet = { open: function (m) { setSheet(m || "full"); }, half: function () { setSheet("half"); }, close: function () { setSheet("peek"); }, isOpen: function () { return !!(sheet && (phone() ? sheetMode() !== "peek" : deskHotOpen)); }, measure: measurePeek };

  // Phone thumb dock (hidden on desktop >=900 px via CSS)
  var dock = null;
  function syncPhoneDock() {
    if (!dock) return;
    var lb = dock.querySelector('[data-dock="layers"]');
    if (lb && panel) lb.setAttribute("aria-expanded", String(!panel.hidden));
  }
  (function initPhoneChrome() {
    dock = document.createElement("nav");
    dock.id = "phoneDock"; dock.className = "phone-dock"; dock.setAttribute("aria-label", "Quick actions");
    dock.innerHTML =
      '<button type="button" data-dock="search" aria-label="Search"><svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="11" cy="11" r="7" fill="none" stroke="currentColor" stroke-width="2"/><path d="m20 20-3.5-3.5" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg><span>Search</span></button>' +
      '<button type="button" data-dock="fish" aria-label="Fish and species guide"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 8.5 6 12l-3 3.5M6 12c2.5-4 6.5-5.5 10.5-4.5 2 .5 3.5 2 4.5 4.5-1 2.5-2.5 4-4.5 4.5-4 1-8-.5-10.5-4.5Z" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/><circle cx="16.5" cy="11" r="1.2" fill="currentColor"/></svg><span>Fish guide</span></button>' +
      '<button type="button" data-dock="runs" aria-label="Run calendar"><svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="5" width="18" height="16" rx="2" fill="none" stroke="currentColor" stroke-width="2"/><path d="M16 3v4M8 3v4M3 10h18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg><span>Runs</span></button>' +
      '<button type="button" data-dock="layers" aria-label="Layers" aria-expanded="false"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="m12 3 9 5-9 5-9-5 9-5Z" fill="currentColor" opacity=".9"/><path d="m3 12.5 9 5 9-5M3 16.5l9 5 9-5" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg><span>Layers</span></button>';
    dock.addEventListener("click", function (e) {
      var b = e.target.closest("button[data-dock]"); if (!b) return;
      var k = b.getAttribute("data-dock");
      if (k === "layers") { setLayersOpen(panel.hidden, false); return; }
      if (panel && !panel.hidden) setLayersOpen(false, false);
      if (card && !card.hidden) closeCard();
      setSheet("peek");
      if (k === "search") { if (window.SalishSearch) window.SalishSearch.open(); else { var br = document.querySelector(".brand.ds-open"); if (br) br.click(); } }
      else if (k === "fish") { var fb = document.getElementById("fishBtn"); if (fb) fb.click(); }
      else if (k === "runs") { var rb = document.querySelector(".rc-btn"); if (rb) rb.click(); }
    });
    document.body.appendChild(dock);
  })();

  // ---- desktop resizable side panels (Issue #64: runs, Fish drawer, Recon card, Layers) ----
  // Coordinates CSS width variables (--drawer-w, --layers-w, --card-w, --runs-w)
  // so dragging overrides the clamp() default and double-click resets back to clamp().
  var PANEL_W_KEY = "st_panel_w_v1";
  var PANEL_MIN_W = 320;
  var PANEL_SPEC = {
    sheet: { cssVar: "--drawer-w", edge: "right" },
    card: { cssVar: "--card-w", edge: "left" },
    layers: { cssVar: "--layers-w", edge: "left" },
    runs: { cssVar: "--runs-w", edge: "left" }
  };
  var panelHandles = {};
  var cardMaxed = false, cardRestoreW = null, cardSnap = "half", cardLngLat = null, cardDrag = null, cardSnapMoved = false;
  var ICON_MAX = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M15 4h5v5M9 20H4v-5M20 4l-6 6M4 20l6-6"/></svg>';
  var ICON_RESTORE = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M14 10V5m0 5h5M10 14v5m0-5H5M20 4l-6 6M4 20l6-6"/></svg>';

  function defaultCardW() {
    return Math.round(Math.max(360, Math.min(480, window.innerWidth * 0.24)));
  }
  function panelMaxW() { return Math.max(PANEL_MIN_W, Math.floor(Math.min(window.innerWidth, 2160) * 0.5) - 16); }
  function readPanelWidths() {
    try {
      var o = JSON.parse(localStorage.getItem(PANEL_W_KEY) || "{}");
      return o && typeof o === "object" ? o : {};
    } catch (e) { return {}; }
  }
  function activeCardW() {
    var saved = readPanelWidths().card;
    if (typeof saved === "number" && isFinite(saved)) return Math.round(Math.max(PANEL_MIN_W, Math.min(panelMaxW(), saved)));
    return defaultCardW();
  }
  function activeLayersW() {
    var saved = readPanelWidths().layers;
    if (typeof saved === "number" && isFinite(saved)) return Math.round(Math.max(PANEL_MIN_W, Math.min(panelMaxW(), saved)));
    return defaultCardW();
  }
  function savePanelWidth(key, px) {
    try {
      var o = readPanelWidths();
      if (px == null) delete o[key];
      else o[key] = Math.round(px);
      localStorage.setItem(PANEL_W_KEY, JSON.stringify(o));
    } catch (e) { /* private mode */ }
  }
  function syncCardMaxBtn(explicitW) {
    if (!card) return;
    var w = explicitW != null ? explicitW : Math.round(card.getBoundingClientRect().width || activeCardW());
    cardMaxed = !phone() && w >= panelMaxW() - 4;
    card.classList.toggle("card-maxed", cardMaxed);
    var mb = card.querySelector(".card-max");
    if (mb) {
      mb.setAttribute("aria-pressed", String(cardMaxed));
      mb.setAttribute("aria-label", cardMaxed ? "Restore card width" : "Expand card width");
      mb.setAttribute("title", cardMaxed ? "Restore width" : "Expand width");
      mb.innerHTML = cardMaxed ? ICON_RESTORE : ICON_MAX;
    }
  }
  function applyPanelWidth(key, px) {
    var spec = PANEL_SPEC[key];
    if (!spec) return null;
    if (px == null || !isFinite(px)) {
      document.documentElement.style.removeProperty(spec.cssVar);
      updatePanelAria(key);
      if (key === "card") syncCardMaxBtn(defaultCardW());
      return null;
    }
    var clamped = Math.round(Math.max(PANEL_MIN_W, Math.min(panelMaxW(), px)));
    document.documentElement.style.setProperty(spec.cssVar, clamped + "px");
    updatePanelAria(key, clamped);
    if (key === "card") syncCardMaxBtn(clamped);
    return clamped;
  }
  function updatePanelAria(key, explicitW) {
    var rec = panelHandles[key];
    if (!rec || !rec.grip) return;
    var max = panelMaxW();
    var w = explicitW != null ? explicitW : Math.round(rec.el.getBoundingClientRect().width || PANEL_MIN_W);
    rec.grip.setAttribute("aria-valuemin", String(PANEL_MIN_W));
    rec.grip.setAttribute("aria-valuemax", String(max));
    rec.grip.setAttribute("aria-valuenow", String(Math.max(PANEL_MIN_W, Math.min(max, w))));
  }
  function animMs(ms) {
    return window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches ? 0 : ms;
  }
  function notifyPanelResize(key, w, reframe) {
    try { window.dispatchEvent(new CustomEvent("salish:panel-resize", { detail: { panel: key, width: w } })); } catch (e) { /* old browser */ }
    if (key === "card") {
      try { window.dispatchEvent(new CustomEvent("salish:card-resize", { detail: { width: w || activeCardW(), snap: cardSnap, phone: phone() } })); } catch (e) { /* old browser */ }
      if (reframe && cardLngLat && !card.hidden && !card.querySelector(".hs-live")) {
        map.easeTo({ center: cardLngLat, padding: cardMapPadding(), duration: animMs(350) });
      }
    }
    if (key === "card" || key === "sheet") redrawTideCharts();
  }
  function syncGripPosition(el, grip) {
    if (!el || !grip || !grip.isConnected) return;
    if (el.id === "runs" || el.id === "card") { grip.style.top = "0px"; grip.style.height = "100%"; return; }
    var h = el.clientHeight || el.offsetHeight;
    grip.style.top = el.scrollTop + "px";
    grip.style.height = h > 0 ? h + "px" : "100%";
  }
  function attachPanelResize(el, key) {
    var spec = PANEL_SPEC[key];
    if (!el || !spec) return null;
    var saved = readPanelWidths()[key];
    if (typeof saved === "number" && isFinite(saved)) applyPanelWidth(key, saved);
    var existing = el.querySelector(":scope > .st-resize-grip");
    if (existing) {
      panelHandles[key] = { el: el, grip: existing };
      syncGripPosition(el, existing);
      updatePanelAria(key);
      return existing;
    }
    var g = document.createElement("div");
    g.className = "st-resize-grip " + spec.edge;
    g.setAttribute("role", "separator");
    g.setAttribute("aria-orientation", "vertical");
    g.setAttribute("aria-label", "Resize panel");
    g.setAttribute("tabindex", "0");
    g.setAttribute("data-resize-panel", key);
    g.title = "Drag to resize · Double-click to reset";
    el.insertBefore(g, el.firstChild);
    panelHandles[key] = { el: el, grip: g };
    syncGripPosition(el, g);
    updatePanelAria(key);

    if (!el._stScrollSync) {
      el._stScrollSync = true;
      el.addEventListener("scroll", function () {
        var rec = panelHandles[key];
        if (rec && rec.grip) syncGripPosition(el, rec.grip);
      }, { passive: true });
      if (window.ResizeObserver) {
        new ResizeObserver(function () {
          var rec = panelHandles[key];
          if (rec && rec.grip) { syncGripPosition(el, rec.grip); updatePanelAria(key); }
        }).observe(el);
      }
    }

    var drag = null;
    g.addEventListener("pointerdown", function (e) {
      if (phone() || (e.pointerType === "mouse" && e.button !== 0)) return;
      e.preventDefault();
      e.stopPropagation();
      var startW = Math.round(el.getBoundingClientRect().width);
      drag = { id: e.pointerId, startX: e.clientX, startW: startW, lastW: startW };
      g.classList.add("dragging");
      document.body.classList.add("st-resizing");
      try { g.setPointerCapture(e.pointerId); } catch (err) { /* ignore */ }
    });
    g.addEventListener("pointermove", function (e) {
      if (!drag || e.pointerId !== drag.id) return;
      var dx = e.clientX - drag.startX;
      var next = spec.edge === "left" ? drag.startW - dx : drag.startW + dx;
      drag.lastW = applyPanelWidth(key, next);
      syncGripPosition(el, g);
      notifyPanelResize(key, drag.lastW, false);
    });
    var endResize = function (e) {
      if (!drag || e.pointerId !== drag.id) return;
      var finalW = drag.lastW;
      drag = null;
      g.classList.remove("dragging");
      document.body.classList.remove("st-resizing");
      try { g.releasePointerCapture(e.pointerId); } catch (err) { /* ignore */ }
      if (finalW != null) savePanelWidth(key, finalW);
      notifyPanelResize(key, finalW, true);
    };
    g.addEventListener("pointerup", endResize);
    g.addEventListener("pointercancel", endResize);

    g.addEventListener("dblclick", function (e) {
      if (phone()) return;
      e.preventDefault();
      e.stopPropagation();
      savePanelWidth(key, null);
      applyPanelWidth(key, null);
      requestAnimationFrame(function () {
        syncGripPosition(el, g);
        updatePanelAria(key);
        notifyPanelResize(key, null, true);
      });
    });

    g.addEventListener("keydown", function (e) {
      if (phone()) return;
      var step = e.shiftKey ? 48 : 24;
      var cur = Math.round(el.getBoundingClientRect().width || PANEL_MIN_W);
      var next = null;
      if (e.key === "ArrowLeft") next = spec.edge === "left" ? cur + step : cur - step;
      else if (e.key === "ArrowRight") next = spec.edge === "left" ? cur - step : cur + step;
      else if (e.key === "Home") next = PANEL_MIN_W;
      else if (e.key === "End") next = panelMaxW();
      else if (e.key === "Enter" || e.key === "0") {
        e.preventDefault();
        savePanelWidth(key, null);
        applyPanelWidth(key, null);
        requestAnimationFrame(function () { syncGripPosition(el, g); updatePanelAria(key); notifyPanelResize(key, null, true); });
        return;
      } else return;
      e.preventDefault();
      var applied = applyPanelWidth(key, next);
      if (applied != null) savePanelWidth(key, applied);
      syncGripPosition(el, g);
      notifyPanelResize(key, applied, true);
    });
    return g;
  }
  function clampSavedPanelsOnResize() {
    if (phone()) return;
    var saved = readPanelWidths();
    Object.keys(PANEL_SPEC).forEach(function (key) {
      if (typeof saved[key] === "number" && isFinite(saved[key])) applyPanelWidth(key, saved[key]);
      var rec = panelHandles[key];
      if (rec && rec.grip) { syncGripPosition(rec.el, rec.grip); updatePanelAria(key); }
    });
  }
  window.addEventListener("resize", clampSavedPanelsOnResize);
  // ---- responsive .rc-cal observer: every run calendar (#runs, #card .wc, #waters) decides narrow/stacked by its own width ----
  var CAL_NARROW_W = 500;
  var calSeen = typeof WeakSet === "function" ? new WeakSet() : null;
  function syncOneCal(cal) {
    if (!cal || !cal.isConnected) return;
    var w = cal.clientWidth;
    if (w > 0) cal.classList.toggle("rc-narrow", w < CAL_NARROW_W);
  }
  var calRO = window.ResizeObserver ? new ResizeObserver(function (entries) {
    entries.forEach(function (entry) { syncOneCal(entry.target); });
  }) : null;
  function watchCalendars(root) {
    var base = root && root.querySelectorAll ? root : document;
    var list = Array.prototype.slice.call(base.querySelectorAll(".rc-cal"));
    if (root && root.classList && root.classList.contains("rc-cal")) list.unshift(root);
    list.forEach(function (cal) {
      if (calRO && (!calSeen || !calSeen.has(cal))) {
        if (calSeen) calSeen.add(cal);
        calRO.observe(cal);
      }
      syncOneCal(cal);
    });
  }
  if (window.MutationObserver) {
    new MutationObserver(function (muts) {
      muts.forEach(function (m) {
        for (var i = 0; i < m.addedNodes.length; i++) {
          var n = m.addedNodes[i];
          if (n && n.nodeType === 1) watchCalendars(n);
        }
      });
    }).observe(document.body, { childList: true, subtree: true });
  }
  window.addEventListener("resize", function () { watchCalendars(document); });
  watchCalendars(document);

  window.SalishPanels = {
    attach: attachPanelResize,
    reset: function (key) { savePanelWidth(key, null); applyPanelWidth(key, null); },
    widths: readPanelWidths,
    maxW: panelMaxW,
    syncCalendars: function () { watchCalendars(document); }
  };
  if (sheet) attachPanelResize(sheet, "sheet");
  var layersPanel = document.getElementById("layers");
  if (layersPanel) attachPanelResize(layersPanel, "layers");
  if (card) attachPanelResize(card, "card");

  // ---- phone snap sheet (peek/half/full) + desktop expand/restore chrome for #card ----
  function snapMetrics() {
    var H = window.innerHeight;
    var land = phone() && H <= 500;
    var topLim = parseFloat(getComputedStyle(document.documentElement).getPropertyValue("--below-wx")) || (land ? 56 : 112);
    var dockH = (phone() && dock && dock.offsetHeight) ? dock.offsetHeight : (phone() ? (land ? 48 : 52) : 0);
    var avail = Math.max(160, Math.round(H - topLim - dockH));
    var full = avail;
    // DESIGN.md §25.2: phone bottom sheet snaps to peek 88 px / half / full above the thumb dock,
    // scaled cleanly on short landscape viewports so a snapped card never hides behind #phoneDock.
    var peek = Math.min(88, Math.max(64, Math.round(avail * 0.34)));
    var half = Math.min(full, Math.max(peek + 48, Math.min(full - 44, Math.round(full * 0.56))));
    return { peek: peek, half: half, full: full };
  }
  function snapHeight(name) {
    var m = snapMetrics();
    return m[name] || m.half;
  }
  function applyPhoneSnap(snap) {
    var m = snapMetrics();
    cardSnap = (snap === "peek" || snap === "half" || snap === "full") ? snap : "half";
    var y = Math.max(0, m.full - m[cardSnap]);
    card.dataset.snap = cardSnap;
    document.body.setAttribute("data-card-snap", cardSnap);
    document.documentElement.style.setProperty("--card-full", m.full + "px");
    document.documentElement.style.setProperty("--card-y", y + "px");
    document.documentElement.style.setProperty("--card-vis", m[cardSnap] + "px");
    if (phone()) document.documentElement.style.setProperty("--peek", (m[cardSnap] + dockPx() + 6) + "px");
    card.style.transform = "";
    var sb = card.querySelector(".card-snap-btn");
    if (sb) {
      var nextLabel = cardSnap === "half" ? "Expand to full height" : cardSnap === "full" ? "Collapse to peek" : "Expand to half height";
      sb.setAttribute("aria-label", "Card size: " + cardSnap + ". " + nextLabel);
    }
    var st = card.querySelector(".card-snap-tag");
    if (st) st.textContent = cardSnap === "full" ? "Full" : cardSnap === "peek" ? "Peek" : "Half";
  }
  function cardMapPadding() {
    var W = window.innerWidth, H = window.innerHeight;
    if (phone()) {
      var vis = !card.hidden ? snapHeight(cardSnap) : peekPx();
      var topPad = H <= 500 ? 56 : 108;
      var bot = Math.max(48, Math.min(vis + 18, Math.max(48, H - topPad - 80)));
      // A short map may put the selected pin underneath the two control rows.
      // Use the settled lift, not a bounding box mid-transition. The pin sits
      // at (H + topPad - bot) / 2. Keep at least 22px above the controls.
      if (!card.hidden && cardSnap === "half") {
        var controls = document.querySelector(".maplibregl-ctrl-bottom-right");
        if (controls && H <= 500) {
          // In landscape the one-row controls and the scale flank the pin.
          // Reserve the compass slot even before the first map rotation.
          var scale = document.querySelector(".maplibregl-ctrl-bottom-left");
          var compass = controls.querySelector(".maplibregl-ctrl-compass");
          var l = (scale ? scale.offsetWidth : 24) + 8;
          var r = W - controls.offsetLeft + (compass && !compass.offsetWidth ? 44 : 0) + 8;
          if (W - l - r >= 48) return { top: topPad, bottom: bot, left: l, right: r };
        } else if (controls && controls.offsetHeight && controls.offsetLeft < W / 2 + 60) {
          var gap = parseFloat(getComputedStyle(controls).marginBottom) || 0;
          var controlsTop = H - vis - dockPx() - 6 - controls.offsetHeight - gap;
          var pinLimit = Math.max(topPad + 8, controlsTop - 22);
          bot = Math.max(bot, H + topPad - 2 * pinLimit);
        }
      }
      return { top: topPad, bottom: bot, left: 24, right: 24 };
    }
    var sheetOpen = !!(sheet && sheet.classList.contains("desk-open"));
    var leftW = sheetOpen && sheet.offsetWidth ? (sheet.offsetLeft + sheet.offsetWidth + 24) : 40;
    var rightW = !card.hidden ? ((card.offsetWidth || activeCardW()) + 28) : (panel && !panel.hidden ? ((panel.offsetWidth || activeLayersW()) + 28) : 40);
    if (W - leftW - rightW < 220) {
      leftW = 40;
      rightW = Math.min(rightW, Math.max(40, W - 260));
    }
    return { top: 108, bottom: 48, left: leftW, right: rightW };
  }
  function notifyCardResize(reframe) {
    notifyPanelResize("card", activeCardW(), reframe);
  }
  function mountCardChrome(html) {
    card.innerHTML =
      '<div class="card-dragbar">' +
        '<button type="button" class="card-snap-btn" aria-label="Resize card height"><span class="card-grip-pill" aria-hidden="true"></span><span class="card-snap-tag" aria-hidden="true">Half</span></button>' +
      '</div>' +
      '<div class="card-ctrls">' +
        '<button type="button" class="card-max" aria-label="Expand card width" aria-pressed="false" title="Expand width">' + ICON_MAX + '</button>' +
        '<button type="button" class="x" aria-label="Close card" title="Close">×</button>' +
      '</div>' +
      '<div class="card-scroll">' + html + '</div>';
    // Remove duplicate inner .x from injected card HTML (our unified 44px .card-ctrls .x handles close)
    var innerX = card.querySelectorAll(".card-scroll .x");
    innerX.forEach(function (el) { el.remove(); });
    card.querySelector(".card-ctrls .x").addEventListener("click", closeCard);
    var maxBtn = card.querySelector(".card-max");
    maxBtn.addEventListener("click", function () {
      if (phone()) return;
      if (cardMaxed) {
        var restore = cardRestoreW;
        cardRestoreW = null;
        if (restore != null) { applyPanelWidth("card", restore); savePanelWidth("card", restore); }
        else { savePanelWidth("card", null); applyPanelWidth("card", null); }
      } else {
        var saved = readPanelWidths().card;
        cardRestoreW = (typeof saved === "number" && isFinite(saved)) ? saved : null;
        var mx = applyPanelWidth("card", panelMaxW());
        if (mx != null) savePanelWidth("card", mx);
      }
      notifyPanelResize("card", activeCardW(), true);
    });
    // Phone bottom-sheet drag handle (peek / half / full)
    var dragbar = card.querySelector(".card-dragbar"), snapBtn = card.querySelector(".card-snap-btn");
    snapBtn.addEventListener("click", function () {
      if (cardSnapMoved) { cardSnapMoved = false; return; }
      var next = cardSnap === "half" ? "full" : cardSnap === "full" ? "peek" : "half";
      applyPhoneSnap(next);
      notifyCardResize(true);
    });
    snapBtn.addEventListener("keydown", function (e) {
      if (!phone()) return;
      if (e.key === "ArrowUp") {
        e.preventDefault();
        applyPhoneSnap(cardSnap === "peek" ? "half" : "full");
        notifyCardResize(true);
      } else if (e.key === "ArrowDown") {
        e.preventDefault();
        applyPhoneSnap(cardSnap === "full" ? "half" : "peek");
        notifyCardResize(true);
      }
    });
    dragbar.addEventListener("pointerdown", function (e) {
      if (!phone() || (e.pointerType === "mouse" && e.button !== 0)) return;
      var m = snapMetrics();
      cardDrag = { id: e.pointerId, startY: e.clientY, startVis: m[cardSnap], full: m.full, on: false, dy: 0 };
    });

    attachPanelResize(card, "card");
    watchCalendars(card);
    if (phone()) applyPhoneSnap(cardSnap);
    else syncCardMaxBtn(activeCardW());
  }
  window.addEventListener("pointermove", function (e) {
    if (!cardDrag || e.pointerId !== cardDrag.id) return;
    var dy = e.clientY - cardDrag.startY;
    if (!cardDrag.on) {
      if (Math.abs(dy) < 6) return;
      cardDrag.on = true;
      card.classList.add("dragging");
    }
    cardDrag.dy = dy;
    var y = Math.max(0, (cardDrag.full - cardDrag.startVis) + dy);
    card.style.transform = "translateY(" + y + "px)";
  });
  var endCardDragGlobal = function (e) {
    if (!cardDrag || e.pointerId !== cardDrag.id) return;
    var d = cardDrag;
    cardDrag = null;
    if (!d.on) return;
    card.classList.remove("dragging");
    cardSnapMoved = true;
    setTimeout(function () { cardSnapMoved = false; }, 0);
    var m = snapMetrics();
    var endVis = d.startVis - d.dy;
    if (endVis < m.peek - 75) { closeCard(); return; }
    var target = "half";
    if (d.dy < -48) target = d.startVis < m.half - 10 ? "half" : "full";
    else if (d.dy > 48) target = d.startVis > m.half + 10 ? "half" : "peek";
    else {
      var opts = [["peek", m.peek], ["half", m.half], ["full", m.full]];
      opts.sort(function (a, b) { return Math.abs(a[1] - endVis) - Math.abs(b[1] - endVis); });
      target = opts[0][0];
    }
    applyPhoneSnap(target);
    notifyCardResize(true);
  };
  window.addEventListener("pointerup", endCardDragGlobal);
  window.addEventListener("pointercancel", endCardDragGlobal);
  var chartRedrawTimer = null;
  function redrawTideCharts() {
    clearTimeout(chartRedrawTimer);
    chartRedrawTimer = setTimeout(function () {
      if (!predData) return;
      if (openCurrent && !card.hidden) {
        var st = predData.currents && predData.currents[openCurrent];
        var cbox = card.querySelector("[data-current-chart]");
        if (cbox && st) cbox.innerHTML = currentHeroChart(st, NOW(), chartWidthFor("card"));
        var box = card.querySelector("[data-tide-chart]");
        var tn = st && nearestTide(st.lat, st.lon);
        if (box && tn) box.innerHTML = tideHeroChart(tn, NOW(), tn.name + " tide", chartWidthFor("card"), pairedCurrent(tn, st));
      }
      if (sheet && (!phone() ? sheet.classList.contains("desk-open") : sheet.classList.contains("open"))) {
        showTide(predData);
      }
    }, 60);
  }
  window.addEventListener("salish:card-resize", redrawTideCharts);
  window.addEventListener("resize", function () {
    if (!card.hidden) {
      if (phone()) applyPhoneSnap(cardSnap);
      else syncCardMaxBtn(activeCardW());
    }
    if (!phone() && deskHotOpen && ((!card.hidden) || (panel && !panel.hidden)) && bothPanelsUnder60()) {
      setDeskHot(false);
    }
    redrawTideCharts();
  });

  // Remember only a public catalogue key in this visit. Rebuild the card
  // from current records, never from cached HTML, directions or a private pin.
  var VALID_CARD_KINDS = { place: 1, hole: 1, water: 1, station: 1 };
  function cleanCardRef(ref) {
    if (!ref || typeof ref.kind !== "string" || typeof ref.id !== "string") return null;
    var kind = ref.kind, id = ref.id;
    if (!Object.prototype.hasOwnProperty.call(VALID_CARD_KINDS, kind)) return null;
    if (!id || id.length > 120 || id !== id.trim()) return null;
    if (kind === "place") {
      if (!/^(?:launch|pier|beach):[\p{L}\p{M}0-9:_./ ()\[\]'\u2019,&#-]+$/u.test(id)) return null;
    } else if (!/^[A-Za-z0-9][A-Za-z0-9:_./ -]*$/.test(id)) return null;
    if (/(waypoint|\bwp\b|^wp[:_/\s-]|[:_/\s-]wp[:_/\s-])/i.test(id)) return null;
    if (/[+-]?\d+\.\d+\s*[,/ ]\s*[+-]?\d+\.\d+/.test(id)) return null;
    return { kind: kind, id: id };
  }
  function writeCardState(ref) {
    pendingCard = null;
    activeCardRef = cleanCardRef(ref);
    try {
      if (history.state && history.state.stMapCard) {
        var state = Object.assign({}, history.state);
        delete state.stMapCard;
        history.replaceState(state, "");
      }
    } catch (e) { /* browsing with history disabled */ }
    return activeCardRef;
  }
  var publicLookup;
  var pendingCard = null;
  try { if (camera) pendingCard = cleanCardRef(history.state.stMapCard); } catch (e) {}
  if (!pendingCard && opening && opening.request) {
    pendingCard = opening.request.kind ? cleanCardRef(opening.request) : opening.request;
  }
  function cancelReturn() { pendingCard = null; }
  if (pendingCard) {
    ["pointerdown", "wheel", "keydown", "pagehide", "hashchange", "popstate"].forEach(function (event) {
      window.addEventListener(event, cancelReturn, { capture: true, passive: true, once: true });
    });
  }
  // The map and its add-ons may finish loading in either order. A delayed
  // lookup must yield to input, Close, a newer selection or another visit.
  function restorePublicCard(kind, resolve) {
    var ref = pendingCard;
    if (!ref || (ref.kind && ref.kind !== kind)) return;
    function wanted() {
      if (pendingCard !== ref || !card.hidden || (opening && !intent.current(opening))) return false;
      return !!returnCamera() || !!(opening && opening.source === "spot");
    }
    function start() {
      if (!wanted()) return;
      if (ref.kind) { resolve(ref.id, wanted); return; }
      // Untyped deep links must identify a single public record. Fail closed if
      // an inventory could not load. Normal map loads never pay for this scan.
      if (!publicLookup) publicLookup = Promise.all(["waters.json","hotspots.json","predictions.json"].map(function (file) {
        return getJSON("./data/" + file);
      })).then(function (items) {
        var refs = items[0].waters.map(function (w) { return {kind:"water",id:w.id}; })
          .concat(items[1].spots.map(function (h) { return {kind:"hole",id:h.spot_id}; }))
          .concat(Object.keys(items[2].currents).map(function (id) { return {kind:"station",id:id}; }));
        return wanted() && intent.resolve(opening, refs);
      }).catch(function () { return null; });
      publicLookup.then(function (found) { if (found && found.kind === kind && wanted()) resolve(found.id, wanted); });
    }
    if (window.SalishEngineReady) start();
    else window.addEventListener("salish:engine", start, { once: true });
  }
  window.SalishCardState = { restore: restorePublicCard };
  // Without Navigation API, only a plain same-tab Book click with a public
  // card can carry a return entry. Keep the camera in history, never the URL.
  window.addEventListener("click", function (e) {
    var nav = window.navigation;
    if (!activeCardRef || (nav && nav.currentEntry && nav.entries && nav.traverseTo) ||
        e.defaultPrevented || e.button || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    var link = e.target.closest && e.target.closest("a[href]");
    // Compare with the planner's allowlisted destination, never copy the
    // current map's query or hash into the Book address.
    var book = "./book.html?from_map=1";
    if (window.SalishPlan && window.SalishPlan.url) book = window.SalishPlan.url(book);
    if (!link || link.target || link.hasAttribute("download") || location.hash ||
        !book || link.href !== new URL(book, location.href).href) return;
    try {
      var view = returnCamera();
      if (!view || !history.pushState) return;
      var entry = { stMapCamera: view, stMapCard: activeCardRef, stModes: history.state.stModes };
      history.pushState({ stBookMap: entry }, "", link.href);
      e.preventDefault();
      location.reload();
    } catch (err) { /* Keep the native link if the browser refused the entry. */ }
  });
  var cardTrigger = null;
  function openCard(html, lngLat, opts) {
    if (pendingCard && opening && opening.source === "spot" && opts && opts.ref &&
        opts.ref.id === pendingCard.id) opts = Object.assign({},opts,{preserveCamera:false});
    writeCardState(opts && opts.ref);
    if (card.hidden && document.activeElement && document.activeElement !== document.body && !card.contains(document.activeElement)) {
      cardTrigger = document.activeElement;
    }
    openCurrent = null;
    // DESIGN.md §25.2: Recon card on the right replaces Layers; closing it brings Layers back on desktop.
    if (panel && !panel.hidden) {
      if (!phone()) layersReturnAfterCard = true;
      setLayersOpen(false, false);
    }
    // Desktop 60% map rule: if opening right card with left drawer open leaves < 60% map, collapse left drawer.
    if (!phone() && deskHotOpen && bothPanelsUnder60(activeCardW())) {
      setDeskHot(false);
    }
    syncBelowWx();
    if (phone()) setSheet(false); // one bottom sheet at a time on phone
    cardLngLat = lngLat ? maplibregl.LngLat.convert(lngLat) : null;
    placeArea = null;
    if (cardLngLat && activeCardRef && activeCardRef.kind === "place") {
      var selected = activeCardRef, pin = cardLngLat;
      getJSON("./data/places.geojson").then(function (catalog) {
        if (activeCardRef !== selected) return;
        var hit = catalog.features.find(function (f) {
          var p = f.properties, xy = f.geometry.coordinates;
          return p.kind + ":" + p.name === selected.id && Math.abs(pin.lng-xy[0]) < 1e-5 && Math.abs(pin.lat-xy[1]) < 1e-5;
        });
        placeArea = hit && hit.properties.marine_area;
        paintHome();
      }).catch(function () {});
    }
    if (cardLngLat && activeCardRef) paintHome();
    cardSnap = "half";
    mountCardChrome(html);
    card.hidden = false;
    document.body.classList.add("card-open");
    sheet.classList.add("dim");
    requestAnimationFrame(function () { requestAnimationFrame(function () { card.classList.add("open"); }); });
    var sc = card.querySelector(".card-scroll");
    if (sc) sc.scrollTop = 0;
    if (window.SalishSpecies) window.SalishSpecies.render(card); // species.js: "How to fish here" tabs
    if (cardLngLat) { try { window.dispatchEvent(new CustomEvent("salish:card", { detail: { lat: cardLngLat.lat, lon: cardLngLat.lng, el: card } })); } catch (e) { /* old browser */ } } // weather.js
    // Restore the usable viewport too. An unpadded center sits under the
    // half-height card on phones. Leave the visitor's pan and zoom intact.
    if (cardLngLat && opts && opts.preserveCamera) map.setPadding(cardMapPadding());
    else if (cardLngLat) map.easeTo({ center: cardLngLat, zoom: Math.max(map.getZoom(), 10.5), padding: cardMapPadding(), duration: animMs(650) });
    var closeBtn = card.querySelector(".x");
    if (closeBtn && closeBtn.focus && !card.contains(document.activeElement)) closeBtn.focus({ preventScroll: true });
  }
  function closeCard() {
    writeCardState(null);
    var ret = cardTrigger;
    cardTrigger = null;
    openCurrent = null;
    cardLngLat = null;
    placeArea = null;
    paintHome();
    card.classList.remove("open");
    document.body.classList.remove("card-open", "card-resizing");
    document.body.removeAttribute("data-card-snap");
    sheet.classList.remove("dim");
    setTimeout(function () { if (!card.classList.contains("open")) { card.hidden = true; syncPhonePeek(); } }, 260);
    if (!phone() && layersReturnAfterCard) {
      layersReturnAfterCard = false;
      setLayersOpen(true, false);
    } else if (ret && ret.isConnected && ret.focus) {
      ret.focus({ preventScroll: true });
    }
  }
  document.addEventListener("keydown", function (e) {
    if (e.key !== "Escape") return;
    if (!card.hidden) { closeCard(); return; }
    if (panel && !panel.hidden) { setLayersOpen(false, true); btn.focus({ preventScroll: true }); return; }
    if (!phone() && sheet && sheet.classList.contains("desk-open")) { setDeskHot(false); if (hotToggle) hotToggle.focus({ preventScroll: true }); }
  });
  // Hooks for add-on scripts (places.js, hotspots.js): the map, the shared card, padding helper, and a ready event on map load.
  window.SalishMap = map; window.SalishOpenCard = openCard; window.SalishCloseCard = closeCard; window.SalishCardPadding = cardMapPadding;
  // Start with the compact attribution folded on phones (the "i" button opens it).
  map.on("load", function () {
    if (phone()) document.querySelectorAll(".maplibregl-compact-show").forEach(function (el) { el.classList.remove("maplibregl-compact-show"); el.removeAttribute("open"); });
    document.querySelectorAll(".maplibregl-ctrl-attrib a").forEach(function (a) { a.rel = "noopener noreferrer"; });
  });
  // The water picked on Home (?area=, home.js planQuery) is where the map opens and what it names: the places.geojson
  // places that carry that name (Point Defiance: Boathouse, Owen Beach, Boat Launch...), centred, with a named pin.
  // The home water (paintHome, on moveend) then follows. A name no place carries moves nothing (fail closed).
  function areaSlug(search) { var a = new URLSearchParams(search || "").get("area"); return a && /^[a-z0-9-]{2,40}$/.test(a) ? a : null; }
  function areaPlace(slug, gj) {
    var lon = 0, lat = 0, n = 0;
    ((gj && gj.features) || []).forEach(function (f) {
      var s = String((f.properties || {}).name || "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, ""), c = f.geometry && f.geometry.coordinates;
      if (c && (s === slug || s.indexOf(slug + "-") === 0)) { lon += c[0]; lat += c[1]; n++; }
    });
    return n ? { name: slug.split("-").map(function (w) { return w[0].toUpperCase() + w.slice(1); }).join(" "), lon: lon / n, lat: lat / n } : null;
  }
  window.SalishArea = { slug: areaSlug, place: areaPlace };
  (function () {
    var slug = areaSlug(location.search);
    if (!slug) return;
    var moved = !!camera || !!hashView || !!window.SalishOpeningWaypoint; // preserve history, a #map= view, a saved waypoint or a visitor's pan.
    map.on("movestart", function (e) { if (e && e.originalEvent) moved = true; });
    (window.fetchOnce ? window.fetchOnce("./data/places.geojson") : fetch("./data/places.geojson").then(function (r) { return r.json(); })).then(function (gj) {
      if (activeCardRef || (opening && (!intent.current(opening) || opening.request))) return;
      var p = areaPlace(slug, gj);
      if (!p) return;
      var el = document.createElement("div");
      el.className = "st-area-pin";
      el.textContent = p.name;
      if (!moved) map.jumpTo({ center: [p.lon, p.lat], zoom: Math.max(map.getZoom(), 11.5) });
      new maplibregl.Marker({ element: el, anchor: "left" }).setLngLat([p.lon, p.lat]).addTo(map);
      el.setAttribute("aria-label", "Picked on Home: " + p.name); // after addTo: MapLibre labels every marker "Map marker"
    }).catch(function () { /* no places file: the map stays where it opens */ });
  })();

  function currentState(st, now) {
    var ev = st.events, prev = null, next = null, nextSlack = null, nextPeak = null;
    for (var i = 0; i < ev.length; i++) {
      var t = Date.parse(ev[i].time_utc);
      if (t <= now) prev = ev[i];
      else {
        if (!next) next = ev[i];
        if (!nextSlack && ev[i].type === "slack") nextSlack = ev[i];
        if (!nextPeak && ev[i].type !== "slack") nextPeak = ev[i];
      }
    }
    if (!inRange(ev, now, st.series_kt)) return { phase: "none", nextSlack: null, nextPeak: null, upcoming: [], speed: null };
    // Prefer the NOAA 30-min speed series for "right now". Event lists can start
    // after the viewed moment (fetch begins near generation time), and defaulting
    // a missing previous event to slack made cards say "Slack water now" while
    // the next slack was still hours away.
    var speed = covers(st.series_kt, now, now) ? valueAt(st.series_kt, now) : valueAt(currentFromEvents(st.events, now - HOUR, now + HOUR), now);
    var phase = "ebb";
    if (speed != null && isFinite(speed)) {
      if (Math.abs(speed) < 0.15) phase = "slack";
      else phase = speed < 0 ? "ebb" : "flood";
    } else if (prev) {
      if (prev.type === "flood" || prev.type === "ebb") phase = prev.type;
      else if (prev.label === "before flood") phase = "flood";
      else if (prev.label === "before ebb") phase = "ebb";
    } else if (next) {
      if (next.type === "slack") phase = next.label === "before ebb" ? "flood" : "ebb";
      else phase = next.type;
    }
    // Slack = inside a slack's NOAA Table 4 weak-current window (the same window every page shows).
    var activeSlack = inSlackWin(nextSlack, now) ? nextSlack : prev && prev.type === "slack" && inSlackWin(prev, now) ? prev : null;
    if (activeSlack) phase = "slack";
    else if (phase === "slack") phase = speed != null && speed < 0 ? "ebb" : "flood";
    return { phase: phase, nextSlack: nextSlack, nextPeak: nextPeak, speed: speed, activeSlack: activeSlack,
      upcoming: ev.filter(function (e) { return Date.parse(e.time_utc) > now && e.type === "slack"; }).slice(0, 4) };
  }

  function hero(lat, lon, chipClass, chipText, title) {
    return '<div class="hero"><div class="img" style="background-image:url(\'' + heroURL(lat, lon) + '\')"></div><div class="shade"></div>' +
      '<button class="x" aria-label="Close">×</button><span class="pin" aria-hidden="true"></span>' +
      '<div class="title"><span class="chip ' + chipClass + '">' + chipText + "</span><h3>" + esc(title) + "</h3></div></div>";
  }

  function phraseHeadline(parts) {
    return parts.filter(Boolean).map(function (p) {
      return '<span class="big-p">' + esc(p).replace(/(\d(?:\.\d+)?)\s+(kt|ft|mph)\b/gi, "$1&nbsp;$2") + "</span>";
    }).join('<span class="big-sep" aria-hidden="true">·</span>');
  }
  // Slack copy for the station card (AO-029.1 §4.8, GEMINI-GENERAL), every bracket filled from the feed:
  //   active   "Slack water now · 11:38 AM–12:06 PM (~28 min ≤0.5 kt)"
  //            "Exact turn 11:52 AM before ebb · Tacoma Narrows (NOAA)"
  //   upcoming "Next slack 12:52 PM · Window 12:38–1:06 PM (~28 min ≤0.5 kt)"
  //            "Turns to flood · Now ebbing NNE 1.4 kt · Tacoma Narrows (NOAA)"
  // Window = the slack's win_start_utc/win_end_utc, ~N = weak_min, X = predictions.json slack_window.weak_kt
  // (scripts/slack_window.py, NOAA Table 4). A value the feed does not carry is left out, never filled in.
  // A slack on another day than the viewed moment carries its weekday. Returns null with no slack ahead.
  function ptDay(t) { return new Date(clockMs(t)).toLocaleDateString("en-US", { timeZone: "America/Los_Angeles" }); }
  // "12:38–1:06 PM" (one meridiem when both ends share it), "11:38 AM–12:06 PM"; a weekday only when the day changes.
  function spanPT(a, b, now) {
    var da = ptDay(a) !== ptDay(now), db = ptDay(b) !== ptDay(a), sa = pt(a, da), sb = pt(b, db);
    return (!db && sa.slice(-2) === sb.slice(-2) ? sa.slice(0, -3) : sa) + "–" + sb;
  }
  function slackCopy(st, s, now, dir, kt, weakKt) {
    var ev = s.activeSlack || s.nextSlack;
    if (!ev) return null;
    var t = Date.parse(ev.time_utc), w = slackWin(ev);
    var turnAt = pt(t, ptDay(t) !== ptDay(now)), station = st.spot || st.station_name || "";
    var mins = ev.weak_min != null && isFinite(ev.weak_min) ? "~" + Math.round(ev.weak_min) + " min" : "";
    var thr = weakKt != null && isFinite(weakKt) ? "≤" + weakKt + " kt" : "";
    var paren = mins ? " (" + mins + (thr ? " " + thr : "") + ")" : "";
    var lab = ev.label === "before ebb" ? "ebb" : ev.label === "before flood" ? "flood" : "";
    var src = station ? station + " (NOAA)" : "NOAA";
    var line, sub, away = window.SalishTime && !window.SalishTime.live(); // viewing another moment: no "now"
    if (s.activeSlack && w) {
      line = "Slack water" + (away ? "" : " now") + " · " + spanPT(w.a, w.b, now) + paren;
      sub = ["Exact turn " + turnAt + (lab ? " before " + lab : ""), src].join(" · ");
    } else {
      line = "Next slack " + turnAt + (w ? " · Window " + spanPT(w.a, w.b, now) + paren : "");
      var flowNow = s.phase === "flood" || s.phase === "ebb"
        ? (away ? "" : "Now ") + (s.phase === "flood" ? (away ? "Flooding" : "flooding") : (away ? "Ebbing" : "ebbing")) + (dir != null ? " " + compass(dir) : "") + (kt != null ? " " + kt.toFixed(1) + " kt" : "") : "";
      sub = [lab ? "Turns to " + lab : "", flowNow, src].filter(Boolean).join(" · ");
    }
    var pop = w ? "Fishable slack window" + (thr ? " (" + thr + ")" : "") + " calculated from predicted peak current velocity per NOAA Tidal Current Tables Table 4; exact 0.0 kt turn is " + turnAt + "." : "";
    return { line: line, sub: sub, pop: pop };
  }
  function predictionDepth(st) {
    return typeof st.depth_ft === "number" && isFinite(st.depth_ft) ? " at " + st.depth_ft + " ft" : " · depth unavailable";
  }
  function currentCard(id, st) {
    var now = NOW(), s = currentState(st, now);
    if (s.phase === "none") {
      var away0 = window.SalishTime && !window.SalishTime.live();
      var noUrl = "https://tidesandcurrents.noaa.gov/noaacurrents/predictions?id=" + id;
      var body0 = window.SalishState
        ? window.SalishState.box({
            kind: away0 ? "empty" : "error",
            title: "No prediction loaded for this time",
            detail: away0
              ? "NOAA current predictions cover the next 14 days. Pick a nearer day or return to now."
              : "No NOAA current prediction is loaded for this station right now.",
            retryLabel: away0 ? "Back to now" : "",
            link: { href: noUrl, label: "NOAA current predictions ↗" }
          })
        : '<div class="big">No prediction loaded for this time</div>';
      return hero(st.lat, st.lon, "slack", "NO DATA", st.spot) + '<div class="body"><div data-st-nodata="1">' + body0 + "</div>" +
        safetyHTML([{ href: noUrl, label: "NOAA current predictions" }, { href: "https://wdfw.wa.gov/fishing/regulations", label: "WDFW fishing regulations" }]) + "</div>";
    }
    var dir = s.phase === "flood" ? st.flood_dir_deg : s.phase === "ebb" ? st.ebb_dir_deg : null;
    var speed = s.speed != null ? s.speed : (covers(st.series_kt, now, now) ? valueAt(st.series_kt, now) : valueAt(currentFromEvents(st.events, now - HOUR, now + HOUR), now));
    var kt = speed != null && isFinite(speed) ? Math.abs(speed) : null;
    var away = window.SalishTime && !window.SalishTime.live();
    var headParts = [], chip = s.phase, chipText = s.phase.toUpperCase();
    var flowWord = s.phase === "flood" ? "↗ Flooding" : "↘ Ebbing";
    var dirTxt = dir != null ? " toward " + compass(dir) + " (" + Math.round(dir) + "°)" : "";
    if (s.phase === "slack") {
      headParts.push("Slack current" + (away ? "" : " now"));
      if (kt != null) headParts.push(kt.toFixed(1) + " kt");
    } else if (kt != null && kt < WEAK_KT) {
      chip = "slack"; chipText = "NEAR SLACK";
      headParts.push("Near slack");
      headParts.push(flowWord + dirTxt);
      headParts.push(kt.toFixed(1) + " kt");
    } else {
      headParts.push(flowWord + dirTxt);
      if (kt != null) headParts.push(kt.toFixed(1) + " kt");
    }
    var headHTML = phraseHeadline(headParts);
    var sc = slackCopy(st, s, now, dir, kt, predData && predData.slack_window && predData.slack_window.weak_kt);
    var tideNear = nearestTide(st.lat, st.lon), win = "", nt = tideNear && nextTurn(tideNear, now);
    if (nt) {
      // Between NOAA extremes the predicted height moves one way: toward the next high it rises, toward the next low it falls.
      var te = Date.parse(nt.time_utc), tg = tideTag(tideNear.events, nt);
      var tideDir = nt.type === "high" ? "↑ Rising" : "↓ Falling";
      // The height right now is printed only where NOAA publishes one (a 30-minute series covering the moment).
      var curH = tideNear.series_ft && covers(tideNear.series_ft, now, now) ? valueAt(tideNear.series_ft, now) : null;
      var statePrefix = tideDir + (curH != null ? " " + (curH >= 0 ? "+" : "") + curH.toFixed(1) + " ft MLLW · " : " · ");
      var lagNote = "NOAA CO-OPS predictions";
      if (s.nextSlack) {
        var ts = Date.parse(s.nextSlack.time_utc), dm = Math.round(Math.abs(ts - te) / 60000);
        if (dm <= 240) lagNote = (dm < 1 ? "Slack matches tide turn" : "Slack " + dm + " min " + (ts > te ? "after" : "before") + " tide turn") + " · NOAA CO-OPS";
      }
      win = '<div class="slackbox tidewin"><b>Next tide · ' + esc(tideNear.name) + "</b>" +
        "<span>" + esc(statePrefix + (TIDE_WORD[tg] || tg) + " " + nt.height_ft_mllw.toFixed(1) + " ft MLLW at " + pt(te)) + "</span><small>" + esc(lagNote) + "</small></div>";
    }
    var peak = s.nextPeak ? "Strongest next · " + s.nextPeak.speed_kt.toFixed(1) + " kt " + s.nextPeak.type + " at " + pt(s.nextPeak.time_utc) : "";
    return hero(st.lat, st.lon, chip, chipText, st.spot) +
      '<div class="body rb-body"><div class="rb-tier1"><h4 class="rb-tag">Predicted current<span>NOAA CO-OPS' + esc(predictionDepth(st)) + '</span></h4>' +
      '<div class="big">' + headHTML + "</div>" +
      (sc ? '<ul class="rb-now slk"><li><span class="slk-l">' + esc(sc.line) + "</span>" +
        (sc.pop ? '<details class="tkey slk-q"><summary aria-label="Where the slack window comes from">(?)</summary><p>' + esc(sc.pop) + "</p></details>" : "") +
        (sc.sub ? '<small class="slk-s">' + esc(sc.sub) + "</small>" : "") + "</li></ul>" : "") + win + "</div>" +
      '<div class="rb-slot"><h4 class="rb-tag">Current curve<span>Flood / Ebb</span></h4>' +
      '<div class="card-tchart" data-current-chart>' + currentHeroChart(st, now, chartWidthFor("card")) + "</div></div>" +
      '<div class="rb-slot"><h4 class="rb-tag">Wind vs current</h4><section class="chop" data-chop><p class="chop-v">Checking the NWS hourly wind for this spot…</p></section></div>' +
      '<div class="rb-slot"><h4 class="rb-tag">Upcoming slacks</h4><div class="pills">' + s.upcoming.map(function (e) { return '<span class="pill2"><b>' + esc(pt(e.time_utc, true)) + "</b>" + esc(e.label) + "</span>"; }).join("") + "</div>" +
      (peak ? '<p class="sub">' + esc(peak) + "</p>" : "") + "</div>" +
      '<div class="rb-slot"><h4 class="rb-tag">When &amp; go</h4><div class="rb-acts">' +
      '<button type="button" class="rb-btn boat-gpx">Send to my boat</button>' +
      '<a class="rb-link" href="https://wdfw.wa.gov/fishing/regulations" target="_blank" rel="noopener noreferrer">WDFW rules ↗</a>' +
      '<a class="rb-link" href="https://wdfw.wa.gov/fishing/regulations/emergency-rules" target="_blank" rel="noopener noreferrer">Emergency rules ↗</a>' +
      '</div><span class="boat-ok rb-fb" role="status" hidden></span></div>' +
      safetyHTML([
        { href: "https://tidesandcurrents.noaa.gov/noaacurrents/predictions?id=" + id, label: "NOAA current predictions · " + st.station_name },
        { href: "https://tidesandcurrents.noaa.gov/", label: "NOAA tide predictions" },
        { href: "https://wdfw.wa.gov/fishing/regulations", label: "WDFW fishing regulations" },
        { href: "https://www.sportfishingbc.com/threads/halibut-fishing-help.98814/", label: "Halibut and small-swing notes" },
        { href: "https://www.spokesman.com/stories/2007/apr/19/theres-hope-for-getting-a-halibut/", label: "Halibut slack-tide notes" },
        { href: "https://northwestfishingreports.com/Articles/Details/545", label: "Slack-window notes (Fakkema 2014)" },
        { href: "https://www.nwyachting.com/?p=27184", label: "Slack-window notes" }
      ]) + "</div>";
  }

  var currentEls = {}, openCurrent = null, lastSlackId = null, predData = null;
  function paintMarker(id) {
    var st = predData.currents[id], el = currentEls[id], s = currentState(st, NOW());
    var dir = s.phase === "flood" ? st.flood_dir_deg : s.phase === "ebb" ? st.ebb_dir_deg : null;
    // classList, not className: MapLibre's own marker classes must survive (painted after addTo).
    el.classList.remove("flood", "ebb", "slack", "none");
    el.classList.add("mk", s.phase);
    el.setAttribute("aria-label", st.spot + " current station, " + (s.phase === "none" ? "no prediction loaded" : "predicted " + s.phase + predictionDepth(st)));
    el.innerHTML = dir == null ? '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="5" fill="currentColor"/></svg>' : arrow(dir);
  }
  function stationBtn(id, label) {
    return '<button type="button" class="tap-link" data-tap-station="' + esc(id) + '" aria-label="Open ' + esc(label) + ' station card">' + esc(label) + "</button>";
  }
  function paintTideAnswer(tide, now) {
    var el = document.getElementById("tideAnswer");
    if (!el) return;
    if (!tide || tide.status !== "ok" || !inRange(tide.events, now, tide.series_ft)) { el.hidden = true; el.textContent = ""; return; }
    var nt = nextTurn(tide, now);
    if (!nt) { el.hidden = true; el.textContent = ""; return; }
    var te = Date.parse(nt.time_utc), tg = tideTag(tide.events, nt);
    var parts = ["Predicted tide turn " + pt(te) + " · " + (TIDE_WORD[tg] || tg) + " " + nt.height_ft_mllw.toFixed(1) + " ft MLLW"];
    var all = exchanges(tide.events), curEx = all.filter(function (e) { return e.tb >= now && e.t <= te; })[0];
    if (curEx) {
      var sk = swingKind(curEx, all, now);
      if (sk) parts.push(sk + " swing");
    }
    var w = window.SalishWeather && window.SalishWeather.day ? window.SalishWeather.day() : null;
    var windTxt = w && window.SalishWeather && window.SalishWeather.formatWind
      ? window.SalishWeather.formatWind(w)
      : (w && w.wlo != null && (!w.degraded || w.asOf) ? (w.wdir ? w.wdir + " " : "") + (w.wlo === w.whi ? w.wlo : w.wlo + "–" + w.whi) + " kt" + (w.degraded && w.asOf ? " (saved " + w.asOf + ")" : "") : "");
    if (windTxt) parts.push("NWS forecast " + windTxt); // a forecast, never read as part of NOAA's prediction
    el.textContent = parts.join(" · ");
    el.hidden = false;
  }
  function slackRow(id) {
    var st = predData.currents[id], s = currentState(st, NOW());
    lastSlackId = id;
    var el = document.getElementById("slackNow");
    if (!el) return;
    el.innerHTML = stationBtn(id, st.spot) + ": " + esc(s.phase === "none" ? "no prediction loaded" : s.nextSlack ? pt(s.nextSlack.time_utc) + " (" + s.nextSlack.label + ")" : "none soon");
  }
  function nearestCurrent(lat, lon) {
    return stationPair({lat:lat,lon:lon}).current;
  }
  function paintHome() {
    if (!predData && !activeCardRef) return;
    var point = waterPoint(), pair = stationPair(point), near = pair.current;
    var homeEl = document.getElementById("homeWater");
    if (homeEl) homeEl.textContent = point.kind === "water" ? "Freshwater" : "No local current station";
    if (near) {
      if (homeEl) homeEl.innerHTML = stationBtn(near.id, near.st.spot);
      slackRow(near.id);
    } else {
      lastSlackId = null;
      var slack = document.getElementById("slackNow");
      if (slack) slack.textContent = point.kind === "water" ? "Not applicable" : "Unavailable right now";
    }
    showTide(predData, pair);
    showMoon();
    window.SalishHome = { id: near && near.id, name: near && near.st.spot, lat: point.lat, lon: point.lon,
      tide: pair.tide && pair.tide.st.name };
    try { window.dispatchEvent(new CustomEvent("salish:home", { detail: window.SalishHome })); } catch (e) { /* old browser */ }
  }
  function showCurrent(id, preserveCamera) {
    var st = predData && predData.currents && predData.currents[id];
    if (!st || st.status !== "ok") return;
    openCard(currentCard(id, st), [st.lon, st.lat], {
      ref: { kind: "station", id: id }, preserveCamera: preserveCamera === true
    });
    openCurrent = id;
    wireCurrent(id);
  }
  restorePublicCard("station", function (id, wanted) {
    function reopen() {
      if (wanted() && predData && predData.currents && Object.prototype.hasOwnProperty.call(predData.currents, id)) {
        showCurrent(id, true);
      }
    }
    if (predData) reopen();
    else window.addEventListener("salish:predictions", reopen, { once: true });
  });

  // ---- spot card extras: chop state and "Send to my boat" ----
  function angDiff(a, b) { return Math.abs(((a - b) % 360 + 540) % 360 - 180); }
  var chopSeq = 0;
  function fillChop(id) {
    var st = predData && predData.currents[id], box = card.querySelector("[data-chop]");
    if (!st || !box) return;
    var v = box.querySelector(".chop-v"), t = NOW(), my = ++chopSeq, W = window.SalishWeather;
    if (!W || !W.hours) { v.textContent = "Wind forecast not loaded. Check weather.gov/sew or VHF weather before you go."; return; }
    var slow = setTimeout(function () { if (my === chopSeq && box.isConnected && !box.dataset.done) v.textContent = "Still waiting for the NWS hourly wind (weak signal?). Check VHF weather before you go."; }, 3000);
    W.hours(st.lat, st.lon).then(function (r) {
      clearTimeout(slow);
      if (my !== chopSeq || !box.isConnected) return;
      box.dataset.done = "1";
      var h = (r.hours || []).filter(function (x) { return Math.abs(x.t - t) <= 90 * 60000; }).sort(function (a, b) { return Math.abs(a.t - t) - Math.abs(b.t - t); })[0];
      if (!h || h.kt == null || h.dir == null) { v.textContent = "No NWS wind for this hour (the forecast reaches about 7 days)."; return; }
      var s = currentState(st, t), cdir = s.phase === "flood" ? st.flood_dir_deg : s.phase === "ebb" ? st.ebb_dir_deg : null;
      var spd = covers(st.series_kt, t, t) ? valueAt(st.series_kt, t) : valueAt(currentFromEvents(st.events, t - HOUR, t + HOUR), t);
      var kt = spd == null ? null : Math.abs(spd), verdict, cls = "";
      if (s.phase === "slack" || cdir == null) verdict = "Slack: little current, so little tide chop";
      else if (kt != null && kt < 0.3) verdict = "Near slack (" + kt.toFixed(1) + " kt): little current, so little tide chop";
      else if (angDiff(h.dir, cdir) <= 60) { cls = h.kt >= 6 ? "opp" : ""; verdict = h.kt >= 6 ? "Wind against tide: expect steeper, shorter chop" : "Wind against tide, but light (" + h.kt + " kt): little chop"; }
      else if (angDiff((h.dir + 180) % 360, cdir) <= 60) verdict = "Wind with tide: flatter than the wind alone suggests";
      else verdict = "Cross wind: wind and current not opposed";
      var wl = "Wind from " + compass(h.dir) + " (" + Math.round(h.dir) + "°) " + h.kt + " kt" + (h.gust != null ? ", gusts " + h.gust + " kt" : "") + " · NWS " + esc(r.office || "") + " hourly for " + esc(pt(h.t)) + " PT" + (r.degraded && r.asOf ? " (saved " + esc(r.asOf) + ")" : r.updated ? " (updated " + esc(pt(r.updated, true)) + ")" : "");
      var slackAt = inSlackWin(s.nextSlack, t) ? s.nextSlack : (st.events || []).filter(function (e) { return e.type === "slack" && inSlackWin(e, t); })[0];
      var cl = s.phase === "slack" || cdir == null ? "Current: slack" + (slackAt ? " at " + esc(pt(slackAt.time_utc)) + (slackAt.label ? ", " + slackAt.label : "") : " now") + " · NOAA current station" : "Current: " + (s.phase === "flood" ? "flooding" : "ebbing") + " toward " + compass(cdir) + " (" + Math.round(cdir) + "°)" + (kt != null ? " " + kt.toFixed(1) + " kt" : "") + " at " + esc(pt(t)) + " · NOAA prediction";
      box.className = "chop " + cls;
      v.innerHTML = "<b>" + esc(verdict) + "</b><small>" + wl + "</small><small>" + cl + "</small><small>\"Against\" = the wind comes from within ±60° of the way the current runs.</small>";
    }).catch(function () {
      clearTimeout(slow);
      if (my === chopSeq && box.isConnected) v.innerHTML = 'Wind forecast unavailable. Check <a href="https://www.weather.gov/sew/" target="_blank" rel="noopener noreferrer">weather.gov/sew ↗</a> or VHF weather.';
    });
  }
  function gpxDownload(name, lat, lon, desc, file) {
    var x = function (s) { return String(s).replace(/[<>&'"]/g, function (c) { return { "<": "&lt;", ">": "&gt;", "&": "&amp;", "'": "&apos;", '"': "&quot;" }[c]; }); };
    var doc = '<?xml version="1.0" encoding="UTF-8"?>\n<gpx version="1.1" creator="SalishTides" xmlns="http://www.topografix.com/GPX/1/1">\n' +
      '  <wpt lat="' + lat.toFixed(6) + '" lon="' + lon.toFixed(6) + '">\n    <time>' + new Date().toISOString() + "</time>\n    <name>" + x(name) + "</name>\n    <desc>" + x(desc) + "</desc>\n    <sym>Fishing Area</sym>\n  </wpt>\n</gpx>\n";
    var url = URL.createObjectURL(new Blob([doc], { type: "application/gpx+xml" })), a = document.createElement("a");
    a.href = url; a.download = file + ".gpx"; document.body.appendChild(a); a.click(); a.remove();
    setTimeout(function () { URL.revokeObjectURL(url); }, 4000);
  }
  function wireCurrent(id) {
    var st = predData && predData.currents[id], b = card.querySelector(".boat-gpx"), ok = card.querySelector(".boat-ok");
    if (st && b) b.addEventListener("click", function () {
      gpxDownload(st.spot, st.lat, st.lon, "NOAA current station " + st.station_name + " (" + id + "). Planning only — not for navigation.", String(st.spot).replace(/[^A-Za-z0-9 _-]+/g, "").trim().replace(/\s+/g, "-") || id);
      if (ok) { ok.textContent = "✓ GPX saved · planning only"; ok.hidden = false; setTimeout(function () { ok.hidden = true; }, 4000); }
    });
    fillChop(id);
  }

  // ---- markers: small, monochrome, clustered when they would touch on screen ----
  // Currents and wind stations follow their switches and require their own feeds.
  var groups = { currents: { on: true, items: [], cl: [] }, wind: { on: false, items: [], cl: [], obs: null } };
  var CL_PX = 52;
  function recluster() {
    Object.keys(groups).forEach(function (g) {
      var G = groups[g];
      G.cl.forEach(function (m) { m.remove(); }); G.cl = [];
      if (!G.on) { G.items.forEach(function (it) { it.el.style.display = "none"; }); return; }
      var pts = G.items.map(function (it) { var p = map.project(it.ll); return { it: it, x: p.x, y: p.y, used: false }; }), clusters = [];
      pts.forEach(function (p) {
        if (p.used) return;
        var c = [p]; p.used = true;
        pts.forEach(function (q) { if (!q.used && Math.hypot(q.x - p.x, q.y - p.y) < CL_PX) { q.used = true; c.push(q); } });
        clusters.push(c);
      });
      clusters.forEach(function (c) {
        if (c.length === 1) { c[0].it.el.style.display = ""; return; }
        c.forEach(function (p) { p.it.el.style.display = "none"; });
        var lon = 0, lat = 0, b = new maplibregl.LngLatBounds();
        c.forEach(function (p) { lon += p.it.ll[0]; lat += p.it.ll[1]; b.extend(p.it.ll); });
        var el = document.createElement("button");
        el.type = "button"; el.className = "mk cl" + (g === "wind" ? " wind" : "");
        el.textContent = c.length;
        var label = c.length + (g === "wind" ? " wind stations: " : " current stations: ") + c.map(function (p) { return p.it.name; }).join(", ") + ". Zoom in";
        el.addEventListener("click", function (ev) {
          ev.stopPropagation();
          if (map.getZoom() >= 14) { c[0].it.el.click(); return; }
          map.fitBounds(b, { padding: 96, maxZoom: Math.max(map.getZoom() + 2, 11), duration: animMs(600) });
        });
        var m = new maplibregl.Marker({ element: el }).setLngLat([lon / c.length, lat / c.length]).addTo(map);
        el.setAttribute("aria-label", label); // after addTo: MapLibre labels every marker "Map marker"
        G.cl.push(m);
      });
    });
  }
  var reclusterSoon = (function () { var q = 0; return function () { if (!q) q = requestAnimationFrame(function () { q = 0; recluster(); }); }; })();
  map.on("zoomend", reclusterSoon);
  map.on("resize", reclusterSoon);
  function setGroup(g, on) {
    var G = groups[g];
    if (!G) return;
    G.on = !!on;
    if (g === "wind") {
      if (on && !G.items.length && G.obs) mountWind(G.obs);
      if (!on) { G.items.forEach(function (it) { it.marker.remove(); }); G.items = []; }
    }
    markers[g] = G.items.map(function (it) { return it.marker; });
    recluster();
  }
  function addCurrents(pred) {
    if (!pred || !pred.currents) return;
    predData = pred;
    Object.keys(pred.currents).forEach(function (id) {
      var st = pred.currents[id];
      if (!st || st.lat == null || st.lon == null || st.status !== "ok" || !Array.isArray(st.events) || !st.events.length) return;
      var el = currentEls[id] = document.createElement("button");
      el.type = "button";
      el.addEventListener("click", function (ev) { ev.stopPropagation(); showCurrent(id); });
      var m = new maplibregl.Marker({ element: el }).setLngLat([st.lon, st.lat]).addTo(map);
      paintMarker(id); // after addTo: MapLibre labels every marker "Map marker"
      markers.currents.push(m);
      groups.currents.items.push({ ll: [st.lon, st.lat], el: el, marker: m, name: st.spot });
    });
    recluster();
  }

  // Canonical tide source of truth (sheet, Recon Brief cards, launch ramps).
  // What NOAA publishes for a tide station: every station's high and low times and heights, but 30-minute heights for a
  // harmonic station only (Seattle, Port Townsend, Tacoma), not for a subordinate one (Edmonds, Union, Olympia)
  // whose tide NOAA gives as offsets from a reference station. So `h`, the height right now, is NOAA's own only while
  // the 30-minute series covers the moment. Between NOAA's extremes the curve on the charts is a drawn approximation
  // (APPROX; measured against NOAA's heights it runs 0.6 to 0.9 ft off one hour in ten): a height from it is never
  // printed as a reading, and the line says what the tide is doing in NOAA's own extremes instead.
  function tideInfoFor(id, st, nm, t) {
    if (!st || st.status !== "ok" || !inRange(st.events, t, st.series_ft)) return null;
    var h = null;
    if (covers(st.series_ft, t, t)) {
      h = valueAt(st.series_ft, t);
      if (h == null) return null;
    }
    var next = st.events.filter(function (e) { return Date.parse(e.time_utc) > t; })[0] || null,
        prev = st.events.filter(function (e) { return Date.parse(e.time_utc) <= t; }).pop() || null;
    var gen = predData && predData.generated_utc ? Date.parse(predData.generated_utc) : NaN;
    var stale = isFinite(gen) && (Date.now() - gen > 24 * HOUR);
    return {
      id: id, name: st.name || "NOAA", nm: nm, h: h, st: st, next: next, prev: prev,
      nextLabel: next ? TIDE_WORD[tideTag(st.events, next)] : "",
      nextTime: next ? pt(next.time_utc) : "",
      stale: stale, asOf: stale ? pt(gen, true) : "",
      sourceUrl: id ? "https://tidesandcurrents.noaa.gov/noaatidepredictions.html?id=" + encodeURIComponent(id) : ""
    };
  }
  function tideAt(lat, lon, opts) {
    opts = opts || {};
    var ts = (predData && predData.tides) || {};
    if (String(opts.marineArea || "") === "12") return null; // Hood Canal: distinct sill/phase, never borrow Sound stations
    if (!isFinite(lat) || !isFinite(lon)) return null;
    var best = null, maxNm = opts.maxNm != null ? opts.maxNm : Infinity;
    Object.keys(ts).forEach(function (k) {
      var st = ts[k];
      if (!st || st.status !== "ok" || !st.events || st.lat == null || st.lon == null) return;
      var dy = (st.lat - lat) * 60, dx = (st.lon - lon) * 60 * Math.cos(lat * Math.PI / 180), nm = Math.hypot(dx, dy);
      if (nm <= maxNm && (!best || nm < best.nm)) best = { id: k, st: st, nm: nm };
    });
    return best ? tideInfoFor(best.id, best.st, best.nm, opts.timeMs != null ? opts.timeMs : NOW()) : null;
  }
  // The tide between two of NOAA's extremes, in NOAA's own numbers: "Rising to HH 12.5 ft at 3:22 PM".
  function tideTagText(info, e) { return TIDE_WORD[tideTag(info.st.events, e)] || e.type; }
  function tideTurn(info, compact) {
    var n = info.next;
    if (!n) return info.prev ? tideTagText(info, info.prev) + " " + info.prev.height_ft_mllw.toFixed(1) + " ft" : "";
    return (n.type === "high" ? "Rising" : "Falling") + " to " + tideTagText(info, n) + " " + n.height_ft_mllw.toFixed(1) + " ft" +
      (compact ? " " : " at ") + info.nextTime;
  }
  function formatTideNow(info, live) {
    if (!info) return "";
    var isL = live != null ? live : (!window.SalishTime || window.SalishTime.live());
    var note = info.stale && info.asOf ? " (predictions from " + info.asOf + ")" : "";
    if (info.h != null) {
      var nxt = info.next ? " · " + info.nextLabel + " " + info.next.height_ft_mllw.toFixed(1) + " ft at " + info.nextTime : "";
      return info.h.toFixed(1) + " ft MLLW" + (isL ? " now" : "") + nxt + note;
    }
    return tideTurn(info) + note;
  }
  function formatTideCompact(info) {
    if (!info) return "";
    var note = info.stale && info.asOf ? " (predictions from " + info.asOf + ")" : "";
    if (info.h != null) {
      return "Tide · " + info.name + " " + info.h.toFixed(1) + " ft MLLW" + (info.next ? " · " + info.nextLabel + " " + info.nextTime : "") + note;
    }
    return "Tide · " + info.name + " " + tideTurn(info, true) + note;
  }
  // `turn`: the tide between NOAA's extremes in NOAA's own words, for a reader that has no height to compare ("Rising to higher high 12.5 ft at 3:22 PM").
  window.SalishTide = { at: tideAt, formatNow: formatTideNow, formatCompact: formatTideCompact, turn: tideTurn };

  function showTide(pred, homeSt) {
    var pair = homeSt || stationPair(waterPoint());
    var st = pair.current && pair.current.st;
    var t = pair.tide && pair.tide.st, out = document.getElementById("tideNow");
    var lab = document.getElementById("tideLab"), asOfRow = document.getElementById("bootAsOfRow"), asOfEl = document.getElementById("bootAsOf");
    if (lab) lab.textContent = t && t.name ? "Tide · " + t.name : "Tide";
    var predGen = pred && pred.generated_utc ? Date.parse(pred.generated_utc) : NaN;
    var predStale = isFinite(predGen) && (Date.now() - predGen > 24 * HOUR);
    bootStale = predStale;
    if (asOfRow && asOfEl) {
      asOfRow.hidden = !predStale;
      if (predStale) asOfEl.textContent = "Stale predictions · " + pt(predGen, true);
    }
    if (!t || t.status !== "ok") { document.getElementById("tideChart").innerHTML = ""; out.textContent = "Unavailable right now"; paintTideAnswer(null, NOW()); return; }
    var now = NOW();
    if (!inRange(t.events, now, t.series_ft)) { out.textContent = "No prediction loaded for this day"; document.getElementById("tideChart").innerHTML = ""; paintTideAnswer(null, now); return; }
    var info = tideInfoFor(t.id || "", t, 0, now);
    out.textContent = info ? formatTideNow(info) : "Unavailable right now";
    document.getElementById("tideChart").innerHTML = tideChart(t, now, st) + swingsHTML(t, now) + TIDE_KEY;
    paintTideAnswer(t, now);
  }
  function showDefaultSlack(pred) {
    if (lastSlackId) return;
    var now = NOW(), best = null;
    Object.keys((pred && pred.currents) || {}).forEach(function (id) {
      var st = pred.currents[id];
      if (!st || st.status !== "ok") return;
      var s = currentState(st, now);
      if (!s.nextSlack) return;
      var t = Date.parse(s.nextSlack.time_utc);
      if (!best || t < best.t) best = { t: t, st: st, slack: s.nextSlack };
    });
    var el = document.getElementById("slackNow");
    if (!el) return;
    if (!best) { el.textContent = "No upcoming slack in the loaded predictions"; return; }
    el.textContent = best.st.spot + ": " + pt(best.slack.time_utc, true) + (best.slack.label ? " (" + best.slack.label + ")" : "") +
      (bootStale && bootData ? " · as of " + (bootData.as_of || "") : "");
  }

  // ---- wind (markers mount only while Layers > Live wind is on) ----
  function addWind(obs) {
    groups.wind.obs = obs;
    var box = document.querySelector('input[data-layer="wind"]');
    if (box && box.checked) setGroup("wind", true);
  }
  // A wind marker is fresh inside its feed's own window: live_obs.json `stale_after_h` (fetch_live_obs.py), read here exactly as
  // the weather strip reads it (SalishWeather.windStaleMs), so one reading is never fresh on the map and stale in the strip. A
  // feed that states no window is not trusted, and neither is a reading dated after the feed was built. Speeds are whole knots,
  // as on the strip and on Home.
  function mountWind(obs) {
    var winMs = typeof obs.stale_after_h === "number" && isFinite(obs.stale_after_h) && obs.stale_after_h > 0 ? obs.stale_after_h * HOUR : 0;
    var builtMs = Date.parse(obs.generated_utc || "");
    Object.keys(obs.stations || {}).forEach(function (id) {
      var s = obs.stations[id];
      if (s.lat == null || s.lon == null) return;
      var el = document.createElement("button");
      el.type = "button";
      el.className = "mk wind";
      var obsMs = s.observed_utc ? Date.parse(s.observed_utc) : NaN;
      var stale = !isFinite(obsMs) || !(winMs > 0) || Date.now() - obsMs > winMs || (isFinite(builtMs) && obsMs > builtMs);
      var ok = s.status === "ok" && s.wind_kt != null && !stale;
      var kt = Math.round(s.wind_kt), gust = s.gust_kt != null ? Math.round(s.gust_kt) : null;
      if (stale) el.classList.add("none");
      el.innerHTML = ok && s.wind_dir_deg != null ? arrow((s.wind_dir_deg + 180) % 360) : '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="4" fill="#AEB9C5"/></svg>';
      var windHead = ok
        ? phraseHeadline(["From " + compass(s.wind_dir_deg), kt + " kt" + (gust != null ? ", gusts " + gust + " kt" : "")])
        : (stale && isFinite(obsMs) ? "Stale wind reading" : "Wind reading unavailable");
      var body = ok
        ? '<div class="big">' + windHead + "</div>" +
          '<div class="sub">Observed ' + esc(pt(s.observed_utc, true)) + " · " + esc(s.name) + " (" + esc(id) + ")</div>"
        : '<div class="big">' + windHead + "</div>" +
          '<p class="wx-stale-banner" role="status">' + (stale && isFinite(obsMs) ? "Last observed " + esc(pt(s.observed_utc, true)) + " — live wind unavailable · " + esc(s.name) + " (" + esc(id) + ")" : "No live reading · " + esc(s.name) + " (" + esc(id) + ")") + "</p>";
      var html = hero(s.lat, s.lon, "wind", stale ? "STALE" : "WIND", s.name) + '<div class="body">' + body +
        safetyHTML([{ href: "https://www.ndbc.noaa.gov/station_page.php?station=" + id.toLowerCase(), label: "NOAA NDBC · " + s.name + " (" + id + ")" }, { href: "https://wdfw.wa.gov/fishing/regulations", label: "WDFW fishing regulations" }]) + "</div>";
      el.addEventListener("click", function (ev) { ev.stopPropagation(); openCard(html, [s.lon, s.lat]); });
      var m = new maplibregl.Marker({ element: el }).setLngLat([s.lon, s.lat]).addTo(map);
      el.setAttribute("aria-label", s.name + " wind station" + (ok ? ", from " + compass(s.wind_dir_deg) + " " + kt + " kt" + (gust != null ? ", gusts " + gust + " kt" : "") : ", live wind unavailable"));
      groups.wind.items.push({ ll: [s.lon, s.lat], el: el, marker: m, name: s.name });
    });
  }

  // ---- moon (approximate, from the mean synodic month) ----
  function showMoon() {
    var el = document.getElementById("moonNow");
    if (!el) return;
    var syn = 29.530588853, ref = Date.UTC(2000, 0, 6, 18, 14);
    var age = (((NOW() - ref) / 86400000) % syn + syn) % syn;
    var names = ["New moon", "Waxing crescent", "First quarter", "Waxing gibbous", "Full moon", "Waning gibbous", "Last quarter", "Waning crescent"];
    var name = names[Math.floor((age / syn) * 8 + 0.5) % 8];
    var illum = (1 - Math.cos(2 * Math.PI * age / syn)) / 2 * 100;
    el.textContent = name + " · " + illum.toFixed(1) + "% illuminated";
  }
  showMoon();

  // First paint: tiny boot.json only. No live NWS, no large catalogs.
  getJSON("./data/boot.json").then(paintBoot).catch(function () {
    renderAlertsRow([], { boot:true, failed:true });
    markFirstPaint();
  });

  // ---- load data (after first paint so the Right now sheet is not blocked) ----
  function loadMapData() {
    getJSON("./data/live_obs.json").then(addWind).catch(function () {});
    Promise.all([getJSON("./data/predictions.json"),getJSON("./data/marine_areas.geojson").catch(function () {
      return null;
    })]).then(function (data) {
      var pred = data[0];
      stationLookup = window.SalishStationAffinity.build(data[1],pred);
      addCurrents(pred); paintHome();
      window.SalishPredictions = pred;
      try { window.dispatchEvent(new CustomEvent("salish:predictions", { detail: pred })); } catch (e) { /* old browser */ }
    })
      .catch(function () {
        if (bootData && !bootStale) return;
        var tEl = document.getElementById("tideNow"), sEl = document.getElementById("slackNow");
        var rEl = document.getElementById("bootAsOfRow"), aEl = document.getElementById("bootAsOf");
        if (rEl && aEl) { rEl.hidden = false; aEl.textContent = "Offline — live NOAA predictions unavailable"; }
        if (tEl) tEl.textContent = "Unavailable right now — check NOAA CO-OPS";
        if (sEl) sEl.textContent = "Unavailable right now — check NOAA CO-OPS";
        paintTideAnswer(null, NOW());
        window.SalishPredictionsFailed = true; try { window.dispatchEvent(new Event("salish:predictions-failed")); } catch (e) { /* old browser */ } // for the verdict line (verdict.js)
      });
  }
  window.addEventListener("salish:online", function () { if (!predData) loadMapData(); });
  card.addEventListener("click", function (e) {
    var btn = e.target && e.target.closest && e.target.closest("[data-st-nodata] [data-st-retry]");
    if (btn && window.SalishTime && !window.SalishTime.live() && window.SalishTime.set) window.SalishTime.set(null);
  });
  document.addEventListener("click", function (event) {
    var button = event.target.closest && event.target.closest("[data-view-slack]");
    if (button && window.SalishTime && window.SalishTime.set) {
      var ms = Number(button.getAttribute("data-view-slack"));
      if (Number.isFinite(ms)) window.SalishTime.set(new Date(ms));
    }
  });
  window.addEventListener("salish:weather", function (e) {
    var d = (e && e.detail) || (window.SalishWeather && window.SalishWeather.day ? window.SalishWeather.day() : null);
    if (d) renderAlertsRow(d.alerts || [], { failed: !!d.alertsFailed, current: !!d.alertsCurrent, degraded: !!d.degraded, asOf: d.asOf || "" });
    if (!predData) return;
    var tide = stationPair(waterPoint()).tide;
    paintTideAnswer(tide && tide.st, NOW());
  });
  window.addEventListener("salish:engine", function () {
    var start = function () { loadMapData(); };
    if (window.SalishFetch && window.SalishFetch.afterFirstPaint) window.SalishFetch.afterFirstPaint(start);
    else start();
  });
  map.on("moveend", function () { paintHome(); });
  map.on("click", function (e) {
    // Taps on add-on map layers (window.SalishTapLayers) open their own card; don't close it.
    var tl = (window.SalishTapLayers || []).filter(function (l) { return map.getLayer(l); });
    if (tl.length && map.queryRenderedFeatures(e.point, { layers: tl }).length) return;
    if (!card.hidden) closeCard();
  });

  // Time machine: repaint everything that depends on "now" when the viewed moment changes.
  if (window.SalishTime) window.SalishTime.onChange(function () {
    showMoon();
    if (!predData) return;
    Object.keys(currentEls).forEach(paintMarker);
    paintHome();
    if (openCurrent && !card.hidden) {
      var id = openCurrent, st = predData.currents[id], sc = card.querySelector(".card-scroll"), top = sc ? sc.scrollTop : card.scrollTop;
      mountCardChrome(currentCard(id, st));
      wireCurrent(id);
      if (window.SalishSpecies) window.SalishSpecies.render(card);
      try { window.dispatchEvent(new CustomEvent("salish:card", { detail: { lat: st.lat, lon: st.lon, el: card } })); } catch (e) { /* old browser */ }
      var sc2 = card.querySelector(".card-scroll");
      if (sc2) sc2.scrollTop = top;
    }
  });
  // For today.js: open a current station's card, and read a station's state at a moment.
  window.SalishOpenCurrent = showCurrent;
  window.SalishCurrentState = function (id, t) { var st = predData && predData.currents[id]; return st && st.status === "ok" ? currentState(st, t == null ? NOW() : t) : null; };

  var srcLink = document.getElementById("sheetSrcLink"), srcBox = document.getElementById("sheetSources");
  if (srcLink && srcBox) srcLink.addEventListener("click", function (e) { e.preventDefault(); srcBox.open = true; srcBox.scrollIntoView({ block: "nearest" }); });
  document.addEventListener("click", function (e) {
    var a = e.target.closest && e.target.closest("a.src-open");
    if (!a) return;
    e.preventDefault();
    var box = a.parentNode && a.parentNode.nextElementSibling;
    if (box && box.classList.contains("srcbox")) { box.open = true; box.scrollIntoView({ block: "nearest" }); }
  });
  if ("serviceWorker" in navigator) { navigator.serviceWorker.register("./sw.js").catch(function () {}); }
})();
