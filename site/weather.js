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
  var TIMEOUT = 3000, STORE = "st-nws-v1", LAST = "st-wx-last-v2", MAX_AGE = 6 * 3600000, GRID_MAX_AGE = 24 * HOUR;
  var degraded = false, lastReadingAt = 0, refreshing = false, showingSaved = false;
  var liveGate = window.SalishLiveGate || (window.SalishLiveGate = {});
  if (typeof liveGate.isTrulyLive !== "function") {
    liveGate.isTrulyLive = function (opts) {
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
    };
  }
  if (!liveGate._statusV2) {
    liveGate.statusLabel = function (opts) {
      var o = (opts && typeof opts === "object") ? opts : {};
      var online = typeof o.online === "boolean" ? o.online
        : typeof o.offline === "boolean" ? !o.offline
        : (typeof navigator === "undefined" || navigator.onLine !== false);
      var deg = !!o.degraded;
      var saved = !!(o.showingSaved || o.cached || o.fromCache);
      var explicitStale = o.freshWithinWindow === false || o.fresh === false || o.stale === true;
      var fresh = typeof o.freshWithinWindow === "boolean" ? o.freshWithinWindow
        : typeof o.fresh === "boolean" ? o.fresh
        : typeof o.stale === "boolean" ? !o.stale
        : false;
      var stamp = o.stamp ? String(o.stamp) : "";
      if (!online || deg) {
        if (explicitStale) return stamp ? "Offline · stale · last obs " + stamp : "OFFLINE · STALE";
        return stamp ? "Offline · last obs " + stamp : "OFFLINE";
      }
      if (saved) {
        if (explicitStale) return stamp ? "Cached · stale · " + stamp : "CACHED · STALE";
        return stamp ? "Cached · " + stamp : "CACHED";
      }
      if (!fresh) return stamp ? "Stale · " + stamp : "STALE";
      return "LIVE";
    };
    liveGate._statusV2 = true;
  }
  var isTrulyLive = liveGate.isTrulyLive, liveStatusLabel = liveGate.statusLabel;
  function isCachedResponse(r) {
    var h = r && r.headers;
    if (!h || typeof h.get !== "function") return false;
    return h.get("x-st-from-cache") === "1" || h.get("X-ST-From-Cache") === "1" ||
      h.get("X-Salish-Cached") === "1" || h.get("x-salish-cached") === "1";
  }
  function gridUpdateMs(grid) {
    if (!grid || typeof grid !== "object" || typeof grid.updateTime !== "string" || !grid.updateTime.trim()) return NaN;
    var ms = parseTs(grid.updateTime);
    return Number.isFinite(ms) ? ms : NaN;
  }
  function isGridFresh(grid, nowMs) {
    var now = nowMs != null ? nowMs : Date.now();
    var ms = gridUpdateMs(grid);
    return Number.isFinite(ms) && ms <= now && (now - ms <= GRID_MAX_AGE);
  }
  function gridStatusText(grid, savedAt, fromCache, isDegraded, nowMs) {
    var now = nowMs != null ? nowMs : Date.now();
    var online = typeof navigator === "undefined" || navigator.onLine !== false;
    var cached = !!(fromCache || (savedAt > 0));
    var updMs = gridUpdateMs(grid);
    var hasValidUpd = Number.isFinite(updMs) && updMs <= now;
    var fresh = isGridFresh(grid, now);
    var stamp = hasValidUpd ? pt(updMs, { weekday: dayKey(updMs) !== dayKey(now) })
      : (savedAt > 0 ? savedClock(savedAt) : "");
    if (!online) {
      if (!fresh) return stamp ? "Offline · stale · " + stamp : "Offline · stale";
      return stamp ? "Offline · " + stamp : "Offline";
    }
    if (cached) {
      if (!fresh) return stamp ? "Cached · stale · " + stamp : "Cached · stale";
      return stamp ? "Cached · " + stamp : "Cached";
    }
    if (isDegraded) {
      if (!fresh) return stamp ? "Offline · stale · " + stamp : "Offline · stale";
      return stamp ? "Offline · " + stamp : "Offline";
    }
    if (!fresh) {
      return hasValidUpd ? "Stale · NWS " + stamp : "Stale · NWS time unverified";
    }
    return "";
  }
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
  function lieFiText(d) {
    if (d && d.grid) {
      var cached = !!(showingSaved || d.gridFromCache || d.pointFromCache || d.gridSavedAt || d.pointSavedAt);
      return gridStatusText(d.grid, d.gridSavedAt || d.pointSavedAt || lastReadingAt, cached, degraded);
    }
    var online = typeof navigator === "undefined" || navigator.onLine !== false;
    if (isTrulyLive({ online: online, degraded: degraded, showingSaved: showingSaved, freshWithinWindow: true })) return "";
    if (!lastReadingAt) return (degraded || !online) ? "Offline" : "Cached";
    var stamp = savedClock(lastReadingAt);
    return (degraded || !online) ? "Offline · " + stamp : "Cached · " + stamp;
  }
  function lieFiHTML(d) {
    var text = lieFiText(d);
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
      .then(function (r) {
        if (!r.ok) throw new Error("HTTP " + r.status);
        var fromCache = isCachedResponse(r);
        return r.json().then(function (body) { return { body: body, fromCache: fromCache }; });
      })
      .then(function (res) {
        var body = res && res.body, fromCache = !!(res && res.fromCache);
        if (sig && sig.aborted) throw abortErr();
        if (!body || (body.properties == null && body.features == null && body.zones == null)) throw new Error("empty");
        if (fromCache || body.__fromCache) {
          if (cache[url] && cache[url].p === p) delete cache[url];
          body.__fromCache = true;
          var storedHit = readJSONStore()[url];
          var updMs = body.properties ? gridUpdateMs(body.properties) : NaN;
          body.__savedAt = (storedHit && freshEnough(storedHit.t) ? storedHit.t : 0) ||
            (Number.isFinite(updMs) && updMs <= Date.now() ? updMs : Date.now());
          body.__receivedAt = 0;
          if (!isolated) {
            showingSaved = true;
            lastReadingAt = lastReadingAt ? Math.min(lastReadingAt, body.__savedAt) : body.__savedAt;
          }
          return body;
        }
        body.__fromCache = false;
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
          stored.body.__fromCache = true;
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
      if (props && typeof props === "object") {
        props.__savedAt = d.__savedAt || 0;
        props.__fromCache = !!d.__fromCache;
      }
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
      : fresh ? liveStatusLabel({ online: online, degraded: deg, showingSaved: saved, freshWithinWindow: fresh, stamp: stamp })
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
      var html = '<span class="wx-adv ' + lvl + '" title="' + esc(txt) + '"></span><span class="wx-advt ' + lvl + '">' + esc(txt) + '</span><span class="wx-warn-badge ' + lvl + '">NWS alert</span>' +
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
      html: '<span class="wx-warn-off"><span class="wx-warn-full">Alerts for the selected time are unknown</span><span class="wx-warn-short">Alerts unknown</span><span class="wx-warn-badge">Alerts ?</span></span>'
    };
    if (effScope === "marine_unverified") {
      if (!checkedMs && lastCheckedMs > 0) {
        var staleUnv = staleAdvisoryText(lastCheckedMs, "marine_unverified");
        return {
          kind: "unknown", level: "unknown", stale: true, marineUnverified: true, staleText: staleUnv, text: staleUnv, shortText: "Marine unverified",
          html: '<span class="wx-warn-off"><span class="wx-warn-full">' + esc(staleUnv) + '</span><span class="wx-warn-short">Marine unverified</span><span class="wx-warn-badge wx-warn-badge-wind">Unverified</span></span>'
        };
      }
      var unvTxt = "Marine coverage unverified \u2014 verify NWS";
      return {
        kind: "unknown", level: "unknown", stale: true, marineUnverified: true, staleText: unvTxt, text: unvTxt, shortText: "Marine unverified",
        html: '<span class="wx-warn-off"><span class="wx-warn-full">' + esc(unvTxt) + '</span><span class="wx-warn-short">Marine unverified</span><span class="wx-warn-badge wx-warn-badge-wind">Unverified</span></span>'
      };
    }
    if (!validZone && failed) {
      if (lastCheckedMs > 0) {
        var staleInland = staleAdvisoryText(lastCheckedMs, effScope);
        return {
          kind: "unknown", level: "unknown", stale: true, text: staleInland, shortText: "Alerts stale",
          html: '<span class="wx-warn-off"><span class="wx-warn-full">' + esc(staleInland) + '</span><span class="wx-warn-short">Alerts stale</span><span class="wx-warn-badge">Stale</span></span>'
        };
      }
      return {
        kind: "unknown", level: "unknown", text: "NWS alerts unavailable", shortText: "Alerts n/a",
        html: '<span class="wx-warn-off"><span class="wx-warn-full">NWS alerts unavailable</span><span class="wx-warn-short">Alerts n/a</span><span class="wx-warn-badge">Alerts n/a</span></span>'
      };
    }
    if (!validZone) return { kind: "none", level: "none", text: "", html: "" };
    if (failed || list == null || !checkedMs) {
      if (lastCheckedMs > 0) {
        var staleTxt = staleAdvisoryText(lastCheckedMs, "marine");
        return {
          kind: "unknown", level: "unknown", stale: true, text: staleTxt, shortText: "Advisories stale",
          html: '<span class="wx-warn-off"><span class="wx-warn-full">' + esc(staleTxt) + '</span><span class="wx-warn-short">Advisories stale</span><span class="wx-warn-badge">Stale</span></span>'
        };
      }
      return {
        kind: "unknown", level: "unknown", text: "Marine warnings unavailable", shortText: "Warnings n/a",
        html: '<span class="wx-warn-off"><span class="wx-warn-full">Marine warnings unavailable</span><span class="wx-warn-short">Warnings n/a</span><span class="wx-warn-badge">Alerts n/a</span></span>'
      };
    }
    var clk = pt(checkedMs);
    var full = "No NWS marine warnings · " + validZone + " · checked " + clk;
    var shortTxt = "No marine warnings · checked " + clk;
    return {
      kind: "clear", level: "ok", text: full, shortText: shortTxt,
      html: '<span class="wx-warn-ok"><span class="wx-warn-full">' + esc(full) + '</span><span class="wx-warn-short">' + esc(shortTxt) + '</span><span class="wx-warn-badge">No alerts</span></span>'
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
    var nonLiveLabel = (!obs.stale && !obsLive) ? liveStatusLabel({ online: online, degraded: deg, showingSaved: saved, freshWithinWindow: !obs.stale, stamp: stamp }) : "";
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
      css.textContent = [
        ".wxstrip.liefi{height:auto;min-height:44px;flex-wrap:wrap;white-space:normal;border-radius:16px;padding-top:8px;padding-bottom:8px}",
        ".wx-lie{flex:1 0 100%;color:var(--muted);font-weight:600;font-size:12px;line-height:1.2;padding:0 4px 1px}",
        "@media(min-width:761px){html[data-theme]:not([data-st-recon-a=\"1\"]) body #stModes #wxStrip{justify-content:flex-start}html[data-theme]:not([data-st-recon-a=\"1\"]) body #stModes #wxStrip::before{inset:2px 0}html[data-theme]:not([data-st-recon-a=\"1\"]) body #stModes #wxStrip :is(.wx-warn-off,.wx-warn-full,.wx-advt){font-size:16px;line-height:1.18;overflow:visible;text-overflow:clip}html[data-theme]:not([data-st-recon-a=\"1\"]) body #stModes #wxStrip.liefi:has(.wx-off){grid-template-rows:auto auto;row-gap:1px;padding-top:4px;padding-bottom:4px;height:auto;min-height:44px;align-items:center}html[data-theme]:not([data-st-recon-a=\"1\"]) body #stModes #wxStrip.liefi:has(.wx-off) .wx-warn-off{font-size:16px;line-height:1.15;overflow:visible;text-overflow:clip}html[data-theme]:not([data-st-recon-a=\"1\"]) body #stModes #wxStrip.liefi:has(.wx-off) .wx-off{font-size:16px;line-height:1.15}}",
        "html[data-theme]:not([data-st-recon-a=\"1\"]) body #mapStatus{font-size:16px!important;line-height:1.2!important;padding:3px 10px!important}",
        "body:has(#mapStatus:not([hidden])) #stAreaPill{top:calc(var(--below-wx,100px) + 34px)!important;max-width:calc(100vw - 24px)}",
        "@media(max-width:767px){html[data-theme]:not([data-st-recon-a=\"1\"]) body #mapStatus:not([hidden]){top:calc(var(--below-wx,92px) + 2px)!important;left:6px!important;right:auto!important;transform:none!important;max-width:calc(100vw - 12px)!important;white-space:nowrap!important}}",
        "@media(min-width:900px) and (min-height:580px){html[data-theme]:not([data-st-recon-a=\"1\"]) body #stModes #wxStrip{justify-content:flex-start;max-width:min(680px,calc(100vw - 640px))}html[data-theme]:not([data-st-recon-a=\"1\"]) body #sheet.desk-collapsed #verdict :is(#verdictWhen,#verdictDir,#verdictStation .v-link,#verdictAge){font-size:16px;line-height:1.25}html[data-theme]:not([data-st-recon-a=\"1\"]) body #sheet.desk-collapsed #verdict #verdictDir{flex-wrap:wrap;max-width:100%;white-space:normal;overflow-wrap:anywhere}}",
        "html body #stModes .wxstrip .wx-warn-badge{display:none}",
        "@media(max-width:390px){html body #stModes .stm-wx{flex:1 1 0;min-width:44px;max-width:100%;overflow:hidden}html[data-theme] body #stModes #wxStrip{height:44px;max-height:44px;min-height:44px;width:100%;min-width:44px;max-width:100%;flex:1 1 0;flex-wrap:nowrap;overflow:hidden;box-sizing:border-box}html body #stModes .wxstrip .wx-warn-badge:not(.wx-warn-badge-wind){display:inline;white-space:nowrap;font-weight:700}html body #stModes .wxstrip:has(.wx-warn-badge:not(.wx-warn-badge-wind)) .wx-warn-short{display:none}html body #stModes .wxstrip:has(.wx-obs,.wx-w) .wx-warn-badge-wind{display:inline;white-space:nowrap;font-weight:700}html body #stModes .wxstrip:has(.wx-obs,.wx-w):has(.wx-warn-badge-wind) .wx-warn-short{display:none}html body #stModes .wxstrip:has(.wx-obs,.wx-w){flex-direction:column;justify-content:center;align-items:center;gap:0}html body #stModes .wxstrip:has(.wx-obs,.wx-w)>:is(.wx-warn-off,.wx-warn-ok,.wx-obs,.wx-w){max-width:100%;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;font-size:16px;line-height:1.04}html body #stModes .wxstrip:has(.wx-warn-badge,.wx-warn-off,.wx-warn-ok) .wx-off{display:none}html body #stModes .wxstrip.alert .wx-advt{display:none}html[data-theme]:not([data-st-recon-a=\"1\"]) body #stModes .stm-help{margin-right:2px}html[data-theme]:not([data-st-recon-a=\"1\"]) body #stModes #wxStrip{padding:2px 4px;border-radius:6px}html[data-theme]:not([data-st-recon-a=\"1\"]) body #stModes #wxStrip::before{inset:1px 0;border-radius:6px}html[data-theme]:not([data-st-recon-a=\"1\"]) body #stModes #wxStrip :is(.wx-warn-off,.wx-warn-short,.wx-warn-badge,.wx-advt,.wx-obs,.wx-w){font-size:16px;line-height:1.06}}",
        "@media(max-width:360px){html[data-theme]:not([data-st-recon-a=\"1\"]) body #stModes .stm-views .stm-pill{padding-inline:4px}html[data-theme]:not([data-st-recon-a=\"1\"]) body #stModes #wxStrip{padding:2px 3px;letter-spacing:-0.025em}html[data-theme]:not([data-st-recon-a=\"1\"]) body #stModes #wxStrip :is(.wx-warn-off,.wx-warn-short,.wx-warn-badge,.wx-advt,.wx-obs,.wx-w){font-size:16px;line-height:1.05;letter-spacing:-0.025em}}"
      ].join("");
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
          return { lat: lat, lon: lon, props: p, pointSavedAt: pSaved, pointFromCache: !!(p && p.__fromCache), grid: r[0] && r[0].properties, gridSavedAt: (r[0] && r[0].__savedAt) || 0, gridFromCache: !!(r[0] && r[0].__fromCache), zone: z, zoneComplete: zComplete, zoneFc: r[1][1] && r[1][1].properties, zoneName: r[1][2], alerts: al, alertsScope: scope, alertsLive: !!(!pSaved && zComplete && al && al.__live), alertsExpired: !!(al && al.__expired), alertsCheckedAt: alChecked };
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
    var gridFresh = isGridFresh(d.grid);
    var stripCached = !!(showingSaved || d.gridFromCache || d.pointFromCache || d.gridSavedAt || d.pointSavedAt);
    var isDegraded = !!(degraded || navigator.onLine === false);
    var isStale = !isTrulyLive({ online: navigator.onLine !== false, degraded: degraded, showingSaved: stripCached, freshWithinWindow: gridFresh });
    var asOfTxt = (isDegraded || stripCached) && lastReadingAt ? savedClock(lastReadingAt) : "";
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
      CHEV + lieFiHTML(d);
    strip.classList.toggle("liefi", !!lieFiText(d));
    lastDay = Object.assign({
      place: place, short: first.shortForecast, hi: today.hi, lo: today.lo, wlo: today.wlo, whi: today.whi,
      wdir: dirName(today.wdir), pop: today.pop,
      alerts: al.map(alertSummary),
      alertsFailed: alertsFailed, alertsCurrent: !!view.checked, alertsCheckedAt: view.lastChecked || 0, alertsStaleText: lead.staleText || (lead.stale ? lead.text : ""), t: today.t, degraded: isDegraded, cached: stripCached, fromCache: stripCached, stale: !gridFresh, asOf: asOfTxt, updated: d.grid && d.grid.updateTime // the forecast's issue time, for the verdict line's data age
    }, viewMeta);
    try { window.dispatchEvent(new CustomEvent("salish:weather", { detail: lastDay })); } catch (e) { /* old browser */ }
    var top = isLive() && lead.top;
    strip.setAttribute("aria-label", (!top && lead.text ? lead.text + ". " : "") + (isLive() ? "Today" : "Viewed day") + " near " + (place || "map center") + ": " + first.shortForecast + ", wind " + (obsOut.text || fcWindTxt) + ", rain chance " + rainText(today.pop) + (top ? ", " + top.event : "") + (top && lead.staleText ? ". " + lead.staleText : "") + ". Show 7 days.");
    renderPanel(d, ds, place, obs, lead, view);
    if (isReconA()) condAOnStripWeather(d);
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
    var panelBannerTxt = lieFiText(d);
    var staleBanner = panelBannerTxt ? '<p class="wx-stale-banner" role="status">' + esc(panelBannerTxt) + " — NWS forecast</p>" : "";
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
      ? '<p class="wxnote wx-stale-banner">' + esc(liveStatusLabel({ online: navigator.onLine !== false, degraded: obsDeg, showingSaved: obsSaved, freshWithinWindow: !obs.stale, stamp: pt(obs.obsMs) })) + ": <b>" + obsBody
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
      var dCached = !!(d.gridFromCache || d.pointFromCache || d.gridSavedAt || d.pointSavedAt);
      if (!degraded && !dCached) {
        showingSaved = false;
        lastReadingAt = Date.now();
        if (d.grid) writeLast(key, d, lastReadingAt);
      } else if (dCached) {
        showingSaved = true;
        var cTs = d.gridSavedAt || d.pointSavedAt || lastReadingAt || Date.now();
        lastReadingAt = lastReadingAt ? Math.min(lastReadingAt, cTs) : cTs;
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
          var out = { lat: lat, lon: lon, cardMeta: cardMeta || null, props: p, pointSavedAt: pSaved, pointFromCache: !!(p && p.__fromCache), grid: r[0] && r[0].properties, gridSavedAt: (r[0] && r[0].__savedAt) || 0, gridFromCache: !!(r[0] && r[0].__fromCache), zone: z, zoneComplete: zComplete, zoneFc: r[1][1] && r[1][1].properties, zoneName: r[1][2], alerts: al, alertsScope: scope, alertsLive: !!(!pSaved && zComplete && al && al.__live), alertsExpired: !!(al && al.__expired), alertsCheckedAt: alChecked };
          if (isReconA()) condACacheWx(out);
          return out;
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
      var cardCached = !!(d.gridFromCache || d.pointFromCache || cardSaved);
      var cardStaleTxt = gridStatusText(d.grid, cardSaved, cardCached, false);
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
      var cardCached = !!(d && (d.gridFromCache || d.pointFromCache || cardSaved));
      var cardStaleTxt = d && d.grid ? gridStatusText(d.grid, cardSaved, cardCached, false)
        : (navigator.onLine === false
          ? (cardSaved ? "Offline · " + savedClock(cardSaved) : "Offline")
          : (cardCached ? (cardSaved ? "Cached · " + savedClock(cardSaved) : "Cached") : ""));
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
      ensureCardAgeTimer();
      var alertsSlot = isReconA() && (body.querySelector("[data-rb-alerts-slot]") || el.querySelector("[data-rb-alerts-slot]"));
      if (alertsSlot && typeof alertsSlot.appendChild === "function") {
        alertsSlot.hidden = false;
        if (typeof alertsSlot.removeAttribute === "function") alertsSlot.removeAttribute("hidden");
        alertsSlot.appendChild(host);
        return;
      }
      var rBefore = body.querySelector('[data-slot="live-strip"]') || body.querySelector('[data-slot="now"]') || body.querySelector(".rb-actions") || body.querySelector(".rb-sources") || body.querySelector(".rb-safe");
      while (rBefore && rBefore.parentNode && rBefore.parentNode !== body) rBefore = rBefore.parentNode;
      if (rBefore && rBefore.parentNode === body) body.insertBefore(host, rBefore); else body.appendChild(host);
      return;
    }
    var hasChart = !!body.querySelector("svg.chart");
    var titleEl = el.querySelector(".title h3") || el.querySelector(".ov-title") || el.querySelector(".rb-htitle h3") || el.querySelector(".rb-title") || el.querySelector("h3");
    var sec = cardSection(lat, lon, hasChart, titleEl && titleEl.textContent ? titleEl.textContent.trim() : "", cardMeta);
    cardRequest.host = sec;
    ensureCardAgeTimer();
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
    if (cardAgeTimer && typeof clearInterval === "function") { clearInterval(cardAgeTimer); cardAgeTimer = null; }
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
      var stripGridStale = !!(current && current.d && current.d.grid && !isGridFresh(current.d.grid, now));
      var stripStale = !!(current && current.d && current.d.alertsCheckedAt > 0 && now - current.d.alertsCheckedAt >= TTL) || stripGridStale;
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
      collectOpenCardHosts().forEach(function (host) {
        var d = host._wxData;
        if (d && ((d.alertsCheckedAt > 0 && now - d.alertsCheckedAt >= TTL) || (d.grid && !isGridFresh(d.grid, now)))) anyCardStale = true;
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
      if (isReconA()) condAOnOnline();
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
    if (isReconA()) condAMountFromStart(map);
    setInterval(function () {
      if (!document.hidden) sweepExpiredAlerts();
    }, 60000);
    setInterval(function () {
      if (!document.hidden && navigator.onLine !== false) { current = null; update(map); repaintCards(true); }
    }, TTL);
    window.addEventListener("pageshow", onBackNav);
    window.addEventListener("popstate", onBackNav);
    window.addEventListener("offline", function () { degraded = true; windSnapDegraded = true; windSnapGen++; if (current && current.d) renderStrip(current.d); else unavailable(); repaintCards(); if (isReconA()) condARender(); });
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
    var owner = sec.id === "card" ? sec : ((sec.closest && sec.closest("#card")) || sec._cardOwner || null);
    if (owner && (owner.hidden || owner.isConnected === false)) return false;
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
  function collectOpenCardHosts() {
    var hosts = [];
    if (cardRequest && cardRequest.host) hosts.push(cardRequest.host);
    if (typeof document !== "undefined" && document.querySelectorAll) {
      document.querySelectorAll(".wxcard").forEach(function (sec) {
        if (hosts.indexOf(sec) < 0) hosts.push(sec);
      });
      document.querySelectorAll("[data-rb-alerts]").forEach(function (host) {
        if (hosts.indexOf(host) < 0) hosts.push(host);
      });
    }
    return hosts;
  }
  function repaintCards(refresh) {
    collectOpenCardHosts().forEach(function (host) {
      if (!cardVisible(host)) return;
      if (host.className && String(host.className).indexOf("wxcard") >= 0) {
        var head = host.querySelector(".wxh"), sn = (host.dataset && host.dataset.stationName) || "";
        if (head) head.innerHTML = (isLive() ? "Next 24 hours" : "Next 24 hours from " + esc(pt(VIEW(), { weekday: "short" }))) + "<span>" + (sn ? "NWS forecast near " + esc(sn) : "NWS forecast") + "</span>";
      }
      if (host._wxData && host._wxPaint) host._wxPaint(host._wxData);
      // Expire the old all-clear immediately, then check the card's own place, not map center.
      var owner = (host.closest && host.closest("#card")) || host._cardOwner || null;
      if (refresh && host._wxRefresh && !(owner && owner.querySelector && owner.querySelector(".wp-top"))) host._wxRefresh();
    });
  }
  var cardAgeTimer = null;
  function ensureCardAgeTimer() {
    if (strip || cardAgeTimer || typeof setInterval !== "function") return;
    cardAgeTimer = setInterval(function () {
      if (strip) {
        if (typeof clearInterval === "function") clearInterval(cardAgeTimer);
        cardAgeTimer = null;
        return;
      }
      if (typeof document !== "undefined" && document.hidden) return;
      var now = Date.now();
      var anyStale = false;
      collectOpenCardHosts().forEach(function (host) {
        var d = host._wxData;
        if (d && ((d.alertsCheckedAt > 0 && now - d.alertsCheckedAt >= TTL) || (d.grid && !isGridFresh(d.grid, now)))) anyStale = true;
      });
      if (anyStale) repaintCards(false);
    }, 60000);
  }
  var cardOnlinePairIgnore = null, cardOnlinePairTimer = null;
  function clearCardOnlinePair() {
    cardOnlinePairIgnore = null;
    if (cardOnlinePairTimer != null && typeof clearTimeout === "function") {
      clearTimeout(cardOnlinePairTimer);
      cardOnlinePairTimer = null;
    }
  }
  function onCardOnline(ev) {
    if (strip) return;
    var evType = ev && typeof ev.type === "string" ? ev.type : "";
    if (evType && cardOnlinePairIgnore && evType === cardOnlinePairIgnore) {
      clearCardOnlinePair();
      return;
    }
    clearCardOnlinePair();
    if (evType === "online" || evType === "salish:online") {
      cardOnlinePairIgnore = evType === "online" ? "salish:online" : "online";
      if (typeof setTimeout === "function") {
        cardOnlinePairTimer = setTimeout(function () {
          cardOnlinePairTimer = null;
          cardOnlinePairIgnore = null;
        }, 0);
      }
    }
    repaintCards(true);
  }
  window.addEventListener("offline", function () { clearCardOnlinePair(); if (!strip) repaintCards(false); });
  window.addEventListener("online", onCardOnline);
  window.addEventListener("salish:online", onCardOnline);
  // Repaint the existing card from its own grid without fetching a different place.
  if (window.SalishTime) window.SalishTime.onChange(function () {
    lastDay = null;
    if (strip && current) renderStrip(current.d);
    else if (strip && !isLive() && strip.querySelector(".wx-obs")) unavailable();
    repaintCards();
    if (isReconA()) condARender();
  });
  // hours(lat, lon): the NWS gridded hourly wind for a spot (app.js chop state & recon.js NOW).
  // Freshness comes from this grid fetch's own __savedAt marker, never the global strip state.
  function hoursAt(lat, lon, owner) {
    var sig = cardRequest && cardRequest.el === owner && cardRequest.lat === lat &&
      cardRequest.lon === lon && cardRequest.ctl ? cardRequest.ctl.signal : null;
    return loadHourly(lat, lon, null, sig).then(function (d) {
      if (!d.grid) throw new Error("Forecast grid unavailable");
      var savedAt = d.gridSavedAt || 0;
      var cached = !!(d.gridFromCache || savedAt);
      return {
        hours: gridHours(d.grid), office: d.props && d.props.gridId, updated: d.grid && d.grid.updateTime,
        degraded: !!savedAt, cached: cached, stale: !isGridFresh(d.grid), asOf: savedAt ? savedClock(savedAt) : ""
      };
    });
  }
  window.SalishWeather = { hours: hoursAt, day: function () { return lastDay; }, hourlySeries: hourlySeries, gridHours: gridHours, isTrulyLive: isTrulyLive, isOverviewSuppressed: isStatewideOverview, isKnownSaltwater: isKnownSaltwater, resolveAlertScope: resolveAlertScope, buildAlertVerifyLink: buildAlertVerifyLink, windMarkerState: windMarkerState, normalizeAlerts: normalizeAlerts, purgeExpiredAlerts: purgeExpiredAlerts, staleAdvisoryText: staleAdvisoryText, formatWind: formatWind, pickWindObs: pickWindObs, windStaleMs: windStaleMs, windObsHTML: windObsHTML, formatWindAge: formatWindAge, formatMarineLead: formatMarineLead, refresh: function () { if (isStatewideOverview()) { suppressForOverview(); return; } current = null; lastKey = ""; windSnapDone = false; if (window.SalishMap && strip && panel) update(window.SalishMap); } };

  // =========================================================================
  // RFC-042 Conditions Overlay (ST29-RECON-01-BUILD-A)
  // Strictly gated behind isReconA(). When OFF: zero new DOM, zero behavior
  // or network changes. When ON: exports window.SalishConditionsA.
  // =========================================================================
  var COND_STALE_MS = 24 * HOUR;
  var COND_RIVER_STALE_MS = 6 * HOUR;
  var COND_STATION_MAX_KM = 25;

  function isReconA() {
    return !!(
      (typeof window !== "undefined" && window.SalishReconA && typeof window.SalishReconA.isOn === "function" && window.SalishReconA.isOn()) ||
      (typeof window !== "undefined" && window.__ST_RECON_A) ||
      (typeof document !== "undefined" && document.documentElement && typeof document.documentElement.getAttribute === "function" && document.documentElement.getAttribute("data-st-recon-a") === "1")
    );
  }

  var condState = {
    mounted: false,
    open: false,
    barEl: null,
    pillEl: null,
    chunkEls: [],
    chevEl: null,
    anchorRowEl: null,
    anchorEl: null,
    centerBtnEl: null,
    panelEl: null,
    headEl: null,
    eyebrowEl: null,
    headingEl: null,
    backBtnEl: null,
    closeBtnEl: null,
    metaEl: null,
    bodyEl: null,
    anchorGen: 0,
    anchor: {
      kind: "center",
      id: "map-center",
      name: "Map center",
      waterType: "salt",
      lat: null,
      lon: null,
      marine_area: null,
      unmapped: false
    },
    anchorCtl: null,
    wxByPoint: {},
    wxData: null,
    wxCheckedAt: 0,
    wxError: "",
    wxCanada: false,
    lakeData: null,
    lakeFromCache: false,
    lakeCheckedAt: 0,
    riverData: null,
    riverFromCache: false,
    riverCheckedAt: 0,
    lakesFeed: null,
    riversFeed: null,
    customTide: null,
    customCurrent: null,
    customWindObs: null,
    lastSnapshot: null,
    listenersBound: false,
    keyHandler: null,
    timeHandler: null,
    condReadyHandler: null,
    offlineHandler: null,
    onlineHandler: null
  };

  function condKm(lat1, lon1, lat2, lon2) {
    var r = Math.PI / 180;
    var dLat = (lat2 - lat1) * r, dLon = (lon2 - lon1) * r;
    var h = Math.sin(dLat / 2) * Math.sin(dLat / 2) +
      Math.cos(lat1 * r) * Math.cos(lat2 * r) * Math.sin(dLon / 2) * Math.sin(dLon / 2);
    return 12742 * Math.asin(Math.min(1, Math.sqrt(h)));
  }

  function condDistNm(kmVal) {
    if (!Number.isFinite(kmVal) || kmVal < 0) return "";
    var nm = kmVal / 1.852;
    return nm >= 10 ? Math.round(nm) + " nm" : nm.toFixed(1) + " nm";
  }

  function condIsOnline() {
    return typeof navigator === "undefined" || navigator.onLine !== false;
  }

  function condNormalizeWaterType(ctx) {
    if (!ctx || typeof ctx !== "object") return "salt";
    var explicit = String(ctx.waterType || ctx.water_type || "").toLowerCase().trim();
    if (explicit === "lake" || explicit === "reservoir" || explicit === "pond" || explicit === "freshwater_lake") return "lake";
    if (explicit === "river" || explicit === "stream" || explicit === "creek" || explicit === "freshwater_river") return "river";
    if (explicit === "salt" || explicit === "marine" || explicit === "saltwater") return "salt";
    var raw = String(ctx.type || ctx.kind || "").toLowerCase().trim();
    if (raw === "lake" || raw === "reservoir" || raw === "pond") return "lake";
    if (raw === "river" || raw === "stream" || raw === "creek") return "river";
    if (raw === "hole" || raw === "pier" || raw === "launch" || raw === "beach" || raw === "station" || raw === "current" || raw === "tide" || raw === "salt" || raw === "marine") {
      if (ctx.isMarine === false || ctx.inland === true) {
        var nm1 = String(ctx.id || ctx.name || "").toLowerCase();
        return /\b(river|creek|fork|slough)\b|-river\b|-creek\b/.test(nm1) ? "river" : "lake";
      }
      return "salt";
    }
    if (raw === "water" || ctx.isMarine === false || ctx.inland === true) {
      var nm2 = String(ctx.id || ctx.name || "").toLowerCase();
      return /\b(river|creek|fork|slough)\b|-river\b|-creek\b/.test(nm2) ? "river" : "lake";
    }
    if (raw === "center") {
      var home = typeof window !== "undefined" ? window.SalishHome : null;
      if (home && home.inland === true && home.marine === false) {
        var hName = String(home.name || "").toLowerCase();
        if (/\b(river|creek)\b/.test(hName)) return "river";
        if (/\b(lake|reservoir|pond|potholes)\b/.test(hName)) return "lake";
      }
      return "salt";
    }
    return "salt";
  }

  function condHasPrivateCard() {
    if (typeof document === "undefined" || !document.getElementById) return false;
    var cardEl = document.getElementById("card");
    return !!(cardEl && !cardEl.hidden && cardEl.querySelector && cardEl.querySelector(".wp-top"));
  }

  function condIsPrivateCtx(ctx) {
    if (!ctx || typeof ctx !== "object") return false;
    if (ctx.isPrivate === true || ctx.private === true) return true;
    var k = String(ctx.kind || ctx.type || "").toLowerCase();
    if (k === "waypoint" || k === "private" || k === "pin" || k === "gps") return true;
    if (ctx.el && ctx.el.querySelector && ctx.el.querySelector(".wp-top")) return true;
    return false;
  }

  function condSafeCenterPoint() {
    var map = typeof window !== "undefined" ? window.SalishMap : null;
    if (map && typeof map.getCenter === "function") {
      var c = map.getCenter();
      if (c && Number.isFinite(+c.lat) && Number.isFinite(+c.lng)) {
        var ptKey = ll(+c.lat, +c.lng);
        if (!privatePoint || ptKey !== privatePoint) {
          return { lat: +c.lat, lon: +c.lng };
        }
      }
    }
    var home = typeof window !== "undefined" ? window.SalishHome : null;
    if (home && Number.isFinite(+home.lat) && Number.isFinite(+home.lon)) {
      var hKey = ll(+home.lat, +home.lon);
      if (!privatePoint || hKey !== privatePoint) {
        return { lat: +home.lat, lon: +home.lon };
      }
    }
    return { lat: null, lon: null };
  }

  function condGetPreds() {
    if (typeof window === "undefined") return null;
    if (typeof window.SalishGetPreds === "function") {
      try {
        var p = window.SalishGetPreds();
        if (p) return p;
      } catch (e) { /* ignore */ }
    }
    return window.SalishPredData || window.SalishLivePreds || window.SalishPredictions || null;
  }

  function condACacheWx(d) {
    if (!d || !Number.isFinite(+d.lat) || !Number.isFinite(+d.lon)) return;
    var k = ll(+d.lat, +d.lon);
    var keys = Object.keys(condState.wxByPoint);
    if (keys.length >= 16 && !Object.prototype.hasOwnProperty.call(condState.wxByPoint, k)) {
      keys.sort(function (a, b) { return (condState.wxByPoint[a].t || 0) - (condState.wxByPoint[b].t || 0); });
      delete condState.wxByPoint[keys[0]];
    }
    condState.wxByPoint[k] = { t: Date.now(), d: d };
    var a = condState.anchor;
    if (a && Number.isFinite(a.lat) && Number.isFinite(a.lon) && ll(a.lat, a.lon) === k) {
      condState.wxData = d;
      condState.wxCheckedAt = (d.alertsCheckedAt || (d.grid && parseTs(d.grid.updateTime)) || Date.now());
      condState.wxError = "";
      condState.wxCanada = false;
      if (condState.mounted) condARender();
    }
  }

  function condAOnStripWeather(d) {
    if (!d) return;
    condACacheWx(d);
    if (condState.mounted && condState.anchor && condState.anchor.kind === "center") {
      if (Number.isFinite(+d.lat) && Number.isFinite(+d.lon) && (!privatePoint || ll(+d.lat, +d.lon) !== privatePoint)) {
        if (condState.anchor.lat == null || condState.anchor.lon == null) {
          condState.anchor.lat = +d.lat;
          condState.anchor.lon = +d.lon;
        }
        if (ll(condState.anchor.lat, condState.anchor.lon) === ll(+d.lat, +d.lon)) {
          condState.wxData = d;
          condState.wxCheckedAt = d.alertsCheckedAt || Date.now();
          condState.wxError = "";
          condState.wxCanada = false;
        }
      }
      condARender();
    }
  }

  function condFindCachedWx(lat, lon) {
    if (!Number.isFinite(lat) || !Number.isFinite(lon)) return null;
    var k = ll(lat, lon);
    var now = Date.now();
    var hit = condState.wxByPoint[k];
    if (hit && hit.d && now - hit.t < TTL) return hit.d;
    if (current && current.d && Number.isFinite(+current.d.lat) && Number.isFinite(+current.d.lon) && ll(+current.d.lat, +current.d.lon) === k) {
      return current.d;
    }
    if (typeof document !== "undefined" && document.querySelectorAll) {
      var found = null;
      document.querySelectorAll(".wxcard, [data-rb-alerts]").forEach(function (el) {
        if (found || !el._wxData) return;
        var ed = el._wxData;
        if (Number.isFinite(+ed.lat) && Number.isFinite(+ed.lon) && ll(+ed.lat, +ed.lon) === k) found = ed;
      });
      if (found) return found;
    }
    return null;
  }

  function condValueAt(series, t) {
    if (!Array.isArray(series) || !Number.isFinite(t)) return null;
    for (var i = 1; i < series.length; i++) {
      var pa = series[i - 1], pb = series[i];
      if (!Array.isArray(pa) || !Array.isArray(pb)) continue;
      var a = parseTs(pa[0]), b = parseTs(pb[0]);
      var va = pa[1], vb = pb[1];
      if (!Number.isFinite(a) || !Number.isFinite(b) || b <= a || typeof va !== "number" || !Number.isFinite(va) || typeof vb !== "number" || !Number.isFinite(vb)) continue;
      if (t >= a && t <= b) return va + (vb - va) * (t - a) / (b - a);
    }
    return null;
  }

  function condPickStation(table, lat, lon, maxKm) {
    if (!isPlainObject(table)) return null;
    var best = null;
    var cap = Number.isFinite(maxKm) ? maxKm : COND_STATION_MAX_KM;
    Object.keys(table).forEach(function (id) {
      var st = table[id];
      if (!isPlainObject(st) || (st.status != null && st.status !== "ok")) return;
      var hasEvents = Array.isArray(st.events) && st.events.length > 0;
      var hasSeries = (Array.isArray(st.series_ft) && st.series_ft.length > 0) || (Array.isArray(st.series_kt) && st.series_kt.length > 0);
      if (!hasEvents && !hasSeries) return;
      if (Number.isFinite(lat) && Number.isFinite(lon) && Number.isFinite(+st.lat) && Number.isFinite(+st.lon)) {
        var d = condKm(lat, lon, +st.lat, +st.lon);
        if (d > cap) return;
        if (!best || d < best.km || (d === best.km && id < best.id)) best = { id: id, st: st, km: d };
      } else if (!best) {
        best = { id: id, st: st, km: NaN };
      }
    });
    return best;
  }

  function condFeedStatus(feed, observedMs, staleMs, isForecast) {
    var online = condIsOnline();
    var now = Date.now();
    var staleWin = staleMs || COND_STALE_MS;
    var fromCache = !!(feed && (feed.__fromCache || feed.fromCache || feed.cached));
    var explicitStale = !!(feed && feed.stale === true);
    var genMs = feed && (feed.generated_utc || feed.observed_utc || feed.updated_utc) ? parseTs(feed.generated_utc || feed.observed_utc || feed.updated_utc) : NaN;
    var refMs = Number.isFinite(observedMs) ? observedMs : genMs;
    var ageTooOld = Number.isFinite(refMs) && (now - refMs > staleWin || refMs > now + WIND_MAX_SKEW_MS);
    if (!online) return "offline";
    if (explicitStale || ageTooOld) return "stale";
    if (fromCache) return "offline";
    return isForecast ? "forecast" : "observed";
  }

  function condBadgeLabel(status) {
    if (status === "observed") return "Observed";
    if (status === "forecast") return "Forecast";
    if (status === "stale") return "Stale";
    if (status === "offline") return "Offline";
    return "Missing";
  }

  function condBadgeHTML(status, extraText) {
    var st = status || "missing";
    var label = condBadgeLabel(st) + (extraText ? " · " + extraText : "");
    return '<span class="st-cond-badge is-' + esc(st) + ' st-cond-badge--' + esc(st) + '" data-status="' + esc(st) + '" data-cond-status="' + esc(st) + '">' + esc(label) + "</span>";
  }

  // ---- Saltwater Tides (strictly separate from Currents; exact NOAA instants) ----
  function condResolveTide(anchor, at) {
    if (!anchor || anchor.waterType !== "salt") return null;
    var preds = condGetPreds();
    var pick = null;
    if (condState.customTide) {
      pick = { id: condState.customTide.station_id || condState.customTide.id || "tide", st: condState.customTide, km: Number.isFinite(condState.customTide.dist_km) ? condState.customTide.dist_km : NaN };
    } else if (preds && isPlainObject(preds.tides)) {
      var home = typeof window !== "undefined" ? window.SalishHome : null;
      if (anchor.lat == null && home && home.tide && preds.tides[home.tide]) {
        pick = { id: home.tide, st: preds.tides[home.tide], km: NaN };
      } else {
        pick = condPickStation(preds.tides, anchor.lat, anchor.lon, COND_STATION_MAX_KM);
      }
    }
    if (!pick || !pick.st) {
      return {
        available: false,
        status: condIsOnline() ? "missing" : "offline",
        pillText: "Tide —",
        stationName: "",
        stationId: "",
        distText: "",
        heightFt: null,
        trend: "",
        upcoming: [],
        checkedAt: 0,
        source: "NOAA CO-OPS"
      };
    }
    var st = pick.st;
    var status = condFeedStatus(preds || st, NaN, COND_STALE_MS, true);
    var evs = (Array.isArray(st.events) ? st.events : []).filter(function (e) {
      return e && (e.type === "high" || e.type === "low") && Number.isFinite(parseTs(e.time_utc)) && typeof e.height_ft_mllw === "number" && Number.isFinite(e.height_ft_mllw);
    }).map(function (e) {
      return { type: e.type, t: parseTs(e.time_utc), height: e.height_ft_mllw, time_utc: e.time_utc };
    }).sort(function (a, b) { return a.t - b.t; });

    var hNow = condValueAt(st.series_ft, at);
    var prevEv = null, nextEv = null;
    for (var i = 0; i < evs.length; i++) {
      if (evs[i].t <= at) prevEv = evs[i];
      if (!nextEv && evs[i].t >= at) nextEv = evs[i];
    }
    var trend = "";
    if (hNow != null) {
      var hBefore = condValueAt(st.series_ft, at - 10 * 60000);
      var hAfter = condValueAt(st.series_ft, at + 10 * 60000);
      if (hBefore != null && hAfter != null) {
        trend = hAfter > hBefore + 0.01 ? "rising" : hAfter < hBefore - 0.01 ? "falling" : "";
      }
    }
    if (!trend && nextEv) {
      if (Math.abs(nextEv.t - at) <= 60000) trend = nextEv.type === "high" ? "High" : "Low";
      else trend = nextEv.type === "high" ? "rising" : "falling";
    }
    var upcoming = evs.filter(function (e) { return e.t >= at; }).slice(0, 4);
    var pillText = "Tide —";
    if (hNow != null) {
      pillText = hNow.toFixed(1) + " ft MLLW" + (trend ? " " + trend : "");
    } else if (nextEv) {
      pillText = (nextEv.type === "high" ? "High " : "Low ") + nextEv.height.toFixed(1) + " ft MLLW " + pt(nextEv.t);
    }
    if (hNow == null && !upcoming.length) status = condIsOnline() ? "missing" : "offline";
    var genMs = preds && preds.generated_utc ? parseTs(preds.generated_utc) : 0;
    return {
      available: hNow != null || upcoming.length > 0,
      status: status,
      pillText: pillText,
      stationName: st.name || st.station_name || pick.id,
      stationId: st.station_id || pick.id,
      distText: condDistNm(pick.km),
      heightFt: hNow,
      trend: trend,
      nextEvent: nextEv,
      upcoming: upcoming,
      checkedAt: Number.isFinite(genMs) ? genMs : 0,
      source: "NOAA CO-OPS"
    };
  }

  // ---- Saltwater Currents (strictly separate from Tides; NEVER inferred from tides!) ----
  function condResolveCurrent(anchor, at) {
    if (!anchor || anchor.waterType !== "salt") return null;
    var preds = condGetPreds();
    var pick = null;
    if (condState.customCurrent) {
      pick = { id: condState.customCurrent.station_id || condState.customCurrent.id || "current", st: condState.customCurrent, km: Number.isFinite(condState.customCurrent.dist_km) ? condState.customCurrent.dist_km : NaN };
    } else if (preds && isPlainObject(preds.currents)) {
      var home = typeof window !== "undefined" ? window.SalishHome : null;
      if (anchor.lat == null && home && home.id && preds.currents[home.id]) {
        pick = { id: home.id, st: preds.currents[home.id], km: NaN };
      } else {
        pick = condPickStation(preds.currents, anchor.lat, anchor.lon, COND_STATION_MAX_KM);
      }
    }
    if (!pick || !pick.st) {
      return {
        available: false,
        status: condIsOnline() ? "missing" : "offline",
        pillText: "Current n/a",
        message: "No representative current station",
        stationName: "",
        stationId: "",
        distText: "",
        speedKt: null,
        phase: "",
        nextSlack: null,
        slackWindow: null,
        upcoming: [],
        checkedAt: 0,
        source: "NOAA CO-OPS"
      };
    }
    var st = pick.st;
    var status = condFeedStatus(preds || st, NaN, COND_STALE_MS, true);
    var evs = (Array.isArray(st.events) ? st.events : []).filter(function (e) {
      return e && (e.type === "slack" || e.type === "flood" || e.type === "ebb") && Number.isFinite(parseTs(e.time_utc));
    }).map(function (e) {
      return {
        type: e.type,
        t: parseTs(e.time_utc),
        time_utc: e.time_utc,
        label: e.label || "",
        speed_kt: typeof e.speed_kt === "number" && Number.isFinite(e.speed_kt) ? e.speed_kt : null
      };
    }).sort(function (a, b) { return a.t - b.t; });

    var speed = condValueAt(st.series_kt, at);
    var prevEv = null, nextEv = null, nextSlack = null, prevSlack = null;
    for (var i = 0; i < evs.length; i++) {
      if (evs[i].t <= at) {
        prevEv = evs[i];
        if (evs[i].type === "slack") prevSlack = evs[i];
      }
      if (!nextEv && evs[i].t >= at) nextEv = evs[i];
      if (!nextSlack && evs[i].type === "slack" && evs[i].t >= at) nextSlack = evs[i];
    }
    var phase = "";
    if (speed != null && Number.isFinite(speed)) {
      if (Math.abs(speed) < 0.05) phase = "slack";
      else phase = speed > 0 ? "flood" : "ebb";
    } else if (prevEv) {
      if (prevEv.type === "flood" || prevEv.type === "ebb") phase = prevEv.type;
      else if (prevEv.label === "before flood") phase = "flood";
      else if (prevEv.label === "before ebb") phase = "ebb";
      else if (Math.abs(at - prevEv.t) <= 60000) phase = "slack";
    } else if (nextEv) {
      if (nextEv.type === "slack" && nextEv.label === "before ebb") phase = "flood";
      else if (nextEv.type === "slack" && nextEv.label === "before flood") phase = "ebb";
      else if (nextEv.type === "flood" || nextEv.type === "ebb") phase = nextEv.type;
    }

    var slackForWindow = null;
    var slackWindow = null;
    if (window.SalishSlack && typeof window.SalishSlack.fishingWindow === "function") {
      var prevWin = prevSlack ? window.SalishSlack.fishingWindow(prevSlack) : null;
      var nextWin = nextSlack ? window.SalishSlack.fishingWindow(nextSlack) : null;
      if (prevWin && at >= prevWin[0] && at <= prevWin[1]) {
        slackForWindow = prevSlack;
        slackWindow = prevWin;
      } else if (nextWin) {
        slackForWindow = nextSlack;
        slackWindow = nextWin;
      }
    }
    var upcoming = evs.filter(function (e) { return e.t >= at; }).slice(0, 4);
    var pillText = "Current n/a";
    if (speed != null && Number.isFinite(speed)) {
      pillText = Math.abs(speed).toFixed(1) + " kt" + (phase ? " " + phase : "");
    } else if (nextSlack) {
      pillText = "Slack " + pt(nextSlack.t);
    } else if (phase) {
      pillText = phase;
    }
    var available = speed != null || upcoming.length > 0;
    if (!available) status = condIsOnline() ? "missing" : "offline";
    var genMs = preds && preds.generated_utc ? parseTs(preds.generated_utc) : 0;
    return {
      available: available,
      status: status,
      pillText: pillText,
      message: available ? "" : "No representative current station",
      stationName: st.spot || st.station_name || st.name || pick.id,
      stationId: st.station_id || pick.id,
      distText: condDistNm(pick.km),
      speedKt: speed,
      phase: phase,
      nextSlack: nextSlack || slackForWindow,
      slackWindow: slackWindow,
      upcoming: upcoming,
      checkedAt: Number.isFinite(genMs) ? genMs : 0,
      source: "NOAA CO-OPS"
    };
  }

  // ---- Daylight (NOAA solar zenith via window.SalishSlack) ----
  function condResolveDaylight(anchor, at) {
    if (!anchor || anchor.unmapped || !Number.isFinite(anchor.lat) || !Number.isFinite(anchor.lon)) {
      return { available: false, status: "missing", pillText: "Daylight —", sunriseMs: NaN, sunsetMs: NaN, durationText: "", isDay: null, dayPctStart: 0, dayPctWidth: 0, nowPct: 0 };
    }
    var slackApi = typeof window !== "undefined" ? window.SalishSlack : null;
    if (!slackApi || typeof slackApi.sun !== "function") {
      return { available: false, status: "missing", pillText: "Daylight —", sunriseMs: NaN, sunsetMs: NaN, durationText: "", isDay: null, dayPctStart: 0, dayPctWidth: 0, nowPct: 0 };
    }
    var s = slackApi.sun(at, anchor.lat, anchor.lon);
    if (!s || !Number.isFinite(s.rise) || !Number.isFinite(s.set) || s.set <= s.rise) {
      return { available: false, status: "missing", pillText: "Daylight —", sunriseMs: NaN, sunsetMs: NaN, durationText: "", isDay: null, dayPctStart: 0, dayPctWidth: 0, nowPct: 0 };
    }
    var durMin = Math.max(0, Math.round((s.set - s.rise) / 60000));
    var dh = Math.floor(durMin / 60), dm = durMin % 60;
    var durText = dh + "h " + (dm < 10 ? "0" : "") + dm + "m";
    var dayStart = s.rise;
    var dayEnd = s.set;
    var p = window.SalishTime && typeof window.SalishTime.pt === "function" && typeof window.SalishTime.fromPT === "function" ? window.SalishTime.pt(at) : null;
    var midnight = p ? window.SalishTime.fromPT(p.y, p.m, p.d, 0, 0) : (Math.floor(at / (24 * HOUR)) * 24 * HOUR);
    var spanDay = 24 * HOUR;
    var pct = function (ms) { return Math.max(0, Math.min(100, ((ms - midnight) / spanDay) * 100)); };
    var pRise = pct(dayStart), pSet = pct(dayEnd), pNow = pct(at);
    return {
      available: true,
      status: "forecast",
      pillText: durText + " daylight",
      sunriseMs: dayStart,
      sunsetMs: dayEnd,
      sunriseText: pt(dayStart),
      sunsetText: pt(dayEnd),
      durationText: durText,
      isDay: at >= dayStart && at < dayEnd,
      dayPctStart: pRise,
      dayPctWidth: Math.max(2, pSet - pRise),
      nowPct: pNow,
      source: "NOAA solar zenith (90.833°)"
    };
  }

  // ---- Wind & NWS Alerts (reuses weather.js cache + windSnap) ----
  function condResolveWind(anchor, at) {
    var d = condState.wxData;
    var online = condIsOnline();
    var obs = condState.customWindObs || (isLive() && anchor && Number.isFinite(anchor.lat) && Number.isFinite(anchor.lon) ? pickWindObs(windSnap, anchor.lat, anchor.lon, Date.now()) : null);
    var obsOk = !!(isPlainObject(obs) && validWindKt(obs.wind_kt) && (obs.status == null || obs.status === "ok") && Number.isFinite(obs.obsMs) && obs.obsMs <= Date.now() + WIND_MAX_SKEW_MS);
    var obsDeg = !!(degraded || windSnapDegraded || (obsOk && obs.degraded));
    var obsSaved = !!(showingSaved || windSnapSaved || (obsOk && obs.fromCache) || (windSnap && windSnap.__fromCache));
    var obsLive = !!(obsOk && isTrulyLive({ online: online, degraded: obsDeg, showingSaved: obsSaved, freshWithinWindow: !obs.stale }));
    var obsStatus = !obsOk ? "missing" : (!online || obsDeg) ? "offline" : obs.stale ? "stale" : obsSaved ? "offline" : (obsLive ? "observed" : "stale");
    var obsDir = obsOk && validWindDir(obs.wind_dir_deg) ? dirName(obs.wind_dir_deg) : "";
    var obsW = obsOk ? roundKt(obs.wind_kt) : null;
    var obsG = obsOk && validWindKt(obs.gust_kt) ? roundKt(obs.gust_kt) : null;
    var obsText = obsOk ? (obsDir ? obsDir + " " : "") + obsW + (obsG != null && obsG > obsW ? "/" + obsG : "") + " kt" : "";

    var hrs = d && d.grid ? gridHours(d.grid) : [];
    var nowH = hrs.length ? (hrs.find(function (h) { return h.t <= at && at < h.t + HOUR; }) || hrs.filter(function (h) { return h.t <= at; }).slice(-1)[0] || hrs[0]) : null;
    var fcSaved = !!(d && (d.gridSavedAt || d.pointSavedAt || d.__savedAt));
    var updMs = d && d.grid && d.grid.updateTime ? parseTs(d.grid.updateTime) : NaN;
    var fcAgeStale = Number.isFinite(updMs) && (Date.now() - updMs > COND_STALE_MS);
    var fcStatus = !nowH ? (online ? "missing" : "offline") : (!online ? "offline" : (fcAgeStale || (d && d.stale === true)) ? "stale" : fcSaved ? "offline" : "forecast");
    var fcDir = nowH && nowH.dir != null ? dirName(nowH.dir) : "";
    var fcText = nowH && nowH.kt != null ? (fcDir ? fcDir + " " : "") + nowH.kt + (nowH.gust != null && nowH.gust > nowH.kt ? "/" + nowH.gust : "") + " kt" : "";

    var pillText = "Wind —";
    var primaryStatus = online ? "missing" : "offline";
    if (obsOk && isLive()) {
      pillText = obsText;
      primaryStatus = obsStatus;
    } else if (fcText) {
      pillText = fcText;
      primaryStatus = fcStatus;
    }

    var alView = d ? alertView(d, true) : null;
    return {
      available: !!(obsOk || nowH),
      status: primaryStatus,
      pillText: pillText,
      obs: obsOk ? {
        id: obs.id,
        name: obs.name || obs.id,
        text: obsText,
        distText: Number.isFinite(obs.dist_nm) ? obs.dist_nm + " nm" : "",
        obsMs: obs.obsMs,
        ageText: formatWindAge(obs.ageMs, obs.stale),
        status: obsStatus
      } : null,
      forecast: nowH ? {
        text: fcText,
        kt: nowH.kt,
        gust: nowH.gust,
        dir: fcDir,
        pop: nowH.pop,
        tempF: nowH.tempF,
        status: fcStatus,
        office: d && d.props && d.props.gridId ? d.props.gridId : "",
        updatedMs: Number.isFinite(updMs) ? updMs : 0
      } : null,
      hours: hrs.filter(function (h) { return h.t >= at - HOUR && h.t <= at + 18 * HOUR; }).slice(0, 8),
      alertsView: alView,
      canada: !!condState.wxCanada,
      checkedAt: condState.wxCheckedAt || (Number.isFinite(updMs) ? updMs : 0),
      source: obsOk && isLive() ? "NOAA NDBC / NWS" : "NWS gridded forecast"
    };
  }

  // ---- Freshwater Lake (lake_profiles.json / SalishConditions; ZERO coastal tides!) ----
  function condParseLakeFromHTML(html) {
    if (!html || typeof html !== "string") return null;
    var text = html.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
    if (!text) return null;
    var mTemp = /(\d+(?:\.\d+)?)\s*°F/i.exec(text);
    var mBand = /(\d+)\s*[–-]\s*(\d+)\s*ft/i.exec(text);
    var stale = /\b(stale|no fresh profile)\b/i.test(text);
    var offline = /\b(offline|cached)\b/i.test(text);
    if (!mTemp && !mBand) return null;
    return {
      status: "ok",
      surface_f: mTemp ? Number(mTemp[1]) : null,
      band_ft: mBand ? [Number(mBand[1]), Number(mBand[2])] : null,
      stale: stale,
      __fromCache: offline,
      summaryText: text,
      source: "King County buoy"
    };
  }

  function condStripWaterPrefix(id) {
    return String(id == null ? "" : id).replace(/^water:/i, "");
  }

  function condLookupLakeSync(anchor) {
    if (!anchor || anchor.waterType !== "lake") return null;
    if (condState.lakeData) return condState.lakeData;
    var id = condStripWaterPrefix(anchor.id);
    var C = typeof window !== "undefined" ? window.SalishConditions : null;
    if (C) {
      if (typeof C.getLake === "function") {
        var l1 = C.getLake(id);
        if (l1) return l1;
      }
      if (C.lakes && C.lakes.lakes && C.lakes.lakes[id]) return C.lakes.lakes[id];
      if (C.lakes && C.lakes[id] && C.lakes[id].status) return C.lakes[id];
    }
    if (condState.lakesFeed && condState.lakesFeed.lakes && condState.lakesFeed.lakes[id]) {
      return condState.lakesFeed.lakes[id];
    }
    if (C && typeof C.waterHTML === "function" && id) {
      var parsed = condParseLakeFromHTML(C.waterHTML(id));
      if (parsed) return parsed;
    }
    return null;
  }

  function condResolveLake(anchor) {
    if (!anchor || anchor.waterType !== "lake") return null;
    var L = condLookupLakeSync(anchor);
    if (!L || (L.status != null && L.status !== "ok")) {
      return {
        available: false,
        status: condIsOnline() ? "missing" : "offline",
        pillText: "No live sensor",
        surfaceF: null,
        bottomF: null,
        bandFt: null,
        profile: [],
        observedMs: 0,
        source: "King County buoy"
      };
    }
    var obsMs = L.observed_utc ? parseTs(L.observed_utc) : NaN;
    var fromCache = !!(L.__fromCache || condState.lakeFromCache || (condState.lakesFeed && condState.lakesFeed.__fromCache));
    var status = condFeedStatus({ __fromCache: fromCache, stale: L.stale }, obsMs, COND_STALE_MS, false);
    var surf = Number.isFinite(L.surface_f) ? Math.round(L.surface_f) : (Array.isArray(L.profile) && L.profile[0] && Number.isFinite(L.profile[0][1]) ? Math.round(L.profile[0][1]) : null);
    var bot = Number.isFinite(L.bottom_f) ? Math.round(L.bottom_f) : null;
    var band = (L.layer && Array.isArray(L.layer.band_ft) && L.layer.band_ft.length === 2) ? L.layer.band_ft : (Array.isArray(L.band_ft) ? L.band_ft : null);
    var pillText = surf != null ? (surf + "°F" + (band ? " · " + band[0] + "–" + band[1] + " ft" : "")) : (band ? band[0] + "–" + band[1] + " ft" : "No live sensor");
    return {
      available: surf != null || !!band,
      status: surf != null || !!band ? status : (condIsOnline() ? "missing" : "offline"),
      pillText: pillText,
      surfaceF: surf,
      bottomF: bot,
      bandFt: band,
      profile: Array.isArray(L.profile) ? L.profile.slice(0, 12) : [],
      observedMs: Number.isFinite(obsMs) ? obsMs : (condState.lakeCheckedAt || 0),
      buoyName: L.buoy_name || L.station_name || L.name || "King County buoy",
      source: L.source || "King County buoy"
    };
  }

  // ---- Freshwater River (rivers.json / USGS via SalishConditions; ZERO coastal tides!) ----
  function condParseRiverFromHTML(html) {
    if (!html || typeof html !== "string") return null;
    var text = html.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
    if (!text) return null;
    var mFlow = /([\d,]+)\s*cfs/i.exec(text);
    var mStage = /(\d+(?:\.\d+)?)\s*ft\s*stage/i.exec(text);
    var mTemp = /(\d+(?:\.\d+)?)\s*°F\s*water/i.exec(text);
    var stale = /\bstale\b/i.test(text);
    var offline = /\b(offline|cached)\b/i.test(text);
    if (!mFlow && !mStage && !mTemp) return null;
    return {
      status: "ok",
      name: "",
      readings: {
        flow_cfs: mFlow ? { value: Number(mFlow[1].replace(/,/g, "")), status: "ok" } : null,
        stage_ft: mStage ? { value: Number(mStage[1]), status: "ok" } : null,
        water_temp_c: mTemp ? { value: (Number(mTemp[1]) - 32) * 5 / 9, status: "ok" } : null
      },
      stale: stale,
      __fromCache: offline
    };
  }

  function condExtractRiverGauge(feed, id) {
    if (!isPlainObject(feed)) return null;
    if (feed.readings || Number.isFinite(feed.flow_cfs) || Number.isFinite(feed.stage_ft)) return feed;
    var wEntry = feed.waters && feed.waters[id];
    var gauges = feed.gauges || {};
    if (wEntry && wEntry.primary && gauges[wEntry.primary]) return gauges[wEntry.primary];
    if (gauges[id]) return gauges[id];
    return null;
  }

  function condLookupRiverSync(anchor) {
    if (!anchor || anchor.waterType !== "river") return null;
    var id = condStripWaterPrefix(anchor.id);
    if (condState.riverData) return condExtractRiverGauge(condState.riverData, id) || condState.riverData;
    var C = typeof window !== "undefined" ? window.SalishConditions : null;
    if (C) {
      if (typeof C.getRiver === "function") {
        var r1 = C.getRiver(id);
        if (r1) return condExtractRiverGauge(r1, id) || r1;
      }
      if (C.rivers) {
        var r2 = condExtractRiverGauge(C.rivers, id);
        if (r2) return r2;
      }
    }
    if (condState.riversFeed) {
      var r3 = condExtractRiverGauge(condState.riversFeed, id);
      if (r3) return r3;
    }
    if (C && typeof C.waterHTML === "function" && id) {
      var parsed = condParseRiverFromHTML(C.waterHTML(id));
      if (parsed) return parsed;
    }
    return null;
  }

  function condResolveRiver(anchor) {
    if (!anchor || anchor.waterType !== "river") return null;
    var g = condLookupRiverSync(anchor);
    if (!g || (g.status != null && g.status !== "ok")) {
      return {
        available: false,
        status: condIsOnline() ? "missing" : "offline",
        pillText: "No gauge data",
        gaugeName: "",
        flowCfs: null,
        stageFt: null,
        waterTempF: null,
        trend: "",
        observedMs: 0,
        source: "USGS Water Data"
      };
    }
    var rd = g.readings || {};
    var fObj = rd.flow_cfs && (rd.flow_cfs.status == null || rd.flow_cfs.status === "ok") && Number.isFinite(rd.flow_cfs.value) ? rd.flow_cfs : (Number.isFinite(g.flow_cfs) ? { value: g.flow_cfs, observed_utc: g.observed_utc } : null);
    var sObj = rd.stage_ft && (rd.stage_ft.status == null || rd.stage_ft.status === "ok") && Number.isFinite(rd.stage_ft.value) ? rd.stage_ft : (Number.isFinite(g.stage_ft) ? { value: g.stage_ft, observed_utc: g.observed_utc } : null);
    var tObj = rd.water_temp_c && (rd.water_temp_c.status == null || rd.water_temp_c.status === "ok") && Number.isFinite(rd.water_temp_c.value) ? rd.water_temp_c : null;
    var flow = fObj ? Math.round(fObj.value) : null;
    var stage = sObj ? Number(sObj.value) : null;
    var wTempF = tObj ? Math.round(tObj.value * 9 / 5 + 32) : (Number.isFinite(g.water_temp_f) ? Math.round(g.water_temp_f) : null);
    var obsIso = (fObj && fObj.observed_utc) || (sObj && sObj.observed_utc) || (tObj && tObj.observed_utc) || g.observed_utc || "";
    var obsMs = obsIso ? parseTs(obsIso) : NaN;
    var fromCache = !!(g.__fromCache || condState.riverFromCache || (condState.riversFeed && condState.riversFeed.__fromCache));
    var status = condFeedStatus({ __fromCache: fromCache, stale: g.stale }, obsMs, COND_RIVER_STALE_MS, false);
    var avail = flow != null || stage != null || wTempF != null;
    var parts = [];
    if (flow != null) parts.push(flow.toLocaleString("en-US") + " cfs");
    if (stage != null) parts.push(stage.toFixed(1) + " ft");
    var pillText = parts.length ? parts.join(" · ") : (wTempF != null ? wTempF + "°F water" : "No gauge data");
    var trend = (!g.tidal && g.trend_24h && g.trend_24h.direction) ? String(g.trend_24h.direction) : "";
    return {
      available: avail,
      status: avail ? status : (condIsOnline() ? "missing" : "offline"),
      pillText: pillText,
      gaugeName: g.name || "",
      flowCfs: flow,
      stageFt: stage,
      waterTempF: wTempF,
      trend: trend,
      tidal: !!g.tidal,
      observedMs: Number.isFinite(obsMs) ? obsMs : (condState.riverCheckedAt || 0),
      source: "USGS Water Data"
    };
  }

  // ---- Overall Status Rollup (never fakes live when offline/stale) ----
  function condOverallStatus(statuses) {
    var list = (statuses || []).filter(Boolean);
    if (!condIsOnline() || list.indexOf("offline") >= 0) return "offline";
    if (list.indexOf("stale") >= 0) return "stale";
    if (list.indexOf("observed") >= 0) return "observed";
    if (list.indexOf("forecast") >= 0) return "forecast";
    return "missing";
  }

  function condDaylightRailHTML(dl) {
    if (!dl || !dl.available) {
      return '<section class="st-cond-block st-cond-section st-cond-daylight" data-cond-section="daylight">' +
        '<div class="st-cond-block-head"><span>Daylight</span>' + condBadgeHTML("missing") + '</div>' +
        '<p class="st-cond-sub">Daylight times unavailable without coordinates.</p></section>';
    }
    var tailPct = Math.max(0, 100 - (dl.dayPctStart + dl.dayPctWidth));
    return '<section class="st-cond-block st-cond-section st-cond-daylight" data-cond-section="daylight">' +
      '<div class="st-cond-daylight-info"><strong>Daylight · ' + esc(dl.durationText) + '</strong>' + condBadgeHTML("forecast", dl.isDay ? "Daylight" : "Night") + '</div>' +
      '<div class="st-cond-rail" role="img" aria-label="Daylight from ' + esc(dl.sunriseText) + " to " + esc(dl.sunsetText) + ' PT (' + esc(dl.durationText) + ')" style="--rise:' + dl.dayPctStart.toFixed(1) + '%;--tail:' + tailPct.toFixed(1) + '%;--now-pct:' + dl.nowPct.toFixed(1) + '%">' +
        '<div class="st-cond-rail-day" style="left:' + dl.dayPctStart.toFixed(1) + "%;width:" + dl.dayPctWidth.toFixed(1) + '%"></div>' +
        '<div class="st-cond-sun' + (dl.isDay ? "" : " night") + '" style="left:' + dl.nowPct.toFixed(1) + '%"></div>' +
      "</div>" +
      '<div class="st-cond-bounds"><span>Sunrise <b>' + esc(dl.sunriseText) + '</b></span><span>Sunset <b>' + esc(dl.sunsetText) + "</b></span></div>" +
      "</section>";
  }

  function condTableHTML(snap) {
    var wt = snap.waterType;
    var rows = "";
    if (wt === "salt") {
      var tideEvents = snap.tide && snap.tide.upcoming ? snap.tide.upcoming : [];
      var curEvents = snap.current && snap.current.upcoming ? snap.current.upcoming : [];
      var hrs = snap.wind && snap.wind.hours ? snap.wind.hours : [];
      var maxLen = Math.max(hrs.length, tideEvents.length, curEvents.length, 1);
      for (var i = 0; i < Math.min(maxLen, 8); i++) {
        var h = hrs[i], te = tideEvents[i], ce = curEvents[i];
        var tCell = h ? pt(h.t) : (te ? pt(te.t) : (ce ? pt(ce.t) : snap.clockText));
        var wCell = h && h.kt != null ? ((h.dir != null ? dirName(h.dir) + " " : "") + h.kt + " kt") : (i === 0 ? snap.wind.pillText : "—");
        var tdCell = te ? ((te.type === "high" ? "High " : "Low ") + te.height.toFixed(1) + " ft MLLW (" + pt(te.t) + ")") : (i === 0 && snap.tide ? snap.tide.pillText : "—");
        var cuCell = ce ? ((ce.type === "slack" ? "Slack" : ce.type + (ce.speed_kt != null ? " " + ce.speed_kt.toFixed(1) + " kt" : "")) + " (" + pt(ce.t) + ")") : (i === 0 && snap.current ? (snap.current.available ? snap.current.pillText : "No representative current station") : "—");
        var dlCell = i === 0 && snap.daylight && snap.daylight.available ? (snap.daylight.sunriseText + "–" + snap.daylight.sunsetText) : "—";
        rows += "<tr><td>" + esc(tCell) + "</td><td>" + esc(wCell) + "</td><td>" + esc(tdCell) + "</td><td>" + esc(cuCell) + "</td><td>" + esc(dlCell) + "</td></tr>";
      }
      return '<details class="st-cond-more"><summary>Read the values as a table</summary>' +
        '<div class="st-cond-table-wrap"><table class="st-cond-table"><thead><tr>' +
        '<th scope="col">Time (PT)</th><th scope="col">Wind</th><th scope="col">Tide (ft MLLW)</th><th scope="col">Current (kt)</th><th scope="col">Daylight</th>' +
        "</tr></thead><tbody>" + rows + "</tbody></table></div></details>";
    }
    if (wt === "lake") {
      var lHrs = snap.wind && snap.wind.hours ? snap.wind.hours : [];
      var prof = snap.lake && Array.isArray(snap.lake.profile) ? snap.lake.profile : [];
      var lRows = "";
      if (lHrs.length) {
        lHrs.forEach(function (h, idx) {
          var wStr = h.kt != null ? ((h.dir != null ? dirName(h.dir) + " " : "") + h.kt + " kt") : "—";
          var tStr = h.tempF != null ? h.tempF + "°F" : "—";
          var dStr = idx === 0 && snap.daylight && snap.daylight.available ? (snap.daylight.sunriseText + "–" + snap.daylight.sunsetText) : "—";
          var wTemp = idx === 0 && snap.lake ? snap.lake.pillText : "—";
          lRows += "<tr><td>" + esc(pt(h.t)) + "</td><td>" + esc(wStr) + "</td><td>" + esc(tStr) + "</td><td>" + esc(wTemp) + "</td><td>" + esc(dStr) + "</td></tr>";
        });
      } else {
        lRows = "<tr><td>" + esc(snap.clockText) + "</td><td>" + esc(snap.wind.pillText) + "</td><td>—</td><td>" + esc(snap.lake ? snap.lake.pillText : "No live sensor") + "</td><td>" + esc(snap.daylight && snap.daylight.available ? snap.daylight.sunriseText + "–" + snap.daylight.sunsetText : "—") + "</td></tr>";
      }
      var profTable = "";
      if (prof.length) {
        profTable = '<table class="st-cond-table st-cond-profile-table"><thead><tr><th scope="col">Depth (ft)</th><th scope="col">Water Temp (°F)</th></tr></thead><tbody>' +
          prof.map(function (ptRow) { return "<tr><td>" + esc(ptRow[0]) + " ft</td><td>" + esc(ptRow[1]) + "°F</td></tr>"; }).join("") + "</tbody></table>";
      }
      return '<details class="st-cond-more"><summary>Read the values as a table</summary>' +
        '<div class="st-cond-table-wrap"><table class="st-cond-table"><thead><tr>' +
        '<th scope="col">Time (PT)</th><th scope="col">Wind</th><th scope="col">Air Temp</th><th scope="col">Water Temp / Profile</th><th scope="col">Daylight</th>' +
        "</tr></thead><tbody>" + lRows + "</tbody></table>" + profTable + "</div></details>";
    }
    // River table
    var rHrs = snap.wind && snap.wind.hours ? snap.wind.hours : [];
    var rRows = "";
    var flowStageStr = snap.river ? snap.river.pillText : "No gauge data";
    if (rHrs.length) {
      rHrs.forEach(function (h, idx) {
        var wStr = h.kt != null ? ((h.dir != null ? dirName(h.dir) + " " : "") + h.kt + " kt") : "—";
        var dStr = idx === 0 && snap.daylight && snap.daylight.available ? (snap.daylight.sunriseText + "–" + snap.daylight.sunsetText) : "—";
        rRows += "<tr><td>" + esc(pt(h.t)) + "</td><td>" + esc(wStr) + "</td><td>" + esc(idx === 0 ? flowStageStr : "—") + "</td><td>" + esc(dStr) + "</td></tr>";
      });
    } else {
      rRows = "<tr><td>" + esc(snap.clockText) + "</td><td>" + esc(snap.wind.pillText) + "</td><td>" + esc(flowStageStr) + "</td><td>" + esc(snap.daylight && snap.daylight.available ? snap.daylight.sunriseText + "–" + snap.daylight.sunsetText : "—") + "</td></tr>";
    }
    return '<details class="st-cond-more"><summary>Read the values as a table</summary>' +
      '<div class="st-cond-table-wrap"><table class="st-cond-table"><thead><tr>' +
      '<th scope="col">Time (PT)</th><th scope="col">Wind</th><th scope="col">Flow / Stage</th><th scope="col">Daylight</th>' +
      "</tr></thead><tbody>" + rRows + "</tbody></table></div></details>";
  }

  function condBuildSnapshot() {
    var anchor = condState.anchor;
    var at = VIEW();
    var liveClock = isLive();
    var clockText = pt(at, { weekday: true }) + " PT" + (liveClock ? " · Live" : " · Selected time");
    var wt = anchor.waterType;
    var wind = condResolveWind(anchor, at);
    var daylight = condResolveDaylight(anchor, at);
    var tide = wt === "salt" ? condResolveTide(anchor, at) : null;
    var cur = wt === "salt" ? condResolveCurrent(anchor, at) : null;
    var lake = wt === "lake" ? condResolveLake(anchor) : null;
    var river = wt === "river" ? condResolveRiver(anchor) : null;

    var chunks, statuses, sources = [];
    if (wt === "salt") {
      chunks = [
        { label: "Wind", value: wind.pillText, status: wind.status },
        { label: "Tide", value: tide.pillText, status: tide.status },
        { label: "Current", value: cur.pillText, status: cur.status }
      ];
      statuses = [wind.status, tide.status, cur.status];
      sources = ["NOAA CO-OPS", "NWS", "NOAA solar"];
      if (wind.obs) sources.unshift("NOAA NDBC");
    } else if (wt === "lake") {
      chunks = [
        { label: "Wind", value: wind.pillText, status: wind.status },
        { label: "Water", value: lake.pillText, status: lake.status },
        { label: "Daylight", value: daylight.pillText, status: daylight.status }
      ];
      statuses = [wind.status, lake.status];
      sources = ["NWS", "King County buoy", "NOAA solar"];
    } else {
      chunks = [
        { label: "Wind", value: wind.pillText, status: wind.status },
        { label: "Flow", value: river.pillText, status: river.status },
        { label: "Daylight", value: daylight.pillText, status: daylight.status }
      ];
      statuses = [wind.status, river.status];
      sources = ["NWS", "USGS Water Data", "NOAA solar"];
    }

    var overallStatus = condOverallStatus(statuses);
    var checkedTimes = [
      wind.checkedAt,
      tide && tide.checkedAt,
      cur && cur.checkedAt,
      lake && lake.observedMs,
      river && river.observedMs
    ].filter(function (t) { return Number.isFinite(t) && t > 0; });
    var latestChecked = checkedTimes.length ? Math.max.apply(null, checkedTimes) : 0;

    return {
      gen: condState.anchorGen,
      open: condState.open,
      anchor: Object.assign({}, anchor),
      waterType: wt,
      at: at,
      live: liveClock,
      clockText: clockText,
      status: overallStatus,
      chunks: chunks,
      wind: wind,
      daylight: daylight,
      tide: tide,
      current: cur,
      lake: lake,
      river: river,
      sources: sources,
      checkedAt: latestChecked
    };
  }

  function condRenderPanelBody(snap) {
    var html = "";
    if (snap.waterType === "lake") {
      html += '<div class="st-cond-fresh-note" data-cond-hydro="freshwater-lake"><p>Freshwater lake — coastal tides and marine currents do not apply.</p></div>';
      html += condDaylightRailHTML(snap.daylight);
      var l = snap.lake;
      html += '<section class="st-cond-block st-cond-section st-cond-lake" data-cond-section="lake">' +
        '<div class="st-cond-block-head"><span>Water temperature &amp; depth</span>' + condBadgeHTML(l.status) + "</div>";
      if (l.available) {
        html += '<div class="st-cond-row"><span>Surface / profile</span><strong>' + esc(l.pillText) + (l.bottomF != null ? " · bottom " + esc(l.bottomF) + "°F" : "") + "</strong></div>";
        if (l.bandFt) html += '<div class="st-cond-row"><span>Cooling zone at buoy</span><strong>' + esc(l.bandFt[0]) + "–" + esc(l.bandFt[1]) + " ft</strong></div>";
        html += '<p class="st-cond-sub">' + esc(l.buoyName) + (l.observedMs ? " · cast " + esc(pt(l.observedMs, { weekday: true })) + " PT" : "") + "</p>";
      } else {
        html += '<p class="st-cond-sub">No live sensor for this lake.</p>';
      }
      html += "</section>";
    } else if (snap.waterType === "river") {
      html += '<div class="st-cond-fresh-note" data-cond-hydro="freshwater-river"><p>Freshwater river — coastal tides and marine currents do not apply.</p></div>';
      html += condDaylightRailHTML(snap.daylight);
      var r = snap.river;
      html += '<section class="st-cond-block st-cond-section st-cond-river" data-cond-section="river">' +
        '<div class="st-cond-block-head"><span>River flow &amp; stage</span>' + condBadgeHTML(r.status) + "</div>";
      if (r.available) {
        html += '<div class="st-cond-row"><span>Flow / stage</span><strong>' + esc(r.pillText) + (r.waterTempF != null ? " · " + esc(r.waterTempF) + "°F water" : "") + "</strong></div>";
        if (r.trend) html += '<div class="st-cond-row"><span>24h trend</span><strong>' + esc(r.trend) + "</strong></div>";
        if (r.tidal) html += '<p class="st-cond-sub">Tidal reach · flow can reverse</p>';
        html += '<p class="st-cond-sub">' + esc(r.gaugeName || "USGS gauge") + (r.observedMs ? " · observed " + esc(pt(r.observedMs, { weekday: true })) + " PT" : "") + (!snap.live ? " · Current observation only — not extrapolated." : "") + "</p>";
      } else {
        html += '<p class="st-cond-sub">No gauge data available for this river.</p>';
      }
      html += "</section>";
    } else {
      // Saltwater: Daylight rail + STRICTLY SEPARATE Tides & Currents sections
      html += condDaylightRailHTML(snap.daylight);
      var t = snap.tide;
      html += '<section class="st-cond-block st-cond-section st-cond-tides" data-cond-section="tides">' +
        '<div class="st-cond-block-head"><span>Tides</span>' + condBadgeHTML(t.status) + "</div>";
      if (t.available) {
        html += '<div class="st-cond-row"><span>Height (MLLW)</span><strong>' + esc(t.pillText) + "</strong></div>";
        html += '<p class="st-cond-sub">' + esc(t.stationName) + (t.stationId ? " (" + esc(t.stationId) + ")" : "") + (t.distText ? " · " + esc(t.distText) : "") + " · Datum MLLW</p>";
        if (t.upcoming.length) {
          html += t.upcoming.map(function (ev) {
            return '<div class="st-cond-row"><span>' + (ev.type === "high" ? "High" : "Low") + " · " + esc(pt(ev.t, { weekday: dayKey(ev.t) !== dayKey(snap.at) })) + "</span><strong>" + esc(ev.height.toFixed(1)) + " ft MLLW</strong></div>";
          }).join("");
        }
      } else {
        html += '<p class="st-cond-sub">NOAA tide predictions unavailable for this location.</p>';
      }
      html += "</section>";

      var c = snap.current;
      html += '<section class="st-cond-block st-cond-section st-cond-currents" data-cond-section="currents">' +
        '<div class="st-cond-block-head"><span>Currents</span>' + condBadgeHTML(c.status) + "</div>";
      if (c.available) {
        html += '<div class="st-cond-row"><span>Velocity</span><strong>' + esc(c.pillText) + "</strong></div>";
        html += '<p class="st-cond-sub">' + esc(c.stationName) + (c.stationId ? " (" + esc(c.stationId) + ")" : "") + (c.distText ? " · " + esc(c.distText) : "") + "</p>";
        if (c.nextSlack) {
          html += '<div class="st-cond-row"><span>Next NOAA slack</span><strong>' + esc(pt(c.nextSlack.t, { weekday: dayKey(c.nextSlack.t) !== dayKey(snap.at) })) + (c.nextSlack.label ? " (" + esc(c.nextSlack.label) + ")" : "") + "</strong></div>";
        }
        if (c.slackWindow) {
          html += '<p class="st-cond-sub">Angling convention (±30 min around NOAA predicted slack): <b>' + esc(pt(c.slackWindow[0])) + "–" + esc(pt(c.slackWindow[1])) + " PT</b> (current can still move).</p>";
        }
        if (c.upcoming.length) {
          html += c.upcoming.map(function (ev) {
            var lbl = ev.type === "slack" ? "Slack" : (ev.type.charAt(0).toUpperCase() + ev.type.slice(1));
            var spd = ev.speed_kt != null ? ev.speed_kt.toFixed(1) + " kt" : (ev.label || "—");
            return '<div class="st-cond-row"><span>' + esc(lbl) + " · " + esc(pt(ev.t, { weekday: dayKey(ev.t) !== dayKey(snap.at) })) + "</span><strong>" + esc(spd) + "</strong></div>";
          }).join("");
        }
      } else {
        html += '<p class="st-cond-sub">' + esc(c.message || "No representative current station") + "</p>";
      }
      html += "</section>";
    }

    // Wind & NWS Alerts
    var w = snap.wind;
    html += '<section class="st-cond-block st-cond-section st-cond-wind" data-cond-section="wind">' +
      '<div class="st-cond-block-head"><span>Wind &amp; NWS alerts</span>' + condBadgeHTML(w.status) + "</div>";
    if (w.canada) {
      html += '<p class="st-cond-sub">Canadian waters — NWS forecasts cover U.S. waters only; check ' + EC + ".</p>";
    } else {
      if (w.obs) {
        html += '<div class="st-cond-row"><span>Wind obs</span><strong>' + esc(w.obs.text) + " " + condBadgeHTML(w.obs.status) + "</strong></div>" +
          '<p class="st-cond-sub">' + esc(w.obs.name) + " (" + esc(w.obs.id) + (w.obs.distText ? ", " + esc(w.obs.distText) : "") + ") · " + esc(pt(w.obs.obsMs)) + " (" + esc(w.obs.ageText) + ")" + (!snap.live ? " · Current observation only — not extrapolated." : "") + "</p>";
      }
      if (w.forecast) {
        html += '<div class="st-cond-row"><span>NWS forecast</span><strong>' + esc(w.forecast.text || "—") +
          (w.forecast.pop != null ? " · " + esc(w.forecast.pop) + "% rain" : "") +
          (w.forecast.tempF != null ? " · " + esc(w.forecast.tempF) + "°F" : "") +
          " " + condBadgeHTML(w.forecast.status) + "</strong></div>";
      } else if (!w.obs) {
        html += '<p class="st-cond-sub">Wind forecast unavailable.</p>';
      }
      if (w.alertsView) {
        html += '<div class="st-cond-alerts' + (w.alertsView.list && w.alertsView.list.length ? " st-cond-alert" : "") + '">' + alertsHTML(w.alertsView) + "</div>";
      } else {
        html += '<p class="st-cond-sub">NWS alerts unavailable — verify at <a href="https://www.weather.gov/" target="_blank" rel="noopener noreferrer">weather.gov ↗</a>.</p>';
      }
    }
    html += "</section>";

    html += condTableHTML(snap);

    var checkedStr = snap.checkedAt ? "Checked " + pt(snap.checkedAt, { weekday: true }) + " PT" : "Not yet checked";
    html += '<footer class="st-cond-sources st-cond-foot">' +
      '<div><p class="st-cond-src">Sources: ' + esc(snap.sources.join(" · ")) + " · " + esc(checkedStr) + "</p>" +
      '<p class="st-cond-note">Planning only — not for navigation.</p></div>' +
      "</footer>";
    return html;
  }

  function condARender() {
    if (!isReconA()) return null;
    var snap = condBuildSnapshot();
    condState.lastSnapshot = snap;
    if (!condState.mounted) return snap;

    var anchorName = snap.anchor.name || "Map center";
    var anchorLabel = "Conditions · " + anchorName;
    var isCenter = snap.anchor.kind === "center";
    if (condState.anchorEl) {
      condState.anchorEl.innerHTML = "Conditions · <b>" + esc(anchorName) + "</b>";
    }
    if (condState.centerBtnEl) {
      condState.centerBtnEl.disabled = isCenter;
      if (condState.centerBtnEl.setAttribute) {
        condState.centerBtnEl.setAttribute("aria-disabled", String(isCenter));
      }
    }
    if (condState.chunkEls && condState.chunkEls.length === 3) {
      snap.chunks.forEach(function (ch, idx) {
        var el = condState.chunkEls[idx];
        if (!el) return;
        if (el.setAttribute) el.setAttribute("data-cond-status", ch.status);
        el.innerHTML = "<small>" + esc(ch.label) + "</small><b>" + esc(ch.value) + "</b>";
      });
    }
    if (condState.pillEl && condState.pillEl.setAttribute) {
      condState.pillEl.setAttribute("aria-expanded", String(!!condState.open));
      condState.pillEl.setAttribute("aria-label", anchorLabel + ": " + snap.chunks.map(function (c) { return c.label + " " + c.value; }).join(", ") + ". " + condBadgeLabel(snap.status) + ".");
    }
    if (condState.headingEl) condState.headingEl.textContent = anchorLabel;
    if (condState.backBtnEl) condState.backBtnEl.hidden = isCenter;
    if (condState.metaEl) {
      condState.metaEl.innerHTML = '<span class="st-cond-clock-time" data-cond-clock="1">' + esc(snap.clockText) + "</span>" + condBadgeHTML(snap.status);
    }
    if (condState.bodyEl) {
      condState.bodyEl.innerHTML = condRenderPanelBody(snap);
    }
    if (condState.panelEl) {
      condState.panelEl.hidden = !condState.open;
      if (condState.panelEl.setAttribute) condState.panelEl.setAttribute("data-cond-water", snap.waterType);
    }
    return snap;
  }

  function condTriggerUseMapCenter() {
    if (!isReconA()) return null;
    if (window.SalishReconA && typeof window.SalishReconA.useMapCenter === "function") {
      return window.SalishReconA.useMapCenter();
    }
    return condA.useMapCenter();
  }

  function condTriggerOpen() {
    if (!isReconA()) return false;
    if (window.SalishReconA && typeof window.SalishReconA.openConditions === "function") {
      return window.SalishReconA.openConditions(condA.getAnchor());
    }
    return condA.open();
  }

  function condTriggerClose(restoreSpot) {
    if (!isReconA()) return false;
    if (window.SalishReconA && typeof window.SalishReconA.closeConditions === "function") {
      return window.SalishReconA.closeConditions(!!restoreSpot);
    }
    return condA.close(!!restoreSpot);
  }

  function condBindListeners() {
    if (condState.listenersBound) return;
    condState.listenersBound = true;
    condState.keyHandler = function (e) {
      if (!isReconA() || !condState.open) return;
      if (e && e.key === "Escape") {
        if (typeof e.preventDefault === "function") e.preventDefault();
        if (typeof e.stopImmediatePropagation === "function") e.stopImmediatePropagation();
        else if (typeof e.stopPropagation === "function") e.stopPropagation();
        condTriggerClose(condState.anchor && condState.anchor.kind !== "center");
      }
    };
    condState.timeHandler = function () {
      if (isReconA() && condState.mounted) condARender();
    };
    condState.condReadyHandler = function () {
      if (isReconA() && condState.mounted) condARender();
    };
    condState.offlineHandler = function () {
      if (isReconA() && condState.mounted) condARender();
    };
    condState.onlineHandler = function () {
      if (isReconA() && condState.mounted) condAOnOnline();
    };
    if (typeof document !== "undefined" && document.addEventListener) {
      document.addEventListener("keydown", condState.keyHandler);
    }
    if (typeof window !== "undefined" && window.addEventListener) {
      window.addEventListener("salish:time", condState.timeHandler);
      window.addEventListener("salish:conditions", condState.condReadyHandler);
      window.addEventListener("offline", condState.offlineHandler);
      window.addEventListener("online", condState.onlineHandler);
      window.addEventListener("salish:online", condState.onlineHandler);
    }
  }

  function condUnbindListeners() {
    if (!condState.listenersBound) return;
    condState.listenersBound = false;
    if (typeof document !== "undefined" && document.removeEventListener && condState.keyHandler) {
      document.removeEventListener("keydown", condState.keyHandler);
    }
    if (typeof window !== "undefined" && window.removeEventListener) {
      if (condState.timeHandler) window.removeEventListener("salish:time", condState.timeHandler);
      if (condState.condReadyHandler) window.removeEventListener("salish:conditions", condState.condReadyHandler);
      if (condState.offlineHandler) window.removeEventListener("offline", condState.offlineHandler);
      if (condState.onlineHandler) window.removeEventListener("online", condState.onlineHandler);
      if (condState.onlineHandler) window.removeEventListener("salish:online", condState.onlineHandler);
    }
    condState.keyHandler = condState.timeHandler = condState.condReadyHandler = condState.offlineHandler = condState.onlineHandler = null;
  }

  function condMount() {
    if (!isReconA()) return null;
    if (condState.mounted) return { bar: condState.barEl, pill: condState.pillEl, anchor: condState.anchorEl, centerBtn: condState.centerBtnEl, panel: condState.panelEl };
    if (typeof document === "undefined" || !document.createElement) return null;

    var barEl = document.createElement("div");
    barEl.id = "stCondBar";
    barEl.className = "st-cond-bar";
    if (barEl.setAttribute) {
      barEl.setAttribute("role", "region");
      barEl.setAttribute("aria-label", "Conditions summary");
    }

    var pillEl = document.createElement("button");
    pillEl.id = "stCondPill";
    pillEl.className = "st-cond-pill";
    pillEl.type = "button";
    if (pillEl.setAttribute) {
      pillEl.setAttribute("aria-expanded", "false");
      pillEl.setAttribute("aria-controls", "stCondPanel");
    }

    var chunkEls = [];
    for (var ci = 0; ci < 3; ci++) {
      var chEl = document.createElement("span");
      chEl.className = "st-cond-chunk";
      if (chEl.setAttribute) chEl.setAttribute("data-cond-chunk", String(ci));
      pillEl.appendChild(chEl);
      chunkEls.push(chEl);
    }

    var chevEl = document.createElement("span");
    chevEl.className = "st-cond-chev";
    if (chevEl.setAttribute) chevEl.setAttribute("aria-hidden", "true");
    chevEl.textContent = "▾";
    pillEl.appendChild(chevEl);

    var anchorRowEl = document.createElement("div");
    anchorRowEl.className = "st-cond-anchor-row";

    var anchorEl = document.createElement("span");
    anchorEl.id = "stCondAnchor";
    anchorEl.className = "st-cond-anchor";
    anchorEl.innerHTML = "Conditions · <b>Map center</b>";

    var centerBtnEl = document.createElement("button");
    centerBtnEl.id = "stCondCenterBtn";
    centerBtnEl.className = "st-cond-center-btn";
    centerBtnEl.type = "button";
    centerBtnEl.textContent = "Use map center";
    centerBtnEl.disabled = true;
    if (centerBtnEl.setAttribute) centerBtnEl.setAttribute("aria-disabled", "true");

    anchorRowEl.appendChild(anchorEl);
    anchorRowEl.appendChild(centerBtnEl);

    barEl.appendChild(pillEl);
    barEl.appendChild(anchorRowEl);

    var panelEl = document.createElement("aside");
    panelEl.id = "stCondPanel";
    panelEl.className = "st-cond-panel";
    panelEl.hidden = true;
    if (panelEl.setAttribute) {
      panelEl.setAttribute("role", "region");
      panelEl.setAttribute("aria-labelledby", "stCondHeading");
    }

    var headEl = document.createElement("div");
    headEl.className = "st-cond-head";

    var eyebrowEl = document.createElement("span");
    eyebrowEl.className = "st-cond-eyebrow";
    eyebrowEl.textContent = "Conditions";

    var headActsEl = document.createElement("div");
    headActsEl.className = "st-cond-head-acts";

    var backBtnEl = document.createElement("button");
    backBtnEl.id = "stCondBack";
    backBtnEl.className = "st-cond-back";
    backBtnEl.type = "button";
    backBtnEl.textContent = "← Back to spot";
    backBtnEl.hidden = true;

    var closeBtnEl = document.createElement("button");
    closeBtnEl.id = "stCondClose";
    closeBtnEl.className = "st-cond-close";
    closeBtnEl.type = "button";
    closeBtnEl.textContent = "×";
    if (closeBtnEl.setAttribute) closeBtnEl.setAttribute("aria-label", "Close conditions");

    headActsEl.appendChild(backBtnEl);
    headActsEl.appendChild(closeBtnEl);
    headEl.appendChild(eyebrowEl);
    headEl.appendChild(headActsEl);

    var bodyWrapEl = document.createElement("div");
    bodyWrapEl.className = "st-cond-body";

    var headingEl = document.createElement("h2");
    headingEl.id = "stCondHeading";
    headingEl.className = "st-cond-title";
    if (headingEl.setAttribute) {
      headingEl.setAttribute("tabindex", "-1");
      headingEl.setAttribute("data-st-cond-heading", "1");
    }
    headingEl.textContent = "Conditions · Map center";

    var metaEl = document.createElement("div");
    metaEl.className = "st-cond-clock";

    var bodyEl = document.createElement("div");
    bodyEl.className = "st-cond-sections";

    bodyWrapEl.appendChild(headingEl);
    bodyWrapEl.appendChild(metaEl);
    bodyWrapEl.appendChild(bodyEl);

    panelEl.appendChild(headEl);
    panelEl.appendChild(bodyWrapEl);

    if (pillEl.addEventListener) {
      pillEl.addEventListener("click", function () {
        if (condState.open) condTriggerClose(false);
        else condTriggerOpen();
      });
    }
    if (centerBtnEl.addEventListener) {
      centerBtnEl.addEventListener("click", function () {
        if (centerBtnEl.disabled) return;
        condTriggerUseMapCenter();
      });
    }
    if (backBtnEl.addEventListener) {
      backBtnEl.addEventListener("click", function () {
        condTriggerClose(true);
      });
    }
    if (closeBtnEl.addEventListener) {
      closeBtnEl.addEventListener("click", function () {
        condTriggerClose(false);
        if (pillEl && typeof pillEl.focus === "function") pillEl.focus();
      });
    }

    var hostParent = document.body || document.documentElement;
    if (hostParent && typeof hostParent.appendChild === "function") {
      hostParent.appendChild(barEl);
      hostParent.appendChild(panelEl);
    }

    condState.mounted = true;
    condState.barEl = barEl;
    condState.pillEl = pillEl;
    condState.chunkEls = chunkEls;
    condState.chevEl = chevEl;
    condState.anchorRowEl = anchorRowEl;
    condState.anchorEl = anchorEl;
    condState.centerBtnEl = centerBtnEl;
    condState.panelEl = panelEl;
    condState.headEl = headEl;
    condState.eyebrowEl = eyebrowEl;
    condState.headingEl = headingEl;
    condState.backBtnEl = backBtnEl;
    condState.closeBtnEl = closeBtnEl;
    condState.metaEl = metaEl;
    condState.bodyEl = bodyEl;

    condBindListeners();
    condARender();
    return { bar: barEl, pill: pillEl, anchor: anchorEl, centerBtn: centerBtnEl, panel: panelEl };
  }

  function condUnmount() {
    if (condState.anchorCtl) {
      try { condState.anchorCtl.abort(); } catch (e) { /* ignore */ }
      condState.anchorCtl = null;
    }
    condState.anchorGen++;
    condState.open = false;
    condUnbindListeners();
    [condState.barEl, condState.panelEl].forEach(function (el) {
      if (!el) return;
      if (typeof el.remove === "function") el.remove();
      else if (el.parentNode && typeof el.parentNode.removeChild === "function") el.parentNode.removeChild(el);
    });
    condState.mounted = false;
    condState.barEl = condState.pillEl = condState.anchorRowEl = condState.anchorEl = condState.chevEl = condState.centerBtnEl = null;
    condState.chunkEls = [];
    condState.panelEl = condState.headEl = condState.eyebrowEl = condState.headingEl = condState.backBtnEl = condState.closeBtnEl = condState.metaEl = condState.bodyEl = null;
  }

  function condEnrichAnchor(myGen, myId, myWaterType, anchor, sig, ctx) {
    // 1. Weather/NWS enrichment: strictly reuse existing in-memory cache/strip/card first
    if (!condState.wxData && !anchor.unmapped && Number.isFinite(anchor.lat) && Number.isFinite(anchor.lon)) {
      var cachedWx = condFindCachedWx(anchor.lat, anchor.lon);
      if (cachedWx) {
        condState.wxData = cachedWx;
        condState.wxCheckedAt = cachedWx.alertsCheckedAt || (cachedWx.grid && parseTs(cachedWx.grid.updateTime)) || Date.now();
        condState.wxError = "";
        condState.wxCanada = false;
      } else if (condIsOnline() && typeof fetch === "function") {
        // Avoid duplicating an in-flight map-center daily fetch for the exact same coordinates
        var centerInFlight = anchor.kind === "center" && refreshing && wxOrigin && ll(wxOrigin.lat, wxOrigin.lon) === ll(anchor.lat, anchor.lon);
        var inWaBounds = anchor.lat >= 45.5 && anchor.lat <= 49.1 && anchor.lon >= -125.5 && anchor.lon <= -116.8;
        if (!centerInFlight && inWaBounds) {
          loadHourly(anchor.lat, anchor.lon, { isMarine: myWaterType === "salt" }, sig).then(function (d) {
            if (myGen !== condState.anchorGen || !condState.anchor || condState.anchor.id !== myId || condState.anchor.waterType !== myWaterType) return;
            condState.wxData = d;
            condState.wxCheckedAt = (d && d.alertsCheckedAt) || Date.now();
            condState.wxError = "";
            condState.wxCanada = false;
            condARender();
          }).catch(function (err) {
            if (myGen !== condState.anchorGen || !condState.anchor || condState.anchor.id !== myId || condState.anchor.waterType !== myWaterType) return;
            if (err && err.placeAbort) return;
            if (err && err.canada) condState.wxCanada = true;
            else condState.wxError = "unavailable";
            condARender();
          });
        }
      }
    }

    // 2. Freshwater Lake enrichment (lake_profiles.json via SalishConditions / fetchOnce cache)
    if (myWaterType === "lake") {
      if (ctx && ctx.lakePromise && typeof ctx.lakePromise.then === "function") {
        ctx.lakePromise.then(function (payload) {
          condA.acceptReply({ gen: myGen, id: myId, waterType: "lake" }, { lake: payload });
        }).catch(function () {});
      } else if (!condLookupLakeSync(anchor)) {
        var C = typeof window !== "undefined" ? window.SalishConditions : null;
        if (C && C.ready && typeof C.ready.then === "function") {
          C.ready.then(function () {
            if (myGen !== condState.anchorGen || !condState.anchor || condState.anchor.id !== myId || condState.anchor.waterType !== "lake") return;
            condARender();
          }).catch(function () {});
        }
        if (typeof window !== "undefined" && typeof window.fetchOnce === "function" && !condState.lakesFeed) {
          window.fetchOnce("./data/lake_profiles.json").then(function (feed) {
            if (feed && typeof feed === "object") condState.lakesFeed = feed;
            if (myGen !== condState.anchorGen || !condState.anchor || condState.anchor.id !== myId || condState.anchor.waterType !== "lake") return;
            condState.lakeFromCache = !!(feed && feed.__fromCache);
            condState.lakeCheckedAt = Date.now();
            condARender();
          }).catch(function () {});
        }
      }
    }

    // 3. Freshwater River enrichment (rivers.json via SalishConditions / fetchOnce cache)
    if (myWaterType === "river") {
      if (ctx && ctx.riverPromise && typeof ctx.riverPromise.then === "function") {
        ctx.riverPromise.then(function (payload) {
          condA.acceptReply({ gen: myGen, id: myId, waterType: "river" }, { river: payload });
        }).catch(function () {});
      } else if (!condLookupRiverSync(anchor)) {
        var Cr = typeof window !== "undefined" ? window.SalishConditions : null;
        if (Cr && Cr.ready && typeof Cr.ready.then === "function") {
          Cr.ready.then(function () {
            if (myGen !== condState.anchorGen || !condState.anchor || condState.anchor.id !== myId || condState.anchor.waterType !== "river") return;
            condARender();
          }).catch(function () {});
        }
        if (typeof window !== "undefined" && typeof window.fetchOnce === "function" && !condState.riversFeed) {
          window.fetchOnce("./data/rivers.json").then(function (feed) {
            if (feed && typeof feed === "object") condState.riversFeed = feed;
            if (myGen !== condState.anchorGen || !condState.anchor || condState.anchor.id !== myId || condState.anchor.waterType !== "river") return;
            condState.riverFromCache = !!(feed && feed.__fromCache);
            condState.riverCheckedAt = Date.now();
            condARender();
          }).catch(function () {});
        }
      }
    }
  }

  function condAOnOnline() {
    if (!isReconA() || !condState.mounted) return;
    var a = condState.anchor;
    if (!a) return;
    var myGen = condState.anchorGen;
    condEnrichAnchor(myGen, a.id, a.waterType, a, condState.anchorCtl && condState.anchorCtl.signal, null);
    condARender();
  }

  function condAMountFromStart(map) {
    if (!isReconA()) return;
    condMount();
    var c = map && typeof map.getCenter === "function" ? map.getCenter() : null;
    if (c && Number.isFinite(+c.lat) && Number.isFinite(+c.lng) && condState.anchor.kind === "center") {
      condState.anchor.lat = +c.lat;
      condState.anchor.lon = +c.lng;
      condARender();
    }
  }

  var condA = {
    isOn: isReconA,
    mount: condMount,
    unmount: condUnmount,
    destroy: condUnmount,
    getGen: function () { return condState.anchorGen; },
    getAnchor: function () { return Object.assign({}, condState.anchor); },
    isOpen: function () { return !!condState.open; },
    getSnapshot: function () { return condState.lastSnapshot || condBuildSnapshot(); },
    render: condARender,
    refresh: condARender,

    setAnchor: function (ctx) {
      if (!isReconA()) return null;
      if (!condState.mounted) condMount();

      // Private waypoints NEVER leak private name or coordinates into Conditions!
      if (condIsPrivateCtx(ctx) || (!ctx && condHasPrivateCard())) {
        if (ctx && Number.isFinite(+ctx.lat) && Number.isFinite(+ctx.lon)) {
          privatePoint = ll(+ctx.lat, +ctx.lon);
        }
        var safePt = condSafeCenterPoint();
        return condA.setAnchor({
          kind: "center",
          id: "map-center",
          name: "Map center",
          waterType: "salt",
          lat: safePt.lat,
          lon: safePt.lon
        });
      }

      if (condState.anchorCtl) {
        try { condState.anchorCtl.abort(); } catch (e) { /* ignore */ }
      }
      condState.anchorCtl = typeof AbortController === "function" ? new AbortController() : null;
      var myGen = ++condState.anchorGen;
      var c = ctx && typeof ctx === "object" ? ctx : {};
      var kind = String(c.kind || "spot").toLowerCase();
      var isCenter = kind === "center" || c.id === "map-center";
      var wt = condNormalizeWaterType(c);
      var lat = c.lat != null && Number.isFinite(+c.lat) ? +c.lat : null;
      var lon = c.lon != null && Number.isFinite(+c.lon) ? +c.lon : null;
      // If coordinates match a previously marked private waypoint, never attach them
      if (lat != null && lon != null && privatePoint && ll(lat, lon) === privatePoint) {
        lat = null;
        lon = null;
      }
      var rawId = isCenter ? "map-center" : String(c.id || c.name || "spot");
      var normId = (!isCenter && (wt === "lake" || wt === "river")) ? condStripWaterPrefix(rawId) : rawId;
      var anchor = {
        kind: isCenter ? "center" : kind,
        id: normId,
        name: isCenter ? "Map center" : String(c.name || c.title || "Selected spot"),
        waterType: wt,
        lat: lat,
        lon: lon,
        marine_area: c.marine_area || c.marineArea || null,
        unmapped: !!(c.unmapped || lat == null || lon == null)
      };

      // Reset anchor-scoped data so stale data from previous spot/waterType NEVER bleeds
      condState.anchor = anchor;
      condState.wxData = c.weather || null;
      condState.wxCheckedAt = (c.weather && c.weather.alertsCheckedAt) || 0;
      condState.wxError = "";
      condState.wxCanada = false;
      condState.lakeData = wt === "lake" ? (c.lakeProfile || c.lake || null) : null;
      condState.lakeFromCache = !!(condState.lakeData && condState.lakeData.__fromCache);
      condState.lakeCheckedAt = condState.lakeData ? Date.now() : 0;
      condState.riverData = wt === "river" ? (c.river || c.gauge || null) : null;
      condState.riverFromCache = !!(condState.riverData && condState.riverData.__fromCache);
      condState.riverCheckedAt = condState.riverData ? Date.now() : 0;
      condState.customTide = wt === "salt" ? (c.tideStation || c.tide || null) : null;
      condState.customCurrent = wt === "salt" ? (c.currentStation || c.current || null) : null;
      condState.customWindObs = c.windObs || null;

      condEnrichAnchor(myGen, anchor.id, anchor.waterType, anchor, condState.anchorCtl && condState.anchorCtl.signal, c);
      condARender();
      return { gen: myGen, anchor: Object.assign({}, anchor) };
    },

    acceptReply: function (meta, payload) {
      if (!isReconA()) return false;
      if (!meta || typeof meta !== "object" || !payload || typeof payload !== "object") return false;
      // Strict monotonic generation, anchor ID, and waterType guards
      if (meta.gen !== condState.anchorGen) return false;
      if (!condState.anchor) return false;
      var curWt = condState.anchor.waterType;
      if (meta.id != null) {
        var normMetaId = (curWt === "lake" || curWt === "river") ? condStripWaterPrefix(meta.id) : String(meta.id);
        var normCurId = (curWt === "lake" || curWt === "river") ? condStripWaterPrefix(condState.anchor.id) : String(condState.anchor.id);
        if (normMetaId !== normCurId) return false;
      }
      if (meta.waterType != null && meta.waterType !== curWt) return false;
      // Reject hydrologically incompatible payloads (e.g., lake reply onto salt, tide reply onto lake/river)
      if (payload.lake && curWt !== "lake") return false;
      if (payload.river && curWt !== "river") return false;
      if ((payload.tide || payload.current) && curWt !== "salt") return false;

      if (payload.weather) {
        condState.wxData = payload.weather;
        condState.wxCheckedAt = payload.weather.alertsCheckedAt || Date.now();
        condState.wxError = "";
        condState.wxCanada = false;
      }
      if (payload.lake && curWt === "lake") {
        condState.lakeData = payload.lake;
        condState.lakeFromCache = !!(payload.lake.__fromCache || payload.fromCache);
        condState.lakeCheckedAt = Date.now();
      }
      if (payload.river && curWt === "river") {
        condState.riverData = payload.river;
        condState.riverFromCache = !!(payload.river.__fromCache || payload.fromCache);
        condState.riverCheckedAt = Date.now();
      }
      if (payload.tide && curWt === "salt") condState.customTide = payload.tide;
      if (payload.current && curWt === "salt") condState.customCurrent = payload.current;
      if (payload.windObs) condState.customWindObs = payload.windObs;
      condARender();
      return true;
    },

    open: function (anchorCtx) {
      if (!isReconA()) return false;
      if (!condState.mounted) condMount();
      if (anchorCtx && typeof anchorCtx === "object") {
        if (condIsPrivateCtx(anchorCtx)) {
          condA.setAnchor(anchorCtx);
        } else {
          var nextWt = condNormalizeWaterType(anchorCtx);
          var rawNextId = anchorCtx.kind === "center" ? "map-center" : String(anchorCtx.id || anchorCtx.name || "spot");
          var nextId = (anchorCtx.kind !== "center" && (nextWt === "lake" || nextWt === "river")) ? condStripWaterPrefix(rawNextId) : rawNextId;
          var hasPayload = !!(anchorCtx.weather || anchorCtx.lakeProfile || anchorCtx.lake || anchorCtx.river || anchorCtx.tide || anchorCtx.current || anchorCtx.windObs);
          if (hasPayload || nextId !== condState.anchor.id || nextWt !== condState.anchor.waterType) {
            condA.setAnchor(anchorCtx);
          }
        }
      }
      condState.open = true;
      condARender();
      if (condState.headingEl && typeof condState.headingEl.focus === "function") {
        try { condState.headingEl.focus(); } catch (e) { /* ignore */ }
      }
      return true;
    },

    close: function () {
      if (!isReconA() && !condState.open) return false;
      condState.open = false;
      if (condState.panelEl) condState.panelEl.hidden = true;
      if (condState.pillEl && condState.pillEl.setAttribute) {
        condState.pillEl.setAttribute("aria-expanded", "false");
      }
      return true;
    },

    useMapCenter: function (centerOverride) {
      if (!isReconA()) return null;
      var ptCenter = centerOverride && Number.isFinite(+centerOverride.lat) && Number.isFinite(+centerOverride.lon)
        ? { lat: +centerOverride.lat, lon: +centerOverride.lon }
        : condSafeCenterPoint();
      return condA.setAnchor({
        kind: "center",
        id: "map-center",
        name: "Map center",
        waterType: condNormalizeWaterType({ kind: "center" }),
        lat: ptCenter.lat,
        lon: ptCenter.lon
      });
    }
  };

  var condAOverride;
  if (typeof window !== "undefined") {
    try {
      Object.defineProperty(window, "SalishConditionsA", {
        configurable: true,
        enumerable: true,
        get: function () {
          if (condAOverride !== undefined) return condAOverride;
          return isReconA() ? condA : undefined;
        },
        set: function (v) { condAOverride = v; }
      });
    } catch (e) {
      if (isReconA()) window.SalishConditionsA = condA;
    }
  }
  if (typeof module !== "undefined" && module.exports) {
    module.exports = {
      SalishWeather: window.SalishWeather,
      SalishConditionsA: condA,
      isReconA: isReconA
    };
  }
})();
