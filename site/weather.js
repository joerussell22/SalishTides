// SalishTides weather: NWS (api.weather.gov, free, no key) forecasts for the
// water you're looking at.
//  1. One slim line under the top bar for the map center: icon, high/low,
//     wind in knots, rain chance and a dot for any marine advisory (its name
//     on wider screens). Tap it for 7 days, the marine zone forecast and the
//     full alert text.
//  2. A "Next 24 hours" section in every spot card ('salish:card' event from
//     app.js): hourly rain-chance bars and wind/gusts in knots on the same time
//     axis as the current chart (now-2h to now+22h), the NWS marine zone text
//     for today and tonight, and active alerts with their issue times.
// Facts only, never a go/no-go verdict. Fails closed: if NWS can't be reached
// we show the last cached reading with its PT time, or "Forecast unavailable"
// and nothing invented. Live fetches abort at 3 seconds; no retry storms.
(function () {
  "use strict";
  var API = "https://api.weather.gov";
  var WIND_URL = "./data/live_obs.json";
  var TTL = 30 * 60000, HOUR = 3600000, WIND_TTL = 5 * 60000, WIND_MAX_NM = 15;
  var MPH_KT = 0.868976, KMH_KT = 0.539957;
  var cache = {};
  var windSnap = null, windSnapAt = 0, windSnapDone = false;
  var TIMEOUT = 3000, STORE = "st-nws-v1", LAST = "st-wx-last-v2", MAX_AGE = 6 * 3600000;
  var degraded = false, lastReadingAt = 0, refreshing = false, showingSaved = false;
  // The viewed moment (time.js scrubber); network caching below stays on real time.
  function VIEW() { return window.SalishTime ? window.SalishTime.now() : Date.now(); }
  function isLive() { return !window.SalishTime || window.SalishTime.live(); }

  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"]/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]; }); }
  function pt(t, o) {
    var ms = typeof t === "number" ? t : Date.parse(t);
    var clock = window.SalishTime && window.SalishTime.clock ? window.SalishTime.clock(ms) :
      new Date(ms).toLocaleString("en-US", { timeZone: "America/Los_Angeles", hour: "numeric", minute: "2-digit" });
    if (o && o.weekday) {
      var wd = new Date(ms).toLocaleString("en-US", { timeZone: "America/Los_Angeles", weekday: "short" });
      if (o.dateOnly) return wd;
      return wd + " " + clock;
    }
    return clock;
  }
  function hourLabel(t) { return pt(t); }
  function dayName(t) { return new Date(t).toLocaleString("en-US", { timeZone: "America/Los_Angeles", weekday: "short" }); }
  function dayKey(t) { return new Date(t).toLocaleDateString("en-US", { timeZone: "America/Los_Angeles" }); }

  function freshEnough(t) { return Number.isFinite(t) && t > 0 && t <= Date.now() && Date.now() - t <= MAX_AGE; }
  function readJSONStore() {
    try {
      var s = JSON.parse(localStorage.getItem(STORE) || "{}"), out = {}, k;
      for (k in s) if (s[k] && freshEnough(s[k].t)) out[k] = s[k];
      return out;
    } catch (e) { return {}; }
  }
  function writeJSONStore(url, body) {
    try {
      var s = readJSONStore();
      s[url] = { t: Date.now(), body: body };
      var keys = Object.keys(s);
      if (keys.length > 24) {
        keys.sort(function (a, b) { return (s[a].t || 0) - (s[b].t || 0); });
        keys.slice(0, keys.length - 24).forEach(function (k) { delete s[k]; });
      }
      localStorage.setItem(STORE, JSON.stringify(s));
    } catch (e) { /* quota: keep going with the in-memory copy */ }
  }
  // Match both the request (station ID + actual NWS point) and resolved grid/zone.
  // Old rounded-cell records intentionally cannot match the new point keys.
  function wxId(d, key) {
    var p = d && d.props;
    if (!key || !p || !p.gridId || p.gridX == null || p.gridY == null ||
        !Number.isFinite(d.lat) || !Number.isFinite(d.lon) || !key.endsWith("@" + ll(d.lat, d.lon))) return "";
    return key + "|" + p.gridId + "/" + p.gridX + "," + p.gridY + "|" + (d.zone || "");
  }
  function readLastAll() { try { var s = JSON.parse(localStorage.getItem(LAST) || "{}"); return s && typeof s === "object" ? s : {}; } catch (e) { return {}; } }
  function readLast(key) {
    var s = readLastAll(), id;
    for (id in s) {
      var e = s[id];
      if (e && e.d && freshEnough(e.t) && Array.isArray(e.cells) && e.cells.includes(key) && wxId(e.d, key) === id) return e;
    }
    return null;
  }
  function writeLast(key, d, t) {
    var id = wxId(d, key);
    if (!id || !key) return;
    try {
      var s = readLastAll(), k;
      for (k in s) if (k !== id && s[k] && s[k].cells) s[k].cells = s[k].cells.filter(function (c) { return c !== key; });
      var cells = ((s[id] && s[id].cells) || []).filter(function (c) { return c !== key; }).concat(key).slice(-8);
      s[id] = { t: t || Date.now(), d: d, cells: cells };
      var ids = Object.keys(s).sort(function (a, b) { return (s[a].t || 0) - (s[b].t || 0); });
      ids.slice(0, Math.max(0, ids.length - 8)).forEach(function (x) { delete s[x]; });
      localStorage.setItem(LAST, JSON.stringify(s));
    } catch (e) { /* quota */ }
  }
  function savedClock(t) {
    var clock = pt(t);
    return dayKey(t) === dayKey(Date.now()) ? clock : dayName(t) + " " + clock;
  }
  function lieFiText() {
    if (!showingSaved && !degraded && navigator.onLine !== false) return "";
    if (!lastReadingAt) return degraded || navigator.onLine === false ? "Offline" : "";
    var stamp = savedClock(lastReadingAt);
    return (degraded || navigator.onLine === false) ? "Offline · " + stamp : "as of " + stamp;
  }
  function lieFiHTML() {
    var text = lieFiText();
    return text ? '<span class="wx-lie" role="status">' + esc(text) + "</span>" : "";
  }

  // ---- fetch: 3 s abort, last cached body on timeout / network / non-OK ----
  function getJSON(url, sig) {
    var hit = cache[url], now = Date.now();
    // A shared request that a place change aborted is re-asked for any caller still wanting it.
    if (hit && now - hit.t < TTL) return hit.p.catch(function (e) { if (e && e.placeAbort && !(sig && sig.aborted)) return getJSON(url, sig); throw e; });
    if (sig && sig.aborted) return Promise.reject(abortErr());
    var ctl = new AbortController();
    if (sig) sig.addEventListener("abort", function () { ctl.abort(); });
    var timer = setTimeout(function () { ctl.abort(); }, TIMEOUT);
    var p = fetch(url, { headers: { Accept: "application/geo+json" }, cache: "no-store", signal: ctl.signal })
      .then(function (r) { if (!r.ok) throw new Error("HTTP " + r.status); return r.json(); })
      .then(function (body) {
        if (sig && sig.aborted) throw abortErr();
        if (!body || (body.properties == null && body.features == null && body.zones == null)) throw new Error("empty");
        body.__savedAt = 0;
        writeJSONStore(url, body);
        body.__receivedAt = Date.now();
        if (!degraded) lastReadingAt = Date.now();
        return body;
      })
      .catch(function (err) {
        if (sig && sig.aborted) throw abortErr(); // left this place: no fallback, no degraded flag
        var stored = readJSONStore()[url];
        if (stored && stored.body && freshEnough(stored.t)) {
          // A backup is never a fresh hit on the next online retry.
          if (cache[url] && cache[url].p === p) delete cache[url];
          degraded = true;
          lastReadingAt = lastReadingAt ? Math.min(lastReadingAt, stored.t) : stored.t;
          stored.body.__savedAt = stored.t || Date.now();
          return stored.body;
        }
        throw err;
      })
      .finally(function () { clearTimeout(timer); });
    cache[url] = { t: now, p: p };
    p.catch(function () { if (cache[url] && cache[url].p === p) delete cache[url]; });
    return p;
  }
  function abortErr() { var e = new Error("place changed"); e.placeAbort = true; return e; }
  function ll(lat, lon) { return (+lat).toFixed(4) + "," + (+lon).toFixed(4); }

  // NWS covers U.S. points only. Canadian waters = the Canadian side of the
  // NOAA maritime boundary B0098 (same line as data/border.geojson), closed far
  // to the north/west. Points there skip api.weather.gov (it 404s) and say so.
  var CA = [[-123.090698,49.002058],[-123.32224,49.002072],[-123.008486,48.831219],[-123.008486,48.767099],[-123.267878,48.693994],[-123.21893,48.548709],[-123.159874,48.453509],[-123.115138,48.422831],[-123.248437,48.284016],[-123.541217,48.224554],[-123.679065,48.239997],[-124.012057,48.296671],[-124.727245,48.493445],[-126.5,48.3],[-126.5,51],[-122,51],[-122,49.002086],[-122.755305,49.002086]];
  function inCanada(lat, lon) {
    var inside = false;
    for (var i = 0, j = CA.length - 1; i < CA.length; j = i++) {
      var xi = CA[i][0], yi = CA[i][1], xj = CA[j][0], yj = CA[j][1];
      if ((yi > lat) !== (yj > lat) && lon < (xj - xi) * (lat - yi) / (yj - yi) + xi) inside = !inside;
    }
    return inside;
  }
  var EC = '<a href="https://weather.gc.ca/marine/" target="_blank" rel="noopener noreferrer">Environment Canada marine forecasts ↗</a>';
  function points(lat, lon, sig) {
    if (inCanada(+lat, +lon)) { var e = new Error("canada"); e.canada = true; return Promise.reject(e); }
    return getJSON(API + "/points/" + ll(lat, lon), sig).then(function (d) { return d.properties; });
  }

  // Marine zone (PZZxxx) for a spot. Points on the water name it directly; for
  // a point on land (a launch, a pier) look a few km out in four directions.
  function marineZone(lat, lon, props, sig) {
    var fz = props && props.forecastZone ? props.forecastZone.split("/").pop() : "";
    if (/^PZZ\d{3}$/.test(fz)) return Promise.resolve({ zone: fz, complete: true });
    // getJSON already shares lookups for their TTL. Do not memoize a temporary gap as inland.
    var tries = [[0, 0], [0, -0.07], [0, 0.07], [0.05, 0], [-0.05, 0]];
    var i = 0, complete = true;
    function next() {
      if (i >= tries.length) return { zone: null, complete: complete };
      var t = tries[i++];
      return getJSON(API + "/zones?type=marine&point=" + ll(lat + t[0], lon + t[1]), sig).then(function (d) {
        var rows = d.features;
        if (d.__savedAt || !Array.isArray(rows)) complete = false;
        if (!Array.isArray(rows) || !rows.length) return next();
        var id = rows[0] && rows[0].properties && rows[0].properties.id;
        if (/^PZZ\d{3}$/.test(id)) return { zone: id, complete: complete };
        complete = false;
        return next();
      }, function (e) { if (e && e.placeAbort) throw e; complete = false; return next(); });
    }
    return next();
  }
  function zoneName(id, sig) {
    return getJSON(API + "/zones/forecast/" + id, sig).then(function (d) { return d.properties && d.properties.name; }, function () { return null; });
  }

  // Canonical alert normalization: filter expired/non-Actual, sort by severity
  // then earliest end, and deduplicate overlapping zone/point bulletins by event + end.
  function normalizeAlerts(list, viewMs, live) {
    var ref = viewMs != null ? viewMs : VIEW();
    var isL = live != null ? live : isLive();
    var seen = {}, out = [];
    (list || []).forEach(function (p) {
      if (!p || !p.event) return;
      if (p.status && p.status !== "Actual") return;
      var endStr = p.ends || p.expires || "";
      var endMs = endStr ? Date.parse(endStr) : NaN;
      if (isFinite(endMs) && endMs < ref) return;
      if (!isL) {
        var onStr = p.onset || p.effective || "";
        var onMs = onStr ? Date.parse(onStr) : NaN;
        if (isFinite(onMs) && onMs > ref + 12 * HOUR) return;
      }
      out.push(p);
    });
    out.sort(function (a, b) {
      var dr = rank(b) - rank(a);
      if (dr) return dr;
      var ea = Date.parse(a.ends || a.expires || "") || Infinity;
      var eb = Date.parse(b.ends || b.expires || "") || Infinity;
      return ea - eb;
    });
    return out.filter(function (p) {
      var key = String(p.event || "").trim().toLowerCase() + "|" + (p.ends || p.expires || "");
      if (seen[key]) return false;
      seen[key] = 1;
      return true;
    });
  }

  // Active alerts for the spot itself plus its marine zone, de-duplicated.
  function alerts(lat, lon, zone, sig) {
    var reqs = [getJSON(API + "/alerts/active?point=" + ll(lat, lon), sig)];
    if (zone) reqs.push(getJSON(API + "/alerts/active/zone/" + zone, sig));
    // Keep a real warning even if the other request fails. Only a complete check can report silence.
    return Promise.all(reqs.map(function (p) { return p.catch(function () { return null; }); })).then(function (rs) {
      var raw = [], live = rs.every(function (r) {
        return r && !r.__savedAt && r.__receivedAt && Array.isArray(r.features) &&
          r.features.every(function (f) { return f && f.properties && f.properties.event; });
      });
      // Zone (marine) bulletins go in first so normalizeAlerts() keeps the marine copy of a duplicate.
      [1, 0].forEach(function (i) {
        var r = rs[i]; if (!r || !Array.isArray(r.features)) return;
        r.features.forEach(function (f) { if (f && f.properties) raw.push(Object.assign({}, f.properties, { __marine: i === 1 })); });
      });
      var out = normalizeAlerts(raw, Date.now(), true);
      out.__live = live && (!raw.length || !!out.length);
      // An in-memory cache hit must not advance the time of the last actual check.
      out.__checkedAt = out.__live ? Math.min.apply(null, rs.map(function (r) { return r.__receivedAt; })) : 0;
      return out;
    });
  }
  function formatWind(w) {
    if (!w || w.wlo == null) return "";
    if (w.degraded && !w.asOf) return "";
    var spd = w.wlo === w.whi ? w.wlo + " kt" : w.wlo + "–" + w.whi + " kt";
    return (w.wdir ? w.wdir + " " : "") + spd + (w.degraded && w.asOf ? " (saved " + w.asOf + ")" : "");
  }
  function rank(a) {
    var e = a.event || "";
    if (/Hurricane|Storm Warning/.test(e)) return 5;
    if (/Gale Warning|Warning/.test(e)) return 4;
    if (/Advisory/.test(e)) return 3;
    if (/Watch/.test(e)) return 2;
    return 1;
  }
  function alertClass(a) { return rank(a) >= 4 ? "red" : rank(a) >= 2 ? "amber" : "info"; }

  function loadWindSnap(force) {
    if (!force && windSnapDone && Date.now() - windSnapAt < WIND_TTL) return Promise.resolve(windSnap);
    var ctl = new AbortController();
    var timer = setTimeout(function () { ctl.abort(); }, TIMEOUT);
    return fetch(WIND_URL, { cache: "no-store", signal: ctl.signal })
      .then(function (r) { if (!r.ok) throw new Error("HTTP " + r.status); return r.json(); })
      .then(function (body) {
        if (!body || !body.stations || typeof body.stations !== "object") throw new Error("bad wind json");
        windSnap = body; windSnapAt = Date.now(); windSnapDone = true;
        return windSnap;
      })
      .catch(function () { windSnapAt = Date.now(); windSnapDone = true; return windSnap; })
      .finally(function () { clearTimeout(timer); });
  }
  // How old a wind reading may be is the feed's own number: live_obs.json `stale_after_h` (fetch_live_obs.py). The map's wind
  // markers (app.js) and Home read the same field, so one reading is fresh or stale everywhere. A feed that does not state a
  // window is not trusted: its readings count as stale.
  function windStaleMs(data) {
    var h = data && data.stale_after_h;
    return typeof h === "number" && isFinite(h) && h > 0 ? h * HOUR : 0;
  }
  function pickWindObs(data, lat, lon, nowMs, maxNm) {
    if (!data || !data.stations || !isFinite(lat) || !isFinite(lon)) return null;
    var now = nowMs != null ? nowMs : Date.now();
    var cap = maxNm != null ? maxNm : WIND_MAX_NM;
    var winMs = windStaleMs(data);
    // A reading dated after the feed that carries it was built cannot exist, so it is not a reading: a station's clock can be
    // wrong, and one that is ahead would read "<1m ago" until the real clock caught up with it.
    var builtMs = Date.parse(data.generated_utc || "");
    var cos = Math.cos(lat * Math.PI / 180), best = null, bestNm = Infinity;
    Object.keys(data.stations).forEach(function (id) {
      var s = data.stations[id];
      if (!s || s.status !== "ok" || !isFinite(s.lat) || !isFinite(s.lon) || !isFinite(s.wind_kt)) return;
      var obsMs = Date.parse(s.observed_utc || "");
      if (!isFinite(obsMs) || (isFinite(builtMs) && obsMs > builtMs)) return;
      var distNm = Math.hypot((s.lat - lat) * 60, (s.lon - lon) * 60 * cos);
      if (distNm <= cap && distNm < bestNm) { bestNm = distNm; best = { id: id, s: s, obsMs: obsMs, distNm: distNm }; }
    });
    if (!best) return null;
    var ageMs = Math.max(0, now - best.obsMs);
    return {
      id: best.id, name: best.s.name || best.id, wind_kt: best.s.wind_kt, gust_kt: best.s.gust_kt,
      wind_dir_deg: best.s.wind_dir_deg, observed_utc: best.s.observed_utc, obsMs: best.obsMs,
      ageMs: ageMs, stale: !(winMs > 0) || ageMs > winMs, dist_nm: Math.round(best.distNm * 10) / 10, source_url: best.s.source_url || ""
    };
  }
  function formatWindAge(ageMs, stale) {
    if (!isFinite(ageMs)) return "";
    var m = Math.floor(Math.max(0, ageMs) / 60000);
    var dur = m < 1 ? "<1m" : m < 60 ? m + "m" : Math.floor(m / 60) + "h" + (m % 60 ? " " + (m % 60) + "m" : "");
    return stale ? "stale · " + dur + " old" : dur + " ago";
  }
  // Active bulletins have their own clock. The scrubber selects forecast hours only.
  function alertView(d) {
    var now = Date.now(), checked = d.alertsCheckedAt;
    var currentCheck = d.alertsLive && Array.isArray(d.alerts) && checked > 0 &&
      checked <= now && now - checked < TTL && !degraded && !showingSaved && navigator.onLine !== false;
    var list = normalizeAlerts(d.alerts, now, true);
    // Expiry can remove a notice. Only an actually empty result can establish a clear check.
    return { list: list, checked: currentCheck ? checked : 0, clear: !!currentCheck && isLive() && !d.alerts.length };
  }
  function formatMarineLead(list, failed, zone, checkedMs) {
    if (list && list.length) {
      var marine = list.filter(function (a) { return a.__marine; });
      var top = marine.length ? marine[0] : list[0], lvl = alertClass(top);
      var txt = top.event + (list.length > 1 ? " +" + (list.length - 1) : "");
      if (!isLive()) txt = (checkedMs ? "Current NWS · " : "NWS bulletin · ") + txt;
      return { kind: "alert", level: lvl, top: top, text: txt, html: '<span class="wx-adv ' + lvl + '" title="' + esc(txt) + '"></span><span class="wx-advt ' + lvl + '">' + esc(txt) + "</span>" };
    }
    if (!isLive()) return {
      kind: "unknown", level: "unknown", text: "Alerts for the selected time are unknown", shortText: "Alerts unknown",
      html: '<span class="wx-warn-off"><span class="wx-warn-full">Alerts for the selected time are unknown</span><span class="wx-warn-short">Alerts unknown</span></span>'
    };
    if (!zone && failed) return {
      kind: "unknown", level: "unknown", text: "NWS alerts unavailable", shortText: "Alerts n/a",
      html: '<span class="wx-warn-off"><span class="wx-warn-full">NWS alerts unavailable</span><span class="wx-warn-short">Alerts n/a</span></span>'
    };
    if (!zone) return { kind: "none", level: "none", text: "", html: "" };
    if (failed || list == null || !checkedMs) {
      return {
        kind: "unknown", level: "unknown", text: "Marine warnings unavailable", shortText: "Warnings n/a",
        html: '<span class="wx-warn-off"><span class="wx-warn-full">Marine warnings unavailable</span><span class="wx-warn-short">Warnings n/a</span></span>'
      };
    }
    var clk = pt(checkedMs);
    var full = "No NWS marine warnings · " + zone + " · checked " + clk;
    var shortTxt = "No marine warnings · checked " + clk;
    return {
      kind: "clear", level: "ok", text: full, shortText: shortTxt,
      html: '<span class="wx-warn-ok"><span class="wx-warn-full">' + esc(full) + '</span><span class="wx-warn-short">' + esc(shortTxt) + "</span></span>"
    };
  }
  function windObsHTML(obs) {
    if (!obs) return { text: "", html: "" };
    var dir = obs.wind_dir_deg != null ? dirName(obs.wind_dir_deg) : "";
    var w = Math.round(obs.wind_kt), g = obs.gust_kt != null ? Math.round(obs.gust_kt) : null;
    var spd = (g != null && g > w ? w + "/" + g : w) + " kt";
    var stamp = pt(obs.obsMs), age = formatWindAge(obs.ageMs, obs.stale);
    var meta = obs.id + " · " + stamp + (obs.stale ? " · stale" : " · " + age);
    return {
      text: (dir ? dir + " " : "") + spd + " (" + obs.id + ", " + stamp + ", " + age + ")",
      html: '<span class="wx-obs' + (obs.stale ? " is-stale" : "") + '">' + arrow(obs.wind_dir_deg) + (dir ? "<b>" + esc(dir) + "</b> " : "") + esc(spd) + ' <span class="wx-age">' + esc(meta) + "</span></span>"
    };
  }

  // ---- parsing helpers ----
  var DIRS = { N: 0, NNE: 22.5, NE: 45, ENE: 67.5, E: 90, ESE: 112.5, SE: 135, SSE: 157.5, S: 180, SSW: 202.5, SW: 225, WSW: 247.5, W: 270, WNW: 292.5, NW: 315, NNW: 337.5 };
  var NAMES = ["N", "NNE", "NE", "ENE", "E", "ESE", "SE", "SSE", "S", "SSW", "SW", "WSW", "W", "WNW", "NW", "NNW"];
  function toDeg(dir) { return typeof dir === "number" ? dir : DIRS[dir]; }
  function dirName(dir) { return typeof dir === "number" ? NAMES[Math.round(dir / 22.5) % 16] : (dir || ""); }
  function arrow(fromDir, cls) {
    var d = toDeg(fromDir);
    if (d == null || isNaN(d)) return "";
    // Arrow points where the wind is blowing to (wind "from S" points north).
    return '<svg class="' + (cls || "warr") + '" viewBox="0 0 24 24" aria-hidden="true" style="transform:rotate(' + ((d + 180) % 360) + 'deg)"><path d="M12 2 19 20 12 16 5 20Z"/></svg>';
  }
  // Expand an NWS gridpoint series ("2026-12-23T03:00:00+00:00/PT2H") into hourly values.
  function hourlySeries(layer) {
    var out = {};
    ((layer && layer.values) || []).forEach(function (v) {
      var parts = v.validTime.split("/"), t = Date.parse(parts[0]);
      var m = (parts[1] || "PT1H").match(/P(?:(\d+)D)?T?(?:(\d+)H)?/), hrs = (+(m && m[1]) || 0) * 24 + (+(m && m[2]) || 0) || 1;
      for (var h = 0; h < hrs; h++) out[t + h * HOUR] = v.value;
    });
    return out;
  }

  // ---- icons (inline SVG, drawn in the app's palette) ----
  function iconKind(short, isDay) {
    var s = String(short || "").toLowerCase();
    if (/thunder|t-storm/.test(s)) return "storm";
    if (/snow|sleet|flurr|wintry|ice/.test(s)) return "snow";
    if (/rain|shower|drizzle/.test(s)) return /chance|slight|isolated|scattered/.test(s) ? (isDay ? "sunrain" : "rain") : "rain";
    if (/fog|haze|smoke/.test(s)) return "fog";
    if (/partly|mostly sunny|mostly clear|few clouds/.test(s)) return isDay ? "partsun" : "partmoon";
    if (/cloud|overcast/.test(s)) return "cloud";
    if (/wind|breezy|blustery/.test(s)) return "wind";
    if (/sunny|clear|fair/.test(s)) return isDay ? "sun" : "moon";
    return "cloud";
  }
  var CLOUD = '<path class="ic-cloud" d="M7.5 18.5h9.2a4.1 4.1 0 0 0 .4-8.2 5.6 5.6 0 0 0-10.8 1.5 3.4 3.4 0 0 0 1.2 6.7Z"/>';
  var SUN = '<g class="ic-sun"><circle cx="12" cy="12" r="4.2"/><path d="M12 2.5v2.3M12 19.2v2.3M2.5 12h2.3M19.2 12h2.3M5.3 5.3l1.6 1.6M17.1 17.1l1.6 1.6M5.3 18.7l1.6-1.6M17.1 6.9l1.6-1.6"/></g>';
  function icon(short, isDay, cls) {
    var k = iconKind(short, isDay), g = "";
    var drops = '<path class="ic-drop" d="M9 20.5l-1 2M13 20.5l-1 2M17 20.5l-1 2"/>';
    if (k === "sun") g = SUN;
    else if (k === "moon") g = '<path class="ic-moon" d="M15.5 3.5a8.5 8.5 0 1 0 5 13.6A7 7 0 0 1 15.5 3.5Z"/>';
    else if (k === "partsun") g = '<g transform="translate(-3 -3) scale(.8)">' + SUN + "</g>" + '<g transform="translate(2 1) scale(.85)">' + CLOUD + "</g>";
    else if (k === "partmoon") g = '<path class="ic-moon" transform="translate(-2 -2) scale(.75)" d="M15.5 3.5a8.5 8.5 0 1 0 5 13.6A7 7 0 0 1 15.5 3.5Z"/><g transform="translate(2 1) scale(.85)">' + CLOUD + "</g>";
    else if (k === "rain") g = '<g transform="translate(0 -3)">' + CLOUD + "</g>" + drops;
    else if (k === "sunrain") g = '<g transform="translate(-3 -5) scale(.75)">' + SUN + '</g><g transform="translate(1 -3)">' + CLOUD + "</g>" + drops;
    else if (k === "snow") g = '<g transform="translate(0 -3)">' + CLOUD + '</g><g class="ic-snow"><circle cx="9" cy="21" r="1"/><circle cx="13" cy="22" r="1"/><circle cx="17" cy="21" r="1"/></g>';
    else if (k === "storm") g = '<g transform="translate(0 -3)">' + CLOUD + '</g><path class="ic-bolt" d="M13 15.5l-3 4h3l-1.5 4 4-5.2h-3l1.5-2.8Z"/>';
    else if (k === "fog") g = '<g transform="translate(0 -4)">' + CLOUD + '</g><path class="ic-fog" d="M4 18h16M6 21h12"/>';
    else if (k === "wind") g = '<path class="ic-fog" d="M3 9h11a3 3 0 1 0-3-3M3 13h15a3 3 0 1 1-3 3M3 17h7"/>';
    else g = CLOUD;
    return '<svg class="wxi ' + (cls || "") + '" viewBox="0 0 24 24" aria-hidden="true">' + g + "</svg>";
  }
  var DROP = '<svg class="wdrop" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3c3.5 4.6 6 8 6 11a6 6 0 0 1-12 0c0-3 2.5-6.4 6-11Z"/></svg>';
  var CHEV = '<svg class="wchev" viewBox="0 0 24 24" aria-hidden="true"><path d="M6 9l6 6 6-6"/></svg>';

  // ---- daily strip (map center) ----
  var strip, panel, lastKey = "", seq = 0, current = null, lastDay = null, placeCtl = null, placeKey = "";
  // Name a station only when its NWS point is actually the one being viewed.
  var wxOrigin = null, privatePoint = "";
  function originName() { return (!wxOrigin || wxOrigin.home) && window.SalishHome && window.SalishHome.name || ""; }

  function buildStrip() {
    var existing = document.getElementById("wxStrip");
    strip = existing || document.createElement("button");
    if (!existing) {
      strip.id = "wxStrip";
      strip.className = "wxstrip";
      strip.type = "button";
      strip.setAttribute("aria-expanded", "false");
      strip.setAttribute("aria-controls", "wxPanel");
      strip.innerHTML = '<span class="st-skel st-skel-wx" aria-hidden="true"></span>';
    }
    if (!document.getElementById("wxLieCss")) {
      var css = document.createElement("style");
      css.id = "wxLieCss";
      css.textContent = ".wxstrip.liefi{height:auto;min-height:44px;flex-wrap:wrap;white-space:normal;border-radius:16px;padding-top:8px;padding-bottom:8px}.wx-lie{flex:1 0 100%;color:var(--muted);font-weight:600;font-size:12px;line-height:1.2;padding:0 4px 1px}";
      document.head.appendChild(css);
    }
    panel = document.createElement("section");
    panel.id = "wxPanel";
    panel.className = "wxpanel";
    panel.hidden = true;
    panel.setAttribute("aria-label", "7-day forecast");
    var bar = document.querySelector(".bar");
    if (!existing) {
      if (bar && bar.parentNode) bar.parentNode.insertBefore(strip, bar.nextSibling);
      else document.body.appendChild(strip);
    }
    if (strip.parentNode) strip.parentNode.insertBefore(panel, strip.nextSibling);
    else document.body.appendChild(panel);
    strip.addEventListener("click", function () { toggle(panel.hidden); });
    document.addEventListener("keydown", function (e) { if (e.key === "Escape" && !panel.hidden) toggle(false); });
  }
  function toggle(open) {
    if (open) {
      var lp = document.getElementById("layers"), lb = document.getElementById("layersBtn");
      if (lp && !lp.hidden) { lp.hidden = true; if (lb) lb.setAttribute("aria-expanded", "false"); }
    }
    panel.hidden = !open;
    strip.setAttribute("aria-expanded", String(open));
    strip.classList.toggle("open", open);
    if (open) {
      panel.style.top = Math.round(strip.getBoundingClientRect().bottom + 8) + "px"; // sits right under the strip, however tall it wraps
      requestAnimationFrame(function () { panel.classList.add("show"); });
    } else panel.classList.remove("show");
  }

  // A grid outage must not suppress the separate point and marine warnings.
  function optionalGrid(p, sig) {
    if (!p.forecastGridData) return Promise.resolve(null);
    return getJSON(p.forecastGridData, sig).catch(function () { return null; });
  }

  function loadDaily(lat, lon, sig) {
    return points(lat, lon, sig).then(function (p) {
      return Promise.all([
        // The raw grid, not /forecast: open-water cells answer /forecast with 404
        // "Marine Forecast Not Supported", but the grid has every number we need.
        optionalGrid(p, sig),
        zoneBundle(lat, lon, p, sig)
      ]).then(function (r) {
        var z = r[1][0];
        return alerts(lat, lon, z, sig).catch(function () { return null; }).then(function (al) {
          return { lat: lat, lon: lon, props: p, grid: r[0] && r[0].properties, zone: z, zoneFc: r[1][1] && r[1][1].properties, zoneName: r[1][2], alerts: al, alertsLive: !!(r[1][3] && al && al.__live), alertsCheckedAt: al && al.__live ? al.__checkedAt : 0 };
        });
      });
    });
  }

  function zoneBundle(lat, lon, p, sig) {
    return marineZone(lat, lon, p, sig).then(function (coverage) {
      var z = coverage.zone;
      return Promise.all([z, z ? getJSON(API + "/zones/forecast/" + z + "/forecast", sig).catch(function () { return null; }) : null, z ? zoneName(z, sig) : null, coverage.complete]);
    });
  }

  // ---- raw NWS grid (forecastGridData): works on the water and on land ----
  var C2F = function (c) { return c == null ? null : Math.round(c * 9 / 5 + 32); };
  function toKt(v, uom) { return v == null ? null : Math.round(v * (/mi_h|mph/.test(uom || "") ? MPH_KT : /m_s/.test(uom || "") ? 1.943844 : /kn/.test(uom || "") ? 1 : KMH_KT)); }
  function gridHours(g) {
    var ws = hourlySeries(g.windSpeed), wg = hourlySeries(g.windGust), wd = hourlySeries(g.windDirection), pop = hourlySeries(g.probabilityOfPrecipitation),
      tc = hourlySeries(g.temperature), sky = hourlySeries(g.skyCover), wave = hourlySeries(g.waveHeight), wx = hourlySeries(g.weather);
    var wu = g.windSpeed && g.windSpeed.uom, gu = g.windGust && g.windGust.uom;
    var waveM = !g.waveHeight || /wmoUnit:m$/.test(g.waveHeight.uom || "wmoUnit:m");
    return Object.keys(ws).map(Number).sort(function (a, b) { return a - b; }).map(function (t) {
      return { t: t, kt: toKt(ws[t], wu), gust: toKt(wg[t], gu), dir: wd[t] != null ? wd[t] : null, pop: pop[t] != null ? pop[t] : null, tempF: C2F(tc[t]),
        sky: sky[t], wx: wx[t], waveFt: wave[t] != null ? Math.round(wave[t] * (waveM ? 3.28084 : 1) * 10) / 10 : null };
    });
  }
  // NWS sky-cover words, or the grid's own weather coverage ("Likely rain").
  function gridWords(h, isDay) {
    var w = (h && h.wx || []).filter(function (x) { return x && x.weather; })[0];
    if (w) {
      var kind = String(w.weather).replace(/_/g, " "), cov = String(w.coverage || "").replace(/_/g, " ");
      return cov ? cov.charAt(0).toUpperCase() + cov.slice(1) + " " + kind : kind.charAt(0).toUpperCase() + kind.slice(1);
    }
    var s = h ? h.sky : null;
    if (s == null) return "";
    return s > 87 ? "Cloudy" : s > 62 ? "Mostly cloudy" : s > 37 ? "Partly " + (isDay ? "sunny" : "cloudy") : s > 12 ? (isDay ? "Mostly sunny" : "Mostly clear") : (isDay ? "Sunny" : "Clear");
  }
  function localHour(t) { return +new Date(t).toLocaleString("en-US", { timeZone: "America/Los_Angeles", hour: "numeric", hour12: false }) % 24; }
  function daysFromGrid(g, now, viewKey) {
    var hrs = gridHours(g), out = [], byKey = {};
    var maxT = hourlySeries(g.maxTemperature), minT = hourlySeries(g.minTemperature);
    hrs.forEach(function (h) {
      if (h.t + HOUR <= now) return;
      var k = dayKey(h.t), d = byKey[k];
      if (!d) { d = byKey[k] = { key: k, t: h.t, hours: [] }; out.push(d); }
      d.hours.push(h);
    });
    out.forEach(function (d) {
      var hs = d.hours, mid = hs.filter(function (h) { return localHour(h.t) === 13; })[0] || hs[Math.floor(hs.length / 2)];
      var mx = hs.filter(function (h) { var lh = localHour(h.t); return lh >= 7 && lh < 18; }).map(function (h) { return maxT[h.t]; }).filter(function (v) { return v != null; });
      var mn = hs.filter(function (h) { return localHour(h.t) >= 18; }).map(function (h) { return minT[h.t]; }).filter(function (v) { return v != null; });
      d.hi = mx.length ? C2F(Math.max.apply(null, mx)) : null;
      d.lo = mn.length ? C2F(Math.min.apply(null, mn)) : null;
      var isDay = localHour(mid.t) >= 7 && localHour(mid.t) < 17;
      d.main = { shortForecast: gridWords(mid, isDay), isDaytime: isDay };
      var ks = hs.map(function (h) { return h.kt; }).filter(function (v) { return v != null; });
      d.wlo = ks.length ? Math.min.apply(null, ks) : null; d.whi = ks.length ? Math.max.apply(null, ks) : null;
      d.wdir = mid.dir;
      // The day's rain chance is the highest NWS gave an hour of that day; a day it gave none for has none to print.
      var ps = hs.map(function (h) { return h.pop; }).filter(function (v) { return v != null; });
      d.pop = ps.length ? Math.max.apply(null, ps) : null;
    });
    // Keep the last one or two hours of the requested Pacific day.
    // The three-hour minimum only applies to subsequent partial days.
    return out.filter(function (d) { return d.key === viewKey || d.hours.length >= 3; }).slice(0, 7);
  }

  function kt(lo, hi) { return lo == null ? "–" : lo === hi ? lo + " kt" : lo + "–" + hi + " kt"; }
  // A rain chance NWS did not give an hour is unknown, not zero (NWS writes 0 when it means none): printed as "–", as a
  // missing wind speed is.
  function rainText(p) { return p == null ? "–" : p + "%"; }

  function renderStrip(d) {
    var at = VIEW(), viewKey = dayKey(at), ds = d.grid ? daysFromGrid(d.grid, at, viewKey) : [];
    strip.hidden = false;
    var nowH = ds.length && ds[0].hours.find(function (h) { return h.t <= at && at < h.t + HOUR; });
    var view = alertView(d), al = view.list, alertsFailed = !al.length && !view.clear;
    var lead = formatMarineLead(al, alertsFailed, d.zone, view.checked);
    strip.classList.toggle("alert", !!al.length);
    strip.classList.toggle("alert-red", lead.level === "red");
    strip.classList.toggle("alert-amber", lead.level === "amber");
    strip.classList.toggle("has-lead", !!lead.html);
    // Outside the grid the forecast is missing, but the active bulletin may still matter.
    if (!ds.length || ds[0].key !== viewKey || !nowH) {
      var msg = isLive() ? "Current forecast unavailable" : "No forecast for the selected time";
      strip.innerHTML = lead.html + '<span class="wx-off">' + msg + "</span>" + CHEV;
      strip.setAttribute("aria-label", msg + ". " + lead.text);
      panel.innerHTML = '<div class="wxp-head"><h2>' + msg + '</h2><button class="wxp-x" type="button" aria-label="Close forecast">×</button></div>' + alertsHTML(view);
      panel.querySelector(".wxp-x").addEventListener("click", function () { toggle(false); strip.focus(); });
      lastDay = { alerts: al.map(alertSummary), alertsFailed: alertsFailed, alertsCurrent: !!view.checked, degraded: true, asOf: "" };
      window.dispatchEvent(new CustomEvent("salish:weather", { detail: lastDay }));
      return;
    }
    var today = ds[0];
    var nh = nowH ? localHour(nowH.t) : 12, first = nowH ? { shortForecast: gridWords(nowH, nh >= 7 && nh < 17), isDaytime: nh >= 7 && nh < 17 } : today.main;
    var place = originName() || (d.props.relativeLocation && d.props.relativeLocation.properties ? d.props.relativeLocation.properties.city : "");
    var isStale = degraded || showingSaved || navigator.onLine === false;
    var asOfTxt = isStale && lastReadingAt ? savedClock(lastReadingAt) : "";
    var obs = isLive() ? pickWindObs(windSnap, d.obsLat != null ? d.obsLat : d.lat, d.obsLon != null ? d.obsLon : d.lon, Date.now()) : null;
    var obsOut = isLive() ? windObsHTML(obs) : { text: "", html: "" };
    var hiLo = (today.hi != null ? '<b>' + today.hi + "°</b>" : "") + (today.lo != null ? '<span class="lo">' + today.lo + "°</span>" : "");
    var fcWindTxt = (dirName(today.wdir) ? dirName(today.wdir) + " " : "") + kt(today.wlo, today.whi) + " (NWS forecast)";
    var windPart = obsOut.html || ('<span class="wx-w">' + arrow(today.wdir) + "<b>" + esc(dirName(today.wdir)) + "</b> " + esc(kt(today.wlo, today.whi)) + ' <span class="wx-age">NWS fcst</span></span>');
    strip.innerHTML =
      (lead.html ? lead.html + '<span class="wx-sep wx-sep-lead" aria-hidden="true"></span>' : "") +
      windPart +
      '<span class="wx-sep wx-sep-wx" aria-hidden="true"></span>' +
      icon(first.shortForecast, first.isDaytime) +
      '<span class="wx-t">' + hiLo + "</span>" +
      '<span class="wx-r">' + DROP + rainText(today.pop) + "</span>" +
      '<span class="wx-place">' + (isLive() ? "" : esc(pt(VIEW(), { weekday: "short", dateOnly: true })) + " · ") + esc(place || "Map center") + "</span>" +
      CHEV + lieFiHTML();
    strip.classList.toggle("liefi", !!lieFiText());
    lastDay = {
      place: place, short: first.shortForecast, hi: today.hi, lo: today.lo, wlo: today.wlo, whi: today.whi,
      wdir: dirName(today.wdir), pop: today.pop,
      alerts: al.map(alertSummary),
      alertsFailed: alertsFailed, alertsCurrent: !!view.checked, t: today.t, degraded: isStale, asOf: asOfTxt, updated: d.grid && d.grid.updateTime // the forecast's issue time, for the verdict line's data age
    };
    try { window.dispatchEvent(new CustomEvent("salish:weather", { detail: lastDay })); } catch (e) { /* old browser */ }
    var top = isLive() && lead.top;
    strip.setAttribute("aria-label", (!top && lead.text ? lead.text + ". " : "") + (isLive() ? "Today" : "Viewed day") + " near " + (place || "map center") + ": " + first.shortForecast + ", wind " + (obsOut.text || fcWindTxt) + ", rain chance " + rainText(today.pop) + (top ? ", " + top.event : "") + ". Show 7 days.");
    renderPanel(d, ds, place, obs, lead, view);
  }

  function alertSummary(a) {
    return { event: a.event, level: alertClass(a), ends: a.ends || a.expires || "" };
  }
  function renderPanel(d, ds, place, obs, lead, view) {
    var all = ds.map(function (x) { return x.hi; }).concat(ds.map(function (x) { return x.lo; })).filter(function (v) { return v != null; });
    var mn = Math.min.apply(null, all), mx = Math.max.apply(null, all), span = Math.max(1, mx - mn);
    var rows = ds.map(function (x, i) {
      var lo = x.lo != null ? x.lo : x.hi, hi = x.hi != null ? x.hi : x.lo;
      var a = (lo - mn) / span * 100, b = (hi - mn) / span * 100;
      return '<li><span class="d">' + (i === 0 && isLive() ? "Today" : esc(dayName(x.t))) + "</span>" +
        icon(x.main.shortForecast, x.main.isDaytime) +
        '<span class="s">' + esc(x.main.shortForecast) + "</span>" +
        '<span class="r">' + DROP + rainText(x.pop) + "</span>" +
        '<span class="w">' + arrow(x.wdir) + esc(kt(x.wlo, x.whi)) + "</span>" +
        '<span class="tt"><span class="lo">' + (x.lo != null ? x.lo + "°" : "") + '</span><span class="tbar">' + (lo == null ? "" : '<i style="left:' + a.toFixed(0) + "%;right:" + (100 - b).toFixed(0) + '%"></i>') + '</span><b>' + (x.hi != null ? x.hi + "°" : "") + "</b></span></li>";
    }).join("");
    var upd = d.grid.updateTime;
    var homeId = wxOrigin && wxOrigin.home && window.SalishHome && window.SalishHome.id;
    var headPlace = homeId && place
      ? '<button type="button" class="tap-link" data-tap-station="' + esc(homeId) + '" aria-label="Open ' + esc(place) + ' station card">' + esc(place) + "</button>"
      : esc(place || "map center");
    var today = ds[0];
    var alertsBit = view.list.length ? " · " + esc(lead.text) :
      view.clear ? " · no NWS alerts" : "";
    var ans = (today ? esc(dirName(today.wdir) + " " + kt(today.wlo, today.whi)) + " · " + rainText(today.pop) + " rain" : "") + alertsBit;
    var staleBanner = lieFiText() ? '<p class="wx-stale-banner" role="status">' + esc(lieFiText()) + " — showing cached NWS forecast</p>" : "";
    var leadNote = isLive() && lead && (lead.kind === "clear" || lead.kind === "unknown") ? '<p class="wxnote">' + esc(lead.text) + "</p>" : "";
    // The wind's own words: "Live wind" only while the reading is inside its feed's window; after that the map's wind
    // marker card already calls the same reading "Stale wind reading", so the panel says the same.
    var obsNote = obs ? '<p class="wxnote' + (obs.stale ? ' wx-stale-banner' : '') + '">' + (obs.stale ? "Stale wind reading: " : "Live wind: ") + '<b>' + esc((obs.wind_dir_deg != null ? dirName(obs.wind_dir_deg) + " " : "") + Math.round(obs.wind_kt) + (obs.gust_kt != null && Math.round(obs.gust_kt) > Math.round(obs.wind_kt) ? "/" + Math.round(obs.gust_kt) : "") + " kt") + "</b> · " + esc(obs.name) + " (" + esc(obs.id) + ", " + esc(obs.dist_nm) + " nm) · " + esc(pt(obs.obsMs)) + " (" + esc(formatWindAge(obs.ageMs, obs.stale)) + ') · <a href="https://www.ndbc.noaa.gov/station_page.php?station=' + esc(obs.id.toLowerCase()) + '" target="_blank" rel="noopener noreferrer">NDBC ↗</a></p>' : "";
    panel.innerHTML =
      '<div class="wxp-head"><div><small>Forecast near</small><h2>' + headPlace + "</h2></div>" +
      '<button class="wxp-x" type="button" aria-label="Close forecast">×</button></div>' +
      staleBanner + leadNote + obsNote + (ans ? '<p class="answer-first">' + ans + "</p>" : "") +
      alertsHTML(view) +
      '<ul class="wx7">' + rows + "</ul>" +
      marineHTML(d) +
      '<p class="wxsrc">NWS ' + esc(d.props.gridId) + " gridded forecast" + (upd ? ", updated " + esc(pt(upd, { weekday: "short" })) : "") +
      ". Wind converted from km/h to knots. Follows the map center. <a href=\"https://forecast.weather.gov/MapClick.php?lat=" + esc((+d.lat).toFixed(3)) + "&lon=" + esc((+d.lon).toFixed(3)) + '" target="_blank" rel="noopener noreferrer">weather.gov ↗</a></p>';
    panel.querySelector(".wxp-x").addEventListener("click", function () { toggle(false); strip.focus(); });
  }

  function alertsHTML(view) {
    var list = view.list;
    if (view.clear) return '<p class="wxnote">No active NWS alerts here.</p>';
    var note = "";
    if (!isLive() || !view.checked || !list.length) {
      var label = !isLive() ? "Alerts for the selected time are unknown." : "Complete alert check unavailable.";
      if (list.length) label += view.checked ? " Current NWS bulletins checked " + savedClock(view.checked) + "." : " NWS bulletins from the last available reports.";
      note = '<p class="wxnote">' + esc(label) + ' Check <a href="https://www.weather.gov/sew/" target="_blank" rel="noopener noreferrer">weather.gov ↗</a> before you go.</p>';
    }
    return note + list.map(function (a) {
      var when = (a.onset || a.effective) ? pt(a.onset || a.effective, { weekday: "short" }) : "";
      var until = a.ends || a.expires;
      var desc = String(a.description || "").replace(/\n(?!\*)/g, " ").split(/\n+/).map(function (l) { return l.replace(/^\*\s*/, "").trim(); }).filter(Boolean);
      return '<details class="wxalert ' + alertClass(a) + '"><summary><b>' + esc(a.event) + "</b>" +
        "<span>" + (when ? esc(when) + " – " : "Until ") + (until ? esc(pt(until, { weekday: "short" })) : "further notice") + "</span>" +
        "<small>Issued " + esc(pt(a.sent, { weekday: "short" })) + " by " + esc(a.senderName || "NWS") + "</small></summary>" +
        '<div class="wxa-body">' + desc.map(function (l) {
          var m = l.match(/^([A-Z ]+)\.\.\.(.*)$/);
          return m ? "<p><b>" + esc(m[1].charAt(0) + m[1].slice(1).toLowerCase()) + "</b> " + esc(m[2]) + "</p>" : "<p>" + esc(l) + "</p>";
        }).join("") + "</div></details>";
    }).join("");
  }

  function marineHTML(d) {
    if (!d.zone || !isLive()) return "";
    var ps = d.zoneFc && d.zoneFc.periods;
    if (!ps || !ps.length) return '<div class="wxmarine"><h3>Marine forecast · ' + esc(d.zone) + '</h3><p class="wxnote">Marine forecast unavailable right now.</p></div>';
    return '<div class="wxmarine"><h3>Marine forecast · ' + esc(d.zoneName || d.zone) + ' <span>' + esc(d.zone) + "</span></h3>" +
      ps.slice(0, 2).map(function (p) { return '<p><b>' + esc(p.name) + "</b> " + hiliteKt(p.detailedForecast) + "</p>"; }).join("") +
      (d.zoneFc.updated ? '<small>NWS marine forecast issued ' + esc(pt(d.zoneFc.updated, { weekday: "short" })) + ". Wind already in knots.</small>" : "") + "</div>";
  }
  // Bold the wind/gust/wave numbers in marine text so they scan fast.
  function hiliteKt(s) {
    return esc(s).replace(/(\b[NSEW]{1,3} wind \d+(?: to \d+)? kt|[Gg]usts (?:up )?to \d+ kt|[Ww]aves (?:around )?[\d to]+ ft(?: or less)?|\b\w+ (?:wind )?\d+ to \d+ kt)/g, "<b>$1</b>");
  }

  function unavailable(canada, outside) {
    if (canada) {
      strip.innerHTML = '<span class="wx-off">Canadian waters · no NWS forecast</span>' + CHEV;
      strip.setAttribute("aria-label", "Canadian waters · no NWS forecast");
      strip.classList.remove("alert", "alert-red", "alert-amber", "has-lead", "liefi");
      panel.innerHTML = '<div class="wxp-head"><div><small>Weather</small><h2>Canadian waters</h2></div><button class="wxp-x" type="button" aria-label="Close forecast">×</button></div>' +
        '<p class="wxnote">The map is centred on Canadian waters. NWS forecasts cover U.S. waters only; check ' + EC + ' or VHF weather radio before you go.</p>';
      panel.querySelector(".wxp-x").addEventListener("click", function () { toggle(false); });
      return;
    }
    if (lastKey === "private") {
      lastDay = { place: "", alerts: [], alertsFailed: true, degraded: true, asOf: "" };
      window.dispatchEvent(new CustomEvent("salish:weather", { detail: lastDay }));
      var note = "Forecast and warnings unavailable for private locations";
      strip.innerHTML = '<span class="wx-off">' + note + '</span>' + CHEV;
      strip.setAttribute("aria-label", note);
      panel.innerHTML = '<p class="wxnote">' + note + '. Select a public spot to check its conditions.</p>';
      return;
    }
    var last = readLast(lastKey);
    if (last && last.d) {
      degraded = true;
      showingSaved = true;
      lastReadingAt = last.t || lastReadingAt;
      current = { t: last.t, d: last.d };
      renderStrip(last.d);
      return;
    }
    degraded = !outside || navigator.onLine === false; // out of coverage while online is not "Offline"
    lastDay = { place: originName(), alerts: [], alertsFailed: true, degraded: true, asOf: "" };
    try { window.dispatchEvent(new CustomEvent("salish:weather", { detail: lastDay })); } catch (e) { /* old browser */ }
    var home = window.SalishHome, c = window.SalishMap && window.SalishMap.getCenter ? window.SalishMap.getCenter() : null;
    var uLat = wxOrigin ? wxOrigin.lat : home && isFinite(home.lat) ? home.lat : (c ? c.lat : 47.662), uLon = wxOrigin ? wxOrigin.lon : home && isFinite(home.lon) ? home.lon : (c ? c.lng : -122.435);
    var uObs = isLive() ? windObsHTML(pickWindObs(windSnap, uLat, uLon, Date.now())) : { text: "", html: "" };
    strip.innerHTML = '<span class="wx-warn-off"><span class="wx-warn-full">Marine warnings unavailable</span><span class="wx-warn-short">Warnings n/a</span></span>' + (uObs.html ? '<span class="wx-sep wx-sep-lead" aria-hidden="true"></span>' + uObs.html : "") + '<span class="wx-sep wx-sep-wx" aria-hidden="true"></span><span class="wx-off">Forecast unavailable</span>' + CHEV + lieFiHTML();
    strip.setAttribute("aria-label", "Marine warnings unavailable. " + (uObs.text ? "Wind " + uObs.text + ". " : "") + "Forecast unavailable. " + lieFiText());
    strip.classList.add("liefi");
    strip.classList.remove("alert", "alert-red", "alert-amber");
    panel.innerHTML = '<div class="wxp-head"><div><small>Weather</small><h2>Forecast unavailable</h2></div><button class="wxp-x" type="button" aria-label="Close forecast">×</button></div>' +
      '<p class="wxnote">We couldn\'t reach the National Weather Service. Check <a href="https://www.weather.gov/sew/" target="_blank" rel="noopener noreferrer">weather.gov/sew ↗</a> or VHF weather radio before you go.</p>';
    panel.querySelector(".wxp-x").addEventListener("click", function () { toggle(false); });
  }

  function update(map, invalidateOnly) {
    var home = window.SalishHome, c = map.getCenter();
    // Use the same precision as /points and /alerts. A single 0.1° cell can
    // straddle a marine boundary, even when the nearest station never changes.
    var lat = c.lat, lon = c.lng, point = ll(lat, lon);
    var gps = window.SalishGPS && window.SalishGPS.active && window.SalishGPS.active();
    var card = document.getElementById("card");
    if (gps || (card && !card.hidden && card.querySelector(".wp-top"))) privatePoint = point;
    var restricted = point === privatePoint;
    var atHome = home && Number.isFinite(home.lat) && Number.isFinite(home.lon) && ll(home.lat, home.lon) === point;
    wxOrigin = { lat: lat, lon: lon, home: !restricted && !!atHome };
    var key = restricted ? "private" : (home && home.id || "") + "@" + point;
    if (invalidateOnly && key === placeKey) return;
    if (key === lastKey && current && current.d.grid && Date.now() - current.t < TTL) return;
    var outside = restricted || !Number.isFinite(lat) || !Number.isFinite(lon) ||
      lat < 45.5 || lat > 49.1 || lon < -125.5 || lon > -116.8; // keep to WA waters
    if (key !== placeKey) {
      // New place: drop the old place's reading and requests before anything else is shown under the new label.
      if (placeCtl) placeCtl.abort();
      placeCtl = new AbortController();
      current = null; lastDay = null; showingSaved = false; lastReadingAt = 0;
      if (placeKey) {
        toggle(false);
        panel.innerHTML = "";
        strip.innerHTML = '<span class="st-skel st-skel-wx" aria-hidden="true"></span>';
        strip.setAttribute("aria-label", "Checking weather and marine warnings for this location");
        strip.classList.remove("alert", "alert-red", "alert-amber", "has-lead", "liefi");
        // A null detail leaves the separate alerts row showing the last place.
        window.dispatchEvent(new CustomEvent("salish:weather", { detail: {
          place: originName(), alerts: [], alertsFailed: true, degraded: true, asOf: ""
        } }));
      }
      placeKey = key;
    }
    lastKey = key;
    var my = ++seq, sig = placeCtl && placeCtl.signal;
    // Outside NWS coverage: the old place's reading and requests are already gone; say the forecast is unverified here.
    if (outside) { refreshing = false; unavailable(false, true); return; }
    if (invalidateOnly) {
      refreshing = false;
      return;
    }
    var last = readLast(key);
    if (last && last.d) {
      lastReadingAt = last.t || lastReadingAt;
      degraded = navigator.onLine === false;
      showingSaved = true;
      current = { t: last.t, d: last.d };
      renderStrip(last.d);
    }
    refreshing = true;
    degraded = navigator.onLine === false;
    loadWindSnap().then(function () { if (my === seq && current && current.d) renderStrip(current.d); });
    loadDaily(lat, lon, sig).then(function (d) {
      if (my !== seq) return;
      d.obsLat = lat; d.obsLon = lon;
      current = { t: Date.now(), d: d };
      if (!degraded) {
        showingSaved = false;
        lastReadingAt = Date.now();
        if (d.grid) writeLast(key, d, lastReadingAt);
      }
      renderStrip(d);
    }).catch(function (err) { if (my === seq) unavailable(err && err.canada); })
      .then(function () { if (my === seq) refreshing = false; });
  }

  // ---- spot card: next 24 hours ----
  function loadHourly(lat, lon) {
    return points(lat, lon).then(function (p) {
      return Promise.all([
        // The raw grid has every hour (wind, gusts, rain chance, waves) on the water and on land.
        optionalGrid(p),
        zoneBundle(lat, lon, p)
      ]).then(function (r) {
        var z = r[1][0];
        return alerts(lat, lon, z).catch(function () { return null; }).then(function (al) {
          return { props: p, grid: r[0] && r[0].properties, gridSavedAt: (r[0] && r[0].__savedAt) || 0, zone: z, zoneFc: r[1][1] && r[1][1].properties, zoneName: r[1][2], alerts: al, alertsLive: !!(r[1][3] && al && al.__live), alertsCheckedAt: al && al.__checkedAt };
        });
      });
    });
  }

  function windColor(k) { return k >= 25 ? "w4" : k >= 18 ? "w3" : k >= 10 ? "w2" : "w1"; }

  function wxChartWidth(host) {
    if (host && host.clientWidth > 140) return Math.floor(Math.max(240, Math.min(448, host.clientWidth - 10)));
    var card = document.getElementById("card");
    if (card && !card.hidden && card.clientWidth > 140) return Math.floor(Math.max(240, Math.min(448, card.clientWidth - 42)));
    var cw = window.innerWidth < 900
      ? Math.min(560, window.innerWidth)
      : Math.round(Math.max(360, Math.min(480, window.innerWidth * 0.24)));
    return Math.floor(Math.max(240, Math.min(448, cw - 42)));
  }

  function hourlyChart(d, now, host) {
    if (!d.grid) return null;
    var W = wxChartWidth(host), H = 152, L = 18, R = 18;
    var t0 = now - 2 * HOUR, t1 = now + 22 * HOUR;
    var x = function (t) { return L + (t - t0) / (t1 - t0) * (W - L - R); };
    var hrs = gridHours(d.grid).filter(function (h) { return h.t >= t0 - HOUR && h.t < t1; });
    if (hrs.length < 3 || (!isLive() && !hrs.some(function (h) { return h.t <= now && now < h.t + HOUR; }))) return null;
    var maxK = Math.max(20, Math.max.apply(null, hrs.map(function (h) { return Math.max(h.kt || 0, h.gust || 0); })));
    var bw = (W - L - R) / 24;
    // Layout: arrows + labels (top), wind bars (middle), rain bars (bottom), hour ticks.
    var wTop = 36, wBot = 98, rTop = 104, rBot = 130;
    var wy = function (k) { return wBot - k / maxK * (wBot - wTop); };
    var bars = "", rain = "", arrows = "", gpath = "", lbl = "", lastLblR = -999;
    hrs.forEach(function (h) {
      var cx = x(h.t + HOUR / 2), bx = x(h.t) + 1.2, w = Math.max(1.5, bw - 2.4);
      if (h.kt != null) bars += '<rect x="' + bx.toFixed(1) + '" y="' + wy(h.kt).toFixed(1) + '" width="' + w.toFixed(1) + '" height="' + (wBot - wy(h.kt)).toFixed(1) + '" rx="2" class="wb ' + windColor(h.kt) + '"/>';
      if (h.gust != null) gpath += (gpath ? "L" : "M") + cx.toFixed(1) + " " + wy(h.gust).toFixed(1);
      if (h.pop != null) { // an hour NWS gave no rain chance gets no bar, not an empty one
        var rh = h.pop / 100 * (rBot - rTop);
        rain += '<rect x="' + bx.toFixed(1) + '" y="' + (rBot - rh).toFixed(1) + '" width="' + w.toFixed(1) + '" height="' + Math.max(rh, 0.8).toFixed(1) + '" rx="1.5" class="rb" style="opacity:' + (0.35 + h.pop / 160).toFixed(2) + '"/>';
      }
      var hk = Math.round((h.t - t0) / HOUR);
      if (hk % 3 === 0 && h.dir != null) {
        var ax = Math.max(8, Math.min(W - 8, cx));
        arrows += '<g transform="translate(' + ax.toFixed(1) + ' 9) rotate(' + ((h.dir + 180) % 360) + ')"><path d="M0 -6 4.5 5.5 0 3 -4.5 5.5Z" class="wa"/></g>';
        var plain = (h.kt != null ? String(h.kt) : "") + (h.gust != null && h.gust > (h.kt || 0) ? "/" + h.gust : "");
        if (plain) {
          var lw = Math.ceil(plain.length * 7.6 + 4), half = lw / 2, lx = cx, anc = "middle";
          if (cx - half < 4) { lx = 4; anc = "start"; }
          else if (cx + half > W - 4) { lx = W - 4; anc = "end"; }
          var leftEdge = anc === "start" ? lx : anc === "end" ? lx - lw : lx - half;
          var rightEdge = leftEdge + lw;
          if (leftEdge >= lastLblR + 3) {
            lastLblR = rightEdge;
            lbl += '<text x="' + lx.toFixed(1) + '" y="26" class="wk" style="text-anchor:' + anc + '">' + (h.kt != null ? h.kt : "") + (h.gust != null && h.gust > (h.kt || 0) ? '<tspan class="wg">/' + h.gust + "</tspan>" : "") + "</text>";
          }
        }
      }
    });
    var ticks = "", lastTickR = -999;
    for (var tt = Math.ceil(t0 / (6 * HOUR)) * 6 * HOUR; tt <= t1; tt += 6 * HOUR) {
      var hl = hourLabel(tt), tw = Math.ceil(hl.length * 7.4 + 4), tx = x(tt), tanc = "middle";
      if (tx - tw / 2 < 4) { tx = 4; tanc = "start"; }
      else if (tx + tw / 2 > W - 4) { tx = W - 4; tanc = "end"; }
      var tLeft = tanc === "start" ? tx : tanc === "end" ? tx - tw : tx - tw / 2;
      if (tLeft >= lastTickR + 4) {
        lastTickR = tLeft + tw;
        ticks += '<text x="' + tx.toFixed(1) + '" y="' + (H - 6) + '" class="tick" style="text-anchor:' + tanc + '">' + hl + "</text>";
      }
    }
    var nx = x(now).toFixed(1), past = Math.max(L, x(hrs[0].t));
    var shadePast = past > L + 1 ? '<rect x="' + L + '" y="' + wTop + '" width="' + (past - L).toFixed(1) + '" height="' + (rBot - wTop) + '" class="wpast"/>' : "";
    var svg = '<svg class="chart wxchart st-chalk-plate" viewBox="0 0 ' + W + " " + H + '" role="img" aria-label="Hourly wind in knots and rain chance ' + (isLive() ? "for the next 24 hours" : "from the selected time") + '">' +
      shadePast + '<line x1="' + L + '" x2="' + (W - R) + '" y1="' + wBot + '" y2="' + wBot + '" class="zero"/>' +
      '<line x1="' + L + '" x2="' + (W - R) + '" y1="' + rBot + '" y2="' + rBot + '" class="zero"/>' +
      bars + (gpath ? '<path d="' + gpath + '" class="wgust"/>' : "") + rain + arrows + lbl +
      '<line x1="' + nx + '" x2="' + nx + '" y1="' + wTop + '" y2="' + rBot + '" class="nowline"/>' + ticks + "</svg>";
    var peak = hrs.filter(function (h) { return h.t >= now - HOUR; }).reduce(function (a, h) { return !a || (h.gust || h.kt || 0) > (a.gust || a.kt || 0) ? h : a; }, null);
    var wettest = hrs.filter(function (h) { return h.t >= now - HOUR && h.pop != null; }).reduce(function (a, h) { return !a || h.pop > a.pop ? h : a; }, null);
    var nowH = hrs.filter(function (h) { return h.t <= now; }).slice(-1)[0] || hrs[0];
    var waves = hrs.filter(function (h) { return h.t >= now - HOUR && h.waveFt != null; });
    if (!waves.some(function (h) { return h.waveFt > 0; })) waves = []; // land cells carry 0 waves: show nothing
    var maxWave = waves.length ? waves.reduce(function (a, h) { return h.waveFt > a.waveFt ? h : a; }) : null;
    return { svg: svg, peak: peak, wettest: wettest, nowH: nowH, maxWave: maxWave };
  }

  function cardSection(lat, lon, hasChart, stationName) {
    var sec = document.createElement("section");
    sec.className = "wxcard";
    if (stationName) sec.dataset.stationName = stationName;
    var stBit = stationName ? "NWS forecast near " + esc(stationName) : "NWS forecast";
    sec.innerHTML = '<h3 class="wxh">' + (isLive() ? "Next 24 hours" : "Next 24 hours from " + esc(pt(VIEW(), { weekday: "short" }))) + "<span>" + stBit + '</span></h3><div class="wxbody"></div>';
    var body = sec.querySelector(".wxbody");
    function paintCard(d) {
      sec._wxData = d;
      var view = alertView(d), c = hourlyChart(d, VIEW(), body);
      if (!c) {
        body.innerHTML = '<p class="wxnote">' + (isLive() ? "Hourly forecast unavailable." : "No forecast for the selected time.") + "</p>" + alertsHTML(view);
        return;
      }
      var n = c.nowH, pk = c.peak;
      var facts = '<div class="wxfacts">' +
        '<div><small>' + (isLive() ? "Now" : "Selected hour") + '</small><b>' + arrow(n.dir) + esc(dirName(n.dir)) + " " + (n.kt != null ? n.kt + " kt" : "–") + "</b>" + (n.gust != null ? "<span>gusts " + n.gust + " kt</span>" : "") + "</div>" +
        (pk ? '<div><small>Strongest</small><b>' + (pk.kt != null ? pk.kt : "–") + (pk.gust != null ? " / " + pk.gust : "") + " kt</b><span>" + esc(dirName(pk.dir)) + " around " + esc(hourLabel(pk.t)) + "</span></div>" : "") +
        (c.wettest ? '<div><small>Rain chance</small><b>' + c.wettest.pop + "%</b><span>peak at " + esc(hourLabel(c.wettest.t)) + "</span></div>" : "") +
        (c.maxWave ? '<div><small>Waves</small><b>' + (c.maxWave.waveFt < 1 ? "&lt;1" : c.maxWave.waveFt.toFixed(0)) + " ft</b><span>max, around " + esc(hourLabel(c.maxWave.t)) + "</span></div>" : "") +
        "</div>";
      var legend = '<div class="wxlegend"><span><i class="w1"></i>&lt;10</span><span><i class="w2"></i>10–17</span><span><i class="w3"></i>18–24</span><span><i class="w4"></i>25+ kt</span><span><i class="gl"></i>gusts</span><span><i class="rl"></i>rain %</span></div>';
      var chartSlot = '<div class="wxchart-slot">' + c.svg + "</div>" + legend;
      var chartBlock = hasChart
        ? '<details class="wxchart-fold"><summary>Hourly wind &amp; rain chart ▾</summary>' + chartSlot + "</details>"
        : chartSlot;
      body.innerHTML = (lieFiText() ? '<p class="wx-stale-banner" role="status">' + esc(lieFiText()) + "</p>" : "") +
        alertsHTML(view) + facts + chartBlock + marineHTML(d) +
        '<p class="src">NWS ' + esc(d.props.gridId) + " gridded forecast" + (d.grid.updateTime ? ", updated " + esc(pt(d.grid.updateTime, { weekday: "short" })) : "") +
        ". Wind and gusts converted from km/h to knots; labels read wind/gusts. Forecasts, not observations.</p>";
    }
    sec._wxPaint = paintCard;
    var generation = 0;
    function refreshCard() {
      var ticket = ++generation;
      function active() { return ticket === generation && cardVisible(sec); }
      loadHourly(lat, lon).then(function (d) {
        if (active()) paintCard(d);
      }).catch(function (err) {
        if (!active()) return;
        if (sec._wxData) {
          sec._wxData.alertsLive = false;
          paintCard(sec._wxData);
          return;
        }
        if (err && err.canada) { body.innerHTML = '<p class="wxnote">This spot is in Canadian waters. NWS forecasts cover U.S. waters only; check ' + EC + ' before you go.</p>'; return; }
        degraded = true;
        body.innerHTML = (lieFiText() ? '<p class="wx-stale-banner" role="status">' + esc(lieFiText()) + "</p>" : "") +
          '<p class="wxnote">Forecast unavailable. Check <a href="https://www.weather.gov/sew/" target="_blank" rel="noopener noreferrer">weather.gov/sew ↗</a> or VHF weather radio before you go.</p>';
      });
    }
    sec._wxRefresh = refreshCard;
    refreshCard();
    return sec;
  }

  var wxRedrawTimer = null;
  function redrawWxCharts() {
    clearTimeout(wxRedrawTimer);
    wxRedrawTimer = setTimeout(function () {
      document.querySelectorAll(".wxcard").forEach(function (sec) {
        if (!sec._wxData) return;
        var body = sec.querySelector(".wxbody"), slot = sec.querySelector(".wxchart-slot");
        if (!body || !slot) return;
        var c = hourlyChart(sec._wxData, VIEW(), body);
        if (c) slot.innerHTML = c.svg;
      });
    }, 60);
  }
  window.addEventListener("salish:card-resize", redrawWxCharts);
  window.addEventListener("resize", redrawWxCharts);

  function onCard(e) {
    var dt = e.detail || {}, el = dt.el, lat = +dt.lat, lon = +dt.lon;
    if (!el || !isFinite(lat) || !isFinite(lon)) return;
    // Map easing can center the strip on this waypoint after the card opens.
    if (el.querySelector(".wp-top")) { privatePoint = ll(lat, lon); return; }
    var body = el.querySelector(".body");
    if (!body || body.querySelector(".wxcard")) return;
    var hasChart = !!body.querySelector("svg.chart");
    var titleEl = el.querySelector(".title h3");
    var sec = cardSection(lat, lon, hasChart, titleEl ? titleEl.textContent.trim() : "");
    var anchor = body.querySelector(".slackbox") || body.querySelector(".chart");
    if (anchor && anchor.parentNode === body) body.insertBefore(sec, anchor.nextSibling);
    else {
      var before = body.querySelector(".sp") || body.querySelector(".src");
      if (before && before.parentNode === body) body.insertBefore(sec, before); else body.appendChild(sec);
    }
  }

  // ---- wire up ----
  function start() {
    var map = window.SalishMap;
    if (!map || strip) return;
    buildStrip();
    // An open tab can cross midnight between network refreshes. Repaint from
    // the existing grid at the boundary, even offline. No extra fetch.
    var boundary;
    function followDate() {
      clearTimeout(boundary);
      if (document.hidden) return;
      var now = Date.now(), end = (Math.floor(now / HOUR) + 1) * HOUR;
      while (dayKey(end) === dayKey(now)) end += HOUR;
      boundary = setTimeout(function () {
        if (!document.hidden && isLive() && current && current.d) renderStrip(current.d);
        followDate();
      }, end - now);
    }
    document.addEventListener("visibilitychange", function () {
      if (!document.hidden && isLive() && current && current.d) renderStrip(current.d);
      followDate();
    });
    followDate();
    var t = null;
    map.on("move", function () {
      clearTimeout(t);
      // Hide old warnings on the first frame outside their forecast point.
      if (current || refreshing) update(map, true);
    });
    map.on("moveend", function () {
      clearTimeout(t);
      // Drop the previous zone now, even if missing predictions prevent a home event.
      // Debounce only the new network request.
      update(map, true);
      t = setTimeout(function () { update(map); }, 600);
    });
    window.addEventListener("salish:home", function () { lastKey = ""; update(map); });
    update(map);
    setInterval(function () {
      if (!document.hidden && navigator.onLine !== false) { current = null; update(map); repaintCards(true); }
    }, TTL);
    window.addEventListener("offline", function () { degraded = true; if (current && current.d) renderStrip(current.d); else unavailable(); repaintCards(); });
    window.addEventListener("online", function () { if (window.SalishMap) { current = null; update(window.SalishMap); repaintCards(true); } });
  }
  window.addEventListener("salish:card", onCard);
  function startAfterPaint() {
    var go = function () { start(); };
    if (window.SalishFetch && window.SalishFetch.afterFirstPaint) window.SalishFetch.afterFirstPaint(go);
    else go();
  }
  if (window.SalishReady && window.SalishMap) startAfterPaint();
  else window.addEventListener("salish:ready", startAfterPaint);
  function cardVisible(sec) {
    return sec.isConnected !== false && !(sec.closest && sec.closest("[hidden]"));
  }
  function repaintCards(refresh) {
    document.querySelectorAll(".wxcard").forEach(function (sec) {
      if (!cardVisible(sec)) return;
      var head = sec.querySelector(".wxh"), sn = sec.dataset.stationName || "";
      if (head) head.innerHTML = (isLive() ? "Next 24 hours" : "Next 24 hours from " + esc(pt(VIEW(), { weekday: "short" }))) + "<span>" + (sn ? "NWS forecast near " + esc(sn) : "NWS forecast") + "</span>";
      if (sec._wxData && sec._wxPaint) sec._wxPaint(sec._wxData);
      // Expire the old all-clear immediately, then check the card's own place, not map center.
      var owner = sec.closest && sec.closest("#card");
      if (refresh && sec._wxRefresh && !(owner && owner.querySelector(".wp-top"))) sec._wxRefresh();
    });
  }
  // Repaint the existing card from its own grid without fetching a different place.
  if (window.SalishTime) window.SalishTime.onChange(function () {
    lastDay = null;
    if (strip && current) renderStrip(current.d);
    else if (strip && !isLive() && strip.querySelector(".wx-obs")) unavailable();
    repaintCards();
  });
  // hours(lat, lon): the NWS gridded hourly wind for a spot (app.js chop state & recon.js NOW).
  // Freshness comes from this grid fetch's own __savedAt marker, never the global strip state.
  function hoursAt(lat, lon) {
    return loadHourly(lat, lon).then(function (d) {
      if (!d.grid) throw new Error("Forecast grid unavailable");
      var savedAt = d.gridSavedAt || 0;
      return {
        hours: gridHours(d.grid), office: d.props && d.props.gridId, updated: d.grid && d.grid.updateTime,
        degraded: !!savedAt, asOf: savedAt ? savedClock(savedAt) : ""
      };
    });
  }
  window.SalishWeather = { hours: hoursAt, day: function () { return lastDay; }, normalizeAlerts: normalizeAlerts, formatWind: formatWind, pickWindObs: pickWindObs, windStaleMs: windStaleMs, windObsHTML: windObsHTML, formatWindAge: formatWindAge, formatMarineLead: formatMarineLead, refresh: function () { current = null; lastKey = ""; windSnapDone = false; if (window.SalishMap) update(window.SalishMap); } };
})();
