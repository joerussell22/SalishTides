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
  var WIND_MAX_SKEW_MS = 5 * 60000, WIND_SLOW_CLOCK_MS = 30 * 60000;
  var MPH_KT = 0.868976, KMH_KT = 0.539957;
  function isPlainObject(v) {
    return !!v && typeof v === "object" && !Array.isArray(v) && Object.prototype.toString.call(v) === "[object Object]";
  }
  function isValidWindFeed(d) {
    return isPlainObject(d) && isPlainObject(d.stations);
  }
  function validWindKt(v) {
    return typeof v === "number" && Number.isFinite(v) && v >= 0;
  }
  function normKt(v) {
    return v === 0 ? 0 : v;
  }
  function roundKt(v) {
    var r = Math.round(v);
    return r === 0 ? 0 : r;
  }
  function validWindDir(v) {
    return typeof v === "number" && Number.isFinite(v) && v >= 0 && v <= 360;
  }
  function reconcileWindFeed(incoming, prev, nowMs, prevSaved, prevDegraded) {
    if (!isValidWindFeed(incoming)) return { invalid: true };
    var inBuilt = parseTs(incoming.generated_utc || "");
    if (Number.isFinite(inBuilt) && inBuilt > nowMs + WIND_MAX_SKEW_MS) return { rejectedFuture: true };
    if (Number.isFinite(inBuilt) && windSnapBuiltHw > 0 && inBuilt < windSnapBuiltHw) return { olderFeed: true };
    var inCached = !!incoming.__fromCache;
    var prevEnvCached = !!(prevSaved || (prev && prev.__fromCache));
    var prevEnvDeg = !!(prevDegraded || (prev && prev.__degraded));
    var nextStations = {}, acceptedAny = false, regressedAny = false;
    var prevStations = isValidWindFeed(prev) ? prev.stations : null;
    Object.keys(incoming.stations).forEach(function (id) {
      var inSt = incoming.stations[id];
      var prevSt = prevStations && Object.prototype.hasOwnProperty.call(prevStations, id) ? prevStations[id] : null;
      if (!isPlainObject(inSt) || inSt.status !== "ok" || !validWindKt(inSt.wind_kt)) {
        nextStations[id] = isPlainObject(inSt) ? Object.assign({}, inSt, { __fromCache: inCached, __degraded: false, __rejectedFuture: false }) : inSt;
        return;
      }
      var inObsMs = parseTs(inSt.observed_utc || "");
      if (!Number.isFinite(inObsMs) || inObsMs > nowMs + WIND_MAX_SKEW_MS || (Number.isFinite(inBuilt) && inObsMs > inBuilt)) {
        nextStations[id] = Object.assign({}, inSt, { __fromCache: inCached, __rejectedFuture: true });
        return;
      }
      var hwMs = windStationHw[id] || 0;
      if (hwMs > 0 && inObsMs < hwMs) {
        regressedAny = true;
        if (isPlainObject(prevSt) && !prevSt.__rejectedFuture) {
          var rowCached = !!(prevSt.__fromCache || prevEnvCached || inCached);
          var rowDeg = !!(prevSt.__degraded || prevEnvDeg);
          nextStations[id] = Object.assign({}, prevSt, { __fromCache: rowCached, __degraded: rowDeg });
        }
        return;
      }
      acceptedAny = true;
      windStationHw[id] = inObsMs;
      nextStations[id] = Object.assign({}, inSt, { __fromCache: inCached, __degraded: false, __rejectedFuture: false });
    });
    if (isFinite(inBuilt) && (!regressedAny || acceptedAny || Object.keys(incoming.stations).length === 0)) {
      if (inBuilt > windSnapBuiltHw) windSnapBuiltHw = inBuilt;
    }
    return { feed: Object.assign({}, incoming, { stations: nextStations }), acceptedAny: acceptedAny, regressedOnly: regressedAny && !acceptedAny };
  }
  var cache = {};
  var windSnap = null, windSnapAt = 0, windSnapDone = false, windSnapSaved = false, windSnapDegraded = false, windSnapGen = 0, windSnapBuiltHw = 0, windStationHw = {};
  var TIMEOUT = 3000, STORE = "st-nws-v1", LAST = "st-wx-last-v2", MAX_AGE = 6 * 3600000;
  var degraded = false, lastReadingAt = 0, refreshing = false, showingSaved = false;
  var liveGate = window.SalishLiveGate || (window.SalishLiveGate = {
    isTrulyLive: function (opts) {
      if (!opts || typeof opts !== "object") return false;
      var online = typeof opts.online === "boolean" ? opts.online
        : typeof opts.offline === "boolean" ? !opts.offline
        : (typeof navigator === "undefined" || navigator.onLine !== false);
      var deg = !!opts.degraded;
      var saved = !!(opts.showingSaved || opts.cached || opts.fromCache);
      var fresh = typeof opts.freshWithinWindow === "boolean" ? opts.freshWithinWindow
        : typeof opts.fresh === "boolean" ? opts.fresh
        : typeof opts.stale === "boolean" ? !opts.stale
        : false;
      return !!(online && !deg && !saved && fresh);
    },
    statusLabel: function (opts) {
      var o = opts || {};
      var online = typeof o.online === "boolean" ? o.online
        : typeof o.offline === "boolean" ? !o.offline
        : (typeof navigator === "undefined" || navigator.onLine !== false);
      var deg = !!o.degraded;
      var saved = !!(o.showingSaved || o.cached || o.fromCache);
      var stamp = o.stamp ? String(o.stamp) : "";
      if (!online || deg) return stamp ? "Offline · last obs " + stamp : "OFFLINE";
      if (saved) return stamp ? "Cached · " + stamp : "CACHED";
      return "LIVE";
    }
  });
  var isTrulyLive = liveGate.isTrulyLive, liveStatusLabel = liveGate.statusLabel;
  // The viewed moment (time.js scrubber); network caching below stays on real time.
  function VIEW() { return window.SalishTime ? window.SalishTime.now() : Date.now(); }
  function isLive() { return !window.SalishTime || window.SalishTime.live(); }
  function otherTripDay() {
    return !!(window.SalishTime && window.SalishTime.differentTripDay && window.SalishTime.differentTripDay());
  }

  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"]/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]; }); }
  function pt(t, o) {
    var ms = parseTs(t);
    if (!Number.isFinite(ms)) return "unknown";
    var clock = window.SalishTime && window.SalishTime.clock ? window.SalishTime.clock(ms) :
      new Date(ms).toLocaleString("en-US", { timeZone: "America/Los_Angeles", hour: "numeric", minute: "2-digit" });
    if (!clock || clock === "unknown") return "unknown";
    if (o && o.weekday) {
      var wd = new Date(ms).toLocaleString("en-US", { timeZone: "America/Los_Angeles", weekday: "short" });
      if (o.dateOnly) return wd;
      return wd + " " + clock;
    }
    return clock;
  }
  function hourLabel(t) { return pt(t); }
  function dayName(t) { var ms = parseTs(t); return Number.isFinite(ms) ? new Date(ms).toLocaleString("en-US", { timeZone: "America/Los_Angeles", weekday: "short" }) : "unknown"; }
  function dayKey(t) { var ms = parseTs(t); return Number.isFinite(ms) ? new Date(ms).toLocaleDateString("en-US", { timeZone: "America/Los_Angeles" }) : ""; }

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
      if (e && e.d && freshEnough(e.t) && Array.isArray(e.cells) && e.cells.includes(key) && wxId(e.d, key) === id) {
        purgeAlertData(e.d, Date.now());
        if (!e.d.alertsCheckedAt && e.t) e.d.alertsCheckedAt = e.t;
        return e;
      }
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
    if (!Number.isFinite(t) || t <= 0) return "unknown";
    var clock = pt(t);
    return dayKey(t) === dayKey(Date.now()) ? clock : dayName(t) + " " + clock;
  }
  function lieFiText() {
    var online = navigator.onLine !== false;
    if (isTrulyLive({ online: online, degraded: degraded, showingSaved: showingSaved, freshWithinWindow: true })) return "";
    if (!lastReadingAt) return (degraded || !online) ? "Offline" : "Cached";
    var stamp = savedClock(lastReadingAt);
    return (degraded || !online) ? "Offline · " + stamp : "Cached · " + stamp;
  }
  function lieFiHTML() {
    var text = lieFiText();
    return text ? '<span class="wx-lie" role="status">' + esc(text) + "</span>" : "";
  }

  // ---- fetch: 3 s abort, last cached body on timeout / network / non-OK ----
  function getJSON(url, sig, isolated) {
    var hit = cache[url], now = Date.now();
    // A shared request that a place change aborted is re-asked for any caller still wanting it.
    if (hit && now - hit.t < TTL) return hit.p.catch(function (e) { if (e && e.placeAbort && !(sig && sig.aborted)) return getJSON(url, sig, isolated); throw e; });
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
        if (!isolated && !degraded) lastReadingAt = Date.now();
        return body;
      })
      .catch(function (err) {
        if (sig && sig.aborted) throw abortErr(); // left this place: no fallback, no degraded flag
        var stored = readJSONStore()[url];
        if (stored && stored.body && freshEnough(stored.t)) {
          // A backup is never a fresh hit on the next online retry.
          if (cache[url] && cache[url].p === p) delete cache[url];
          if (!isolated) {
            degraded = true;
            lastReadingAt = lastReadingAt ? Math.min(lastReadingAt, stored.t) : stored.t;
          }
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
  function points(lat, lon, sig, isolated) {
    if (inCanada(+lat, +lon)) { var e = new Error("canada"); e.canada = true; return Promise.reject(e); }
    return getJSON(API + "/points/" + ll(lat, lon), sig, isolated).then(function (d) {
      var props = d.properties;
      if (props && typeof props === "object") props.__savedAt = d.__savedAt || 0;
      return props;
    });
  }

  // Marine zone (PZZxxx) for a spot. Points on the water name it directly; for
  // a point on land (a launch, a pier) look a few km out in four directions.
  // Inland Eastern WA (east of Cascades, lon > -121.0) has no coastal marine zone.
  function marineZone(lat, lon, props, sig, isolated) {
    var fz = props && props.forecastZone ? props.forecastZone.split("/").pop() : "";
    if (/^PZZ\d{3}$/.test(fz)) return Promise.resolve({ zone: fz, complete: true });
    if (Number.isFinite(+lon) && +lon > -121.0) return Promise.resolve({ zone: null, complete: true });
    // getJSON already shares lookups for their TTL. Do not memoize a temporary gap as inland.
    var tries = [[0, 0], [0, -0.07], [0, 0.07], [0.05, 0], [-0.05, 0]];
    var i = 0, complete = true;
    function next() {
      if (i >= tries.length) return { zone: null, complete: complete };
      var t = tries[i++];
      return getJSON(API + "/zones?type=marine&point=" + ll(lat + t[0], lon + t[1]), sig, isolated).then(function (d) {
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
  function zoneName(id, sig, isolated) {
    return getJSON(API + "/zones/forecast/" + id, sig, isolated).then(function (d) { return d.properties && d.properties.name; }, function () { return null; });
  }

  function resolveAlertEnd(p) {
    if (!p || typeof p !== "object") return { str: "", ms: NaN, malformed: false };
    var hasEnds = p.ends != null && String(p.ends).trim() !== "";
    var hasExp = p.expires != null && String(p.expires).trim() !== "";
    if (hasEnds) {
      var ems = parseTs(p.ends);
      if (Number.isFinite(ems)) return { str: p.ends, ms: ems, malformed: false };
      if (hasExp) {
        var xms = parseTs(p.expires);
        if (Number.isFinite(xms)) return { str: p.expires, ms: xms, malformed: false };
      }
      return { str: "", ms: NaN, malformed: true };
    }
    if (hasExp) {
      var xms2 = parseTs(p.expires);
      if (Number.isFinite(xms2)) return { str: p.expires, ms: xms2, malformed: false };
      return { str: "", ms: NaN, malformed: true };
    }
    return { str: "", ms: NaN, malformed: false };
  }

  function isAlertExpired(p, now) {
    if (!p) return true;
    var end = resolveAlertEnd(p);
    return Number.isFinite(end.ms) && end.ms <= now;
  }

  function purgeAlertData(d, nowMs) {
    if (!d || !Array.isArray(d.alerts) || !d.alerts.length) return false;
    var now = nowMs != null ? nowMs : Date.now();
    var kept = d.alerts.filter(function (a) { return a && !isAlertExpired(a, now); });
    if (kept.length === d.alerts.length) return false;
    d.alerts = kept;
    d.alertsExpired = true;
    return true;
  }

  function purgeExpiredAlerts(nowMs) {
    var now = nowMs != null ? nowMs : Date.now();
    var changed = false;
    if (current && current.d && purgeAlertData(current.d, now)) changed = true;
    if (lastDay && Array.isArray(lastDay.alerts) && lastDay.alerts.length) {
      var keptDay = lastDay.alerts.filter(function (a) { return a && !isAlertExpired(a, now); });
      if (keptDay.length !== lastDay.alerts.length) {
        lastDay.alerts = keptDay;
        lastDay.alertsFailed = true;
        lastDay.alertsCurrent = false;
        changed = true;
      }
    }
    if (typeof document !== "undefined" && document.querySelectorAll) {
      document.querySelectorAll(".wxcard").forEach(function (sec) {
        if (sec._wxData && purgeAlertData(sec._wxData, now)) changed = true;
      });
      document.querySelectorAll("[data-rb-alerts]").forEach(function (host) {
        if (host._wxData && purgeAlertData(host._wxData, now)) changed = true;
      });
    }
    try {
      var s = readJSONStore(), storeDirty = false, k;
      for (k in s) {
        if (k.indexOf("/alerts/active") < 0) continue;
        var body = s[k] && s[k].body;
        if (body && Array.isArray(body.features) && body.features.length) {
          var kf = body.features.filter(function (f) { return f && f.properties && !isAlertExpired(f.properties, now); });
          if (kf.length !== body.features.length) {
            body.features = kf;
            body.__expiredPurged = true;
            storeDirty = true;
            changed = true;
            delete cache[k];
          }
        }
      }
      if (storeDirty) localStorage.setItem(STORE, JSON.stringify(s));
    } catch (e) { /* quota */ }
    try {
      var la = readLastAll(), lastDirty = false, id;
      for (id in la) {
        var entry = la[id];
        if (entry && entry.d && purgeAlertData(entry.d, now)) {
          entry.d.alertsLive = false;
          lastDirty = true;
          changed = true;
        }
      }
      if (lastDirty) localStorage.setItem(LAST, JSON.stringify(la));
    } catch (e) { /* quota */ }
    if (changed) {
      Object.keys(cache).forEach(function (u) { if (u.indexOf("/alerts/active") >= 0) delete cache[u]; });
    }
    return changed;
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
      var end = resolveAlertEnd(p);
      if (end.malformed) return;
      if (Number.isFinite(end.ms) && end.ms <= ref) return;
      if (!isL) {
        var onStr = p.onset || p.effective || "";
        var onMs = onStr ? parseTs(onStr) : NaN;
        if (Number.isFinite(onMs) && onMs > ref + 12 * HOUR) return;
      }
      out.push(p);
    });
    out.sort(function (a, b) {
      var dr = rank(b) - rank(a);
      if (dr) return dr;
      var ea = resolveAlertEnd(a).ms || Infinity;
      var eb = resolveAlertEnd(b).ms || Infinity;
      return ea - eb;
    });
    return out.filter(function (p) {
      var key = String(p.event || "").trim().toLowerCase() + "|" + resolveAlertEnd(p).str;
      if (seen[key]) return false;
      seen[key] = 1;
      return true;
    });
  }

  // Active alerts for the spot itself plus its marine zone, de-duplicated.
  function alerts(lat, lon, zone, sig, isolated) {
    var reqs = [getJSON(API + "/alerts/active?point=" + ll(lat, lon), sig, isolated)];
    if (zone) reqs.push(getJSON(API + "/alerts/active/zone/" + zone, sig, isolated));
    // Keep a real warning even if the other request fails. Only a complete check can report silence.
    return Promise.all(reqs.map(function (p) { return p.catch(function () { return null; }); })).then(function (rs) {
      var raw = [], live = rs.every(function (r) {
        return r && !r.__savedAt && !r.__expiredPurged && r.__receivedAt && Array.isArray(r.features) &&
          r.features.every(function (f) { return f && f.properties && f.properties.event && !resolveAlertEnd(f.properties).malformed; });
      });
      // Zone (marine) bulletins go in first so normalizeAlerts() keeps the marine copy of a duplicate.
      [1, 0].forEach(function (i) {
        var r = rs[i]; if (!r || !Array.isArray(r.features)) return;
        r.features.forEach(function (f) { if (f && f.properties) raw.push(Object.assign({}, f.properties, { __marine: i === 1 })); });
      });
      var now = Date.now();
      var hadExpired = raw.some(function (p) { return p && isAlertExpired(p, now); });
      var out = normalizeAlerts(raw, now, true);
      out.__live = live && (!raw.length || !!out.length);
      out.__expired = hadExpired && !out.length;
      // Preserve last check timestamp (epoch ms) when live, backed by saved cache, or partial-success with active/expired alerts.
      if (out.__live) {
        out.__checkedAt = Math.min.apply(null, rs.map(function (r) { return r.__receivedAt; }));
        out.__fromSaved = false;
      } else {
        var savedTimes = rs.map(function (r) { return r && r.__savedAt > 0 ? r.__savedAt : 0; }).filter(function (t) { return t > 0; });
        var liveTimes = rs.map(function (r) { return r && r.__receivedAt > 0 ? r.__receivedAt : 0; }).filter(function (t) { return t > 0; });
        var times = savedTimes.length ? savedTimes.concat(liveTimes) : ((out.__expired || out.length > 0) ? liveTimes : []);
        out.__checkedAt = times.length ? Math.min.apply(null, times) : 0;
        out.__fromSaved = savedTimes.length > 0;
      }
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
    var myGen = ++windSnapGen;
    var ctl = new AbortController();
    var timer = setTimeout(function () { ctl.abort(); }, TIMEOUT);
    return fetch(WIND_URL, { cache: "no-store", signal: ctl.signal })
      .then(function (r) {
        if (!r.ok) throw new Error("HTTP " + r.status);
        var h = r && r.headers;
        var fromCache = !!(h && typeof h.get === "function" && (h.get("x-st-from-cache") === "1" || h.get("X-Salish-Cached") === "1" || h.get("x-salish-cached") === "1"));
        return r.json().then(function (body) {
          if (isPlainObject(body)) body.__fromCache = fromCache || !!body.__fromCache;
          return body;
        });
      })
      .then(function (body) {
        if (myGen !== windSnapGen) return windSnap;
        if (!isValidWindFeed(body)) throw new Error("bad wind json");
        var now = Date.now();
        var fromCache = !!body.__fromCache;
        var rec = reconcileWindFeed(body, windSnap, now, windSnapSaved, windSnapDegraded);
        if (rec.rejectedFuture) {
          windSnapAt = now; windSnapDone = true;
          windSnapDegraded = true;
          if (windSnap) windSnapSaved = true;
          return windSnap;
        }
        if (rec.olderFeed) {
          windSnapAt = now; windSnapDone = true;
          if (fromCache) { windSnapSaved = true; windSnapDegraded = false; }
          return windSnap;
        }
        windSnap = rec.feed; windSnapAt = now; windSnapDone = true;
        windSnapSaved = fromCache || (rec.regressedOnly && windSnapSaved);
        windSnapDegraded = rec.regressedOnly ? windSnapDegraded : false;
        return windSnap;
      })
      .catch(function () {
        if (myGen !== windSnapGen) return windSnap;
        windSnapAt = Date.now(); windSnapDone = true;
        windSnapDegraded = true;
        if (windSnap) windSnapSaved = true;
        return windSnap;
      })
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
    if (!isValidWindFeed(data) || !isFinite(lat) || !isFinite(lon)) return null;
    var now = nowMs != null ? nowMs : Date.now();
    var cap = maxNm != null ? maxNm : WIND_MAX_NM;
    var winMs = windStaleMs(data);
    // A reading dated after the feed that carries it was built cannot exist, so it is not a reading: a station's clock can be
    // wrong, and one that is ahead would read "<1m ago" until the real clock caught up with it. Also check wall clock directly
    // so future observations (+60m) with absent or future build timestamps are rejected (<= 5m skew allowed for live drift).
    var builtMs = parseTs(data.generated_utc || "");
    var cos = Math.cos(lat * Math.PI / 180), bestFresh = null, bestFreshNm = Infinity, bestStale = null, bestStaleNm = Infinity;
    Object.keys(data.stations).forEach(function (id) {
      var s = data.stations[id];
      if (!isPlainObject(s) || s.__rejectedFuture || s.status !== "ok" || typeof s.lat !== "number" || !Number.isFinite(s.lat) || typeof s.lon !== "number" || !Number.isFinite(s.lon) || !validWindKt(s.wind_kt)) return;
      var obsMs = parseTs(s.observed_utc || "");
      if (!Number.isFinite(obsMs) || (Number.isFinite(builtMs) && obsMs > builtMs)) return;
      if (!Number.isFinite(builtMs) && obsMs > now + WIND_MAX_SKEW_MS) return;
      if (Number.isFinite(builtMs) && obsMs > now + WIND_SLOW_CLOCK_MS) return;
      var distNm = Math.hypot((s.lat - lat) * 60, (s.lon - lon) * 60 * cos);
      if (distNm > cap) return;
      var obsAge = Math.max(0, now - obsMs);
      var isStale = !(winMs > 0) || obsAge > winMs || obsMs > now + WIND_MAX_SKEW_MS;
      if (!isStale) {
        if (distNm < bestFreshNm) { bestFreshNm = distNm; bestFresh = { id: id, s: s, obsMs: obsMs, distNm: distNm }; }
      } else if (distNm < bestStaleNm) {
        bestStaleNm = distNm; bestStale = { id: id, s: s, obsMs: obsMs, distNm: distNm };
      }
    });
    var best = bestFresh || bestStale;
    if (!best) return null;
    var ageMs = Math.max(0, now - best.obsMs);
    var windKt = normKt(best.s.wind_kt);
    var gustKt = validWindKt(best.s.gust_kt) ? normKt(best.s.gust_kt) : null;
    var dirDeg = validWindDir(best.s.wind_dir_deg) ? normKt(best.s.wind_dir_deg) : null;
    return {
      id: best.id, name: best.s.name || best.id, status: "ok", wind_kt: windKt, gust_kt: gustKt,
      wind_dir_deg: dirDeg, observed_utc: best.s.observed_utc, obsMs: best.obsMs, _nowMs: now,
      ageMs: ageMs, stale: !(winMs > 0) || ageMs > winMs || best.obsMs > now + WIND_MAX_SKEW_MS, dist_nm: Math.round(best.distNm * 10) / 10, source_url: best.s.source_url || "",
      fromCache: !!(best.s.__fromCache || (data && data.__fromCache)),
      degraded: !!(best.s.__degraded || (data && data.__degraded))
    };
  }
  function windMarkerState(obs, station, nowMs, opts) {
    var now = nowMs != null ? nowMs : Date.now();
    var validFeed = isValidWindFeed(obs);
    var winMs = validFeed ? windStaleMs(obs) : 0;
    var builtMs = validFeed ? parseTs((obs && obs.generated_utc) || "") : NaN;
    var st = isPlainObject(station) ? station : null;
    var obsMs = st && st.observed_utc ? parseTs(st.observed_utc) : NaN;
    var statusOk = !!(st && st.status === "ok");
    var validWind = !!(st && validWindKt(st.wind_kt));
    var futureObs = !!(st && st.__rejectedFuture) || (Number.isFinite(obsMs) && obsMs > now + WIND_MAX_SKEW_MS);
    var afterBuild = Number.isFinite(obsMs) && Number.isFinite(builtMs) && obsMs > builtMs;
    var stale = !Number.isFinite(obsMs) || !(winMs > 0) || now - obsMs > winMs || afterBuild || futureObs;
    var fresh = !!(statusOk && validWind && !stale);
    var o = opts || {};
    var online = typeof o.online === "boolean" ? o.online : (navigator.onLine !== false);
    var deg = !!(o.degraded || (st && st.__degraded) || (obs && obs.__degraded));
    var saved = !!(o.showingSaved || o.cached || o.fromCache || (st && st.__fromCache) || (obs && obs.__fromCache));
    var live = isTrulyLive({ online: online, degraded: deg, showingSaved: saved, freshWithinWindow: fresh });
    var stamp = isFinite(obsMs) && !futureObs ? pt(obsMs, { weekday: true }) : "";
    var badge = (!statusOk || !validWind) ? "NO DATA"
      : stale ? "STALE"
      : live ? "WIND"
      : (!online || deg ? "OFFLINE" : (saved ? "CACHED" : "NO DATA"));
    var statusText = live ? ""
      : fresh ? liveStatusLabel({ online: online, degraded: deg, showingSaved: saved, stamp: stamp })
      : (futureObs ? "Unverified observation time — live wind unavailable"
        : (stale && statusOk && validWind && isFinite(obsMs) ? "Last observed " + stamp + " — live wind unavailable" : "No live reading"));
    return { live: live, fresh: fresh, stale: stale, ok: live, obsMs: obsMs, badge: badge, statusText: statusText };
  }
  function formatWindAge(ageMs, stale) {
    if (!isFinite(ageMs)) return "";
    var m = Math.floor(Math.max(0, ageMs) / 60000);
    var dur = m < 1 ? "<1m" : m < 60 ? m + "m" : Math.floor(m / 60) + "h" + (m % 60 ? " " + (m % 60) + "m" : "");
    return stale ? "stale · " + dur + " old" : dur + " ago";
  }
  function nwsOfficeOf(props) {
    var raw = props && (props.gridId || props.cwa) ? String(props.gridId || props.cwa).trim().toUpperCase() : "";
    return /^[A-Z]{3}$/.test(raw) ? raw : "";
  }
  function isKnownSaltwater(lat, lon, meta) {
    if (meta && meta.isMarine === true) return true;
    if (meta && meta.isMarine === false) return false;
    var ptKey = Number.isFinite(+lat) && Number.isFinite(+lon) ? ll(+lat, +lon) : "";
    if (!ptKey) return false;
    var ov = window.SalishOverview && typeof window.SalishOverview.getTarget === "function" ? window.SalishOverview.getTarget() : null;
    if (ov && Number.isFinite(ov.lat) && Number.isFinite(ov.lon) && ll(ov.lat, ov.lon) === ptKey) {
      if (ov.is_marine === true) return true;
      if (ov.is_marine === false) return false;
    }
    var home = window.SalishHome;
    if (home && Number.isFinite(home.lat) && Number.isFinite(home.lon) && ll(home.lat, home.lon) === ptKey) {
      if (home.inland === true || home.marine === false) return false;
      if (home.inland === false || home.marine === true) return true;
      if (home.inland !== true && (!!home.id || !!home.tide)) return true;
    }
    return false;
  }
  function resolveAlertScope(d, meta) {
    if (d && typeof d === "object") {
      var z = d.zone && /^PZZ\d{3}$/.test(String(d.zone)) ? String(d.zone) : "";
      var hasMarineAlert = Array.isArray(d.alerts) && d.alerts.some(function (a) { return !!(a && (a.__marine === true || a.marine === true)); });
      if (z || hasMarineAlert) return "marine";
      var lat = Number.isFinite(d.lat) ? d.lat : (meta && Number.isFinite(meta.lat) ? meta.lat : NaN);
      var lon = Number.isFinite(d.lon) ? d.lon : (meta && Number.isFinite(meta.lon) ? meta.lon : NaN);
      if (isKnownSaltwater(lat, lon, meta || d.cardMeta) || d.alertsScope === "marine_unverified") return "marine_unverified";
      if (d.zoneComplete === true || d.alertsScope === "point") return "point";
      return "unknown";
    }
    if (isKnownSaltwater(meta && meta.lat, meta && meta.lon, meta)) return "marine_unverified";
    return "unknown";
  }
  function buildAlertVerifyLink(opts) {
    var o = opts || {};
    var scope = o.scope || "unknown";
    var office = o.office && /^[A-Z]{3}$/.test(String(o.office).toUpperCase()) ? String(o.office).toUpperCase() : "";
    var priv = !!o.isPrivate;
    if (priv) return { url: "https://www.weather.gov/", label: "weather.gov", marineVerifyUrl: "" };
    var lat = o.lat != null && Number.isFinite(+o.lat) ? +o.lat : null;
    var lon = o.lon != null && Number.isFinite(+o.lon) ? +o.lon : null;
    var marineVerifyUrl = scope === "marine_unverified" ? "https://www.weather.gov/marine" : "";
    if (lat == null || lon == null) {
      var fallbackUrl = (scope === "marine" || scope === "marine_unverified")
        ? "https://www.weather.gov/marine"
        : "https://www.weather.gov/";
      return { url: fallbackUrl, label: "weather.gov", marineVerifyUrl: marineVerifyUrl };
    }
    if (scope === "marine" && office === "SEW") {
      return { url: "https://www.weather.gov/sew/", label: "weather.gov/sew", marineVerifyUrl: "" };
    }
    return {
      url: "https://forecast.weather.gov/MapClick.php?lat=" + lat.toFixed(3) + "&lon=" + lon.toFixed(3),
      label: "weather.gov",
      marineVerifyUrl: marineVerifyUrl
    };
  }
  function verifyLinkAnchorHTML(url, label) {
    if (url === "https://www.weather.gov/sew/" && label === "weather.gov/sew") {
      return '<a href="https://www.weather.gov/sew/" target="_blank" rel="noopener noreferrer">weather.gov/sew ↗</a>';
    }
    var safeUrl = /^https:\/\/[a-z0-9.-]*weather\.gov(?:\/|$)/i.test(String(url || "")) ? String(url) : "https://www.weather.gov/";
    var safeLabel = label || "weather.gov";
    return '<a href="' + esc(safeUrl) + '" target="_blank" rel="noopener noreferrer">' + esc(safeLabel) + ' ↗</a>';
  }
  function alertMetaFields(opts) {
    var o = opts || {};
    var scope = o.scope || "unknown";
    var zone = o.zone && /^PZZ\d{3}$/.test(String(o.zone)) ? String(o.zone) : "";
    var office = o.office && /^[A-Z]{3}$/.test(String(o.office).toUpperCase()) ? String(o.office).toUpperCase() : "";
    var priv = !!o.isPrivate;
    var lat = !priv && o.lat != null && Number.isFinite(+o.lat) ? +o.lat : null;
    var lon = !priv && o.lon != null && Number.isFinite(+o.lon) ? +o.lon : null;
    var link = buildAlertVerifyLink({ scope: scope, office: office, lat: lat, lon: lon, isPrivate: priv });
    return {
      alertsScope: scope,
      alertsZone: zone,
      alertsOffice: office,
      alertsLat: lat,
      alertsLon: lon,
      alertsVerifyUrl: link.url,
      alertsVerifyLabel: link.label,
      alertsMarineVerifyUrl: link.marineVerifyUrl
    };
  }
  function staleAdvisoryText(checkedMs, scope) {
    var eff = scope === undefined ? "marine" : scope;
    var stamp = Number.isFinite(checkedMs) && checkedMs > 0 ? savedClock(checkedMs) : "unknown";
    if (eff === "marine") return "Marine advisories stale \u2014 last checked " + stamp + " PT (verify NWS)";
    if (eff === "marine_unverified") return "NWS alerts stale (Marine coverage unverified) \u2014 last checked " + stamp + " PT (verify NWS)";
    return "NWS alerts stale \u2014 last checked " + stamp + " PT (verify NWS)";
  }
  // Active bulletins have their own clock. The scrubber selects forecast hours only.
  function alertView(d, isolated) {
    var now = Date.now();
    purgeAlertData(d, now);
    var checked = d && d.alertsCheckedAt > 0 ? d.alertsCheckedAt : 0;
    var scope = resolveAlertScope(d, d && d.cardMeta);
    var zone = d && d.zone && /^PZZ\d{3}$/.test(String(d.zone)) ? String(d.zone) : "";
    var office = nwsOfficeOf(d && d.props);
    var cardEl = !isolated && typeof document !== "undefined" && document.getElementById ? document.getElementById("card") : null;
    var stripPriv = !isolated && (lastKey === "private" ||
      !!(window.SalishGPS && window.SalishGPS.active && window.SalishGPS.active()) ||
      !!(cardEl && !cardEl.hidden && cardEl.querySelector && cardEl.querySelector(".wp-top")) ||
      (!!privatePoint && d && d.lat != null && d.lon != null && Number.isFinite(+d.lat) && Number.isFinite(+d.lon) && ll(+d.lat, +d.lon) === privatePoint));
    var isPriv = !!(d && d.isPrivate) || stripPriv;
    var lat = !isPriv && d && d.lat != null && Number.isFinite(+d.lat) ? +d.lat : null;
    var lon = !isPriv && d && d.lon != null && Number.isFinite(+d.lon) ? +d.lon : null;
    var link = buildAlertVerifyLink({ scope: scope, office: office, lat: lat, lon: lon, isPrivate: isPriv });
    var currentCheck = isTrulyLive({
      online: navigator.onLine !== false,
      degraded: isolated ? !!(d && d.gridSavedAt) : degraded,
      showingSaved: isolated ? !!(d && (d.pointSavedAt || d.gridSavedAt)) : (showingSaved || !!(d && d.pointSavedAt)),
      freshWithinWindow: !!(d && d.alertsLive && Array.isArray(d.alerts) && !d.alertsExpired && checked > 0 && checked <= now && now - checked < TTL)
    });
    var list = normalizeAlerts(d && d.alerts, now, true);
    // Expiry can remove a notice. Only an actually empty result can establish a clear check.
    // Unverified marine coverage must never report an all-clear.
    return {
      list: list,
      checked: currentCheck ? checked : 0,
      lastChecked: checked,
      clear: !!currentCheck && isLive() && !otherTripDay() && !d.alerts.length && scope !== "marine_unverified",
      scope: scope,
      zone: zone,
      office: office,
      lat: lat,
      lon: lon,
      isPrivate: isPriv,
      verifyUrl: link.url,
      verifyLabel: link.label,
      marineVerifyUrl: link.marineVerifyUrl
    };
  }
  function formatMarineLead(list, failed, zone, checkedMs, lastCheckedMs, scope) {
    var validZone = zone && /^PZZ\d{3}$/.test(String(zone)) ? String(zone) : "";
    var hasMarineAlert = Array.isArray(list) && list.some(function (a) { return !!(a && (a.__marine === true || a.marine === true)); });
    var effScope = (validZone || hasMarineAlert) ? "marine" : (scope || "point");
    if (list && list.length) {
      var marine = list.filter(function (a) { return a.__marine || a.marine; });
      var top = marine.length ? marine[0] : list[0], lvl = alertClass(top);
      var txt = top.event + (list.length > 1 ? " +" + (list.length - 1) : "");
      if (!isLive() || otherTripDay()) txt = (checkedMs ? "Current NWS · " : "NWS bulletin · ") + txt;
      var staleNote = (isLive() && !checkedMs && (lastCheckedMs > 0 || arguments.length >= 5)) ? staleAdvisoryText(lastCheckedMs, effScope) : "";
      var unverifiedMarine = isLive() && effScope === "marine_unverified";
      var note = staleNote || (unverifiedMarine ? "Marine coverage unverified \u2014 verify NWS" : "");
      var shortSuffix = unverifiedMarine ? " · Marine unverified" : " · Stale";
      var html = '<span class="wx-adv ' + lvl + '" title="' + esc(txt) + '"></span><span class="wx-advt ' + lvl + '">' + esc(txt) + "</span>" +
        (note ? '<span class="wx-warn-off"><span class="wx-warn-full"> · ' + esc(note) + '</span><span class="wx-warn-short">' + shortSuffix + "</span></span>" : "");
      return {
        kind: "alert", level: lvl, top: top,
        stale: !!staleNote || unverifiedMarine,
        marineUnverified: effScope === "marine_unverified",
        staleText: note,
        text: note ? txt + " · " + note : txt,
        shortText: unverifiedMarine ? txt + " · Marine unverified" : txt,
        html: html
      };
    }
    if (!isLive() || otherTripDay()) return {
      kind: "unknown", level: "unknown", text: "Alerts for the selected time are unknown", shortText: "Alerts unknown",
      html: '<span class="wx-warn-off"><span class="wx-warn-full">Alerts for the selected time are unknown</span><span class="wx-warn-short">Alerts unknown</span></span>'
    };
    if (effScope === "marine_unverified") {
      if (!checkedMs && lastCheckedMs > 0) {
        var staleUnv = staleAdvisoryText(lastCheckedMs, "marine_unverified");
        return {
          kind: "unknown", level: "unknown", stale: true, marineUnverified: true, staleText: staleUnv, text: staleUnv, shortText: "Marine unverified",
          html: '<span class="wx-warn-off"><span class="wx-warn-full">' + esc(staleUnv) + '</span><span class="wx-warn-short">Marine unverified</span></span>'
        };
      }
      var unvTxt = "Marine coverage unverified \u2014 verify NWS";
      return {
        kind: "unknown", level: "unknown", stale: true, marineUnverified: true, staleText: unvTxt, text: unvTxt, shortText: "Marine unverified",
        html: '<span class="wx-warn-off"><span class="wx-warn-full">' + esc(unvTxt) + '</span><span class="wx-warn-short">Marine unverified</span></span>'
      };
    }
    if (!validZone && failed) {
      if (lastCheckedMs > 0) {
        var staleInland = staleAdvisoryText(lastCheckedMs, effScope);
        return {
          kind: "unknown", level: "unknown", stale: true, text: staleInland, shortText: "Alerts stale",
          html: '<span class="wx-warn-off"><span class="wx-warn-full">' + esc(staleInland) + '</span><span class="wx-warn-short">Alerts stale</span></span>'
        };
      }
      return {
        kind: "unknown", level: "unknown", text: "NWS alerts unavailable", shortText: "Alerts n/a",
        html: '<span class="wx-warn-off"><span class="wx-warn-full">NWS alerts unavailable</span><span class="wx-warn-short">Alerts n/a</span></span>'
      };
    }
    if (!validZone) return { kind: "none", level: "none", text: "", html: "" };
    if (failed || list == null || !checkedMs) {
      if (lastCheckedMs > 0) {
        var staleTxt = staleAdvisoryText(lastCheckedMs, "marine");
        return {
          kind: "unknown", level: "unknown", stale: true, text: staleTxt, shortText: "Advisories stale",
          html: '<span class="wx-warn-off"><span class="wx-warn-full">' + esc(staleTxt) + '</span><span class="wx-warn-short">Advisories stale</span></span>'
        };
      }
      return {
        kind: "unknown", level: "unknown", text: "Marine warnings unavailable", shortText: "Warnings n/a",
        html: '<span class="wx-warn-off"><span class="wx-warn-full">Marine warnings unavailable</span><span class="wx-warn-short">Warnings n/a</span></span>'
      };
    }
    var clk = pt(checkedMs);
    var full = "No NWS marine warnings · " + validZone + " · checked " + clk;
    var shortTxt = "No marine warnings · checked " + clk;
    return {
      kind: "clear", level: "ok", text: full, shortText: shortTxt,
      html: '<span class="wx-warn-ok"><span class="wx-warn-full">' + esc(full) + '</span><span class="wx-warn-short">' + esc(shortTxt) + "</span></span>"
    };
  }
  function windObsHTML(obs, opts) {
    if (!isPlainObject(obs) || obs.__rejectedFuture || !validWindKt(obs.wind_kt) || (obs.status != null && obs.status !== "ok")) return { live: false, text: "", html: "" };
    var o = opts || {};
    var now = o.nowMs != null ? o.nowMs : (typeof obs._nowMs === "number" && isFinite(obs._nowMs) ? obs._nowMs : Date.now());
    if (!isFinite(obs.obsMs) || obs.obsMs > now + WIND_MAX_SKEW_MS) return { live: false, text: "", html: "" };
    var online = typeof o.online === "boolean" ? o.online : (navigator.onLine !== false);
    var deg = typeof o.degraded === "boolean" ? o.degraded : (degraded || windSnapDegraded || !!obs.degraded);
    var saved = typeof o.showingSaved === "boolean" ? o.showingSaved : (showingSaved || windSnapSaved || !!obs.fromCache || !!(windSnap && windSnap.__fromCache));
    var obsLive = isTrulyLive({ online: online, degraded: deg, showingSaved: saved, freshWithinWindow: !obs.stale });
    var dir = validWindDir(obs.wind_dir_deg) ? dirName(obs.wind_dir_deg) : "";
    var w = roundKt(obs.wind_kt), g = validWindKt(obs.gust_kt) ? roundKt(obs.gust_kt) : null;
    var spd = (g != null && g > w ? w + "/" + g : w) + " kt";
    var stamp = pt(obs.obsMs), age = formatWindAge(obs.ageMs, obs.stale);
    var nonLiveLabel = (!obs.stale && !obsLive) ? liveStatusLabel({ online: online, degraded: deg, showingSaved: saved, stamp: stamp }) : "";
    var meta = obs.stale ? (obs.id + " · " + stamp + " · stale")
      : nonLiveLabel ? (obs.id + " · " + nonLiveLabel)
      : (obs.id + " · " + stamp + " · " + age);
    var textMeta = nonLiveLabel ? (obs.id + ", " + nonLiveLabel) : (obs.id + ", " + stamp + ", " + age);
    return {
      live: obsLive,
      text: (dir ? dir + " " : "") + spd + " (" + textMeta + ")",
      html: '<span class="wx-obs' + (obs.stale || !obsLive ? " is-stale" : "") + '">' + arrow(validWindDir(obs.wind_dir_deg) ? obs.wind_dir_deg : NaN) + (dir ? "<b>" + esc(dir) + "</b> " : "") + esc(spd) + ' <span class="wx-age">' + esc(meta) + "</span></span>"
    };
  }

  // ---- parsing helpers ----
  var DIRS = { N: 0, NNE: 22.5, NE: 45, ENE: 67.5, E: 90, ESE: 112.5, SE: 135, SSE: 157.5, S: 180, SSW: 202.5, SW: 225, WSW: 247.5, W: 270, WNW: 292.5, NW: 315, NNW: 337.5 };
  var NAMES = ["N", "NNE", "NE", "ENE", "E", "ESE", "SE", "SSE", "S", "SSW", "SW", "WSW", "W", "WNW", "NW", "NNW"];
  function toDeg(dir) { return typeof dir === "number" ? (validWindDir(dir) ? normKt(dir) : NaN) : DIRS[dir]; }
  function dirName(dir) {
    if (typeof dir === "number") return validWindDir(dir) ? NAMES[Math.round(normKt(dir) / 22.5) % 16] : "";
    return typeof dir === "string" && Object.prototype.hasOwnProperty.call(DIRS, dir) ? dir : "";
  }
  function arrow(fromDir, cls) {
    var d = toDeg(fromDir);
    if (d == null || !Number.isFinite(d)) return "";
    // Arrow points where the wind is blowing to (wind "from S" points north).
    return '<svg class="' + (cls || "warr") + '" viewBox="0 0 24 24" aria-hidden="true" style="transform:rotate(' + ((d + 180) % 360) + 'deg)"><path d="M12 2 19 20 12 16 5 20Z"/></svg>';
  }
  // Expand an NWS gridpoint series ("2026-12-23T03:00:00+00:00/PT2H") into hourly values.
  // Tolerates null/missing/malformed validTime & non-finite values without throwing or emitting NaN,
  // enforces declared coverage bounds where provided, and preserves exact absolute hour slots.
  // Kept self-contained here so sliced grid/rain VM tests execute with full validation intact.
  var MIN_MS = Date.UTC(2000, 0, 1, 0, 0, 0), MAX_MS = Date.UTC(2100, 0, 1, 0, 0, 0) - 1;
  var ISO_RE = /^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2})(?::(\d{2})(?:\.(\d{1,9}))?)?(Z|[+-]\d{2}:?\d{2})?)?$/i;
  var DUR_RE = /^P(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?)?$/;
  function validYMD(y, m, d) {
    if (y < 2000 || y > 2099 || m < 1 || m > 12 || d < 1 || d > 31) return false;
    var chk = new Date(Date.UTC(y, m - 1, d));
    return chk.getUTCFullYear() === y && chk.getUTCMonth() === m - 1 && chk.getUTCDate() === d;
  }
  function inCoverage(ms, bounds) {
    if (!Number.isFinite(ms) || ms < MIN_MS || ms > MAX_MS) return false;
    if (!bounds) return true;
    if (bounds.invalid) return false;
    if (Number.isFinite(bounds.min) && ms < bounds.min) return false;
    if (Number.isFinite(bounds.max) && (bounds.exclusiveMax ? ms >= bounds.max : ms > bounds.max)) return false;
    return true;
  }
  function parseTs(v, bounds) {
    if (typeof window !== "undefined" && window.SalishTime && typeof window.SalishTime.parse === "function") return window.SalishTime.parse(v, bounds);
    var ms = NaN;
    if (typeof v === "number") ms = v;
    else if (v instanceof Date || Object.prototype.toString.call(v) === "[object Date]") ms = v.getTime();
    else if (typeof v === "string") {
      var s = v.trim(), m = ISO_RE.exec(s);
      if (!m) return NaN;
      if (!validYMD(+m[1], +m[2], +m[3])) return NaN;
      if (m[4] != null) {
        var hh = +m[4], mi = +m[5], ss = m[6] != null ? +m[6] : 0;
        if (hh > 23 || mi > 59 || ss > 59) return NaN;
        if (m[8] && m[8] !== "Z" && m[8] !== "z") {
          var off = m[8].slice(1).replace(":", "");
          if (+off.slice(0, 2) > 23 || +off.slice(2, 4) > 59) return NaN;
        }
      }
      ms = Date.parse(s);
    } else return NaN;
    return inCoverage(ms, bounds) ? ms : NaN;
  }
  function parseDurationMs(durStr) {
    if (typeof durStr !== "string") return NaN;
    var s = durStr.trim();
    if (!s || s === "P" || s === "PT") return NaN;
    var m = DUR_RE.exec(s);
    if (!m || (m[1] == null && m[2] == null && m[3] == null && m[4] == null)) return NaN;
    var ms = (((+(m[1] || 0) * 24 + +(m[2] || 0)) * 60 + +(m[3] || 0)) * 60 + +(m[4] || 0)) * 1000;
    return Number.isFinite(ms) && ms > 0 ? ms : NaN;
  }
  function parseInterval(str) {
    if (typeof window !== "undefined" && window.SalishTime && typeof window.SalishTime.parseInterval === "function") return window.SalishTime.parseInterval(str);
    if (typeof str !== "string") return null;
    var s = str.trim(), slash = s.indexOf("/");
    if (slash < 0 || s.indexOf("/", slash + 1) >= 0) return null;
    var start = parseTs(s.slice(0, slash)), durMs = parseDurationMs(s.slice(slash + 1));
    if (!Number.isFinite(start) || !Number.isFinite(durMs)) return null;
    var end = start + durMs;
    if (!Number.isFinite(end) || end > MAX_MS + 1) return null;
    return { min: start, max: end, exclusiveMax: true };
  }
  function feedCoverageBounds(obj) {
    if (!obj || typeof obj !== "object") return null;
    var skewMs = typeof WIND_MAX_SKEW_MS === "number" ? WIND_MAX_SKEW_MS : 5 * 60000;
    var rawGen = obj.generated_utc != null && String(obj.generated_utc).trim() !== "" ? obj.generated_utc
      : obj.updateTime != null && String(obj.updateTime).trim() !== "" ? obj.updateTime
      : null;
    if (rawGen != null) {
      var genMs = parseTs(rawGen);
      if (!Number.isFinite(genMs) || genMs > Date.now() + skewMs) return { invalid: true };
    }
    if (obj.validTimes !== undefined) {
      var iv = parseInterval(obj.validTimes);
      return iv || { invalid: true };
    }
    var hasMin = obj.valid_from_utc !== undefined || obj.coverage_start_utc !== undefined || obj.start_utc !== undefined;
    var hasMax = obj.valid_to_utc !== undefined || obj.coverage_end_utc !== undefined || obj.end_utc !== undefined;
    if (!hasMin && !hasMax) return null;
    var rawMin = obj.valid_from_utc !== undefined ? obj.valid_from_utc : obj.coverage_start_utc !== undefined ? obj.coverage_start_utc : obj.start_utc;
    var rawMax = obj.valid_to_utc !== undefined ? obj.valid_to_utc : obj.coverage_end_utc !== undefined ? obj.coverage_end_utc : obj.end_utc;
    var min = hasMin && rawMin != null ? parseTs(rawMin) : NaN;
    var max = hasMax && rawMax != null ? parseTs(rawMax) : NaN;
    if ((hasMin && rawMin != null && !Number.isFinite(min)) || (hasMax && rawMax != null && !Number.isFinite(max))) return { invalid: true };
    if (Number.isFinite(min) && Number.isFinite(max) && min > max) return { invalid: true };
    return { min: min, max: max, exclusiveMax: false };
  }
  function intersectBounds(a, b) {
    if (!a) return b;
    if (!b) return a;
    if (a.invalid || b.invalid) return { invalid: true };
    var min = Number.isFinite(a.min) && Number.isFinite(b.min) ? Math.max(a.min, b.min) : (Number.isFinite(a.min) ? a.min : b.min);
    var max = NaN, exc = false;
    if (Number.isFinite(a.max) && Number.isFinite(b.max)) {
      if (a.max < b.max) { max = a.max; exc = !!a.exclusiveMax; }
      else if (b.max < a.max) { max = b.max; exc = !!b.exclusiveMax; }
      else { max = a.max; exc = !!(a.exclusiveMax || b.exclusiveMax); }
    } else if (Number.isFinite(a.max)) { max = a.max; exc = !!a.exclusiveMax; }
    else if (Number.isFinite(b.max)) { max = b.max; exc = !!b.exclusiveMax; }
    if (Number.isFinite(min) && Number.isFinite(max) && (exc ? min >= max : min > max)) return { invalid: true };
    return { min: min, max: max, exclusiveMax: exc };
  }
  function hourlySeries(layer, coverageBounds) {
    var out = {};
    if (!layer || !Array.isArray(layer.values)) return out;
    var bounds = coverageBounds || null;
    var lb = feedCoverageBounds(layer);
    if (lb) bounds = intersectBounds(bounds, lb);
    if (bounds && bounds.invalid) return out;
    layer.values.forEach(function (v) {
      if (!v || typeof v !== "object" || typeof v.validTime !== "string") return;
      var raw = v.validTime.trim();
      if (!raw) return;
      var slash = raw.indexOf("/");
      if (slash >= 0 && raw.indexOf("/", slash + 1) >= 0) return;
      var startStr = slash >= 0 ? raw.slice(0, slash) : raw;
      var durStr = slash >= 0 ? raw.slice(slash + 1) : "PT1H";
      var t = parseTs(startStr);
      if (!Number.isFinite(t)) return;
      var durMs = parseDurationMs(durStr);
      if (!Number.isFinite(durMs) || durMs < HOUR) return;
      var hrs = Math.floor(durMs / HOUR);
      if (!Number.isFinite(hrs) || hrs < 1 || hrs > 24 * 366) return;
      var val = v.value;
      if (val == null) return;
      if (typeof val === "number") {
        if (!Number.isFinite(val)) return;
      } else if (typeof val === "string") {
        var n = Number(val);
        if (!val.trim() || !Number.isFinite(n)) return;
        val = n;
      } else if (!Array.isArray(val)) {
        return;
      }
      for (var h = 0; h < hrs; h++) {
        var slot = t + h * HOUR;
        if (!inCoverage(slot, bounds)) continue;
        out[slot] = val;
      }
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
  var strip, panel, lastKey = "", seq = 0, current = null, lastDay = null, placeCtl = null, placeKey = "", lastObsKey = "";
  function obsKeyOf(o) { return o ? o.id + ":" + (o.stale ? 1 : 0) : ""; }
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
    if (!panel || !strip) return;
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
  function optionalGrid(p, sig, isolated) {
    if (!p.forecastGridData) return Promise.resolve(null);
    return getJSON(p.forecastGridData, sig, isolated).catch(function () { return null; });
  }

  function loadDaily(lat, lon, sig) {
    return points(lat, lon, sig).then(function (p) {
      return Promise.all([
        // The raw grid, not /forecast: open-water cells answer /forecast with 404
        // "Marine Forecast Not Supported", but the grid has every number we need.
        optionalGrid(p, sig),
        zoneBundle(lat, lon, p, sig)
      ]).then(function (r) {
        var z = r[1][0], pSaved = (p && p.__savedAt) || 0;
        return alerts(lat, lon, z, sig).catch(function () { return null; }).then(function (al) {
          var zComplete = !!r[1][3];
          var alChecked = (zComplete || (al && al.__fromSaved) || (al && al.length > 0)) ? ((al && al.__checkedAt) || 0) : 0;
          if (pSaved > 0) alChecked = alChecked > 0 ? Math.min(alChecked, pSaved) : pSaved;
          var scope = resolveAlertScope({ lat: lat, lon: lon, zone: z, zoneComplete: zComplete, alerts: al });
          return { lat: lat, lon: lon, props: p, pointSavedAt: pSaved, grid: r[0] && r[0].properties, zone: z, zoneComplete: zComplete, zoneFc: r[1][1] && r[1][1].properties, zoneName: r[1][2], alerts: al, alertsScope: scope, alertsLive: !!(!pSaved && zComplete && al && al.__live), alertsExpired: !!(al && al.__expired), alertsCheckedAt: alChecked };
        });
      });
    });
  }

  function zoneBundle(lat, lon, p, sig, isolated) {
    return marineZone(lat, lon, p, sig, isolated).then(function (coverage) {
      var z = coverage.zone;
      return Promise.all([z, z ? getJSON(API + "/zones/forecast/" + z + "/forecast", sig, isolated).catch(function () { return null; }) : null, z ? zoneName(z, sig, isolated) : null, coverage.complete]);
    });
  }

  // ---- raw NWS grid (forecastGridData): works on the water and on land ----
  var C2F = function (c) { return typeof c === "number" && Number.isFinite(c) ? Math.round(c * 9 / 5 + 32) : null; };
  function toKt(v, uom) { return typeof v === "number" && Number.isFinite(v) ? Math.round(v * (/mi_h|mph/.test(uom || "") ? MPH_KT : /m_s/.test(uom || "") ? 1.943844 : /kn/.test(uom || "") ? 1 : KMH_KT)) : null; }
  function gridHours(g) {
    if (!g || typeof g !== "object") return [];
    var cov = feedCoverageBounds(g);
    if (cov && cov.invalid) return [];
    var ws = hourlySeries(g.windSpeed, cov), wg = hourlySeries(g.windGust, cov), wd = hourlySeries(g.windDirection, cov), pop = hourlySeries(g.probabilityOfPrecipitation, cov),
      tc = hourlySeries(g.temperature, cov), sky = hourlySeries(g.skyCover, cov), wave = hourlySeries(g.waveHeight, cov), wx = hourlySeries(g.weather, cov);
    var wu = g.windSpeed && g.windSpeed.uom, gu = g.windGust && g.windGust.uom;
    var waveM = !g.waveHeight || /wmoUnit:m$/.test(g.waveHeight.uom || "wmoUnit:m");
    return Object.keys(ws).map(Number).filter(Number.isFinite).sort(function (a, b) { return a - b; }).map(function (t) {
      var wv = typeof wave[t] === "number" && Number.isFinite(wave[t]) ? wave[t] : null;
      return { t: t, kt: toKt(ws[t], wu), gust: toKt(wg[t], gu), dir: typeof wd[t] === "number" && Number.isFinite(wd[t]) ? wd[t] : null,
        pop: typeof pop[t] === "number" && Number.isFinite(pop[t]) ? pop[t] : null, tempF: C2F(tc[t]),
        sky: typeof sky[t] === "number" && Number.isFinite(sky[t]) ? sky[t] : null, wx: wx[t],
        waveFt: wv != null ? Math.round(wv * (waveM ? 3.28084 : 1) * 10) / 10 : null };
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
  function localHour(t) { var ms = parseTs(t); return Number.isFinite(ms) ? +new Date(ms).toLocaleString("en-US", { timeZone: "America/Los_Angeles", hour: "numeric", hour12: false }) % 24 : NaN; }
  function daysFromGrid(g, now, viewKey) {
    if (!g || typeof g !== "object") return [];
    var cov = feedCoverageBounds(g);
    if (cov && cov.invalid) return [];
    var hrs = gridHours(g), out = [], byKey = {};
    var maxT = hourlySeries(g.maxTemperature, cov), minT = hourlySeries(g.minTemperature, cov);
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

  function isStatewideOverview() {
    return !!(window.SalishOverview && typeof window.SalishOverview.isActive === "function" && window.SalishOverview.isActive());
  }
  function suppressForOverview() {
    if (placeCtl) { placeCtl.abort(); placeCtl = null; }
    seq++;
    current = null;
    lastDay = null;
    showingSaved = false;
    lastReadingAt = 0;
    refreshing = false;
    placeKey = "";
    lastKey = "";
    lastObsKey = "";
    if (panel && !panel.hidden) toggle(false);
    if (panel) panel.innerHTML = "";
    if (strip) {
      strip.hidden = true;
      strip.innerHTML = "";
      if (typeof strip.removeAttribute === "function") strip.removeAttribute("aria-label");
      else if (typeof strip.setAttribute === "function") strip.setAttribute("aria-label", "");
      strip.classList.remove("alert", "alert-red", "alert-amber", "has-lead", "liefi");
    }
  }
  function renderStrip(d) {
    if (isStatewideOverview()) { suppressForOverview(); return; }
    if (!strip || !panel) return;
    var at = VIEW(), viewKey = dayKey(at), ds = d.grid ? daysFromGrid(d.grid, at, viewKey) : [];
    strip.hidden = false;
    var nowH = ds.length && ds[0].hours.find(function (h) { return h.t <= at && at < h.t + HOUR; });
    var view = alertView(d), al = view.list, alertsFailed = view.scope === "marine_unverified" || (al.length ? !view.checked : !view.clear);
    var lead = formatMarineLead(al, alertsFailed, d.zone, view.checked, view.lastChecked, view.scope);
    var viewMeta = alertMetaFields(view);
    strip.classList.toggle("alert", !!al.length);
    strip.classList.toggle("alert-red", lead.level === "red");
    strip.classList.toggle("alert-amber", lead.level === "amber");
    strip.classList.toggle("has-lead", !!lead.html);
    // Outside the grid the forecast is missing, but the active bulletin may still matter.
    if (!ds.length || ds[0].key !== viewKey || !nowH) {
      var noFcStale = degraded || showingSaved || navigator.onLine === false;
      var msg = isLive() ? "Current forecast unavailable" : "No forecast for the selected time";
      lastObsKey = "";
      strip.innerHTML = lead.html + '<span class="wx-off">' + msg + "</span>" + CHEV;
      strip.setAttribute("aria-label", msg + (lead.text ? ". " + lead.text : ""));
      panel.innerHTML = '<div class="wxp-head"><h2>' + msg + '</h2><button class="wxp-x" type="button" aria-label="Close forecast">×</button></div>' + alertsHTML(view);
      panel.querySelector(".wxp-x").addEventListener("click", function () { toggle(false); strip.focus(); });
      lastDay = Object.assign({ alerts: al.map(alertSummary), alertsFailed: alertsFailed, alertsCurrent: !!view.checked, alertsCheckedAt: view.lastChecked || 0, alertsStaleText: lead.staleText || (lead.stale ? lead.text : ""), degraded: noFcStale, asOf: noFcStale && lastReadingAt ? savedClock(lastReadingAt) : "" }, viewMeta);
      window.dispatchEvent(new CustomEvent("salish:weather", { detail: lastDay }));
      return;
    }
    var today = ds[0];
    var nh = nowH ? localHour(nowH.t) : 12, first = nowH ? { shortForecast: gridWords(nowH, nh >= 7 && nh < 17), isDaytime: nh >= 7 && nh < 17 } : today.main;
    var place = originName() || (d.props.relativeLocation && d.props.relativeLocation.properties ? d.props.relativeLocation.properties.city : "");
    var isStale = !isTrulyLive({ online: navigator.onLine !== false, degraded: degraded, showingSaved: showingSaved, freshWithinWindow: true });
    var asOfTxt = isStale && lastReadingAt ? savedClock(lastReadingAt) : "";
    var obs = isLive() ? pickWindObs(windSnap, d.obsLat != null ? d.obsLat : d.lat, d.obsLon != null ? d.obsLon : d.lon, Date.now()) : null;
    lastObsKey = obsKeyOf(obs);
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
    lastDay = Object.assign({
      place: place, short: first.shortForecast, hi: today.hi, lo: today.lo, wlo: today.wlo, whi: today.whi,
      wdir: dirName(today.wdir), pop: today.pop,
      alerts: al.map(alertSummary),
      alertsFailed: alertsFailed, alertsCurrent: !!view.checked, alertsCheckedAt: view.lastChecked || 0, alertsStaleText: lead.staleText || (lead.stale ? lead.text : ""), t: today.t, degraded: isStale, asOf: asOfTxt, updated: d.grid && d.grid.updateTime // the forecast's issue time, for the verdict line's data age
    }, viewMeta);
    try { window.dispatchEvent(new CustomEvent("salish:weather", { detail: lastDay })); } catch (e) { /* old browser */ }
    var top = isLive() && lead.top;
    strip.setAttribute("aria-label", (!top && lead.text ? lead.text + ". " : "") + (isLive() ? "Today" : "Viewed day") + " near " + (place || "map center") + ": " + first.shortForecast + ", wind " + (obsOut.text || fcWindTxt) + ", rain chance " + rainText(today.pop) + (top ? ", " + top.event : "") + (top && lead.staleText ? ". " + lead.staleText : "") + ". Show 7 days.");
    renderPanel(d, ds, place, obs, lead, view);
  }

  function alertSummary(a) {
    return { id: a.id || "", event: a.event, level: alertClass(a), ends: resolveAlertEnd(a).str, marine: !!(a && (a.__marine || a.marine)) };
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
    // The wind's own words: "Live wind" only while truly live (online, not degraded/cached, inside its feed's window);
    // offline/cached shows timestamped status, and after the window the marker card's "Stale wind reading".
    var validObs = !!(isPlainObject(obs) && validWindKt(obs.wind_kt) && (obs.status == null || obs.status === "ok") && isFinite(obs.obsMs) && obs.obsMs <= Date.now() + WIND_MAX_SKEW_MS);
    var obsDeg = !!(degraded || windSnapDegraded || (validObs && obs.degraded));
    var obsSaved = !!(showingSaved || windSnapSaved || (validObs && obs.fromCache) || (windSnap && windSnap.__fromCache));
    var obsLive = !!(validObs && isTrulyLive({
      online: navigator.onLine !== false,
      degraded: obsDeg,
      showingSaved: obsSaved,
      freshWithinWindow: !obs.stale
    }));
    var obsDir = validObs && obs.wind_dir_deg != null ? dirName(obs.wind_dir_deg) : "";
    var obsW = validObs ? roundKt(obs.wind_kt) : null;
    var obsGust = validObs && validWindKt(obs.gust_kt) ? roundKt(obs.gust_kt) : null;
    var obsBody = validObs ? esc((obsDir ? obsDir + " " : "") + obsW + (obsGust != null && obsGust > obsW ? "/" + obsGust : "") + " kt") + "</b> · " + esc(obs.name) + " (" + esc(obs.id) + ", " + esc(obs.dist_nm) + " nm) · " + esc(pt(obs.obsMs)) + " (" + esc(formatWindAge(obs.ageMs, obs.stale)) + ') · <a href="https://www.ndbc.noaa.gov/station_page.php?station=' + esc(obs.id.toLowerCase()) + '" target="_blank" rel="noopener noreferrer">NDBC ↗</a></p>' : "";
    var obsNote = !validObs ? "" : (!obs.stale && !obsLive)
      ? '<p class="wxnote wx-stale-banner">' + esc(liveStatusLabel({ online: navigator.onLine !== false, degraded: obsDeg, showingSaved: obsSaved, stamp: pt(obs.obsMs) })) + ": <b>" + obsBody
      : '<p class="wxnote' + (obs.stale ? ' wx-stale-banner' : '') + '">' + (obs.stale ? "Stale wind reading: " : "Live wind: ") + '<b>' + obsBody;
    panel.innerHTML =
      '<div class="wxp-head"><div><small>Forecast near</small><h2>' + headPlace + "</h2></div>" +
      '<button class="wxp-x" type="button" aria-label="Close forecast">×</button></div>' +
      staleBanner + leadNote + obsNote + (ans ? '<p class="answer-first">' + ans + "</p>" : "") +
      alertsHTML(view) +
      '<ul class="wx7">' + rows + "</ul>" +
      marineHTML(d) +
      '<p class="wxsrc">NWS ' + esc(d.props.gridId) + " gridded forecast" + (upd ? ", updated " + esc(pt(upd, { weekday: "short" })) : "") +
      ". Wind converted from km/h to knots. Follows the map center. <a href=\"" + (view.isPrivate ? "https://www.weather.gov/" : "https://forecast.weather.gov/MapClick.php?lat=" + esc((+d.lat).toFixed(3)) + "&lon=" + esc((+d.lon).toFixed(3))) + '" target="_blank" rel="noopener noreferrer">weather.gov ↗</a></p>';
    panel.querySelector(".wxp-x").addEventListener("click", function () { toggle(false); strip.focus(); });
  }

  function alertsHTML(view) {
    var list = view.list;
    if (view.clear) return '<p class="wxnote">No active NWS alerts here.</p>';
    var scope = view.scope || "unknown";
    var verifyUrl = view.verifyUrl || "https://www.weather.gov/";
    var verifyLabel = view.verifyLabel || "weather.gov";
    var marineUrl = view.marineVerifyUrl || (scope === "marine_unverified" && !view.isPrivate ? "https://www.weather.gov/marine" : "");
    var note = "";
    if (!isLive() || otherTripDay() || !view.checked || !list.length || scope === "marine_unverified") {
      var label = otherTripDay() ? "Trip-day alerts are unknown." : !isLive() ? "Alerts for the selected time are unknown." :
        (!view.checked && view.lastChecked > 0 ? staleAdvisoryText(view.lastChecked, scope) + "." :
          (scope === "marine_unverified" ? "Marine coverage unverified." : "Complete alert check unavailable."));
      if (list.length) label += view.checked ? " Current NWS bulletins checked " + savedClock(view.checked) + "." : " NWS bulletins from the last available reports.";
      var linkHtml = verifyLinkAnchorHTML(verifyUrl, verifyLabel) +
        (marineUrl && marineUrl !== verifyUrl ? ' or <a href="' + esc(marineUrl) + '" target="_blank" rel="noopener noreferrer">NWS marine ↗</a>' : "");
      note = '<p class="wxnote">' + esc(label) + " Check " + linkHtml + " before you go.</p>";
    }
    return note + list.map(function (a) {
      var when = (a.onset || a.effective) ? pt(a.onset || a.effective, { weekday: "short" }) : "";
      var until = resolveAlertEnd(a).str;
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
    if (isStatewideOverview()) { suppressForOverview(); return; }
    if (!strip || !panel) return;
    if (canada) {
      lastObsKey = "";
      strip.innerHTML = '<span class="wx-off">Canadian waters · no NWS forecast</span>' + CHEV;
      strip.setAttribute("aria-label", "Canadian waters · no NWS forecast");
      strip.classList.remove("alert", "alert-red", "alert-amber", "has-lead", "liefi");
      panel.innerHTML = '<div class="wxp-head"><div><small>Weather</small><h2>Canadian waters</h2></div><button class="wxp-x" type="button" aria-label="Close forecast">×</button></div>' +
        '<p class="wxnote">The map is centred on Canadian waters. NWS forecasts cover U.S. waters only; check ' + EC + ' or VHF weather radio before you go.</p>';
      panel.querySelector(".wxp-x").addEventListener("click", function () { toggle(false); });
      return;
    }
    if (lastKey === "private") {
      lastObsKey = "";
      lastDay = Object.assign({ place: "", alerts: [], alertsFailed: true, alertsCurrent: false, alertsCheckedAt: 0, alertsStaleText: "", degraded: true, asOf: "" }, alertMetaFields({ scope: "unknown", zone: "", office: "", lat: null, lon: null, isPrivate: true }));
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
    var home = window.SalishHome, c = window.SalishMap && window.SalishMap.getCenter ? window.SalishMap.getCenter() : null;
    var uLat = wxOrigin ? wxOrigin.lat : home && isFinite(home.lat) ? home.lat : (c ? c.lat : 47.662), uLon = wxOrigin ? wxOrigin.lon : home && isFinite(home.lon) ? home.lon : (c ? c.lng : -122.435);
    var uGps = !!(window.SalishGPS && window.SalishGPS.active && window.SalishGPS.active());
    var uCard = document.getElementById("card");
    var uWp = !!(uCard && !uCard.hidden && uCard.querySelector && uCard.querySelector(".wp-top"));
    var uPriv = lastKey === "private" || uGps || uWp || (!!privatePoint && Number.isFinite(+uLat) && Number.isFinite(+uLon) && ll(+uLat, +uLon) === privatePoint);
    var uKnownSalt = !outside && !uPriv && isKnownSaltwater(uLat, uLon);
    var uScope = uKnownSalt ? "marine_unverified" : "unknown";
    var uMeta = alertMetaFields({ scope: uScope, zone: "", office: "", lat: (outside || uPriv) ? null : uLat, lon: (outside || uPriv) ? null : uLon, isPrivate: uPriv });
    var uLeadFull = uKnownSalt ? "Marine coverage unverified" : "NWS alerts unavailable";
    var uLeadShort = uKnownSalt ? "Marine unverified" : "Alerts n/a";
    lastDay = Object.assign({ place: originName(), alerts: [], alertsFailed: true, alertsCurrent: false, alertsCheckedAt: 0, alertsStaleText: "", degraded: true, asOf: "" }, uMeta);
    try { window.dispatchEvent(new CustomEvent("salish:weather", { detail: lastDay })); } catch (e) { /* old browser */ }
    var uObsData = isLive() ? pickWindObs(windSnap, uLat, uLon, Date.now()) : null;
    lastObsKey = obsKeyOf(uObsData);
    var uObs = isLive() ? windObsHTML(uObsData) : { text: "", html: "" };
    strip.innerHTML = '<span class="wx-warn-off"><span class="wx-warn-full">' + esc(uLeadFull) + '</span><span class="wx-warn-short">' + esc(uLeadShort) + '</span></span>' + (uObs.html ? '<span class="wx-sep wx-sep-lead" aria-hidden="true"></span>' + uObs.html : "") + '<span class="wx-sep wx-sep-wx" aria-hidden="true"></span><span class="wx-off">Forecast unavailable</span>' + CHEV + lieFiHTML();
    strip.setAttribute("aria-label", uLeadFull + ". " + (uObs.text ? "Wind " + uObs.text + ". " : "") + "Forecast unavailable. " + lieFiText());
    strip.classList.add("liefi");
    strip.classList.remove("alert", "alert-red", "alert-amber");
    var uLinkHtml = verifyLinkAnchorHTML(uMeta.alertsVerifyUrl, uMeta.alertsVerifyLabel) +
      (uMeta.alertsMarineVerifyUrl && uMeta.alertsMarineVerifyUrl !== uMeta.alertsVerifyUrl ? ' or <a href="' + esc(uMeta.alertsMarineVerifyUrl) + '" target="_blank" rel="noopener noreferrer">NWS marine ↗</a>' : "");
    panel.innerHTML = '<div class="wxp-head"><div><small>Weather</small><h2>Forecast unavailable</h2></div><button class="wxp-x" type="button" aria-label="Close forecast">×</button></div>' +
      '<p class="wxnote">' + (uKnownSalt ? "Marine coverage unverified. " : "") + 'We couldn\'t reach the National Weather Service. Check ' + uLinkHtml + ' or VHF weather radio before you go.</p>';
    panel.querySelector(".wxp-x").addEventListener("click", function () { toggle(false); });
  }

  function update(map, invalidateOnly) {
    if (isStatewideOverview()) { suppressForOverview(); return; }
    if (!strip || !panel) return;
    var home = window.SalishHome;
    var ovTarget = window.SalishOverview && typeof window.SalishOverview.getTarget === "function" ? window.SalishOverview.getTarget() : null;
    var c = (ovTarget && Number.isFinite(ovTarget.lat) && Number.isFinite(ovTarget.lon))
      ? { lat: ovTarget.lat, lng: ovTarget.lon }
      : map.getCenter();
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
      if (placeKey || (strip && !strip.hidden && (!strip.innerHTML || !strip.getAttribute("aria-label")))) {
        var loadingSalt = !restricted && !outside && isKnownSaltwater(lat, lon);
        toggle(false);
        if (panel) panel.innerHTML = "";
        if (strip) {
          strip.innerHTML = '<span class="st-skel st-skel-wx" aria-hidden="true"></span>';
          strip.setAttribute("aria-label", loadingSalt ? "Checking weather and marine alerts for this location" : "Checking NWS weather and alerts for this location");
          strip.classList.remove("alert", "alert-red", "alert-amber", "has-lead", "liefi");
        }
        if (placeKey) {
          // A null detail leaves the separate alerts row showing the last place.
          window.dispatchEvent(new CustomEvent("salish:weather", { detail: Object.assign({
            place: originName(), alerts: [], alertsFailed: true, alertsCurrent: false, alertsCheckedAt: 0, alertsStaleText: "", degraded: true, asOf: ""
          }, alertMetaFields({ scope: loadingSalt ? "marine_unverified" : "unknown", zone: "", office: "", lat: restricted || outside ? null : lat, lon: restricted || outside ? null : lon, isPrivate: restricted })) }));
        }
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
    loadWindSnap().then(function () { if (my === seq && !isStatewideOverview() && current && current.d) renderStrip(current.d); });
    loadDaily(lat, lon, sig).then(function (d) {
      if (my !== seq || isStatewideOverview()) return;
      if (!wxOrigin || ll(d.lat, d.lon) !== ll(wxOrigin.lat, wxOrigin.lon)) return;
      d.obsLat = lat; d.obsLon = lon;
      current = { t: Date.now(), d: d };
      if (!degraded) {
        showingSaved = false;
        lastReadingAt = Date.now();
        if (d.grid) writeLast(key, d, lastReadingAt);
      }
      renderStrip(d);
    }).catch(function (err) { if (my === seq && !isStatewideOverview()) unavailable(err && err.canada); })
      .then(function () { if (my === seq) refreshing = false; });
  }

  // ---- spot card: next 24 hours ----
  var cardRequest = null;
  function cancelCardWeather() {
    if (cardRequest && cardRequest.ctl) cardRequest.ctl.abort();
    cardRequest = null;
  }
  function loadHourly(lat, lon, cardMeta, sig) {
    return points(lat, lon, sig, true).then(function (p) {
      return Promise.all([
        // The raw grid has every hour (wind, gusts, rain chance, waves) on the water and on land.
        optionalGrid(p, sig, true),
        zoneBundle(lat, lon, p, sig, true)
      ]).then(function (r) {
        var z = r[1][0], pSaved = (p && p.__savedAt) || 0, zComplete = !!r[1][3];
        return alerts(lat, lon, z, sig, true).catch(function () { return null; }).then(function (al) {
          var alChecked = (zComplete || (al && al.__fromSaved) || (al && al.length > 0)) ? ((al && al.__checkedAt) || 0) : 0;
          if (pSaved > 0) alChecked = alChecked > 0 ? Math.min(alChecked, pSaved) : pSaved;
          var scope = resolveAlertScope({ lat: lat, lon: lon, zone: z, zoneComplete: zComplete, alerts: al, cardMeta: cardMeta || null }, cardMeta || null);
          return { lat: lat, lon: lon, cardMeta: cardMeta || null, props: p, pointSavedAt: pSaved, grid: r[0] && r[0].properties, gridSavedAt: (r[0] && r[0].__savedAt) || 0, zone: z, zoneComplete: zComplete, zoneFc: r[1][1] && r[1][1].properties, zoneName: r[1][2], alerts: al, alertsScope: scope, alertsLive: !!(!pSaved && zComplete && al && al.__live), alertsExpired: !!(al && al.__expired), alertsCheckedAt: alChecked };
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
    var bars = "", rain = "", arrows = "", gpath = "", lbl = "", lastLblR = -999, prevGustT = null;
    hrs.forEach(function (h) {
      var cx = x(h.t + HOUR / 2), bx = x(h.t) + 1.2, w = Math.max(1.5, bw - 2.4);
      if (h.kt != null) bars += '<rect x="' + bx.toFixed(1) + '" y="' + wy(h.kt).toFixed(1) + '" width="' + w.toFixed(1) + '" height="' + (wBot - wy(h.kt)).toFixed(1) + '" rx="2" class="wb ' + windColor(h.kt) + '"/>';
      if (h.gust != null) {
        gpath += (!gpath || prevGustT == null || h.t - prevGustT > HOUR ? "M" : "L") + cx.toFixed(1) + " " + wy(h.gust).toFixed(1);
        prevGustT = h.t;
      }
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

  function cardSection(lat, lon, hasChart, stationName, cardMeta) {
    var sec = document.createElement("section");
    sec.className = "wxcard";
    sec._cardOwner = (cardMeta && cardMeta.owner) || null;
    if (stationName) sec.dataset.stationName = stationName;
    var stBit = stationName ? "NWS forecast near " + esc(stationName) : "NWS forecast";
    sec.innerHTML = '<h3 class="wxh">' + (isLive() ? "Next 24 hours" : "Next 24 hours from " + esc(pt(VIEW(), { weekday: "short" }))) + "<span>" + stBit + '</span></h3><div class="wxbody"></div>';
    var body = sec.querySelector(".wxbody");
    function paintCard(d) {
      sec._wxData = d;
      var view = alertView(d, true), c = hourlyChart(d, VIEW(), body);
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
      var cardSaved = d.gridSavedAt || d.pointSavedAt || 0;
      var cardStaleTxt = navigator.onLine === false
        ? (cardSaved ? "Offline · " + savedClock(cardSaved) : "Offline")
        : (cardSaved ? "Offline · " + savedClock(cardSaved) : "");
      body.innerHTML = (cardStaleTxt ? '<p class="wx-stale-banner" role="status">' + esc(cardStaleTxt) + "</p>" : "") +
        alertsHTML(view) + facts + chartBlock + marineHTML(d) +
        '<p class="src">NWS ' + esc(d.props.gridId) + " gridded forecast" + (d.grid.updateTime ? ", updated " + esc(pt(d.grid.updateTime, { weekday: "short" })) : "") +
        ". Wind and gusts converted from km/h to knots; labels read wind/gusts. Forecasts, not observations.</p>";
    }
    sec._wxPaint = paintCard;
    var generation = 0;
    function refreshCard() {
      var ticket = ++generation;
      var sig = cardMeta && cardMeta.signal;
      var reqOpenSeq = cardMeta && cardMeta.openSeq != null ? cardMeta.openSeq : null;
      function active() {
        if (ticket !== generation || (sig && sig.aborted)) return false;
        if (!cardVisible(sec, reqOpenSeq)) return false;
        if (cardRequest && cardRequest.host === sec && reqOpenSeq != null && cardRequest.openSeq !== reqOpenSeq) return false;
        return true;
      }
      loadHourly(lat, lon, cardMeta, sig).then(function (d) {
        if (active()) paintCard(d);
      }).catch(function (err) {
        if (!active()) return;
        if (sec._wxData) {
          sec._wxData.alertsLive = false;
          paintCard(sec._wxData);
          return;
        }
        if (err && err.canada) { body.innerHTML = '<p class="wxnote">This spot is in Canadian waters. NWS forecasts cover U.S. waters only; check ' + EC + ' before you go.</p>'; return; }
        var cardOff = navigator.onLine === false ? "Offline" : "";
        var cSalt = isKnownSaltwater(lat, lon, cardMeta);
        var cLink = buildAlertVerifyLink({ scope: cSalt ? "marine_unverified" : "unknown", office: "", lat: lat, lon: lon, isPrivate: false });
        var cLinkHtml = verifyLinkAnchorHTML(cLink.url, cLink.label) +
          (cLink.marineVerifyUrl && cLink.marineVerifyUrl !== cLink.url ? ' or <a href="' + esc(cLink.marineVerifyUrl) + '" target="_blank" rel="noopener noreferrer">NWS marine ↗</a>' : "");
        body.innerHTML = (cardOff ? '<p class="wx-stale-banner" role="status">' + esc(cardOff) + "</p>" : "") +
          '<p class="wxnote">' + (cSalt ? "Marine coverage unverified. " : "") + 'Forecast unavailable. Check ' + cLinkHtml + ' or VHF weather radio before you go.</p>';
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

  function reconAlertsHost(lat, lon, cardMeta) {
    var host = document.createElement("div");
    host.className = "wx-recon-alerts";
    host._cardOwner = (cardMeta && cardMeta.owner) || null;
    if (host.setAttribute) {
      host.setAttribute("data-rb-alerts", "1");
      host.setAttribute("role", "region");
      host.setAttribute("aria-label", "NWS alerts for this location");
    }
    if (host.dataset) host.dataset.rbAlerts = "1";
    function paintHost(d) {
      host._wxData = d;
      var view = alertView(d, true);
      var cardSaved = (d && (d.gridSavedAt || d.pointSavedAt)) || 0;
      var cardStaleTxt = navigator.onLine === false
        ? (cardSaved ? "Offline · " + savedClock(cardSaved) : "Offline")
        : (cardSaved ? "Offline · " + savedClock(cardSaved) : "");
      // Use the same card-local grid for the chart. Keep alerts outside the fold.
      var chart = hourlyChart(d, VIEW(), host);
      var fold = host.querySelector && host.querySelector(".wxchart-fold");
      host.innerHTML = (cardStaleTxt ? '<p class="wx-stale-banner" role="status">' + esc(cardStaleTxt) + "</p>" : "") +
        alertsHTML(view) + (chart ? '<details class="wxchart-fold"' + (fold && fold.open ? " open" : "") +
          '><summary>NWS hourly wind &amp; rain forecast</summary><div class="wxchart-slot">' + chart.svg +
          '</div><p class="wxnote">Wind and gusts in knots · rain chance in percent · Pacific time</p></details>' : "");
    }
    host._wxPaint = paintHost;
    var generation = 0;
    function refreshHost() {
      var ticket = ++generation;
      var sig = cardMeta && cardMeta.signal;
      var reqOpenSeq = cardMeta && cardMeta.openSeq != null ? cardMeta.openSeq : null;
      function active() {
        if (ticket !== generation || (sig && sig.aborted)) return false;
        if (!cardVisible(host, reqOpenSeq)) return false;
        if (cardRequest && cardRequest.host === host && reqOpenSeq != null && cardRequest.openSeq !== reqOpenSeq) return false;
        return true;
      }
      loadHourly(lat, lon, cardMeta, sig).then(function (d) {
        if (active()) paintHost(d);
      }).catch(function (err) {
        if (!active()) return;
        if (host._wxData) {
          host._wxData.alertsLive = false;
          paintHost(host._wxData);
          return;
        }
        if (err && err.canada) {
          host.innerHTML = '<p class="wxnote">This spot is in Canadian waters. NWS forecasts cover U.S. waters only; check ' + EC + " before you go.</p>";
          return;
        }
        var cardOff = navigator.onLine === false ? "Offline" : "";
        var cSalt = isKnownSaltwater(lat, lon, cardMeta);
        var cLink = buildAlertVerifyLink({ scope: cSalt ? "marine_unverified" : "unknown", office: "", lat: lat, lon: lon, isPrivate: false });
        var cLinkHtml = verifyLinkAnchorHTML(cLink.url, cLink.label) +
          (cLink.marineVerifyUrl && cLink.marineVerifyUrl !== cLink.url ? ' or <a href="' + esc(cLink.marineVerifyUrl) + '" target="_blank" rel="noopener noreferrer">NWS marine ↗</a>' : "");
        host.innerHTML = (cardOff ? '<p class="wx-stale-banner" role="status">' + esc(cardOff) + "</p>" : "") +
          '<p class="wxnote">' + (cSalt ? "Marine coverage unverified. " : "") + "NWS alerts unavailable. Check " + cLinkHtml + " or VHF weather radio before you go.</p>";
      });
    }
    host._wxRefresh = refreshHost;
    refreshHost();
    return host;
  }

  function sameCardRef(a, b) {
    if (!a && !b) return true;
    if (!a || !b) return false;
    return a.kind === b.kind && a.id === b.id;
  }
  function onCard(e) {
    var dt = e.detail || {}, el = dt.el, lat = +dt.lat, lon = +dt.lon;
    var openSeq = dt.openSeq != null ? String(dt.openSeq) : (el && typeof el.getAttribute === "function" ? el.getAttribute("data-card-open-seq") : null);
    var ref = dt.ref || null;
    // A repeat notification for the existing card should keep its own request.
    if (cardRequest && cardRequest.el === el && cardRequest.lat === lat && cardRequest.lon === lon &&
        cardRequest.openSeq === openSeq && sameCardRef(cardRequest.ref, ref) &&
        cardRequest.host && (el.querySelector("[data-rb-alerts]") || el.querySelector(".wxcard")) === cardRequest.host &&
        cardVisible(cardRequest.host, openSeq)) return;
    cancelCardWeather();
    if (!el || !isFinite(lat) || !isFinite(lon)) return;
    // Map easing can center the strip on this waypoint after the card opens.
    if (el.querySelector(".wp-top")) { privatePoint = ll(lat, lon); return; }
    var existingWx = el.querySelector(".wxcard");
    var body = el.querySelector(".body") || el.querySelector("[data-wa-place-card] .rb-body") || el.querySelector(".rb-body");
    if (!body) return;
    if (!existingWx) existingWx = body.querySelector(".wxcard");
    var ctl = typeof AbortController === "function" ? new AbortController() : null;
    cardRequest = { el: el, lat: lat, lon: lon, openSeq: openSeq, ref: ref, ctl: ctl };
    var cardMeta = { signal: ctl && ctl.signal, openSeq: openSeq, ref: ref, owner: el };
    if (typeof dt.isMarine === "boolean") cardMeta.isMarine = dt.isMarine;
    if (existingWx) {
      var isHiddenWx = existingWx.hidden === true || (existingWx.getAttribute && existingWx.getAttribute("hidden") !== null);
      if (!isHiddenWx) return;
      if (el.querySelector("[data-rb-alerts]") || body.querySelector("[data-rb-alerts]")) return;
      var host = reconAlertsHost(lat, lon, cardMeta);
      cardRequest.host = host;
      var rBefore = body.querySelector('[data-slot="live-strip"]') || body.querySelector('[data-slot="now"]') || body.querySelector(".rb-actions") || body.querySelector(".rb-sources") || body.querySelector(".rb-safe");
      while (rBefore && rBefore.parentNode && rBefore.parentNode !== body) rBefore = rBefore.parentNode;
      if (rBefore && rBefore.parentNode === body) body.insertBefore(host, rBefore); else body.appendChild(host);
      return;
    }
    var hasChart = !!body.querySelector("svg.chart");
    var titleEl = el.querySelector(".title h3") || el.querySelector(".ov-title") || el.querySelector(".rb-htitle h3") || el.querySelector(".rb-title") || el.querySelector("h3");
    var sec = cardSection(lat, lon, hasChart, titleEl && titleEl.textContent ? titleEl.textContent.trim() : "", cardMeta);
    cardRequest.host = sec;
    var anchor = body.querySelector(".slackbox") || body.querySelector(".chart");
    if (anchor && anchor.parentNode === body) body.insertBefore(sec, anchor.nextSibling);
    else {
      var before = body.querySelector(".sp") || body.querySelector(".src") || body.querySelector(".rb-sources") || body.querySelector(".rb-safety") || body.querySelector(".ov-links");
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
        if (!document.hidden && isLive()) {
          if (current && current.d) renderStrip(current.d);
          repaintCards(false);
        }
        followDate();
      }, end - now);
    }
    function sweepExpiredAlerts() {
      if (isStatewideOverview()) { suppressForOverview(); return; }
      var now = Date.now();
      var purged = purgeExpiredAlerts(now);
      var stripStale = !!(current && current.d && current.d.alertsCheckedAt > 0 && now - current.d.alertsCheckedAt >= TTL);
      var obsStaleChanged = false;
      if (isLive() && windSnap) {
        var oLat = current && current.d ? (current.d.obsLat != null ? current.d.obsLat : current.d.lat) : (wxOrigin ? wxOrigin.lat : NaN);
        var oLon = current && current.d ? (current.d.obsLon != null ? current.d.obsLon : current.d.lon) : (wxOrigin ? wxOrigin.lon : NaN);
        if (isFinite(oLat) && isFinite(oLon)) {
          var nextObs = pickWindObs(windSnap, oLat, oLon, now);
          obsStaleChanged = obsKeyOf(nextObs) !== lastObsKey;
        }
      }
      if (purged || stripStale || obsStaleChanged) {
        if (strip && current && current.d) renderStrip(current.d);
        else if (strip && obsStaleChanged && !refreshing && lastObsKey) unavailable();
      }
      var anyCardStale = false;
      document.querySelectorAll(".wxcard").forEach(function (sec) {
        var d = sec._wxData;
        if (d && d.alertsCheckedAt > 0 && now - d.alertsCheckedAt >= TTL) anyCardStale = true;
      });
      document.querySelectorAll("[data-rb-alerts]").forEach(function (host) {
        var d = host._wxData;
        if (d && d.alertsCheckedAt > 0 && now - d.alertsCheckedAt >= TTL) anyCardStale = true;
      });
      if (purged || stripStale || anyCardStale) repaintCards(false);
    }
    function onBackNav() {
      purgeExpiredAlerts(Date.now());
      if (isStatewideOverview()) { suppressForOverview(); return; }
      if (window.SalishMap) {
        var c = window.SalishMap.getCenter && window.SalishMap.getCenter();
        var home = window.SalishHome;
        var gps = window.SalishGPS && window.SalishGPS.active && window.SalishGPS.active();
        var point = c ? ll(c.lat, c.lng) : "";
        var nextKey = c ? ((gps || point === privatePoint) ? "private" : (home && home.id || "") + "@" + point) : "";
        if (c && nextKey !== placeKey) {
          update(window.SalishMap);
          repaintCards(false);
          return;
        }
      }
      if (strip && current && current.d) renderStrip(current.d);
      repaintCards(false);
    }
    var onlinePending = false;
    function onOnline() {
      if (onlinePending) return;
      onlinePending = true;
      Promise.resolve().then(function () { onlinePending = false; });
      degraded = navigator.onLine === false;
      windSnapGen++;
      windSnapDone = false;
      Object.keys(cache).forEach(function (u) { if (u.indexOf("/alerts/active") >= 0) delete cache[u]; });
      if (isStatewideOverview()) { suppressForOverview(); repaintCards(true); return; }
      if (window.SalishMap) { current = null; update(window.SalishMap); repaintCards(true); }
    }
    document.addEventListener("visibilitychange", function () {
      if (!document.hidden) {
        purgeExpiredAlerts(Date.now());
        if (isLive() && current && current.d) renderStrip(current.d);
        repaintCards(false);
      }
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
    window.addEventListener("salish:home", function () { if (isStatewideOverview()) { suppressForOverview(); return; } lastKey = ""; update(map); });
    window.addEventListener("salish:overview", function (e) {
      var active = !!(e && e.detail ? e.detail.active : isStatewideOverview());
      if (active) { suppressForOverview(); }
      else {
        if (placeCtl) { placeCtl.abort(); placeCtl = null; }
        seq++;
        lastKey = ""; placeKey = ""; current = null; lastDay = null; showingSaved = false; lastReadingAt = 0;
        if (strip) {
          var ovT = window.SalishOverview && typeof window.SalishOverview.getTarget === "function" ? window.SalishOverview.getTarget() : null;
          var ovC = (ovT && Number.isFinite(ovT.lat) && Number.isFinite(ovT.lon)) ? { lat: ovT.lat, lng: ovT.lon } : (map.getCenter ? map.getCenter() : null);
          var ovSalt = !!(ovC && isKnownSaltwater(ovC.lat, ovC.lng));
          strip.classList.remove("alert", "alert-red", "alert-amber", "has-lead", "liefi");
          strip.innerHTML = '<span class="st-skel st-skel-wx" aria-hidden="true"></span>';
          strip.setAttribute("aria-label", ovSalt ? "Checking weather and marine alerts for this location" : "Checking NWS weather and alerts for this location");
          strip.hidden = false;
        }
        update(map);
      }
    });
    update(map);
    setInterval(function () {
      if (!document.hidden) sweepExpiredAlerts();
    }, 60000);
    setInterval(function () {
      if (!document.hidden && navigator.onLine !== false) { current = null; update(map); repaintCards(true); }
    }, TTL);
    window.addEventListener("pageshow", onBackNav);
    window.addEventListener("popstate", onBackNav);
    window.addEventListener("offline", function () { degraded = true; windSnapDegraded = true; windSnapGen++; if (current && current.d) renderStrip(current.d); else unavailable(); repaintCards(); });
    window.addEventListener("online", onOnline);
    window.addEventListener("salish:online", onOnline);
  }
  window.addEventListener("salish:card", onCard);
  window.addEventListener("salish:card-close", cancelCardWeather);
  function startAfterPaint() {
    var go = function () { start(); };
    if (window.SalishFetch && window.SalishFetch.afterFirstPaint) window.SalishFetch.afterFirstPaint(go);
    else go();
  }
  if (window.SalishReady && window.SalishMap) startAfterPaint();
  else window.addEventListener("salish:ready", startAfterPaint);
  function cardVisible(sec, expectedOpenSeq) {
    if (!sec || sec.isConnected === false) return false;
    if (sec.closest && sec.closest("[hidden]")) return false;
    var owner = sec.id === "card" ? sec : (sec.closest ? sec.closest("#card") : (sec._cardOwner || null));
    if (owner && typeof owner.getAttribute === "function") {
      var st = owner.getAttribute("data-card-state");
      if (st === "closing" || st === "closed") return false;
      if (expectedOpenSeq != null) {
        var curSeq = owner.getAttribute("data-card-open-seq");
        if (curSeq && curSeq !== String(expectedOpenSeq)) return false;
      }
    }
    return true;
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
    document.querySelectorAll("[data-rb-alerts]").forEach(function (host) {
      if (!cardVisible(host)) return;
      if (host._wxData && host._wxPaint) host._wxPaint(host._wxData);
      var owner = host.closest && host.closest("#card");
      if (refresh && host._wxRefresh && !(owner && owner.querySelector(".wp-top"))) host._wxRefresh();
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
  function hoursAt(lat, lon, owner) {
    var sig = cardRequest && cardRequest.el === owner && cardRequest.lat === lat &&
      cardRequest.lon === lon && cardRequest.ctl ? cardRequest.ctl.signal : null;
    return loadHourly(lat, lon, null, sig).then(function (d) {
      if (!d.grid) throw new Error("Forecast grid unavailable");
      var savedAt = d.gridSavedAt || 0;
      return {
        hours: gridHours(d.grid), office: d.props && d.props.gridId, updated: d.grid && d.grid.updateTime,
        degraded: !!savedAt, asOf: savedAt ? savedClock(savedAt) : ""
      };
    });
  }
  window.SalishWeather = { hours: hoursAt, day: function () { return lastDay; }, hourlySeries: hourlySeries, gridHours: gridHours, isTrulyLive: isTrulyLive, isOverviewSuppressed: isStatewideOverview, isKnownSaltwater: isKnownSaltwater, resolveAlertScope: resolveAlertScope, buildAlertVerifyLink: buildAlertVerifyLink, windMarkerState: windMarkerState, normalizeAlerts: normalizeAlerts, purgeExpiredAlerts: purgeExpiredAlerts, staleAdvisoryText: staleAdvisoryText, formatWind: formatWind, pickWindObs: pickWindObs, windStaleMs: windStaleMs, windObsHTML: windObsHTML, formatWindAge: formatWindAge, formatMarineLead: formatMarineLead, refresh: function () { if (isStatewideOverview()) { suppressForOverview(); return; } current = null; lastKey = ""; windSnapDone = false; if (window.SalishMap && strip && panel) update(window.SalishMap); } };
})();
