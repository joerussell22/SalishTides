// SalishTides map: NOAA chart depths over a free base map, NOAA current
// stations with slack times, live NDBC wind, Seattle tides and moon phase.
// Tapping a marker opens a spot card: a zoomed NOAA chart of the area, the
// current right now in words, and a 24-hour chart from NOAA's 30-minute
// predictions. Data files are relative (./data/...) for GitHub Pages.
(function () {
  "use strict";
  var COMPASS = ["N", "NNE", "NE", "ENE", "E", "ESE", "SE", "SSE", "S", "SSW", "SW", "WSW", "W", "WNW", "NW", "NNW"];
  var CHART_EXPORT = "https://gis.charttools.noaa.gov/arcgis/rest/services/MCS/NOAAChartDisplay/MapServer/exts/MaritimeChartService/MapServer/export";
  // Quiet chart (design audit R4): NOAA's ECDIS display categories 1 (base: coastline,
  // depth areas, contours) + 4 (other: soundings) and NOT 2 (standard: traffic lanes,
  // buoys, lights, cable/caution symbols) so the loud pink shipping-lane dashes stay
  // off the water. Depths stay. The service ignores its own Night ColorScheme, so the
  // day chart is darkened in MapLibre instead (see CHART_PAINT).
  var CHART_DP = encodeURIComponent(JSON.stringify({ ECDISParameters: { version: "10.9.1", DynamicParameters: { Parameter: [{ name: "DisplayCategory", value: "1,4" }] } } }));
  var CHART = CHART_EXPORT + "?bbox={bbox-epsg-3857}&bboxSR=3857&imageSR=3857&size=512,512&format=png&transparent=true&f=image&display_params=" + CHART_DP;
  // Dark chart: brightness-min > brightness-max inverts lightness (white water -> near
  // black, black soundings -> light), hue-rotate 180 puts the hues back (blue shallows
  // stay blue), low saturation turns the beige land a neutral dark grey. Opacity is
  // faint when zoomed out (where NOAA swaps between ENC cells of different scale and
  // their water tints meet in a straight line) and full from zoom 10.5, where anglers
  // read soundings, so the edge is a soft step, not a seam. Off in Layers if wanted.
  var CHART_PAINT = { "raster-opacity": ["interpolate", ["linear"], ["zoom"], 8, 0.4, 10.5, 0.85], "raster-brightness-min": 0.84, "raster-brightness-max": 0.07,
    "raster-hue-rotate": 180, "raster-saturation": -0.9, "raster-contrast": -0.15 };
  var SAT = "https://basemap.nationalmap.gov/arcgis/rest/services/USGSImageryOnly/MapServer/tile/{z}/{y}/{x}";
  var markers = { currents: [], wind: [] };
  var HOUR = 3600000, DAY = 86400000;
  // Swipe window (days back / ahead from today) and low-movement ("long stand") rule:
  // 2+ consecutive high↔low swings each under SMALL_SWING_MAX_FT count as a long stand.
  var TIDE_PAST_DAYS = 7;
  var TIDE_FUTURE_DAYS = 14;
  var SMALL_SWING_MAX_FT = 4.0;
  var LONG_STAND_MIN_SWINGS = 2;
  var NOAA_API = "https://api.tidesandcurrents.noaa.gov/api/prod/datagetter";
  // The viewed moment: time.js's SalishTime (the sheet's date/hour scrubber), else real time.
  function NOW() { return window.SalishTime ? window.SalishTime.now() : Date.now(); }

  function esc(s) { return String(s).replace(/[&<>"]/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]; }); }
  function pt(t, withDay) {
    var o = { timeZone: "America/Los_Angeles", hour: "numeric", minute: "2-digit" };
    if (withDay) { o.weekday = "short"; }
    return new Date(t).toLocaleString("en-US", o);
  }
  function short(t) { return pt(t).replace(" ", "").toLowerCase(); }
  function hourLabel(t) { return new Date(t).toLocaleString("en-US", { timeZone: "America/Los_Angeles", hour: "numeric" }).replace(" ", "").toLowerCase(); }
  function compass(deg) { return deg == null ? "" : COMPASS[Math.round(deg / 22.5) % 16]; }
  function inWords(ms) {
    var m = Math.max(0, Math.round(ms / 60000)), h = Math.floor(m / 60);
    return h ? h + " h " + (m % 60) + " min" : m + " min";
  }
  function arrow(deg) {
    return '<svg viewBox="0 0 24 24" style="transform:rotate(' + deg + 'deg)"><path d="M12 2 19 20 12 16 5 20Z" fill="#fff"/></svg>';
  }
  function getJSON(url) {
    return fetch(url, { cache: "no-store" }).then(function (r) { if (!r.ok) throw new Error("HTTP " + r.status); return r.json(); });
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
  // Text in the charts is 12 px at the card's width (viewBox 340 ≈ the card), and
  // every label sits in its own row or is dropped if it would overlap another
  // (design audit R4: no label under the "now" dot, none on the curve).
  function textW(s, fs) { return String(s).length * (fs || 12) * 0.6 + 2; }
  function placer(W, X0) {
    var boxes = [];
    X0 = X0 || 0;
    function free(b) { for (var i = 0; i < boxes.length; i++) { var o = boxes[i]; if (b.l < o.r && b.r > o.l && b.t < o.b && b.b > o.t) return false; } return true; }
    var put = function (x, y, s, anc, fs) {
      var w = textW(s, fs), h = (fs || 12) + 2, a = anc === "end" ? x - w : anc === "start" ? x : x - w / 2;
      if (a < X0) { a = X0; anc = "start"; x = X0; } else if (a + w > W) { a = W - w; anc = "end"; x = W; }
      var b = { l: a, r: a + w, t: y - h + 2, b: y + 2 };
      if (!free(b)) return null;
      boxes.push(b);
      return { x: x, anc: anc };
    };
    // Reserve a whole box (multi-line labels); false if it would overlap.
    put.box = function (l, r, t, b) { var bx = { l: l, r: r, t: t, b: b }; if (!free(bx)) return false; boxes.push(bx); return true; };
    return put;
  }
  // Slack windows (±1 h around each NOAA slack). Two slacks whose in-between peak
  // stays under 0.5 kt (NOAA event speed and the 30-min series) merge into one
  // "long slack" window: the current never really gets going.
  var WEAK_KT = 0.5;
  function slackWindows(events, series, from, to) {
    var sl = events.filter(function (e) { return e.type === "slack"; }), out = [], cur = null;
    for (var i = 0; i < sl.length; i++) {
      var t = Date.parse(sl[i].time_utc);
      if (t < from - 30 * HOUR || t > to + 30 * HOUR) continue;
      if (cur) {
        var a = Date.parse(cur.last.time_utc), pk = null;
        events.forEach(function (e) { var te = Date.parse(e.time_utc); if (e.type !== "slack" && te > a && te < t && (!pk || e.speed_kt > pk.kt)) pk = { kt: e.speed_kt, type: e.type, t: te }; });
        (series || []).forEach(function (p) { var tp = Date.parse(p[0]); if (tp > a && tp < t && (!pk || Math.abs(p[1]) > pk.kt)) pk = { kt: Math.abs(p[1]), type: p[1] < 0 ? "ebb" : "flood", t: tp }; });
        if (pk && pk.kt < WEAK_KT) { cur.b = t + HOUR; cur.last = sl[i]; cur.n++; if (!cur.peak || pk.kt > cur.peak.kt) cur.peak = pk; continue; }
        out.push(cur);
      }
      cur = { a: t - HOUR, b: t + HOUR, first: sl[i], last: sl[i], n: 1, peak: null };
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
    '<p class="src">NOAA CO-OPS, tide types and datums (MLLW, MHHW): <a href="https://tidesandcurrents.noaa.gov/" target="_blank" rel="noopener">tidesandcurrents.noaa.gov</a></p></details>';
  // Nearest NOAA tide station to a current station (the overlay and the slack-vs-tide line).
  function nearestTideEntry(lat, lon) {
    var best = null, ts = (predData && predData.tides) || {};
    Object.keys(ts).forEach(function (k) {
      var t = ts[k]; if (!t || t.status !== "ok" || !t.events) return;
      var dy = t.lat - lat, dx = (t.lon - lon) * Math.cos(lat * Math.PI / 180), d = dx * dx + dy * dy;
      if (!best || d < best.d) best = { d: d, id: k, t: t };
    });
    return best;
  }
  function nearestTide(lat, lon) { var e = nearestTideEntry(lat, lon); return e && e.t; }

  // ---- Pacific calendar day helpers + SalishTime sync (-7d .. +14d) ----
  function ptParts(ms) {
    if (window.SalishTime && window.SalishTime.pt) return window.SalishTime.pt(ms);
    var d = new Date(ms);
    return { y: d.getFullYear(), m: d.getMonth() + 1, d: d.getDate(), h: d.getHours(), mi: d.getMinutes() };
  }
  function fromPT(y, m, d, h, mi) {
    if (window.SalishTime && window.SalishTime.fromPT) return window.SalishTime.fromPT(y, m, d, h, mi);
    return new Date(y, m - 1, d, h || 0, mi || 0).getTime();
  }
  function dayKeyNum(ms) { var p = ptParts(ms); return Date.UTC(p.y, p.m - 1, p.d); }
  function dayOffset(ms) { return Math.round((dayKeyNum(ms) - dayKeyNum(Date.now())) / DAY); }
  function stepTideDay(delta) {
    if (!window.SalishTime) return false;
    var cur = NOW(), off = dayOffset(cur), nextOff = Math.max(-TIDE_PAST_DAYS, Math.min(TIDE_FUTURE_DAYS, off + delta));
    if (nextOff === off) return false;
    if (nextOff === 0) { window.SalishTime.set(null); return true; }
    var pCur = ptParts(cur);
    var t0 = fromPT(ptParts(Date.now()).y, ptParts(Date.now()).m, ptParts(Date.now()).d, 12, 0);
    var pDst = ptParts(t0 + nextOff * DAY);
    window.SalishTime.set(fromPT(pDst.y, pDst.m, pDst.d, pCur.h, pCur.mi));
    return true;
  }
  function dayStripInfo(ms) {
    var off = dayOffset(ms), live = !window.SalishTime || window.SalishTime.live();
    var shortDate = new Date(ms).toLocaleString("en-US", { timeZone: "America/Los_Angeles", weekday: "short", month: "short", day: "numeric" });
    var primary = off === 0 ? "Today · " + shortDate : off === -1 ? "Yesterday · " + shortDate : off === 1 ? "Tomorrow · " + shortDate : shortDate;
    var rel = off === 0 ? (live ? "Live now" : pt(ms)) : (off > 0 ? "+" + off : "−" + Math.abs(off)) + (Math.abs(off) === 1 ? " day" : " days") + " · " + pt(ms);
    return { offset: off, live: live, primary: primary, secondary: rel, canPrev: off > -TIDE_PAST_DAYS, canNext: off < TIDE_FUTURE_DAYS };
  }

  // ---- NOAA CO-OPS CORS backfill when viewing days outside the initial predictions.json window ----
  var backfillState = {};
  function noaaFmtUTC(ms) {
    var d = new Date(ms), pad = function (n) { return (n < 10 ? "0" : "") + n; };
    return d.getUTCFullYear() + pad(d.getUTCMonth() + 1) + pad(d.getUTCDate()) + " " + pad(d.getUTCHours()) + ":" + pad(d.getUTCMinutes());
  }
  function parseNoaaUTC(s) { return String(s || "").replace(" ", "T") + ":00Z"; }
  function mergeEvents(existing, incoming) {
    var map = {}, out = [];
    (existing || []).concat(incoming || []).forEach(function (e) { if (e && e.time_utc) map[e.time_utc] = e; });
    Object.keys(map).sort().forEach(function (k) { out.push(map[k]); });
    return out;
  }
  function needsBackfill(st, targetMs) {
    if (!st || st.status !== "ok") return false;
    var ev = st.events || [];
    if (!ev.length) return true;
    var first = Date.parse(ev[0].time_utc), last = Date.parse(ev[ev.length - 1].time_utc);
    return targetMs - 12 * HOUR < first || targetMs + 26 * HOUR > last;
  }
  function ensureStationRange(kind, id, st, targetMs) {
    if (!id || !st || !needsBackfill(st, targetMs)) return;
    var off = dayOffset(targetMs);
    if (off < -TIDE_PAST_DAYS - 1 || off > TIDE_FUTURE_DAYS + 1) return;
    var key = kind + ":" + id;
    if (backfillState[key]) return;
    backfillState[key] = "loading";
    var begin = noaaFmtUTC(Date.now() - (TIDE_PAST_DAYS + 1) * DAY);
    var hours = 24 * (TIDE_PAST_DAYS + TIDE_FUTURE_DAYS + 3);
    var qs = kind === "tides"
      ? "station=" + encodeURIComponent(id) + "&product=predictions&begin_date=" + encodeURIComponent(begin) + "&range=" + hours + "&datum=MLLW&interval=hilo&units=english&time_zone=gmt&format=json&application=SalishTides"
      : "station=" + encodeURIComponent(id) + "&product=currents_predictions&begin_date=" + encodeURIComponent(begin) + "&range=" + hours + "&interval=MAX_SLACK&units=english&time_zone=gmt&format=json&application=SalishTides";
    fetch(NOAA_API + "?" + qs).then(function (r) { if (!r.ok) throw new Error("HTTP " + r.status); return r.json(); }).then(function (data) {
      if (!data || data.error) throw new Error("NOAA error");
      if (kind === "tides") {
        var evs = (data.predictions || []).map(function (p) {
          return { time_utc: parseNoaaUTC(p.t), type: p.type === "H" ? "high" : "low", height_ft_mllw: parseFloat(p.v) };
        });
        st.events = mergeEvents(st.events, evs);
        if (typeof WeakMap === "function") tagCache = new WeakMap();
      } else {
        var cps = (data.current_predictions && data.current_predictions.cp) || [];
        var cevs = cps.map(function (cp, i) {
          var tp = String(cp.Type || "").toLowerCase(), ev = { time_utc: parseNoaaUTC(cp.Time), type: tp, speed_kt: Math.abs(parseFloat(cp.Velocity_Major)) };
          if (tp === "slack") {
            var nxt = null;
            for (var j = i + 1; j < cps.length; j++) { var nt = String(cps[j].Type || "").toLowerCase(); if (nt !== "slack") { nxt = nt; break; } }
            ev.label = nxt === "flood" ? "before flood" : nxt === "ebb" ? "before ebb" : "slack";
          }
          return ev;
        });
        st.events = mergeEvents(st.events, cevs);
      }
      backfillState[key] = "done";
      if (predData) repaintTimeViews();
    }).catch(function () {
      backfillState[key] = "err";
      if (predData) repaintTimeViews();
    });
  }

  // ---- low-movement ("long stand") stretches + extensible sourced notes hook ----
  // Detects contiguous runs of >= LONG_STAND_MIN_SWINGS consecutive high↔low swings
  // where every swing is under SMALL_SWING_MAX_FT (e.g. HH -> HL -> LH with < 4 ft each).
  function findLongStands(events) {
    var ex = exchanges(events || []), out = [], run = [];
    function flush() {
      if (run.length >= LONG_STAND_MIN_SWINGS) {
        var turnsList = [run[0].a].concat(run.map(function (r) { return r.b; }));
        var hs = turnsList.map(function (e) { return e.height_ft_mllw; });
        out.push({
          startMs: run[0].t,
          endMs: run[run.length - 1].tb,
          hours: (run[run.length - 1].tb - run[0].t) / HOUR,
          swings: run.slice(),
          turns: turnsList,
          minFt: Math.min.apply(null, hs),
          maxFt: Math.max.apply(null, hs),
          spanFt: Math.max.apply(null, hs) - Math.min.apply(null, hs)
        });
      }
      run = [];
    }
    for (var i = 0; i < ex.length; i++) {
      if (ex[i].ft < SMALL_SWING_MAX_FT) run.push(ex[i]);
      else flush();
    }
    flush();
    return out;
  }
  function fmtHours(h) {
    var r = Math.round(h * 2) / 2;
    return (r % 1 === 0 ? String(Math.round(r)) : r.toFixed(1)) + " h";
  }
  // Validated-factors hook for GEMINI-IDE-3 (WA creel data analysis).
  // Fail-closed: no fishing claims or guide/forum quotes are shown on the chart.
  // A "why it matters" line renders ONLY if GEMINI-IDE-3 supplies a validated
  // long_stand factor that explicitly passed (passed === true or status === "passed").
  var validatedStandFactors = [];
  function parseValidatedFactors(payload) {
    var raw = Array.isArray(payload) ? payload : (payload && Array.isArray(payload.factors) ? payload.factors : payload ? [payload] : []);
    return raw.filter(function (f) {
      if (!f || typeof f !== "object") return false;
      var key = String(f.id || f.factor || f.applies_to || "").toLowerCase();
      if (key !== "long_stand" && key !== "long-stand") return false;
      var passed = f.passed === true || String(f.status || "").toLowerCase() === "passed";
      var txt = String(f.summary || f.text || "").trim();
      return passed && !!txt;
    }).map(function (f) {
      return {
        id: String(f.id || f.factor || "long_stand"),
        text: String(f.summary || f.text).trim(),
        source: f.source ? String(f.source).trim() : "",
        url: /^https?:\/\//i.test(String(f.url || "")) ? String(f.url) : ""
      };
    });
  }
  window.SalishTideStandFactors = {
    list: function () { return validatedStandFactors.slice(); },
    load: function (payload) {
      validatedStandFactors = parseValidatedFactors(payload);
      if (predData) repaintTimeViews();
      return validatedStandFactors.length;
    },
    clear: function () {
      validatedStandFactors = [];
      if (predData) repaintTimeViews();
    }
  };
  window.SalishTideStand = {
    find: findLongStands,
    SMALL_SWING_MAX_FT: SMALL_SWING_MAX_FT,
    LONG_STAND_MIN_SWINGS: LONG_STAND_MIN_SWINGS,
    TIDE_PAST_DAYS: TIDE_PAST_DAYS,
    TIDE_FUTURE_DAYS: TIDE_FUTURE_DAYS
  };
  function standBoxHTML(stands, events) {
    if (!stands || !stands.length) return "";
    var s = stands[0];
    var hTxt = fmtHours(s.hours);
    var spanTxt = s.spanFt.toFixed(1) + " ft";
    var seq = s.turns.map(function (e) { return tideTag(events, e) + " " + e.height_ft_mllw.toFixed(1) + " ft"; }).join(" → ");
    var why = validatedStandFactors.length
      ? '<ul class="standbox-notes">' + validatedStandFactors.map(function (f) {
        var src = f.url ? ' <span class="standbox-src">— <a href="' + esc(f.url) + '" target="_blank" rel="noopener">' + esc(f.source || "Source") + "</a></span>"
          : f.source ? ' <span class="standbox-src">— ' + esc(f.source) + "</span>" : "";
        return "<li><b>Why it matters (WA creel):</b> " + esc(f.text) + src + "</li>";
      }).join("") + "</ul>"
      : "";
    return '<div class="standbox" role="note">' +
      '<p class="standbox-h">Long stand · ' + esc(spanTxt) + " over " + esc(hTxt) + " · low water movement</p>" +
      '<p class="standbox-sub">' + esc(pt(s.startMs) + " – " + pt(s.endMs)) + " · " + s.swings.length + " consecutive swings under " + SMALL_SWING_MAX_FT + " ft (" + esc(seq) + ") · NOAA CO-OPS predictions.</p>" +
      why + "</div>";
  }

  // ---- the spot card / sheet chart: a fisherman's TIDE chart ----
  // Tide height in ft above MLLW at the nearest NOAA tide station, a labelled ft axis and
  // a thin 0 ft (MLLW) line. Dots only at the peaks and valleys: the tide turns and stands
  // there (slack water), each tagged HH/LH/HL/LL + height + time. Soft bands ±1 h around
  // each turn are the slack windows (SLACK_SRC); the next / current one is brighter and
  // matches the "Next slack window" box. Consecutive small swings (< SMALL_SWING_MAX_FT)
  // are shaded as a "Long stand · low water movement" stretch. The swing in ft sits
  // mid-segment between turns. Swipe left/right, drag, or use ‹ › / arrow keys across -7..+14 days.
  var SLACK_SRC = 'About an hour either side of the turn is the classic window, especially for bottomfish and halibut (' +
    '<a href="https://northwestfishingreports.com/Articles/Details/545" target="_blank" rel="noopener">Northwest Fishing Reports, Fakkema 2014</a>; ' +
    '<a href="https://www.nwyachting.com/?p=27184" target="_blank" rel="noopener">Northwest Yachting</a>).';
  function turns(tide, from, to) {
    return (tide.events || []).filter(function (e) { var t = Date.parse(e.time_utc); return (e.type === "high" || e.type === "low") && t >= from && t <= to; });
  }
  // The first high/low whose ±1 h slack window has not closed yet.
  function nextTurn(tide, now) { return turns(tide, now - HOUR, Infinity)[0] || null; }
  function tideHeroChart(tide, now, name, stationId) {
    var W = 340, H = 296, L = 38, R = 8, T = 36, B = 56;
    var t0 = now - 2 * HOUR, t1 = now + 22 * HOUR;
    var day = dayStripInfo(now);
    if (stationId && needsBackfill(tide, now)) ensureStationRange("tides", stationId, tide, now);
    var head = '<p class="chart-h"><b>Tide (ft)</b><span class="tk">' + esc(name) + " · MLLW</span></p>";
    var nav = '<div class="tchart-nav" role="group" aria-label="Change tide chart day">' +
      '<button type="button" class="tchart-btn" data-tide-step="-1" aria-label="Previous day"' + (day.canPrev ? "" : " disabled") + ">‹</button>" +
      '<div class="tchart-day" aria-live="polite"><b>' + esc(day.primary) + "</b><span>" + esc(day.secondary) + "</span></div>" +
      '<button type="button" class="tchart-now' + (day.live ? " live" : "") + '" data-tide-now="1" aria-label="Jump to now">Now</button>' +
      '<button type="button" class="tchart-btn" data-tide-step="1" aria-label="Next day"' + (day.canNext ? "" : " disabled") + ">›</button>" +
      "</div>";
    var series = tide.series_ft || [], approx = !covers(series, t0, t1);
    if (approx) series = tideFromEvents(tide.events, t0, t1);
    var pts = window24(series, t0, t1).filter(function (p) { return p[0] > t0 && p[0] < t1; });
    var v0 = valueAt(series, t0), v1 = valueAt(series, t1);
    if (v0 != null) pts.unshift([t0, v0]);
    if (v1 != null) pts.push([t1, v1]);
    if (pts.length < 3) {
      var stKey = stationId ? backfillState["tides:" + stationId] : null;
      var msg = stKey === "loading" ? "Loading NOAA tides for " + esc(day.primary) + "…" : "No NOAA tide prediction loaded for " + esc(day.primary) + ".";
      return '<div class="tchart-wrap" data-tide-chart>' + head + nav +
        '<div class="tchart-stage" tabindex="0" role="region" aria-label="' + esc(name) + ' tide chart for ' + esc(day.primary) + '. Swipe left or right or use arrow keys to change days.">' +
        '<p class="tchart-empty">' + msg + "</p></div></div>";
    }
    var pb = H - B, vs = pts.map(function (p) { return p[1]; });
    var lo = Math.min(0, Math.min.apply(null, vs)), hi = Math.max.apply(null, vs);
    if (hi - lo < 4) hi = lo + 4;
    var tT = T + 34, tB = pb - 36;
    var x = function (t) { return L + (t - t0) / (t1 - t0) * (W - L - R); };
    var y = function (v) { return tB - (v - lo) / (hi - lo) * (tB - tT); };
    var xy = pts.map(function (p) { return [x(p[0]), y(p[1])]; });
    var line = xy.map(function (p, i) { return (i ? "L" : "M") + p[0].toFixed(1) + " " + p[1].toFixed(1); }).join("");
    // Does the curve pass through a text box? (labels never sit on the curve)
    function onCurve(l, r, tp, bt) {
      for (var i = 1; i < xy.length; i++) {
        var a = xy[i - 1], b = xy[i];
        if (b[0] < l || a[0] > r) continue;
        for (var k = 0; k <= 4; k++) { var px = a[0] + (b[0] - a[0]) * k / 4, py = a[1] + (b[1] - a[1]) * k / 4; if (px >= l && px <= r && py >= tp - 2 && py <= bt + 2) return true; }
      }
      return false;
    }
    var put = placer(W, L), txt = "", grid = "", dots = "", bands = "", standsSvg = "", rowTop = 14, rowStand = 30, rowTick = H - 6;
    var nx = x(now), nv = valueAt(series, now), nowWord = window.SalishTime && !window.SalishTime.live() ? "viewing" : "now";
    var p0 = put(nx, rowTop, nowWord, "middle");
    if (p0) txt += '<text x="' + p0.x.toFixed(1) + '" y="' + rowTop + '" class="nowlab" style="text-anchor:' + p0.anc + '">' + nowWord + "</text>";
    // ft axis: 0, 4, 8, 12 ft (2 ft steps on small ranges); 0 ft = MLLW
    var step = hi - lo >= 9 ? 4 : 2;
    for (var v = Math.ceil(lo / step) * step; v <= hi + 0.01; v += step) {
      var gy = y(v).toFixed(1);
      grid += '<line x1="' + L + '" x2="' + (W - R) + '" y1="' + gy + '" y2="' + gy + '" class="' + (v === 0 ? "mllw" : "grid") + '"/>';
      txt += '<text x="' + (L - 6) + '" y="' + (+gy + 4).toFixed(1) + '" class="yax">' + v + " ft</text>";
    }
    // Long-stand stretches (2+ consecutive swings < SMALL_SWING_MAX_FT): shaded softly behind slack bands.
    var visStands = findLongStands(tide.events).filter(function (s) { return s.endMs > t0 + 30 * 60000 && s.startMs < t1 - 30 * 60000; });
    visStands.forEach(function (s) {
      var a = Math.max(x(s.startMs), L), b = Math.min(x(s.endMs), W - R);
      if (b - a < 8) return;
      standsSvg += '<rect x="' + a.toFixed(1) + '" y="' + T + '" width="' + (b - a).toFixed(1) + '" height="' + (pb - T) + '" rx="6" class="standband"/>' +
        '<line x1="' + (a + 3).toFixed(1) + '" x2="' + (b - 3).toFixed(1) + '" y1="' + (T + 1) + '" y2="' + (T + 1) + '" class="standcap"/>';
      if (b - a >= 36) {
        var hTxt = fmtHours(s.hours), fullLbl = "Long stand · " + s.spanFt.toFixed(1) + " ft over " + hTxt, shortLbl = "Long stand · " + hTxt;
        var ps = put((a + b) / 2, rowStand, fullLbl, "middle", 12), chosen = fullLbl;
        if (!ps) { ps = put((a + b) / 2, rowStand, shortLbl, "middle", 12); chosen = shortLbl; }
        if (ps) txt += '<text x="' + ps.x.toFixed(1) + '" y="' + rowStand + '" class="standlab" style="text-anchor:' + ps.anc + '">' + esc(chosen) + "</text>";
      }
    });
    // slack windows: ±1 h around every high and low
    var tv = turns(tide, t0 - 10 * HOUR, t1 + 10 * HOUR), nt = nextTurn(tide, now);
    tv.forEach(function (e) {
      var te = Date.parse(e.time_utc), a = Math.max(x(te - HOUR), L), b = Math.min(x(te + HOUR), W - R);
      if (b > a) bands += '<rect x="' + a.toFixed(1) + '" y="' + T + '" width="' + (b - a).toFixed(1) + '" height="' + (pb - T) + '" rx="6" class="slackwin' + (nt && nt.time_utc === e.time_utc ? " next" : "") + '"/>';
    });
    // dots + two-line tags at the turns: "HH 12.3 ft" over "5:13a" (above highs, below lows)
    tv.filter(function (e) { var t = Date.parse(e.time_utc); return t >= t0 + 10 * 60000 && t <= t1 - 10 * 60000; }).forEach(function (e) {
      var cx = x(Date.parse(e.time_utc)), cy = y(e.height_ft_mllw), up = e.type === "high";
      var l1 = tideTag(tide.events, e) + " " + e.height_ft_mllw.toFixed(1) + " ft", l2 = short(e.time_utc), w = Math.max(textW(l1), textW(l2));
      dots += '<circle cx="' + cx.toFixed(1) + '" cy="' + cy.toFixed(1) + '" r="4" class="turndot"/>';
      var y1 = up ? cy - 23 : cy + 20, y2 = up ? cy - 8 : cy + 35;
      var tries = [cx - w / 2, cx + 6, cx - 6 - w, nx + 5, nx - 5 - w];
      for (var k = 0; k < tries.length; k++) {
        var l = Math.min(Math.max(tries[k], L), W - w), r = l + w, tp = y1 - 12, bt = y2 + 2;
        if (nx > l - 3 && nx < r + 3) continue;
        if (onCurve(l, r, tp, bt) || !put.box(l, r, tp, bt)) continue;
        txt += '<text x="' + (l + w / 2).toFixed(1) + '" y="' + y1.toFixed(1) + '" class="turnlab">' + esc(l1) + "</text>" +
          '<text x="' + (l + w / 2).toFixed(1) + '" y="' + y2.toFixed(1) + '" class="turntime">' + esc(l2) + "</text>";
        break;
      }
    });
    // swing in ft between consecutive turns: a row under the plot, centred under the middle of
    // each falling/rising segment (a second, staggered row if two would touch). Colour = the
    // Small/Big swing rule (swingKind, SWING_SRC), the same as the Tide swings rows.
    var all = exchanges(tide.events), rowSw = [pb + 15, pb + 31];
    for (var i = 1; i < tv.length; i++) {
      var a = tv[i - 1], b = tv[i], ta = Date.parse(a.time_utc), tb = Date.parse(b.time_utc), tm = (ta + tb) / 2;
      if (tm < t0 + 30 * 60000 || tm > t1 - 30 * 60000) continue;
      var ft = Math.abs(b.height_ft_mllw - a.height_ft_mllw), rise = b.height_ft_mllw > a.height_ft_mllw;
      var kind = swingKind({ ft: ft }, all, now), sw = (rise ? "↑ " : "↓ ") + ft.toFixed(1) + " ft", mx = Math.min(Math.max(x(tm), L + textW(sw) / 2), W - 8 - textW(sw) / 2);
      for (var q = 0; q < rowSw.length; q++) {
        var ps = put(mx, rowSw[q], sw + " ", "middle"); // one space of air between neighbours
        if (!ps) continue;
        txt += '<text x="' + ps.x.toFixed(1) + '" y="' + rowSw[q] + '" class="swlab' + (kind ? " " + kind : "") + '" style="text-anchor:' + ps.anc + '">' + esc(sw) + "</text>";
        break;
      }
    }
    for (var h = Math.ceil(t0 / (6 * HOUR)) * 6 * HOUR; h <= t1; h += 6 * HOUR) {
      var hl = hourLabel(h), ph = put(x(h), rowTick, hl, "middle");
      if (ph) txt += '<text x="' + ph.x.toFixed(1) + '" y="' + rowTick + '" class="tick" style="text-anchor:' + ph.anc + '">' + hl + "</text>";
    }
    var legend = '<p class="tlegend"><i aria-hidden="true"></i><span>Slack window: ±1 h around each high and low, where the tide turns and stands. The brighter band is the next one. ↑↓ = swing in ft between turns (<b class="lg-s">small</b> · <b class="lg-b">big</b>). Swipe chart or use ‹ › for ' + TIDE_PAST_DAYS + " days back to " + TIDE_FUTURE_DAYS + " days ahead.</span></p>";
    var standNote = standBoxHTML(visStands, tide.events);
    return '<div class="tchart-wrap" data-tide-chart>' + head + nav +
      '<div class="tchart-stage" tabindex="0" role="region" aria-label="' + esc(name) + ' tide height in feet above MLLW for ' + esc(day.primary) + '. Swipe left or right or use arrow keys to change days.">' +
      '<svg class="chart tchart" viewBox="0 0 ' + W + " " + H + '" role="img" aria-label="' + esc(name) + ' tide height in feet above MLLW for ' + esc(day.primary) + ', with slack windows an hour either side of each high and low">' +
      standsSvg + bands + grid + '<path d="' + line + '" class="curve tide"/>' + dots +
      '<line x1="' + nx.toFixed(1) + '" x2="' + nx.toFixed(1) + '" y1="' + T + '" y2="' + pb + '" class="nowline"/>' +
      (nv != null ? '<circle cx="' + nx.toFixed(1) + '" cy="' + y(nv).toFixed(1) + '" r="5" class="nowdot"/>' : "") + txt + "</svg></div>" +
      standNote + legend + (approx ? APPROX : "") + "</div>";
  }

  // ---- interactive wiring for every rendered swipeable tide chart ----
  var restoreChartFocus = null;
  function wireTideCharts(root) {
    if (!root) return;
    Array.prototype.forEach.call(root.querySelectorAll("[data-tide-chart]"), function (wrap) {
      if (wrap._tw) return;
      wrap._tw = true;
      var stage = wrap.querySelector(".tchart-stage"), svg = wrap.querySelector(".tchart");
      wrap.addEventListener("click", function (e) {
        var stepBtn = e.target.closest("[data-tide-step]");
        if (stepBtn && !stepBtn.disabled) { stepTideDay(+stepBtn.getAttribute("data-tide-step")); return; }
        var nowBtn = e.target.closest("[data-tide-now]");
        if (nowBtn && window.SalishTime) window.SalishTime.set(null);
      });
      if (!stage) return;
      stage.addEventListener("keydown", function (e) {
        if (e.key === "ArrowLeft") { e.preventDefault(); restoreChartFocus = root.id || "card"; stepTideDay(-1); }
        else if (e.key === "ArrowRight") { e.preventDefault(); restoreChartFocus = root.id || "card"; stepTideDay(1); }
        else if (e.key === "Home" || e.key === "0") { e.preventDefault(); restoreChartFocus = root.id || "card"; if (window.SalishTime) window.SalishTime.set(null); }
      });
      var drag = null;
      stage.addEventListener("pointerdown", function (e) {
        if (e.pointerType === "mouse" && e.button !== 0) return;
        drag = { id: e.pointerId, x: e.clientX, y: e.clientY, t: Date.now(), on: false, dx: 0 };
      });
      stage.addEventListener("pointermove", function (e) {
        if (!drag || e.pointerId !== drag.id) return;
        var dx = e.clientX - drag.x, dy = e.clientY - drag.y;
        if (!drag.on) {
          if (Math.abs(dx) < 10) return;
          if (Math.abs(dy) > Math.abs(dx)) { drag = null; return; }
          drag.on = true;
          stage.classList.add("dragging");
          try { stage.setPointerCapture(e.pointerId); } catch (err) { /* synthetic event */ }
        }
        e.preventDefault();
        var off = dayOffset(NOW());
        var blocked = (dx > 0 && off <= -TIDE_PAST_DAYS) || (dx < 0 && off >= TIDE_FUTURE_DAYS);
        drag.dx = blocked ? dx * 0.22 : Math.max(-110, Math.min(110, dx));
        if (svg) svg.style.transform = "translateX(" + drag.dx.toFixed(1) + "px)";
      });
      function finishDrag(e) {
        if (!drag || (e && e.pointerId !== drag.id)) return;
        var d = drag; drag = null;
        stage.classList.remove("dragging");
        if (!d.on) return;
        var dt = Date.now() - d.t, stepped = false;
        if (Math.abs(d.dx) >= 40 || (Math.abs(d.dx) >= 22 && dt < 240)) {
          stepped = stepTideDay(d.dx < 0 ? 1 : -1);
        }
        if (!stepped && svg) svg.style.transform = "";
      }
      stage.addEventListener("pointerup", finishDrag);
      stage.addEventListener("pointercancel", finishDrag);
    });
    if (restoreChartFocus && (root.id === restoreChartFocus || (restoreChartFocus === "card" && root === card))) {
      restoreChartFocus = null;
      var st = root.querySelector(".tchart-stage");
      if (st) st.focus({ preventScroll: true });
    }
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
  // One line under the current chart: next slack vs the nearest high/low at the tide station.
  function slackVsTide(st, tide, now) {
    var sl = st.events.filter(function (e) { return e.type === "slack" && Date.parse(e.time_utc) > now; })[0];
    var base = "Slack current (the current stops) often lags the high/low tide in the Sound";
    if (!sl || !tide) return '<p class="slackcmp">' + base + ". NOAA CO-OPS predictions.</p>";
    var ts = Date.parse(sl.time_utc), ex = null;
    tide.events.forEach(function (e) { if (e.type !== "high" && e.type !== "low") return; var d = Math.abs(Date.parse(e.time_utc) - ts); if (d <= 4 * HOUR && (!ex || d < ex.d)) ex = { d: d, e: e }; });
    if (!ex) return '<p class="slackcmp">' + base + ". NOAA CO-OPS predictions.</p>";
    var m = Math.round(ex.d / 60000), tag = tideTag(tide.events, ex.e), te = Date.parse(ex.e.time_utc);
    var gap = m < 1 ? "same minute" : m + " min " + (ts > te ? "after" : "before") + " the " + (TIDE_WORD[tag] || ex.e.type);
    return '<p class="slackcmp">' + base + "; here: slack current <b>" + esc(pt(sl.time_utc)) + "</b> vs " + esc(tide.name) + " " + esc(TIDE_WORD[tag]) + " (" + tag + ") <b>" + esc(pt(te)) + "</b> · " + esc(gap) +
      ". NOAA CO-OPS predictions.</p>";
  }

  function tideChart(t, now, stationId) { return tideHeroChart(t, now, t.name || "Seattle", stationId || "9447130"); }

  // ---- tide swing size (Seattle prediction): range of each high↔low exchange ----
  // Small = bottom third of the next 7 days' exchanges, or under 4 ft; big = over 10 ft.
  // Angler guidance, not a NOAA product; the source line says so.
  var SWING_SRC = "Small exchanges give a longer fishable window (angler consensus, " +
    '<a href="https://www.sportfishingbc.com/threads/halibut-fishing-help.98814/" target="_blank" rel="noopener">sportfishingbc.com/threads/halibut-fishing-help.98814</a>); ' +
    "slack is the classic halibut window (Spokesman-Review/Jambo's).";
  function exchanges(events) {
    var ev = events.filter(function (e) { return e.type === "high" || e.type === "low"; }), out = [];
    for (var i = 1; i < ev.length; i++) out.push({ a: ev[i - 1], b: ev[i], t: Date.parse(ev[i - 1].time_utc), tb: Date.parse(ev[i].time_utc), ft: Math.abs(ev[i].height_ft_mllw - ev[i - 1].height_ft_mllw) });
    return out;
  }
  function swingKind(ex, all, now) {
    var wk = all.filter(function (e) { return e.t >= now - 6 * HOUR && e.t <= now + 7 * 24 * HOUR; }).map(function (e) { return e.ft; }).sort(function (a, b) { return a - b; });
    var third = wk.length >= 3 ? wk[Math.floor((wk.length - 1) / 3)] : 0;
    if (ex.ft > 10) return "big";
    if (ex.ft < SMALL_SWING_MAX_FT || (wk.length >= 3 && ex.ft <= third)) return "small";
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
    var notes = (kinds.small ? "<p><b>Small swing</b> — softer current, longer fishable window (good for halibut/bottomfish).</p>" : "") +
      (kinds.big ? "<p><b>Big swing</b> — strong current, short slack.</p>" : "");
    return '<div class="swings"><p class="sw-h">Tide swings · Seattle</p><ul>' + rows + "</ul>" + notes + '<p class="sw-src">' + SWING_SRC + "</p></div>";
  }

  // ---- zoomed USGS satellite picture for the spot card (about 12 x 6 km) ----
  function heroURL(lat, lon) {
    var X = lon * 20037508.34 / 180, Y = Math.log(Math.tan((90 + lat) * Math.PI / 360)) * 6378137;
    var hw = 6000, hh = 3000;
    return "https://basemap.nationalmap.gov/arcgis/rest/services/USGSImageryOnly/MapServer/export?bbox=" +
      [X - hw, Y - hh, X + hw, Y + hh].map(Math.round).join(",") + "&bboxSR=3857&imageSR=3857&size=800,400&format=jpg&f=image";
  }

  // ---- map ----
  var map = new maplibregl.Map({
    container: "map",
    style: "https://tiles.openfreemap.org/styles/dark", // keyless, free; quieted further in quietBase()
    center: [-122.48, 47.78],
    zoom: 9.2,
    minZoom: 6,
    maxZoom: 17,
    attributionControl: { compact: true, customAttribution: "Depth: NOAA OCS BlueTopo · Nautical chart (opt-in): NOAA ENC · Imagery: USGS · Data: NOAA CO-OPS, NDBC" }
  });
  map.addControl(new maplibregl.NavigationControl({ showCompass: true }), "bottom-right");
  map.addControl(new maplibregl.GeolocateControl({ positionOptions: { enableHighAccuracy: true }, trackUserLocation: true }), "bottom-right");
  map.addControl(new maplibregl.ScaleControl({ unit: "nautical" }), "bottom-left");

  // Dark, quiet base (DESIGN.md map surface rules): app-palette water and land, and
  // no road names, suburbs, villages or one-way arrows on top of the chart.
  function quietBase() {
    var set = function (id, k, v) { if (map.getLayer(id)) { try { map.setPaintProperty(id, k, v); } catch (e) { /* style changed */ } } };
    set("background", "background-color", "#10151B");
    set("water", "fill-color", "#0C1822");
    ["highway_name_other", "highway_name_motorway", "road_oneway", "road_oneway_opposite", "place_other", "place_suburb", "place_village", "aeroway-taxiway", "landcover_wood"].forEach(function (id) {
      if (map.getLayer(id)) map.setLayoutProperty(id, "visibility", "none");
    });
    // Roads and rail: present but faint, so the water reads first.
    (map.getStyle().layers || []).forEach(function (l) {
      if (l.type === "line" && /^(highway|railway|road|aeroway)/.test(l.id)) { try { map.setPaintProperty(l.id, "line-opacity", 0.3); } catch (e) { /* skip */ } }
    });
        ["place_town", "place_city", "place_city_large", "water_name"].forEach(function (id) { set(id, "text-color", "#7F8B97"); set(id, "text-halo-color", "rgba(10,14,19,.85)"); });
  }
  // The dark style's wood fill points at a sprite pattern it doesn't ship: give it a blank one.
  map.on("styleimagemissing", function (e) {
    if (e && e.id && !map.hasImage(e.id)) map.addImage(e.id, { width: 1, height: 1, data: new Uint8Array(4) });
  });
  map.on("load", function () {
    quietBase();
    map.addSource("sat", { type: "raster", tiles: [SAT], tileSize: 256, maxzoom: 16, attribution: "USGS The National Map" });
    map.addLayer({ id: "sat", type: "raster", source: "sat", layout: { visibility: "none" } });
    map.addSource("chart", { type: "raster", tiles: [CHART], tileSize: 512, attribution: "NOAA Office of Coast Survey" });
    // Nautical chart is opt-in (Joe, Dec 23 2026): off at first load, Layers > "Nautical chart (NOAA)".
    var chartBox = document.querySelector('input[data-layer="chart"]');
    map.addLayer({ id: "chart", type: "raster", source: "chart", paint: CHART_PAINT, layout: { visibility: chartBox && chartBox.checked ? "visible" : "none" } });
    if (window.SalishDepth) window.SalishDepth.add(map); // depth.js: depth bands + 30 ft contours
  });

  // ---- layers panel ----
  var btn = document.getElementById("layersBtn"), panel = document.getElementById("layers");
  btn.addEventListener("click", function () {
    var open = panel.hidden; panel.hidden = !open; btn.setAttribute("aria-expanded", String(open));
  });
  document.querySelectorAll('input[name="base"]').forEach(function (r) {
    r.addEventListener("change", function () {
      if (map.getLayer("sat")) map.setLayoutProperty("sat", "visibility", r.value === "sat" && r.checked ? "visible" : "none");
    });
  });
  document.querySelectorAll("input[data-layer]").forEach(function (c) {
    c.addEventListener("change", function () {
      var id = c.getAttribute("data-layer");
      if (id === "bands") { if (window.SalishDepth) window.SalishDepth.setVisible(c.checked); return; }
      if (id === "depth") { if (window.SalishDepth && window.SalishDepth.setDepth) window.SalishDepth.setDepth(c.checked); return; }
      if (id === "chart") { if (map.getLayer("chart")) map.setLayoutProperty("chart", "visibility", c.checked ? "visible" : "none"); return; }
      setGroup(id, c.checked);
    });
  });

  // ---- spot card ----
  var card = document.getElementById("card"), sheet = document.getElementById("sheet");

  // ---- bottom sheet (phones): rests as a peek ("What's hot" + day picker),
  // tap the grip or drag up to open, drag down to close. Desktop: side panel.
  var grip = document.getElementById("sheetGrip"), sheetDrag = null, sheetMoved = false;
  function phone() { return window.innerWidth < 900; }
  function peekPx() { return parseFloat(getComputedStyle(document.documentElement).getPropertyValue("--peek")) || 240; }
  function setSheet(open) {
    if (!sheet) return;
    sheet.classList.toggle("open", !!open);
    sheet.style.transform = "";
    if (!open) sheet.scrollTop = 0;
    if (grip) { grip.setAttribute("aria-expanded", String(!!open)); grip.setAttribute("aria-label", open ? "Show less" : "Show more"); }
  }
  // Peek = the slim grip + ONE row (the activity pills in .sheet-head): the map keeps
  // well over 70% of a phone screen. Day strip, hour slider and cards are one swipe up.
  function measurePeek() {
    if (!sheet || !phone()) return;
    var head = sheet.querySelector(".sheet-head"), r = sheet.getBoundingClientRect();
    // discover.js's one-line empty-state hint (only when nothing is in view) shows in the peek too.
    var hint = head && head.nextElementSibling && head.nextElementSibling.classList.contains("de") && !head.nextElementSibling.hidden ? head.nextElementSibling : null;
    var want = head ? (hint || head).getBoundingClientRect().bottom - r.top + sheet.scrollTop + 4 : 96;
    var px = Math.round(Math.max(64, Math.min(window.innerHeight * 0.26, want)));
    document.documentElement.style.setProperty("--peek", px + "px");
  }
  if (sheet) {
    if (grip) grip.addEventListener("click", function () { if (sheetMoved) { sheetMoved = false; return; } setSheet(!sheet.classList.contains("open")); });
    sheet.addEventListener("pointerdown", function (e) {
      if (!phone() || (e.pointerType === "mouse" && e.button !== 0)) return;
      var onGrip = !!e.target.closest(".grip"), open = sheet.classList.contains("open");
      if (!onGrip && (open || e.target.closest("input,select,textarea"))) return; // open: content scrolls; drag by the grip
      sheetDrag = { id: e.pointerId, x: e.clientX, y: e.clientY, open: open, h: sheet.offsetHeight, peek: peekPx(), on: false, dy: 0 };
    });
    window.addEventListener("pointermove", function (e) {
      var d = sheetDrag;
      if (!d || e.pointerId !== d.id) return;
      var dy = e.clientY - d.y;
      if (!d.on) {
        if (Math.abs(dy) < 8 || Math.abs(dy) < Math.abs(e.clientX - d.x)) return;
        d.on = true; sheet.classList.add("dragging");
      }
      var max = d.h - d.peek, y = Math.max(0, Math.min(max, (d.open ? 0 : max) + dy));
      d.dy = dy;
      sheet.style.transform = "translateY(" + y + "px)";
    });
    var endDrag = function (e) {
      var d = sheetDrag;
      if (!d || e.pointerId !== d.id) return;
      sheetDrag = null;
      if (!d.on) return;
      sheet.classList.remove("dragging");
      sheetMoved = true; setTimeout(function () { sheetMoved = false; }, 0); // swallow the click that ends a drag
      var max = d.h - d.peek, y = (d.open ? 0 : max) + d.dy;
      setSheet(d.dy < -40 ? true : d.dy > 40 ? false : y < max / 2);
    };
    window.addEventListener("pointerup", endDrag);
    window.addEventListener("pointercancel", endDrag);
    sheet.addEventListener("click", function (e) { if (sheetMoved && !e.target.closest(".grip")) { e.stopPropagation(); e.preventDefault(); } }, true);
    window.addEventListener("resize", measurePeek);
    window.addEventListener("load", measurePeek);
    window.addEventListener("salish:time", function () { requestAnimationFrame(measurePeek); });
    if (window.ResizeObserver) new ResizeObserver(function () { measurePeek(); }).observe(sheet);
    if (window.MutationObserver) new MutationObserver(function () { requestAnimationFrame(measurePeek); }).observe(sheet, { subtree: true, attributes: true, attributeFilter: ["hidden"] });
    requestAnimationFrame(measurePeek);
  }
  window.SalishSheet = { open: function () { setSheet(true); }, close: function () { setSheet(false); }, isOpen: function () { return !!(sheet && sheet.classList.contains("open")); }, measure: measurePeek };

  function openCard(html, lngLat) {
    openCurrent = null;
    if (phone()) setSheet(false); // the card covers the bottom; come back to the peek
    card.innerHTML = html;
    card.hidden = false;
    sheet.classList.add("dim");
    requestAnimationFrame(function () { requestAnimationFrame(function () { card.classList.add("open"); }); });
    card.querySelector(".x").addEventListener("click", closeCard);
    wireTideCharts(card);
    if (window.SalishSpecies) window.SalishSpecies.render(card); // species.js: "How to fish here" tabs
    if (lngLat) { var ll = maplibregl.LngLat.convert(lngLat); try { window.dispatchEvent(new CustomEvent("salish:card", { detail: { lat: ll.lat, lon: ll.lng, el: card } })); } catch (e) { /* old browser */ } } // weather.js
    if (lngLat) map.easeTo({ center: lngLat, zoom: Math.max(map.getZoom(), 10.5), offset: [0, -150], duration: 700 });
  }
  function closeCard() {
    openCurrent = null;
    card.classList.remove("open");
    sheet.classList.remove("dim");
    setTimeout(function () { card.hidden = true; }, 260);
  }
  document.addEventListener("keydown", function (e) { if (e.key === "Escape" && !card.hidden) closeCard(); });
  // Hooks for add-on scripts (places.js): the map, the shared card, and a ready event on map load.
  window.SalishMap = map; window.SalishOpenCard = openCard; window.SalishCloseCard = closeCard;
  // Start with the compact attribution folded on phones (the "i" button opens it).
  map.on("load", function () { if (phone()) document.querySelectorAll(".maplibregl-compact-show").forEach(function (el) { el.classList.remove("maplibregl-compact-show"); el.removeAttribute("open"); }); });
  map.on("load", function () { window.SalishReady = true; window.dispatchEvent(new Event("salish:ready")); });

  function currentState(st, now) {
    var ev = st.events, prev = null, nextSlack = null, nextPeak = null;
    for (var i = 0; i < ev.length; i++) {
      var t = Date.parse(ev[i].time_utc);
      if (t <= now) prev = ev[i];
      else {
        if (!nextSlack && ev[i].type === "slack") nextSlack = ev[i];
        if (!nextPeak && ev[i].type !== "slack") nextPeak = ev[i];
      }
    }
    var phase = "slack";
    if (!inRange(ev, now, st.series_kt)) return { phase: "none", nextSlack: null, nextPeak: null, upcoming: [] };
    if (prev) {
      if (prev.type === "flood" || prev.type === "ebb") phase = prev.type;
      else if (prev.label === "before flood") phase = "flood";
      else if (prev.label === "before ebb") phase = "ebb";
    }
    if (nextSlack && Date.parse(nextSlack.time_utc) - now < 20 * 60000) phase = "slack";
    return { phase: phase, nextSlack: nextSlack, nextPeak: nextPeak,
      upcoming: ev.filter(function (e) { return Date.parse(e.time_utc) > now && e.type === "slack"; }).slice(0, 4) };
  }

  function hero(lat, lon, chipClass, chipText, title) {
    return '<div class="hero"><div class="img" style="background-image:url(\'' + heroURL(lat, lon) + '\')"></div><div class="shade"></div>' +
      '<button class="x" aria-label="Close">×</button><span class="pin" aria-hidden="true"></span>' +
      '<div class="title"><span class="chip ' + chipClass + '">' + chipText + "</span><h3>" + esc(title) + "</h3></div></div>";
  }

  function currentCard(id, st) {
    var now = NOW(), s = currentState(st, now);
    var tideEntry = nearestTideEntry(st.lat, st.lon), tideNear = tideEntry && tideEntry.t, tideId = tideEntry && tideEntry.id;
    if (s.phase === "none") {
      ensureStationRange("currents", id, st, now);
      var cKey = backfillState["currents:" + id];
      var msg = cKey === "loading" ? "Loading NOAA predictions for this day…" : "No current prediction loaded for this time";
      return hero(st.lat, st.lon, "slack", cKey === "loading" ? "LOADING" : "NO DATA", st.spot) + '<div class="body"><div class="big">' + msg + "</div>" +
        '<div class="sub">Swipe the tide chart across ' + TIDE_PAST_DAYS + " days back to " + TIDE_FUTURE_DAYS + " days ahead, or tap Now.</div>" +
        (tideNear ? tideHeroChart(tideNear, now, tideNear.name + " tide", tideId) + TIDE_KEY : "") +
        '<p class="src">NOAA prediction, ' + esc(st.station_name) + '. <a href="https://tidesandcurrents.noaa.gov/noaacurrents/predictions?id=' + esc(id) + '" target="_blank" rel="noopener">NOAA predictions</a></p></div>';
    }
    var dir = s.phase === "flood" ? st.flood_dir_deg : s.phase === "ebb" ? st.ebb_dir_deg : null;
    var speed = covers(st.series_kt, now, now) ? valueAt(st.series_kt, now) : valueAt(currentFromEvents(st.events, now - HOUR, now + HOUR), now);
    var head = s.phase === "slack" ? "Slack water" + (window.SalishTime && !window.SalishTime.live() ? "" : " now") :
      (s.phase === "flood" ? "Flooding" : "Ebbing") + " toward " + compass(dir) + (speed != null ? " · " + Math.abs(speed).toFixed(1) + " kt" : "");
    var sub = s.nextSlack ? "Slack current in " + inWords(Date.parse(s.nextSlack.time_utc) - now) + " · " + pt(s.nextSlack.time_utc) + ", " + s.nextSlack.label : "";
    // Slack window = ±1 h around the next high/low at the nearest tide station: the same band
    // the chart draws brighter (tideHeroChart / nextTurn).
    var win = "", nt = tideNear && nextTurn(tideNear, now);
    if (nt) {
      var te = Date.parse(nt.time_utc), away = window.SalishTime && !window.SalishTime.live(), inWin = now >= te - HOUR && now <= te + HOUR, tg = tideTag(tideNear.events, nt);
      win = '<div class="slackbox' + (inWin ? " live" : "") + '"><b>' + (inWin ? "In the slack window" + (away ? "" : " now") : "Next slack window") + "</b>" +
        "<span>" + esc(pt(te - HOUR) + " – " + pt(te + HOUR)) + "</span><small>" + esc(tg + " " + nt.height_ft_mllw.toFixed(1) + " ft at " + pt(te) + " (" + tideNear.name + " tide, " + TIDE_WORD[tg] + "): the tide turns and stands. ") +
        SLACK_SRC + "</small></div>";
    }
    var peak = s.nextPeak ? "Strongest next: " + s.nextPeak.speed_kt.toFixed(1) + " kt " + s.nextPeak.type + " at " + pt(s.nextPeak.time_utc) : "";
    return hero(st.lat, st.lon, s.phase, s.phase.toUpperCase(), st.spot) +
      '<div class="body"><div class="big">' + esc(head) + "</div>" + (sub ? '<div class="sub">' + esc(sub) + "</div>" : "") +
      (tideNear ? tideHeroChart(tideNear, now, tideNear.name + " tide", tideId) : "") + currentLine(st, now) + slackVsTide(st, tideNear, now) + TIDE_KEY +
      win +
      '<section class="chop" data-chop><p class="chop-h">Chop · wind vs current</p><p class="chop-v">Checking the NWS hourly wind for this spot…</p></section>' +
      swingsHTML(predData && predData.tides && predData.tides["9447130"], now) +
      '<div class="pills">' + s.upcoming.map(function (e) { return '<span class="pill2"><b>' + esc(pt(e.time_utc, true)) + "</b>" + esc(e.label) + "</span>"; }).join("") + "</div>" +
      (peak ? '<div class="sub">' + esc(peak) + "</div>" : "") +
      '<div class="boatrow"><button type="button" class="boat-gpx">Send to my boat</button><span class="boat-ok" role="status" hidden></span></div>' +
      '<p class="src">NOAA prediction, ' + esc(st.station_name) + (st.depth_ft ? ", " + Math.round(st.depth_ft) + " ft" : "") + '. Picture: USGS imagery. <a href="https://tidesandcurrents.noaa.gov/noaacurrents/predictions?id=' + esc(id) + '" target="_blank" rel="noopener">Source</a></p></div>';
  }

  var currentEls = {}, openCurrent = null, lastSlackId = null, predData = null;
  function paintMarker(id) {
    var st = predData.currents[id], el = currentEls[id], s = currentState(st, NOW());
    var dir = s.phase === "flood" ? st.flood_dir_deg : s.phase === "ebb" ? st.ebb_dir_deg : null;
    // classList, not className: MapLibre's own marker classes must survive (painted after addTo).
    el.classList.remove("flood", "ebb", "slack", "none");
    el.classList.add("mk", s.phase);
    el.setAttribute("aria-label", st.spot + " current station, " + (s.phase === "none" ? "no prediction loaded" : s.phase));
    el.innerHTML = dir == null ? '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="5" fill="#fff"/></svg>' : arrow(dir);
  }
  function slackRow(id) {
    var st = predData.currents[id], s = currentState(st, NOW());
    lastSlackId = id;
    document.getElementById("slackNow").textContent = st.spot + ": " + (s.phase === "none" ? "no prediction loaded" : s.nextSlack ? pt(s.nextSlack.time_utc, true) + " (" + s.nextSlack.label + ")" : "none soon");
  }
  function showCurrent(id) {
    var st = predData && predData.currents[id];
    if (!st || st.status !== "ok") return;
    openCard(currentCard(id, st), [st.lon, st.lat]);
    openCurrent = id;
    slackRow(id);
    wireCurrent(id);
  }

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
      var wl = "Wind from " + compass(h.dir) + " (" + Math.round(h.dir) + "°) " + h.kt + " kt" + (h.gust != null ? ", gusts " + h.gust : "") + " · NWS " + esc(r.office || "") + " hourly for " + esc(pt(h.t)) + " PT" + (r.updated ? " (updated " + esc(pt(r.updated, true)) + ")" : "");
      var cl = s.phase === "slack" || cdir == null ? "Current: slack around " + esc(pt(t)) : "Current: " + (s.phase === "flood" ? "flooding" : "ebbing") + " toward " + compass(cdir) + " (" + Math.round(cdir) + "°)" + (kt != null ? " " + kt.toFixed(1) + " kt" : "") + " at " + esc(pt(t)) + " · NOAA prediction";
      box.className = "chop " + cls;
      v.innerHTML = "<b>" + esc(verdict) + "</b><small>" + wl + "</small><small>" + cl + "</small><small>\"Against\" = the wind comes from within ±60° of the way the current runs.</small>";
    }).catch(function () {
      clearTimeout(slow);
      if (my === chopSeq && box.isConnected) v.innerHTML = 'Wind forecast unavailable. Check <a href="https://www.weather.gov/sew/" target="_blank" rel="noopener">weather.gov/sew</a> or VHF weather.';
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
      gpxDownload(st.spot, st.lat, st.lon, "NOAA current station " + st.station_name + " (" + id + "). Planning only, not navigation.", String(st.spot).replace(/[^A-Za-z0-9 _-]+/g, "").trim().replace(/\s+/g, "-") || id);
      if (ok) { ok.textContent = "✓ GPX saved · planning only"; ok.hidden = false; setTimeout(function () { ok.hidden = true; }, 4000); }
    });
    fillChop(id);
  }

  // ---- markers: small, monochrome, clustered when they would touch on screen ----
  // groups.currents is on by default; wind markers are only mounted while Live wind is on.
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
          map.fitBounds(b, { padding: 96, maxZoom: Math.max(map.getZoom() + 2, 11), duration: 600 });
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
    predData = pred;
    Object.keys(pred.currents || {}).forEach(function (id) {
      var st = pred.currents[id];
      if (st.lat == null || st.status !== "ok") return;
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

  function showTide(pred) {
    var t = (pred.tides || {})["9447130"], out = document.getElementById("tideNow"), box = document.getElementById("tideChart");
    if (!t || t.status !== "ok") { out.textContent = "Unavailable right now"; return; }
    var now = NOW(), off = dayOffset(now), next = t.events.filter(function (e) { return Date.parse(e.time_utc) > now; })[0];
    if (!inRange(t.events, now, t.series_ft)) {
      if (off >= -TIDE_PAST_DAYS && off <= TIDE_FUTURE_DAYS) {
        ensureStationRange("tides", "9447130", t, now);
        out.textContent = backfillState["tides:9447130"] === "loading" ? "Loading NOAA tides…" : "No prediction loaded for this day";
        box.innerHTML = tideChart(t, now, "9447130") + TIDE_KEY;
        wireTideCharts(box);
        return;
      }
      out.textContent = "No prediction loaded for this day"; box.innerHTML = ""; return;
    }
    var h = covers(t.series_ft, now, now) ? valueAt(t.series_ft, now) : valueAt(tideFromEvents(t.events, now - HOUR, now + HOUR), now);
    out.textContent = (h != null ? h.toFixed(1) + " ft" + (window.SalishTime && !window.SalishTime.live() ? "" : " now") : "") + (next ? (h != null ? " · " : "") + TIDE_WORD[tideTag(t.events, next)] + " " + next.height_ft_mllw.toFixed(1) + " ft at " + pt(next.time_utc) : "");
    box.innerHTML = tideChart(t, now, "9447130") + swingsHTML(t, now) + TIDE_KEY;
    wireTideCharts(box);
  }

  // ---- wind (markers mount only while Layers > Live wind is on) ----
  function addWind(obs) {
    groups.wind.obs = obs;
    var box = document.querySelector('input[data-layer="wind"]');
    if (box && box.checked) setGroup("wind", true);
  }
  function mountWind(obs) {
    Object.keys(obs.stations || {}).forEach(function (id) {
      var s = obs.stations[id];
      if (s.lat == null || s.lon == null) return;
      var el = document.createElement("button");
      el.type = "button";
      el.className = "mk wind";
      var ok = s.status === "ok" && s.wind_kt != null;
      el.innerHTML = ok && s.wind_dir_deg != null ? arrow((s.wind_dir_deg + 180) % 360) : '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="4" fill="#AEB9C5"/></svg>';
      var html = hero(s.lat, s.lon, "wind", "WIND", s.name) +
        '<div class="body"><div class="big">' + (ok ? "From " + compass(s.wind_dir_deg) + " · " + s.wind_kt + " kt" + (s.gust_kt != null ? ", gusts " + s.gust_kt : "") : "Reading unavailable right now") + "</div>" +
        (ok ? '<div class="sub">Observed ' + esc(pt(s.observed_utc, true)) + " PT</div>" : "") +
        '<p class="src">NOAA NDBC observation. Picture: USGS imagery. <a href="https://www.ndbc.noaa.gov/station_page.php?station=' + esc(id.toLowerCase()) + '" target="_blank" rel="noopener">Source</a></p></div>';
      el.addEventListener("click", function (ev) { ev.stopPropagation(); openCard(html, [s.lon, s.lat]); });
      var m = new maplibregl.Marker({ element: el }).setLngLat([s.lon, s.lat]).addTo(map);
      el.setAttribute("aria-label", s.name + " wind station" + (ok ? ", from " + compass(s.wind_dir_deg) + " " + s.wind_kt + " kt" : ""));
      groups.wind.items.push({ ll: [s.lon, s.lat], el: el, marker: m, name: s.name });
    });
  }

  // ---- moon (approximate, from the mean synodic month) ----
  function showMoon() {
    var syn = 29.530588853, ref = Date.UTC(2000, 0, 6, 18, 14);
    var age = (((NOW() - ref) / 86400000) % syn + syn) % syn;
    var names = ["New moon", "Waxing crescent", "First quarter", "Waxing gibbous", "Full moon", "Waning gibbous", "Last quarter", "Waning crescent"];
    var name = names[Math.floor((age / syn) * 8 + 0.5) % 8];
    var big = age < 2.5 || age > syn - 2.5 || Math.abs(age - syn / 2) < 2.5;
    document.getElementById("moonNow").textContent = name + (big ? " · bigger tide swings" : " · smaller tide swings");
  }
  showMoon();

  // ---- load data ----
  map.on("load", function () {
    getJSON("./data/live_obs.json").then(addWind).catch(function () {});
    getJSON("./data/predictions.json").then(function (pred) {
      addCurrents(pred); showTide(pred);
      window.SalishPredictions = pred;
      try { window.dispatchEvent(new CustomEvent("salish:predictions", { detail: pred })); } catch (e) { /* old browser */ }
    })
      .catch(function () { document.getElementById("tideNow").textContent = "Unavailable right now"; });
  });
  map.on("click", function (e) {
    // Taps on add-on map layers (window.SalishTapLayers) open their own card; don't close it.
    var tl = (window.SalishTapLayers || []).filter(function (l) { return map.getLayer(l); });
    if (tl.length && map.queryRenderedFeatures(e.point, { layers: tl }).length) return;
    if (!card.hidden) closeCard();
  });

  // Time machine: repaint everything that depends on "now" when the viewed moment changes.
  function repaintTimeViews() {
    showMoon();
    if (!predData) return;
    Object.keys(currentEls).forEach(paintMarker);
    showTide(predData);
    if (lastSlackId) slackRow(lastSlackId);
    if (openCurrent && !card.hidden) {
      var id = openCurrent, st = predData.currents[id], top = card.scrollTop;
      card.innerHTML = currentCard(id, st);
      card.querySelector(".x").addEventListener("click", closeCard);
      wireTideCharts(card);
      wireCurrent(id);
      if (window.SalishSpecies) window.SalishSpecies.render(card);
      try { window.dispatchEvent(new CustomEvent("salish:card", { detail: { lat: st.lat, lon: st.lon, el: card } })); } catch (e) { /* old browser */ }
      card.scrollTop = top;
    }
  }
  if (window.SalishTime) window.SalishTime.onChange(repaintTimeViews);
  // For today.js: open a current station's card, and read a station's state at a moment.
  window.SalishOpenCurrent = showCurrent;
  window.SalishCurrentState = function (id, t) { var st = predData && predData.currents[id]; return st && st.status === "ok" ? currentState(st, t == null ? NOW() : t) : null; };

  if ("serviceWorker" in navigator) { navigator.serviceWorker.register("./sw.js").catch(function () {}); }
})();
