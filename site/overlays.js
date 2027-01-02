// SalishTides opt-in rules overlays (DESIGN.md "Opt-in power layers": every
// overlay starts OFF and vanishes when turned off). Two Layers toggles:
//  - "Shellfish closures (WA DOH)": ./data/shellfish_zones.geojson + shellfish.json
//    (scripts/fetch_shellfish.py). Closed zones get diagonal hatching and a red
//    boundary. Other zones get a neutral edge. Tapping a zone opens its DOH
//    status, the species affected, the DOH update time and the DOH link, always
//    with "Check the DOH map before harvesting". If the data are more than 24 h
//    old, of unknown age, not ok, or the app is offline, nothing is called open or
//    closed: every zone reads "Status unknown · Check WA DOH today" and the map draws
//    no fills. A dated prior warning for that zone stays separate from current status.
//    shellState() decides this on load, on tap, on resume and on/offline.
//  - "Marine area lines": ./data/marine_areas.geojson (scripts/fetch_marine_areas.py)
//    as thin quiet lines. Tapping inside an area opens its name and WDFW rules link.
// Files load only when a toggle is first switched on.
// API: window.SalishOverlays.{setShellfish(on), setMarine(on)}
(function () {
  "use strict";
  var HOUR = 3600000, STALE_H = 24, SHELL_TIMEOUT_MS = 10000;
  var DOH_MAP = "https://fortress.wa.gov/doh/biotoxin/biotoxin.html";
  var SH_LAYERS = ["sh-fill", "sh-neutral-case", "sh-neutral", "sh-unknown-halo", "sh-unknown-casing", "sh-unknown-edge", "sh-casing", "sh-edge", "sh-unknown-label", "sh-label", "sh-hit"], MA_LAYERS = ["ma-hit", "ma-line-casing", "ma-line"];
  var CONTOUR_LAYERS = ["depth-bands", "depth-target", "depth-target-edge", "contours-minor-case", "contours-minor", "contours-case", "contours", "contours-label"];
  var shell = null, shellMeta = null, marine = null, marineLines = null, shLoad = null, shLoadAbort = null, shReload = null, shReloadAbort = null, maLoad = null, want = { sh: false, ma: true };
  var shellGen = 0, maGen = 0, shReqGen = 0, maReqGen = 0, shPairSeq = 0, shActivePairToken = 0, shReconnectPending = false, shReconnectPair = null, shReconnectFailed = false, shRevalidating = false, shNeedLiveRetry = false, shHadLiveFetch = false, maNeedLiveRetry = false;
  var shLastValidGenMs = -Infinity, shClosedAtGen = { genMs: -Infinity, keys: Object.create(null) };
  var shWarnings = Object.create(null); // In-memory history only. Never a source of current status.
  var openZoneKey = "", openZoneFallback = null, spotChooseGen = 0, spotStatusTimer = null;

  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }
  function safeURL(u) { return /^https:\/\//i.test(u || "") ? u : ""; }
  function readHeader(headers, names) {
    if (!headers) return null;
    if (typeof headers.get === "function") {
      for (var i = 0; i < names.length; i++) {
        var v = headers.get(names[i]);
        if (v != null && v !== false) return v;
      }
    }
    if (typeof headers.forEach === "function") {
      var target = names[0];
      var found = null;
      headers.forEach(function (val, key) {
        if (found == null && String(key).toLowerCase() === target && val != null && val !== false) found = val;
      });
      if (found != null) return found;
    }
    return null;
  }
  function hasHeader(headers, names) {
    if (!headers) return false;
    if (typeof headers.has === "function") {
      for (var i = 0; i < names.length; i++) {
        if (headers.has(names[i])) return true;
      }
    }
    return readHeader(headers, names) != null;
  }
  function hasCacheHeader(headers) {
    if (window.SalishFetch && typeof window.SalishFetch.hasShellfishCacheHeader === "function") {
      return window.SalishFetch.hasShellfishCacheHeader(headers);
    }
    if (!headers) return false;
    if (hasHeader(headers, ["x-st-from-cache", "X-ST-From-Cache", "X-St-From-Cache"]) ||
        hasHeader(headers, ["x-salish-cached", "X-Salish-Cached"])) return true;
    var ageNames = ["age", "Age"];
    if (hasHeader(headers, ageNames)) {
      var ageVal = readHeader(headers, ageNames);
      if (ageVal == null || String(ageVal).trim() === "") return true;
      var ageParts = String(ageVal).split(",");
      for (var ai = 0; ai < ageParts.length; ai++) {
        var agePart = ageParts[ai].trim();
        if (!agePart || !/^\d+$/.test(agePart) || Number(agePart) > 0) return true;
      }
    }
    var cfNames = ["cf-cache-status", "CF-Cache-Status", "Cf-Cache-Status"];
    if (hasHeader(headers, cfNames)) {
      var cfVal = readHeader(headers, cfNames);
      if (cfVal == null || String(cfVal).trim() === "") return true;
      var cfParts = String(cfVal).split(",");
      for (var ci = 0; ci < cfParts.length; ci++) {
        var cfTok = cfParts[ci].trim().toUpperCase();
        if (cfTok !== "DYNAMIC" && cfTok !== "MISS" && cfTok !== "BYPASS" && cfTok !== "EXPIRED") return true;
      }
    }
    return false;
  }
  function getJSON(u, opts) {
    if (window.fetchOnce) return opts ? window.fetchOnce(u, opts) : window.fetchOnce(u);
    var init = opts ? Object.assign({ cache: "no-store" }, opts) : { cache: "no-store" };
    return fetch(u, init).then(function (r) {
      if (!r.ok) throw new Error("HTTP " + r.status);
      return r.json().then(function (d) {
        if (d && typeof d === "object") d.__fromCache = d.__fromCache === true || hasCacheHeader(r.headers);
        return d;
      });
    });
  }
  function getFreshJSON(u) {
    if (typeof fetch === "function") {
      return fetch(u, { cache: "no-store" }).then(function (r) {
        if (!r || !r.ok || r.redirected) throw new Error("HTTP " + (r ? r.status : 0));
        return Promise.resolve(r.json());
      });
    }
    return getJSON(u, { cache: "no-store" });
  }
  function makeCachedError() {
    var err = new Error("cached");
    err.__fromCache = true;
    return err;
  }
  function getLiveJSON(u, signal) {
    if (typeof fetch === "function") {
      var init = signal ? { cache: "no-store", signal: signal } : { cache: "no-store" };
      return fetch(u, init).then(function (r) {
        if (!r || !r.ok || r.redirected) throw new Error("HTTP " + (r ? r.status : 0));
        if (hasCacheHeader(r.headers)) throw makeCachedError();
        return Promise.resolve(r.json()).then(function (d) {
          if (d && typeof d === "object" && d.__fromCache === true) throw makeCachedError();
          if (!d || typeof d !== "object") throw new Error("cached");
          return d;
        });
      });
    }
    return getJSON(u, { cache: "no-store" }).then(function (d) {
      if (d && typeof d === "object" && d.__fromCache === true) throw makeCachedError();
      if (!d || typeof d !== "object") throw new Error("cached");
      return d;
    });
  }
  function getSharedShellMeta(forceLive, signal, eventType) {
    if (window.SalishFetch && typeof window.SalishFetch.shellfishMeta === "function") {
      return window.SalishFetch.shellfishMeta({
        force: !!forceLive,
        signal: signal || null,
        eventType: eventType || (forceLive ? "reload" : "initial"),
        consumer: "overlays"
      });
    }
    return forceLive ? getLiveJSON("./data/shellfish.json", signal) : getJSON("./data/shellfish.json");
  }
  function beginShellPairCheck() {
    var tok = ++shPairSeq;
    shActivePairToken = tok;
    if (window.SalishFetch && typeof window.SalishFetch.beginShellfishPairCheck === "function") {
      window.SalishFetch.beginShellfishPairCheck(tok);
    }
    return tok;
  }
  function finishShellPairCheck(tok, ok, meta) {
    if (shActivePairToken === tok) shActivePairToken = 0;
    if (window.SalishFetch && typeof window.SalishFetch.finishShellfishPairCheck === "function") {
      window.SalishFetch.finishShellfishPairCheck(tok, !!ok, meta || null);
    } else if (!ok && meta && window.SalishFetch && typeof window.SalishFetch.invalidateShellfishMeta === "function") {
      window.SalishFetch.invalidateShellfishMeta("pair_failed", meta);
    }
  }
  function cancelShellPairCheck() {
    if (!shActivePairToken) return;
    var tok = shActivePairToken;
    shActivePairToken = 0;
    if (window.SalishFetch && typeof window.SalishFetch.cancelShellfishPairCheck === "function") {
      window.SalishFetch.cancelShellfishPairCheck(tok);
    }
  }
  function raceShellTimeout(promise, ms, controller) {
    if (typeof setTimeout !== "function" || !(ms > 0)) return promise;
    var timer = null;
    var settled = false;
    function cleanup() {
      if (timer != null && typeof clearTimeout === "function") {
        clearTimeout(timer);
        timer = null;
      }
    }
    return new Promise(function (resolve, reject) {
      timer = setTimeout(function () {
        if (settled) return;
        settled = true;
        timer = null;
        if (controller) {
          try { controller.abort(); } catch (e) { /* ignore */ }
        }
        reject(new Error("timeout"));
      }, ms);
      if (timer && typeof timer.unref === "function") timer.unref();
      if (controller && controller.signal && typeof controller.signal.addEventListener === "function") {
        controller.signal.addEventListener("abort", function () {
          if (settled) return;
          settled = true;
          cleanup();
          reject(new Error("aborted"));
        });
      }
      Promise.resolve(promise).then(function (v) {
        if (settled) return;
        settled = true;
        cleanup();
        resolve(v);
      }, function (err) {
        if (settled) return;
        settled = true;
        cleanup();
        reject(err);
      });
    });
  }
  function geomSig(g) {
    if (!g || typeof g !== "object") return "";
    var c = g.coordinates;
    while (Array.isArray(c) && Array.isArray(c[0])) c = c[0];
    if (Array.isArray(c) && c.length >= 2 && isFinite(c[0]) && isFinite(c[1])) {
      return String(g.type || "") + ":" + Number(c[0]).toFixed(4) + "," + Number(c[1]).toFixed(4);
    }
    return String(g.type || "");
  }
  function stableZoneKey(f) {
    if (!f || typeof f !== "object") return "";
    var p = f.properties || {};
    var rawId = p.zone_id != null && p.zone_id !== "" ? p.zone_id
      : p.objectid != null && p.objectid !== "" ? p.objectid
      : p.OBJECTID != null && p.OBJECTID !== "" ? p.OBJECTID
      : p.dsh_id != null && p.dsh_id !== "" ? p.dsh_id
      : p.DSH_ID != null && p.DSH_ID !== "" ? p.DSH_ID
      : p.id != null && p.id !== "" ? p.id
      : f.id != null && f.id !== "" ? f.id : null;
    if (rawId != null) return "id:" + String(rawId).trim().toLowerCase();
    var name = String(p.name || "").trim().toLowerCase().replace(/\s+/g, " ");
    if (!name) return "";
    var gs = geomSig(f.geometry);
    return "name:" + name + (gs ? "|" + gs : "");
  }
  function inspectFeatureIdentity(f) {
    if (!f || typeof f !== "object" || Array.isArray(f)) return { key: "", conflict: true, hasExplicit: false, name: "", zone_id: "" };
    var p = (f.properties && typeof f.properties === "object" && !Array.isArray(f.properties)) ? f.properties : null;
    var hasExplicit = !!(p && (Object.prototype.hasOwnProperty.call(p, "_zoneKey") ||
      Object.prototype.hasOwnProperty.call(p, "zone_id") ||
      Object.prototype.hasOwnProperty.call(p, "objectid") ||
      Object.prototype.hasOwnProperty.call(p, "OBJECTID") ||
      Object.prototype.hasOwnProperty.call(p, "dsh_id") ||
      Object.prototype.hasOwnProperty.call(p, "DSH_ID") ||
      Object.prototype.hasOwnProperty.call(p, "id") ||
      Object.prototype.hasOwnProperty.call(p, "name")) || f.id != null);
    if (!p) return { key: "", conflict: false, hasExplicit: hasExplicit, name: "", zone_id: "" };
    var propKey = (typeof p._zoneKey === "string" && p._zoneKey.trim()) ? p._zoneKey.trim() : "";
    var rawIds = [];
    ["zone_id", "objectid", "OBJECTID", "dsh_id", "DSH_ID", "id"].forEach(function (k) {
      if (p[k] != null && String(p[k]).trim() !== "") rawIds.push("id:" + String(p[k]).trim().toLowerCase());
    });
    if (f.id != null && String(f.id).trim() !== "") {
      rawIds.push("id:" + String(f.id).trim().toLowerCase());
    }
    for (var i = 1; i < rawIds.length; i++) {
      if (rawIds[i] !== rawIds[0]) return { key: "", conflict: true, hasExplicit: true, name: "", zone_id: "" };
    }
    var rawIdKey = rawIds.length ? rawIds[0] : "";
    if (propKey && rawIdKey && propKey !== rawIdKey) return { key: "", conflict: true, hasExplicit: true, name: "", zone_id: "" };
    var key = propKey || rawIdKey || stableZoneKey(f);
    var normName = p.name != null && String(p.name).trim() !== "" ? String(p.name).trim().toLowerCase().replace(/\s+/g, " ") : "";
    if (normName && key && key.indexOf("name:") === 0) {
      var keyName = key.slice(5).split("|")[0];
      if (keyName && keyName !== normName) return { key: "", conflict: true, hasExplicit: true, name: "", zone_id: "" };
    }
    return {
      key: key || "",
      conflict: false,
      hasExplicit: hasExplicit,
      name: p.name != null && String(p.name).trim() !== "" ? String(p.name) : "",
      zone_id: p.zone_id != null && String(p.zone_id).trim() !== "" ? String(p.zone_id) : ""
    };
  }
  function normZoneName(name) {
    return String(name == null ? "" : name).trim().toLowerCase().replace(/\s+/g, " ");
  }
  function zoneFingerprint(f) {
    if (!f || typeof f !== "object") return { name: "", geom: "" };
    var p = (f.properties && typeof f.properties === "object") ? f.properties : {};
    return { name: normZoneName(p.name), geom: geomSig(f.geometry) };
  }
  function hitFingerprint(sh) {
    if (!sh || typeof sh !== "object") return { name: "", geom: "" };
    var p = (sh.properties && typeof sh.properties === "object") ? sh.properties : {};
    if (typeof p._zoneFp === "string" && p._zoneFp.indexOf("|") >= 0) {
      var sep = p._zoneFp.indexOf("|");
      return { name: p._zoneFp.slice(0, sep), geom: p._zoneFp.slice(sep + 1) };
    }
    return { name: normZoneName(p.name), geom: geomSig(sh.geometry) };
  }
  function fingerprintsConflict(a, b) {
    if (!a || !b) return false;
    var nameDiff = !!(a.name && b.name && a.name !== b.name);
    var geomDiff = !!(a.geom && b.geom && a.geom !== b.geom);
    return (nameDiff && geomDiff) || (nameDiff && (!a.geom || !b.geom));
  }
  function validateShellFeatures(z) {
    if (!z || typeof z !== "object" || Array.isArray(z)) return { ok: false, reason: "invalid_root" };
    if (!Array.isArray(z.features) || z.features.length === 0) return { ok: false, reason: "empty_features" };
    var seen = Object.create(null), keys = [], closedKeys = Object.create(null), openKeys = Object.create(null);
    for (var i = 0; i < z.features.length; i++) {
      var f = z.features[i];
      if (!f || typeof f !== "object" || Array.isArray(f)) return { ok: false, reason: "null_feature" };
      if (!f.properties || typeof f.properties !== "object" || Array.isArray(f.properties)) return { ok: false, reason: "bad_properties" };
      var ident = inspectFeatureIdentity(f);
      if (ident.conflict || !ident.key) return { ok: false, reason: "bad_identity" };
      if (seen[ident.key]) return { ok: false, reason: "duplicate_identity" };
      seen[ident.key] = true;
      keys.push(ident.key);
      if (f.properties.biotoxin_closure === true) closedKeys[ident.key] = true;
      else if (f.properties.biotoxin_closure === false) openKeys[ident.key] = true;
    }
    return { ok: true, keys: keys, closedKeys: closedKeys, openKeys: openKeys };
  }
  function validateShellCollection(z) {
    if (!z || typeof z !== "object" || Array.isArray(z)) return { ok: false, reason: "invalid_root" };
    if (z.__fromCache === true || z.stale === true || !!z.error) return { ok: false, reason: "untrusted_root" };
    if (z.status !== "ok") return { ok: false, reason: "status_not_ok" };
    return validateShellFeatures(z);
  }
  function when(iso) {
    var t = Date.parse(iso);
    if (isNaN(t)) return "unknown";
    var day = new Date(t).toLocaleString("en-US", { timeZone: "America/Los_Angeles", weekday: "short", month: "short", day: "numeric" });
    var clock = window.SalishTime && window.SalishTime.clock ? window.SalishTime.clock(t) :
      new Date(t).toLocaleString("en-US", { timeZone: "America/Los_Angeles", hour: "numeric", minute: "2-digit" });
    return day + " " + clock + " PT";
  }
  function ageH(iso) { var t = Date.parse(iso); return isNaN(t) ? Infinity : (Date.now() - t) / HOUR; }
  // Fresh = the polygons we draw were read from DOH within 24 h, their collector said ok,
  // the summary (if any) is the same read, and we're online. Unknown or future
  // (> 1 h clock skew) read time fails closed.
  function shellFresh() {
    if (shReconnectFailed || shRevalidating || shReload || shNeedLiveRetry || navigator.onLine === false || !shell || shell.__fromCache === true || shell.stale === true || !!shell.error || shell.status !== "ok") return false;
    if (!validateShellCollection(shell).ok) return false;
    if (!shellMeta || shellMeta === shell || !metaMatchesZones(shell, shellMeta)) return false;
    var a = ageH(shell.generated_utc);
    return a >= -1 && a < STALE_H;
  }
  // The one place a zone's status, badge and headline are decided.
  function shellState(p, forceUnknown) {
    var fresh = !forceUnknown && shellFresh();
    var state = !fresh ? "unknown" : p && p.biotoxin_closure === true ? "closed" : p && p.biotoxin_closure === false ? "open" : "unknown";
    var label = state === "closed" ? "Biotoxin closure" : state === "open" ? "No biotoxin closure listed" : "Status unknown · Check WA DOH today";
    return { fresh: fresh, state: state, label: label };
  }
  // Re-decide every zone and repaint the map (load, tap, resume, online/offline).
  var expT = null;
  function shellWarning(show) {
    var tip = document.getElementById("shellWarning");
    if (tip) tip.hidden = !show;
  }
  function restate() {
    if (!shell) return;
    var col = validateShellCollection(shell);
    var featCol = col.ok ? col : validateShellFeatures(shell);
    var isFresh = col.ok && shellFresh();
    if (want.sh) shellWarning(!isFresh);
    // One timer re-decides everything when the data cross 24 h, even with nothing tapped.
    if (expT) clearTimeout(expT);
    expT = isFresh ? setTimeout(restate, Math.max(1, Date.parse(shell.generated_utc) + STALE_H * HOUR - Date.now())) : null;
    if (expT && typeof expT.unref === "function") expT.unref();
    var rawFeats = Array.isArray(shell.features) ? shell.features : [];
    var safeFeats = [];
    for (var i = 0; i < rawFeats.length; i++) {
      var f = rawFeats[i];
      if (!f || typeof f !== "object" || Array.isArray(f)) continue;
      var p = (f.properties && typeof f.properties === "object" && !Array.isArray(f.properties)) ? f.properties : (f.properties = {});
      p._i = safeFeats.length;
      if (featCol.ok) {
        var fp = zoneFingerprint(f);
        p._zoneKey = featCol.keys[i];
        p._zoneFp = fp.name + "|" + fp.geom;
        p._state = col.ok ? shellState(p).state : "unknown";
      } else {
        p._zoneKey = "";
        p._zoneFp = "";
        p._state = "unknown";
      }
      safeFeats.push(f);
    }
    var map = window.SalishMap, src = map && map.getSource && map.getSource("shellfish");
    if (src && src.setData) src.setData(featCol.ok ? shell : { type: "FeatureCollection", status: "unavailable", features: safeFeats });
    // An open shellfish sheet is rebuilt in place by stable zone identity so its badge
    // can't outlive the data or silently switch beaches on array reordering or ID reassignment.
    var c = document.getElementById("card"), o = c && !c.hidden && c.querySelector("[data-sh-zone]");
    if (o) {
      var attrKey = o.getAttribute ? o.getAttribute("data-sh-zone-key") : "";
      var attrIdx = o.getAttribute ? o.getAttribute("data-sh-zone") : "";
      var key = (attrKey && attrKey !== attrIdx && attrKey.indexOf(":") >= 0) ? attrKey : openZoneKey;
      var matches = (featCol.ok && key) ? safeFeats.filter(function (f) { return f && f.properties && f.properties._zoneKey === key; }) : [];
      var sc = c.querySelector(".card-scroll") || c, top = sc.scrollTop;
      var matchedFeature = (featCol.ok && matches.length === 1) ? matches[0] : null;
      if (matchedFeature && openZoneFallback) {
        var prevFp = { name: openZoneFallback._zoneName || normZoneName(openZoneFallback.name), geom: openZoneFallback._zoneGeom || "" };
        if (fingerprintsConflict(prevFp, zoneFingerprint(matchedFeature))) matchedFeature = null;
      }
      if (matchedFeature) {
        var mp = matchedFeature.properties;
        var mfp = zoneFingerprint(matchedFeature);
        openZoneKey = mp._zoneKey;
        openZoneFallback = { zone_id: mp.zone_id || "", name: mp.name || "Shellfish zone", _zoneKey: mp._zoneKey, _zoneName: mfp.name, _zoneGeom: mfp.geom, _i: mp._i };
        sc.innerHTML = shellSheet(mp, false);
      } else {
        var fb = openZoneFallback || { zone_id: "", name: "Shellfish zone", _zoneKey: key || "", _i: 0 };
        sc.innerHTML = shellSheet(fb, true);
      }
      if (sc !== c) sc.querySelectorAll(".x").forEach(function (x) { x.remove(); });
      sc.scrollTop = top;
    }
  }

  var css = document.createElement("style");
  css.id = "overlays-css";
  css.textContent = [
    ".ov-head{position:relative;padding:18px 64px 4px 16px}",
    ".ov-head .x{top:12px;right:12px}",
    ".ov-kick{margin:0;font-size:12px;font-weight:700;letter-spacing:.08em;text-transform:uppercase;color:var(--muted)}",
    ".ov-head h3{margin:4px 0 0;font-size:20px;font-weight:650;line-height:1.25}",
    ".ov-stat{display:inline-flex;align-items:center;gap:8px;margin:10px 0 0;padding:6px 12px;border-radius:999px;font-size:14px;font-weight:700}",
    ".ov-stat i{width:10px;height:10px;border-radius:50%;background:currentColor}",
    ".ov-stat.closed{color:#F2A49B;background:rgba(201,92,84,.18)}",
    ".ov-stat.open{color:#9FD3C7;background:rgba(95,179,163,.14)}",
    ".ov-stat.unknown{color:#F2C46B;background:rgba(242,196,107,.14)}",
    ".ov-rows{margin:12px 0 0;border-top:1px solid rgba(255,255,255,.07)}",
    ".ov-row{display:flex;gap:12px;padding:10px 0;border-bottom:1px solid rgba(255,255,255,.07);font-size:14px;line-height:1.4}",
    ".ov-row span{flex:0 0 96px;color:var(--muted)}",
    ".ov-warn{margin:12px 0 0;padding:10px 12px;border-radius:12px;background:rgba(242,196,107,.1);border:1px solid rgba(242,196,107,.35);font-size:14px;line-height:1.4}",
    ".ov-warn a,.ov-link a{color:var(--teal);font-weight:600}",
    ".ov-link{margin:12px 0 0;font-size:14px}",
    ".ov-note{margin:8px 0 0;font-size:14px;color:var(--muted);line-height:1.45}"
  ].join("\n");
  document.head.appendChild(css);

  // ---- data ----
  function inspectMetaZoneRowIdentity(row) {
    if (!row || typeof row !== "object" || Array.isArray(row)) return { key: "", conflict: true, name: "" };
    var rawIds = [];
    ["zone_id", "objectid", "OBJECTID", "dsh_id", "DSH_ID", "id"].forEach(function (k) {
      if (row[k] != null && String(row[k]).trim() !== "") rawIds.push("id:" + String(row[k]).trim().toLowerCase());
    });
    for (var i = 1; i < rawIds.length; i++) {
      if (rawIds[i] !== rawIds[0]) return { key: "", conflict: true, name: "" };
    }
    var normName = normZoneName(row.name);
    if (rawIds.length) return { key: rawIds[0], conflict: false, name: normName, byId: true };
    if (normName) return { key: "name:" + normName, conflict: false, name: normName, byId: false };
    return { key: "", conflict: true, name: "" };
  }
  function metaZonesMatchFeatures(z, meta) {
    var feats = Array.isArray(z.features) ? z.features : null;
    if (!feats) return false;
    var closedCount = 0;
    for (var ci = 0; ci < feats.length; ci++) {
      var fp = feats[ci] && feats[ci].properties;
      if (fp && fp.biotoxin_closure === true) closedCount++;
    }
    if (Object.prototype.hasOwnProperty.call(meta, "zone_count")) {
      if (typeof meta.zone_count !== "number" || !Number.isInteger(meta.zone_count) || meta.zone_count !== feats.length) return false;
    }
    if (Object.prototype.hasOwnProperty.call(meta, "closed_count")) {
      if (typeof meta.closed_count !== "number" || !Number.isInteger(meta.closed_count) || meta.closed_count !== closedCount) return false;
    }
    if (!Object.prototype.hasOwnProperty.call(meta, "zones")) return true;
    if (!Array.isArray(meta.zones) || meta.zones.length !== feats.length) return false;
    var byId = Object.create(null);
    var byName = Object.create(null);
    for (var i = 0; i < feats.length; i++) {
      var f = feats[i];
      var ident = inspectFeatureIdentity(f);
      if (ident.conflict || !ident.key) return false;
      var props = f.properties;
      var nName = normZoneName(props.name);
      if (ident.key.indexOf("id:") === 0) {
        if (byId[ident.key]) return false;
        byId[ident.key] = { props: props, name: nName, idx: i };
      } else if (nName) {
        var nk = "name:" + nName;
        if (byName[nk]) byName[nk].ambiguous = true;
        else byName[nk] = { props: props, name: nName, idx: i, ambiguous: false };
      }
    }
    var seenMeta = Object.create(null);
    var matchedIdx = Object.create(null);
    for (var j = 0; j < meta.zones.length; j++) {
      var row = meta.zones[j];
      var rIdent = inspectMetaZoneRowIdentity(row);
      if (rIdent.conflict || !rIdent.key || seenMeta[rIdent.key]) return false;
      seenMeta[rIdent.key] = true;
      var target = rIdent.byId ? byId[rIdent.key] : byName[rIdent.key];
      if (!target || target.ambiguous || matchedIdx[target.idx]) return false;
      matchedIdx[target.idx] = true;
      if (rIdent.name && target.name && rIdent.name !== target.name) return false;
      if (row.biotoxin_closure !== target.props.biotoxin_closure) return false;
    }
    return true;
  }
  function metaMatchesZones(z, meta, historical) {
    if (!z || typeof z !== "object" || Array.isArray(z)) return false;
    if (!meta || typeof meta !== "object" || Array.isArray(meta)) return false;
    if (meta === z) return false;
    if (z.error || meta.error) return false;
    if (!historical && (z.__fromCache === true || z.stale === true || meta.__fromCache === true || meta.stale === true)) return false;
    if (meta.status !== "ok" || z.status !== "ok") return false;
    if (typeof z.generated_utc !== "string" || typeof meta.generated_utc !== "string") return false;
    if (meta.generated_utc !== z.generated_utc) return false;
    if (meta.layer_last_edit_utc && z.layer_last_edit_utc && meta.layer_last_edit_utc !== z.layer_last_edit_utc) return false;
    if (!isFinite(Date.parse(meta.generated_utc))) return false;
    if (!metaZonesMatchFeatures(z, meta)) return false;
    return true;
  }
  // Remember only explicit closures. A failed refresh cannot clear them or change their date.
  // A first cached/stale read may supply history, but never a current badge or map fill.
  function rememberWarnings(z, meta, col, valid) {
    if (!valid && shell) return;
    if (!col.ok || z.status !== "ok" || z.error || typeof z.generated_utc !== "string") return;
    var t = Date.parse(z.generated_utc);
    var maxAllowed = valid ? Date.now() + HOUR : Date.now();
    if (!isFinite(t) || t > maxAllowed) return;
    if (meta && !metaMatchesZones(z, meta, true)) return;
    if (valid) shWarnings = Object.create(null);
    z.features.forEach(function (f, i) {
      var p = f.properties;
      if (p.biotoxin_closure !== true) return;
      var fp = zoneFingerprint(f);
      shWarnings[col.keys[i]] = { fp: fp.name + "|" + fp.geom, read: t,
        species: p.closed_species || p.doh_text || "Species not stated" };
    });
  }
  function historyNote(p) {
    var prior = shWarnings[p._zoneKey];
    if (!prior || prior.fp !== p._zoneFp || prior.read > Date.now() + HOUR) return "";
    var date = new Date(prior.read).toLocaleString("en-US", { timeZone: "America/Los_Angeles",
      month: "short", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit" });
    return '<p class="ov-warn"><b>Previous biotoxin closure</b> · ' + esc(prior.species) +
      '<br>WA DOH data read ' + esc(date) + ' PT. Current status unknown. Do not harvest until you check WA DOH today.</p>';
  }
  function hasEqualTsContradiction(genMs, col) {
    if (!col || !col.ok || !isFinite(genMs) || genMs !== shClosedAtGen.genMs) return false;
    var openKeys = col.openKeys || {};
    for (var k in openKeys) {
      if (Object.prototype.hasOwnProperty.call(openKeys, k) && shClosedAtGen.keys[k]) return true;
    }
    return false;
  }
  function recordValidatedClosures(genMs, col) {
    if (!col || !col.ok || !isFinite(genMs)) return;
    if (genMs > shClosedAtGen.genMs) {
      shClosedAtGen = { genMs: genMs, keys: Object.create(null) };
    }
    if (genMs === shClosedAtGen.genMs) {
      var closedKeys = col.closedKeys || {};
      for (var k in closedKeys) {
        if (Object.prototype.hasOwnProperty.call(closedKeys, k)) shClosedAtGen.keys[k] = true;
      }
    }
  }
  function isValidLiveShell(z, meta, preCol) {
    var col = preCol || validateShellCollection(z);
    if (!col.ok) return false;
    if (!metaMatchesZones(z, meta)) return false;
    var t = Date.parse(z.generated_utc);
    if (isNaN(t) || t < shLastValidGenMs) return false;
    if (hasEqualTsContradiction(t, col)) return false;
    // A cached closure may predate the first live read. Only a newer matched pair can clear it.
    if (Object.keys(shWarnings).some(function (key) {
      return col.openKeys[key] && t <= shWarnings[key].read;
    })) return false;
    var a = (Date.now() - t) / HOUR;
    return a >= -1 && a < STALE_H;
  }
  function setLayerHint(box, msg) {
    if (!box) return;
    box.disabled = false;
    if (box.parentNode) box.parentNode.title = msg || "";
  }
  function loadShell(opts) {
    var forceLive = !!(shNeedLiveRetry || shHadLiveFetch || shReconnectFailed || (opts && opts.live));
    if (shLoad && !forceLive) return shLoad;
    if (forceLive && navigator.onLine === false) {
      shNeedLiveRetry = true;
      shReconnectFailed = true;
      shRevalidating = false;
      shReload = null;
      restate();
      return Promise.reject(new Error("shellfish unavailable"));
    }
    var myGen = ++shellGen;
    var pairToken = beginShellPairCheck();
    var controller = null;
    var work;
    var AC = typeof AbortController === "function" ? AbortController : (window && typeof window.AbortController === "function" ? window.AbortController : null);
    if (forceLive) {
      shHadLiveFetch = true;
      shReload = null;
      if (shReloadAbort) {
        try { shReloadAbort.abort(); } catch (e) { /* ignore */ }
        shReloadAbort = null;
      }
      if (shLoadAbort) {
        try { shLoadAbort.abort(); } catch (e) { /* ignore */ }
        shLoadAbort = null;
      }
      shRevalidating = true;
      controller = AC ? new AC() : null;
      shReloadAbort = controller;
      var signal = controller ? controller.signal : null;
      var liveWork = Promise.all([
        getLiveJSON("./data/shellfish_zones.geojson", signal),
        getSharedShellMeta(true, signal, "reload").catch(function (err) {
          if (err && err.__fromCache === true) throw err;
          return null;
        })
      ]);
      work = raceShellTimeout(liveWork, SHELL_TIMEOUT_MS, controller);
    } else {
      if (shLoadAbort) {
        try { shLoadAbort.abort(); } catch (e) { /* ignore */ }
        shLoadAbort = null;
      }
      controller = AC ? new AC() : null;
      shLoadAbort = controller;
      var initSignal = controller ? controller.signal : null;
      var initWork = Promise.all([
        getJSON("./data/shellfish_zones.geojson", initSignal ? { signal: initSignal } : undefined),
        getSharedShellMeta(false, initSignal, "initial").catch(function () { return null; })
      ]);
      work = raceShellTimeout(initWork, SHELL_TIMEOUT_MS, controller);
    }
    var p = work.then(function (r) {
      if (shReloadAbort === controller) shReloadAbort = null;
      if (shLoadAbort === controller) shLoadAbort = null;
      if (myGen !== shellGen) {
        if (shLoad === p) shLoad = null;
        return shell;
      }
      var nextZones = r[0];
      var nextMeta = r[1];
      if (!nextZones || typeof nextZones !== "object") throw new Error("shellfish unavailable");
      var col = validateShellCollection(nextZones);
      var featCol = col.ok ? col : validateShellFeatures(nextZones);
      var validPayload = navigator.onLine !== false && isValidLiveShell(nextZones, nextMeta, col);
      var nextGenMs = Date.parse(nextZones.generated_utc);
      var isRollback = !isNaN(nextGenMs) && nextGenMs < shLastValidGenMs;
      var isContradiction = hasEqualTsContradiction(nextGenMs, col);
      var isWarningBlock = col.ok && !isNaN(nextGenMs) && Object.keys(shWarnings).some(function (key) {
        return col.openKeys[key] && nextGenMs <= shWarnings[key].read;
      });
      rememberWarnings(nextZones, nextMeta, featCol, validPayload);
      var historyOnly = !shell && Object.keys(shWarnings).length > 0;
      var safeToDisplayUnknown = featCol.ok && (historyOnly || (nextZones.__fromCache !== true && nextZones.stale !== true)) &&
        !nextZones.error && !isRollback && !isContradiction && !isWarningBlock;
      shRevalidating = false;
      if (validPayload) {
        if (isFinite(nextGenMs) && nextGenMs > shLastValidGenMs) shLastValidGenMs = nextGenMs;
        recordValidatedClosures(nextGenMs, col);
        shell = nextZones;
        shellMeta = nextMeta;
        shReconnectFailed = false;
        shNeedLiveRetry = false;
        finishShellPairCheck(pairToken, true, nextMeta);
      } else {
        shReconnectFailed = true;
        shNeedLiveRetry = true;
        if (shLoad === p) shLoad = null;
        finishShellPairCheck(pairToken, false, nextMeta);
        if (safeToDisplayUnknown) {
          shell = nextZones;
          shellMeta = { source_url: safeURL((nextMeta && nextMeta.source_url) || nextZones.source_url) || DOH_MAP };
        } else {
          if (!shell) shell = { type: "FeatureCollection", status: "unavailable", features: [] };
          shellMeta = { source_url: safeURL((shell && shell.source_url) || "") || DOH_MAP };
        }
      }
      // The map paints a fill only while the data are fresh; stale → every zone unknown.
      restate();
      return shell;
    }).catch(function () {
      if (shReloadAbort === controller) shReloadAbort = null;
      if (shLoadAbort === controller) shLoadAbort = null;
      if (shLoad === p) shLoad = null;
      if (myGen !== shellGen) return shell;
      shNeedLiveRetry = true;
      shReconnectFailed = true;
      shRevalidating = false;
      shellMeta = { source_url: safeURL((shell && shell.source_url) || "") || DOH_MAP };
      finishShellPairCheck(pairToken, false, null);
      restate();
      throw new Error("shellfish unavailable");
    });
    shLoad = p;
    return p;
  }
  function invalidateShellReload() {
    shellGen++;
    if (shReloadAbort) {
      try { shReloadAbort.abort(); } catch (e) { /* ignore */ }
      shReloadAbort = null;
    }
    if (shLoadAbort) {
      try { shLoadAbort.abort(); } catch (e) { /* ignore */ }
      shLoadAbort = null;
    }
    shReload = null;
    shReconnectPair = null;
    shLoad = null;
  }
  function reloadShell(opts) {
    if (navigator.onLine === false) { shRevalidating = true; invalidateShellReload(); restate(); return Promise.resolve(null); }
    if (!shell && !want.sh) return Promise.resolve(null);
    var force = !!(opts && opts.force);
    if (force) invalidateShellReload();
    else if (shReload) return shReload;
    var myGen = ++shellGen;
    var pairToken = beginShellPairCheck();
    shRevalidating = true;
    shHadLiveFetch = true;
    var AC = typeof AbortController === "function" ? AbortController : (window && typeof window.AbortController === "function" ? window.AbortController : null);
    var controller = AC ? new AC() : null;
    var signal = controller ? controller.signal : null;
    var timeoutMs = (opts && typeof opts.timeoutMs === "number" && opts.timeoutMs > 0) ? opts.timeoutMs : SHELL_TIMEOUT_MS;
    var eventType = (opts && typeof opts.eventType === "string" && opts.eventType) ? opts.eventType : "reload";
    shReloadAbort = controller;

    var work = Promise.all([
      getLiveJSON("./data/shellfish_zones.geojson", signal),
      getSharedShellMeta(true, signal, eventType).catch(function (err) {
        if (err && err.__fromCache === true) throw err;
        return null;
      })
    ]);
    var p = raceShellTimeout(work, timeoutMs, controller).then(function (r) {
      if (shReloadAbort === controller) shReloadAbort = null;
      if (shReload === p) { shReload = null; shReconnectPair = null; }
      if (myGen !== shellGen) return shell;
      var nextZones = r[0];
      var nextMeta = r[1];
      var col = validateShellCollection(nextZones);
      var featCol = col.ok ? col : validateShellFeatures(nextZones);
      var validPayload = isValidLiveShell(nextZones, nextMeta, col);
      var nextGenMs = nextZones && typeof nextZones === "object" ? Date.parse(nextZones.generated_utc) : NaN;
      var isRollback = !isNaN(nextGenMs) && nextGenMs < shLastValidGenMs;
      var isContradiction = hasEqualTsContradiction(nextGenMs, col);
      var isWarningBlock = col.ok && !isNaN(nextGenMs) && Object.keys(shWarnings).some(function (key) {
        return col.openKeys[key] && nextGenMs <= shWarnings[key].read;
      });
      rememberWarnings(nextZones, nextMeta, featCol, validPayload);
      var historyOnly = !shell && Object.keys(shWarnings).length > 0;
      var safeToDisplayUnknown = featCol.ok && (historyOnly || (nextZones.__fromCache !== true && nextZones.stale !== true)) &&
        !nextZones.error && !isRollback && !isContradiction && !isWarningBlock;
      if (validPayload) {
        if (isFinite(nextGenMs) && nextGenMs > shLastValidGenMs) shLastValidGenMs = nextGenMs;
        recordValidatedClosures(nextGenMs, col);
        shell = nextZones;
        shellMeta = nextMeta;
        shReconnectFailed = false;
        shNeedLiveRetry = false;
        setLayerHint(document.getElementById("shLayer"), "");
        finishShellPairCheck(pairToken, true, nextMeta);
      } else {
        shReconnectFailed = true;
        shNeedLiveRetry = true;
        finishShellPairCheck(pairToken, false, nextMeta);
        if (safeToDisplayUnknown) {
          shell = nextZones;
          shellMeta = { source_url: safeURL((nextMeta && nextMeta.source_url) || nextZones.source_url) || DOH_MAP };
        } else {
          if (!shell) shell = { type: "FeatureCollection", status: "unavailable", features: [] };
          shellMeta = { source_url: safeURL((shell && shell.source_url) || "") || DOH_MAP };
        }
      }
      shRevalidating = false;
      restate();
      if (want.sh && shell) apply();
      return validPayload ? shell : null;
    }).catch(function () {
      if (shReloadAbort === controller) shReloadAbort = null;
      if (shReload === p) { shReload = null; shReconnectPair = null; }
      if (myGen !== shellGen) return shell;
      shReconnectFailed = true;
      shNeedLiveRetry = true;
      shRevalidating = false;
      shellMeta = { source_url: safeURL((shell && shell.source_url) || "") || DOH_MAP };
      finishShellPairCheck(pairToken, false, null);
      restate();
      return null;
    });
    shReload = p;
    return p;
  }
  function onShellReconnect(ev) {
    var evType = ev && typeof ev.type === "string" ? ev.type : "";
    if (navigator.onLine !== false) {
      var shBox = document.getElementById("shLayer");
      if (shBox) setLayerHint(shBox, "");
      var maBox = document.getElementById("maLayer");
      if (maBox) setLayerHint(maBox, "");
    }
    var isOnlinePair = !!(evType === "salish:online" && window.SalishFetch &&
      typeof window.SalishFetch._inOnlineDispatch === "function" && window.SalishFetch._inOnlineDispatch());
    var keepOnlinePair = !!(isOnlinePair && shReconnectPair === "online");
    if (navigator.onLine !== false && shReload && shReconnectPair &&
        (evType === shReconnectPair || keepOnlinePair)) {
      if (!keepOnlinePair) shReconnectPair = null;
      return;
    }
    if (navigator.onLine !== false && (shell || want.sh)) shRevalidating = true;
    restate();
    if (shReconnectPending) return;
    shReconnectPending = true;
    Promise.resolve().then(function () { shReconnectPending = false; });
    if (navigator.onLine === false) return;
    if (shell || want.sh) {
      reloadShell({ force: true, eventType: evType || "reload" });
      shReconnectPair = shReload ? (evType === "online" ? "salish:online" : (evType === "salish:online" ? "online" : null)) : null;
    }
  }
  function loadMarine(opts) {
    var forceFresh = !!(maNeedLiveRetry || (opts && opts.noStore));
    if (maLoad && !forceFresh) return maLoad;
    var myGen = ++maGen;
    var fetchFn = forceFresh ? getFreshJSON : getJSON;
    var p = Promise.all([
      fetchFn("./data/marine_areas.geojson"),
      fetchFn("./data/marine_area_lines.geojson").catch(function () { return null; })
    ]).then(function (r) {
      if (myGen !== maGen) return marine;
      var g = r[0], lines = r[1];
      if (!g || typeof g !== "object" || !Array.isArray(g.features)) throw new Error("marine areas unavailable");
      marine = g;
      g.features.forEach(function (f, i) { if (f && typeof f === "object") (f.properties || (f.properties = {}))._i = i; });
      // Fail closed: draw boundary lines only from shared-edge LineStrings, never polygon outlines.
      var lf = lines && Array.isArray(lines.features)
        ? lines.features.filter(function (f) { return f && f.geometry && (f.geometry.type === "LineString" || f.geometry.type === "MultiLineString"); })
        : [];
      marineLines = lf.length ? { type: "FeatureCollection", features: lf } : null;
      maNeedLiveRetry = false;
      return marine;
    }).catch(function () {
      if (myGen !== maGen) return marine;
      if (maLoad === p) maLoad = null;
      marine = null;
      marineLines = null;
      maNeedLiveRetry = true;
      throw new Error("marine areas unavailable");
    });
    maLoad = p;
    return p;
  }

  // ---- map layers (added on first switch-on, below the app's markers) ----
  function tap(id) {
    var tl = window.SalishTapLayers = window.SalishTapLayers || [], map = window.SalishMap;
    if (tl.indexOf(id) < 0) tl.push(id);
    map.on("mouseenter", id, function () { map.getCanvas().style.cursor = "pointer"; });
    map.on("mouseleave", id, function () { map.getCanvas().style.cursor = ""; });
  }
  function isLight() { return document.documentElement.dataset.theme === "light"; }
  // Vault 038-01. The continuous outer rail backs every hazard dash. All
  // closure-specific layers use the same freshness-controlled source filter.
  function shellCasing() { return isLight() ? "#FFFBEB" : "#070D14"; }
  function shellEdge() { return isLight() ? "#881337" : "#FDA4AF"; }
  function shellUnknownHalo() { return "#FFFBEB"; }
  function shellUnknownCasing() { return isLight() ? "#1A2B2A" : "#070D14"; }
  function shellUnknownEdge() { return isLight() ? "#D97706" : "#FBBF24"; }
  function shellHatch(map) {
    var key = "st-doh-hatch-" + (isLight() ? "light" : "dark");
    if (!map.hasImage || !map.addImage) return null;
    if (!map.hasImage(key)) {
      var ink = parseInt(shellEdge().slice(1), 16);
      var data = new Uint8Array(8 * 8 * 4);
      for (var y = 0; y < 8; y++) {
        for (var x = 0; x < 8; x++) {
          if ((x + y) % 8 < 2) data.set([ink >> 16, (ink >> 8) & 255, ink & 255, 255], (y * 8 + x) * 4);
        }
      }
      try { map.addImage(key, { width: 8, height: 8, data: data }); }
      catch (e) { return null; }
    }
    return map.hasImage(key) ? key : null;
  }
  function shellPill(map) {
    // Local high-density label avoids a remote sprite or glyph request.
    var key = "st-doh-closed-" + (isLight() ? "light" : "dark");
    if (!map.hasImage || !map.addImage) return null;
    if (map.hasImage(key)) return key;
    var canvas = document.createElement("canvas");
    canvas.width = 152; canvas.height = 48;
    var ctx = canvas.getContext && canvas.getContext("2d");
    if (!ctx) return null;
    ctx.fillStyle = shellCasing();
    ctx.beginPath(); ctx.arc(24, 24, 24, Math.PI / 2, Math.PI * 1.5);
    ctx.arc(128, 24, 24, -Math.PI / 2, Math.PI / 2); ctx.closePath(); ctx.fill();
    ctx.fillStyle = shellEdge();
    ctx.textAlign = "center"; ctx.textBaseline = "middle"; ctx.font = "bold 24px sans-serif";
    ctx.fillText("CLOSED", 76, 25);
    try { map.addImage(key, ctx.getImageData(0, 0, 152, 48), { pixelRatio: 2 }); }
    catch (e) { return null; }
    return map.hasImage(key) ? key : null;
  }
  function shellUnknownPill(map) {
    var key = "st-doh-unknown-" + (isLight() ? "light" : "dark");
    if (!map.hasImage || !map.addImage) return null;
    if (map.hasImage(key)) return key;
    var canvas = document.createElement("canvas");
    canvas.width = 224; canvas.height = 48;
    var ctx = canvas.getContext && canvas.getContext("2d");
    if (!ctx) return null;
    ctx.fillStyle = shellUnknownCasing();
    ctx.beginPath(); ctx.arc(24, 24, 24, Math.PI / 2, Math.PI * 1.5);
    ctx.arc(200, 24, 24, -Math.PI / 2, Math.PI / 2); ctx.closePath(); ctx.fill();
    ctx.fillStyle = shellUnknownEdge();
    ctx.textAlign = "center"; ctx.textBaseline = "middle"; ctx.font = "bold 22px sans-serif";
    ctx.fillText("? Unverified", 112, 25);
    try { map.addImage(key, ctx.getImageData(0, 0, 224, 48), { pixelRatio: 2 }); }
    catch (e) { return null; }
    return map.hasImage(key) ? key : null;
  }
  function applyTheme() {
    var map = window.SalishMap;
    if (!map) return;
    if (map.getLayer("sh-casing")) map.setPaintProperty("sh-casing", "line-color", shellCasing());
    if (map.getLayer("sh-edge")) map.setPaintProperty("sh-edge", "line-color", shellEdge());
    if (map.getLayer("sh-unknown-halo")) {
      map.setPaintProperty("sh-unknown-halo", "line-color", shellUnknownHalo());
      map.setPaintProperty("sh-unknown-halo", "line-opacity", isLight() ? 1 : 0);
    }
    if (map.getLayer("sh-unknown-casing")) map.setPaintProperty("sh-unknown-casing", "line-color", shellUnknownCasing());
    if (map.getLayer("sh-unknown-edge")) map.setPaintProperty("sh-unknown-edge", "line-color", shellUnknownEdge());
    if (map.getLayer("sh-neutral-case")) map.setPaintProperty("sh-neutral-case", "line-color", isLight() ? "#F3EFE4" : "#020617");
    if (map.getLayer("sh-neutral")) map.setPaintProperty("sh-neutral", "line-color", isLight() ? "#1E3548" : "#E8EDF2");
    if (map.getLayer("sh-fill")) {
      map.setPaintProperty("sh-fill", "fill-color", shellEdge());
      map.setPaintProperty("sh-fill", "fill-pattern", shellHatch(map));
    }
    if (map.getLayer("sh-unknown-label")) {
      var unkImage = shellUnknownPill(map);
      if (unkImage) map.setLayoutProperty("sh-unknown-label", "icon-image", unkImage);
    }
    if (map.getLayer("sh-label")) {
      var image = shellPill(map);
      if (image) map.setLayoutProperty("sh-label", "icon-image", image);
    }
    if (map.getLayer("ma-line-casing")) {
      map.setPaintProperty("ma-line-casing", "line-color", isLight() ? "#1A2B2A" : "#020617");
      map.setPaintProperty("ma-line-casing", "line-opacity", isLight() ? 0.92 : 0.85);
    }
    if (map.getLayer("ma-line")) {
      map.setPaintProperty("ma-line", "line-color", isLight() ? "#67E8F9" : "#22D3EE");
      map.setPaintProperty("ma-line", "line-opacity", isLight() ? 1 : 0.92);
    }
    if (typeof syncLayerOrder === "function") syncLayerOrder(map);
  }
  function addShell(map) {
    if (!shell || map.getSource("shellfish")) return;
    var closed = ["==", ["get", "_state"], "closed"];
    var open = ["==", ["get", "_state"], "open"];
    // Fail closed: any zone not explicitly verified closed or open renders as UNKNOWN/UNVERIFIED, never open.
    var unknown = ["all", ["!=", ["get", "_state"], "closed"], ["!=", ["get", "_state"], "open"]];
    map.addSource("shellfish", { type: "geojson", data: shell, attribution: "Shellfish: WA DOH" });
    var fill = { "fill-color": shellEdge(), "fill-opacity": 0.18 }, pattern = shellHatch(map);
    if (pattern) fill["fill-pattern"] = pattern;
    map.addLayer({ id: "sh-fill", type: "fill", source: "shellfish", filter: closed, layout: { visibility: "none" }, paint: fill });
    map.addLayer({ id: "sh-neutral-case", type: "line", source: "shellfish", filter: open, layout: { visibility: "none" },
      paint: { "line-color": isLight() ? "#F3EFE4" : "#020617", "line-opacity": 1, "line-width": 3 } });
    map.addLayer({ id: "sh-neutral", type: "line", source: "shellfish", filter: open, layout: { visibility: "none" },
      paint: { "line-color": isLight() ? "#1E3548" : "#E8EDF2", "line-opacity": 1, "line-width": 1 } });
    map.addLayer({ id: "sh-unknown-halo", type: "line", source: "shellfish", filter: unknown, layout: { visibility: "none" },
      paint: { "line-color": shellUnknownHalo(), "line-opacity": isLight() ? 1 : 0, "line-width": 6.5 } });
    map.addLayer({ id: "sh-unknown-casing", type: "line", source: "shellfish", filter: unknown, layout: { visibility: "none" },
      paint: { "line-color": shellUnknownCasing(), "line-opacity": 1, "line-width": 4.5 } });
    // MapLibre line-dasharray units are multiples of line-width (2.25px): [2, 3] CSS px -> [2/2.25, 3/2.25].
    map.addLayer({ id: "sh-unknown-edge", type: "line", source: "shellfish", filter: unknown, layout: { visibility: "none" },
      paint: { "line-color": shellUnknownEdge(), "line-opacity": 1, "line-width": 2.25, "line-dasharray": [2 / 2.25, 3 / 2.25] } });
    map.addLayer({ id: "sh-casing", type: "line", source: "shellfish", filter: closed, layout: { visibility: "none" },
      paint: { "line-color": shellCasing(), "line-opacity": 1, "line-width": 4.5 } });
    // MapLibre line-dasharray units are multiples of line-width (2.25px): [6, 3, 1.5, 3] CSS px -> divide by 2.25.
    map.addLayer({ id: "sh-edge", type: "line", source: "shellfish", filter: closed, layout: { visibility: "none" },
      paint: { "line-color": shellEdge(), "line-opacity": 1, "line-width": 2.25, "line-dasharray": [6 / 2.25, 3 / 2.25, 1.5 / 2.25, 3 / 2.25] } });
    var unknownPill = shellUnknownPill(map);
    if (unknownPill) map.addLayer({ id: "sh-unknown-label", type: "symbol", source: "shellfish", filter: unknown, minzoom: 10.5,
      layout: { visibility: "none", "icon-image": unknownPill, "icon-padding": 6, "icon-allow-overlap": false } });
    var pill = shellPill(map);
    if (pill) map.addLayer({ id: "sh-label", type: "symbol", source: "shellfish", filter: closed, minzoom: 10.5,
      layout: { visibility: "none", "icon-image": pill, "icon-padding": 6, "icon-allow-overlap": false } });
    map.addLayer({ id: "sh-hit", type: "fill", source: "shellfish", layout: { visibility: "none" }, paint: { "fill-color": "#000", "fill-opacity": 0.01 } });
    tap("sh-hit");
  }
  function addMarine(map) {
    var before = shAnchor(map);
    if (marine && !map.getSource("marine-areas")) {
      map.addSource("marine-areas", { type: "geojson", data: marine, attribution: "Marine areas: WDFW" });
      map.addLayer({ id: "ma-hit", type: "fill", source: "marine-areas", layout: { visibility: "none" }, paint: { "fill-color": "#000", "fill-opacity": 0.01 } }, before);
      tap("ma-hit");
    }
    if (marineLines && !map.getSource("marine-area-lines")) {
      map.addSource("marine-area-lines", { type: "geojson", data: marineLines, attribution: "Marine areas: WDFW" });
      // MapLibre scales dash lengths with line width. Keep the wider casing
      // continuous so every dash stays backed even across coastlines.
      map.addLayer({ id: "ma-line-casing", type: "line", source: "marine-area-lines", layout: { visibility: "none", "line-join": "round", "line-cap": "round" },
        paint: { "line-color": isLight() ? "#1A2B2A" : "#020617", "line-opacity": isLight() ? 0.92 : 0.85, "line-width": ["interpolate", ["linear"], ["zoom"], 7, 3.5, 12, 5.0] } }, before);
      map.addLayer({ id: "ma-line", type: "line", source: "marine-area-lines", layout: { visibility: "none", "line-join": "round" },
        paint: { "line-color": isLight() ? "#67E8F9" : "#22D3EE", "line-opacity": isLight() ? 1 : 0.92, "line-width": ["interpolate", ["linear"], ["zoom"], 7, 1.8, 12, 2.2], "line-dasharray": [6, 4] } }, before);
    }
  }
  function shAnchor(map) {
    if (!map || !map.getLayer) return undefined;
    for (var i = 0; i < SH_LAYERS.length; i++) {
      if (map.getLayer(SH_LAYERS[i])) return SH_LAYERS[i];
    }
    return undefined;
  }
  function syncLayerOrder(map) {
    if (!map || !map.getStyle || !map.moveLayer) return;
    var style = map.getStyle();
    var list = style && Array.isArray(style.layers) ? style.layers.map(function (l) { return l.id; }) : [];
    if (!list.length) return;
    var firstSh = shAnchor(map);
    if (!firstSh) return;
    var shIdx = list.indexOf(firstSh);
    if (shIdx < 0) return;
    MA_LAYERS.forEach(function (id) {
      var idx = list.indexOf(id);
      if (idx > shIdx) {
        map.moveLayer(id, firstSh);
        list.splice(idx, 1);
        list.splice(shIdx, 0, id);
        shIdx++;
      }
    });
    var belowAnchor = firstSh;
    for (var j = 0; j < MA_LAYERS.length; j++) {
      if (map.getLayer(MA_LAYERS[j])) { belowAnchor = MA_LAYERS[j]; break; }
    }
    var belowIdx = list.indexOf(belowAnchor);
    if (belowIdx < 0) return;
    CONTOUR_LAYERS.forEach(function (id) {
      var idx = list.indexOf(id);
      if (idx > belowIdx) {
        map.moveLayer(id, belowAnchor);
        list.splice(idx, 1);
        list.splice(belowIdx, 0, id);
        belowIdx++;
      }
    });
  }
  function vis(map, ids, on) { ids.forEach(function (l) { if (map.getLayer(l)) map.setLayoutProperty(l, "visibility", on ? "visible" : "none"); }); }
  function apply() {
    var map = window.SalishMap;
    if (!map || !window.SalishReady) return;
    if (want.sh && shell) addShell(map);
    if (want.ma && marine) addMarine(map);
    syncLayerOrder(map);
    vis(map, SH_LAYERS, want.sh);
    vis(map, MA_LAYERS, want.ma);
  }
  function setShellfish(on) {
    want.sh = !!on;
    shellWarning(want.sh && !shellFresh());
    var reqGen = ++shReqGen;
    var box = document.getElementById("shLayer");
    if (box) {
      box.checked = want.sh;
      setLayerHint(box, "");
    }
    if (!want.sh) {
      if (shReloadAbort || shLoadAbort) {
        cancelShellPairCheck();
        invalidateShellReload();
        shRevalidating = false;
        shNeedLiveRetry = true;
      }
      return apply();
    }
    if (shell && shellFresh() && !shNeedLiveRetry && !shReconnectFailed && !shRevalidating) {
      restate();
      apply();
      return;
    }
    loadShell({ live: shNeedLiveRetry || shHadLiveFetch || shReconnectFailed || !!shell }).then(function () {
      if (reqGen !== shReqGen || !want.sh) return;
      var curBox = document.getElementById("shLayer");
      if (curBox) {
        curBox.checked = true;
        setLayerHint(curBox, shellFresh() ? "" : "Shellfish status unknown — check WA DOH today");
      }
      apply();
    }).catch(function () {
      if (reqGen !== shReqGen) return;
      want.sh = false;
      shellWarning(true);
      var curBox = document.getElementById("shLayer");
      if (curBox) {
        curBox.checked = false;
        setLayerHint(curBox, "Shellfish data unavailable right now — toggle again to retry");
      }
      apply();
    });
  }
  function setMarine(on) {
    want.ma = !!on;
    var reqGen = ++maReqGen;
    var box = document.getElementById("maLayer");
    if (box) {
      box.checked = want.ma;
      setLayerHint(box, "");
    }
    if (!want.ma) return apply();
    loadMarine({ noStore: maNeedLiveRetry }).then(function () {
      if (reqGen !== maReqGen || !want.ma) return;
      var curBox = document.getElementById("maLayer");
      if (curBox) {
        curBox.checked = true;
        setLayerHint(curBox, "");
      }
      apply();
    }).catch(function () {
      if (reqGen !== maReqGen) return;
      want.ma = false;
      var curBox = document.getElementById("maLayer");
      if (curBox) {
        curBox.checked = false;
        setLayerHint(curBox, "Marine areas unavailable right now — toggle again to retry");
      }
      apply();
    });
  }

  // ---- sheets ----
  function shellSheet(p, forceUnknown) {
    var s = shellState(p, forceUnknown), fresh = s.fresh, state = s.state, label = s.label;
    var species = state === "closed" ? (p.closed_species || p.doh_text || "Not stated") : state === "open" ? "None listed by DOH" : "—";
    var rawMeta = shellMeta || {};
    var link = fresh ? safeURL(rawMeta.source_url) || DOH_MAP : DOH_MAP;
    var meta = (forceUnknown || !fresh) ? { source_url: link } : rawMeta;
    return '<div class="ov-head" data-sh-zone="' + esc(p._i) + '" data-sh-zone-key="' + esc(p._zoneKey || "") + '"><button class="x" aria-label="Close">×</button><p class="ov-kick">Shellfish · WA DOH biotoxin zone' + (p.zone_id ? " " + esc(p.zone_id) : "") + "</p>" +
      "<h3>" + esc(p.name || "Shellfish zone") + "</h3>" +
      '<span class="ov-stat ' + state + '"><i></i>' + esc(label) + "</span></div>" +
      '<div class="body" style="padding-top:0">' +
      (!fresh && !forceUnknown ? historyNote(p) : "") +
      '<p class="ov-note">This check covers the dated report only. Status on a future trip day is unknown. Recheck WA DOH before harvest.</p>' +
      '<div class="ov-rows">' +
        '<div class="ov-row"><span>Species</span><b>' + esc(species) + "</b></div>" +
        '<div class="ov-row"><span>DOH updated</span>' + esc(when(meta.layer_last_edit_utc)) + "</div>" +
        '<div class="ov-row"><span>Read by app</span>' + esc(when(meta.generated_utc)) + "</div>" +
      "</div>" +
      (!fresh ? '<p class="ov-note">This copy of the DOH data is more than 24 hours old, the app is offline, or its age could not be checked, so the app won\'t say whether this beach is open or closed.</p>' : "") +
      (state === "open" ? '<p class="ov-note">No biotoxin closure doesn\'t mean safe or open: beaches can still be closed for pollution, by season or by WDFW rules.</p>' : "") +
      '<p class="ov-warn"><b>Check the DOH map before harvesting.</b> <a href="' + esc(link) + '" target="_blank" rel="noopener noreferrer">DOH Shellfish Safety Map ↗</a></p>' +
      '<p class="ov-link"><a href="https://wdfw.wa.gov/fishing/shellfishing-regulations" target="_blank" rel="noopener noreferrer">WDFW shellfish seasons and rules ↗</a></p>' +
      '<p class="src">WA DOH Biotoxin Closure Zones. DOH makes no warranty of accuracy or timeliness. Biotoxin closures only.</p><span class="sp" hidden></span></div>';
  }
  var MON = ["J", "F", "M", "A", "M", "J", "J", "A", "S", "O", "N", "D"];
  function maRunsHTML(area) {
    var R = window.SalishRuns;
    if (!R || typeof R.runs !== "function" || !area) return "";
    var pre = "ma:" + String(area), curM = window.SalishTime ? window.SalishTime.pt(window.SalishTime.now()).m : new Date().getMonth() + 1;
    var list = (R.runs() || []).filter(function (r) {
      return Array.isArray(r.units) && r.units.some(function (u) { return u === pre || String(u).indexOf(pre + "/") === 0; });
    });
    if (!list.length) return "";
    var cols = (R.colors) || {};
    var head = '<tr><th class="spn">Run</th>' + MON.map(function (m) { return "<th>" + m + "</th>"; }).join("") + "</tr>";
    var rows = list.map(function (r) {
      var byM = {}; (r.months || []).forEach(function (x) { byM[x.m] = x.s; });
      var c = cols[r.species] || "var(--st-signal-active)";
      return '<tr style="--c:' + esc(c) + '"><th class="spn"><button type="button" class="tap-link" data-ma-run="' + esc(r.id) + '">' + esc(r.name) + "</button></th>" +
        MON.map(function (m, i) {
          var s = byM[i + 1] || 0;
          return '<td class="' + (s ? "on s" + s : "") + (i + 1 === curM ? " cur" : "") + '"><i></i></td>';
        }).join("") + "</tr>";
    }).join("");
    return '<div class="rb-slot"><h4 class="rb-tag">Salmon runs · 12-month<span>' + list.length + ' sourced</span></h4>' +
      '<table class="rb-cal" aria-label="12-month salmon runs in Marine Area ' + esc(area) + '">' + head + rows + "</table></div>";
  }
  // Match published area IDs exactly. A regional season never implies a local opening.
  function areaSpots(area) {
    var api = window.SalishHotspots;
    return (api && api.list ? api.list() : []).filter(function (s) {
      return s && s.spot_id && s.name && Number.isFinite(s.lat) && Number.isFinite(s.lon) &&
        String(s.marine_area || "").replace(/^MA\s*/i, "") === String(area);
    });
  }
  function showSpotFallback(msg, trigger) {
    var statusEl = document.getElementById("mapStatus") || document.getElementById("ovSpotStatus");
    if (!statusEl && document.body && document.createElement) {
      statusEl = document.createElement("div");
      statusEl.id = "ovSpotStatus";
      if (statusEl.setAttribute) {
        statusEl.setAttribute("role", "status");
        statusEl.setAttribute("aria-live", "polite");
      }
      if (statusEl.style) statusEl.style.cssText = "position:fixed;left:50%;top:calc(var(--safe-t,0px) + 100px);transform:translateX(-50%);z-index:3;background:var(--card);color:var(--text);padding:6px 10px;border-radius:10px;font-size:12px;pointer-events:none;text-align:center;width:max-content;max-width:90vw";
      document.body.appendChild(statusEl);
    }
    if (statusEl) {
      statusEl.hidden = false;
      statusEl.textContent = msg;
      if (spotStatusTimer != null && typeof clearTimeout === "function") clearTimeout(spotStatusTimer);
      if (typeof setTimeout === "function") {
        spotStatusTimer = setTimeout(function () {
          spotStatusTimer = null;
          if (statusEl.textContent === msg) {
            statusEl.textContent = "";
            statusEl.hidden = true;
          }
        }, 4000);
        if (spotStatusTimer && typeof spotStatusTimer.unref === "function") spotStatusTimer.unref();
      }
    }
    var card = document.getElementById("card");
    var active = document.activeElement;
    var activeUsable = !!(active && active !== document.body && active.isConnected !== false && !active.hidden && !active.disabled);
    var targetFocus = null;
    if (trigger && trigger.isConnected !== false && !trigger.hidden && !trigger.disabled && typeof trigger.focus === "function") {
      targetFocus = trigger;
    } else if (!activeUsable) {
      var cardClose = card && !card.hidden && card.querySelector ? card.querySelector(".x") : null;
      var candidates = [cardClose, document.getElementById("searchBtn"), document.getElementById("layersBtn")];
      for (var i = 0; i < candidates.length; i++) {
        var el = candidates[i];
        if (el && el.isConnected !== false && !el.hidden && !el.disabled && typeof el.focus === "function") {
          targetFocus = el;
          break;
        }
      }
    }
    if (targetFocus) {
      try { targetFocus.focus({ preventScroll: true }); } catch (e) { try { targetFocus.focus(); } catch (e2) { /* ignore */ } }
    }
  }
  function chooseSpot(s, triggerEl) {
    var myGen = ++spotChooseGen;
    var trigger = triggerEl || (document.activeElement && document.activeElement !== document.body ? document.activeElement : null);
    var failMsg = "Spot details unavailable right now.";
    if (!s || !s.spot_id) {
      showSpotFallback(failMsg, trigger);
      return Promise.resolve(false);
    }
    if (window.SalishRuns && document.querySelector && document.querySelector("#runs.open") && typeof window.SalishRuns.close === "function") {
      window.SalishRuns.close();
    }
    var api = window.SalishHotspots;
    if (!api || typeof api.open !== "function") {
      showSpotFallback(failMsg, trigger);
      return Promise.resolve(false);
    }
    var req;
    try {
      req = api.open(s.spot_id);
    } catch (err) {
      showSpotFallback(failMsg, trigger);
      return Promise.resolve(false);
    }
    return Promise.resolve(req).then(function (shown) {
      if (myGen !== spotChooseGen) return false;
      if (shown !== true) {
        showSpotFallback(failMsg, trigger);
        return false;
      }
      var card = document.querySelector ? document.querySelector('#card [data-recon-brief="hole"]') : null;
      if (card && card.getAttribute && card.getAttribute("data-rb-place-id") === "hole:" + s.spot_id &&
          window.SalishMap && typeof window.SalishMap.easeTo === "function" &&
          Number.isFinite(s.lon) && Number.isFinite(s.lat)) {
        var reduced = !!(window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches);
        window.SalishMap.easeTo({ center: [s.lon, s.lat], zoom: 12, duration: reduced ? 0 : 500 });
      }
      return true;
    }, function () {
      if (myGen !== spotChooseGen) return false;
      showSpotFallback(failMsg, trigger);
      return false;
    });
  }
  function addSpotChips(container) {
    var api = window.SalishHotspots;
    if (!container || !api || !api.load) return;
    api.load().then(function () {
      if (!container.isConnected) return;
      areaSpots(container.dataset.maSpots).forEach(function (spot) {
        var button = document.createElement("button");
        button.type = "button"; button.dataset.maSpot = spot.spot_id;
        button.textContent = spot.name;
        button.addEventListener("click", function () { chooseSpot(spot, button); });
        container.appendChild(button);
        container.hidden = false;
      });
    }).catch(function () { /* Rules and official sources remain available. */ });
  }
  function mountAreaPill(map) {
    var card = document.getElementById("card"), selected = null, target = null;
    if (!card || !map.getCenter || document.getElementById("stAreaPill")) return;
    var pill = document.createElement("button");
    pill.id = "stAreaPill"; pill.type = "button"; pill.hidden = true;
    document.body.appendChild(pill);
    function hide() { pill.hidden = true; target = null; }
    function marineAt(ll) {
      if (!ll || !Number.isFinite(ll.lng) || !Number.isFinite(ll.lat) || !map.getLayer("ma-hit") || !want.ma) return null;
      var areas = map.queryRenderedFeatures(map.project(ll), { layers: ["ma-hit"] });
      return areas && areas.length && areas[0] && areas[0].properties && areas[0].properties.area || null;
    }
    function offer() {
      hide();
      var holes = document.getElementById("hsLayer");
      if (map.getZoom() < 10.5 || map.isMoving() || (holes && !holes.checked)) return;
      var center = map.getCenter(), area = marineAt(center);
      if (!area) return;
      if (!card.hidden) {
        if (!selected || !card.querySelector("[data-recon-brief]")) return;
        if (center.distanceTo(selected.ll) <= 3000 && (!selected.area || selected.area === area)) return;
      }
      var nearest = 25000;
      areaSpots(area).forEach(function (s) {
        var dist = center.distanceTo({ lng: s.lon, lat: s.lat });
        if (dist < nearest && (card.hidden || card.getAttribute("data-rb-place-id") !== "hole:" + s.spot_id)) {
          target = s; nearest = dist;
        }
      });
      if (!target) return;
      pill.textContent = (card.hidden ? "Inspect " : "Use this area · ") + target.name + " · MA " + area + " ▸";
      pill.title = pill.textContent;
      pill.hidden = false;
    }
    window.addEventListener("salish:card", function (e) {
      hide();
      var d = e && e.detail;
      if (!d || !Number.isFinite(d.lon) || !Number.isFinite(d.lat)) {
        selected = null;
        return;
      }
      var ll = { lng: d.lon, lat: d.lat };
      selected = { ll: ll, area: marineAt(ll) };
    });
    pill.addEventListener("click", function () { var s = target; hide(); if (s) chooseSpot(s, pill); });
    map.on("movestart", hide);
    map.on("moveend", offer);
    map.on("idle", offer);
    if (window.MutationObserver) new MutationObserver(offer).observe(card, { attributes: true, attributeFilter: ["hidden"] });
    var layersEl = document.getElementById("layers");
    if (layersEl) layersEl.addEventListener("change", offer);
  }
  function marineSheet(p) {
    var url = safeURL(p.wdfw_url) || "https://wdfw.wa.gov/fishing/regulations";
    // The card names a WAC only when the file carries one the collector saw served as a current section (fetch_marine_areas.py).
    // It used to print WDFW's own field, 220-056-185 (a chapter repealed in 1980), and to fall back on a citation of its own.
    // The legal definition of the areas is cited once, in Sources below.
    var wac = p.wac ? " · WAC " + p.wac : "";
    var title = "Marine Area " + esc(p.area) + (p.name ? " · " + esc(p.name) : "");
    return '<div class="rb-card"><div class="rb-body">' +
      '<div class="rb-tier1"><span class="rb-kind">Marine Area</span>' +
      '<h3 class="ov-title">' + title + "</h3>" +
      '<p class="rb-meta">WDFW' + esc(wac) + "</p></div>" +
      '<div class="rb-slot" data-ma-spots="' + esc(p.area) + '" hidden><h4 class="rb-tag">Named spots here</h4></div>' +
      maRunsHTML(p.area) +
      '<div class="rb-slot"><h4 class="rb-tag">When &amp; go</h4>' +
      '<div data-rb-emergency-host>' +
      (typeof window !== "undefined" && window.SalishEmergency && window.SalishEmergency.renderBannerHTML
        ? window.SalishEmergency.renderBannerHTML(window.SalishEmergency.evaluateForSpec({ kind: "marine_area", id: "ma:" + p.area, marineArea: String(p.area), name: title }))
        : "") +
      '</div>' +
      '<div class="rb-banner"><b>Check WDFW before you fish</b>Seasons and limits change mid-season.</div>' +
      '<div class="rb-links">' +
        '<a class="rb-link" href="' + esc(url) + '" target="_blank" rel="noopener noreferrer">WDFW MA ' + esc(p.area) + " rules ↗</a>" +
        '<a class="rb-link" href="https://wdfw.wa.gov/fishing/regulations/emergency-rules" target="_blank" rel="noopener noreferrer">Emergency rules ↗</a>' +
      "</div></div>" +
      '<div class="rb-slot"><details class="rb-fold" data-sources><summary>Sources (2)</summary><ul class="rb-list">' +
        '<li><a href="' + esc(url) + '" target="_blank" rel="noopener noreferrer">WDFW Marine Area ' + esc(p.area) + " ↗</a> <small>(WDFW)</small></li>" +
        '<li>Lines: WDFW GIS, display only. Legal boundaries: <a href="https://app.leg.wa.gov/WAC/default.aspx?cite=220-311-010" target="_blank" rel="noopener noreferrer">WAC 220-311-010 ↗</a> <small>(WA State)</small></li>' +
      "</ul></details></div>" +
      '<p class="rb-safe">Planning only — not for navigation. <a href="' + esc(url) + '" target="_blank" rel="noopener noreferrer">Check WDFW rules ↗</a></p>' +
      '<span class="sp" hidden></span></div></div>';
  }
  function openSheet(html, area) {
    if (!window.SalishOpenCard) return;
    window.SalishOpenCard(html);
    var c = document.getElementById("card");
    if (c) {
      c.scrollTop = 0;
      addSpotChips(c.querySelector("[data-ma-spots]"));
      c.querySelectorAll("[data-ma-run]").forEach(function (b) {
        b.addEventListener("click", function () {
          if (window.SalishRuns && window.SalishRuns.openRun) window.SalishRuns.openRun(b.getAttribute("data-ma-run"));
        });
      });
      if (area && window.SalishEmergency && window.SalishEmergency.hydrateReconCard) {
        window.SalishEmergency.hydrateReconCard(c, { kind: "marine_area", id: "ma:" + area, marineArea: String(area), name: "Marine Area " + area }, function () {
          return !c.hidden && !!c.querySelector('[data-ma-spots="' + String(area) + '"]');
        });
      }
    }
  }
  function openMarine(area) {
    return loadMarine().then(function () {
      var f = marine && (marine.features || []).filter(function (x) { return x.properties && String(x.properties.area) === String(area); })[0];
      if (f) {
        openZoneKey = "";
        openZoneFallback = null;
        openSheet(marineSheet(f.properties), f.properties.area);
      }
    }).catch(function () {});
  }

  function renderedZoneIdentity(sh) {
    return inspectFeatureIdentity(sh);
  }
  // One tap handler: other tap layers (places, hotspots, border...) win; then a
  // shellfish zone, then a marine area.
  function onClick(e) {
    var map = window.SalishMap, mine = ["sh-hit", "ma-hit"];
    if (!map || !e || !e.point) return;
    var others = (window.SalishTapLayers || []).filter(function (l) { return mine.indexOf(l) < 0 && map.getLayer(l) && map.getLayoutProperty(l, "visibility") !== "none"; });
    if (others.length && map.queryRenderedFeatures(e.point, { layers: others }).length) return;
    var on = mine.filter(function (l) { return map.getLayer(l) && map.getLayoutProperty(l, "visibility") !== "none"; });
    if (!on.length) return;
    var hits = map.queryRenderedFeatures(e.point, { layers: on }) || [];
    var sh = hits.filter(function (f) { return f && f.layer && f.layer.id === "sh-hit"; })[0], ma = hits.filter(function (f) { return f && f.layer && f.layer.id === "ma-hit"; })[0];
    if (sh && shell) {
      restate();
      var feats = Array.isArray(shell.features) ? shell.features : [];
      var ident = renderedZoneIdentity(sh);
      if (ident.conflict) {
        openZoneKey = "";
        openZoneFallback = { zone_id: "", name: "Shellfish zone", _zoneKey: "", _i: 0 };
        openSheet(shellSheet(openZoneFallback, true));
      } else if (ident.key) {
        var matches = feats.filter(function (f) { return f && f.properties && f.properties._zoneKey === ident.key; });
        var hitFp = hitFingerprint(sh);
        var matchedClick = (matches.length === 1 && matches[0].properties && !fingerprintsConflict(hitFp, zoneFingerprint(matches[0]))) ? matches[0] : null;
        if (matchedClick) {
          var mp = matchedClick.properties;
          var mfp = zoneFingerprint(matchedClick);
          openZoneKey = mp._zoneKey;
          openZoneFallback = { zone_id: mp.zone_id || "", name: mp.name || "Shellfish zone", _zoneKey: mp._zoneKey, _zoneName: mfp.name, _zoneGeom: mfp.geom, _i: mp._i };
          openSheet(shellSheet(mp, false));
        } else {
          openZoneKey = matches.length === 0 ? ident.key : "";
          openZoneFallback = { zone_id: ident.zone_id || "", name: ident.name || "Shellfish zone", _zoneKey: openZoneKey, _zoneName: hitFp.name, _zoneGeom: hitFp.geom, _i: 0 };
          openSheet(shellSheet(openZoneFallback, true));
        }
      } else if (ident.hasExplicit) {
        openZoneKey = "";
        openZoneFallback = { zone_id: "", name: "Shellfish zone", _zoneKey: "", _i: 0 };
        openSheet(shellSheet(openZoneFallback, true));
      } else {
        var sIdx = sh.properties && sh.properties._i != null ? Number(sh.properties._i) : -1;
        var sf = Number.isInteger(sIdx) && sIdx >= 0 && sIdx < feats.length ? feats[sIdx] : null;
        if (sf && sf.properties) {
          var fk = sf.properties._zoneKey || stableZoneKey(sf);
          var fMatches = fk ? feats.filter(function (f) { return f && f.properties && f.properties._zoneKey === fk; }) : [];
          if (fMatches.length === 1) {
            var sfp = zoneFingerprint(sf);
            openZoneKey = fk;
            openZoneFallback = { zone_id: sf.properties.zone_id || "", name: sf.properties.name || "Shellfish zone", _zoneKey: openZoneKey, _zoneName: sfp.name, _zoneGeom: sfp.geom, _i: sf.properties._i };
            openSheet(shellSheet(sf.properties, false));
          } else {
            openZoneKey = "";
            openZoneFallback = { zone_id: "", name: "Shellfish zone", _zoneKey: "", _i: 0 };
            openSheet(shellSheet(openZoneFallback, true));
          }
        } else if (feats.length === 0 && sIdx === 0 && shell.status === "unavailable") {
          openZoneKey = "";
          openZoneFallback = { zone_id: "", name: "Shellfish zone", _zoneKey: "", _i: 0 };
          openSheet(shellSheet(openZoneFallback, true));
        }
      }
    } else if (ma && marine) {
      var mIdx = ma.properties && ma.properties._i != null ? Number(ma.properties._i) : -1;
      var mf = Array.isArray(marine.features) && Number.isInteger(mIdx) && mIdx >= 0 && mIdx < marine.features.length ? marine.features[mIdx] : null;
      if (mf && mf.properties) {
        openZoneKey = "";
        openZoneFallback = null;
        openSheet(marineSheet(mf.properties), mf.properties.area);
      }
    }
  }

  // ---- Layers panel: mount Marine areas & Shellfish closures under Rules ----
  function addPanel() {
    var panel = document.getElementById("layers");
    if (!panel || document.getElementById("shLayer")) return;
    var maLab = document.createElement("label");
    maLab.className = "ly-row";
    maLab.innerHTML = '<i class="ly-key ly-ma" aria-hidden="true"></i><span class="ly-tx"><b>Marine areas</b><small>WDFW boundaries</small></span><input type="checkbox" id="maLayer" class="ly-sw" checked>';
    var shLab = document.createElement("label");
    shLab.className = "ly-row";
    shLab.innerHTML = '<i class="ly-key ly-sh" aria-hidden="true"></i><span class="ly-tx"><b>Shellfish closures</b><small>Closed (red) · WA DOH</small></span><input type="checkbox" id="shLayer" class="ly-sw">';
    var rulesList = panel.querySelector('[data-group="rules"] .ly-list');
    if (rulesList) {
      rulesList.appendChild(maLab);
      rulesList.appendChild(shLab);
    } else {
      panel.appendChild(maLab);
      panel.appendChild(shLab);
    }
    document.getElementById("shLayer").addEventListener("change", function (e) { setShellfish(e.target.checked); });
    document.getElementById("maLayer").addEventListener("change", function (e) { setMarine(e.target.checked); });
  }

  addPanel();
  function start() {
    var map = window.SalishMap;
    if (!map) return;
    map.on("click", onClick);
    map.on("styledata", function () { syncLayerOrder(map); });
    if (typeof window.SalishSyncWaterMask === "function" && !window.SalishSyncWaterMask.__shOrderWrapped) {
      var origSync = window.SalishSyncWaterMask;
      var wrappedSync = function () {
        var res = origSync.apply(this, arguments);
        syncLayerOrder(map);
        return res;
      };
      wrappedSync.__shOrderWrapped = true;
      window.SalishSyncWaterMask = wrappedSync;
    }
    mountAreaPill(map);
    var bootMarine = function () {
      var box = document.getElementById("maLayer");
      want.ma = box ? box.checked : want.ma;
      if (want.ma) setMarine(true);
      else apply();
    };
    if (window.SalishFetch && window.SalishFetch.afterFirstPaint) window.SalishFetch.afterFirstPaint(bootMarine);
    else if (window.requestIdleCallback) window.requestIdleCallback(bootMarine, { timeout: 900 });
    else setTimeout(bootMarine, 200);
  }
  if (window.SalishReady) start(); else window.addEventListener("salish:ready", start);
  window.addEventListener("salish:theme", applyTheme);
  window.addEventListener("pageshow", onShellReconnect);
  window.addEventListener("online", onShellReconnect);
  window.addEventListener("salish:online", onShellReconnect);
  window.addEventListener("salish:activity", function (event) {
    if (!want.sh && event.detail && event.detail.activity !== "clam") shellWarning(false);
  });
  window.addEventListener("offline", function () {
    shRevalidating = true;
    shNeedLiveRetry = true;
    invalidateShellReload();
    restate();
  });
  document.addEventListener("visibilitychange", function () {
    var visible = document.visibilityState ? document.visibilityState === "visible" : !document.hidden;
    if (visible) onShellReconnect({ type: "visibilitychange" });
  });

  window.SalishOverlays = { setShellfish: setShellfish, setMarine: setMarine, openMarine: openMarine, syncLayerOrder: syncLayerOrder, reloadShell: reloadShell };
})();
