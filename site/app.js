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
  var HOUR = 3600000;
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
  function placer(W) {
    var boxes = [];
    return function (x, y, s, anc, fs) {
      var w = textW(s, fs), h = (fs || 12) + 2, a = anc === "end" ? x - w : anc === "start" ? x : x - w / 2;
      if (a < 0) { a = 0; anc = "start"; x = 0; } else if (a + w > W) { a = W - w; anc = "end"; x = W; }
      var b = { l: a, r: a + w, t: y - h + 2, b: y + 2 };
      for (var i = 0; i < boxes.length; i++) { var o = boxes[i]; if (b.l < o.r && b.r > o.l && b.t < o.b && b.b > o.t) return null; }
      boxes.push(b);
      return { x: x, anc: anc };
    };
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
  function nearestTide(lat, lon) {
    var best = null, ts = (predData && predData.tides) || {};
    Object.keys(ts).forEach(function (k) {
      var t = ts[k]; if (!t || t.status !== "ok" || !t.events) return;
      var dy = t.lat - lat, dx = (t.lon - lon) * Math.cos(lat * Math.PI / 180), d = dx * dx + dy * dy;
      if (!best || d < best.d) best = { d: d, id: k, t: t };
    });
    return best && best.t;
  }

  // Current: flood above the line (blue), ebb below (amber), slack dots at the zero
  // crossings, a "now" marker, and the nearest tide station's height as a faint line
  // (HH/LH/HL/LL at its peaks and valleys) so slack current is not read as high/low tide.
  function currentChart(series, events, now, tide) {
    var W = 340, H = 156, L = 8, R = 8, T = 22, B = 40;
    var t0 = now - 2 * HOUR, t1 = now + 22 * HOUR, approx = !covers(series, t0, t1);
    if (approx) series = currentFromEvents(events, t0, t1);
    var pts = window24(series, t0, t1);
    if (pts.length < 3) return "";
    var max = Math.max(0.5, Math.max.apply(null, pts.map(function (p) { return Math.abs(p[1]); })));
    var x = function (t) { return L + (t - t0) / (t1 - t0) * (W - L - R); };
    var mid = T + (H - T - B) / 2, amp = (H - T - B) / 2 - 2;
    var y = function (v) { return mid - v / max * amp; };
    var line = pts.map(function (p, i) { return (i ? "L" : "M") + x(p[0]).toFixed(1) + " " + y(p[1]).toFixed(1); }).join("");
    var area = line + "L" + x(pts[pts.length - 1][0]).toFixed(1) + " " + mid + "L" + x(pts[0][0]).toFixed(1) + " " + mid + "Z";
    var put = placer(W), txt = "", rowTop = 14, rowSlack = H - B + 16, rowTick = H - 4;
    var nx = x(now), nv = valueAt(series, now), nowWord = window.SalishTime && !window.SalishTime.live() ? "viewing" : "now";
    var p0 = put(nx, rowTop, nowWord, "middle");
    if (p0) txt += '<text x="' + p0.x.toFixed(1) + '" y="' + rowTop + '" class="nowlab" style="text-anchor:' + p0.anc + '">' + nowWord + "</text>";
    var pa = put(W - R, rowTop, "▲ FLOOD  ▼ EBB", "end");
    if (pa) txt += '<text x="' + (W - R) + '" y="' + rowTop + '" class="axis"><tspan class="af">▲ FLOOD</tspan>  <tspan class="ae">▼ EBB</tspan></text>';
    var dots = "";
    events.filter(function (e) { var t = Date.parse(e.time_utc); return e.type === "slack" && t >= t0 && t <= t1; }).forEach(function (e) {
      var cx = x(Date.parse(e.time_utc)), s = short(e.time_utc);
      dots += '<circle cx="' + cx.toFixed(1) + '" cy="' + mid + '" r="5" class="slackdot"/>';
      var p = put(cx, rowSlack, s, "middle");
      if (p) txt += '<text x="' + p.x.toFixed(1) + '" y="' + rowSlack + '" class="slacklab" style="text-anchor:' + p.anc + '">' + esc(s) + "</text>";
    });
    // Tide overlay: own height scale, kept 16 px inside the plot so its tags fit above
    // highs / below lows. Tags try centred, then either side, so the "now" line never cuts one.
    var tl = "";
    if (tide && tide.events) {
      var tp = covers(tide.series_ft, t0, t1) ? window24(tide.series_ft, t0, t1) : window24(tideFromEvents(tide.events, t0, t1), t0, t1);
      if (tp.length > 2) {
        var tv = tp.map(function (p) { return p[1]; }), lo = Math.min.apply(null, tv), hi = Math.max.apply(null, tv), tT = T + 16, tB = H - B - 16;
        var ty = function (v) { return tB - (v - lo) / Math.max(hi - lo, 0.5) * (tB - tT); };
        tl = '<path d="' + tp.map(function (p, i) { return (i ? "L" : "M") + x(p[0]).toFixed(1) + " " + ty(p[1]).toFixed(1); }).join("") + '" class="tideover"/>';
        tide.events.filter(function (e) { var t = Date.parse(e.time_utc); return (e.type === "high" || e.type === "low") && t >= t0 + 20 * 60000 && t <= t1 - 20 * 60000; }).forEach(function (e) {
          var cx = x(Date.parse(e.time_utc)), cy = ty(e.height_ft_mllw), up = e.type === "high", s = tideTag(tide.events, e) + " " + short(e.time_utc);
          tl += '<circle cx="' + cx.toFixed(1) + '" cy="' + cy.toFixed(1) + '" r="2.5" class="tideoverdot"/>';
          var w = textW(s), ya = up ? cy - 6 : cy + 15, yb = up ? cy + 15 : cy - 6, ly, done = false;
          var tries = [[cx, "middle", ya], [cx + 4, "start", ya], [cx - 4, "end", ya], [cx + 6, "start", cy + 4], [cx - 6, "end", cy + 4], [cx + 5, "start", yb], [cx - 5, "end", yb]];
          for (var k = 0; k < tries.length && !done; k++) {
            ly = tries[k][2];
            var a = tries[k][1] === "middle" ? tries[k][0] - w / 2 : tries[k][1] === "start" ? tries[k][0] : tries[k][0] - w;
            if (nx > a - 3 && nx < a + w + 3) continue;
            var p = put(tries[k][0], ly, s, tries[k][1]);
            if (p) { txt += '<text x="' + p.x.toFixed(1) + '" y="' + ly.toFixed(1) + '" class="tideoverlab" style="text-anchor:' + p.anc + '">' + esc(s) + "</text>"; done = true; }
          }
        });
      }
    }
    // Zero line label at the left edge, right of the "now" line, on the side of the line
    // away from the "now" dot; placed after the tide tags, it steps right until it is clear.
    var zl = "slack · 0 kt", zw = textW(zl), zx = L + 2, zside = nv != null && nv < 0 ? [mid - 7, mid + 16] : [mid + 16, mid - 7], zdone = false;
    if (nx > zx - 8 && nx < zx + zw + 8) zx = nx + 10;
    zside.forEach(function (zy) {
      for (var zxx = zx; !zdone && zxx < W / 2; zxx += 8) {
        var pz = put(zxx, zy, zl, "start");
        if (pz) { txt += '<text x="' + pz.x.toFixed(1) + '" y="' + zy + '" class="zerolab" style="text-anchor:' + pz.anc + '">' + zl + "</text>"; zdone = true; }
      }
    });
    // Slack windows: about an hour either side of each slack (see guide sources); long ones merged.
    var wins = slackWindows(events, approx ? null : series, t0, t1).map(function (w) {
      var a = Math.max(x(w.a), L), b = Math.min(x(w.b), W - R);
      var lab = "";
      if (w.long) { var pl = put((a + b) / 2, rowTop, "long slack", "middle"); if (pl) lab = '<text x="' + pl.x.toFixed(1) + '" y="' + rowTop + '" class="longlab" style="text-anchor:' + pl.anc + '">long slack</text>'; }
      return b > a ? '<rect x="' + a.toFixed(1) + '" y="' + T + '" width="' + (b - a).toFixed(1) + '" height="' + (H - T - B) + '" rx="6" class="slackwin' + (w.long ? " long" : "") + '"/>' + lab : "";
    }).join("");
    for (var h = Math.ceil(t0 / (6 * HOUR)) * 6 * HOUR; h <= t1; h += 6 * HOUR) {
      var hl = hourLabel(h), ph = put(x(h), rowTick, hl, "middle");
      if (ph) txt += '<text x="' + ph.x.toFixed(1) + '" y="' + rowTick + '" class="tick" style="text-anchor:' + ph.anc + '">' + hl + "</text>";
    }
    var head = '<p class="chart-h"><b>Current (knots)</b>' + (tl ? '<span class="tk"><i></i>' + esc(tide.name) + " tide</span>" : "") + "</p>";
    return head + '<svg class="chart cchart" viewBox="0 0 ' + W + " " + H + '" role="img" aria-label="Current speed in knots for the next 24 hours' + (tl ? ", with " + esc(tide.name) + " tide height" : "") + '">' +
      '<defs><clipPath id="cf"><rect x="0" y="0" width="' + W + '" height="' + mid + '"/></clipPath><clipPath id="ce"><rect x="0" y="' + mid + '" width="' + W + '" height="' + H + '"/></clipPath>' +
      '<linearGradient id="gf" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#4FA3E0" stop-opacity=".6"/><stop offset="1" stop-color="#4FA3E0" stop-opacity=".05"/></linearGradient>' +
      '<linearGradient id="ge" x1="0" y1="1" x2="0" y2="0"><stop offset="0" stop-color="#E0A84F" stop-opacity=".6"/><stop offset="1" stop-color="#E0A84F" stop-opacity=".05"/></linearGradient></defs>' +
      wins +
      '<line x1="' + L + '" x2="' + (W - R) + '" y1="' + mid + '" y2="' + mid + '" class="zero"/>' +
      '<path d="' + area + '" fill="url(#gf)" clip-path="url(#cf)"/><path d="' + area + '" fill="url(#ge)" clip-path="url(#ce)"/>' +
      tl + '<path d="' + line + '" class="curve"/>' + dots +
      '<line x1="' + nx.toFixed(1) + '" x2="' + nx.toFixed(1) + '" y1="' + T + '" y2="' + (H - B) + '" class="nowline"/>' +
      (nv != null ? '<circle cx="' + nx.toFixed(1) + '" cy="' + y(nv).toFixed(1) + '" r="5" class="nowdot"/>' : "") + txt + "</svg>" + (approx ? APPROX : "");
  }
  // One line under the current chart: next slack vs the nearest high/low at the tide station.
  function slackVsTide(st, tide, now) {
    var sl = st.events.filter(function (e) { return e.type === "slack" && Date.parse(e.time_utc) > now; })[0];
    var base = "Slack current comes when the current stops (where the line crosses 0). In the Sound it often lags high/low tide";
    if (!sl || !tide) return '<p class="slackcmp">' + base + ". NOAA CO-OPS predictions.</p>";
    var ts = Date.parse(sl.time_utc), ex = null;
    tide.events.forEach(function (e) { if (e.type !== "high" && e.type !== "low") return; var d = Math.abs(Date.parse(e.time_utc) - ts); if (d <= 4 * HOUR && (!ex || d < ex.d)) ex = { d: d, e: e }; });
    if (!ex) return '<p class="slackcmp">' + base + ". NOAA CO-OPS predictions.</p>";
    var m = Math.round(ex.d / 60000), tag = tideTag(tide.events, ex.e), te = Date.parse(ex.e.time_utc);
    var gap = m < 1 ? "same minute" : m + " min " + (ts > te ? "after" : "before") + " the " + (TIDE_WORD[tag] || ex.e.type);
    return '<p class="slackcmp">' + base + "; here: slack <b>" + esc(pt(sl.time_utc)) + "</b> vs " + esc(tide.name) + " " + esc(TIDE_WORD[tag]) + " (" + tag + ") <b>" + esc(pt(te)) + "</b> · " + esc(gap) +
      ". NOAA CO-OPS predictions.</p>";
  }

  function tideChart(series, events, now) {
    var W = 340, H = 132, L = 8, R = 8, T = 22, B = 40;
    var t0 = now - 2 * HOUR, t1 = now + 22 * HOUR, approx = !covers(series, t0, t1);
    if (approx) series = tideFromEvents(events, t0, t1);
    var pts = window24(series, t0, t1);
    if (pts.length < 3) return "";
    var vs = pts.map(function (p) { return p[1]; }), lo = Math.min.apply(null, vs) - 1, hi = Math.max.apply(null, vs) + 1;
    var x = function (t) { return L + (t - t0) / (t1 - t0) * (W - L - R); };
    var y = function (v) { return T + (hi - v) / (hi - lo) * (H - T - B); };
    var line = pts.map(function (p, i) { return (i ? "L" : "M") + x(p[0]).toFixed(1) + " " + y(p[1]).toFixed(1); }).join("");
    var area = line + "L" + x(pts[pts.length - 1][0]).toFixed(1) + " " + (H - B) + "L" + x(pts[0][0]).toFixed(1) + " " + (H - B) + "Z";
    var put = placer(W), dots = "", txt = "", rowTick = H - 4;
    events.filter(function (e) { var t = Date.parse(e.time_utc); return t >= t0 + HOUR && t <= t1 - HOUR; }).forEach(function (e) {
      var cx = x(Date.parse(e.time_utc)), cy = y(e.height_ft_mllw), up = e.type === "high", s = tideTag(events, e) + " " + e.height_ft_mllw.toFixed(1) + " ft " + short(e.time_utc);
      dots += '<circle cx="' + cx.toFixed(1) + '" cy="' + cy.toFixed(1) + '" r="3.5" class="tidedot"/>';
      var ly = up ? cy - 7 : cy + 16, p = put(cx, ly, s, "middle");
      if (p) txt += '<text x="' + p.x.toFixed(1) + '" y="' + ly.toFixed(1) + '" class="tidelab" style="text-anchor:' + p.anc + '">' + esc(s) + "</text>";
    });
    for (var h = Math.ceil(t0 / (6 * HOUR)) * 6 * HOUR; h <= t1; h += 6 * HOUR) {
      var hl = hourLabel(h), ph = put(x(h), rowTick, hl, "middle");
      if (ph) txt += '<text x="' + ph.x.toFixed(1) + '" y="' + rowTick + '" class="tick" style="text-anchor:' + ph.anc + '">' + hl + "</text>";
    }
    var nx = x(now).toFixed(1), nv = valueAt(series, now);
    return '<svg class="chart" viewBox="0 0 ' + W + " " + H + '" role="img" aria-label="Seattle tide height for the next 24 hours">' +
      '<defs><linearGradient id="gt" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#5FB3A3" stop-opacity=".5"/><stop offset="1" stop-color="#5FB3A3" stop-opacity="0"/></linearGradient></defs>' +
      '<path d="' + area + '" fill="url(#gt)"/><path d="' + line + '" class="curve tide"/>' + dots +
      '<line x1="' + nx + '" x2="' + nx + '" y1="' + T + '" y2="' + (H - B) + '" class="nowline"/>' +
      (nv != null ? '<circle cx="' + nx + '" cy="' + y(nv).toFixed(1) + '" r="5" class="nowdot"/>' : "") + txt + "</svg>" + (approx ? APPROX : "");
  }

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
    if (ex.ft < 4 || (wk.length >= 3 && ex.ft <= third)) return "small";
    return "";
  }
  function swingsHTML(tide, now) {
    if (!tide || tide.status !== "ok" || !tide.events) return "";
    var all = exchanges(tide.events), list = all.filter(function (e) { return e.tb >= now && e.t <= now + 24 * HOUR; }).slice(0, 4);
    if (!list.length) return "";
    var kinds = {};
    var rows = list.map(function (e) {
      var k = swingKind(e, all, now); if (k) kinds[k] = 1;
      var tag = k === "small" ? '<b class="sw-tag small">Small swing · ' + e.ft.toFixed(1) + " ft</b>" : k === "big" ? '<b class="sw-tag big">Big swing · ' + e.ft.toFixed(1) + " ft</b>" : '<b class="sw-tag">' + e.ft.toFixed(1) + " ft</b>";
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
    if (s.phase === "none") return hero(st.lat, st.lon, "slack", "NO DATA", st.spot) + '<div class="body"><div class="big">No prediction loaded for this time</div>' +
      '<div class="sub">The app carries NOAA current predictions for the next 14 days. Pick a nearer day, or tap Back to now.</div>' +
      '<p class="src">NOAA prediction, ' + esc(st.station_name) + '. <a href="https://tidesandcurrents.noaa.gov/noaacurrents/predictions?id=' + esc(id) + '" target="_blank" rel="noopener">NOAA predictions</a></p></div>';
    var dir = s.phase === "flood" ? st.flood_dir_deg : s.phase === "ebb" ? st.ebb_dir_deg : null;
    var speed = covers(st.series_kt, now, now) ? valueAt(st.series_kt, now) : valueAt(currentFromEvents(st.events, now - HOUR, now + HOUR), now);
    var head = s.phase === "slack" ? "Slack water" + (window.SalishTime && !window.SalishTime.live() ? "" : " now") :
      (s.phase === "flood" ? "Flooding" : "Ebbing") + " toward " + compass(dir) + (speed != null ? " · " + Math.abs(speed).toFixed(1) + " kt" : "");
    var sub = s.nextSlack ? "Slack in " + inWords(Date.parse(s.nextSlack.time_utc) - now) + " · " + pt(s.nextSlack.time_utc) + ", " + s.nextSlack.label : "";
    var win = "";
    if (s.nextSlack) {
      var ts = Date.parse(s.nextSlack.time_utc), away = window.SalishTime && !window.SalishTime.live();
      // A long slack (two slacks with a weak peak between) shows as one window.
      var lw = slackWindows(st.events, st.series_kt, now - 2 * HOUR, now + 30 * HOUR).filter(function (w) { return w.b >= now && w.long; })[0];
      var wa = ts - HOUR, wb = ts + HOUR, small = "About an hour either side of slack is the classic window, especially for bottomfish and halibut.";
      if (lw && lw.a <= ts + HOUR && lw.b >= ts - HOUR) {
        wa = lw.a; wb = lw.b;
        small = "Current stays under " + WEAK_KT + " kt" + (lw.peak ? " (peak " + lw.peak.kt.toFixed(1) + " kt " + lw.peak.type + " at " + pt(lw.peak.t) + ")" : "") +
          " between slacks at " + pt(lw.first.time_utc) + " and " + pt(lw.last.time_utc) + ". NOAA predictions.";
      }
      var inWin = now >= wa && now <= wb, isLong = wa !== ts - HOUR;
      win = '<div class="slackbox' + (inWin ? " live" : "") + (isLong ? " long" : "") + '"><b>' + (isLong ? "Long slack window" + (inWin && !away ? " · now" : "") :
        inWin ? "In the slack window" + (away ? "" : " now") : "Next slack window") + "</b>" +
        "<span>" + esc(pt(wa) + " – " + pt(wb)) + (isLong ? " · current stays under " + WEAK_KT + " kt" : "") + "</span><small>" + esc(small) + "</small></div>";
    }
    var tideNear = nearestTide(st.lat, st.lon);
    var peak = s.nextPeak ? "Strongest next: " + s.nextPeak.speed_kt.toFixed(1) + " kt " + s.nextPeak.type + " at " + pt(s.nextPeak.time_utc) : "";
    return hero(st.lat, st.lon, s.phase, s.phase.toUpperCase(), st.spot) +
      '<div class="body"><div class="big">' + esc(head) + "</div>" + (sub ? '<div class="sub">' + esc(sub) + "</div>" : "") +
      currentChart(st.series_kt || [], st.events, now, tideNear) + slackVsTide(st, tideNear, now) + TIDE_KEY +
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
    var t = (pred.tides || {})["9447130"], out = document.getElementById("tideNow");
    if (!t || t.status !== "ok") { out.textContent = "Unavailable right now"; return; }
    var now = NOW(), next = t.events.filter(function (e) { return Date.parse(e.time_utc) > now; })[0];
    if (!inRange(t.events, now, t.series_ft)) { out.textContent = "No prediction loaded for this day"; document.getElementById("tideChart").innerHTML = ""; return; }
    var h = covers(t.series_ft, now, now) ? valueAt(t.series_ft, now) : valueAt(tideFromEvents(t.events, now - HOUR, now + HOUR), now);
    out.textContent = (h != null ? h.toFixed(1) + " ft" + (window.SalishTime && !window.SalishTime.live() ? "" : " now") : "") + (next ? (h != null ? " · " : "") + TIDE_WORD[tideTag(t.events, next)] + " " + next.height_ft_mllw.toFixed(1) + " ft at " + pt(next.time_utc) : "");
    document.getElementById("tideChart").innerHTML = tideChart(t.series_ft || [], t.events, now) + swingsHTML(t, now) + TIDE_KEY;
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
  if (window.SalishTime) window.SalishTime.onChange(function () {
    showMoon();
    if (!predData) return;
    Object.keys(currentEls).forEach(paintMarker);
    showTide(predData);
    if (lastSlackId) slackRow(lastSlackId);
    if (openCurrent && !card.hidden) {
      var id = openCurrent, st = predData.currents[id], top = card.scrollTop;
      card.innerHTML = currentCard(id, st);
      card.querySelector(".x").addEventListener("click", closeCard);
      wireCurrent(id);
      if (window.SalishSpecies) window.SalishSpecies.render(card);
      try { window.dispatchEvent(new CustomEvent("salish:card", { detail: { lat: st.lat, lon: st.lon, el: card } })); } catch (e) { /* old browser */ }
      card.scrollTop = top;
    }
  });
  // For today.js: open a current station's card, and read a station's state at a moment.
  window.SalishOpenCurrent = showCurrent;
  window.SalishCurrentState = function (id, t) { var st = predData && predData.currents[id]; return st && st.status === "ok" ? currentState(st, t == null ? NOW() : t) : null; };

  if ("serviceWorker" in navigator) { navigator.serviceWorker.register("./sw.js").catch(function () {}); }
})();
